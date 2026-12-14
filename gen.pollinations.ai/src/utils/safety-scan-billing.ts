import { payerBucketToMeter } from "@shared/billing/balance.ts";
import { roundPollenLedgerAmount } from "@shared/billing/precision.ts";
import {
    releaseWalletHold,
    settleWalletHold,
} from "@shared/billing/wallet-holds.ts";
import { apikey } from "@shared/db/better-auth.ts";
import { sendToTinybird } from "@shared/events.ts";
import type { priceSafetyScan } from "@shared/registry/safety-pricing.ts";
import {
    priceToEventParams,
    usageToEventParams,
} from "@shared/schemas/generation-event.ts";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Context } from "hono";
import type { Env } from "@/env.ts";
import { requestIdentity } from "@/middleware/track.ts";
import { fallbackCandidates } from "../fallback.ts";
import { keyReservationFailed } from "./refusals.ts";
import { reserveFunds, type WalletHold } from "./wallet-hold.ts";

export async function reserveSafetyScan(c: Context<Env>, maximum: number) {
    const auth = c.var.auth;
    auth.requireUser();
    auth.requireModelAccess();
    const key = auth.apiKey;
    if (key && typeof key.pollenBalance === "number") {
        const row = await drizzle(c.env.DB)
            .select({ left: apikey.pollenBalance })
            .from(apikey)
            .where(eq(apikey.id, key.id))
            .get();
        if (!row || (row.left !== null && row.left < maximum))
            throw keyReservationFailed(c, maximum);
    }
    // The scan runs before a caller's list picks a model: if quest credit can
    // pay for any listed model, it can pay for the scan.
    const candidates = fallbackCandidates(c.var.model);
    const listed = c.var.model.requested.includes(",")
        ? candidates
        : candidates.slice(0, 1);
    return reserveFunds(
        c,
        listed.every((candidate) => candidate.definition?.paidOnly),
        maximum,
        undefined,
        false,
    );
}

export async function finishSafetyScan(
    c: Context<Env>,
    hold: WalletHold,
    receipt?: ReturnType<typeof priceSafetyScan>,
    blocked = false,
) {
    const db = drizzle(c.env.DB);
    const auth = c.var.auth;
    const userId = auth.requireUser().id;
    if (!receipt?.price) {
        await releaseWalletHold(db, userId, hold.id);
        return;
    }
    const key = auth.apiKey;
    const cappedKeyId =
        key && typeof key.pollenBalance === "number" ? key.id : undefined;
    const settled = await settleWalletHold(
        db,
        userId,
        hold.id,
        receipt.price,
        cappedKeyId,
    );
    if (!settled) {
        if (cappedKeyId) throw keyReservationFailed(c, receipt.price);
        throw new Error("Missing wallet hold for safety scan");
    }
    // Generation holds are sized from balances read earlier in the request:
    // at admission, and again for each model in a caller's list. Take the
    // scan off each, or a balance under UNSIZED_HOLD pays the scan and then
    // gets a 402.
    const left = {
        tierBalance: settled.tierBalance ?? 0,
        packBalance: settled.packBalance ?? 0,
    };
    const admitted = c.var.balance?.balanceCheckResult?.balances;
    const meter = `v1:meter:${settled.bucket}` as const;
    if (admitted?.[meter] !== undefined)
        admitted[meter] = left[`${settled.bucket}Balance`];
    c.var.balance?.setBalance?.(userId, left);
    // A NULL balance column still counts as a known balance of zero.
    if (
        auth.user?.tierBalance !== undefined &&
        auth.user.packBalance !== undefined
    )
        Object.assign(auth.user, left);
    if (cappedKeyId && key?.pollenBalance != null)
        key.pollenBalance = roundPollenLedgerAmount(
            key.pollenBalance - receipt.price,
        );
    const now = new Date();
    c.executionCtx.waitUntil(
        sendToTinybird(
            {
                id: hold.id,
                requestId: c.var.requestId,
                startTime: now,
                endTime: now,
                eventType: "safety.scan",
                environment: c.env.ENVIRONMENT,
                ...requestIdentity(auth),
                ...payerBucketToMeter(settled.bucket),
                modelRequested: "pollinations/prompt-safety",
                resolvedModelRequested: "pollinations/prompt-safety",
                modelUsed: "pollinations/prompt-safety",
                modelProviderUsed: "aws-bedrock",
                isBilledUsage: true,
                isFinal: true,
                fallbackUsed: false,
                responseStatus: blocked ? 400 : 200,
                ...priceToEventParams(),
                ...usageToEventParams(),
                adjustmentUnits: receipt.units,
                adjustmentCosts: receipt.costs,
                totalCost: receipt.cost,
                totalPrice: receipt.price,
                devPrice: receipt.price,
            },
            c.env.TINYBIRD_INGEST_URL,
            c.env.TINYBIRD_INGEST_TOKEN,
            c.var.log,
        ),
    );
}
