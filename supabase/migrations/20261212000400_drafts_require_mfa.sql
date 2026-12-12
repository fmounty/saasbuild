-- LOG-23 / SEC-51 defence in depth: a user who HAS a verified 2FA factor must be at aal2 to approve, discard or
-- edit drafts, even if the app layer were bypassed (e.g. a stolen aal1 token used directly against the API).
-- Users without a factor (editors aren't forced to enrol; owners are, by the app) are unaffected.
create or replace function private.mfa_satisfied()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
      or not exists (
        select 1 from auth.mfa_factors f
        where f.user_id = (select auth.uid()) and f.status::text = 'verified'
      );
$$;
revoke all on function private.mfa_satisfied() from public, anon;
grant execute on function private.mfa_satisfied() to authenticated;

drop policy "drafts: editors edit pending text" on public.drafts;
create policy "drafts: editors edit pending text" on public.drafts
  for update to authenticated
  using ((select private.has_role(workspace_id, 'editor')) and status = 'draft' and (select private.mfa_satisfied()))
  with check ((select private.has_role(workspace_id, 'editor')) and status = 'draft' and (select private.mfa_satisfied()));

create or replace function public.approve_draft(p_draft_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  ws uuid;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if not private.mfa_satisfied() then raise exception 'mfa required' using errcode = '42501'; end if;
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
  if not private.mfa_satisfied() then raise exception 'mfa required' using errcode = '42501'; end if;
  select d.workspace_id into ws from public.drafts d where d.id = p_draft_id and d.status = 'draft' for update;
  if ws is null or not private.has_role(ws, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.drafts set status = 'discarded' where id = p_draft_id and status = 'draft';
  insert into public.audit_log (workspace_id, actor_id, action, target) values (ws, uid, 'draft.discard', p_draft_id::text);
end;
$$;
