// Standalone policy test. Never connects to an existing database or applies migrations.
import { execFileSync } from 'node:child_process'
import { randomBytes, randomInt } from 'node:crypto'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  unlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const bin = process.argv[2] || 'C:/Program Files/PostgreSQL/17/bin'
const migrations = new URL('../../supabase/migrations/', import.meta.url)
const policies = {
  recipes: 'users_own_recipes',
  recipe_history: 'users_own_history',
  user_config: 'users_own_config',
  pantry_items: 'users_own_pantry',
  weekly_plans: 'users_own_plans',
  plan_templates: 'users_own_templates',
  shopping_list: 'users_own_shopping',
}
const tables = Object.keys(policies)
const normalize = (s) => s.replace(/\s+/g, ' ').trim()
const ddl = readdirSync(migrations)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .flatMap(
    (f) =>
      readFileSync(new URL(f, migrations), 'utf8').match(
        /^\s*(?:(?:create|alter|drop)\s+policy\b|alter\s+table\s+(?:only\s+)?(?:"?public"?\.)?"?\w+"?\s+(?:enable|disable|force|no force) row level security)[^;]*;/gim
      ) ?? []
  )
  .map(normalize)
  .filter((line) =>
    tables.some((t) =>
      new RegExp(' (?:on|table) (?:only )?(?:"?public"?\\.)?"?' + t + '"?[ ;]', 'i').test(line)
    )
  )
// Fail for review on policy changes. Never execute arbitrary migration text.
const statements = []
for (const [table, policy] of Object.entries(policies)) {
  statements.push('ALTER TABLE "public"."' + table + '" ENABLE ROW LEVEL SECURITY;')
  statements.push(
    'CREATE POLICY "' +
      policy +
      '" ON "public"."' +
      table +
      '" USING (("auth"."uid"() = "user_id")) WITH CHECK (("auth"."uid"() = "user_id"));'
  )
}
// Shopping's final policy is read-only. Check each historical transition in order.
const transitions = [
  'drop policy if exists users_own_shopping on public.shopping_list;',
  'create policy users_read_own_shopping_document on public.shopping_list for select to authenticated using ((select auth.uid()) = user_id);',
  'create policy users_update_own_shopping_document on public.shopping_list for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);',
  'drop policy users_update_own_shopping_document on public.shopping_list;',
]
assert.deepEqual(ddl.slice(statements.length), transitions)
assert.deepEqual(
  ddl.slice(0, statements.length).sort(),
  [...statements].sort(),
  'Review changes to owner RLS before testing'
)

const root = mkdtempSync(join(tmpdir(), 'rg-owner-test-'))
const data = join(root, 'data')
const port = String(randomInt(49152, 65536))
const password = randomBytes(32).toString('hex')
const pwfile = join(root, 'password')
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) =>
    /^(systemroot|windir|path|temp|tmp|comspec|userprofile|appdata|localappdata|username)$/i.test(
      key
    )
  )
)
function run(program, args, input, extra = {}) {
  return execFileSync(join(bin, program + (process.platform === 'win32' ? '.exe' : '')), args, {
    input,
    encoding: 'utf8',
    windowsHide: true,
    stdio: program === 'pg_ctl' ? 'ignore' : 'pipe',
    env: { ...env, ...extra },
    timeout: 60000,
  })
}
function query(sql) {
  return run(
    'psql',
    [
      '-X',
      '-w',
      '-qAt',
      '-v',
      'ON_ERROR_STOP=1',
      '-h',
      '127.0.0.1',
      '-p',
      port,
      '-U',
      'rg_test',
      '-d',
      'postgres',
    ],
    sql,
    { PGPASSWORD: password, PGCONNECT_TIMEOUT: '5' }
  ).trim()
}
const a = 'aaaaaaaa-aaaa-4000-8000-aaaaaaaaaaaa'
const b = 'bbbbbbbb-bbbb-4000-8000-bbbbbbbbbbbb'

try {
  writeFileSync(pwfile, password + '\n', { mode: 0o600 })
  run('initdb', [
    '-D',
    data,
    '--locale=C',
    '-E',
    'UTF8',
    '--no-sync',
    '--auth=scram-sha-256',
    '--pwfile=' + pwfile,
    '-U',
    'rg_test',
  ])
  unlinkSync(pwfile)
  run('pg_ctl', [
    '-D',
    data,
    '-l',
    join(root, 'server.log'),
    '-o',
    '-h 127.0.0.1 -p ' + port,
    '-w',
    'start',
  ])

  assert.equal(query('show data_directory;').replaceAll('\\', '/'), data.replaceAll('\\', '/'))
  const sql = [
    'begin;',
    'create role authenticated nologin nosuperuser nobypassrls;',
    'create schema auth;',
    "create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;",
    'grant usage on schema auth to authenticated;',
  ]
  for (const table of tables) {
    sql.push(
      'create table public.' + table + ' (user_id uuid not null, recipe_uuid uuid not null);',
      'insert into public.' +
        table +
        " values ('" +
        a +
        "','" +
        b +
        "'),('" +
        b +
        "','" +
        a +
        "');",
      'grant select on public.' + table + ' to authenticated;'
    )
  }
  sql.push(
    ...statements,
    ...transitions,
    'set local role authenticated;',
    'select current_user,' + tables.map((t) => "row_security_active('" + t + "')").join(',') + ';'
  )
  const expected = ['authenticated' + '|t'.repeat(tables.length)]
  for (const owner of [a, b, '']) {
    sql.push("set local request.jwt.claim.sub = '" + owner + "';")
    for (const table of tables) {
      const other = owner === a ? b : a
      sql.push('select count(*),min(user_id::text) from ' + table + ';')
      expected.push(owner ? '1|' + owner : '0|')
      if (owner) {
        // The foreign recipe UUID deliberately equals the current owner UUID.
        sql.push(
          'select count(*) from ' + table + " where recipe_uuid='" + owner + "';",
          'select count(*) from ' + table + " where recipe_uuid='" + other + "';",
          'select count(*) from ' + table + " where user_id='" + other + "';"
        )
        expected.push('0', '1', '0')
      }
    }
  }
  sql.push('rollback;')
  assert.deepEqual(query(sql.join('\n')).split(/\r?\n/), expected)
} finally {
  if (existsSync(join(data, 'postmaster.pid')))
    run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'])
  rmSync(root, { recursive: true, force: true, maxRetries: 3 })
}

console.log(
  'PASS: ' +
    tables.length +
    ' tables, ' +
    tables.length * 9 +
    ' read checks across two owners and missing identity. Test server removed.'
)
