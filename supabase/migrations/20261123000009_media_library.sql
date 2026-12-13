-- Media library (Plan 2, Task 7 review): one row per file per owner, and an atomic reorder.

-- A mosque (or the platform: mosque_id null) holds each file once. Objects are stored per owner
-- (media/<mosque_id|platform>/<sha256>.<ext>), so this is also "one row per object".
create unique index media_owner_file_key
  on public.media (coalesce(mosque_id, '00000000-0000-0000-0000-000000000000'::uuid), sha256, ext);

-- Puts the mosque's media in the order of p_ids (the position becomes `sort`); media not listed
-- keep their relative order after the listed ones. One statement = one transaction, so a failure
-- never leaves a half-applied order. SECURITY INVOKER: row-level security decides which rows the
-- caller may change, so another mosque's rows are never touched. Returns how many of p_ids are
-- rows of this mosque the caller can see; when that is not all of them, nothing is changed.
create function public.reorder_media(p_mosque uuid, p_ids uuid[])
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  found integer;
begin
  select count(*) into found from public.media where mosque_id = p_mosque and id = any (p_ids);
  -- an id that is not found (or not visible to the caller) means nothing is reordered
  if found <> cardinality(p_ids) then
    return found;
  end if;
  update public.media m
     set sort = r.n
    from (
      select id,
             (row_number() over (order by coalesce(array_position(p_ids, id), 2147483647), sort, created_at, id) - 1)::integer as n
        from public.media
       where mosque_id = p_mosque
    ) r
   where m.id = r.id and m.mosque_id = p_mosque and m.sort is distinct from r.n;
  return found;
end
$$;

revoke all on function public.reorder_media(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_media(uuid, uuid[]) to authenticated;
