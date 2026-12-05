begin;

create table if not exists public.demo_workspaces (
  user_id uuid primary key references auth.users (id) on delete cascade,
  schema_version integer not null check (schema_version = 1),
  state jsonb not null check (
    jsonb_typeof(state) = 'object'
    and coalesce(state -> 'ws' ->> 'schemaVersion' = '1', false)
    and octet_length(state::text) <= 3500000
  ),
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.demo_workspaces enable row level security;

revoke all on table public.demo_workspaces from public, anon, authenticated;
grant select, insert, update on table public.demo_workspaces to authenticated;

drop policy if exists "Read own demo workspace" on public.demo_workspaces;
create policy "Read own demo workspace" on public.demo_workspaces for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Insert own demo workspace" on public.demo_workspaces;
create policy "Insert own demo workspace" on public.demo_workspaces for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Update own demo workspace" on public.demo_workspaces;
create policy "Update own demo workspace" on public.demo_workspaces for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create or replace function public.stamp_demo_workspace()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.updated_at := clock_timestamp();
  else
    new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  end if;
  return new;
end;
$$;

drop trigger if exists demo_workspaces_timestamp on public.demo_workspaces;
create trigger demo_workspaces_timestamp before insert or update on public.demo_workspaces
  for each row execute function public.stamp_demo_workspace();

commit;
