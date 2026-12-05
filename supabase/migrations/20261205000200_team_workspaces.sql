begin;

create schema if not exists laundryloop_private;
revoke all on schema laundryloop_private from public, anon, authenticated;
grant usage on schema laundryloop_private to authenticated;

create table public.team_workspaces (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  state jsonb not null check (
    pg_catalog.jsonb_typeof(state) = 'object'
    and coalesce(state -> 'schemaVersion' = '1'::jsonb, false)
    and pg_catalog.octet_length(state::text) <= 3500000
  ),
  version bigint not null default 1 check (version >= 1),
  write_id uuid,
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);

create table public.team_workspace_members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  workspace_id uuid not null references public.team_workspaces (id) on delete cascade
);

alter table public.team_workspaces enable row level security;
alter table public.team_workspace_members enable row level security;

revoke all on public.team_workspaces, public.team_workspace_members from public, anon, authenticated;
grant select on public.team_workspaces, public.team_workspace_members to authenticated;
grant update (state, write_id) on public.team_workspaces to authenticated;

create policy "Read own team membership" on public.team_workspace_members
  for select to authenticated using (user_id = (select auth.uid()));

create policy "Read joined team workspace" on public.team_workspaces
  for select to authenticated using (
    id = (select workspace_id from public.team_workspace_members where user_id = (select auth.uid()))
  );

create policy "Update joined team workspace" on public.team_workspaces
  for update to authenticated using (
    id = (select workspace_id from public.team_workspace_members where user_id = (select auth.uid()))
  ) with check (
    id = (select workspace_id from public.team_workspace_members where user_id = (select auth.uid()))
  );

create function laundryloop_private.bump_team_workspace_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.version := old.version + 1;
  new.updated_at := greatest(pg_catalog.clock_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end;
$$;

revoke execute on function laundryloop_private.bump_team_workspace_version() from public, anon, authenticated;
create trigger bump_team_workspace_version before update on public.team_workspaces
  for each row execute function laundryloop_private.bump_team_workspace_version();

create function laundryloop_private.create_team_workspace(initial_state jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  member_id uuid := auth.uid();
  team_id uuid;
begin
  if member_id is null then
    raise exception 'Sign in to create a team workspace.' using errcode = '42501';
  end if;

  -- Create and join use the same per-identity transaction lock.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(member_id::text, 901127));
  select workspace_id into team_id from public.team_workspace_members where user_id = member_id;
  if found then
    return team_id;
  end if;

  insert into public.team_workspaces (state) values (initial_state) returning id into team_id;
  insert into public.team_workspace_members (user_id, workspace_id) values (member_id, team_id);
  return team_id;
end;
$$;

create function laundryloop_private.join_team_workspace(invite_code uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  member_id uuid := auth.uid();
begin
  if member_id is null then
    raise exception 'Sign in to join a team workspace.' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(member_id::text, 901127));
  if not exists (select 1 from public.team_workspaces where id = invite_code) then
    raise exception 'This team join code is invalid.' using errcode = '22023';
  end if;

  insert into public.team_workspace_members (user_id, workspace_id) values (member_id, invite_code)
  on conflict (user_id) do update set workspace_id = excluded.workspace_id;
  return invite_code;
end;
$$;

create function public.create_laundryloop_workspace(initial_state jsonb)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select laundryloop_private.create_team_workspace(initial_state);
$$;

create function public.join_laundryloop_workspace(invite_code uuid)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select laundryloop_private.join_team_workspace(invite_code);
$$;

revoke execute on function laundryloop_private.create_team_workspace(jsonb),
  laundryloop_private.join_team_workspace(uuid), public.create_laundryloop_workspace(jsonb),
  public.join_laundryloop_workspace(uuid) from public, anon, authenticated;
grant execute on function laundryloop_private.create_team_workspace(jsonb),
  laundryloop_private.join_team_workspace(uuid), public.create_laundryloop_workspace(jsonb),
  public.join_laundryloop_workspace(uuid) to authenticated;

commit;
