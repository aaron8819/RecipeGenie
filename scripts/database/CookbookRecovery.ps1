# 034/035 use a fresh target, unlike the in-place 016/017 drills.
function Get-CookbookDigestSql($Definition) {
    $tables = foreach ($table in $Definition.RequiredArchiveTables) {
        "select '$table', count(*)::text, coalesce(string_agg(h, '' order by h collate ""C""), '')
         from (select encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') h from $table t) rows"
    }
    # Hash rows in stable order. Include policies, constraints, grants and function bodies.
    @"
begin transaction isolation level repeatable read read only;
set local statement_timeout = '60s';
set local timezone = 'UTC';
set local search_path = pg_catalog;
with objects(kind, name, detail) as (
    $($tables -join " union all ")
    union all select 'journal', pg_get_serial_sequence('public.recipe_history','id'), concat(last_value,':',is_called)
        from public.recipe_history_id_seq
    union all select 'column', column_name, concat(data_type,is_nullable,column_default,is_identity,identity_generation)
        from information_schema.columns where table_schema='public' and table_name='recipe_history'
    union all select 'policy', tablename, to_jsonb(p)::text from pg_policies p where schemaname='public'
    union all select 'constraint', conrelid::regclass::text, pg_get_constraintdef(oid)
        from pg_constraint where connamespace in ('public'::regnamespace,'private'::regnamespace)
    union all select 'table', oid::regclass::text, concat(relrowsecurity,relforcerowsecurity,pg_get_userbyid(relowner))
        from pg_class where relnamespace in ('public'::regnamespace,'private'::regnamespace) and relkind='r'
    union all select 'grant', table_name, (to_jsonb(g) - 'table_catalog')::text from information_schema.table_privileges g
        where table_schema in ('public','private')
    union all select 'function', oid::regprocedure::text, concat(pg_get_functiondef(oid),pg_get_userbyid(proowner),
        has_function_privilege('anon',oid,'execute'),has_function_privilege('authenticated',oid,'execute'))
        from pg_proc where pronamespace in ('public'::regnamespace,'private'::regnamespace) and prokind='f'
    union all select 'trigger', tgname, concat(tgenabled,pg_get_triggerdef(oid))
        from pg_trigger where not tgisinternal and tgrelid in
        (select oid from pg_class where relnamespace in ('public'::regnamespace,'private'::regnamespace))
)
select encode(sha256(convert_to(string_agg(line, E'\n' order by line collate "C"),'UTF8')),'hex')
from (select jsonb_build_array(kind,name,detail)::text line from objects) ordered_objects;
rollback;
"@
}

function Assert-CookbookReceipt($Manifest, $Definition, $ArchivePath) {
    $r = $Manifest.restoreVerification
    $artifact = Get-ManifestArtifact $Manifest
    if ($Manifest.restoreVerified -isnot [bool] -or !$Manifest.restoreVerified -or !$r -or
        $r.targetType -cne 'local-loopback-disposable' -or
        $r.commitSha -cne $Manifest.gitCommitSha -or $r.migrationPath -cne $Definition.MigrationPath -or
        $r.migrationSha256 -cne $Manifest.migration.sha256 -or $r.preflightSha256 -cne $Manifest.preflight.sha256 -or
        $r.archiveSha256 -ne $artifact.sha256 -or $r.sourceSha256 -cne $Manifest.sourceSha256 -or
        $r.restoredSha256 -cne $Manifest.sourceSha256 -or
        ($r.migrationBaseline -join ',') -cne ($Definition.ExpectedAppliedMigrationVersions -join ',') -or
        [DateTimeOffset]$r.verifiedAtUtc -lt [DateTimeOffset]$Manifest.createdAtUtc -or
        [DateTimeOffset]$r.verifiedAtUtc -gt [DateTimeOffset]::UtcNow.AddMinutes(5)) {
        throw 'Missing or mismatched cookbook restoration evidence.'
    }
    foreach ($field in 'pgRestoreExitCode','preflightExitCode','digestExitCode') {
        if ($r.$field -isnot [long] -or $r.$field -ne 0) { throw "Invalid restore result for $field." }
    }
    Assert-CookbookArchive $ArchivePath $Definition
}

function Assert-CookbookArchive($ArchivePath, $Definition) {
    $list = & (Resolve-PostgreSqlTool pg_restore) --list $ArchivePath 2>$null
    if ($LASTEXITCODE -ne 0 -or !($list -match '^[0-9]+; +0 +0 +SEQUENCE SET public recipe_history_id_seq ') -or
        !(Test-ArchiveTableOfContents ($list -join "`n") $Definition).ExpectedApplicationMarkersFound) {
        throw 'Cookbook archive inspection failed.'
    }
}

function Invoke-CookbookRehearsal($Manifest, $Definition, $ArchivePath, [switch]$Restore) {
    $uri = [uri]$env:RECIPE_GENIE_DISPOSABLE_RESTORE_DATABASE_URL
    $database = "rg_rehearsal_$($Definition.PendingMigrationVersion)"
    if ($uri.Scheme -notin 'postgres','postgresql' -or $uri.Host -cne '127.0.0.1' -or
        $uri.Port -lt 1024 -or $uri.AbsolutePath -cne "/$database" -or $uri.Query -or $uri.Fragment -or
        $uri.UserInfo -cnotmatch '^postgres:(.+)$') { throw 'Expected dedicated loopback rehearsal target.' }
    $password = [uri]::UnescapeDataString($Matches[1])
    $saved = @(Get-ChildItem Env:PG*)
    try {
        foreach ($entry in $saved) { [Environment]::SetEnvironmentVariable($entry.Name, $null) }
        $env:PGHOST = '127.0.0.1'
        $env:PGPORT = [string]$uri.Port
        $env:PGUSER = 'postgres'
        $env:PGPASSWORD = $password
        $env:PGDATABASE = $database
        $env:PGCONNECT_TIMEOUT = '5'
        $psql = Resolve-PostgreSqlTool psql
        if ($Restore) {
            Assert-CookbookArchive $ArchivePath $Definition
            $empty = & $psql -XwqAt -c "select inet_server_addr()='127.0.0.1' and current_database()='$database' and to_regnamespace('private') is null and to_regnamespace('supabase_migrations') is null and to_regnamespace('public') is null" 2>$null
            if ($LASTEXITCODE -ne 0 -or $empty -cne 't') { throw 'Expected an unused local rehearsal database.' }
            & (Resolve-PostgreSqlTool pg_restore) -w --single-transaction --exit-on-error -d $database $ArchivePath 2>$null
            if ($LASTEXITCODE -ne 0) { throw 'Archive restoration failed. Stop and review the isolated target.' }
        }
        & $psql -XwqAt -v ON_ERROR_STOP=1 -f (Join-Path "$PSScriptRoot/../.." $Definition.PreflightPath) *> $null
        if ($LASTEXITCODE -ne 0) { throw 'Restored predecessor preflight failed.' }
        $digest = & $psql -XwqAt -v ON_ERROR_STOP=1 -c (Get-CookbookDigestSql $Definition) 2>$null
        if ($LASTEXITCODE -ne 0 -or $digest -isnot [string] -or $digest -cne $Manifest.sourceSha256) {
            throw 'Restored cookbook does not match the source.'
        }
        if ((Get-FileHash -LiteralPath $ArchivePath).Hash -ne (Get-ManifestArtifact $Manifest).sha256) {
            throw 'Archive changed during rehearsal.'
        }
        return $digest
    } finally {
        foreach ($entry in Get-ChildItem Env:PG*) { [Environment]::SetEnvironmentVariable($entry.Name, $null) }
        foreach ($entry in $saved) { [Environment]::SetEnvironmentVariable($entry.Name, $entry.Value) }
    }
}
