"use client";
import { DocumentLibrary } from "@/components/document-library";
import { DocumentTemplates } from "@/components/document-templates";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, Save, Users } from "lucide-react";
import { useParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { EngineeringWorkspace } from "@/components/engineering-workspace";
import { BoqWorkspace } from "@/components/boq-workspace";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { TenderWorkspace } from "@/components/tender-workspace";
import { ActivityWorkspace } from "@/components/activity-workspace";
import { TaskWorkspace } from "@/components/task-workspace";
import { HandoverWorkspace } from "@/components/handover-workspace";
import { TimelineWorkspace } from "@/components/timeline-workspace";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ApiError, apiFetch } from "@/lib/api";

type Stage = { id: string; key: string; label: string; color: string };
type User = { id: string; name: string; email: string; jobTitle: string | null; role: { name: string } };
type Task = { id: string; title: string; description: string | null; status: string; version: number; completedAt: string | null };
type HistoryStage = {
  id: string; changedAt: string; reason: string | null;
  fromStage: { label: string } | null; toStage: { label: string };
  changedBy: { name: string } | null;
};
type AssignmentHistory = {
  id: string; changedAt: string; action: string; reason: string | null;
  user: { name: string }; assignedBy: { name: string } | null;
};
type LeadDetail = {
  id: string; leadNo: string; name: string; version: number; description: string | null;
  clientId: string; client: { id: string; name: string };
  contact: { id: string; name: string; email: string | null; phone: string | null } | null;
  site: { id: string; name: string; address: string } | null;
  type: { id: string; key: string; label: string; requiredFields: string[] } | null;
  source: { id: string; key: string; label: string } | null;
  stage: Stage;
  designObjectives: string | null; dueDate: string | null;
  timelineStart: string | null; timelineEnd: string | null;
  scopeIn: string | null; scopeOut: string | null; standards: string | null;
  priority: string; stuckReason: string | null; stuckOwnerId: string | null; lostReasonId: string | null;
  assignees: Array<{ userId: string; roleOnLead: string; user: { id: string; name: string; email: string } }>;
  tasks: Task[]; stageHistory: HistoryStage[]; assignmentHistory: AssignmentHistory[];
  quotes: Array<{ id: string; quoteNo: string; revision: number; status: string; grandTotal: string; currencyCode: string }>;
  purchaseOrders: Array<{ id: string; poNo: string; poDate: string | null; amount: string; currencyCode: string }>;
  completeness: { complete: number; total: number; percent: number; missing: string[] };
};
type Configuration = {
  stages: Stage[];
  leadTypes: Array<{ id: string; key: string; label: string }>;
  lostReasons: Array<{ id: string; key: string; label: string }>;
};

function dateInput(value?: string | null) {
  return value ? new Date(value).toISOString().slice(0, 10) : "";
}
function dateLabel(value?: string | null) {
  return value ? new Date(value).toLocaleDateString("en-PH", { day: "2-digit", month: "short", year: "numeric" }) : "—";
}

export default function LeadDetailPage() {
  const params = useParams<{ id: string }>();
  const leadId = params.id;
  const [lead, setLead] = useState<LeadDetail | null>(null);
  const [configuration, setConfiguration] = useState<Configuration | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<"overview" | "engineering" | "boq" | "checklist" | "history" | "quotes" | "activity" | "tasks" | "documents" | "timeline" | "handover">("overview");
  const [form, setForm] = useState({
    name: "", designObjectives: "", dueDate: "", timelineStart: "", timelineEnd: "",
    scopeIn: "", scopeOut: "", standards: "", priority: "normal"
  });
  const [stageKey, setStageKey] = useState("");
  const [stageReason, setStageReason] = useState("");
  const [stuckReason, setStuckReason] = useState("");
  const [stuckOwnerId, setStuckOwnerId] = useState("");
  const [lostReasonId, setLostReasonId] = useState("");
  const [stageError, setStageError] = useState("");
  const [selectedAssignees, setSelectedAssignees] = useState<Array<{ userId: string; roleOnLead: string }>>([]);
  const [assignmentReason, setAssignmentReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [detail, config, directory] = await Promise.all([
        apiFetch<LeadDetail>(`/leads/${leadId}`),
        apiFetch<Configuration>("/configuration/lead-intake"),
        apiFetch<User[]>("/users")
      ]);
      setLead(detail);
      setConfiguration(config);
      setUsers(directory);
      setForm({
        name: detail.name,
        designObjectives: detail.designObjectives ?? "",
        dueDate: dateInput(detail.dueDate),
        timelineStart: dateInput(detail.timelineStart),
        timelineEnd: dateInput(detail.timelineEnd),
        scopeIn: detail.scopeIn ?? "",
        scopeOut: detail.scopeOut ?? "",
        standards: detail.standards ?? "",
        priority: detail.priority
      });
      setStageKey(detail.stage.key);
      setStuckReason(detail.stuckReason ?? "");
      setStuckOwnerId(detail.stuckOwnerId ?? "");
      setLostReasonId(detail.lostReasonId ?? "");
      setSelectedAssignees(detail.assignees.map((item) => ({ userId: item.userId, roleOnLead: item.roleOnLead })));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't load this lead.");
    } finally {
      setLoading(false);
    }
  }, [leadId]);

  useEffect(() => { void load(); }, [load]);

  function refreshLifecycle(stage:string){
    if(stage===lead?.stage.key)return;
    setStageKey(stage);
    void apiFetch<LeadDetail>(`/leads/${leadId}`).then(detail=>setLead(current=>!current||detail.version>=current.version?detail:current)).catch(()=>{});
  }

  async function saveLead(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lead) return;
    setSaving(true);
    setNotice("");
    setError("");
    try {
      await apiFetch(`/leads/${leadId}`, {
        method: "PATCH",
        body: JSON.stringify({
          version: lead.version,
          ...form,
          dueDate: form.dueDate || null,
          timelineStart: form.timelineStart || null,
          timelineEnd: form.timelineEnd || null
        })
      });
      setNotice("Lead saved.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't save this lead.");
    } finally {
      setSaving(false);
    }
  }

  async function changeStage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lead) return;
    setSaving(true);
    setStageError("");
    setError("");
    try {
      await apiFetch(`/leads/${leadId}/stage`, {
        method: "POST",
        body: JSON.stringify({
          version: lead.version,
          stageKey,
          reason: stageReason || undefined,
          stuckReason: stuckReason || undefined,
          stuckOwnerId: stuckOwnerId || undefined,
          lostReasonId: lostReasonId || undefined
        })
      });
      setNotice("Stage updated.");
      await load();
    } catch (reason) {
      if (reason instanceof ApiError) {
        const payload = reason.payload as { missing?: string[] } | null;
        setStageError([reason.message, ...(payload?.missing ?? [])].filter(Boolean).join(" "));
      } else {
        setStageError(reason instanceof Error ? reason.message : "Couldn't change the stage.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function saveAssignees(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await apiFetch(`/leads/${leadId}/assignees`, {
        method: "PUT",
        body: JSON.stringify({ version: lead?.version, assignees: selectedAssignees, reason: assignmentReason || undefined })
      });
      setAssignmentReason("");
      setNotice("Assignments saved.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't save assignments.");
    } finally {
      setSaving(false);
    }
  }

  async function updateTask(task: Task) {
    setError("");
    try {
      await apiFetch(`/leads/${leadId}/tasks/${task.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          version: task.version,
          status: task.status === "DONE" ? "OPEN" : "DONE"
        })
      });
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't update the checklist item.");
    }
  }

  function toggleAssignee(userId: string, checked: boolean) {
    setSelectedAssignees((current) => {
      if (checked) {
        if (current.some((item) => item.userId === userId)) return current;
        return [...current, { userId, roleOnLead: "contributor" }];
      }
      return current.filter((item) => item.userId !== userId);
    });
  }

  function setAssigneeRole(userId: string, roleOnLead: string) {
    setSelectedAssignees((current) => current.map((item) => item.userId === userId ? { ...item, roleOnLead } : item));
  }

  if (loading) return <AppShell><Card className="p-8 text-center text-sm text-muted">Loading lead…</Card></AppShell>;
  if (!lead) return <AppShell><Card className="p-8"><p className="text-sm text-danger">{error || "Lead not found."}</p><Link className="table-link mt-3 inline-block" href="/leads">Back to leads</Link></Card></AppShell>;

  const doneTasks = lead.tasks.filter((task) => task.status === "DONE").length;
  const tabs = [["overview", "Overview"], ["engineering", "Engineering"], ["boq", "BOQ"], ["checklist", `Checklist · ${doneTasks}/${lead.tasks.length}`], ["history", "History"], ["quotes", `Quotes · ${lead.quotes.length}`], ["activity","Activity"], ["tasks","Tasks"], ["documents","Documents"], ["timeline","Timeline"], ["handover","Handover"]] as const;

  return (
    <AppShell>
      <Link className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-accent hover:underline" href="/leads"><ArrowLeft size={15} /> Back to all leads</Link>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted">{lead.leadNo} · {lead.type?.label ?? "Lead"}</p>
          <h1 className="font-heading text-[26px] font-bold leading-tight text-ink">{lead.name}</h1>
          <p className="mt-1 text-sm text-muted"><Link className="text-accent hover:underline" href={`/clients/${lead.client.id}`}>{lead.client.name}</Link> · {lead.source?.label ?? "No source"}</p>
        </div>
        <div className="flex items-center gap-2"><span className="rounded-md border border-line bg-panel px-3 py-2 text-xs font-medium">{lead.stage.label}</span><span className="rounded-md border border-line bg-panel px-3 py-2 text-xs font-medium">{lead.completeness.percent}% complete</span></div>
      </div>

      {error && <div className="mb-4 rounded-md border border-danger/30 bg-danger-background p-3 text-sm text-danger" role="alert">{error}</div>}
      {notice && <div className="mb-4 rounded-md border border-success/30 bg-success-background p-3 text-sm text-success" role="status">{notice}</div>}

      <Card className="p-4">
        <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Lead details">
          {tabs.map(([key, label]) => <button aria-selected={activeTab === key} className={activeTab === key ? "view-tab view-tab-active" : "view-tab"} key={key} onClick={() => setActiveTab(key)} role="tab" type="button">{label}</button>)}
        </div>

        {activeTab === "overview" && (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]">
            <section>
              <h2 className="mb-3 font-heading text-lg font-semibold">Lead information</h2>
              <form className="space-y-3" onSubmit={saveLead}>
                <label><span className="field-label">Lead name *</span><input className="form-input" required value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} /></label>
                <label><span className="field-label">Design objectives</span><textarea className="form-input min-h-24" value={form.designObjectives} onChange={(event) => setForm((current) => ({ ...current, designObjectives: event.target.value }))} /></label>
                <div className="grid gap-3 sm:grid-cols-3">
                  <label><span className="field-label">Due date</span><input className="form-input" type="date" value={form.dueDate} onChange={(event) => setForm((current) => ({ ...current, dueDate: event.target.value }))} /></label>
                  <label><span className="field-label">Timeline start</span><input className="form-input" type="date" value={form.timelineStart} onChange={(event) => setForm((current) => ({ ...current, timelineStart: event.target.value }))} /></label>
                  <label><span className="field-label">Timeline end</span><input className="form-input" type="date" value={form.timelineEnd} onChange={(event) => setForm((current) => ({ ...current, timelineEnd: event.target.value }))} /></label>
                </div>
                <label><span className="field-label">Scope in</span><textarea className="form-input min-h-16" value={form.scopeIn} onChange={(event) => setForm((current) => ({ ...current, scopeIn: event.target.value }))} /></label>
                <label><span className="field-label">Scope out</span><textarea className="form-input min-h-16" value={form.scopeOut} onChange={(event) => setForm((current) => ({ ...current, scopeOut: event.target.value }))} /></label>
                <label><span className="field-label">Applicable standards</span><textarea className="form-input min-h-16" value={form.standards} onChange={(event) => setForm((current) => ({ ...current, standards: event.target.value }))} /></label>
                <label><span className="field-label">Priority</span><select className="form-input" value={form.priority} onChange={(event) => setForm((current) => ({ ...current, priority: event.target.value }))}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
                <Button disabled={saving} type="submit"><Save size={15} /> Save lead</Button>
              </form>
            </section>

            <div className="space-y-6">
              <section>
                <h2 className="mb-3 font-heading text-lg font-semibold">Pipeline stage</h2>
                <form className="space-y-3 rounded-md border border-line bg-background p-3" onSubmit={changeStage}>
                  <label><span className="field-label">Move to stage</span><select className="form-input" value={stageKey} onChange={(event) => setStageKey(event.target.value)}>{configuration?.stages.map((stage) => <option key={stage.id} value={stage.key}>{stage.label}</option>)}</select></label>
                  <label><span className="field-label">Change reason</span><input className="form-input" value={stageReason} onChange={(event) => setStageReason(event.target.value)} placeholder="Optional context for the history" /></label>
                  {stageKey === "stuck" && <>
                    <label><span className="field-label">Stuck reason *</span><textarea className="form-input min-h-16" required value={stuckReason} onChange={(event) => setStuckReason(event.target.value)} /></label>
                    <label><span className="field-label">Stuck owner *</span><select className="form-input" required value={stuckOwnerId} onChange={(event) => setStuckOwnerId(event.target.value)}><option value="">Select owner</option>{users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</select></label>
                  </>}
                  {stageKey === "lost" && <label><span className="field-label">Lost reason *</span><select className="form-input" required value={lostReasonId} onChange={(event) => setLostReasonId(event.target.value)}><option value="">Select reason</option>{configuration?.lostReasons.map((reason) => <option key={reason.id} value={reason.id}>{reason.label}</option>)}</select></label>}
                  {stageError && <p className="text-sm text-danger" role="alert">{stageError}</p>}
                  {lead.stage.key==="handed_over"&&<p className="text-sm text-muted">Use Admin reopening in Handover before changing stage.</p>}<Button disabled={saving || lead.stage.key==="handed_over" || stageKey === lead.stage.key} type="submit">Update stage</Button>
                </form>
              </section>

              <section>
                <div className="mb-3 flex items-center gap-2"><Users size={17} /><h2 className="font-heading text-lg font-semibold">Assignees</h2></div>
                <form className="space-y-3" onSubmit={saveAssignees}>
                  <div className="space-y-2">
                    {users.map((user) => {
                      const selected = selectedAssignees.find((item) => item.userId === user.id);
                      return (
                        <div className="flex flex-wrap items-center gap-2 rounded-md border border-line p-2" key={user.id}>
                          <label className="flex min-w-44 flex-1 items-center gap-2 text-sm"><input checked={Boolean(selected)} onChange={(event) => toggleAssignee(user.id, event.target.checked)} type="checkbox" /><span>{user.name}</span></label>
                          {selected && <select aria-label={`Role on lead for ${user.name}`} className="form-input max-w-44" value={selected.roleOnLead} onChange={(event) => setAssigneeRole(user.id, event.target.value)}><option value="lead engineer">Lead engineer</option><option value="engineer">Engineer</option><option value="estimator">Estimator</option><option value="sales">Sales</option><option value="support">Support</option><option value="project manager">Project manager</option><option value="contributor">Contributor</option></select>}
                        </div>
                      );
                    })}
                  </div>
                  <label><span className="field-label">Assignment reason</span><input className="form-input" value={assignmentReason} onChange={(event) => setAssignmentReason(event.target.value)} /></label>
                  <Button disabled={saving || selectedAssignees.length === 0} type="submit">Save assignees</Button>
                </form>
              </section>

              <section>
                <h2 className="mb-3 font-heading text-lg font-semibold">Completeness</h2>
                <div className="h-2 overflow-hidden rounded-full bg-background"><div className="h-full rounded-full bg-accent" style={{ width: `${lead.completeness.percent}%` }} /></div>
                <p className="mt-2 text-xs text-muted">{lead.completeness.complete} of {lead.completeness.total} required items complete</p>
                {lead.completeness.missing.length > 0 && <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-muted">{lead.completeness.missing.map((item) => <li key={item}>{item}</li>)}</ul>}
              </section>
            </div>
          </div>
        )}

        {activeTab === "engineering" && <EngineeringWorkspace leadId={leadId} users={users} onLeadChanged={(version, standards) => {
          setLead((current) => current ? { ...current, version, standards } : current);
          setForm((current) => ({ ...current, standards: standards ?? "" }));
        }}/>}

        {activeTab === "boq" && <BoqWorkspace leadId={leadId} onLeadChanged={(version) => setLead((current) => current ? { ...current, version } : current)}/>}

        {activeTab === "checklist" && (
          <section>
            <div className="mb-4 flex items-center justify-between"><div><h2 className="font-heading text-lg font-semibold">Lead checklist</h2><p className="mt-1 text-sm text-muted">Checklist items are created from the selected lead type defaults.</p></div><span className="text-sm tabular-nums text-muted">{doneTasks}/{lead.tasks.length} complete</span></div>
            <div className="space-y-2">
              {lead.tasks.map((task) => (
                <label className="flex items-start gap-3 rounded-md border border-line p-3" key={task.id}>
                  <input checked={task.status === "DONE"} onChange={() => void updateTask(task)} type="checkbox" />
                  <span className="min-w-0 flex-1"><span className={task.status === "DONE" ? "text-sm text-muted line-through" : "text-sm font-medium text-ink"}>{task.title}</span>{task.description && <span className="mt-1 block text-xs text-muted">{task.description}</span>}</span>
                  <span className="text-xs text-muted">{task.status === "DONE" ? "Done" : task.status.replace("_", " ").toLowerCase()}</span>
                </label>
              ))}
            </div>
            {!lead.tasks.length && <p className="py-8 text-center text-sm text-muted">No checklist items are configured for this lead type.</p>}
          </section>
        )}

        {activeTab === "activity" && <ActivityWorkspace leadId={leadId} users={users} onTaskCreated={()=>void apiFetch<Task[]>("/leads/"+leadId+"/work-tasks").then(tasks=>setLead(current=>current?{...current,tasks}:current)).catch(()=>{})}/>}
        {activeTab === "handover" && <HandoverWorkspace leadId={leadId} onChanged={(version,orders,stage)=>{setLead(current=>current?{...current,version,purchaseOrders:orders}:current);refreshLifecycle(stage);}}/>}
        {activeTab === "timeline" && <TimelineWorkspace leadId={leadId}/>}
        {activeTab === "documents" && <div className="space-y-4"><DocumentTemplates leadId={leadId}/><DocumentLibrary ownerType="lead" ownerId={leadId}/></div>}
        {activeTab === "tasks" && <TaskWorkspace leadId={leadId} users={users} onChanged={tasks=>setLead(current=>current?{...current,tasks}:current)}/>}
        {activeTab === "history" && (
          <div className="grid gap-6 lg:grid-cols-2">
            <section><h2 className="mb-3 font-heading text-lg font-semibold">Stage history</h2><div className="space-y-3">{lead.stageHistory.map((item) => <div className="border-l-2 border-accent/40 pl-3" key={item.id}><div className="text-sm font-medium">{item.fromStage?.label ?? "Created"} → {item.toStage.label}</div><div className="mt-1 text-xs text-muted">{dateLabel(item.changedAt)} · {item.changedBy?.name ?? "Actor not recorded"}</div>{item.reason && <p className="mt-1 text-sm text-muted">{item.reason}</p>}</div>)}</div></section>
            <section><h2 className="mb-3 font-heading text-lg font-semibold">Assignment history</h2><div className="space-y-3">{lead.assignmentHistory.map((item) => <div className="border-l-2 border-line pl-3" key={item.id}><div className="text-sm font-medium">{item.user.name} · {item.action.replace("_", " ").toLowerCase()}</div><div className="mt-1 text-xs text-muted">{dateLabel(item.changedAt)} · {item.assignedBy?.name ?? "Actor not recorded"}</div>{item.reason && <p className="mt-1 text-sm text-muted">{item.reason}</p>}</div>)}</div></section>
          </div>
        )}

        {activeTab === "quotes" && (
          <div className="space-y-6"><QuoteWorkspace leadId={leadId} onChanged={(workspace)=>{setLead(current=>current?{...current,version:workspace.leadVersion,quotes:workspace.quotes.map(row=>({id:row.id,quoteNo:row.quoteNo,revision:row.revision,status:row.status,currencyCode:row.currencyCode,grandTotal:row.grandTotal}))}:current);refreshLifecycle(workspace.stageKey);}}/><section><h2 className="mb-3 font-heading text-lg font-semibold">Quotes and purchase orders</h2><div className="table-scroll"><table className="data-table"><thead><tr><th>Reference</th><th>Type</th><th>Status / Date</th><th>Total</th></tr></thead><tbody>{lead.quotes.map((quote) => <tr key={quote.id}><td>{quote.quoteNo} · R{quote.revision}</td><td>Quote</td><td>{quote.status}</td><td className="tabular-nums">{quote.grandTotal} {quote.currencyCode}</td></tr>)}{lead.purchaseOrders.map((po) => <tr key={po.id}><td>{po.poNo}</td><td>Purchase order</td><td>{dateLabel(po.poDate)}</td><td className="tabular-nums">{po.amount} {po.currencyCode}</td></tr>)}</tbody></table></div>{!lead.quotes.length && !lead.purchaseOrders.length && <p className="py-6 text-center text-sm text-muted">No quotations or purchase orders have been recorded yet.</p>}</section><TenderWorkspace leadId={leadId}/></div>
        )}
      </Card>
    </AppShell>
  );
}
