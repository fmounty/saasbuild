-- Mergeletter core schema: accounts, workspaces, roles, audit, consents.
-- Rules: SEC-31/32/33/34/35, DAT-03/05. Every table has RLS on; isolation tests in supabase/tests/database.

-- ---------------------------------------------------------------------------
-- Private schema for helper functions (not exposed through the Data API)
-- ---------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- Enum order matters: comparisons use viewer < editor < owner.
create type public.member_role as enum ('viewer', 'editor', 'owner');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text check (char_length(display_name) <= 80),
  created_at    timestamptz not null default now()
);

create table public.workspaces (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 80),
  slug        text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'),
  plan        text not null default 'free' check (plan in ('free', 'pro', 'team')),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);

create table public.memberships (
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,
  role          public.member_role not null,
  created_at    timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index memberships_user_id_idx on public.memberships (user_id);

-- Internal staff. Writable only by the service role (no policies).
create table public.platform_admins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  granted_by  uuid references auth.users (id) on delete set null,
  granted_at  timestamptz not null default now()
);

-- Append-only audit trail (SEC-35).
create table public.audit_log (
  id            bigint generated always as identity primary key,
  workspace_id  uuid references public.workspaces (id) on delete set null,
  actor_id      uuid references auth.users (id) on delete set null,
  action        text not null check (char_length(action) <= 80),
  target        text check (char_length(target) <= 200),
  ip_hash       text check (char_length(ip_hash) = 64),
  created_at    timestamptz not null default now()
);
create index audit_log_workspace_idx on public.audit_log (workspace_id, created_at desc);
create index audit_log_actor_idx on public.audit_log (actor_id);

-- Consent evidence for every form (COMPLIANCE §4).
create table public.consents (
  id             bigint generated always as identity primary key,
  user_id        uuid references auth.users (id) on delete set null,
  subject_email  text,
  form           text not null check (char_length(form) <= 40),
  text_version   text not null check (char_length(text_version) <= 40),
  granted        boolean not null,
  ip_hash        text check (char_length(ip_hash) = 64),
  created_at     timestamptz not null default now()
);
create index consents_user_idx on public.consents (user_id);

-- TOTP recovery codes, argon2id hashes only (LOG-32). Service role only.
create table public.recovery_codes (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  code_hash  text not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create index recovery_codes_user_idx on public.recovery_codes (user_id);

-- ---------------------------------------------------------------------------
-- RLS on everything (SEC-33)
-- ---------------------------------------------------------------------------
alter table public.profiles        enable row level security;
alter table public.workspaces      enable row level security;
alter table public.memberships     enable row level security;
alter table public.platform_admins enable row level security;
alter table public.audit_log       enable row level security;
alter table public.consents        enable row level security;
alter table public.recovery_codes  enable row level security;

-- Anonymous users get nothing from these tables, at the grant level too.
revoke all on public.profiles, public.workspaces, public.memberships, public.platform_admins,
              public.audit_log, public.consents, public.recovery_codes from anon;
-- Authenticated users never touch staff, audit, consent or recovery tables directly.
revoke all on public.platform_admins, public.audit_log, public.consents, public.recovery_codes from authenticated;
-- Append-only, even for the service role.
revoke update, delete, truncate on public.audit_log from authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Helper functions (security definer, fixed search_path: SEC-47)
-- ---------------------------------------------------------------------------
create or replace function private.is_member(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.workspace_id = ws and m.user_id = (select auth.uid())
  );
$$;

create or replace function private.has_role(ws uuid, min_role public.member_role)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.role >= min_role
  );
$$;

create or replace function private.is_platform_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins a where a.user_id = (select auth.uid()));
$$;

revoke all on function private.is_member(uuid), private.has_role(uuid, public.member_role),
                       private.is_platform_admin() from public, anon;
grant execute on function private.is_member(uuid), private.has_role(uuid, public.member_role),
                          private.is_platform_admin() to authenticated;

-- ---------------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------------
create policy "profiles: read own" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "profiles: update own" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "workspaces: members read" on public.workspaces
  for select to authenticated using ((select private.is_member(id)));
create policy "workspaces: owners update" on public.workspaces
  for update to authenticated
  using ((select private.has_role(id, 'owner')))
  with check ((select private.has_role(id, 'owner')));
-- No insert/delete policies: creation goes through public.create_workspace().

create policy "memberships: members read their workspace" on public.memberships
  for select to authenticated using ((select private.is_member(workspace_id)));
-- No write policies: membership changes go through server code with role checks.

-- Lock down column-level writes a user could otherwise abuse.
revoke insert, delete on public.workspaces from authenticated;
revoke update on public.workspaces from authenticated;
grant update (name) on public.workspaces to authenticated;           -- plan/slug changed only server-side
revoke insert, update, delete on public.memberships from authenticated;
revoke insert, delete on public.profiles from authenticated;
revoke update on public.profiles from authenticated;
grant update (display_name) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- Audit log is append-only even for the table owner
-- ---------------------------------------------------------------------------
create or replace function private.block_audit_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'audit_log is append-only';
end;
$$;
create trigger audit_log_no_update before update or delete on public.audit_log
  for each row execute function private.block_audit_mutation();

-- ---------------------------------------------------------------------------
-- New user → profile row
-- ---------------------------------------------------------------------------
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------------------
-- RPC: create a workspace and make the caller its owner, atomically
-- ---------------------------------------------------------------------------
create or replace function public.create_workspace(p_name text, p_slug text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  ws_id uuid;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if (select count(*) from public.memberships m where m.user_id = uid and m.role = 'owner') >= 5 then
    raise exception 'workspace limit reached' using errcode = 'P0001';
  end if;

  insert into public.workspaces (name, slug, created_by) values (p_name, lower(p_slug), uid)
  returning id into ws_id;
  insert into public.memberships (workspace_id, user_id, role) values (ws_id, uid, 'owner');
  insert into public.audit_log (workspace_id, actor_id, action, target)
    values (ws_id, uid, 'workspace.create', ws_id::text);
  return ws_id;
end;
$$;
revoke all on function public.create_workspace(text, text) from public, anon;
grant execute on function public.create_workspace(text, text) to authenticated;
