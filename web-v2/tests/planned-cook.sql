-- Disposable local fixture only. Requires an uncooked meal in the second account.
begin;
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='willow-b@example.test'),true) is not null;
set local role authenticated;
do $$
declare
 w public.weekly_plans%rowtype;
 r uuid;
 first_id bigint;
 manual bigint;
begin
 select * into strict w from public.weekly_plans
 where user_id=auth.uid() and cardinality(recipe_uuids)>0
   and cardinality(made_recipe_uuids)=0 order by week_date limit 1;
 r:=w.recipe_uuids[1];
 perform public.record_planned_cook(w.week_date,r,now(),null);
 select id into strict first_id from public.recipe_history where planned_week=w.week_date and recipe_uuid=r;
 insert into public.recipe_history(user_id,recipe_uuid,date_made) values(auth.uid(),r,now()) returning id into manual;
 begin
 perform public.record_planned_cook(w.week_date,r,now(),null);
 raise exception 'duplicate allowed' using errcode='22000';
 exception when raise_exception then if sqlerrm <> 'invalid or already recorded cook' then raise; end if;
 end;
 begin
 perform public.record_planned_cook(w.week_date,r,null,manual);
 raise exception 'wrong ID accepted' using errcode='22000';
 exception when raise_exception then if sqlerrm <> 'cook changed' then raise; end if;
 end;
 perform public.record_planned_cook(w.week_date,r,null,first_id);
 perform public.record_planned_cook(w.week_date,r,now(),null);
 begin
 perform public.record_planned_cook(w.week_date,r,null,first_id);
 raise exception 'replay accepted' using errcode='22000';
 exception when raise_exception then if sqlerrm <> 'cook changed' then raise; end if;
 end;
 assert exists(select from public.recipe_history where id=manual);
 assert exists(select from public.recipe_history where recipe_uuid=r and planned_week=w.week_date and id<>first_id);
 assert exists(select from public.weekly_plans where week_date=w.week_date and r=any(made_recipe_uuids));
end $$;
rollback;
