-- Search path is set by the disposable qualification harness.
-- Normalize object names through visibility, not text substitution of SQL bodies.
WITH target AS (SELECT oid FROM pg_namespace WHERE nspname = current_schema()),
tables AS (SELECT c.* FROM pg_class c,target WHERE c.relnamespace=target.oid AND c.relkind IN ('r','p')),
items AS (
 SELECT 'table' kind,c.relname item,jsonb_build_object('kind',c.relkind,'persistence',c.relpersistence) value FROM tables c
 UNION ALL
 SELECT 'column',c.relname||'.'||a.attname,jsonb_build_object('position',a.attnum,'type',format_type(a.atttypid,a.atttypmod),'notNull',a.attnotnull,'default',pg_get_expr(d.adbin,d.adrelid),'identity',a.attidentity,'generated',a.attgenerated)
 FROM tables c JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
 UNION ALL
 SELECT 'constraint',c.relname||'.'||con.conname,jsonb_build_object('definition',pg_get_constraintdef(con.oid),'validated',con.convalidated,'deferred',con.condeferred,'deferrable',con.condeferrable)
 FROM tables c JOIN pg_constraint con ON con.conrelid=c.oid
 UNION ALL
 SELECT 'index',c.relname||'.'||i.relname,jsonb_build_object('definition',replace(pg_get_indexdef(i.oid),' ON '||quote_ident(current_schema())||'.',' ON TARGET.'),'valid',ind.indisvalid)
 FROM tables c JOIN pg_index ind ON ind.indrelid=c.oid JOIN pg_class i ON i.oid=ind.indexrelid
 UNION ALL
 SELECT 'enum',t.typname,jsonb_agg(e.enumlabel ORDER BY e.enumsortorder)
 FROM pg_type t JOIN target ON t.typnamespace=target.oid JOIN pg_enum e ON e.enumtypid=t.oid GROUP BY t.typname
)
SELECT jsonb_build_object('kind',kind,'item',item,'value',value) FROM items ORDER BY kind,item;
