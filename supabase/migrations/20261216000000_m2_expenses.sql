-- Milestone 2: multi-currency expenses (manual FX rate), tags, workspace
-- payment methods, saved filters, duplicate detection, and reports that
-- total in the workspace currency.

-- ---------------------------------------------------------------------------
-- Currency precision (ISO 4217 minor units). Mirrored in src/lib/money.ts;
-- a test checks both agree.
-- ---------------------------------------------------------------------------
create function public.currency_exponent(code text) returns integer
language sql immutable parallel safe set search_path = '' as $$
  select case
    when code in ('BIF','CLP','DJF','GNF','ISK','JPY','KMF','KRW','PYG','RWF','UGX','UYI','VND','VUV','XAF','XOF','XPF') then 0
    when code in ('BHD','IQD','JOD','KWD','LYD','OMR','TND') then 3
    else 2
  end;
$$;

-- Value of an amount in another currency: amount × rate, rounded half away
-- from zero to the target currency's minor unit.
create function public.convert_minor(amount_minor bigint, from_ccy text, to_ccy text, rate numeric)
returns bigint language sql immutable parallel safe set search_path = '' as $$
  select round(
    amount_minor::numeric * rate
      * power(10::numeric, public.currency_exponent(to_ccy) - public.currency_exponent(from_ccy))
  )::bigint;
$$;

-- Tags: lowercase words, digits and hyphens, at most 10 per expense.
create function public.valid_tags(tags text[]) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(cardinality(tags), 0) <= 10
     and not exists (select 1 from unnest(tags) t where t !~ '^[a-z0-9][a-z0-9-]{0,29}$');
$$;

-- ---------------------------------------------------------------------------
-- Expenses: FX rate, amount in the workspace currency, tags
-- ---------------------------------------------------------------------------
alter table public.expenses
  add column fx_rate           numeric(20, 10) not null default 1 check (fx_rate > 0),
  add column base_amount_minor bigint,
  add column tags              text[] not null default '{}' check (public.valid_tags(tags));

-- Existing expenses are all in their workspace's currency.
alter table public.expenses disable trigger user;
update public.expenses set base_amount_minor = amount_minor;
alter table public.expenses enable trigger user;
alter table public.expenses alter column base_amount_minor set not null;

create index expenses_tags_idx on public.expenses using gin (tags);
create index expenses_ws_keyset_idx on public.expenses (workspace_id, occurred_on desc, created_at desc, id desc);

alter table public.expense_versions
  add column fx_rate           numeric(20, 10),
  add column base_amount_minor bigint,
  add column tags              text[];

-- Bookkeeping now also derives the workspace-currency amount. Same-currency
-- expenses always have rate 1; foreign ones use the rate the person entered.
create or replace function public.expenses_before_write() returns trigger
language plpgsql set search_path = '' as $$
declare
  ws_currency text;
begin
  select currency into ws_currency from public.workspaces where id = new.workspace_id;
  if new.currency = ws_currency then
    new.fx_rate := 1;
  end if;
  new.base_amount_minor := public.convert_minor(new.amount_minor, new.currency, ws_currency, new.fx_rate);
  new.tags := coalesce(new.tags, '{}');

  if tg_op = 'INSERT' then
    new.version := 1;
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.updated_by := new.created_by;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  if new.id <> old.id or new.workspace_id <> old.workspace_id
     or new.created_by <> old.created_by or new.created_at <> old.created_at
     or new.bill_id is distinct from old.bill_id then
    raise exception 'Expense identity is immutable';
  end if;

  if (new.amount_minor, new.currency, new.fx_rate, new.category_id, new.occurred_on, new.payee, new.method,
      new.notes, new.status, new.tags)
     is not distinct from
     (old.amount_minor, old.currency, old.fx_rate, old.category_id, old.occurred_on, old.payee, old.method,
      old.notes, old.status, old.tags) then
    return null; -- nothing changed: skip the write and its version row
  end if;

  new.version := old.version + 1;
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.updated_at := now();
  return new;
end $$;

create or replace function public.expenses_write_version() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  kind text;
begin
  kind := case
    when tg_op = 'INSERT' then 'created'
    when new.status <> old.status and new.status = 'voided' then 'voided'
    when new.status <> old.status and new.status = 'active' then 'restored'
    else 'edited'
  end;
  insert into public.expense_versions
    (expense_id, version, amount_minor, currency, fx_rate, base_amount_minor, category_id, occurred_on, payee,
     method, notes, tags, status, change_type, change_note, changed_by)
  values
    (new.id, new.version, new.amount_minor, new.currency, new.fx_rate, new.base_amount_minor, new.category_id,
     new.occurred_on, new.payee, new.method, new.notes, new.tags, new.status, kind,
     nullif(current_setting('app.change_note', true), ''), new.updated_by);
  return null;
end $$;

-- A workspace's currency is fixed once it has expenses: changing it would
-- silently make every stored conversion wrong.
create function public.lock_workspace_currency() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.currency <> old.currency
     and exists (select 1 from public.expenses where workspace_id = new.id) then
    raise exception 'The workspace currency can''t change once expenses are recorded'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger workspaces_lock_currency before update of currency on public.workspaces
for each row execute function public.lock_workspace_currency();

-- ---------------------------------------------------------------------------
-- Editing now covers currency, rate and tags.
-- ---------------------------------------------------------------------------
drop function public.update_expense(uuid, bigint, uuid, date, text, text, text, text);

create function public.update_expense(
  p_id uuid, p_amount_minor bigint, p_currency text, p_fx_rate numeric, p_category_id uuid,
  p_occurred_on date, p_payee text, p_method text, p_notes text, p_tags text[], p_reason text
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  cur public.expenses;
begin
  if coalesce(char_length(trim(p_reason)), 0) < 3 then
    raise exception 'A reason is required' using errcode = 'invalid_parameter_value';
  end if;
  select * into cur from public.expenses where id = p_id;
  if cur.id is null then
    raise exception 'Expense not found' using errcode = 'no_data_found';
  end if;
  if not public.can_edit_expense(cur.workspace_id, cur.created_by) then
    raise exception 'You can only change expenses you recorded' using errcode = 'insufficient_privilege';
  end if;
  if cur.status = 'voided' then
    raise exception 'Restore this expense before editing it' using errcode = 'invalid_parameter_value';
  end if;
  perform set_config('app.change_note', p_reason, true);
  update public.expenses
     set amount_minor = p_amount_minor, currency = p_currency, fx_rate = p_fx_rate, category_id = p_category_id,
         occurred_on = p_occurred_on, payee = p_payee, method = p_method, notes = p_notes,
         tags = coalesce(p_tags, '{}')
   where id = p_id;
  return found;
end $$;

-- ---------------------------------------------------------------------------
-- Possible duplicates: same amount and currency, same payee (ignoring case
-- and spacing), within 2 days, still active.
-- ---------------------------------------------------------------------------
create function public.find_duplicate_expenses(
  p_ws uuid, p_amount_minor bigint, p_currency text, p_payee text, p_occurred_on date, p_exclude uuid default null
) returns table (id uuid, payee text, occurred_on date, amount_minor bigint, currency text, created_by_name text)
language sql stable security invoker set search_path = '' as $$
  select e.id, e.payee, e.occurred_on, e.amount_minor, e.currency, p.name
    from public.expenses e join public.profiles p on p.id = e.created_by
   where e.workspace_id = p_ws and e.status = 'active'
     and e.amount_minor = p_amount_minor and e.currency = p_currency
     and lower(regexp_replace(trim(e.payee), '\s+', ' ', 'g')) = lower(regexp_replace(trim(p_payee), '\s+', ' ', 'g'))
     and e.occurred_on between p_occurred_on - 2 and p_occurred_on + 2
     and (p_exclude is null or e.id <> p_exclude)
   order by e.occurred_on desc
   limit 5;
$$;

-- ---------------------------------------------------------------------------
-- Reports total the workspace-currency amount.
-- ---------------------------------------------------------------------------
drop function public.expense_totals(uuid, date, date, text, uuid, text);

create function public.expense_totals(
  p_ws uuid, p_from date default null, p_to date default null, p_category text default null,
  p_member uuid default null, p_q text default null, p_tag text default null
) returns table (total bigint, count bigint)
language sql stable security invoker set search_path = '' as $$
  select coalesce(sum(e.base_amount_minor), 0)::bigint, count(*)
    from public.expenses e
   where e.workspace_id = p_ws and e.status = 'active'
     and (p_from is null or e.occurred_on >= p_from)
     and (p_to is null or e.occurred_on <= p_to)
     and (p_category is null
          or (p_category = 'none' and e.category_id is null)
          or e.category_id::text = p_category)
     and (p_member is null or e.created_by = p_member)
     and (p_q is null or e.payee ilike '%' || p_q || '%' or e.notes ilike '%' || p_q || '%')
     and (p_tag is null or e.tags @> array[p_tag]);
$$;

create or replace function public.spend_by_category(p_ws uuid, p_from date, p_to date)
returns table (id uuid, name text, color text, budget bigint, total bigint)
language sql stable security invoker set search_path = '' as $$
  select c.id, c.name, c.color, c.monthly_budget_minor, sum(e.base_amount_minor)::bigint
    from public.expenses e left join public.categories c on c.id = e.category_id
   where e.workspace_id = p_ws and e.status = 'active' and e.occurred_on between p_from and p_to
   group by c.id
   order by 5 desc;
$$;

create or replace function public.spend_by_member(p_ws uuid, p_from date, p_to date)
returns table (id uuid, name text, total bigint, count bigint)
language sql stable security invoker set search_path = '' as $$
  select p.id, p.name, sum(e.base_amount_minor)::bigint, count(*)
    from public.expenses e join public.profiles p on p.id = e.created_by
   where e.workspace_id = p_ws and e.status = 'active' and e.occurred_on between p_from and p_to
   group by p.id
   order by 3 desc;
$$;

create or replace function public.monthly_totals(p_ws uuid, p_anchor date, p_months integer default 6)
returns table (month date, total bigint)
language sql stable security invoker set search_path = '' as $$
  with months as (
    select (date_trunc('month', p_anchor) - make_interval(months => g))::date as month
      from generate_series(0, p_months - 1) g
  )
  select m.month, coalesce(sum(e.base_amount_minor), 0)::bigint
    from months m
    left join public.expenses e
      on e.workspace_id = p_ws and e.status = 'active'
     and e.occurred_on >= m.month and e.occurred_on < (m.month + interval '1 month')
   group by m.month
   order by m.month;
$$;

-- ---------------------------------------------------------------------------
-- Workspace payment methods (in addition to the built-in ones)
-- ---------------------------------------------------------------------------
create table public.payment_methods (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id),
  name         text not null check (char_length(trim(name)) between 1 and 40),
  archived     boolean not null default false,
  created_at   timestamptz not null default now()
);
create unique index payment_methods_ws_name_idx on public.payment_methods (workspace_id, lower(trim(name)));

alter table public.payment_methods enable row level security;
create policy payment_methods_select on public.payment_methods for select to authenticated
  using (public.is_member(workspace_id));
create policy payment_methods_insert on public.payment_methods for insert to authenticated
  with check (public.has_role(workspace_id, array['owner', 'admin']));
create policy payment_methods_update on public.payment_methods for update to authenticated
  using (public.has_role(workspace_id, array['owner', 'admin']))
  with check (public.has_role(workspace_id, array['owner', 'admin']));

create trigger audit after insert or update on public.payment_methods
for each row execute function public.audit_row();
create trigger no_delete before delete on public.payment_methods
for each row execute function public.forbid_change('archive them instead');
create trigger no_truncate before truncate on public.payment_methods
for each statement execute function public.forbid_change('archive them instead');

-- ---------------------------------------------------------------------------
-- Saved filters: personal shortcuts for the expense list
-- ---------------------------------------------------------------------------
create table public.saved_filters (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id),
  user_id      uuid not null default auth.uid() references public.profiles (id),
  name         text not null check (char_length(trim(name)) between 1 and 40),
  query        text not null check (char_length(query) <= 1000),
  created_at   timestamptz not null default now()
);
create index saved_filters_user_idx on public.saved_filters (user_id, workspace_id);

alter table public.saved_filters enable row level security;
create policy saved_filters_select on public.saved_filters for select to authenticated
  using (user_id = (select auth.uid()) and public.is_member(workspace_id));
create policy saved_filters_insert on public.saved_filters for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_member(workspace_id));
create policy saved_filters_delete on public.saved_filters for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke delete on public.payment_methods from anon, authenticated;
revoke update on public.saved_filters from authenticated;
revoke all on public.payment_methods, public.saved_filters from anon;

revoke execute on function
  public.currency_exponent(text), public.convert_minor(bigint, text, text, numeric), public.valid_tags(text[]),
  public.lock_workspace_currency(),
  public.update_expense(uuid, bigint, text, numeric, uuid, date, text, text, text, text[], text),
  public.find_duplicate_expenses(uuid, bigint, text, text, date, uuid),
  public.expense_totals(uuid, date, date, text, uuid, text, text)
from public, anon;
grant execute on function
  public.currency_exponent(text), public.convert_minor(bigint, text, text, numeric), public.valid_tags(text[]),
  public.update_expense(uuid, bigint, text, numeric, uuid, date, text, text, text, text[], text),
  public.find_duplicate_expenses(uuid, bigint, text, text, date, uuid),
  public.expense_totals(uuid, date, date, text, uuid, text, text)
to authenticated;
