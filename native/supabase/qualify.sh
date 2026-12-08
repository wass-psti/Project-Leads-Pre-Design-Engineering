#!/usr/bin/env bash
# Operates exclusively inside the PostgreSQL service container created by CI.
set -euo pipefail
[[ "${CI:-}" == true && "${NATIVE_PG_CONTAINER:-}" =~ ^[a-f0-9]{64}$ ]]
[[ "$(docker inspect --format '{{.Config.Image}}' "$NATIVE_PG_CONTAINER")" == postgres:17.6 ]]
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
pg() { docker exec -i "$NATIVE_PG_CONTAINER" psql -X -U postgres -v ON_ERROR_STOP=1 "$@"; }
dump() { docker exec "$NATIVE_PG_CONTAINER" pg_dump -U postgres "$@" | sed '/^\\restrict /d; /^\\unrestrict /d'; }
pg -d postgres <<'SQL'
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE DATABASE plpde_reference;
CREATE DATABASE plpde_native;
CREATE DATABASE plpde_rollback;
SQL
echo "1. Contract and source blob reconciliation"
node scripts/native-foundation.mjs
echo "2. Original certified migrations replayed independently"
for file in packages/database/prisma/migrations/*/migration.sql; do
  pg -d plpde_reference --single-transaction < "$file" >/dev/null
done
echo "3. Shared-schema collision and default privilege fixture"
for db in plpde_native plpde_rollback; do
  pg -d "$db" < native/supabase/fixture.sql >/dev/null
done
dump --schema=public --schema=auth --schema=inventory --schema=pdl_booking --schema=watchdog_board plpde_native > "$tmp/before"
dump --schema=public --schema=auth --schema=inventory --schema=pdl_booking --schema=watchdog_board plpde_rollback > "$tmp/before-rollback"
echo "4. Atomic application of private-schema candidate"
pg -d plpde_native < native/supabase/project-leads-foundation.sql >/dev/null
echo "5. Existing CRM fixture definitions, ACLs and records unchanged"
dump --schema=public --schema=auth --schema=inventory --schema=pdl_booking --schema=watchdog_board plpde_native > "$tmp/after"
diff -u "$tmp/before" "$tmp/after"
echo "6. Exact table, column, enum, constraint and index parity"
for pair in plpde_reference:public plpde_native:project_leads; do
  db="${pair%:*}"; schema="${pair#*:}"
  { printf 'SET search_path TO "%s", pg_catalog, pg_temp;\n' "$schema"; cat native/supabase/catalog-snapshot.sql; } |
    pg -d "$db" -qAt > "$tmp/$db"
done
diff -u "$tmp/plpde_reference" "$tmp/plpde_native"
[[ "$(pg -d plpde_native -Atc "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='project_leads' AND c.relkind='r' AND c.relrowsecurity")" == 55 ]]
echo "7. No direct client/service access to private schema or tables"
pg -d plpde_native <<'SQL'
DO $$
DECLARE role_name text; target record;
BEGIN
 FOR role_name IN SELECT unnest(ARRAY['anon','authenticated','service_role']) LOOP
  IF has_schema_privilege(role_name,'project_leads','USAGE') OR has_schema_privilege(role_name,'project_leads','CREATE') THEN
   RAISE EXCEPTION 'Unexpected schema grant for %',role_name;
  END IF;
  FOR target IN SELECT oid FROM pg_class WHERE relnamespace='project_leads'::regnamespace AND relkind='r' LOOP
   IF has_table_privilege(role_name,target.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
    RAISE EXCEPTION 'Unexpected table grant for %',role_name;
   END IF;
  END LOOP;
 END LOOP;
 IF EXISTS (
  SELECT 1 FROM pg_constraint c JOIN pg_class a ON a.oid=c.conrelid JOIN pg_class b ON b.oid=c.confrelid
  WHERE a.relnamespace='project_leads'::regnamespace AND c.contype='f' AND b.relnamespace<>a.relnamespace
 ) THEN RAISE EXCEPTION 'Cross-schema foreign key'; END IF;
END $$;
SQL
echo "8. Reapplication refuses existing schema without changing it"
if pg -d plpde_native < native/supabase/project-leads-foundation.sql > "$tmp/replay" 2>&1; then
  echo "Unexpected replay success"; exit 1
fi
grep -F 'schema "project_leads" already exists' "$tmp/replay"
{ printf 'SET search_path TO project_leads, pg_catalog, pg_temp;\n'; cat native/supabase/catalog-snapshot.sql; } | pg -d plpde_native -qAt > "$tmp/replayed"
diff -u "$tmp/plpde_native" "$tmp/replayed"
echo "9. Forced late failure rolls back the entire candidate"
sed '$s/^COMMIT;$/SELECT 1\/0; COMMIT;/' native/supabase/project-leads-foundation.sql > "$tmp/failing.sql"
if pg -d plpde_rollback < "$tmp/failing.sql" > "$tmp/failure" 2>&1; then
  echo "Unexpected failure acceptance"; exit 1
fi
grep -F 'division by zero' "$tmp/failure"
[[ "$(pg -d plpde_rollback -Atc "SELECT count(*) FROM pg_namespace WHERE nspname='project_leads'")" == 0 ]]
dump --schema=public --schema=auth --schema=inventory --schema=pdl_booking --schema=watchdog_board plpde_rollback > "$tmp/after-rollback"
diff -u "$tmp/before-rollback" "$tmp/after-rollback"
echo "PASS: all nine native foundation qualification stages; no production activation."
