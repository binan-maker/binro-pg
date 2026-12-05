
-- BINRO PG — STAGE 04
-- Read-only inspection of rent agreement and stay triggers/functions.

SELECT
    n.nspname AS schema_name,
    p.proname AS function_name,
    pg_get_function_identity_arguments(p.oid) AS arguments,
    pg_get_functiondef(p.oid) AS function_definition
FROM pg_proc AS p
JOIN pg_namespace AS n
    ON n.oid = p.pronamespace
WHERE n.nspname IN ('public', 'app_private')
  AND (
      p.proname IN (
          'guard_rent_agreement_write',
          'guard_rent_agreement_term_write'
      )
      OR p.proname ILIKE '%stay%close%'
      OR p.proname ILIKE '%transfer%'
  )
ORDER BY n.nspname, p.proname;

-- Inspect triggers attached to the Stage 04 tables.

SELECT
    c.relname AS table_name,
    t.tgname AS trigger_name,
    p.proname AS function_name,
    pg_get_triggerdef(t.oid) AS trigger_definition
FROM pg_trigger AS t
JOIN pg_class AS c
    ON c.oid = t.tgrelid
JOIN pg_proc AS p
    ON p.oid = t.tgfoid
JOIN pg_namespace AS n
    ON n.oid = c.relnamespace
WHERE NOT t.tgisinternal
  AND n.nspname = 'public'
  AND c.relname IN (
      'tenant_stays',
      'rent_agreements',
      'rent_agreement_terms'
  )
ORDER BY c.relname, t.tgname;
