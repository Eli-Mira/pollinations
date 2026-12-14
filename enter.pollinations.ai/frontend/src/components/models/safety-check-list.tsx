import { ShieldCheckIcon } from "@pollinations/ui";
import type { FC } from "react";
import { safetyCheckRows } from "../../lib/safety-options.ts";
import { CatalogCard } from "../catalog-card.tsx";
import { LedgerPriceValue } from "./price-badge.tsx";

/** The prompt checks a caller can turn on, priced by the billing registry. */
export const SafetyCheckList: FC = () => (
    <div className="flex flex-col gap-3">
        <p className="px-1 text-[13px] leading-snug text-theme-text-muted">
            Checks scan the prompt before generation. The request’s payer is
            charged for each started block of 1,000 characters, even if a check
            blocks the request. Fully cached checks are free. A model with a{" "}
            <strong>Safety</strong> chip runs its checks on every request at
            these rates.
        </p>
        <div className="@container flex flex-col gap-3 [--catalog-price-width:21rem]">
            {safetyCheckRows().map(
                ({ feature, label, description, price, sharedWith }) => (
                    <CatalogCard
                        key={feature}
                        logo={
                            <ShieldCheckIcon className="h-8 w-8 shrink-0 text-ink-900 opacity-55" />
                        }
                        title={
                            <span className="font-medium text-theme-text-strong">
                                {label}
                            </span>
                        }
                        price={
                            <div className="grid w-full max-w-(--catalog-price-width) grid-cols-[minmax(0,1fr)_10ch] gap-x-1">
                                <span className="text-xs text-theme-text-muted">
                                    Per 1,000 characters
                                </span>
                                <LedgerPriceValue value={`$${price}`} />
                                {sharedWith.length > 0 && (
                                    <p className="col-span-full mt-1 text-xs leading-snug text-theme-text-muted">
                                        One charge also covers{" "}
                                        {sharedWith.join(", ")}.
                                    </p>
                                )}
                            </div>
                        }
                        copy={{
                            value: `safe=${feature}`,
                            label: `Copy safe=${feature}`,
                        }}
                        status={
                            <span className="text-xs text-theme-text-muted">
                                Add to any request
                            </span>
                        }
                    >
                        <p className="text-sm text-theme-text-muted">
                            {description}
                        </p>
                    </CatalogCard>
                ),
            )}
        </div>
    </div>
);
