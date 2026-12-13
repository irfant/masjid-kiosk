-- A mosque always keeps at least one owner (ruling P2-R3). Enforced here, not only in the
-- dashboard, because RLS/PostgREST is the boundary: an owner could otherwise delete or
-- demote the last owner row (possibly their own) directly.
--
-- Raises SQLSTATE 23514 (check_violation) with constraint name `mosque_members_last_owner`
-- so the dashboard can show a plain-language message.
-- Skipped when the mosque itself is being deleted (ON DELETE CASCADE from mosques).
-- Note: deleting the auth user who is a mosque's last owner is refused too; assign another
-- owner first.

create function public.keep_last_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role <> 'owner' then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and new.role = 'owner' and new.mosque_id = old.mosque_id then
    return new; -- still an owner of the same mosque
  end if;

  -- Lock the mosque row so two concurrent removals cannot each see the other owner and both
  -- succeed. No row means the mosque is being deleted (cascade): allow.
  perform 1 from public.mosques where id = old.mosque_id for update;
  if not found then
    return coalesce(new, old);
  end if;

  if not exists (
    select 1 from public.mosque_members
     where mosque_id = old.mosque_id and role = 'owner' and user_id <> old.user_id
  ) then
    raise exception 'a mosque must keep at least one owner'
      using errcode = 'check_violation',
            constraint = 'mosque_members_last_owner',
            hint = 'Add another owner before removing or demoting this one.';
  end if;
  return coalesce(new, old);
end
$$;

revoke execute on function public.keep_last_owner() from public, anon, authenticated;

create trigger mosque_members_keep_last_owner before update or delete on public.mosque_members
  for each row execute function public.keep_last_owner();
