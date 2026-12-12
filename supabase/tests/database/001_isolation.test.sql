-- SEC-33/34/35: tenant isolation, server-only tables, append-only audit log.
-- Run: supabase test db   (CI)   — each test runs in a transaction and rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path to public, extensions;
select plan(26);
-- pgTAP keeps its state in temp tables owned by the caller; let the API roles write to them
-- so assertions still record while we impersonate `authenticated` / `anon`.
do $g$ declare x record; begin
  for x in select c.relname, c.relkind from pg_class c
           where c.relnamespace = pg_my_temp_schema() and c.relkind in ('r', 'S') loop
    execute format('grant all on %s pg_temp.%I to authenticated, anon',
                   case when x.relkind = 'S' then 'sequence' else 'table' end, x.relname);
  end loop;
end $g$;

-- Two users, A and B
insert into auth.users (id, email, aud, role)
values ('00000000-0000-0000-0000-00000000000a', 'a@example.test', 'authenticated', 'authenticated'),
       ('00000000-0000-0000-0000-00000000000b', 'b@example.test', 'authenticated', 'authenticated');

select ok((select count(*) = 2 from public.profiles
           where id in ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b')),
          'new users get a profile row');

-- Every public table has RLS on
select is((select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity), 0,
          'every public table has RLS enabled');

-- ---------- act as user A ----------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
select lives_ok($$ select public.create_workspace('Acme', 'acme') $$, 'A can create a workspace via RPC');
select throws_ok($$ select public.create_workspace('Sneaky', 'privacy') $$, '23514', null,
                 'reserved slug rejected by the database even via direct RPC');
select throws_ok($$ select public.create_workspace('Sneaky', 'ADMIN') $$, '23514', null,
                 'reserved slug check applies after lower-casing');
select throws_ok($$ insert into public.workspaces (name, slug) values ('X', 'xx-direct') $$, '42501', null,
                 'direct insert into workspaces is denied');
select throws_ok($$ insert into public.memberships (workspace_id, user_id, role)
                    select id, '00000000-0000-0000-0000-00000000000a', 'owner' from public.workspaces limit 1 $$,
                 '42501', null, 'direct insert into memberships is denied');
select throws_ok($$ update public.workspaces set plan = 'team' $$, '42501', null,
                 'users cannot change their plan');
select is((select count(*)::int from public.workspaces), 1, 'A sees exactly their own workspace');

-- ---------- act as user B ----------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
select is((select count(*)::int from public.workspaces), 0, 'B cannot see A''s workspace');
select is((select count(*)::int from public.memberships), 0, 'B cannot see A''s memberships');
select is((select count(*)::int from public.profiles), 1, 'B sees only their own profile');
update public.workspaces set name = 'pwned';
reset role;
select is((select name from public.workspaces where slug = 'acme'), 'Acme', 'B cannot rename A''s workspace');
set local role authenticated;
select throws_ok($$ select * from public.platform_admins $$, '42501', null, 'platform_admins is not readable by users');
select throws_ok($$ select * from public.audit_log $$, '42501', null, 'audit_log is not readable by users');
select throws_ok($$ select * from public.consents $$, '42501', null, 'consents is not readable by users');
select throws_ok($$ select * from public.recovery_codes $$, '42501', null, 'recovery_codes is not readable by users');
select is((select private.is_platform_admin()), false, 'B is not a platform admin');

-- ---------- anonymous ----------
reset role;
set local role anon;
select throws_ok($$ select * from public.workspaces $$, '42501', null, 'anon cannot read workspaces');
select throws_ok($$ select public.create_workspace('Anon', 'anon-ws') $$, '42501', null, 'anon cannot create workspaces');

-- ---------- audit log is append-only ----------
reset role;
select throws_ok($$ update public.audit_log set action = 'tampered' $$, 'P0001', 'audit_log is append-only',
                 'audit_log rejects updates even for the owner');
select throws_ok($$ delete from public.audit_log $$, 'P0001', 'audit_log is append-only',
                 'audit_log rejects deletes even for the owner');

-- DAT-09: erasure works even though audit_log is append-only; only the ids are cleared.
reset role;
select throws_ok($$ update public.audit_log set actor_id = '00000000-0000-0000-0000-00000000000b' where actor_id = '00000000-0000-0000-0000-00000000000a' $$,
                 'P0001', 'audit_log is append-only', 'audit rows cannot be re-attributed, even by the owner');
select throws_ok($$ update public.audit_log set actor_id = null, action = 'x' where actor_id = '00000000-0000-0000-0000-00000000000a' $$,
                 'P0001', 'audit_log is append-only', 'clearing the actor cannot smuggle in other changes');
select lives_ok($$ delete from auth.users where id = '00000000-0000-0000-0000-00000000000a' $$, 'a user with audit history can be erased');
select is((select count(*)::int from public.audit_log where action = 'workspace.create' and actor_id is null), 1,
          'their audit rows stay, with the actor cleared');
select * from finish();
rollback;
