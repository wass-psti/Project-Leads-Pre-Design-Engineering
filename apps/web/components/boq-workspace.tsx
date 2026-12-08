"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { apiFetch } from "@/lib/api";

type Line = { id: string; version: number; position: number; section: string | null; description: string; modelPartNo: string | null; quantity: string; unit: { code: string; label: string }; note: string | null; noteFlag: string; pricingState: string; sellingUnitPrice: string | null; sellingTotal: string | null; buyingPrice?: string | null; buyingCurrencyCode?: string | null; priceRecordedAt?: string | null; stalePrice?: boolean; costTotal?: string | null; marginTotal?: string | null; marginPct?: string | null };
type Snapshot = { version: number; currencyCode: string; calculatedAt: string; staleDays: number; lines: Line[]; totals: { sellingTotal: string; pending: number; missingFx: number; priced: number; ready: boolean; costTotal?: string; marginTotal?: string; marginPct?: string }; markupPct?: string };
type Workspace = Snapshot & { hostedRole?:"admin"|"sales_estimator"|"engineer"|"viewer"|null; locked:boolean; commercial: boolean; admin: boolean; syntheticCosting: boolean; units: { code: string; label: string }[]; currencies: { code: string; name: string }[]; sources: { id: string; name: string; leadNo: string }[]; issuedQuotes: number; suggestedSections: string[] };
type Revision = { id: string; createdAt: string; actor: string | null; snapshot: Snapshot };
type LineForm = { description: string; modelPartNo: string; quantity: string; unit: string; note: string; section: string; buyingPrice: string; buyingCurrencyCode: string; refreshPrice: boolean };
const blankLine: LineForm = { description: "", modelPartNo: "", quantity: "1", unit: "pc", note: "", section: "", buyingPrice: "", buyingCurrencyCode: "", refreshPrice: false };
const labels = { description: "Description", modelPartNo: "Part number", quantity: "Quantity", unit: "Unit", note: "Note", section: "Section", buyingPrice: "Buying price", buyingCurrencyCode: "Buying currency" };
const required = ["description", "quantity", "unit"];
const emptyMapping = { description: 0, quantity: 1, unit: 2 };
const money = (currency: string, value: string | null | undefined) => value == null ? "—" : currency + " " + value;
const stateLabel = (line: Line) => line.pricingState === "MISSING_FX" ? "Missing FX rate" : line.pricingState === "PENDING_PRICE" ? "Pending price" : "Priced";
const today = () => new Date().toISOString().slice(0,10);

export function BoqWorkspace({ leadId, onLeadChanged }: { leadId: string; onLeadChanged: (version: number) => void }) {
  const endpoint = "/leads/" + leadId + "/boq";
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [form, setForm] = useState<LineForm>(blankLine);
  const [editing, setEditing] = useState<Line | null>(null);
  const [currency, setCurrency] = useState("");
  const [paste, setPaste] = useState("");
  const [mapping, setMapping] = useState<Record<string, number>>(emptyMapping);
  const [header, setHeader] = useState(true);
  const [preview, setPreview] = useState<{ count: number; rows: { description: string; quantity: string; unit: string; note: string | null; noteFlag: string; section: string | null; modelPartNo: string | null; buyingPrice?: string | null; buyingCurrencyCode?: string | null }[] } | null>(null);
  const [source, setSource] = useState("");
  const [catalog, setCatalog] = useState<{ id:string; partNo:string; description:string; brand:string|null }[]>([]);
  const [catalogId,setCatalogId]=useState("");
  const [includePrices, setIncludePrices] = useState(false);
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [left, setLeft] = useState("");
  const [right, setRight] = useState("");
  const [fx, setFx] = useState({ fromCurrencyCode: "USD", toCurrencyCode: "PHP", rate: "", effectiveDate: today(), source: "" });
  const [setting, setSetting] = useState({ key: "boq_stale_price_days", value: "90", effectiveDate: today() });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const result = await apiFetch<Workspace>(endpoint);
    setWorkspace(result); setCurrency(result.currencyCode);
  }, [endpoint]);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      setWorkspace(null); setRevisions([]); setForm(blankLine); setEditing(null); setPreview(null); setMapping(emptyMapping); setPaste("");
      void apiFetch<Workspace>(endpoint).then((result) => {
        if (active) { setWorkspace(result); setCurrency(result.currencyCode); setForm(blankLine); setEditing(null); setPreview(null); setRevisions([]); setLeft(""); setRight(""); setIncludePrices(false); setPaste(""); }
      }).catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Could not load BOQ."); });
    };
    refresh();
    window.addEventListener("plpde:operator-changed", refresh);
    return () => { active = false; window.removeEventListener("plpde:operator-changed", refresh); };
  }, [endpoint]);

  async function perform(path: string, method: string, body: object, message: string, reset?: () => void) {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await apiFetch<Workspace>(endpoint + path, { method, body: JSON.stringify(body) });
      setWorkspace(result); setCurrency(result.currencyCode); onLeadChanged(result.version);
      setPreview(null); setRevisions([]); setLeft(""); setRight(""); reset?.(); setNotice(message);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "BOQ operation failed."); }
    finally { setBusy(false); }
  }

  async function loadCatalog() {
    setError("");
    try { const result=await apiFetch<{products:typeof catalog}>("/products"); setCatalog(result.products); }
    catch(reason){setError(reason instanceof Error?reason.message:"Could not load catalog.");}
  }

  async function reload() {
    setBusy(true); setError(""); setNotice("");
    try { await load(); setForm(blankLine); setEditing(null); setPreview(null); setRevisions([]); setLeft(""); setRight(""); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not reload BOQ."); }
    finally { setBusy(false); }
  }

  function saveLine(event: FormEvent) {
    event.preventDefault();
    if (!workspace) return;
    const { buyingPrice, buyingCurrencyCode, refreshPrice, ...details } = form;
    const body = { ...details, version: workspace.version, ...(editing ? { lineVersion: editing.version } : {}),
      ...(workspace.commercial ? { buyingPrice: buyingPrice.trim() || null, buyingCurrencyCode: buyingCurrencyCode || null, refreshPrice } : {}) };
    void perform("/lines" + (editing ? "/" + editing.id : ""), editing ? "PATCH" : "POST", body, "BOQ item saved.", () => { setForm(blankLine); setEditing(null); });
  }

  function edit(line: Line) {
    setEditing(line);
    setForm({ description: line.description, modelPartNo: line.modelPartNo ?? "", quantity: line.quantity, unit: line.unit.code, note: line.note ?? "", section: line.section ?? "", buyingPrice: line.buyingPrice ?? "", buyingCurrencyCode: line.buyingCurrencyCode ?? "", refreshPrice: false });
  }

  function move(index: number, direction: number) {
    if (!workspace) return;
    const ids = workspace.lines.map((line) => line.id);
    const target = index + direction;
    const first = ids[index], second = ids[target];
    if (!first || !second) return;
    ids[index] = second; ids[target] = first;
    void perform("/order", "PUT", { version: workspace.version, lineIds: ids }, "BOQ order saved.", () => { setForm(blankLine); setEditing(null); });
  }

  async function previewPaste(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setNotice(""); setPreview(null);
    try { setPreview(await apiFetch(endpoint + "/import/preview", { method: "POST", body: JSON.stringify({ text: paste, mapping, hasHeader: header }) })); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Invalid pasted rows."); }
    finally { setBusy(false); }
  }

  async function history() {
    setBusy(true); setError("");
    try {
      const result = await apiFetch<Revision[]>(endpoint + "/history");
      setRevisions(result); setLeft(result[1]?.id ?? result[0]?.id ?? ""); setRight(result[0]?.id ?? "");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load revisions."); }
    finally { setBusy(false); }
  }

  if (!workspace) return <p role="status">{error || "Loading BOQ…"}</p>;
  const fields = Object.keys(labels).filter((key) => workspace.commercial || !["buyingPrice","buyingCurrencyCode"].includes(key)) as (keyof typeof labels)[];
  const leftRevision = revisions.find((item) => item.id === left);
  const rightRevision = revisions.find((item) => item.id === right);
  const allIds = [...new Set([...(leftRevision?.snapshot.lines.map((line) => line.id) ?? []), ...(rightRevision?.snapshot.lines.map((line) => line.id) ?? [])])];
  const sections = [...new Set([...workspace.suggestedSections, ...workspace.lines.map((line) => line.section).filter((value): value is string => Boolean(value))])];
  const summary = workspace.totals;
  const canEditMaterial=!workspace.hostedRole||workspace.commercial;
  const canEditNote=canEditMaterial||workspace.hostedRole==="engineer";

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-heading text-xl font-semibold">Bill of quantities</h2><Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void reload()}>Reload BOQ</Button></div>
    {workspace.syntheticCosting ? <p className="rounded-md border border-line p-3 text-sm">Synthetic costing environment only. The selected operator is audit attribution, not authenticated identity.</p> : <p className="rounded-md border border-line p-3 text-sm">{workspace.commercial?"Authenticated commercial costing is active.":workspace.hostedRole==="engineer"?"Selling prices and note editing are available; buying prices are protected.":"Protected buying prices and costs are not available to this role."}</p>}
    {workspace.locked && <p className="text-sm text-muted">BOQ is read-only after handover. An Admin must reopen the handover to make changes.</p>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    {notice && <p role="status" className="text-sm text-success">{notice}</p>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Card className="p-3"><p className="text-xs text-muted">Priced selling subtotal</p><p className="text-xl font-semibold">{money(workspace.currencyCode,summary.sellingTotal)}</p></Card>
      {workspace.commercial && <><Card className="p-3"><p className="text-xs text-muted">Buying cost subtotal</p><p className="text-xl font-semibold">{money(workspace.currencyCode,summary.costTotal)}</p></Card><Card className="p-3"><p className="text-xs text-muted">Margin amount</p><p className="text-xl font-semibold">{money(workspace.currencyCode,summary.marginTotal)}</p></Card><Card className="p-3"><p className="text-xs text-muted">Margin percentage</p><p className="text-xl font-semibold">{summary.marginPct}%</p></Card></>}
      <Card className="p-3"><p className="text-xs text-muted">Quotation readiness</p><p className="font-semibold">{summary.ready ? "All lines priced" : "Not ready"}</p><p className="text-xs">{summary.pending} pending price · {summary.missingFx} missing FX · {summary.priced} priced</p></Card>
    </div>
    {!workspace.locked&&canEditMaterial&&<><Card className="p-4">
      <form aria-label="Quote currency" className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void perform("/currency","PATCH",{ version: workspace.version, currencyCode: currency },"Quote currency saved."); }}>
        <label><span className="field-label">Quote currency</span><select className="form-input" value={currency} onChange={(event) => setCurrency(event.target.value)}>{workspace.currencies.map((item) => <option key={item.code}>{item.code}</option>)}</select></label>
        <Button type="submit" disabled={busy}>Change quote currency</Button>
      </form>
      <p className="mt-2 text-xs text-muted">Current BOQ values recalculate using effective dated FX rates. Issued quotations retain their snapshots.{workspace.issuedQuotes > 0 ? " Issued quotes exist for this lead." : ""}{workspace.commercial ? " Global markup: " + workspace.markupPct + "%." : ""}</p>
    </Card>
    <Card className="p-4 space-y-2"><h3 className="font-semibold">Add catalog product</h3><Button type="button" variant="secondary" onClick={()=>void loadCatalog()}>Load product catalog</Button><form aria-label="Catalog to BOQ" className="flex flex-wrap items-end gap-2" onSubmit={(event)=>{event.preventDefault();void perform("/catalog","POST",{version:workspace.version,productId:catalogId,includePrice:workspace.commercial},"Catalog item added.",()=>setCatalogId(""));}}><label><span className="field-label">Catalog product</span><select aria-label="Catalog product" className="form-input" value={catalogId} onChange={(event)=>setCatalogId(event.target.value)} required><option value="">Select product</option>{catalog.map((product)=><option key={product.id} value={product.id}>{product.brand??""} {product.partNo} — {product.description}</option>)}</select></label><Button type="submit" disabled={busy||!catalogId}>Add catalog item</Button></form><p className="text-xs text-muted">Quantity 1, empty note. Catalog prices are copied only in the commercial test context; original price age is unknown.</p></Card>
    </>}
    {!workspace.locked&&(canEditMaterial||(canEditNote&&editing))&&<Card className="p-4">
      <h3 className="mb-3 font-semibold">{editing ? "Edit BOQ item" : "Add BOQ item"}</h3>
      <form aria-label="BOQ line editor" className="grid gap-3 sm:grid-cols-2" onSubmit={saveLine}>
        <label><span className="field-label">Description</span><input className="form-input" readOnly={!canEditMaterial} required value={form.description} onChange={(event) => setForm({...form,description:event.target.value})}/></label>
        <label><span className="field-label">Part number</span><input className="form-input" readOnly={!canEditMaterial} value={form.modelPartNo} onChange={(event) => setForm({...form,modelPartNo:event.target.value})}/></label>
        <label><span className="field-label">Quantity</span><input className="form-input" type="number" min="0.0001" step="0.0001" readOnly={!canEditMaterial} required value={form.quantity} onChange={(event) => setForm({...form,quantity:event.target.value})}/></label>
        <div><label className="field-label" htmlFor="boq-unit">Unit</label><input id="boq-unit" className="form-input" list="boq-units" readOnly={!canEditMaterial} required value={form.unit} onChange={(event) => setForm({...form,unit:event.target.value})}/><datalist id="boq-units">{workspace.units.map((unit) => <option key={unit.code} value={unit.code}>{unit.label}</option>)}</datalist></div>
        <div><label className="field-label" htmlFor="boq-section">Section</label><input id="boq-section" className="form-input" list="boq-sections" readOnly={!canEditMaterial} value={form.section} onChange={(event) => setForm({...form,section:event.target.value})}/><datalist id="boq-sections">{sections.map((section) => <option key={section} value={section}/>)}</datalist></div>
        <label><span className="field-label">Context note</span><textarea className="form-input" maxLength={2000} value={form.note} onChange={(event) => setForm({...form,note:event.target.value})}/></label>
        {workspace.commercial && <><label><span className="field-label">Buying price</span><input className="form-input" type="number" min="0" step="0.0001" value={form.buyingPrice} onChange={(event) => setForm({...form,buyingPrice:event.target.value})}/></label>
        <label><span className="field-label">Buying currency</span><select className="form-input" value={form.buyingCurrencyCode} onChange={(event) => setForm({...form,buyingCurrencyCode:event.target.value})}><option value="">Not selected</option>{workspace.currencies.map((item) => <option key={item.code}>{item.code}</option>)}</select></label>
        {editing && <label className="flex gap-2"><input type="checkbox" checked={form.refreshPrice} onChange={(event) => setForm({...form,refreshPrice:event.target.checked})}/>Confirm price refreshed</label>}</>}
        <div className="flex gap-2"><Button type="submit" disabled={busy}>{editing ? "Save BOQ item" : "Add BOQ item"}</Button>{editing && <Button type="button" variant="secondary" onClick={() => {setEditing(null);setForm(blankLine);}}>Cancel edit</Button>}</div>
      </form>
      {sections.length > 0 && <p className="mt-2 text-xs text-muted">Available sections: {sections.join(" · ")}</p>}
    </Card>}
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Material line items</h3><Button type="button" size="sm" variant="secondary" disabled={!canEditMaterial||workspace.locked||busy || workspace.lines.length<2} onClick={()=>void perform("/order","PUT",{version:workspace.version,lineIds:[...workspace.lines].sort((a,b)=>(a.section??"").localeCompare(b.section??"")).map((line)=>line.id)},"BOQ sections grouped.",()=>{setEditing(null);setForm(blankLine);})}>Group by section</Button></div>
      <div className="table-scroll"><table className="data-table"><thead><tr><th>Section / item</th><th>Qty / unit</th><th>Note</th>{workspace.commercial && <th>Buying / unit</th>}<th>Selling / unit</th><th>Selling total</th><th>Actions</th></tr></thead><tbody>
      {workspace.lines.map((line,index) => <tr key={line.id}><td><p className="text-xs text-muted">{line.section || "Unassigned section"}</p><p className="font-semibold">{line.description}</p><p className="text-xs">{line.modelPartNo}</p></td><td>{line.quantity} {line.unit.code}</td><td><p className="whitespace-pre-wrap">{line.note}</p>{line.noteFlag === "LOW_INFORMATION" && <p className="text-xs text-muted">Low-information note</p>}</td>{workspace.commercial && <td>{money(line.buyingCurrencyCode ?? "",line.buyingPrice)}{line.stalePrice && <p className="text-xs text-danger">Price refresh needed</p>}</td>}<td>{line.pricingState === "PRICED" ? money(workspace.currencyCode,line.sellingUnitPrice) : stateLabel(line)}</td><td>{money(workspace.currencyCode,line.sellingTotal)}</td><td><div className="flex flex-wrap gap-1"><Button size="sm" variant="secondary" disabled={!canEditNote||workspace.locked||busy} onClick={() => edit(line)}>Edit item</Button><Button size="sm" variant="secondary" disabled={!canEditMaterial||workspace.locked||busy || index===0} onClick={() => move(index,-1)}>Move up</Button><Button size="sm" variant="secondary" disabled={!canEditMaterial||workspace.locked||busy || index===workspace.lines.length-1} onClick={() => move(index,1)}>Move down</Button><Button size="sm" variant="secondary" disabled={!canEditMaterial||workspace.locked||busy} onClick={() => { if(window.confirm("Archive this BOQ item? History is retained.")) void perform("/lines/"+line.id+"/archive","POST",{version:workspace.version,lineVersion:line.version},"BOQ item archived.",()=>{setEditing(null);setForm(blankLine);}); }}>Archive item</Button></div></td></tr>)}
      </tbody></table></div>{workspace.lines.length===0 && <p className="text-sm text-muted">No BOQ items yet.</p>}
    </Card>
    {!workspace.locked&&canEditMaterial&&<><Card className="p-4">
      <h3 className="mb-3 font-semibold">Paste Excel rows</h3>
      <form aria-label="BOQ clipboard import" className="space-y-3" onSubmit={(event) => void previewPaste(event)}>
        <label><span className="field-label">Tab-separated spreadsheet rows</span><textarea className="form-input" rows={5} value={paste} onChange={(event)=>{setPaste(event.target.value);setPreview(null);}} required/></label>
        <label className="flex gap-2"><input type="checkbox" checked={header} onChange={(event)=>{setHeader(event.target.checked);setPreview(null);}}/>First row contains headers</label>
        <p className="text-xs text-muted">Map each field to its Excel column number (1-based). Up to 200 rows.</p>
        <div className="grid gap-2 sm:grid-cols-3">{fields.map((key)=><label key={key}><span className="field-label">{labels[key]} column</span><input className="form-input" type="number" min={1} max={80} required={required.includes(key)} value={mapping[key]===undefined?"":mapping[key]+1} onChange={(event)=>{const next={...mapping};if(event.target.value==="")delete next[key];else next[key]=Number(event.target.value)-1;setMapping(next);setPreview(null);}}/></label>)}</div>
        <Button type="submit" disabled={busy}>Preview import</Button>
      </form>
      {preview && <div className="mt-3 space-y-2"><p className="font-medium">{preview.count} valid rows ready to import</p><div className="max-h-60 overflow-auto text-sm">{preview.rows.map((row,index)=><p key={index}>{row.section || "Unassigned section"} · {row.description} · {row.modelPartNo || "No part number"} · {row.quantity} {row.unit} · {row.note ?? ""}{row.noteFlag==="LOW_INFORMATION"?" · Low-information note":""}{workspace.commercial ? " · " + money(row.buyingCurrencyCode ?? "",row.buyingPrice) : ""}</p>)}</div><Button type="button" disabled={busy} onClick={()=>void perform("/import","POST",{text:paste,mapping,hasHeader:header,version:workspace.version},"BOQ rows imported.",()=>setPaste(""))}>Commit import</Button></div>}
    </Card>
    <Card className="p-4">
      <h3 className="mb-3 font-semibold">Clone from another lead</h3>
      <form aria-label="Clone BOQ" className="space-y-2" onSubmit={(event)=>{event.preventDefault();void perform("/clone","POST",{version:workspace.version,sourceLeadId:source,includePrices:workspace.commercial&&includePrices},"BOQ cloned.");}}>
        <label><span className="field-label">Source lead</span><select className="form-input" required value={source} onChange={(event)=>setSource(event.target.value)}><option value="">Select lead</option>{workspace.sources.map((item)=><option key={item.id} value={item.id}>{item.name} ({item.leadNo})</option>)}</select></label>
        {workspace.commercial && <label className="flex gap-2"><input type="checkbox" checked={includePrices} onChange={(event)=>setIncludePrices(event.target.checked)}/>Copy buying prices and original price age</label>}
        <p className="text-xs text-muted">Appends copies to this BOQ without changing the source.</p><Button type="submit" disabled={busy||!source}>Clone BOQ</Button>
      </form>
    </Card></>}
    <Card className="p-4">
      <h3 className="mb-3 font-semibold">BOQ revision history</h3><Button type="button" variant="secondary" disabled={busy} onClick={()=>void history()}>Load revisions</Button>
      {revisions.length>0 && <><div className="mt-3 grid gap-2 sm:grid-cols-2">{[["Earlier revision",left,setLeft],["Later revision",right,setRight]].map(([label,value,setter])=><label key={String(label)}><span className="field-label">{String(label)}</span><select className="form-input" value={String(value)} onChange={(event)=>(setter as (value:string)=>void)(event.target.value)}>{revisions.map((item)=><option key={item.id} value={item.id}>v{item.snapshot.version} · {item.createdAt} · {item.actor??"No operator"}</option>)}</select></label>)}</div><div className="mt-3 table-scroll"><table className="data-table"><thead><tr><th>Item</th><th>Earlier revision</th><th>Later revision</th></tr></thead><tbody>{allIds.map((id)=>{const before=leftRevision?.snapshot.lines.find((line)=>line.id===id),after=rightRevision?.snapshot.lines.find((line)=>line.id===id);return <tr key={id}><td>{after?.description??before?.description}</td>{[before,after].map((line,i)=><td key={i}>{line?<><p>{line.description} · {line.quantity} {line.unit.code}</p><p>{line.section} · {line.modelPartNo}</p><p className="whitespace-pre-wrap">{line.note}</p><p>{money((i===0?leftRevision:rightRevision)?.snapshot.currencyCode??"",line.sellingTotal)}</p>{workspace.commercial&&<p>{money(line.buyingCurrencyCode??"",line.buyingPrice)}</p>}</>:"Not present"}</td>)}</tr>;})}</tbody></table></div></>}
    </Card>
    {workspace.admin && <Card className="p-4 space-y-4"><h3 className="font-semibold">Synthetic global costing configuration</h3>
      <form aria-label="Dated FX rate" className="grid gap-3 sm:grid-cols-2" onSubmit={(event)=>{event.preventDefault();void perform("/fx","POST",fx,"FX rate saved.");}}>
        {(["fromCurrencyCode","toCurrencyCode"] as const).map((key)=><label key={key}><span className="field-label">{key==="fromCurrencyCode"?"From currency":"To currency"}</span><select className="form-input" value={fx[key]} onChange={(event)=>setFx({...fx,[key]:event.target.value})}>{workspace.currencies.map((item)=><option key={item.code}>{item.code}</option>)}</select></label>)}
        <label><span className="field-label">FX rate</span><input className="form-input" required value={fx.rate} onChange={(event)=>setFx({...fx,rate:event.target.value})}/></label><label><span className="field-label">FX effective date</span><input className="form-input" type="date" required value={fx.effectiveDate} onChange={(event)=>setFx({...fx,effectiveDate:event.target.value})}/></label><label><span className="field-label">FX source</span><input className="form-input" required value={fx.source} onChange={(event)=>setFx({...fx,source:event.target.value})}/></label><Button type="submit" disabled={busy}>Save dated FX rate</Button>
      </form>
      <form aria-label="Global costing setting" className="grid gap-3 sm:grid-cols-2" onSubmit={(event)=>{event.preventDefault();void perform("/configuration","POST",{...setting,effectiveDate:setting.effectiveDate.length===10?setting.effectiveDate+"T00:00:00Z":setting.effectiveDate+"Z"},"Global costing setting saved.");}}>
        <label><span className="field-label">Global setting</span><select className="form-input" value={setting.key} onChange={(event)=>setSetting({...setting,key:event.target.value})}><option value="boq_stale_price_days">Price refresh days</option><option value="markup_pct">Global markup percentage</option></select></label><label><span className="field-label">Setting value</span><input className="form-input" required value={setting.value} onChange={(event)=>setSetting({...setting,value:event.target.value})}/></label><label><span className="field-label">Setting effective date (UTC)</span><input className="form-input" type="datetime-local" required value={setting.effectiveDate.length===10?setting.effectiveDate+"T00:00":setting.effectiveDate} onChange={(event)=>setSetting({...setting,effectiveDate:event.target.value})}/></label><Button type="submit" disabled={busy}>Save global setting</Button>
      </form>
    </Card>}
  </div>;
}
