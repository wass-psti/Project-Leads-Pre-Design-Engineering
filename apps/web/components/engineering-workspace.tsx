"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { apiFetch } from "@/lib/api";
import { SiteVisitPhotos } from "@/components/site-visit-photos";

type Person = { id: string; name: string };
type Counts = { di: number; do: number; ai: number; ao: number };
type Template = { id: string; label: string; scopeQuestions: string[]; defaultSections: string[] | null };
type RegisterForm = { kind: string; title: string; description: string; ownerId: string; status: string; dueDate: string };
type VisitForm = { scheduledAt: string; status: string; findings: string; checklist: { label: string; done: boolean }[]; photoUrls: string };
type DeliverableForm = { kind: string; title: string; revision: string; status: string; dueDate: string; reviewedById: string; reviewNotes: string };
type RegisterRecord = Omit<RegisterForm, "description" | "ownerId" | "dueDate"> & { id: string; version: number; description: string | null; ownerId: string | null; dueDate: string | null; owner: Person | null; resolvedAt: string | null };
type VisitRecord = Omit<VisitForm, "checklist" | "photoUrls" | "findings"> & { id: string; version: number; findings: string | null; checklist: { items: VisitForm["checklist"]; photoUrls: string[] } | null; completedAt: string | null };
type DeliverableRecord = Omit<DeliverableForm, "dueDate" | "reviewedById" | "reviewNotes"> & { id: string; version: number; dueDate: string | null; reviewedById: string | null; reviewNotes: string | null; reviewedBy: Person | null; reviewedAt: string | null };
type Brief = { standards: string; siteConditions: string; ioCounts: Counts; protocols: string; powerRatings: string; environment: string };
type Workspace = {
  lead: {
    version: number; designObjectives: string | null; scopeIn: string | null; scopeOut: string | null;
    standards: string | null; siteConditions: { notes?: string } | null; ioCounts: Counts | null;
    protocols: string[]; powerRatings: { notes?: string } | null; environment: { notes?: string } | null;
    disciplineTemplateId: string | null; disciplineTemplate: Template | null;
  };
  templates: Template[]; register: RegisterRecord[]; visits: VisitRecord[]; deliverables: DeliverableRecord[];
  technicalReview: { required: boolean; signedOff: boolean; review: { revision: string; status: string } | null };
  progress: { requirementsComplete: number; requirementsTotal: number; outstandingItems: number; approvedDeliverables: number; totalDeliverables: number; completedVisits: number };
};
const emptyRegister: RegisterForm = { kind: "ASSUMPTION", title: "", description: "", ownerId: "", status: "OPEN", dueDate: "" };
const emptyVisit: VisitForm = { scheduledAt: "", status: "PLANNED", findings: "", checklist: [], photoUrls: "" };
const emptyDeliverable: DeliverableForm = { kind: "P&ID", title: "", revision: "A", status: "DRAFT", dueDate: "", reviewedById: "", reviewNotes: "" };
const registerKinds = { ASSUMPTION: "Assumption", RISK: "Risk", OPEN_QUESTION: "Open question" };
const deliverableKinds = ["P&ID", "I/O list", "Panel layout", "Single-line diagram", "Technical review", "Other"];
const dateValue = (value: string | null) => value?.slice(0, 10) ?? "";
const manilaDateTime = (value: string) => new Date(new Date(value).getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 16);
const lines = (value: string) => value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
function briefFrom(lead: Workspace["lead"]): Brief {
  return {
    standards: lead.standards ?? "", siteConditions: lead.siteConditions?.notes ?? "",
    ioCounts: { di: lead.ioCounts?.di ?? 0, do: lead.ioCounts?.do ?? 0, ai: lead.ioCounts?.ai ?? 0, ao: lead.ioCounts?.ao ?? 0 },
    protocols: lead.protocols.join("\n"), powerRatings: lead.powerRatings?.notes ?? "", environment: lead.environment?.notes ?? ""
  };
}

export function EngineeringWorkspace({ leadId, users, onLeadChanged }: { leadId: string; users: Person[]; onLeadChanged: (version: number, standards: string | null) => void }) {
  const endpoint = "/leads/" + leadId + "/engineering";
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [templateId, setTemplateId] = useState("");
  const [requireReview, setRequireReview] = useState(false);
  const [register, setRegister] = useState<RegisterForm>(emptyRegister);
  const [registerEdit, setRegisterEdit] = useState<RegisterRecord | null>(null);
  const [visit, setVisit] = useState<VisitForm>(emptyVisit);
  const [visitEdit, setVisitEdit] = useState<VisitRecord | null>(null);
  const [deliverable, setDeliverable] = useState<DeliverableForm>(emptyDeliverable);
  const [deliverableEdit, setDeliverableEdit] = useState<DeliverableRecord | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const value = await apiFetch<Workspace>(endpoint);
    setWorkspace(value);
    return value;
  }, [endpoint]);

  useEffect(() => {
    let active = true;
    void apiFetch<Workspace>(endpoint).then((value) => {
      if (active) {
        setWorkspace(value);
        setBrief(briefFrom(value.lead));
        setTemplateId(value.lead.disciplineTemplateId ?? "");
        setRequireReview(value.technicalReview.required);
      }
    }).catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Could not load engineering workspace."); });
    return () => { active = false; };
  }, [endpoint]);

  async function save(event: FormEvent, path: string, body: object, method: string, success: string, reset?: () => void) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiFetch(endpoint + path, { method, body: JSON.stringify(body) });
      const value = await load();
      if (path === "/brief" || path === "/template" || path === "/review-policy") {
        setBrief(briefFrom(value.lead));
        setTemplateId(value.lead.disciplineTemplateId ?? "");
        setRequireReview(value.technicalReview.required);
      }
      onLeadChanged(value.lead.version, value.lead.standards);
      reset?.();
      setNotice(success);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save engineering record.");
    } finally {
      setSaving(false);
    }
  }

  function resetRegister() { setRegister(emptyRegister); setRegisterEdit(null); }
  function resetVisit() { setVisit(emptyVisit); setVisitEdit(null); }
  function resetDeliverable() { setDeliverable(emptyDeliverable); setDeliverableEdit(null); }

  if (!workspace || !brief) return <p role="status" className="p-4 text-sm">{error || "Loading engineering workspace…"}</p>;
  const { lead, progress } = workspace;
  const selectedTemplate = workspace.templates.find((item) => item.id === templateId);
  return (
    <div className="space-y-5">
      <h2 className="font-heading text-xl font-semibold">Pre-design engineering</h2>
      {error && <p role="alert" className="rounded-md border border-danger/30 p-3 text-sm text-danger">{error}</p>}
      {notice && <p role="status" className="rounded-md border border-success/30 p-3 text-sm text-success">{notice}</p>}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[["Requirements captured", progress.requirementsComplete + "/" + progress.requirementsTotal], ["Outstanding register items", progress.outstandingItems], ["Approved deliverables", progress.approvedDeliverables + "/" + progress.totalDeliverables], ["Completed site visits", progress.completedVisits]].map(([label, value]) => <Card key={label} className="p-3"><p className="text-xs text-muted">{label}</p><p className="text-xl font-semibold">{value}</p></Card>)}
      </div>
      <Card className="p-4">
        <h3 className="mb-3 font-semibold">Engineering requirements</h3>
        <p className="mb-3 text-sm text-muted">Objectives and scope are maintained in the lead overview.</p>
        <dl className="mb-4 grid gap-3 text-sm sm:grid-cols-3">
          {[["Design objectives", lead.designObjectives], ["Scope in", lead.scopeIn], ["Scope out", lead.scopeOut]].map(([label,value]) => <div key={label}><dt className="font-medium">{label}</dt><dd className="whitespace-pre-wrap">{value || "Not recorded"}</dd></div>)}
        </dl>
        <form aria-label="Engineering requirements" className="space-y-3" onSubmit={(event) => void save(event, "/brief", { ...brief, protocols: lines(brief.protocols), version: lead.version }, "PATCH", "Engineering requirements saved.")}>
          {(["standards", "siteConditions", "powerRatings", "environment", "protocols"] as const).map((key) => <label key={key}><span className="field-label">{{ standards: "Applicable standards", siteConditions: "Site conditions", powerRatings: "Power ratings", environment: "Environment", protocols: "Protocols (one per line)" }[key]}</span><textarea className="form-input" rows={2} value={brief[key]} onChange={(event) => setBrief({ ...brief, [key]: event.target.value })}/></label>)}
          <div className="grid gap-2 sm:grid-cols-4">
            {(["di", "do", "ai", "ao"] as const).map((key) => <label key={key}><span className="field-label">{key.toUpperCase()} count</span><input className="form-input" type="number" min={0} max={1000000} step={1} required value={brief.ioCounts[key]} onChange={(event) => setBrief({ ...brief, ioCounts: { ...brief.ioCounts, [key]: Number(event.target.value) } })}/></label>)}
          </div>
          <Button type="submit" disabled={saving}>Save engineering requirements</Button>
        </form>
      </Card>
      <Card className="p-4">
        <h3 className="mb-3 font-semibold">Discipline template</h3>
        <form className="space-y-3" aria-label="Discipline template" onSubmit={(event) => void save(event, "/template", { templateId, version: lead.version }, "POST", "Discipline template applied.")}>
          <label><span className="field-label">Discipline</span><select className="form-input" value={templateId} onChange={(event) => setTemplateId(event.target.value)} required><option value="">Choose a template</option>{workspace.templates.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
          {selectedTemplate && <div className="grid gap-3 sm:grid-cols-2 text-sm"><div><p className="font-medium">Scope questions</p><ul className="list-disc pl-5">{selectedTemplate.scopeQuestions.map((item) => <li key={item}>{item}</li>)}</ul></div><div><p className="font-medium">Suggested BOQ sections</p><ul className="list-disc pl-5">{(selectedTemplate.defaultSections ?? []).map((item) => <li key={item}>{item}</li>)}</ul></div></div>}
          <p className="text-xs text-muted">Applying a template adds missing questions without deleting existing items. BOQ sections are suggestions for the costing phase.</p>
          <Button type="submit" disabled={saving || !templateId}>Apply discipline template</Button>
        </form>
      </Card>
      <Card className="p-4">
        <h3 className="mb-3 font-semibold">Assumptions, risks and open questions</h3>
        <form aria-label="Engineering register" className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => void save(event, "/register" + (registerEdit ? "/" + registerEdit.id : ""), { ...register, ownerId: register.ownerId || null, dueDate: register.dueDate || null, ...(registerEdit ? { version: registerEdit.version } : {}) }, registerEdit ? "PATCH" : "POST", "Register item saved.", resetRegister)}>
          <label><span className="field-label">Item type</span><select className="form-input" value={register.kind} onChange={(event) => setRegister({ ...register, kind: event.target.value })}>{Object.entries(registerKinds).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label><span className="field-label">Item title</span><input className="form-input" required maxLength={240} value={register.title} onChange={(event) => setRegister({ ...register, title: event.target.value })}/></label>
          <label className="sm:col-span-2"><span className="field-label">Item description</span><textarea className="form-input" value={register.description} onChange={(event) => setRegister({ ...register, description: event.target.value })}/></label>
          <label><span className="field-label">Item owner</span><select className="form-input" value={register.ownerId} onChange={(event) => setRegister({ ...register, ownerId: event.target.value })}><option value="">Unassigned</option>{users.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
          <label><span className="field-label">Item status</span><select className="form-input" value={register.status} onChange={(event) => setRegister({ ...register, status: event.target.value })}>{["OPEN","MONITORING","RESOLVED","CLOSED"].map((status) => <option key={status}>{status}</option>)}</select></label>
          <label><span className="field-label">Item due date</span><input className="form-input" type="date" value={register.dueDate} onChange={(event) => setRegister({ ...register, dueDate: event.target.value })}/></label>
          <div className="flex items-end gap-2"><Button type="submit" disabled={saving}>{registerEdit ? "Save register item" : "Add register item"}</Button>{registerEdit && <Button type="button" variant="secondary" onClick={resetRegister}>Cancel edit</Button>}</div>
        </form>
        <div className="mt-4 table-scroll"><table className="data-table"><thead><tr><th>Type</th><th>Title</th><th>Owner</th><th>Status</th><th>Due</th><th>Action</th></tr></thead><tbody>
          {workspace.register.map((item) => <tr key={item.id}><td>{registerKinds[item.kind as keyof typeof registerKinds] ?? item.kind}</td><td>{item.title}<p className="text-xs text-muted">{item.description}</p></td><td>{item.owner?.name ?? "Unassigned"}</td><td>{item.status}</td><td>{dateValue(item.dueDate) || "—"}</td><td><Button size="sm" variant="secondary" onClick={() => { setRegisterEdit(item); setRegister({ kind: item.kind, title: item.title, description: item.description ?? "", ownerId: item.ownerId ?? "", status: item.status, dueDate: dateValue(item.dueDate) }); }}>Edit item</Button></td></tr>)}
        </tbody></table></div>
      </Card>
      <Card className="p-4">
        <h3 className="mb-3 font-semibold">Site visits</h3>
        <form aria-label="Site visit" className="space-y-3" onSubmit={(event) => void save(event, "/site-visits" + (visitEdit ? "/" + visitEdit.id : ""), { ...visit, scheduledAt: new Date(visit.scheduledAt + "+08:00").toISOString(), photoUrls: lines(visit.photoUrls), ...(visitEdit ? { version: visitEdit.version } : {}) }, visitEdit ? "PATCH" : "POST", "Site visit saved.", resetVisit)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label><span className="field-label">Scheduled date and time (Asia/Manila)</span><input className="form-input" type="datetime-local" required value={visit.scheduledAt} onChange={(event) => setVisit({ ...visit, scheduledAt: event.target.value })}/></label>
            <label><span className="field-label">Visit status</span><select className="form-input" value={visit.status} onChange={(event) => setVisit({ ...visit, status: event.target.value })}>{["PLANNED","COMPLETED","CANCELLED"].map((status) => <option key={status}>{status}</option>)}</select></label>
          </div>
          <label><span className="field-label">Visit findings</span><textarea className="form-input" value={visit.findings} onChange={(event) => setVisit({ ...visit, findings: event.target.value })}/></label>
          <div><p className="field-label">Visit checklist</p>{visit.checklist.map((item,index) => <div key={index} className="mb-2 flex items-center gap-2"><input aria-label={"Complete checklist item " + (index + 1)} type="checkbox" checked={item.done} onChange={(event) => setVisit({ ...visit, checklist: visit.checklist.map((entry,i) => i === index ? { ...entry, done: event.target.checked } : entry) })}/><input aria-label={"Checklist item " + (index + 1)} className="form-input" required value={item.label} onChange={(event) => setVisit({ ...visit, checklist: visit.checklist.map((entry,i) => i === index ? { ...entry, label: event.target.value } : entry) })}/><Button type="button" size="sm" variant="secondary" onClick={() => setVisit({ ...visit, checklist: visit.checklist.filter((_,i) => i !== index) })}>Remove</Button></div>)}<Button type="button" variant="secondary" size="sm" onClick={() => setVisit({ ...visit, checklist: [...visit.checklist, { label: "", done: false }] })}>Add checklist item</Button></div>
          <label><span className="field-label">Photo references (HTTPS URL per line)</span><textarea className="form-input" value={visit.photoUrls} onChange={(event) => setVisit({ ...visit, photoUrls: event.target.value })}/></label>
          <div className="flex gap-2"><Button type="submit" disabled={saving}>{visitEdit ? "Save site visit" : "Add site visit"}</Button>{visitEdit && <Button type="button" variant="secondary" onClick={resetVisit}>Cancel edit</Button>}</div>
        </form>
        <div className="mt-4 space-y-2">{workspace.visits.map((item) => <div className="rounded-md border border-line p-3 text-sm" key={item.id}><div className="flex justify-between gap-3"><p className="font-medium">{manilaDateTime(item.scheduledAt).replace("T"," ")} PHT · {item.status}</p><Button size="sm" variant="secondary" onClick={() => { setVisitEdit(item); setVisit({ scheduledAt: manilaDateTime(item.scheduledAt), status: item.status, findings: item.findings ?? "", checklist: item.checklist?.items ?? [], photoUrls: (item.checklist?.photoUrls ?? []).join("\n") }); }}>Edit visit</Button></div><p className="whitespace-pre-wrap">{item.findings}</p><p className="text-xs text-muted">{item.checklist?.items.filter((entry) => entry.done).length ?? 0}/{item.checklist?.items.length ?? 0} checklist items completed</p>{item.checklist?.photoUrls.map((url,index) => <a className="table-link mr-3" key={url} href={url} target="_blank" rel="noopener noreferrer">Photo reference {index+1}</a>)}<SiteVisitPhotos endpoint={endpoint + "/site-visits/" + item.id + "/photos"}/></div>)}</div>
      </Card>
      <Card className="p-4">
        <h3 className="mb-3 font-semibold">Design deliverables and review</h3>
        <p className="mb-3 text-xs text-muted">Send a revision for review before recording its outcome. A new revision resets the previous review. Only explicitly enabled technical review requirements affect the costing gate.</p>
        <form aria-label="Technical review policy" className="mb-4 rounded-md border border-line p-3 space-y-2" onSubmit={(event) => void save(event, "/review-policy", { version: lead.version, required: requireReview }, "PATCH", "Technical review policy saved.")}>
          <p className="text-sm font-medium">Technical sign-off: {workspace.technicalReview.signedOff ? "Recorded" : "Not recorded"}</p>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={requireReview} onChange={(event) => setRequireReview(event.target.checked)}/>Require technical review before costing</label>
          <p className="text-xs text-muted">Optional per-lead workflow. An assigned lead engineer must be selected as reviewer of an approved Technical review deliverable. Existing leads remain unrestricted by default.</p>
          <Button type="submit" size="sm" disabled={saving}>Save review policy</Button>
        </form>
        <form aria-label="Design deliverable" className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => void save(event, "/deliverables" + (deliverableEdit ? "/" + deliverableEdit.id : ""), { ...deliverable, dueDate: deliverable.dueDate || null, reviewedById: deliverable.reviewedById || null, ...(deliverableEdit ? { version: deliverableEdit.version } : {}) }, deliverableEdit ? "PATCH" : "POST", "Design deliverable saved.", resetDeliverable)}>
          <label><span className="field-label">Deliverable type</span><select className="form-input" value={deliverable.kind} onChange={(event) => setDeliverable({ ...deliverable, kind: event.target.value })}>{deliverableKinds.map((kind) => <option key={kind}>{kind}</option>)}</select></label>
          <label><span className="field-label">Deliverable title</span><input className="form-input" required value={deliverable.title} onChange={(event) => setDeliverable({ ...deliverable, title: event.target.value })}/></label>
          <label><span className="field-label">Revision</span><input className="form-input" required maxLength={20} value={deliverable.revision} onChange={(event) => setDeliverable({ ...deliverable, revision: event.target.value })}/></label>
          <label><span className="field-label">Review status</span><select className="form-input" value={deliverable.status} onChange={(event) => setDeliverable({ ...deliverable, status: event.target.value })}>{["DRAFT","IN_REVIEW","APPROVED","REJECTED"].map((status) => <option key={status}>{status}</option>)}</select></label>
          <label><span className="field-label">Deliverable due date</span><input className="form-input" type="date" value={deliverable.dueDate} onChange={(event) => setDeliverable({ ...deliverable, dueDate: event.target.value })}/></label>
          <label><span className="field-label">Reviewer</span><select className="form-input" value={deliverable.reviewedById} onChange={(event) => setDeliverable({ ...deliverable, reviewedById: event.target.value })}><option value="">Not selected</option>{users.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
          <label className="sm:col-span-2"><span className="field-label">Review notes</span><textarea className="form-input" value={deliverable.reviewNotes} onChange={(event) => setDeliverable({ ...deliverable, reviewNotes: event.target.value })}/></label>
          <div className="flex gap-2"><Button type="submit" disabled={saving}>{deliverableEdit ? "Save deliverable" : "Add deliverable"}</Button>{deliverableEdit && <Button type="button" variant="secondary" onClick={resetDeliverable}>Cancel edit</Button>}</div>
        </form>
        <div className="mt-4 table-scroll"><table className="data-table"><thead><tr><th>Type and title</th><th>Revision</th><th>Status</th><th>Reviewer</th><th>Action</th></tr></thead><tbody>{workspace.deliverables.map((item) => <tr key={item.id}><td>{item.kind} · {item.title}<p className="text-xs text-muted">{item.reviewNotes}</p></td><td>{item.revision}</td><td>{item.status}</td><td>{item.reviewedBy?.name ?? "—"}</td><td><Button size="sm" variant="secondary" onClick={() => { setDeliverableEdit(item); setDeliverable({ kind: item.kind, title: item.title, revision: item.revision, status: item.status, dueDate: dateValue(item.dueDate), reviewedById: item.reviewedById ?? "", reviewNotes: item.reviewNotes ?? "" }); }}>Edit deliverable</Button></td></tr>)}</tbody></table></div>
      </Card>
    </div>
  );
}
