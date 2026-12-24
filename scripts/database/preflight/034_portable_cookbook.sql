\set ON_ERROR_STOP on
begin transaction read only;
set local lock_timeout = '5s';
set local statement_timeout = '30s';
do $preflight$
begin
  if (select array_agg(version::text order by version) from supabase_migrations.schema_migrations)
     is distinct from array(select lpad(i::text, 3, '0') from generate_series(1, 33) i) then
    raise exception 'unexpected predecessor ledger';
  end if;
  if exists (select from unnest(array['recipes','recipe_history','weekly_plans','plan_templates',
      'shopping_list','user_config','pantry_items']) t
      where not exists (select from pg_class where oid = to_regclass('public.' || t) and relrowsecurity)) then
    raise exception 'missing owner table or RLS';
  end if;
  if exists (select from information_schema.columns where table_schema = 'public' and
      ((table_name = 'recipe_history' and column_name in ('feedback','operation_id')) or
       (table_name = 'recipes' and column_name = 'import_source')))
     or to_regclass('public.recipe_history_owner_operation') is not null
     or to_regprocedure('public.record_cook(uuid,uuid,timestamptz)') is not null
     or to_regprocedure('public.import_cookbook_rows(jsonb)') is not null
     or to_regprocedure('public.portable_cookbook()') is not null then
    raise exception 'unexpected cookbook schema before 034';
  end if;
  -- Existing rows get NULL operations. Legacy archive keys derive from positive history IDs.
  if exists (select from public.recipe_history where id <= 0 or date_made is null) then
    raise exception 'incompatible journal data';
  end if;
end;
$preflight$;
rollback;
