-- Audit trail: every change to mosque and platform content writes one audit_log row
-- with the acting user (auth.uid(), null for the service role / SQL) and a diff:
--   INSERT -> the new row, DELETE -> the old row,
--   UPDATE -> {column: {"old": ..., "new": ...}} for changed columns only.
-- devices and pairings are not audited (heartbeats would flood it; token data stays out).
--
-- Trigger argument 0 names the column that identifies the row (default 'id').

create function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  new_row jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  row_j   jsonb := coalesce(new_row, old_row);
  id_col  text  := coalesce(tg_argv[0], 'id');
  changes jsonb;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(n.key, jsonb_build_object('old', o.value, 'new', n.value))
      into changes
      from jsonb_each(new_row) n
      left join jsonb_each(old_row) o on o.key = n.key
     where o.value is distinct from n.value;
    if changes is null then
      return null; -- nothing actually changed
    end if;
  else
    changes := row_j;
  end if;

  insert into public.audit_log (mosque_id, table_name, row_id, action, actor, diff)
  values (
    case when tg_table_name = 'mosques' then (row_j ->> 'id')::uuid else (row_j ->> 'mosque_id')::uuid end,
    tg_table_name,
    row_j ->> id_col,
    tg_op,
    auth.uid(),
    changes
  );
  return null;
end
$$;

revoke execute on function public.audit_row_change() from public, anon, authenticated;

create trigger audit_row_change after insert or update or delete on public.mosques
  for each row execute function public.audit_row_change('id');
create trigger audit_row_change after insert or update or delete on public.mosque_settings
  for each row execute function public.audit_row_change('mosque_id');
create trigger audit_row_change after insert or update or delete on public.mosque_members
  for each row execute function public.audit_row_change('user_id');
create trigger audit_row_change after insert or update or delete on public.screens
  for each row execute function public.audit_row_change('id');
create trigger audit_row_change after insert or update or delete on public.sermons
  for each row execute function public.audit_row_change('id');
create trigger audit_row_change after insert or update or delete on public.classes
  for each row execute function public.audit_row_change('id');
create trigger audit_row_change after insert or update or delete on public.events
  for each row execute function public.audit_row_change('id');
create trigger audit_row_change after insert or update or delete on public.announcements
  for each row execute function public.audit_row_change('id');
create trigger audit_row_change after insert or update or delete on public.quotes
  for each row execute function public.audit_row_change('id');
create trigger audit_row_change after insert or update or delete on public.news
  for each row execute function public.audit_row_change('id');
create trigger audit_row_change after insert or update or delete on public.media
  for each row execute function public.audit_row_change('id');
create trigger audit_row_change after insert or update or delete on public.hidden_platform_items
  for each row execute function public.audit_row_change('item_id');
create trigger audit_row_change after insert or update or delete on public.themes
  for each row execute function public.audit_row_change('id');
