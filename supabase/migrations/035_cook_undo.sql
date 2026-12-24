begin;
-- Keep only operation identities. Journal content is still deleted by Undo.
create table private.undone_cooks (
  user_id uuid not null references auth.users(id) on delete cascade,
  operation_id uuid not null,
  primary key (user_id, operation_id)
);
revoke all on private.undone_cooks from public, anon, authenticated;
alter table private.undone_cooks enable row level security;

create function private.guard_cook_operation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    -- Legacy archives derive their operation key from the journal ID.
    if (new.user_id, new.id, new.operation_id) is distinct from
       (old.user_id, old.id, old.operation_id) then
      raise exception 'Cook operation identity is immutable' using errcode = 'RG002';
    end if;
  elsif tg_op = 'DELETE' then
    -- Skip cascades during account removal.
    insert into private.undone_cooks
      select old.user_id, old.operation_id
      where old.operation_id is not null and exists (select from auth.users where id = old.user_id)
      on conflict do nothing;
  elsif exists (select from private.undone_cooks
                where user_id = new.user_id and operation_id = new.operation_id) then
    raise exception 'Meal already undone' using errcode = 'RG001';
  end if;
  return null;
end;
$$;
revoke all on function private.guard_cook_operation() from public, anon, authenticated;
-- AFTER INSERT runs after the unique index waits for a concurrent delete.
create trigger guard_cook_operation after insert or update or delete on public.recipe_history
for each row execute function private.guard_cook_operation();
-- Only disclose the caller's own retired IDs, for selective archive preview.
create function public.undone_cook_ids() returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  return array(select operation_id from private.undone_cooks where user_id = owner_id);
end;
$$;
revoke all on function public.undone_cook_ids() from public, anon;
grant execute on function public.undone_cook_ids() to authenticated;
commit;
