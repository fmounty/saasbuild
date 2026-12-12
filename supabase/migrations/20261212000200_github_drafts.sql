-- GitHub integration + AI drafts (ARCHITECTURE §6–8). SEC-33: RLS on every table, isolation tests in
-- supabase/tests/database/002_drafts.test.sql. Webhook/worker writes use the service role; people act on
-- drafts only through RLS-checked updates and the approve/discard RPCs (SEC-51: AI can't publish itself).

create type public.draft_audience as enum ('engineer', 'customer');
create type public.draft_status as enum ('draft', 'approved', 'discarded');

create table public.github_installations (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces (id) on delete cascade,
  installation_id  bigint not null unique,
  account_login    text not null check (char_length(account_login) <= 100),
  created_at       timestamptz not null default now(),
  unique (installation_id, workspace_id)            -- target for the composite FK below (DAT-03)
);
create index github_installations_ws_idx on public.github_installations (workspace_id);

create table public.repositories (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces (id) on delete cascade,
  installation_id  bigint not null,
  github_repo_id   bigint not null,
  full_name        text not null check (char_length(full_name) <= 200),
  enabled          boolean not null default true,
  created_at       timestamptz not null default now(),
  unique (workspace_id, github_repo_id),
  unique (id, workspace_id),
  -- DAT-03/SEC-34: a repository can only use an installation that belongs to the SAME workspace.
  foreign key (installation_id, workspace_id)
    references public.github_installations (installation_id, workspace_id) on delete cascade
);
create index repositories_github_repo_idx on public.repositories (github_repo_id);

create table public.pull_requests (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces (id) on delete cascade,
  repository_id  uuid not null,
  number         integer not null check (number > 0),
  title          text not null check (char_length(title) <= 500),
  body           text check (char_length(body) <= 65536),
  labels         text[] not null default '{}',
  author_login   text check (char_length(author_login) <= 100),
  html_url       text check (html_url ~ '^https://github\.com/'),
  merged_at      timestamptz not null,
  created_at     timestamptz not null default now(),
  unique (repository_id, number),
  unique (id, workspace_id),
  foreign key (repository_id, workspace_id) references public.repositories (id, workspace_id) on delete cascade
);
create index pull_requests_ws_idx on public.pull_requests (workspace_id, merged_at desc);

create table public.drafts (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces (id) on delete cascade,
  pull_request_id  uuid not null,
  audience         public.draft_audience not null,
  body_md          text not null check (char_length(body_md) <= 10000),
  status           public.draft_status not null default 'draft',
  approved_by      uuid references auth.users (id) on delete set null,
  approved_at      timestamptz,
  updated_at       timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  unique (pull_request_id, audience),
  foreign key (pull_request_id, workspace_id) references public.pull_requests (id, workspace_id) on delete cascade,
  -- SEC-51: approved ⇔ approved_at set; approved_by is only ever set on an approved draft. approve_draft() always
  -- records the approver; approved_by may later become null when that user is hard-deleted (DAT-09) — the
  -- audit_log row keeps the approval on record.
  check ((status = 'approved') = (approved_at is not null)),
  check (approved_by is null or status = 'approved')
);
create index drafts_ws_status_idx on public.drafts (workspace_id, status, created_at desc);

-- Webhook idempotency (SEC-20): one row per successfully processed delivery. Retention: 30 days (DATA_RULES §1),
-- purged by private.purge_webhook_deliveries() — scheduled with pg_cron in the launch checklist.
create table public.webhook_deliveries (
  delivery_id  text primary key check (char_length(delivery_id) <= 100),
  source       text not null check (source in ('github', 'paddle')),
  event        text not null check (char_length(event) <= 100),
  received_at  timestamptz not null default now()
);

alter table public.github_installations enable row level security;
alter table public.repositories         enable row level security;
alter table public.pull_requests        enable row level security;
alter table public.drafts               enable row level security;
alter table public.webhook_deliveries   enable row level security;

revoke all on public.github_installations, public.repositories, public.pull_requests, public.drafts,
              public.webhook_deliveries from anon;
revoke all on public.webhook_deliveries from authenticated;
revoke insert, update, delete on public.github_installations, public.repositories, public.pull_requests from authenticated;
revoke insert, delete on public.drafts from authenticated;
revoke update on public.drafts from authenticated;
grant update (body_md) on public.drafts to authenticated; -- editing text only; status changes go through RPCs

create policy "installations: members read" on public.github_installations
  for select to authenticated using ((select private.is_member(workspace_id)));
create policy "repositories: members read" on public.repositories
  for select to authenticated using ((select private.is_member(workspace_id)));
create policy "pull_requests: members read" on public.pull_requests
  for select to authenticated using ((select private.is_member(workspace_id)));
create policy "drafts: members read" on public.drafts
  for select to authenticated using ((select private.is_member(workspace_id)));
create policy "drafts: editors edit pending text" on public.drafts
  for update to authenticated
  using ((select private.has_role(workspace_id, 'editor')) and status = 'draft')
  with check ((select private.has_role(workspace_id, 'editor')) and status = 'draft');

create or replace function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger drafts_touch before update on public.drafts
  for each row execute function private.touch_updated_at();

-- SEC-51: approval records the human who approved. Editors and owners only; viewers can't.
create or replace function public.approve_draft(p_draft_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  ws uuid;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  -- FOR UPDATE locks the row, so a concurrent approve/discard waits and then sees status <> 'draft' (no race).
  select d.workspace_id into ws from public.drafts d where d.id = p_draft_id and d.status = 'draft' for update;
  if ws is null or not private.has_role(ws, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.drafts set status = 'approved', approved_by = uid, approved_at = now() where id = p_draft_id and status = 'draft';
  insert into public.audit_log (workspace_id, actor_id, action, target) values (ws, uid, 'draft.approve', p_draft_id::text);
end;
$$;

create or replace function public.discard_draft(p_draft_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  ws uuid;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  -- FOR UPDATE locks the row, so a concurrent approve/discard waits and then sees status <> 'draft' (no race).
  select d.workspace_id into ws from public.drafts d where d.id = p_draft_id and d.status = 'draft' for update;
  if ws is null or not private.has_role(ws, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.drafts set status = 'discarded' where id = p_draft_id and status = 'draft';
  insert into public.audit_log (workspace_id, actor_id, action, target) values (ws, uid, 'draft.discard', p_draft_id::text);
end;
$$;

revoke all on function public.approve_draft(uuid), public.discard_draft(uuid) from public, anon;
grant execute on function public.approve_draft(uuid), public.discard_draft(uuid) to authenticated;

-- DAT-04 retention for webhook_deliveries (holds no personal data, only ids and event names).
create or replace function private.purge_webhook_deliveries()
returns integer language sql security definer set search_path = '' as $$
  with gone as (delete from public.webhook_deliveries where received_at < now() - interval '30 days' returning 1)
  select count(*)::int from gone;
$$;
revoke all on function private.purge_webhook_deliveries() from public, anon, authenticated;
