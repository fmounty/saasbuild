-- DAT-09 fix: audit_log's append-only trigger also blocked the foreign keys' `on delete set null`, so a user or
-- workspace with any audit rows could never be erased. The only change now allowed is clearing actor_id and/or
-- workspace_id (pseudonymisation on erasure); every other update, and every delete, is still refused.
create or replace function private.block_audit_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE'
     and new.id = old.id
     and new.action = old.action
     and new.target is not distinct from old.target
     and new.ip_hash is not distinct from old.ip_hash
     and new.created_at = old.created_at
     and (new.actor_id is not distinct from old.actor_id or new.actor_id is null)
     and (new.workspace_id is not distinct from old.workspace_id or new.workspace_id is null)
  then
    return new;
  end if;
  raise exception 'audit_log is append-only';
end;
$$;
