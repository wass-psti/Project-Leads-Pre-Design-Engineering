"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DocumentLibrary } from "@/components/document-library";
import { apiFetch } from "@/lib/api";

type Order={id:string;quoteId:string|null;poNo:string;poDate:string|null;amount:string;currencyCode:string;varianceVsQuote:string|null;convertedAmount:string|null;note:string|null;attachmentId:string|null;version:number;verifiedAt:string|null};
type ProcurementRow={description:string;partNo:string|null;quantity:string;unit:string;note:string|null;supplier:string|null;budgetUnitCost?:string;budgetCost?:string};
type Procurement={canGenerate:boolean;blockers:string[];preview:{reference:string;currencyCode:string;rows:ProcurementRow[];budgetTotal?:string}|null;generation:{generatedAt:string;generatedBy:string|null}|null;documents:{format:"pdf"|"xlsx";filename:string;checksum:string}[]};
type Workspace={locked:boolean;canReopen:boolean;project:{id:string;projectCode:string;status:string;quoteId:string|null}|null;procurement:Procurement;leadVersion:number;stageKey:string;editable:boolean;quotes:{id:string;quoteNo:string;revision:number;currencyCode:string;grandTotal:string}[];orders:Order[];
  handover:{id:string;projectManagerId:string|null;completedAt:string|null;projectCode:string|null}|null;
  checklist:{id:string;key:string;label:string;isRequired:boolean;autoCheckRule:string|null;isComplete:boolean;completedAt:string|null;completedBy:{name:string}|null;notes:string|null}[];
  managers:{id:string;name:string}[];currencies:{code:string;name:string}[];attachments:{id:string;filename:string;version:number;checksum:string;scannedAt:string}[];blockers:string[]};
const blank={quoteId:"",poNo:"",poDate:"",amount:"",currencyCode:"",attachmentId:"",note:""};
function formFor(data:Workspace,order?:Order){
  return order?{quoteId:order.quoteId??"",poNo:order.poNo,poDate:order.poDate?.slice(0,10)??"",amount:order.amount,currencyCode:order.currencyCode,attachmentId:order.attachmentId??"",note:order.note??""}:
    {...blank,quoteId:data.quotes[0]?.id??"",currencyCode:data.quotes[0]?.currencyCode??data.currencies[0]?.code??""};
}

export function HandoverWorkspace({leadId,onChanged}:{leadId:string;onChanged:(version:number,orders:Order[],stageKey:string)=>void}){
  const endpoint="/leads/"+leadId+"/handover";
  const [data,setData]=useState<Workspace|null>(null),[form,setForm]=useState(blank),[editing,setEditing]=useState<Order|null>(null);
  const [manager,setManager]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [pendingCheck,setPendingCheck]=useState<{id:string;isComplete:boolean}|null>(null);
  const [confirmSuppliers,setConfirmSuppliers]=useState(false);
  const [reopenReason,setReopenReason]=useState("");
  const generation=useRef(0);
  function apply(value:Workspace){setData(value);setConfirmSuppliers(false);const row=value.orders[0];setEditing(row??null);setForm(formFor(value,row));setManager(value.handover?.projectManagerId??"");}
  useEffect(()=>{
    function refresh(){const current=++generation.current;setData(null);setError("");setNotice("");setBusy(false);setPendingCheck(null);setReopenReason("");
      void apiFetch<Workspace>(endpoint).then(value=>{if(current===generation.current)apply(value);}).catch(reason=>{if(current===generation.current)setError(String(reason.message??reason));});
    }
    refresh();window.addEventListener("plpde:operator-changed",refresh);return()=>{generation.current++;window.removeEventListener("plpde:operator-changed",refresh);};
  },[endpoint]);
  async function mutate(path:string,method:string,body:object,message:string){
    if(!data||busy)return;const current=generation.current;setBusy(true);setError("");setNotice("");
    try{const value=await apiFetch<Workspace>(endpoint+path,{method,body:JSON.stringify({...body,leadVersion:data.leadVersion})});
      if(current!==generation.current)return;apply(value);onChanged(value.leadVersion,value.orders,value.stageKey);setReopenReason("");setNotice(message);
    }catch(reason){if(current===generation.current)setError(reason instanceof Error?reason.message:"Handover update failed.");}
    finally{if(current===generation.current)setBusy(false);}
  }
  async function changeChecklist(id:string,isComplete:boolean){
    if(!data||busy)return;
    const current=generation.current;
    setPendingCheck({id,isComplete});
    try{await mutate("/checklist/"+id,"PATCH",{isComplete},"Checklist updated.");}
    finally{if(current===generation.current)setPendingCheck(null);}
  }
  async function downloadProcurement(format:"pdf"|"xlsx"){
    setError("");const current=generation.current;
    try{const file=await apiFetch<{url:string;filename:string}>(endpoint+"/procurement/"+format);if(current!==generation.current)return;const link=document.createElement("a");link.href=file.url;link.download=file.filename;link.rel="noreferrer";link.click();}
    catch(reason){setError(reason instanceof Error?reason.message:"Procurement download failed.");}
  }
  async function refreshDocuments(){
    const current=generation.current;setError("");
    try{const value=await apiFetch<Workspace>(endpoint);if(current===generation.current){setData(previous=>previous?{...previous,attachments:value.attachments}:previous);setNotice("Document choices refreshed.");}}
    catch(reason){if(current===generation.current)setError(reason instanceof Error?reason.message:"Refresh failed.");}
  }
  async function save(event:FormEvent){event.preventDefault();await mutate("/purchase-orders"+(editing?"/"+editing.id:""),editing?"PATCH":"POST",
    {...form,attachmentId:form.attachmentId||null,note:form.note||null,...(editing?{version:editing.version}:{})},"Purchase order saved.");}
  const change=(key:keyof typeof blank,value:string)=>setForm(previous=>({...previous,[key]:value}));
  const quote=data?.quotes.find(row=>row.id===form.quoteId);
  return <div className="space-y-4"><h2 className="font-heading text-lg font-semibold">Project handover</h2>
    {error&&<p role="alert" className="text-danger">{error}</p>}{notice&&<p role="status" className="text-success">{notice}</p>}
    {!data?<p>Loading handover…</p>:<>
      {data.stageKey!=="po_received"&&!data.locked&&<p className="text-sm text-muted">Move the lead to PO received in Overview after recording an accepted quotation.</p>}
      {data.stageKey==="po_received"&&!data.editable&&<p className="text-sm text-muted">Handover preparation is read-only in this context.</p>}
      {data.project&&<Card className="space-y-2 p-4"><h3 className="font-semibold">Project code: {data.project.projectCode}</h3><p className="text-sm">{data.locked?"Handed over — read-only":"Reopened for preparation; original project identity retained."}</p></Card>}
      <Card className="space-y-3 p-4"><h3 className="font-semibold">Purchase orders</h3>
        <div className="table-scroll"><table aria-label="Handover purchase orders" className="data-table"><thead><tr><th>PO number</th><th>Amount</th><th>Converted PO</th><th>Variance (quote currency)</th><th>Review</th></tr></thead><tbody>{data.orders.map(row=><tr key={row.id}><td><button type="button" className="underline" onClick={()=>{setEditing(row);setForm(formFor(data,row));}}>{row.poNo}</button></td><td>{row.currencyCode} {row.amount}</td><td>{data.quotes.find(q=>q.id===row.quoteId)?.currencyCode} {row.convertedAmount??"—"}</td><td>{data.quotes.find(q=>q.id===row.quoteId)?.currencyCode} {row.varianceVsQuote??"—"}</td><td>{row.verifiedAt?"Checked":"Pending"}</td></tr>)}</tbody></table></div>
        {data.editable&&<form aria-label="Purchase order editor" className="grid gap-3 sm:grid-cols-2" onSubmit={event=>void save(event)}>
          <label><span className="field-label">Accepted quotation</span><select required className="form-input" value={form.quoteId} onChange={event=>change("quoteId",event.target.value)}><option value="">Choose accepted quotation</option>{data.quotes.map(row=><option value={row.id} key={row.id}>{row.quoteNo}-R{row.revision} · {row.currencyCode} {row.grandTotal}</option>)}</select></label>
          <p className="text-sm">Accepted total: {quote?quote.currencyCode+" "+quote.grandTotal:"—"}</p>
          <label><span className="field-label">PO number</span><input required maxLength={100} className="form-input" value={form.poNo} onChange={event=>change("poNo",event.target.value)}/></label>
          <label><span className="field-label">PO date</span><input required type="date" className="form-input" value={form.poDate} onChange={event=>change("poDate",event.target.value)}/></label>
          <label><span className="field-label">PO amount</span><input required inputMode="decimal" className="form-input" value={form.amount} onChange={event=>change("amount",event.target.value)}/></label>
          <label><span className="field-label">PO currency</span><select required className="form-input" value={form.currencyCode} onChange={event=>change("currencyCode",event.target.value)}>{data.currencies.map(row=><option key={row.code} value={row.code}>{row.code} — {row.name}</option>)}</select></label>
          <label><span className="field-label">Scanned PO document</span><select className="form-input" value={form.attachmentId} onChange={event=>change("attachmentId",event.target.value)}><option value="">Select scanned lead document</option>{data.attachments.map(row=><option key={row.id} value={row.id}>{row.filename} · v{row.version}</option>)}</select></label>
          <label><span className="field-label">Variance note</span><textarea className="form-input" value={form.note} onChange={event=>change("note",event.target.value)}/></label>
          <p className="text-xs text-muted sm:col-span-2">The server calculates variance from the issued quotation FX snapshot. Nonzero differences require an explanation.</p>
          <Button type="submit" disabled={busy||!form.quoteId}>Save purchase order</Button>
        </form>}
      </Card>
      {data.editable&&<><DocumentLibrary ownerType="lead" ownerId={leadId}/><Button variant="secondary" onClick={()=>void refreshDocuments()} disabled={busy}>Refresh PO document choices</Button></>}
      <Card className="space-y-3 p-4"><h3 className="font-semibold">Project manager</h3>
        <label><span className="field-label">Project manager</span><select aria-label="Project manager" className="form-input" value={manager} disabled={!data.editable||busy} onChange={event=>setManager(event.target.value)}><option value="">Choose active team member</option>{data.managers.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        {data.editable&&<Button disabled={busy||!manager} onClick={()=>void mutate("/manager","PATCH",{projectManagerId:manager},"Project manager saved.")}>Save project manager</Button>}
      </Card>
      <Card className="space-y-3 p-4"><h3 className="font-semibold">Handover checklist</h3>{data.checklist.map(item=><div key={item.id} className="border-b border-line pb-2"><label className="flex items-center gap-2"><input type="checkbox" checked={pendingCheck?.id===item.id?pendingCheck.isComplete:item.isComplete} disabled={busy||!data.editable||!!item.autoCheckRule} onChange={event=>void changeChecklist(item.id,event.target.checked)}/>{item.label}{item.isRequired?" (required)":""}</label>{pendingCheck?.id===item.id&&<p className="text-xs text-muted" role="status">Saving checklist change…</p>}{item.autoCheckRule&&<p className="text-xs text-muted">Automatically completed by the system when evidence exists.</p>}{item.completedAt&&<p className="text-xs text-muted">{item.completedBy?.name} · {new Date(item.completedAt).toLocaleString("en-PH",{timeZone:"Asia/Manila"})}</p>}</div>)}</Card>
      <Card className="space-y-3 p-4"><h3 className="font-semibold">Procurement list</h3>
        {data.procurement.preview&&<><p className="text-sm">{data.procurement.preview.reference} · {data.locked?"Issued procurement snapshot":"Current supplier reconciliation"}</p>
          <div className="table-scroll"><table aria-label="Procurement list" className="data-table"><thead><tr><th>Description</th><th>Part number</th><th>Quantity</th><th>Unit</th><th>Note</th><th>Supplier</th>{data.procurement.preview.budgetTotal!==undefined&&<><th>Budget unit cost</th><th>Budget cost</th></>}</tr></thead><tbody>{data.procurement.preview.rows.map((row,index)=><tr key={index}><td>{row.description}</td><td>{row.partNo??"—"}</td><td>{row.quantity}</td><td>{row.unit}</td><td>{row.note??"—"}</td><td>{row.supplier??"Unassigned"}</td>{data.procurement.preview?.budgetTotal!==undefined&&<><td>{row.budgetUnitCost}</td><td>{row.budgetCost}</td></>}</tr>)}</tbody></table></div>
          {data.procurement.preview.budgetTotal!==undefined&&<p className="text-sm">Approved budget total: {data.procurement.preview.currencyCode} {data.procurement.preview.budgetTotal}</p>}</>}
        {data.procurement.blockers.map(blocker=><p className="text-sm text-muted" key={blocker}>{blocker}</p>)}
        {data.procurement.generation&&<><p className="text-sm">Generated by {data.procurement.generation.generatedBy??"Recorded operator"} · {new Date(data.procurement.generation.generatedAt).toLocaleString("en-PH",{timeZone:"Asia/Manila"})}</p><div className="flex flex-wrap gap-2">{data.procurement.documents.map(file=><Button key={file.format} variant="secondary" onClick={()=>void downloadProcurement(file.format)} disabled={busy}>Download procurement {file.format.toUpperCase()}</Button>)}</div></>}
        {data.editable&&!data.procurement.generation&&<><label className="flex items-center gap-2"><input type="checkbox" aria-label="Confirm current supplier assignments" checked={confirmSuppliers} disabled={busy||!data.procurement.canGenerate} onChange={event=>setConfirmSuppliers(event.target.checked)}/>I confirm the current supplier assignments, including any unassigned items.</label><Button disabled={busy||!confirmSuppliers||!data.procurement.canGenerate} onClick={()=>void mutate("/procurement","POST",{confirmCurrentSuppliers:confirmSuppliers},"Procurement documents generated.")}>Generate procurement documents</Button></>}
      </Card>
      <Card className="space-y-2 p-4"><h3 className="font-semibold">Handover readiness</h3>
        {data.locked?<p className="text-sm">Handover is completed. BOQ, quotation and purchase order are read-only.</p>:<>
          {data.blockers.map(text=><p className="text-sm" key={text}>{text}</p>)}
          <Button disabled={busy||!data.editable||data.blockers.length>0} type="button" onClick={()=>void mutate("/complete","POST",{},"Project handed over.")}>Hand over to execution</Button>
        </>}
        {data.canReopen&&<form aria-label="Administrative reopening" className="space-y-2" onSubmit={event=>{event.preventDefault();void mutate("/reopen","POST",{reason:reopenReason},"Handover reopened.");}}>
          <label><span className="field-label">Reopening reason</span><textarea required maxLength={2000} className="form-input" value={reopenReason} onChange={event=>setReopenReason(event.target.value)}/></label>
          <Button type="submit" variant="secondary" disabled={busy||!reopenReason.trim()}>Reopen handover</Button>
        </form>}
      </Card>
    </>}</div>;
}
