import type { NextRequest } from "next/server";
import { requireContext } from "@/lib/workspace";
import { listExpenses } from "@/lib/queries";
import { parseExpenseFilters } from "../filters";

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // prevent spreadsheet formula injection
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(request: NextRequest) {
  const { workspace } = await requireContext();
  const filters = parseExpenseFilters(Object.fromEntries(request.nextUrl.searchParams));
  const rows = await listExpenses(workspace.id, filters, 1_000_000);
  const header = ["Date", "Paid to", "Amount", "Currency", "Category", "Method", "Notes", "Status", "Recorded by", "Recorded at (UTC)", "Version", "ID"];
  const lines = rows.map((t) =>
    [t.occurred_on, t.payee, (t.amount_minor / 100).toFixed(2), t.currency, t.category?.name ?? "Uncategorized", t.method, t.notes, t.status, t.creator.name, t.created_at, t.version, t.id]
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
