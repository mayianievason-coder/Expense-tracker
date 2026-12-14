-- Milestone 1: workspace settings (timezone, fiscal year), archive instead of
-- delete, ownership transfer, and keeping former members' names visible.

-- ---------------------------------------------------------------------------
-- Workspace settings
-- ---------------------------------------------------------------------------
alter table public.workspaces
  add column timezone          text not null default 'UTC',
  add column fiscal_year_start smallint not null default 1 check (fiscal_year_start between 1 and 12),
  add column archived_at       timestamptz;

-- Timezone must be a real IANA name Postgres knows (it's used for "today").
create function public.validate_workspace_timezone() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'Unknown timezone: %', new.timezone using errcode = 'invalid_parameter_value';
  end if;
  return new;
end $$;

create trigger workspaces_validate_timezone before insert or update of timezone on public.workspaces
for each row execute function public.validate_workspace_timezone();

-- ---------------------------------------------------------------------------
-- Archived workspaces are read-only: every write path checks has_role(),
-- so it now also requires the workspace to be active. Reads (is_member) still work.
-- ---------------------------------------------------------------------------
create or replace function public.has_role(ws uuid, roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    join public.workspaces w on w.id = m.workspace_id
    where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.role = any (roles)
      and w.archived_at is null
  );
$$;

-- Owners archive and restore (checked directly, since has_role is false once archived).
create function public.set_workspace_archived(p_ws uuid, p_archived boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.memberships
                  where workspace_id = p_ws and user_id = auth.uid() and role = 'owner') then
    raise exception 'Only owners can archive or restore a workspace' using errcode = 'insufficient_privilege';
  end if;
  update public.workspaces
     set archived_at = case when p_archived then coalesce(archived_at, now()) end
   where id = p_ws;
end $$;

-- Hand ownership to another member; the previous owner becomes an admin.
create function public.transfer_ownership(p_ws uuid, p_new_owner uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_role(p_ws, array['owner']) then
    raise exception 'Only an owner can transfer ownership' using errcode = 'insufficient_privilege';
  end if;
  if p_new_owner = auth.uid() then
    raise exception 'Choose another member' using errcode = 'invalid_parameter_value';
  end if;
  if not exists (select 1 from public.memberships where workspace_id = p_ws and user_id = p_new_owner) then
    raise exception 'That person is not a member of this workspace' using errcode = 'invalid_parameter_value';
  end if;
  update public.memberships set role = 'owner' where workspace_id = p_ws and user_id = p_new_owner;
  update public.memberships set role = 'admin' where workspace_id = p_ws and user_id = auth.uid();
end $$;

-- create_workspace gains timezone and fiscal-year start.
drop function public.create_workspace(text, text, text);

create function public.create_workspace(
  p_name text, p_type text, p_currency text, p_timezone text default 'UTC', p_fiscal_year_start integer default 1
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  defaults text[];
  colors text[] := array['#2a78d6','#eb6834','#1baf7a','#eda100','#e87ba4','#008300','#6250d6','#e34948'];
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = 'insufficient_privilege';
  end if;
  insert into public.workspaces (name, type, currency, timezone, fiscal_year_start, created_by)
  values (p_name, p_type, p_currency, p_timezone, p_fiscal_year_start, auth.uid())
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

-- ---------------------------------------------------------------------------
-- Former members stay visible by name in the history of workspaces they
-- touched: anyone who acted in a workspace, or whose membership is recorded
-- in its audit log, can be seen by that workspace's current members.
-- ---------------------------------------------------------------------------
create index audit_log_actor_idx on public.audit_log (actor_id, workspace_id);
create index audit_log_member_entity_idx on public.audit_log (entity_id, workspace_id) where entity_type = 'memberships';

drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (
  id = (select auth.uid())
  or exists (
    select 1 from public.memberships mine
    join public.memberships theirs on theirs.workspace_id = mine.workspace_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = profiles.id
  )
  or exists (
    select 1 from public.audit_log a
    where public.is_member(a.workspace_id)
      and (a.actor_id = profiles.id
           or (a.entity_type = 'memberships' and a.entity_id = profiles.id::text))
  )
);

revoke execute on function
  public.create_workspace(text, text, text, text, integer),
  public.set_workspace_archived(uuid, boolean),
  public.transfer_ownership(uuid, uuid),
  public.validate_workspace_timezone()
from public, anon;
grant execute on function
  public.create_workspace(text, text, text, text, integer),
  public.set_workspace_archived(uuid, boolean),
  public.transfer_ownership(uuid, uuid)
to authenticated;
