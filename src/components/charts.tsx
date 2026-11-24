"use client";

import { useState } from "react";
import { formatMoney, formatMoneyCompact } from "@/lib/format";

/**
 * Single-series vertical bar chart (monthly totals). One hue, thin bars with
 * rounded data-ends anchored to the baseline, recessive gridlines, and a
 * per-bar hover/focus tooltip. The latest bar is direct-labeled.
 */
export function MonthlyBars({ data, currency }: { data: { label: string; total: number }[]; currency: string }) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(...data.map((d) => d.total), 1);
  const ticks = [0, 0.5, 1].map((f) => f * max);
  const H = 160;

  return (
    <figure className="m-0">
      <div className="relative flex gap-3">
        <div className="tabular flex w-12 flex-col justify-between text-right text-[11px] text-ink-3" style={{ height: H }} aria-hidden>
          {[...ticks].reverse().map((t, i) => <span key={i} className="-translate-y-1/2 first:translate-y-0 last:translate-y-0">{formatMoneyCompact(t, currency)}</span>)}
        </div>
        <div className="relative flex-1">
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between" style={{ height: H }} aria-hidden>
            {ticks.map((_, i) => <div key={i} className="border-t border-line" />)}
          </div>
          <div className="relative flex items-end justify-around gap-2" style={{ height: H }} onMouseLeave={() => setActive(null)}>
            {data.map((d, i) => {
              const h = d.total === 0 ? 0 : Math.max(3, (d.total / max) * H);
              const isLast = i === data.length - 1;
              return (
                <button
                  key={d.label}
                  type="button"
                  className="group relative flex h-full flex-1 items-end justify-center outline-none"
                  onMouseEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  aria-label={`${d.label}: ${formatMoney(d.total, currency)}`}
                >
                  <span
                    className={`block w-full max-w-9 rounded-t transition-opacity ${active !== null && active !== i ? "opacity-50" : ""}`}
                    style={{ height: h, background: "var(--bar)" }}
                  />
                  {isLast && active === null && d.total > 0 && (
                    <span className="tabular absolute text-[11px] font-medium text-ink" style={{ bottom: h + 4 }}>
                      {formatMoneyCompact(d.total, currency)}
                    </span>
                  )}
                  {active === i && (
                    <span
                      role="tooltip"
                      className="tabular pointer-events-none absolute z-10 whitespace-nowrap rounded-md border border-line bg-surface px-2 py-1 text-xs shadow-md"
                      style={{ bottom: h + 6 }}
                    >
                      <span className="block text-ink-3">{d.label}</span>
                      <span className="font-semibold text-ink">{formatMoney(d.total, currency)}</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="mt-1.5 flex justify-around gap-2 text-[11px] text-ink-3" aria-hidden>
            {data.map((d) => <span key={d.label} className="flex-1 text-center">{d.label}</span>)}
          </div>
        </div>
      </div>
      <details className="mt-3 text-xs text-ink-3">
        <summary className="cursor-pointer">View as table</summary>
        <table className="tabular mt-2 w-full text-left">
          <tbody>
            {data.map((d) => (
              <tr key={d.label} className="border-t border-line">
                <td className="py-1">{d.label}</td>
                <td className="py-1 text-right text-ink">{formatMoney(d.total, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
