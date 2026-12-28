begin;
-- Additive only. Old journal entries keep their generated IDs and date values.
alter table public.recipes add column import_source jsonb;
alter table public.recipe_history add column operation_id uuid;
alter table public.recipe_history alter column operation_id set default gen_random_uuid();
alter table public.recipe_history add column feedback text check (length(feedback) <= 2000);
create unique index recipe_history_owner_operation on public.recipe_history(user_id, operation_id);

-- One MVCC snapshot, with no PostgREST row cap on individual collections.
create function public.portable_cookbook() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'version', 1, 'owner', auth.uid(),
    'recipes', (select coalesce(jsonb_agg(to_jsonb(r) order by recipe_uuid), '[]') from (
      select recipe_uuid, name, category, servings, yield_metadata, favorite, tags,
        ingredient_sections, instruction_sections, notes, import_source, image_url, prep_time_minutes,
        cook_time_minutes, total_time_minutes, created_at, updated_at
      from public.recipes where user_id = auth.uid()
    ) r),
    'history', (select coalesce(jsonb_agg(to_jsonb(h) order by operation_id), '[]') from (
      select coalesce(operation_id, lpad(to_hex(id), 32, '0')::uuid) as operation_id,
        recipe_uuid, date_made, feedback
      from public.recipe_history where user_id = auth.uid()
    ) h),
    'pantry', (select coalesce(jsonb_agg(to_jsonb(p) order by id), '[]') from (
      select id, item, created_at from public.pantry_items where user_id = auth.uid()
    ) p),
    'weeks', (select coalesce(jsonb_agg(to_jsonb(w) order by week_date), '[]') from (
      select week_date, recipe_uuids, day_assignment_recipe_uuids, made_recipe_uuids,
        scale, generated_at from public.weekly_plans where user_id = auth.uid()
    ) w),
    'templates', (select coalesce(jsonb_agg(to_jsonb(t) order by id), '[]') from (
      select id, name, recipe_uuids, day_assignment_recipe_uuids, category_selection,
        created_at, updated_at from public.plan_templates where user_id = auth.uid()
    ) t),
    'settings', (select to_jsonb(c) from (
      select auto_assign_days, categories, default_selection, enabled_planner_categories,
        excluded_days, history_exclusion_days, onboarding_completed_at, preferred_days, week_start_day
      from public.user_config where user_id = auth.uid()
    ) c),
    'shopping', (select document from public.shopping_list where user_id = auth.uid())
  ) where auth.uid() is not null;
$$;

-- Only missing records reviewed in the preview are submitted. A competing
-- insert fails the transaction. The caller must refresh and reconcile again.
create function public.import_cookbook_rows(p_rows jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null or p_rows->>'owner' is distinct from owner_id::text
    or p_rows->'version' is distinct from '1'::jsonb then
    raise exception 'Invalid cookbook owner or version';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cookbook:' || owner_id::text, 0));

  insert into public.recipes(id, recipe_uuid, user_id, name, category, servings, yield_metadata,
    favorite, tags, ingredient_sections, instruction_sections, notes, import_source, image_url, prep_time_minutes,
    cook_time_minutes, total_time_minutes, created_at, updated_at)
  select recipe_uuid::text, recipe_uuid, owner_id, name, category, servings, yield_metadata,
    favorite, tags, ingredient_sections, instruction_sections, notes, import_source, image_url, prep_time_minutes,
    cook_time_minutes, total_time_minutes, created_at, updated_at
  from jsonb_populate_recordset(null::public.recipes, p_rows->'recipes');

  insert into public.pantry_items(user_id, id, item, created_at)
  select owner_id, id, item, created_at
  from jsonb_populate_recordset(null::public.pantry_items, p_rows->'pantry');

  insert into public.plan_templates(user_id, id, name, recipe_uuids, day_assignment_recipe_uuids,
    category_selection, created_at, updated_at)
  select owner_id, id, name, recipe_uuids, day_assignment_recipe_uuids,
    category_selection, created_at, updated_at
  from jsonb_populate_recordset(null::public.plan_templates, p_rows->'templates');

  insert into public.weekly_plans(user_id, week_date, recipe_uuids, day_assignment_recipe_uuids,
    made_recipe_uuids, scale, generated_at)
  select owner_id, week_date, recipe_uuids, day_assignment_recipe_uuids,
    made_recipe_uuids, scale, generated_at
  from jsonb_populate_recordset(null::public.weekly_plans, p_rows->'weeks');

  if p_rows->'settings' <> 'null'::jsonb then
    insert into public.user_config(user_id, auto_assign_days, categories, default_selection,
      enabled_planner_categories, excluded_days, history_exclusion_days,
      onboarding_completed_at, preferred_days, week_start_day)
    select owner_id, auto_assign_days, categories, default_selection,
      enabled_planner_categories, excluded_days, history_exclusion_days,
      onboarding_completed_at, preferred_days, week_start_day
    from jsonb_populate_record(null::public.user_config, p_rows->'settings');
  end if;

  if exists (
    select 1 from public.recipe_history h join jsonb_array_elements(p_rows->'history') e
      on h.operation_id is null and lpad(to_hex(h.id), 32, '0')::uuid = (e->>'operation_id')::uuid
    where h.user_id = owner_id
  ) then raise exception 'Journal changed. Preview again.'; end if;
  insert into public.recipe_history(user_id, operation_id, recipe_uuid, date_made, feedback)
  select owner_id, operation_id, recipe_uuid, date_made, feedback
  from jsonb_populate_recordset(null::public.recipe_history, p_rows->'history');
end;
$$;

-- A retry uses the original event UUID. Distinct meals always have distinct UUIDs.
create function public.record_cook(p_recipe uuid, p_operation uuid, p_date timestamptz)
returns bigint language plpgsql security invoker set search_path = '' as $$
declare
  event_id bigint;
begin
  if auth.uid() is null or p_operation is null then raise exception 'Missing cook identity'; end if;
  insert into public.recipe_history(user_id, recipe_uuid, operation_id, date_made)
    values(auth.uid(), p_recipe, p_operation, p_date)
    on conflict (user_id, operation_id) do nothing returning id into event_id;
  if event_id is null then
    select id into strict event_id from public.recipe_history
    where user_id = auth.uid() and operation_id = p_operation and recipe_uuid = p_recipe and date_made = p_date;
  end if;
  return event_id;
end;
$$;

revoke all on function public.portable_cookbook(), public.import_cookbook_rows(jsonb),
  public.record_cook(uuid,uuid,timestamptz) from public, anon;
grant execute on function public.portable_cookbook(), public.import_cookbook_rows(jsonb),
  public.record_cook(uuid,uuid,timestamptz) to authenticated;
commit;
