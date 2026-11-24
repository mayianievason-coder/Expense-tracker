import type { NextRequest } from "next/server";
import { requireContext } from "@/lib/workspace";
import { listTransactions } from "@/lib/queries";
import { parseTxFilters } from "../filters";

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // prevent spreadsheet formula injection
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(request: NextRequest) {
  const { workspace } = await requireContext();
  const filters = parseTxFilters(Object.fromEntries(request.nextUrl.searchParams));
  const rows = listTransactions(workspace.id, filters, 1_000_000);
  const header = ["Date", "Paid to", "Amount", "Currency", "Category", "Method", "Notes", "Status", "Recorded by", "Recorded at (UTC)", "Revision", "ID"];
  const lines = rows.map((t) =>
    [t.occurred_on, t.payee, (t.amount_cents / 100).toFixed(2), workspace.currency, t.category_name ?? "Uncategorized", t.method, t.notes, t.status, t.created_by_name, t.created_at, t.revision, t.id]
      .map(csvCell)
      .join(","),
  );
  const body = "﻿" + [header.join(","), ...lines].join("\r\n");
  const name = `${workspace.name.replace(/[^\w-]+/g, "-").toLowerCase()}-transactions.csv`;
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
