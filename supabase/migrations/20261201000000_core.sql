-- Ledgerly core schema (Milestone 0 port of the SQLite prototype).
--
-- Principles
--  * Row Level Security on every table, policies written with the table.
--  * Permission checks live in SQL helpers (is_member / has_role) so the app
--    can never "forget" one.
--  * Permanence is enforced here: expenses, versions, audit log, categories
--    and bills cannot be deleted by anyone, including the service role.
--  * Every change to an expense writes a version row, and every change to a
--    tracked table writes an audit row, from triggers the app cannot skip.
--  * Money is stored as bigint minor units (cents) with an ISO currency code.

-- ---------------------------------------------------------------------------
-- Profiles (one per auth user)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id         uuid primary key references auth.users (id),
  name       text not null check (char_length(name) between 1 and 80),
  email      text not null,
  created_at timestamptz not null default now()
);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name, email)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1)),
    new.email
  );
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Workspaces and membership
-- ---------------------------------------------------------------------------
create table public.workspaces (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 2 and 80),
  type       text not null check (type in ('personal', 'family', 'business', 'organization')),
  currency   text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);

create table public.memberships (
  workspace_id uuid not null references public.workspaces (id),
  user_id      uuid not null references public.profiles (id),
  role         text not null check (role in ('owner', 'admin', 'approver', 'member', 'viewer')),
  joined_at    timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id);

create table public.invites (
  code         text primary key default encode(extensions.gen_random_bytes(12), 'hex'),
  workspace_id uuid not null references public.workspaces (id),
  role         text not null check (role in ('admin', 'approver', 'member', 'viewer')),
  created_by   uuid not null default auth.uid() references public.profiles (id),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '7 days',
  revoked_at   timestamptz,
  uses         integer not null default 0
);

-- Permission helpers. SECURITY DEFINER so they can read memberships without
-- recursing through memberships' own RLS policies.
create function public.is_member(ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.workspace_id = ws and m.user_id = (select auth.uid())
  );
$$;

create function public.has_role(ws uuid, roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.role = any (roles)
  );
$$;

-- Keep at least one owner in every workspace.
create function public.protect_last_owner() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
    if (select count(*) from public.memberships
         where workspace_id = old.workspace_id and role = 'owner') <= 1 then
      raise exception 'A workspace must keep at least one owner'
        using errcode = 'check_violation';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger memberships_protect_last_owner before update or delete on public.memberships
for each row execute function public.protect_last_owner();

-- ---------------------------------------------------------------------------
-- Categories and bills
-- ---------------------------------------------------------------------------
create table public.categories (
  id                   uuid primary key default gen_random_uuid(),
  workspace_id         uuid not null references public.workspaces (id),
  name                 text not null check (char_length(name) between 1 and 60),
  color                text not null check (color ~ '^#[0-9a-f]{6}$'),
  monthly_budget_minor bigint check (monthly_budget_minor > 0),
  archived             boolean not null default false,
  created_at           timestamptz not null default now()
);
create index categories_ws_idx on public.categories (workspace_id);

create table public.bills (
  id                 uuid primary key default gen_random_uuid(),
  workspace_id       uuid not null references public.workspaces (id),
  name               text not null check (char_length(name) between 1 and 100),
  amount_minor       bigint not null check (amount_minor > 0),
  category_id        uuid references public.categories (id),
  payee              text,
  next_due_on        date not null,
  recurrence         text not null check (recurrence in ('once', 'weekly', 'monthly', 'quarterly', 'yearly')),
  remind_days_before integer not null default 3 check (remind_days_before between 0 and 60),
  assignee_id        uuid references public.profiles (id),
  notes              text,
  active             boolean not null default true,
  created_by         uuid not null default auth.uid() references public.profiles (id),
  created_at         timestamptz not null default now()
);
create index bills_ws_due_idx on public.bills (workspace_id, next_due_on) where active;

-- ---------------------------------------------------------------------------
-- Expenses, their immutable versions, and the audit log
-- ---------------------------------------------------------------------------
create table public.expenses (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id),
  amount_minor bigint not null check (amount_minor > 0),
  currency     text not null check (currency ~ '^[A-Z]{3}$'),
  category_id  uuid references public.categories (id),
  occurred_on  date not null,
  payee        text not null check (char_length(payee) between 1 and 120),
  method       text not null,
  notes        text,
  bill_id      uuid references public.bills (id),
  status       text not null default 'active' check (status in ('active', 'voided')),
  version      integer not null default 1,
  created_by   uuid not null default auth.uid() references public.profiles (id),
  created_at   timestamptz not null default now(),
  updated_by   uuid not null default auth.uid() references public.profiles (id),
  updated_at   timestamptz not null default now()
);
create index expenses_ws_date_idx on public.expenses (workspace_id, occurred_on desc);
create index expenses_ws_category_idx on public.expenses (workspace_id, category_id);
create index expenses_bill_idx on public.expenses (bill_id) where bill_id is not null;

create table public.expense_versions (
  id           uuid primary key default gen_random_uuid(),
  expense_id   uuid not null references public.expenses (id),
  version      integer not null,
  amount_minor bigint not null,
  currency     text not null,
  category_id  uuid,
  occurred_on  date not null,
  payee        text not null,
  method       text not null,
  notes        text,
  status       text not null,
  change_type  text not null check (change_type in ('created', 'edited', 'voided', 'restored')),
  change_note  text,
  changed_by   uuid references public.profiles (id),
  changed_at   timestamptz not null default now(),
  unique (expense_id, version)
);

create table public.audit_log (
  seq          bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id),
  actor_id     uuid references public.profiles (id),
  entity_type  text not null,
  entity_id    text,
  action       text not null,
  old_data     jsonb,
  new_data     jsonb,
  created_at   timestamptz not null default now()
);
create index audit_log_ws_idx on public.audit_log (workspace_id, seq desc);

-- Expense bookkeeping: identity is immutable, the editor is always the caller,
-- and every content change bumps the version.
create function public.expenses_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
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

  if (new.amount_minor, new.currency, new.category_id, new.occurred_on, new.payee, new.method, new.notes, new.status)
     is not distinct from
     (old.amount_minor, old.currency, old.category_id, old.occurred_on, old.payee, old.method, old.notes, old.status) then
    return null; -- nothing changed: skip the write and its version row
  end if;

  new.version := old.version + 1;
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.updated_at := now();
  return new;
end $$;

create trigger expenses_before_write before insert or update on public.expenses
for each row execute function public.expenses_before_write();

-- Writes the version snapshot. The reason comes from the transaction-local
-- setting app.change_note, set by the RPC functions below.
create function public.expenses_write_version() returns trigger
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
    (expense_id, version, amount_minor, currency, category_id, occurred_on, payee, method, notes,
     status, change_type, change_note, changed_by)
  values
    (new.id, new.version, new.amount_minor, new.currency, new.category_id, new.occurred_on, new.payee,
     new.method, new.notes, new.status, kind, nullif(current_setting('app.change_note', true), ''),
     new.updated_by);
  return null;
end $$;

create trigger expenses_write_version after insert or update on public.expenses
for each row execute function public.expenses_write_version();

-- Generic audit trigger for every tracked table.
create function public.audit_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  entity text;
  old_j jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  new_j jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
begin
  ws := coalesce((new_j ->> 'workspace_id')::uuid, (old_j ->> 'workspace_id')::uuid);
  if tg_table_name = 'workspaces' then
    ws := coalesce((new_j ->> 'id')::uuid, (old_j ->> 'id')::uuid);
  end if;
  entity := coalesce(new_j ->> 'id', old_j ->> 'id', new_j ->> 'code', old_j ->> 'code',
                     new_j ->> 'user_id', old_j ->> 'user_id');
  insert into public.audit_log (workspace_id, actor_id, entity_type, entity_id, action, old_data, new_data)
  values (ws, auth.uid(), tg_table_name, entity, lower(tg_op), old_j, new_j);
  return null;
end $$;

create trigger audit after insert or update or delete on public.workspaces
for each row execute function public.audit_row();
create trigger audit after insert or update or delete on public.memberships
for each row execute function public.audit_row();
create trigger audit after insert or update on public.invites
for each row execute function public.audit_row();
create trigger audit after insert or update on public.categories
for each row execute function public.audit_row();
create trigger audit after insert or update on public.bills
for each row execute function public.audit_row();
create trigger audit after insert or update on public.expenses
for each row execute function public.audit_row();

-- Permanence: nobody (not even the service role) deletes history.
create function public.forbid_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception '% are permanent: %', tg_table_name, tg_argv[0]
    using errcode = 'restrict_violation';
end $$;

create trigger no_delete before delete on public.expenses
for each row execute function public.forbid_change('void them instead');
create trigger no_change before update or delete on public.expense_versions
for each row execute function public.forbid_change('versions are immutable');
create trigger no_change before update or delete on public.audit_log
for each row execute function public.forbid_change('the audit log is append-only');
create trigger no_delete before delete on public.categories
for each row execute function public.forbid_change('archive them instead');
create trigger no_delete before delete on public.bills
for each row execute function public.forbid_change('stop them instead');
create trigger no_delete before delete on public.workspaces
for each row execute function public.forbid_change('workspace deletion is not supported yet');

-- Row triggers don't fire on TRUNCATE, so block it at statement level too.
create trigger no_truncate before truncate on public.expenses
for each statement execute function public.forbid_change('void them instead');
create trigger no_truncate before truncate on public.expense_versions
for each statement execute function public.forbid_change('versions are immutable');
create trigger no_truncate before truncate on public.audit_log
for each statement execute function public.forbid_change('the audit log is append-only');
create trigger no_truncate before truncate on public.categories
for each statement execute function public.forbid_change('archive them instead');
create trigger no_truncate before truncate on public.bills
for each statement execute function public.forbid_change('stop them instead');
create trigger no_truncate before truncate on public.workspaces
for each statement execute function public.forbid_change('workspace deletion is not supported yet');

-- ---------------------------------------------------------------------------
-- Notifications (reminders)
-- ---------------------------------------------------------------------------
create table public.notifications (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id),
  workspace_id uuid not null references public.workspaces (id),
  kind         text not null,
  title        text not null,
  body         text not null,
  link         text,
  dedupe_key   text unique,
  created_at   timestamptz not null default now(),
  read_at      timestamptz
);
create index notifications_user_idx on public.notifications (user_id, read_at);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles         enable row level security;
alter table public.workspaces       enable row level security;
alter table public.memberships      enable row level security;
alter table public.invites          enable row level security;
alter table public.categories       enable row level security;
alter table public.bills            enable row level security;
alter table public.expenses         enable row level security;
alter table public.expense_versions enable row level security;
alter table public.audit_log        enable row level security;
alter table public.notifications    enable row level security;

-- profiles: yourself, and anyone you share a workspace with
create policy profiles_select on public.profiles for select to authenticated using (
  id = (select auth.uid())
  or exists (
    select 1 from public.memberships mine
    join public.memberships theirs on theirs.workspace_id = mine.workspace_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = profiles.id
  )
);
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- workspaces: created through create_workspace(); members read; owners edit
create policy workspaces_select on public.workspaces for select to authenticated
  using (public.is_member(id));
create policy workspaces_update on public.workspaces for update to authenticated
  using (public.has_role(id, array['owner'])) with check (public.has_role(id, array['owner']));

-- memberships: members see the roster; owners change roles/remove; anyone may leave
create policy memberships_select on public.memberships for select to authenticated
  using (public.is_member(workspace_id));
create policy memberships_update on public.memberships for update to authenticated
  using (public.has_role(workspace_id, array['owner']))
  with check (public.has_role(workspace_id, array['owner']));
create policy memberships_delete on public.memberships for delete to authenticated
  using (public.has_role(workspace_id, array['owner']) or user_id = (select auth.uid()));

-- invites: owners and admins; only owners may invite admins
create policy invites_select on public.invites for select to authenticated
  using (public.has_role(workspace_id, array['owner', 'admin']));
create policy invites_insert on public.invites for insert to authenticated with check (
  created_by = (select auth.uid())
  and (public.has_role(workspace_id, array['owner'])
       or (public.has_role(workspace_id, array['admin']) and role <> 'admin'))
);
create policy invites_update on public.invites for update to authenticated
  using (public.has_role(workspace_id, array['owner', 'admin']))
  with check (public.has_role(workspace_id, array['owner', 'admin']));

-- categories: members read; owners/admins manage
create policy categories_select on public.categories for select to authenticated
  using (public.is_member(workspace_id));
create policy categories_insert on public.categories for insert to authenticated
  with check (public.has_role(workspace_id, array['owner', 'admin']));
create policy categories_update on public.categories for update to authenticated
  using (public.has_role(workspace_id, array['owner', 'admin']))
  with check (public.has_role(workspace_id, array['owner', 'admin']));

-- bills: members read; owners/admins manage (paying goes through pay_bill())
create policy bills_select on public.bills for select to authenticated
  using (public.is_member(workspace_id));
create policy bills_insert on public.bills for insert to authenticated
  with check (public.has_role(workspace_id, array['owner', 'admin']) and created_by = (select auth.uid()));
create policy bills_update on public.bills for update to authenticated
  using (public.has_role(workspace_id, array['owner', 'admin']))
  with check (public.has_role(workspace_id, array['owner', 'admin']));

-- expenses: members read; owner/admin/member record; members edit only their own
create policy expenses_select on public.expenses for select to authenticated
  using (public.is_member(workspace_id));
create policy expenses_insert on public.expenses for insert to authenticated with check (
  public.has_role(workspace_id, array['owner', 'admin', 'member'])
  and created_by = (select auth.uid())
);
create policy expenses_update on public.expenses for update to authenticated using (
  public.has_role(workspace_id, array['owner', 'admin'])
  or (public.has_role(workspace_id, array['member']) and created_by = (select auth.uid()))
) with check (
  public.has_role(workspace_id, array['owner', 'admin'])
  or (public.has_role(workspace_id, array['member']) and created_by = (select auth.uid()))
);

-- versions and audit log: read-only for members; written only by triggers
create policy expense_versions_select on public.expense_versions for select to authenticated using (
  exists (select 1 from public.expenses e where e.id = expense_id and public.is_member(e.workspace_id))
);
create policy audit_log_select on public.audit_log for select to authenticated
  using (public.is_member(workspace_id));

-- notifications: your own, in workspaces you still belong to; you may only mark them read
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and public.is_member(workspace_id));
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- Defense in depth: no client role may delete history rows at all.
revoke delete on public.expenses, public.expense_versions, public.audit_log,
  public.categories, public.bills, public.workspaces, public.invites, public.notifications
  from anon, authenticated;
revoke insert, update on public.expense_versions, public.audit_log from anon, authenticated;
revoke all on all tables in schema public from anon;
