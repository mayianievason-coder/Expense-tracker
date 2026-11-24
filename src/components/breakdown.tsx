import { formatMoney } from "@/lib/format";
import { CategoryDot } from "./ui";

export type BreakdownRow = {
  key: string;
  label: string;
  color?: string | null;
  total: number;
  budget?: number | null;
  sub?: string;
};

/**
 * Horizontal magnitude bars: one hue for every bar (magnitude), the category's
 * identity color only as a dot beside its name. Budget is shown as a tick on
 * the track; over-budget rows get a status label (never color alone).
 */
export function Breakdown({ rows, currency, emptyText }: { rows: BreakdownRow[]; currency: string; emptyText: string }) {
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-ink-2">{emptyText}</p>;
  const max = Math.max(...rows.map((r) => Math.max(r.total, r.budget ?? 0)), 1);
  return (
    <ul className="flex flex-col gap-3.5">
      {rows.map((r) => {
        const over = r.budget ? r.total > r.budget : false;
        const pct = r.budget ? Math.round((r.total / r.budget) * 100) : null;
        return (
          <li key={r.key}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                {r.color !== undefined && <CategoryDot color={r.color ?? null} />}
                <span className="truncate">{r.label}</span>
              </span>
              <span className="tabular shrink-0 font-medium">
                {formatMoney(r.total, currency)}
                {r.budget ? <span className="font-normal text-ink-3"> / {formatMoney(r.budget, currency)}</span> : null}
              </span>
            </div>
            <div
              className="relative h-2 rounded-full bg-surface-2"
              title={`${r.label}: ${formatMoney(r.total, currency)}${pct !== null ? ` (${pct}% of budget)` : ""}`}
            >
              <div
                className="h-2 rounded-full"
                style={{ width: `${(r.total / max) * 100}%`, background: over ? "var(--bad)" : "var(--bar)" }}
              />
              {r.budget ? (
                <div className="absolute -top-0.5 h-3 w-0.5 rounded bg-ink-2" style={{ left: `calc(${(r.budget / max) * 100}% - 1px)` }} aria-hidden />
              ) : null}
            </div>
            {over && pct !== null && (
              <div className="mt-1 text-xs font-medium text-bad">▲ Over budget · {pct}% used</div>
            )}
            {r.sub && <div className="mt-0.5 text-xs text-ink-3">{r.sub}</div>}
          </li>
        );
      })}
    </ul>
  );
}
