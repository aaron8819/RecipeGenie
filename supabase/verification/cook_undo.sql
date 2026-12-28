-- Run in an isolated fixture with a signed-in owner and one owned recipe.
begin;
do $test$
declare
  recipe uuid;
  op uuid := gen_random_uuid();
  stamp timestamptz := now();
  event bigint;
  other bigint;
  second_op uuid := gen_random_uuid();
begin
  select recipe_uuid into strict recipe from public.recipes where user_id = auth.uid() limit 1;
  event := public.record_cook(recipe, op, stamp);
  if public.record_cook(recipe, op, stamp) is distinct from event then raise exception 'retry duplicated'; end if;
  delete from public.recipe_history where user_id = auth.uid() and id = event;
  if not (op = any(public.undone_cook_ids())) then raise exception 'missing receipt'; end if;
  for attempt in 1..2 loop
    if attempt = 2 then
      other := public.record_cook(recipe, second_op, stamp);
      begin
        update public.recipe_history set operation_id = op where id = other;
        raise exception 'active operation reassigned to retired ID';
      exception when sqlstate 'RG002' then null;
      end;
      begin
        update public.recipe_history set operation_id = null where id = other;
        raise exception 'active operation cleared';
      exception when sqlstate 'RG002' then null;
      end;
      update public.recipe_history set feedback = 'kept' where id = other;
    end if;
    begin
      perform public.record_cook(recipe, op, stamp);
      raise exception 'undone event resurrected';
    exception when sqlstate 'RG001' then null;
    end;
  end loop;
  if not exists (select from public.recipe_history where id = other and user_id = auth.uid()
                 and operation_id = second_op and feedback = 'kept')
     or public.record_cook(recipe, second_op, stamp) is distinct from other then
    raise exception 'repeat meal lost';
  end if;
  perform public.record_cook(recipe, gen_random_uuid(), stamp);
end;
$test$;
rollback;
