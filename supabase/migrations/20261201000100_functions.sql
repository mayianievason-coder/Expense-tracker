-- RPC functions for operations that span several rows or need a reason
-- recorded with the change. Functions are SECURITY INVOKER (RLS applies)
-- unless noted; SECURITY DEFINER ones check permissions explicitly.

-- Removing someone from a workspace unassigns their bills.
create function public.unassign_removed_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.bills set assignee_id = null
   where workspace_id = old.workspace_id and assignee_id = old.user_id;
  return old;
end $$;

create trigger memberships_unassign after delete on public.memberships
for each row execute function public.unassign_removed_member();

-- ---------------------------------------------------------------------------
-- Workspaces and invites
-- ---------------------------------------------------------------------------
create function public.create_workspace(p_name text, p_type text, p_currency text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  defaults text[];
  colors text[] := array['#2a78d6','#eb6834','#1baf7a','#eda100','#e87ba4','#008300','#6250d6','#e34948'];
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = 'insufficient_privilege';
  end if;
  insert into public.workspaces (name, type, currency, created_by)
  values (p_name, p_type, p_currency, auth.uid())
  returning id into ws;
  insert into public.memberships (workspace_id, user_id, role) values (ws, auth.uid(), 'owner');

  defaults := case p_type
    when 'personal' then array['Groceries','Housing','Utilities','Transport','Dining out','Health','Entertainment','Other']
    when 'family' then array['Groceries','Housing','Utilities','School fees','Transport','Health','Household','Other']
    when 'business' then array['Payroll','Rent','Utilities','Supplies','Software','Travel','Marketing','Other']
    else array['Programs','Events','Rent','Utilities','Supplies','Travel','Staff','Other']
  end;
  for i in 1 .. array_length(defaults, 1) loop
    insert into public.categories (workspace_id, name, color)
    values (ws, defaults[i], colors[((i - 1) % 8) + 1]);
  end loop;
  return ws;
end $$;

-- What a (possibly non-member) user may learn about an invite before joining.
create function public.get_invite(p_code text)
returns table (workspace_id uuid, workspace_name text, workspace_type text, role text,
               inviter_name text, valid boolean, already_member boolean)
language sql stable security definer set search_path = '' as $$
  select w.id, w.name, w.type, i.role, p.name,
         i.revoked_at is null and i.expires_at > now(),
         exists (select 1 from public.memberships m where m.workspace_id = w.id and m.user_id = auth.uid())
    from public.invites i
    join public.workspaces w on w.id = i.workspace_id
    join public.profiles p on p.id = i.created_by
   where i.code = p_code and auth.uid() is not null;
$$;

create function public.accept_invite(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  inv public.invites;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = 'insufficient_privilege';
  end if;
  select * into inv from public.invites where code = p_code for update;
  if inv.code is null or inv.revoked_at is not null or inv.expires_at <= now() then
    raise exception 'This invite link is not valid' using errcode = 'invalid_parameter_value';
  end if;
  if not exists (select 1 from public.memberships where workspace_id = inv.workspace_id and user_id = auth.uid()) then
    insert into public.memberships (workspace_id, user_id, role) values (inv.workspace_id, auth.uid(), inv.role);
    update public.invites set uses = uses + 1 where code = p_code;
  end if;
  return inv.workspace_id;
end $$;

-- ---------------------------------------------------------------------------
-- Expenses
-- ---------------------------------------------------------------------------

-- Owners/admins may change any expense; members only the ones they recorded.
create function public.can_edit_expense(p_ws uuid, p_created_by uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select public.has_role(p_ws, array['owner', 'admin'])
      or (public.has_role(p_ws, array['member']) and p_created_by = auth.uid());
$$;

-- Edit with a required reason. Returns false when nothing changed.
create function public.update_expense(
  p_id uuid, p_amount_minor bigint, p_category_id uuid, p_occurred_on date,
  p_payee text, p_method text, p_notes text, p_reason text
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
     set amount_minor = p_amount_minor, category_id = p_category_id, occurred_on = p_occurred_on,
         payee = p_payee, method = p_method, notes = p_notes
   where id = p_id;
  return found;
end $$;

-- Void or restore with a required reason. Returns false when already in that state.
create function public.set_expense_status(p_id uuid, p_status text, p_reason text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  cur public.expenses;
begin
  if p_status not in ('active', 'voided') then
    raise exception 'Unknown status' using errcode = 'invalid_parameter_value';
  end if;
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
  perform set_config('app.change_note', p_reason, true);
  update public.expenses set status = p_status where id = p_id and status <> p_status;
  return found;
end $$;

-- ---------------------------------------------------------------------------
-- Bills
-- ---------------------------------------------------------------------------
create function public.next_occurrence(d date, recurrence text) returns date
language sql immutable set search_path = '' as $$
  select case recurrence
    when 'weekly' then d + 7
    when 'monthly' then (d + interval '1 month')::date     -- Jan 31 -> Feb 28/29
    when 'quarterly' then (d + interval '3 months')::date
    when 'yearly' then (d + interval '1 year')::date
    else null
  end;
$$;

-- Record a payment for a bill: creates the expense, rolls the bill forward,
-- and clears that occurrence's reminders. Members may pay; viewers may not.
create function public.pay_bill(
  p_bill_id uuid, p_amount_minor bigint, p_paid_on date, p_method text, p_notes text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  b public.bills;
  ws_currency text;
  expense_id uuid;
  nxt date;
begin
  select * into b from public.bills where id = p_bill_id for update;
  if b.id is null or not b.active then
    raise exception 'This payment is no longer active' using errcode = 'no_data_found';
  end if;
  if not public.has_role(b.workspace_id, array['owner', 'admin', 'member']) then
    raise exception 'You do not have permission to pay bills here' using errcode = 'insufficient_privilege';
  end if;
  select currency into ws_currency from public.workspaces where id = b.workspace_id;

  perform set_config('app.change_note', format('Paid scheduled bill "%s"', b.name), true);
  insert into public.expenses
    (workspace_id, amount_minor, currency, category_id, occurred_on, payee, method, notes, bill_id, created_by, updated_by)
  values
    (b.workspace_id, p_amount_minor, ws_currency, b.category_id, p_paid_on, coalesce(nullif(b.payee, ''), b.name),
     p_method, coalesce(nullif(p_notes, ''), format('Payment for %s due %s', b.name, to_char(b.next_due_on, 'FMDD Mon YYYY'))),
     b.id, auth.uid(), auth.uid())
  returning id into expense_id;

  nxt := public.next_occurrence(b.next_due_on, b.recurrence);
  if nxt is null then
    update public.bills set active = false where id = b.id;
  else
    update public.bills set next_due_on = nxt where id = b.id;
  end if;

  update public.notifications set read_at = now()
   where read_at is null and dedupe_key like format('bill:%s:%s:%%', b.id, b.next_due_on);
  return expense_id;
end $$;

-- ---------------------------------------------------------------------------
-- Read models for the dashboard and lists (RLS applies)
-- ---------------------------------------------------------------------------
create function public.expense_totals(
  p_ws uuid, p_from date default null, p_to date default null, p_category text default null,
  p_member uuid default null, p_q text default null
) returns table (total bigint, count bigint)
language sql stable security invoker set search_path = '' as $$
  select coalesce(sum(e.amount_minor), 0)::bigint, count(*)
    from public.expenses e
   where e.workspace_id = p_ws and e.status = 'active'
     and (p_from is null or e.occurred_on >= p_from)
     and (p_to is null or e.occurred_on <= p_to)
     and (p_category is null
          or (p_category = 'none' and e.category_id is null)
          or e.category_id::text = p_category)
     and (p_member is null or e.created_by = p_member)
     and (p_q is null or e.payee ilike '%' || p_q || '%' or e.notes ilike '%' || p_q || '%');
$$;

create function public.spend_by_category(p_ws uuid, p_from date, p_to date)
returns table (id uuid, name text, color text, budget bigint, total bigint)
language sql stable security invoker set search_path = '' as $$
  select c.id, c.name, c.color, c.monthly_budget_minor, sum(e.amount_minor)::bigint
    from public.expenses e left join public.categories c on c.id = e.category_id
   where e.workspace_id = p_ws and e.status = 'active' and e.occurred_on between p_from and p_to
   group by c.id
   order by 5 desc;
$$;

create function public.spend_by_member(p_ws uuid, p_from date, p_to date)
returns table (id uuid, name text, total bigint, count bigint)
language sql stable security invoker set search_path = '' as $$
  select p.id, p.name, sum(e.amount_minor)::bigint, count(*)
    from public.expenses e join public.profiles p on p.id = e.created_by
   where e.workspace_id = p_ws and e.status = 'active' and e.occurred_on between p_from and p_to
   group by p.id
   order by 3 desc;
$$;

create function public.monthly_totals(p_ws uuid, p_anchor date, p_months integer default 6)
returns table (month date, total bigint)
language sql stable security invoker set search_path = '' as $$
  with months as (
    select (date_trunc('month', p_anchor) - make_interval(months => g))::date as month
      from generate_series(0, p_months - 1) g
  )
  select m.month, coalesce(sum(e.amount_minor), 0)::bigint
    from months m
    left join public.expenses e
      on e.workspace_id = p_ws and e.status = 'active'
     and e.occurred_on >= m.month and e.occurred_on < (m.month + interval '1 month')
   group by m.month
   order by m.month;
$$;

-- Lock down function execution: no anonymous access to any of these.
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.is_member(uuid), public.has_role(uuid, text[]), public.can_edit_expense(uuid, uuid),
  public.create_workspace(text, text, text), public.get_invite(text), public.accept_invite(text),
  public.update_expense(uuid, bigint, uuid, date, text, text, text, text),
  public.set_expense_status(uuid, text, text), public.next_occurrence(date, text),
  public.pay_bill(uuid, bigint, date, text, text),
  public.expense_totals(uuid, date, date, text, uuid, text),
  public.spend_by_category(uuid, date, date), public.spend_by_member(uuid, date, date),
  public.monthly_totals(uuid, date, integer)
to authenticated;
