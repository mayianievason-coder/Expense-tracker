"use client";

import {
  createContext, startTransition, useActionState, useContext, useEffect, useRef, useState, useSyncExternalStore,
  type FormHTMLAttributes, type ReactNode, type Ref,
} from "react";
import { useFormStatus } from "react-dom";
import type { ActionState } from "@/lib/actions";
import type { Category, Member } from "@/lib/queries";
import { CATEGORY_COLORS, PAYMENT_METHODS, WORKSPACE_TYPES } from "@/lib/constants";
import Link from "next/link";
import { CURRENCIES as CURRENCIES_LIST, convertMinor, currencyExponent, formatMoney, parseAmount, parseRate } from "@/lib/money";
import { parseQuickAdd, type QuickAddContext } from "@/lib/quick-add";
import { tagsToInput } from "@/lib/tags";
import { RECURRENCE_LABELS, today } from "@/lib/dates";
import { createWorkspaceAction, createInvite, transferOwnership, updateWorkspace } from "@/app/actions/workspace";
import { createTransactionAction, editTransactionAction, setStatusAction } from "@/app/actions/transactions";
import { payBill, saveBill } from "@/app/actions/bills";
import { saveCategory } from "@/app/actions/categories";
import { addPaymentMethod } from "@/app/actions/payment-methods";
import { Field, Notice } from "./ui";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

export function SubmitButton({ children, pendingText, className = "btn btn-primary", name, value }: {
  children: ReactNode;
  pendingText?: string;
  className?: string;
  name?: string;
  value?: string;
}) {
  const status = useFormStatus();
  const pending = useContext(PendingContext) || status.pending;
  return (
    <button type="submit" className={className} disabled={pending} name={name} value={value}>
      {pending && pendingText ? pendingText : children}
    </button>
  );
}

function Messages({ state }: { state: ActionState }) {
  if (state?.error) return <Notice tone="bad">{state.error}</Notice>;
  if (state?.success) return <Notice tone="good">{state.success}</Notice>;
  return null;
}

function useForm(action: Action) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const err = (name: string) => state?.fieldErrors?.[name];
  const invalid = (name: string) => (err(name) ? { "aria-invalid": true, "aria-describedby": `${name}-error` } : {});
  return { state, formAction, pending, err, invalid };
}

const PendingContext = createContext(false);

/**
 * A form that submits to a `useActionState` action WITHOUT React 19's automatic
 * form reset, so a validation error never wipes what the person typed.
 * The clicked submit button's name/value is included (e.g. "Save and add another").
 */
function ActionForm({ action, pending, ref, children, ...rest }: Omit<FormHTMLAttributes<HTMLFormElement>, "action"> & {
  action: (formData: FormData) => void;
  pending: boolean;
  ref?: Ref<HTMLFormElement>;
}) {
  return (
    <PendingContext.Provider value={pending}>
      <form
        {...rest}
        ref={ref}
        onSubmit={(e) => {
          e.preventDefault();
          const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
          const formData = new FormData(e.currentTarget, submitter);
          startTransition(() => action(formData));
        }}
      >
        {children}
      </form>
    </PendingContext.Provider>
  );
}

// ---------- workspaces ----------

const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Date(2000, i, 1).toLocaleDateString(undefined, { month: "long" }),
);

const subscribeNever = () => () => {};

/**
 * Timezone + financial-year fields. When no timezone is given (a new
 * workspace), it defaults to the browser's own timezone after hydration.
 */
function TimeZoneAndYearFields({ timezones, timezone, fiscalYearStart, err }: {
  timezones: string[];
  timezone?: string;
  fiscalYearStart?: number;
  err: (name: string) => string | undefined;
}) {
  const browserTz = useSyncExternalStore(
    subscribeNever,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => "UTC",
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const value = chosen ?? timezone ?? (timezones.includes(browserTz) ? browserTz : "UTC");
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Timezone" name="timezone" error={err("timezone")} hint="Decides when “today”, “due tomorrow” and reminders roll over.">
        <select id="timezone" name="timezone" className="input" value={value} onChange={(e) => setChosen(e.target.value)}>
          {timezones.map((tz) => <option key={tz} value={tz}>{tz.replaceAll("_", " ")}</option>)}
        </select>
      </Field>
      <Field label="Financial year starts in" name="fiscal_year_start" error={err("fiscal_year_start")} hint="Used for quarterly and yearly budgets and reports.">
        <select id="fiscal_year_start" name="fiscal_year_start" className="input" defaultValue={String(fiscalYearStart ?? 1)}>
          {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
      </Field>
    </div>
  );
}

export function CreateWorkspaceForm({ defaultName, timezones }: { defaultName?: string; timezones: string[] }) {
  const { state, formAction, pending, err, invalid } = useForm(createWorkspaceAction);
  const [type, setType] = useState("personal");
  return (
    <ActionForm action={formAction} pending={pending} className="flex flex-col gap-5">
      <Messages state={state} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Who is this for?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {WORKSPACE_TYPES.map((t) => (
            <label
              key={t.value}
              className={`flex cursor-pointer flex-col rounded-lg border p-3 text-sm ${
                type === t.value ? "border-accent bg-accent-soft" : "border-line bg-surface hover:bg-surface-2"
              }`}
            >
              <input type="radio" name="type" value={t.value} checked={type === t.value} onChange={() => setType(t.value)} className="sr-only" />
              <span className="font-medium">{t.label}</span>
              <span className="text-xs text-ink-2">{t.hint}</span>
            </label>
          ))}
        </div>
        {err("type") && <p className="text-xs text-bad">{err("type")}</p>}
      </fieldset>
      <Field label="Workspace name" name="name" error={err("name")} hint="e.g. “The Otieno Household” or “Acme Ltd — Operations”">
        <input id="name" name="name" className="input" defaultValue={defaultName} required {...invalid("name")} />
      </Field>
      <Field label="Currency" name="currency" error={err("currency")}>
        <select id="currency" name="currency" className="input" defaultValue="USD">
          {CURRENCIES_LIST.map((c) => <option key={c}>{c}</option>)}
        </select>
      </Field>
      <TimeZoneAndYearFields timezones={timezones} err={err} />
      <SubmitButton pendingText="Creating…">Create workspace</SubmitButton>
    </ActionForm>
  );
}

export function WorkspaceSettingsForm({ workspace, timezones, disabled, currencyLocked }: {
  workspace: { name: string; currency: string; timezone: string; fiscal_year_start: number };
  timezones: string[];
  disabled: boolean;
  /** True once the workspace has expenses: changing currency would break stored conversions. */
  currencyLocked: boolean;
}) {
  const { state, formAction, pending, err, invalid } = useForm(updateWorkspace);
  return (
    <ActionForm action={formAction} pending={pending} className="flex max-w-xl flex-col gap-4">
      <Messages state={state} />
      <fieldset disabled={disabled} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Workspace name" name="name" error={err("name")}>
            <input id="name" name="name" className="input" defaultValue={workspace.name} required {...invalid("name")} />
          </Field>
          <Field
            label="Currency"
            name="currency"
            error={err("currency")}
            hint={currencyLocked
              ? "Fixed: this workspace has expenses, and totals are kept in this currency."
              : "Totals and budgets are kept in this currency. It's fixed once the first expense is recorded."}
          >
            {currencyLocked ? (
              <>
                <input type="hidden" name="currency" value={workspace.currency} />
                <input id="currency" className="input" value={workspace.currency} disabled readOnly />
              </>
            ) : (
              <select id="currency" name="currency" className="input" defaultValue={workspace.currency}>
                {CURRENCIES_LIST.map((c) => <option key={c}>{c}</option>)}
              </select>
            )}
          </Field>
        </div>
        <TimeZoneAndYearFields timezones={timezones} timezone={workspace.timezone} fiscalYearStart={workspace.fiscal_year_start} err={err} />
        {!disabled && <div><SubmitButton pendingText="Saving…">Save settings</SubmitButton></div>}
      </fieldset>
    </ActionForm>
  );
}

export function TransferOwnershipForm({ candidates }: { candidates: { id: string; name: string; role: string }[] }) {
  const { state, formAction, pending, err } = useForm(transferOwnership);
  const [confirming, setConfirming] = useState(false);
  if (candidates.length === 0) {
    return <p className="text-sm text-ink-2">Invite someone first. Ownership can only go to an existing member.</p>;
  }
  return (
    <ActionForm action={formAction} pending={pending} className="flex flex-col gap-3">
      <Messages state={state} />
      <div className="flex flex-wrap items-end gap-2">
        <Field label="New owner" name="userId" error={err("userId")}>
          <select id="userId" name="userId" className="input" defaultValue="">
            <option value="" disabled>Choose a member</option>
            {candidates.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.role})</option>)}
          </select>
        </Field>
        {confirming ? (
          <>
            <SubmitButton className="btn btn-danger" pendingText="Transferring…">Yes, transfer ownership</SubmitButton>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)}>Cancel</button>
          </>
        ) : (
          <button type="button" className="btn btn-secondary" onClick={() => setConfirming(true)}>Transfer…</button>
        )}
      </div>
      <p className="text-xs text-ink-3">You&apos;ll become an admin. Only the new owner can change roles or settings after this.</p>
    </ActionForm>
  );
}

export function InviteForm({ canInviteAdmin }: { canInviteAdmin: boolean }) {
  const { state, formAction, pending } = useForm(createInvite);
  return (
    <ActionForm action={formAction} pending={pending} className="flex flex-col gap-3">
      <Messages state={state} />
      <div className="flex flex-wrap items-end gap-2">
        <Field label="New member's role" name="role">
          <select id="role" name="role" className="input" defaultValue="member">
            {canInviteAdmin && <option value="admin">Admin</option>}
            <option value="approver">Approver</option>
            <option value="member">Member</option>
            <option value="viewer">Viewer (read-only)</option>
          </select>
        </Field>
        <SubmitButton pendingText="Creating…">Create invite link</SubmitButton>
      </div>
    </ActionForm>
  );
}

// ---------- expenses ----------

export type TxDefaults = {
  id?: string;
  amount?: string;
  currency?: string;
  fx_rate?: string;
  occurred_on?: string;
  payee?: string;
  method?: string;
  category_id?: string | null;
  notes?: string | null;
  tags?: string;
};

type ExpenseFormProps = {
  categories: Category[];
  defaults?: TxDefaults;
  /** The workspace's currency; totals are kept in it. */
  currency: string;
  /** Today in the workspace's timezone (default date). */
  today: string;
  customMethods: string[];
  saved?: boolean;
};

/** Add or correct an expense. New expenses get a quick-add line above the form. */
export function TransactionForm(props: ExpenseFormProps) {
  const editing = Boolean(props.defaults?.id);
  const [prefill, setPrefill] = useState<TxDefaults | undefined>(undefined);
  const [formKey, setFormKey] = useState(0);
  return (
    <div className="flex flex-col gap-4">
      {!editing && (
        <QuickAdd
          context={{ today: props.today, categories: props.categories, customMethods: props.customMethods }}
          onFill={(d) => {
            setPrefill(d);
            setFormKey((k) => k + 1); // re-mount the form with the parsed values
          }}
        />
      )}
      <ExpenseForm key={formKey} {...props} defaults={prefill ?? props.defaults} />
    </div>
  );
}

function QuickAdd({ context, onFill }: { context: QuickAddContext; onFill: (d: TxDefaults) => void }) {
  const [text, setText] = useState("");
  const [filled, setFilled] = useState<string | null>(null);
  function fill() {
    const r = parseQuickAdd(text, context);
    onFill({
      amount: r.amount, currency: r.currency, payee: r.payee, method: r.method, category_id: r.categoryId,
      occurred_on: r.date, tags: r.tags.length ? tagsToInput(r.tags) : undefined,
    });
    const found = [r.amount && "amount", r.currency && "currency", r.payee && "payee", r.method && "method",
      r.categoryId && "category", r.date && "date", r.tags.length && "tags"].filter(Boolean);
    setFilled(found.length ? `Filled in ${found.join(", ")}. Check them, then save.` : "Couldn't read that line — fill in the form below.");
  }
  return (
    <div className="rounded-lg border border-line bg-surface-2 p-3">
      <label htmlFor="quick-add" className="text-sm font-medium">Quick add</label>
      <div className="mt-1 flex gap-2">
        <input
          id="quick-add"
          className="input"
          placeholder="e.g. 1200 lunch mpesa yesterday #team"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              fill();
            }
          }}
        />
        <button type="button" className="btn btn-secondary" onClick={fill} disabled={!text.trim()}>Fill in</button>
      </div>
      <p className="mt-1 text-xs text-ink-3" role="status">
        {filled ?? "Type the amount, who you paid and how, in any order. Nothing is saved until you press Save."}
      </p>
    </div>
  );
}

function ExpenseForm({ categories, defaults, currency: wsCurrency, today: todayDate, customMethods, saved }: ExpenseFormProps) {
  const editing = Boolean(defaults?.id);
  const { state, formAction, pending, err, invalid } = useForm(editing ? editTransactionAction : createTransactionAction);
  const [currency, setCurrency] = useState(defaults?.currency ?? wsCurrency);
  const [amount, setAmount] = useState(defaults?.amount ?? "");
  const [rate, setRate] = useState(defaults?.fx_rate ?? "");
  const foreign = currency !== wsCurrency;
  const minor = parseAmount(amount, currency);
  const rateValue = parseRate(rate);
  const preview = foreign && minor !== null && rateValue !== null ? formatMoney(convertMinor(minor, currency, wsCurrency, rateValue), wsCurrency) : null;
  const decimals = currencyExponent(currency);

  return (
    <ActionForm action={formAction} pending={pending} className="flex flex-col gap-4">
      {saved && !state && <Notice tone="good">Saved. Record the next one below.</Notice>}
      <Messages state={state} />
      {state?.duplicates && (
        <div role="alert" className="rounded-lg border border-warn/30 bg-warn-soft p-3 text-sm text-warn">
          <p className="font-medium">This looks like it may already be recorded:</p>
          <ul className="mt-1 list-inside list-disc">
            {state.duplicates.map((d) => (
              <li key={d.id}>
                <Link href={`/transactions/${d.id}`} target="_blank" className="underline">
                  {formatMoney(d.amount_minor, d.currency)} to {d.payee}
                </Link>{" "}
                on {d.occurred_on}, recorded by {d.created_by_name}
              </li>
            ))}
          </ul>
          <div className="mt-2 flex gap-2">
            <SubmitButton className="btn btn-secondary btn-sm" name="confirm_duplicate" value="1" pendingText="Saving…">
              Save anyway — it&apos;s a separate expense
            </SubmitButton>
          </div>
        </div>
      )}
      {editing && <input type="hidden" name="id" value={defaults!.id} />}
      <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
        <Field label="Amount" name="amount" error={err("amount")}>
          <input
            id="amount" name="amount" inputMode="decimal" className="input tabular"
            placeholder={decimals === 0 ? "0" : `0.${"0".repeat(decimals)}`}
            value={amount} onChange={(e) => setAmount(e.target.value)}
            required autoFocus={!editing && !defaults} {...invalid("amount")}
          />
        </Field>
        <Field label="Currency" name="currency" error={err("currency")}>
          <select id="currency" name="currency" className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES_LIST.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
      </div>
      {foreign && (
        <Field
          label={`Exchange rate: 1 ${currency} = how many ${wsCurrency}?`}
          name="fx_rate"
          error={err("fx_rate")}
          hint={preview ? `= ${preview}. Totals and budgets use this amount.` : "Use the rate you actually paid (check your bank or M-Pesa message)."}
        >
          <input
            id="fx_rate" name="fx_rate" inputMode="decimal" className="input tabular" placeholder="e.g. 129.45"
            value={rate} onChange={(e) => setRate(e.target.value)} required {...invalid("fx_rate")}
          />
        </Field>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Date" name="occurred_on" error={err("occurred_on")}>
          <input id="occurred_on" name="occurred_on" type="date" className="input" defaultValue={defaults?.occurred_on ?? todayDate} required {...invalid("occurred_on")} />
        </Field>
        <Field label="Paid to" name="payee" error={err("payee")}>
          <input id="payee" name="payee" className="input" placeholder="Shop, person or company" defaultValue={defaults?.payee} required {...invalid("payee")} />
        </Field>
        <Field label="Category" name="category_id" error={err("category_id")}>
          <select id="category_id" name="category_id" className="input" defaultValue={defaults?.category_id ?? ""}>
            <option value="">Uncategorized</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}{c.archived ? " (archived)" : ""}</option>)}
          </select>
        </Field>
        <Field label="Payment method" name="method" error={err("method")}>
          <select id="method" name="method" className="input" defaultValue={defaults?.method ?? "Mobile money"}>
            <optgroup label="Common">
              {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
            </optgroup>
            {customMethods.length > 0 && (
              <optgroup label="This workspace">
                {customMethods.map((m) => <option key={m}>{m}</option>)}
              </optgroup>
            )}
            {defaults?.method && ![...PAYMENT_METHODS, ...customMethods].includes(defaults.method) && (
              <option>{defaults.method}</option>
            )}
          </select>
        </Field>
      </div>
      <Field label="Tags" name="tags" error={err("tags")} hint="Optional. Group expenses across categories, e.g. #trip-mombasa #q3-event">
        <input id="tags" name="tags" className="input" placeholder="#trip-mombasa" defaultValue={defaults?.tags ?? ""} {...invalid("tags")} />
      </Field>
      <Field label="Notes" name="notes" hint="Optional — receipt number, what it was for, who it was shared with.">
        <textarea id="notes" name="notes" rows={2} className="input" defaultValue={defaults?.notes ?? ""} />
      </Field>
      {editing && (
        <Field label="Reason for change" name="reason" error={err("reason")} hint="Required. The original values and your reason are kept permanently.">
          <input id="reason" name="reason" className="input" placeholder="e.g. Typo in amount — receipt says 1,250" required {...invalid("reason")} />
        </Field>
      )}
      <div className="flex flex-wrap gap-2">
        <SubmitButton pendingText="Saving…">{editing ? "Save changes" : "Save expense"}</SubmitButton>
        {!editing && (
          <SubmitButton className="btn btn-secondary" name="intent" value="another" pendingText="Saving…">
            Save and add another
          </SubmitButton>
        )}
      </div>
    </ActionForm>
  );
}

/** Archive (stored as "voided") or restore an expense, with a reason that's kept forever. */
export function StatusForm({ id, status }: { id: string; status: "active" | "voided" }) {
  const { state, formAction, pending, err, invalid } = useForm(setStatusAction);
  const archiving = status === "active";
  return (
    <ActionForm action={formAction} pending={pending} className="flex flex-col gap-3">
      <Messages state={state} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={archiving ? "voided" : "active"} />
      <Field
        label={archiving ? "Reason for archiving" : "Reason for restoring"}
        name={`reason-${status}`}
        error={err("reason")}
        hint={archiving ? "Archived expenses stop counting toward totals. Nothing is erased, and it can be restored." : undefined}
      >
        <input id={`reason-${status}`} name="reason" className="input" placeholder={archiving ? "e.g. Duplicate entry" : "e.g. Archived by mistake"} required {...invalid("reason")} />
      </Field>
      <div>
        <SubmitButton className={archiving ? "btn btn-danger" : "btn btn-secondary"} pendingText="Saving…">
          {archiving ? "Archive expense" : "Restore expense"}
        </SubmitButton>
      </div>
    </ActionForm>
  );
}

// ---------- bills ----------

export type BillDefaults = {
  id?: string;
  name?: string;
  amount?: string;
  category_id?: string | null;
  payee?: string | null;
  next_due_on?: string;
  recurrence?: string;
  remind_days_before?: number;
  assignee_id?: string | null;
  notes?: string | null;
};

export function BillForm({ categories, members, defaults, currency, onDone }: {
  categories: Category[];
  members: Member[];
  defaults?: BillDefaults;
  currency: string;
  onDone?: () => void;
}) {
  const { state, formAction, pending, err, invalid } = useForm(saveBill);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.success && !defaults?.id) {
      ref.current?.reset();
      onDone?.();
    }
  }, [state, defaults?.id, onDone]);
  return (
    <ActionForm ref={ref} action={formAction} pending={pending} className="flex flex-col gap-4">
      <Messages state={state} />
      {defaults?.id && <input type="hidden" name="id" value={defaults.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="What is it?" name="name" error={err("name")}>
          <input id="name" name="name" className="input" placeholder="Rent, electricity, school fees…" defaultValue={defaults?.name} required {...invalid("name")} />
        </Field>
        <Field label={`Amount (${currency})`} name="amount" error={err("amount")}>
          <input id="amount" name="amount" inputMode="decimal" className="input tabular" placeholder="0.00" defaultValue={defaults?.amount} required {...invalid("amount")} />
        </Field>
        <Field label="Next due date" name="next_due_on" error={err("next_due_on")}>
          <input id="next_due_on" name="next_due_on" type="date" className="input" defaultValue={defaults?.next_due_on ?? today()} required {...invalid("next_due_on")} />
        </Field>
        <Field label="Repeats" name="recurrence" error={err("recurrence")}>
          <select id="recurrence" name="recurrence" className="input" defaultValue={defaults?.recurrence ?? "monthly"}>
            {Object.entries(RECURRENCE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field label="Remind everyone" name="remind_days_before" error={err("remind_days_before")}>
          <select id="remind_days_before" name="remind_days_before" className="input" defaultValue={String(defaults?.remind_days_before ?? 3)}>
            {[0, 1, 2, 3, 5, 7, 14, 30].map((d) => (
              <option key={d} value={d}>{d === 0 ? "On the due date" : `${d} day${d > 1 ? "s" : ""} before`}</option>
            ))}
          </select>
        </Field>
        <Field label="Responsible person" name="assignee_id" error={err("assignee_id")}>
          <select id="assignee_id" name="assignee_id" className="input" defaultValue={defaults?.assignee_id ?? ""}>
            <option value="">Anyone</option>
            {members.filter((m) => m.role !== "viewer").map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </Field>
        <Field label="Category" name="category_id" error={err("category_id")}>
          <select id="category_id" name="category_id" className="input" defaultValue={defaults?.category_id ?? ""}>
            <option value="">Uncategorized</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Pay to" name="payee" hint="Optional — defaults to the name">
          <input id="payee" name="payee" className="input" defaultValue={defaults?.payee ?? ""} />
        </Field>
      </div>
      <Field label="Notes" name="notes" hint="Account number, paybill, where to pay…">
        <textarea id="notes" name="notes" rows={2} className="input" defaultValue={defaults?.notes ?? ""} />
      </Field>
      <div><SubmitButton pendingText="Saving…">{defaults?.id ? "Save payment" : "Schedule payment"}</SubmitButton></div>
    </ActionForm>
  );
}

export function PayBillForm({ id, amount, currency }: { id: string; amount: string; currency: string }) {
  const { state, formAction, pending, err, invalid } = useForm(payBill);
  const [open, setOpen] = useState(false);
  const [handled, setHandled] = useState<ActionState>(undefined);
  if (state?.success && handled !== state) {
    // Collapse after a successful payment; the next cycle can be paid from the same row.
    setHandled(state);
    setOpen(false);
  }
  if (!open) {
    return (
      <div className="flex flex-col items-start gap-2">
        {state?.success && <Notice tone="good">{state.success}</Notice>}
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>Mark paid</button>
      </div>
    );
  }
  return (
    <ActionForm action={formAction} pending={pending} className="flex w-full flex-col gap-3 rounded-lg border border-line bg-surface-2 p-3">
      <Messages state={state} />
      <input type="hidden" name="id" value={id} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={`Amount paid (${currency})`} name={`amount-${id}`} error={err("amount")}>
          <input id={`amount-${id}`} name="amount" inputMode="decimal" className="input tabular" defaultValue={amount} required {...invalid("amount")} />
        </Field>
        <Field label="Paid on" name={`paid_on-${id}`} error={err("paid_on")}>
          <input id={`paid_on-${id}`} name="paid_on" type="date" className="input" defaultValue={today()} required />
        </Field>
        <Field label="Method" name={`method-${id}`} error={err("method")}>
          <select id={`method-${id}`} name="method" className="input" defaultValue="Bank transfer">
            {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
          </select>
        </Field>
      </div>
      <div className="flex gap-2">
        <SubmitButton className="btn btn-primary btn-sm" pendingText="Recording…">Record payment</SubmitButton>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </ActionForm>
  );
}

// ---------- categories ----------

export function CategoryForm({ defaults, currency }: {
  defaults?: { id: string; name: string; color: string; budget: string };
  currency: string;
}) {
  const { state, formAction, pending, err, invalid } = useForm(saveCategory);
  const [color, setColor] = useState(defaults?.color ?? CATEGORY_COLORS[0]);
  const ref = useRef<HTMLFormElement>(null);
  const suffix = defaults?.id ?? "new";
  useEffect(() => {
    if (state?.success && !defaults?.id) ref.current?.reset();
  }, [state, defaults?.id]);
  return (
    <ActionForm ref={ref} action={formAction} pending={pending} className="flex flex-col gap-3">
      <Messages state={state} />
      {defaults?.id && <input type="hidden" name="id" value={defaults.id} />}
      <input type="hidden" name="color" value={color} />
      <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
        <Field label="Name" name={`name-${suffix}`} error={err("name")}>
          <input id={`name-${suffix}`} name="name" className="input" defaultValue={defaults?.name} required {...invalid("name")} />
        </Field>
        <Field label={`Monthly budget (${currency})`} name={`budget-${suffix}`} error={err("budget")} hint="Optional">
          <input id={`budget-${suffix}`} name="budget" inputMode="decimal" className="input tabular" defaultValue={defaults?.budget} />
        </Field>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium">Color</span>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Category color">
          {CATEGORY_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={color === c}
              aria-label={c}
              onClick={() => setColor(c)}
              className={`size-7 rounded-full border-2 ${color === c ? "border-ink" : "border-transparent"}`}
              style={{ background: c }}
            />
          ))}
        </div>
      </div>
      <div><SubmitButton className="btn btn-primary btn-sm" pendingText="Saving…">{defaults?.id ? "Save" : "Add category"}</SubmitButton></div>
    </ActionForm>
  );
}

// ---------- misc ----------

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-secondary btn-sm"
      onClick={async () => {
        const url = text.startsWith("/") ? window.location.origin + text : text;
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? "Copied!" : label}
    </button>
  );
}

/** Collapsible section whose open state survives server re-renders. */
export function Disclosure({ summary, defaultOpen = false, children, className = "" }: {
  summary: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details className={className} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold">{summary}</summary>
      {children}
    </details>
  );
}

export function PaymentMethodForm() {
  const { state, formAction, pending, err, invalid } = useForm(addPaymentMethod);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.success) ref.current?.reset();
  }, [state]);
  return (
    <ActionForm ref={ref} action={formAction} pending={pending} className="flex flex-col gap-2">
      <Messages state={state} />
      <div className="flex flex-wrap items-end gap-2">
        <Field label="New payment method" name="method-name" error={err("name")}>
          <input id="method-name" name="name" className="input" placeholder="e.g. M-Pesa Till 123456" required {...invalid("name")} />
        </Field>
        <SubmitButton className="btn btn-secondary" pendingText="Adding…">Add</SubmitButton>
      </div>
    </ActionForm>
  );
}
