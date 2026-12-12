-- SEC-33/34/51: GitHub data and drafts are isolated per workspace; only editors/owners approve, the approver
-- is recorded, approved drafts are frozen, and status can't be changed except through the RPCs.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path to public, extensions;
select plan(41);
do $g$ declare x record; begin
  for x in select c.relname, c.relkind from pg_class c
           where c.relnamespace = pg_my_temp_schema() and c.relkind in ('r', 'S') loop
    execute format('grant all on %s pg_temp.%I to authenticated, anon',
                   case when x.relkind = 'S' then 'sequence' else 'table' end, x.relname);
  end loop;
end $g$;

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.test',  'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e1', 'editor@example.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f1', 'viewer@example.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b1', 'outsider@example.test', 'authenticated', 'authenticated');

-- Owner creates a workspace through the RPC
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select public.create_workspace('Drafts Co', 'drafts-co');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select public.create_workspace('Outsider Co', 'outsider-co');
reset role;

-- Service-role style setup: members, installation, repo, PR, two drafts
insert into public.memberships (workspace_id, user_id, role)
  select id, '00000000-0000-0000-0000-0000000000e1'::uuid, 'editor'::public.member_role from public.workspaces where slug = 'drafts-co'
  union all
  select id, '00000000-0000-0000-0000-0000000000f1'::uuid, 'viewer'::public.member_role from public.workspaces where slug = 'drafts-co';
insert into public.github_installations (workspace_id, installation_id, account_login)
  select id, 4242, 'drafts-co' from public.workspaces where slug = 'drafts-co';
insert into public.repositories (workspace_id, installation_id, github_repo_id, full_name)
  select id, 4242, 99, 'drafts-co/app' from public.workspaces where slug = 'drafts-co';
insert into public.pull_requests (workspace_id, repository_id, number, title, merged_at, html_url)
  select r.workspace_id, r.id, 7, 'Add dark mode', now(), 'https://github.com/drafts-co/app/pull/7' from public.repositories r;
insert into public.pull_requests (workspace_id, repository_id, number, title, merged_at, html_url)
  select r.workspace_id, r.id, 8, 'Faster sync', now(), 'https://github.com/drafts-co/app/pull/8' from public.repositories r;
insert into public.drafts (id, workspace_id, pull_request_id, audience, body_md)
  select '00000000-0000-0000-0000-00000000d003'::uuid, p.workspace_id, p.id, 'customer'::public.draft_audience, 'Sync is faster.'
  from public.pull_requests p where p.number = 8;
insert into public.drafts (id, workspace_id, pull_request_id, audience, body_md)
  select '00000000-0000-0000-0000-00000000d001'::uuid, p.workspace_id, p.id, 'customer'::public.draft_audience, 'Dark mode is here.' from public.pull_requests p where p.number = 7
  union all
  select '00000000-0000-0000-0000-00000000d002'::uuid, p.workspace_id, p.id, 'engineer'::public.draft_audience, 'Adds a theme toggle.' from public.pull_requests p where p.number = 7;

select throws_ok($$ insert into public.drafts (workspace_id, pull_request_id, audience, body_md, status)
                    select workspace_id, id, 'engineer', 'x', 'approved' from public.pull_requests where number = 8 $$,
                 '23514', null, 'an approved draft must record who approved it (CHECK)');

-- ---------- outsider ----------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select is((select count(*)::int from public.drafts), 0, 'outsider sees no drafts');
select is((select count(*)::int from public.pull_requests), 0, 'outsider sees no pull requests');
select throws_ok($$ insert into public.drafts (workspace_id, pull_request_id, audience, body_md)
                    select id, gen_random_uuid(), 'customer', 'x' from public.workspaces where slug = 'outsider-co' $$,
                 '42501', null, 'outsider cannot insert drafts');
select throws_ok($$ update public.webhook_deliveries set event = 'x' $$, '42501', null, 'users cannot update webhook deliveries');
select throws_ok($$ delete from public.webhook_deliveries $$, '42501', null, 'users cannot delete webhook deliveries');
select is((select count(*)::int from public.repositories), 0, 'outsider sees no repositories');
select is((select count(*)::int from public.github_installations), 0, 'outsider sees no installations');
select throws_ok($$ select public.approve_draft('00000000-0000-0000-0000-00000000d001') $$, '42501', null, 'outsider cannot approve');
select throws_ok($$ select * from public.webhook_deliveries $$, '42501', null, 'webhook_deliveries is not readable by users');

-- Write isolation (SEC-33): no user, member or not, can write GitHub data; only the service role can.
select throws_ok($$ insert into public.github_installations (workspace_id, installation_id, account_login)
                    select id, 5555, 'x' from public.workspaces where slug = 'outsider-co' $$, '42501', null, 'outsider cannot insert installations');
select throws_ok($$ insert into public.repositories (workspace_id, installation_id, github_repo_id, full_name)
                    select id, 4242, 1, 'x/y' from public.workspaces where slug = 'outsider-co' $$, '42501', null, 'outsider cannot insert repositories');
select throws_ok($$ insert into public.pull_requests (workspace_id, repository_id, number, title, merged_at)
                    select id, gen_random_uuid(), 1, 'x', now() from public.workspaces where slug = 'outsider-co' $$, '42501', null, 'outsider cannot insert pull requests');
select throws_ok($$ insert into public.webhook_deliveries (delivery_id, source, event) values ('forged-delivery', 'github', 'push') $$,
                 '42501', null, 'outsider cannot insert webhook deliveries');
select throws_ok($$ update public.github_installations set account_login = 'pwned' $$, '42501', null, 'outsider cannot update installations');
select throws_ok($$ update public.repositories set enabled = false $$, '42501', null, 'outsider cannot update repositories');
select throws_ok($$ update public.pull_requests set title = 'pwned' $$, '42501', null, 'outsider cannot update pull requests');
select throws_ok($$ delete from public.github_installations $$, '42501', null, 'outsider cannot delete installations');
select throws_ok($$ delete from public.repositories $$, '42501', null, 'outsider cannot delete repositories');
select throws_ok($$ delete from public.pull_requests $$, '42501', null, 'outsider cannot delete pull requests');
select throws_ok($$ delete from public.drafts $$, '42501', null, 'outsider cannot delete drafts');
update public.drafts set body_md = 'outsider edit';
select throws_ok($$ select private.purge_webhook_deliveries() $$, '42501', null, 'users cannot call the retention purge');
reset role;
select is((select count(*)::int from public.drafts where body_md = 'outsider edit'), 0, 'outsider draft edit changed nothing (RLS)');

-- Cross-workspace references are impossible (DAT-03/SEC-34): composite FKs pin children to their parent's workspace.
select throws_ok($$ insert into public.repositories (workspace_id, installation_id, github_repo_id, full_name)
                    select id, 4242, 100, 'steal/app' from public.workspaces where slug = 'outsider-co' $$,
                 '23503', null, 'a repository cannot use another workspace''s installation');
select throws_ok($$ insert into public.pull_requests (workspace_id, repository_id, number, title, merged_at)
                    select w.id, r.id, 9, 'x', now() from public.workspaces w, public.repositories r where w.slug = 'outsider-co' $$,
                 '23503', null, 'a pull request cannot point at another workspace''s repository');
select throws_ok($$ update public.drafts set workspace_id = (select id from public.workspaces where slug = 'outsider-co')
                    where id = '00000000-0000-0000-0000-00000000d002' $$,
                 '23503', null, 'a draft cannot point at another workspace''s pull request');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);

-- ---------- viewer ----------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', true);
select is((select count(*)::int from public.drafts), 3, 'viewer can read their workspace''s drafts');
select throws_ok($$ select public.approve_draft('00000000-0000-0000-0000-00000000d001') $$, '42501', null, 'viewer cannot approve');
update public.drafts set body_md = 'viewer edit' where id = '00000000-0000-0000-0000-00000000d001';

-- ---------- editor ----------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);
select is((select body_md from public.drafts where id = '00000000-0000-0000-0000-00000000d001'), 'Dark mode is here.', 'viewer edit was ignored (RLS)');
select throws_ok($$ insert into public.repositories (workspace_id, installation_id, github_repo_id, full_name)
                    select workspace_id, 4242, 2, 'x/z' from public.repositories limit 1 $$,
                 '42501', null, 'even an editor cannot write repositories (service role only)');
select throws_ok($$ update public.drafts set status = 'approved' where id = '00000000-0000-0000-0000-00000000d001' $$,
                 '42501', null, 'status cannot be changed directly, only via the RPC');
select throws_ok($$ insert into public.drafts (workspace_id, pull_request_id, audience, body_md)
                    select workspace_id, pull_request_id, 'customer', 'x' from public.drafts limit 1 $$,
                 '42501', null, 'users cannot create drafts (only the drafting worker can)');
update public.drafts set body_md = 'Dark mode is here, at last.' where id = '00000000-0000-0000-0000-00000000d001';
select is((select body_md from public.drafts where id = '00000000-0000-0000-0000-00000000d001'), 'Dark mode is here, at last.', 'editor can edit a pending draft');
select lives_ok($$ select public.approve_draft('00000000-0000-0000-0000-00000000d001') $$, 'editor can approve');
select is((select approved_by from public.drafts where id = '00000000-0000-0000-0000-00000000d001'),
          '00000000-0000-0000-0000-0000000000e1'::uuid, 'approval records the approving human (SEC-51)');
update public.drafts set body_md = 'sneaky change after approval' where id = '00000000-0000-0000-0000-00000000d001';
select is((select body_md from public.drafts where id = '00000000-0000-0000-0000-00000000d001'), 'Dark mode is here, at last.', 'approved drafts are frozen');
select lives_ok($$ select public.discard_draft('00000000-0000-0000-0000-00000000d002') $$, 'editor can discard');

select throws_ok($$ select public.approve_draft('00000000-0000-0000-0000-00000000d002') $$, '42501', null,
                 'a discarded draft can never be approved afterwards');

-- ---------- owner ----------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select lives_ok($$ select public.approve_draft('00000000-0000-0000-0000-00000000d003') $$, 'owner can approve');

reset role;
select is((select count(*)::int from public.audit_log where action in ('draft.approve', 'draft.discard')), 3, 'approve and discard are audited');
-- DAT-09: hard-deleting a user who approved drafts works; the draft stays approved, the audit row keeps the record.
delete from auth.users where id = '00000000-0000-0000-0000-0000000000e1';
select is((select (status, approved_by) from public.drafts where id = '00000000-0000-0000-0000-00000000d001')::text,
          '(approved,)', 'deleting the approver keeps the draft approved with approved_by cleared');

select * from finish();
rollback;
