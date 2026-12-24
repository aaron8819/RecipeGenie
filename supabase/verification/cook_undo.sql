-- Run in an isolated fixture with a signed-in owner and one owned recipe.
begin;
do $test$
declare
  recipe uuid;
  op uuid := gen_random_uuid();
  stamp timestamptz := now();
  event bigint;
  other bigint;
begin
  select recipe_uuid into strict recipe from public.recipes where user_id = auth.uid() limit 1;
  event := public.record_cook(recipe, op, stamp);
  if public.record_cook(recipe, op, stamp) is distinct from event then raise exception 'retry duplicated'; end if;
  other := public.record_cook(recipe, gen_random_uuid(), stamp);
  delete from public.recipe_history where user_id = auth.uid() and id = event;
  for attempt in 1..2 loop
    begin
      perform public.record_cook(recipe, op, stamp);
      raise exception 'undone event resurrected';
    exception when sqlstate 'RG001' then null;
    end;
  end loop;
  if not exists (select from public.recipe_history where id = other and user_id = auth.uid()) then
    raise exception 'repeat meal lost';
  end if;
  perform public.record_cook(recipe, gen_random_uuid(), stamp);
end;
$test$;
rollback;
