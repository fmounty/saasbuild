-- LOG-23: users with a verified factor must be at aal2 to act on drafts. DAT retention: purge removes only old deliveries.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path to public, extensions;
select plan(13);
do $g$ declare x record; begin
  for x in select c.relname, c.relkind from pg_class c
           where c.relnamespace = pg_my_temp_schema() and c.relkind in ('r', 'S') loop
    execute format('grant all on %s pg_temp.%I to authenticated, anon',
                   case when x.relkind = 'S' then 'sequence' else 'table' end, x.relname);
  end loop;
end $g$;

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'mfa-owner@example.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c2', 'no-factor@example.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c3', 'unverified@example.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c4', 'viewer@example.test', 'authenticated', 'authenticated');
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at) values
  (gen_random_uuid(), '00000000-0000-0000-0000-0000000000c1', 'phone', 'totp', 'verified', now(), now()),
  (gen_random_uuid(), '00000000-0000-0000-0000-0000000000c3', 'half-done', 'totp', 'unverified', now(), now());

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated","aal":"aal2"}', true);
select public.create_workspace('MFA Co', 'mfa-co');
reset role;
insert into public.github_installations (workspace_id, installation_id, account_login) select id, 7070, 'mfa-co' from public.workspaces where slug = 'mfa-co';
insert into public.repositories (workspace_id, installation_id, github_repo_id, full_name) select id, 7070, 70, 'mfa-co/app' from public.workspaces where slug = 'mfa-co';
insert into public.pull_requests (workspace_id, repository_id, number, title, merged_at) select workspace_id, id, 1, 'x', now() from public.repositories where installation_id = 7070;
insert into public.memberships (workspace_id, user_id, role)
  select id, '00000000-0000-0000-0000-0000000000c2'::uuid, 'editor'::public.member_role from public.workspaces where slug = 'mfa-co'
  union all
  select id, '00000000-0000-0000-0000-0000000000c3'::uuid, 'editor'::public.member_role from public.workspaces where slug = 'mfa-co'
  union all
  select id, '00000000-0000-0000-0000-0000000000c4'::uuid, 'viewer'::public.member_role from public.workspaces where slug = 'mfa-co';
insert into public.pull_requests (workspace_id, repository_id, number, title, merged_at) select workspace_id, id, 2, 'y', now() from public.repositories where installation_id = 7070;
insert into public.drafts (id, workspace_id, pull_request_id, audience, body_md)
  select '00000000-0000-0000-0000-00000000e003'::uuid, workspace_id, id, 'customer'::public.draft_audience, 'Two.' from public.pull_requests where number = 2 and title = 'y'
  union all
  select '00000000-0000-0000-0000-00000000e004'::uuid, workspace_id, id, 'engineer'::public.draft_audience, 'Two.' from public.pull_requests where number = 2 and title = 'y';
insert into public.drafts (id, workspace_id, pull_request_id, audience, body_md)
  select '00000000-0000-0000-0000-00000000e001'::uuid, workspace_id, id, 'customer'::public.draft_audience, 'Original.' from public.pull_requests where number = 1 and title = 'x'
  union all
  select '00000000-0000-0000-0000-00000000e002'::uuid, workspace_id, id, 'engineer'::public.draft_audience, 'Original.' from public.pull_requests where number = 1 and title = 'x';

-- aal1 token for a user who has 2FA → refused everywhere
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.drafts where workspace_id = (select id from public.workspaces where slug = 'mfa-co')), 4,
          'aal1 can still READ drafts (only changes need aal2)');
-- Order matters: each check must be able to fail on its own (edit first, then discard e002, then approve e001).
update public.drafts set body_md = 'aal1 edit' where id = '00000000-0000-0000-0000-00000000e001';
select is((select body_md from public.drafts where id = '00000000-0000-0000-0000-00000000e001'), 'Original.', 'aal1 edit is ignored when the user has 2FA');
select throws_ok($$ select public.discard_draft('00000000-0000-0000-0000-00000000e002') $$, '42501', null, 'aal1 cannot discard when the user has 2FA');
select throws_ok($$ select public.approve_draft('00000000-0000-0000-0000-00000000e001') $$, '42501', null, 'aal1 cannot approve when the user has 2FA');

-- A token with no aal claim counts as aal1
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select throws_ok($$ select public.approve_draft('00000000-0000-0000-0000-00000000e003') $$, '42501', null, 'missing aal claim is treated as aal1');

-- aal2 never lifts the role check: a viewer at aal2 still can't approve
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c4","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ select public.approve_draft('00000000-0000-0000-0000-00000000e003') $$, '42501', null, 'a viewer at aal2 still cannot approve');

-- No lock-out for editors without a verified factor (LOG-31 only forces owners/admins to enrol)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ select public.approve_draft('00000000-0000-0000-0000-00000000e003') $$, 'editor with no factor can approve at aal1');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c3","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ select public.discard_draft('00000000-0000-0000-0000-00000000e004') $$, 'editor with only an unverified factor can act at aal1');

-- aal2 → allowed
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated","aal":"aal2"}', true);
update public.drafts set body_md = 'aal2 edit' where id = '00000000-0000-0000-0000-00000000e001';
select is((select body_md from public.drafts where id = '00000000-0000-0000-0000-00000000e001'), 'aal2 edit', 'aal2 can edit');
select lives_ok($$ select public.approve_draft('00000000-0000-0000-0000-00000000e001') $$, 'aal2 can approve');
select lives_ok($$ select public.discard_draft('00000000-0000-0000-0000-00000000e002') $$, 'aal2 can discard');
reset role;

-- Retention purge: old rows go, recent rows stay
insert into public.webhook_deliveries (delivery_id, source, event, received_at) values
  ('old-delivery-1', 'github', 'pull_request', now() - interval '31 days'),
  ('new-delivery-1', 'github', 'pull_request', now() - interval '29 days');
select is(private.purge_webhook_deliveries(), 1, 'purge removes exactly the deliveries older than 30 days');
select is((select array_agg(delivery_id order by delivery_id) from public.webhook_deliveries where delivery_id like '%-delivery-1'),
          array['new-delivery-1'], 'recent deliveries are kept');

select * from finish();
rollback;
