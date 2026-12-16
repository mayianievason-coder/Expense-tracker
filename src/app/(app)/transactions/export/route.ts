import type { NextRequest } from "next/server";
import { requireContext } from "@/lib/workspace";
import { listExpenses, type ExpenseRow } from "@/lib/queries";
import { amountToInput } from "@/lib/money";
import { parseExpenseFilters } from "../filters";

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // prevent spreadsheet formula injection
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(request: NextRequest) {
  const { workspace } = await requireContext();
  const filters = parseExpenseFilters(Object.fromEntries(request.nextUrl.searchParams));

  // Walk every page (keyset), so exports aren't capped.
  const rows: ExpenseRow[] = [];
  let after = null;
  for (;;) {
    const page = await listExpenses(workspace.id, filters, { limit: 1000, after });
    rows.push(...page.rows);
    if (!page.next) break;
    const last = page.rows[page.rows.length - 1];
    after = { occurred_on: last.occurred_on, created_at: last.created_at, id: last.id };
  }

  const header = [
    "Date", "Paid to", "Amount", "Currency", "Exchange rate", `Amount (${workspace.currency})`, "Category", "Method",
    "Tags", "Notes", "Status", "Recorded by", "Recorded at (UTC)", "Version", "ID",
  ];
  const lines = rows.map((t) =>
    [
      t.occurred_on, t.payee, amountToInput(t.amount_minor, t.currency), t.currency, t.fx_rate,
      amountToInput(t.base_amount_minor, workspace.currency), t.category?.name ?? "Uncategorized", t.method,
      t.tags.join(" "), t.notes, t.status === "voided" ? "archived" : "active", t.creator.name, t.created_at, t.version, t.id,
    ]
      .map(csvCell)
      .join(","),
  );
  const body = "﻿" + [header.join(","), ...lines].join("\r\n");
  const name = `${workspace.name.replace(/[^\w-]+/g, "-").toLowerCase()}-expenses.csv`;
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
