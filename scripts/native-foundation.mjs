import { readFileSync,readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const root=new URL("../",import.meta.url);
const read=path=>readFileSync(new URL(path,root),"utf8");
const inventoryPath="native/contract-inventory.json";
const sqlPath="native/supabase/project-leads-foundation.sql";
const expected=JSON.parse(read(inventoryPath));
const original="-- CreateSchema\nCREATE SCHEMA IF NOT EXISTS \"public\";\n\n";
const preamble="-- CP-PL-PDE-01H-UAT.2: UNAPPLIED REVIEW CANDIDATE.\n-- Derived from seven certified Project Leads migrations. Do not apply to CRM without approval.\n-- Atomic, fresh-schema only. No data, roles, grants or DDL outside project_leads.\nBEGIN;\nCREATE SCHEMA \"project_leads\";\nSET LOCAL search_path TO \"project_leads\", pg_catalog, pg_temp;\n";
const suffixStart="-- Preserve the private backend boundary. No signed RPCs are exposed in this increment.\nREVOKE ALL ON SCHEMA \"project_leads\" FROM PUBLIC, anon, authenticated, service_role;\nREVOKE ALL ON ALL TABLES IN SCHEMA \"project_leads\" FROM PUBLIC, anon, authenticated, service_role;\nREVOKE ALL ON ALL SEQUENCES IN SCHEMA \"project_leads\" FROM PUBLIC, anon, authenticated, service_role;\nREVOKE ALL ON ALL FUNCTIONS IN SCHEMA \"project_leads\" FROM PUBLIC, anon, authenticated, service_role;\n";
const migrationDirectory="packages/database/prisma/migrations/";
const names=readdirSync(new URL(migrationDirectory,root),{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>entry.name).sort();
assert.deepEqual(names,expected.sourceMigrations.map(m=>m.name));
const sources=names.map(name=>{
  const bytes=readFileSync(new URL(migrationDirectory+name+"/migration.sql",root));
  const blob=createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");
  return {name,blob,sql:bytes.toString("utf8")};
});
assert.deepEqual(sources.map(({name,blob})=>({name,blob})),expected.sourceMigrations,"Certified migration blobs must remain exact");
const models=[...read("packages/database/prisma/schema.prisma").matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\n\}/g)].map(m=>({model:m[1],table:m[2].match(/@@map\("([^"]+)"\)/)?.[1]??m[1],schema:"project_leads"}));
assert.equal(models.length,55);
assert.equal(new Set(models.map(m=>m.table)).size,55);
const policies=read("apps/api/src/identity/operation-access.ts").split("\n").filter(line=>line.trim().startsWith('{"id":')).map(line=>JSON.parse(line.trim().replace(/,$/,"")));
const api=JSON.parse(read("docs/api/openapi.generated.json"));
const operations=Object.entries(api.paths).flatMap(([path,methods])=>Object.entries(methods).filter(([method])=>["get","post","put","patch","delete"].includes(method)).map(([method,operation])=>{
  const p=policies.find(row=>row.id===operation.operationId);
  assert.ok(p&&p.method===method.toUpperCase()&&p.path===path,"Missing or mismatched capability: "+operation.operationId);
  return {...p,area:operation.tags[0],nativeStatus:p.condition==="delivery-deferred"?"deferred":"unimplemented"};
}));
assert.equal(operations.length,156);
assert.equal(policies.length,156);
assert.equal(new Set(operations.map(op=>op.id)).size,156);
assert.deepEqual(models,expected.models);
assert.deepEqual(operations,expected.operations);
const bodies=sources.map((m,i)=>{
  if(i===0)assert.ok(m.sql.startsWith(original),"Unexpected initial migration preamble");
  const sql=i===0?m.sql.slice(original.length):m.sql;
  // Review barrier, not a general SQL parser. The certified input blobs above are immutable.
  assert.doesNotMatch(sql,/(?:\b(?:public|auth|storage)\s*\.|"public"|"auth"|"storage"|\b(?:CREATE SCHEMA|CREATE EXTENSION|SET search_path|BEGIN;|COMMIT;|DROP TABLE)\b)/i);
  return "\n-- Source: "+m.name+"\n"+sql.trim()+"\n";
});
const result=preamble+bodies.join("")+"\n"+suffixStart+models.map(m=>'ALTER TABLE "project_leads"."'+m.table+'" ENABLE ROW LEVEL SECURITY;').join("\n")+"\nCOMMIT;\n";
assert.equal(read(sqlPath),result,"Native candidate must exactly reproduce the pinned migrations and isolation wrapper");
console.log(JSON.stringify({sourceMigrations:sources.length,models:models.length,operations:operations.length,deferred:operations.filter(o=>o.nativeStatus==="deferred").length,sha256:createHash("sha256").update(result).digest("hex"),status:"unapplied"},null,2));
