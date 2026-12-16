import { formatDate } from "./format";
import { formatMoney } from "./money";
import { RECURRENCE_LABELS, type Recurrence } from "./dates";
import { ROLE_LABELS, type Role } from "./constants";

type Data = Record<string, unknown> | null;

export type AuditInput = {
  entity_type: string;
  entity_id: string | null;
  action: "insert" | "update" | "delete";
  old_data: Data;
  new_data: Data;
  actor_id?: string | null;
};

export type Described = { summary: string; href?: string };

const s = (d: Data, k: string) => (d?.[k] == null ? "" : String(d[k]));
const n = (d: Data, k: string) => Number(d?.[k] ?? 0);
const role = (d: Data) => ROLE_LABELS[s(d, "role") as Role]?.toLowerCase() ?? s(d, "role");
const changed = (o: Data, nw: Data, k: string) => JSON.stringify(o?.[k] ?? null) !== JSON.stringify(nw?.[k] ?? null);

/**
 * Turn a raw audit_log row (written by a Postgres trigger) into a sentence.
 * `names` maps user ids to display names; `actorId` is who performed it.
 */
export function describeAudit(row: AuditInput, currency: string, names: Map<string, string>): Described {
  const { old_data: o, new_data: nw, action } = row;
  const money = (d: Data, k = "amount_minor") => formatMoney(n(d, k), currency);
  const person = (id: string) => names.get(id) ?? "a former member";

  switch (row.entity_type) {
    case "expenses": {
      const href = `/transactions/${row.entity_id}`;
      // Expenses carry their own currency (it may differ from the workspace's).
      const amt = (d: Data) => formatMoney(n(d, "amount_minor"), s(d, "currency") || currency);
      if (action === "insert") {
        return nw?.bill_id
          ? { summary: `paid ${amt(nw)} to ${s(nw, "payee")} (scheduled bill)`, href }
          : { summary: `recorded ${amt(nw)} to ${s(nw, "payee")}`, href };
      }
      if (changed(o, nw, "status")) {
        // "voided" is the stored status for an archived expense.
        const verb = s(nw, "status") === "voided" ? "archived" : "restored";
        return { summary: `${verb} ${amt(o)} to ${s(o, "payee")}`, href };
      }
      const parts: string[] = [];
      if (changed(o, nw, "amount_minor") || changed(o, nw, "currency")) parts.push(`amount ${amt(o)} → ${amt(nw)}`);
      if (changed(o, nw, "fx_rate") && s(nw, "currency") !== currency) parts.push(`rate ${s(o, "fx_rate")} → ${s(nw, "fx_rate")}`);
      if (changed(o, nw, "payee")) parts.push(`payee "${s(o, "payee")}" → "${s(nw, "payee")}"`);
      if (changed(o, nw, "occurred_on")) parts.push(`date ${s(o, "occurred_on")} → ${s(nw, "occurred_on")}`);
      if (changed(o, nw, "category_id")) parts.push("category");
      if (changed(o, nw, "method")) parts.push(`method ${s(o, "method")} → ${s(nw, "method")}`);
      if (changed(o, nw, "tags")) parts.push("tags");
      if (changed(o, nw, "notes")) parts.push("notes");
      return { summary: `edited an expense to ${s(nw, "payee")}${parts.length ? ` (${parts.join("; ")})` : ""}`, href };
    }

    case "bills": {
      const href = `/bills/${row.entity_id}`;
      const name = s(nw ?? o, "name");
      if (action === "insert") {
        const rec = RECURRENCE_LABELS[s(nw, "recurrence") as Recurrence]?.toLowerCase() ?? s(nw, "recurrence");
        return { summary: `scheduled a payment: ${name} — ${money(nw)}, ${rec}, next due ${formatDate(s(nw, "next_due_on"))}`, href };
      }
      if (changed(o, nw, "active")) {
        if (nw?.active) return { summary: `resumed the scheduled payment ${name}`, href };
        return { summary: `stopped the scheduled payment ${name}`, href };
      }
      const onlyDue = ["name", "amount_minor", "recurrence", "category_id", "assignee_id", "payee", "notes", "remind_days_before"]
        .every((k) => !changed(o, nw, k));
      if (onlyDue && changed(o, nw, "next_due_on")) {
        return { summary: `${name} (due ${formatDate(s(o, "next_due_on"))}) — next due ${formatDate(s(nw, "next_due_on"))}`, href };
      }
      return { summary: `updated the scheduled payment ${name}`, href };
    }

    case "categories": {
      const name = s(nw ?? o, "name");
      const budget = nw?.monthly_budget_minor ? `, monthly budget ${money(nw, "monthly_budget_minor")}` : "";
      if (action === "insert") return { summary: `added category ${name}${budget}` };
      if (changed(o, nw, "archived")) return { summary: `${nw?.archived ? "archived" : "restored"} category ${name}` };
      const renamed = changed(o, nw, "name") ? `${s(o, "name")} → ${name}` : name;
      return { summary: `updated category ${renamed}${budget || (nw?.monthly_budget_minor == null ? ", no budget" : "")}` };
    }

    case "memberships": {
      const userId = s(nw ?? o, "user_id");
      if (action === "insert") {
        return row.actor_id === userId
          ? { summary: `joined as ${role(nw)}` }
          : { summary: `added ${person(userId)} as ${role(nw)}` };
      }
      if (action === "update") return { summary: `changed ${person(userId)}'s role from ${role(o)} to ${role(nw)}` };
      return row.actor_id === userId ? { summary: "left the workspace" } : { summary: `removed ${person(userId)} from the workspace` };
    }

    case "invites": {
      if (action === "insert") return { summary: `created an invite link for a new ${role(nw)}` };
      if (changed(o, nw, "revoked_at")) return { summary: "revoked an invite link" };
      return { summary: `used an invite link to join as ${role(nw)}` };
    }

    case "workspaces": {
      if (action === "insert") return { summary: `created the workspace "${s(nw, "name")}"` };
      if (changed(o, nw, "archived_at")) {
        return { summary: nw?.archived_at ? "archived the workspace (now read-only)" : "restored the workspace from the archive" };
      }
      const parts: string[] = [];
      if (changed(o, nw, "name")) parts.push(`name "${s(o, "name")}" → "${s(nw, "name")}"`);
      if (changed(o, nw, "currency")) parts.push(`currency ${s(o, "currency")} → ${s(nw, "currency")}`);
      if (changed(o, nw, "timezone")) parts.push(`timezone ${s(o, "timezone")} → ${s(nw, "timezone")}`);
      if (changed(o, nw, "fiscal_year_start")) parts.push(`financial year now starts in month ${s(nw, "fiscal_year_start")}`);
      return { summary: `updated workspace settings${parts.length ? ` (${parts.join("; ")})` : ""}` };
    }

    case "payment_methods": {
      const name = s(nw ?? o, "name");
      if (action === "insert") return { summary: `added payment method ${name}` };
      if (changed(o, nw, "archived")) return { summary: `${nw?.archived ? "archived" : "restored"} payment method ${name}` };
      return { summary: `renamed payment method ${s(o, "name")} → ${name}` };
    }

    default:
      return { summary: `${action}d a ${row.entity_type} record` };
  }
}
