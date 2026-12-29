import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function assertTrue(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

const migration1Path = resolve(
  process.cwd(),
  'supabase/migrations/20261228000001_create_user_profiles.sql'
);
const migration2Path = resolve(
  process.cwd(),
  'supabase/migrations/20261228000002_harden_onboarding_completion.sql'
);

const sql1 = readFileSync(migration1Path, 'utf8');
const sql2 = readFileSync(migration2Path, 'utf8');

const checks = [
  {
    name: '[static SQL] baseline migration enables and forces RLS with auth.uid() policies',
    run() {
      assertTrue(/ENABLE\s+ROW\s+LEVEL\s+SECURITY/i.test(sql1), 'RLS must be enabled');
      assertTrue(/FORCE\s+ROW\s+LEVEL\s+SECURITY/i.test(sql1), 'RLS must be forced');
      assertTrue(/profiles_select_own[\s\S]*USING\s*\(\s*auth\.uid\(\)\s*=\s*user_id\s*\)/i.test(sql1), 'SELECT policy must check auth.uid() = user_id');
      assertTrue(/profiles_insert_own[\s\S]*WITH\s+CHECK\s*\(\s*auth\.uid\(\)\s*=\s*user_id\s*\)/i.test(sql1), 'INSERT policy must check auth.uid() = user_id');
      assertTrue(/profiles_update_own[\s\S]*USING\s*\(\s*auth\.uid\(\)\s*=\s*user_id\s*\)[\s\S]*WITH\s+CHECK\s*\(\s*auth\.uid\(\)\s*=\s*user_id\s*\)/i.test(sql1), 'UPDATE policy must check auth.uid() = user_id on both USING and WITH CHECK');
    },
  },
  {
    name: '[static SQL] hardening migration is non-destructive and contains no service_role references',
    run() {
      assertTrue(!/DROP\s+TABLE/i.test(sql2), 'Must not drop profiles table');
      assertTrue(!/DELETE\s+FROM/i.test(sql2), 'Must not delete user rows');
      assertTrue(!/DROP\s+POLICY/i.test(sql2), 'Must preserve existing RLS policies');
      assertTrue(!/service_role/i.test(sql2), 'Must not expose service_role');
      const withoutStaticExecute = sql2
        .replace(/GRANT\s+EXECUTE/gi, '')
        .replace(/EXECUTE\s+FUNCTION/gi, '');
      assertTrue(!/\bEXECUTE\s+/i.test(withoutStaticExecute), 'Must not use dynamic SQL EXECUTE');
    },
  },
  {
    name: '[static SQL] table grants revoked and replaced with least-privilege column grants',
    run() {
      assertTrue(/REVOKE\s+ALL\s+ON\s+TABLE\s+public\.profiles\s+FROM\s+PUBLIC;/i.test(sql2), 'Revoke from PUBLIC');
      assertTrue(/REVOKE\s+ALL\s+ON\s+TABLE\s+public\.profiles\s+FROM\s+anon;/i.test(sql2), 'Revoke from anon');
      assertTrue(/REVOKE\s+ALL\s+ON\s+TABLE\s+public\.profiles\s+FROM\s+authenticated;/i.test(sql2), 'Revoke table grants from authenticated');
      assertTrue(/GRANT\s+SELECT\s+ON\s+TABLE\s+public\.profiles\s+TO\s+authenticated;/i.test(sql2), 'Grant SELECT to authenticated');
      assertTrue(
        /GRANT\s+INSERT\s*\(\s*user_id,\s*first_name,\s*middle_name,\s*last_name,\s*phone_number\s*\)\s+ON\s+TABLE\s+public\.profiles\s+TO\s+authenticated;/is.test(sql2),
        'INSERT grant must exclude onboarding_completed, created_at, and updated_at'
      );
      assertTrue(
        /GRANT\s+UPDATE\s*\(\s*first_name,\s*middle_name,\s*last_name,\s*phone_number\s*\)\s+ON\s+TABLE\s+public\.profiles\s+TO\s+authenticated;/is.test(sql2),
        'UPDATE grant must exclude user_id, onboarding_completed, created_at, and updated_at'
      );
      assertTrue(!/GRANT\s+DELETE/i.test(sql2), 'Must not grant DELETE');
    },
  },
  {
    name: '[static SQL] triggers protect onboarding_completed, user_id, created_at, and updated_at',
    run() {
      assertTrue(/handle_profiles_before_insert/i.test(sql2), 'Must define before-insert trigger');
      assertTrue(/NEW\.onboarding_completed\s+IS\s+DISTINCT\s+FROM\s+false/i.test(sql2), 'Before-insert must block onboarding_completed != false');
      assertTrue(/NEW\.user_id\s+IS\s+DISTINCT\s+FROM\s+OLD\.user_id/i.test(sql2), 'Before-update must block user_id changes');
      assertTrue(/NEW\.onboarding_completed\s+IS\s+DISTINCT\s+FROM\s+OLD\.onboarding_completed/i.test(sql2), 'Before-update must block direct onboarding_completed changes');
      assertTrue(/NEW\.created_at\s*:=\s*OLD\.created_at;/i.test(sql2), 'Before-update must preserve created_at');
      assertTrue(/NEW\.updated_at\s*:=\s*pg_catalog\.now\(\);/i.test(sql2), 'Before-update must refresh updated_at');
    },
  },
  {
    name: '[static SQL] complete_user_onboarding RPC derives owner from auth.uid() and locks down execution',
    run() {
      const sigMatch =
        /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.complete_user_onboarding\s*\(([\s\S]*?)\)\s*RETURNS\s+public\.profiles/i.exec(
          sql2
        );
      assertTrue(Boolean(sigMatch), 'Must define public.complete_user_onboarding returning public.profiles');
      const params = sigMatch[1];
      assertTrue(!/user_id/i.test(params), 'RPC must never accept user_id');
      assertTrue(!/onboarding_completed/i.test(params), 'RPC must never accept onboarding_completed');
      assertTrue(/SECURITY\s+DEFINER/i.test(sql2), 'RPC must be SECURITY DEFINER');
      assertTrue(/SET\s+search_path\s*=\s*''/i.test(sql2), 'RPC must set empty search_path');
      assertTrue(/v_user_id\s*:=\s*auth\.uid\(\);/i.test(sql2), 'RPC must use auth.uid()');
      assertTrue(/IF\s+v_user_id\s+IS\s+NULL\s+THEN/i.test(sql2), 'RPC must reject unauthenticated callers');
      assertTrue(/v_phone_number\s+!~\s+'\^\\\+91\[0-9\]\{10\}\$'/i.test(sql2), 'RPC must validate +91 10-digit phone');
      assertTrue(/ON\s+CONFLICT\s*\(\s*user_id\s*\)\s+DO\s+NOTHING/i.test(sql2), 'RPC must handle concurrent inserts safely');
      assertTrue(/FOR\s+UPDATE/i.test(sql2), 'RPC must lock existing row FOR UPDATE');
      assertTrue(/IF\s+v_existing\.onboarding_completed\s+IS\s+TRUE/i.test(sql2), 'RPC must preserve completed profiles');
      assertTrue(
        /REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.complete_user_onboarding\(text,\s*text,\s*text,\s*text\)\s+FROM\s+PUBLIC;/i.test(sql2),
        'Revoke RPC execute from PUBLIC'
      );
      assertTrue(
        /REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.complete_user_onboarding\(text,\s*text,\s*text,\s*text\)\s+FROM\s+anon;/i.test(sql2),
        'Revoke RPC execute from anon'
      );
      assertTrue(
        /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.complete_user_onboarding\(text,\s*text,\s*text,\s*text\)\s+TO\s+authenticated;/i.test(sql2),
        'Grant RPC execute only to authenticated'
      );
    },
  },
];

let passed = 0;
for (const c of checks) {
  c.run();
  passed += 1;
  console.log(`PASS ${c.name}`);
}
console.log(
  `\n${passed}/${checks.length} static SQL migration checks passed (NOT live PostgreSQL execution).`
);
