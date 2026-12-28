\set ON_ERROR_STOP on
begin transaction read only;
set local lock_timeout = '5s';
set local statement_timeout = '30s';
do $preflight$
begin
  if (select array_agg(version::text order by version) from supabase_migrations.schema_migrations)
     is distinct from array(select lpad(i::text, 3, '0') from generate_series(1, 34) i) then
    raise exception 'unexpected predecessor ledger';
  end if;
  if exists (select from unnest(array['recipes','recipe_history','weekly_plans','plan_templates',
      'shopping_list','user_config','pantry_items']) t
      where not exists (select from pg_class where oid = to_regclass('public.' || t) and relrowsecurity)) then
    raise exception 'missing owner table or RLS';
  end if;
  if to_regprocedure('public.record_cook(uuid,uuid,timestamptz)') is null
     or to_regprocedure('public.import_cookbook_rows(jsonb)') is null
     or to_regprocedure('public.portable_cookbook()') is null
     or not exists (select from pg_index where indexrelid = 'public.recipe_history_owner_operation'::regclass
        and indrelid = 'public.recipe_history'::regclass and indisvalid and indisunique
        and pg_get_indexdef(indexrelid) like '%(user_id, operation_id)')
     or to_regclass('private.undone_cooks') is not null
     or to_regprocedure('private.guard_cook_operation()') is not null
     or to_regprocedure('public.undone_cook_ids()') is not null
     or exists (select from pg_trigger where tgrelid = 'public.recipe_history'::regclass
                and tgname = 'guard_cook_operation') then
    raise exception 'unexpected cook schema before 035';
  end if;
  if exists (select from public.recipe_history h where h.operation_id is not null
             and not exists (select from auth.users u where u.id = h.user_id)) then
    raise exception 'unowned cook operation';
  end if;
end;
$preflight$;
rollback;
