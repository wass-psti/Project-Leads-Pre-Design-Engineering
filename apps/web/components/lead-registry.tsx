"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight, Columns3, List, Plus, Search, Save, Timer, Workflow, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ApiError, apiFetch } from "@/lib/api";

type ViewMode = "table" | "kanban" | "calendar" | "timeline";
type LeadType = { id: string; key: string; label: string; requiredFields: string[] };
type LeadSource = { id: string; key: string; label: string };
type Stage = { id: string; key: string; label: string; color: string };
type DirectoryUser = { id: string; name: string; email: string; role: { name: string } };
type ClientOption = { id: string; name: string };
type Lead = {
  id: string;
  leadNo: string;
  version: number;
  name: string;
  client: ClientOption | null;
  stage: Stage;
  type: LeadType | null;
  source: LeadSource | null;
  dueDate: string | null;
  timelineStart: string | null;
  timelineEnd: string | null;
  lastActivityAt: string;
  assignees: Array<{ roleOnLead: string; user: { id: string; name: string; avatarUrl?: string | null } }>;
  completeness: { percent: number; missing: string[] };
};
type LeadPage = { items: Lead[]; page: number; pageSize: number; total: number; view: ViewMode };
type IntakeConfiguration = {
  stages: Stage[];
  leadTypes: LeadType[];
  leadSources: LeadSource[];
  lostReasons: Array<{ id: string; key: string; label: string }>;
};
type DuplicateLead = { id: string; leadNo: string; name: string; stage: string; similarityPercent: number };
type SavedView = { id: string; name: string; configuration: Record<string, unknown>; isDefault: boolean };
type BulkActionResult = {
  updatedCount: number;
  failedCount: number;
  results: Array<{ leadId: string; status: string; message?: string; missing?: string[] }>;
};
type ClientLeadOptions = { contacts: Array<{ id: string; name: string }>; sites: Array<{ id: string; name: string }> };

type LeadForm = {
  name: string;
  clientId: string;
  typeKey: string;
  sourceKey: string;
  assigneeId: string;
  roleOnLead: string;
  dueDate: string;
  timelineStart: string;
  timelineEnd: string;
  designObjectives: string;
  description: string;
  priority: string;
  contactId: string;
  siteId: string;
  scopeIn: string;
  scopeOut: string;
  standards: string;
};

const emptyForm: LeadForm = {
  name: "",
  clientId: "",
  typeKey: "project",
  sourceKey: "email",
  assigneeId: "",
  roleOnLead: "lead engineer",
  dueDate: "",
  timelineStart: "",
  timelineEnd: "",
  designObjectives: "",
  description: "",
  priority: "normal",
  contactId: "",
  siteId: "",
  scopeIn: "",
  scopeOut: "",
  standards: ""
};

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function displayDate(value?: string | null) {
  if (!value) return "Not scheduled";
  return new Date(value).toLocaleDateString("en-PH", { day: "2-digit", month: "short", year: "numeric" });
}

function StageChip({ stage }: { stage: Stage }) {
  const color = stage.color === "red"
    ? "border-danger/30 bg-danger-background text-danger"
    : stage.color === "green"
      ? "border-success/30 bg-success-background text-success"
      : "border-accent/20 bg-accent-background text-accent";
  return <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${color}`}>{stage.label}</span>;
}

export function LeadRegistry({ defaultView = "table" }: { defaultView?: ViewMode }) {
  const [view, setView] = useState<ViewMode>(defaultView);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [configuration, setConfiguration] = useState<IntakeConfiguration | null>(null);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [savedViews, setSavedViews] = useState<SavedView[]>([]);
  const [operatorId, setOperatorId] = useState("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState({
    stageKey: "",
    typeKey: "",
    clientId: "",
    assigneeId: "",
    sourceKey: "",
    fromDate: "",
    toDate: "",
    stuck: "",
    inactiveDays: ""
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState<LeadForm>(emptyForm);
  const [formError, setFormError] = useState("");
  const [duplicates, setDuplicates] = useState<DuplicateLead[]>([]);
  const [pendingCreate, setPendingCreate] = useState<LeadForm | null>(null);
  const [savedViewName, setSavedViewName] = useState("");
  const [savingView, setSavingView] = useState(false);
  const [clientOptions, setClientOptions] = useState<ClientLeadOptions>({ contacts: [], sites: [] });
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [bulkAssigneeId, setBulkAssigneeId] = useState("");
  const [bulkRole, setBulkRole] = useState("contributor");
  const [bulkStageKey, setBulkStageKey] = useState("");
  const [bulkStageReason, setBulkStageReason] = useState("");
  const [bulkStuckReason, setBulkStuckReason] = useState("");
  const [bulkStuckOwnerId, setBulkStuckOwnerId] = useState("");
  const [bulkLostReasonId, setBulkLostReasonId] = useState("");
  const [bulkWorking, setBulkWorking] = useState(false);
  const [notice, setNotice] = useState("");
  const [calendarMonth, setCalendarMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));

  useEffect(() => {
    setOperatorId(window.localStorage.getItem("plpde.operatorId") ?? "");
  }, []);

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    params.set("view", view);
    if (query.trim()) params.set("q", query.trim());
    for (const [key, value] of Object.entries(filters)) {
      if (value) params.set(key, value);
    }
    return params.toString();
  }, [filters, query, view]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [leadPage, config, clientPage, directory] = await Promise.all([
        apiFetch<LeadPage>(`/leads?${queryString}`),
        apiFetch<IntakeConfiguration>("/configuration/lead-intake"),
        apiFetch<{ items: ClientOption[] }>("/clients?page=1&pageSize=100"),
        apiFetch<DirectoryUser[]>("/users")
      ]);
      setLeads(leadPage.items);
      setSelectedLeadIds([]);
      setConfiguration(config);
      setClients(clientPage.items);
      setUsers(directory);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't load the lead registry.");
    } finally {
      setLoading(false);
    }
  }, [queryString]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!form.clientId) {
      setClientOptions({ contacts: [], sites: [] });
      return;
    }
    let active = true;
    void apiFetch<ClientLeadOptions>(`/clients/${form.clientId}`)
      .then((client) => {
        if (active) setClientOptions({ contacts: client.contacts, sites: client.sites });
      })
      .catch(() => {
        if (active) setClientOptions({ contacts: [], sites: [] });
      });
    return () => { active = false; };
  }, [form.clientId]);

  useEffect(() => {
    if (!operatorId) {
      setSavedViews([]);
      return;
    }
    void apiFetch<SavedView[]>(`/users/${operatorId}/saved-views`)
      .then(setSavedViews)
      .catch(() => setSavedViews([]));
  }, [operatorId]);

  const counts = useMemo(() => ({
    shown: leads.length,
    engineering: leads.filter((lead) => ["engineering", "costing"].includes(lead.stage.key)).length,
    quoted: leads.filter((lead) => lead.stage.key === "quoted").length,
    unassigned: leads.filter((lead) => lead.assignees.length === 0).length,
    stuck: leads.filter((lead) => lead.stage.key === "stuck").length
  }), [leads]);

  function updateFilter(key: keyof typeof filters, value: string) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  async function createLead(values: LeadForm) {
    setFormError("");
    try {
      const created = await apiFetch<Lead>("/leads", {
        method: "POST",
        body: JSON.stringify({
          name: values.name.trim(),
          clientId: values.clientId,
          typeKey: values.typeKey,
          sourceKey: values.sourceKey,
          assignees: [{ userId: values.assigneeId, roleOnLead: values.roleOnLead }],
          dueDate: values.dueDate || undefined,
          timelineStart: values.timelineStart || undefined,
          timelineEnd: values.timelineEnd || undefined,
          designObjectives: values.designObjectives || undefined,
          description: values.description || undefined,
          priority: values.priority,
          contactId: values.contactId || undefined,
          siteId: values.siteId || undefined,
          scopeIn: values.scopeIn || undefined,
          scopeOut: values.scopeOut || undefined,
          standards: values.standards || undefined
        })
      });
      window.location.assign(`/leads/${created.id}`);
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "Couldn't create the lead.");
    }
  }

  async function submitLead(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    setDuplicates([]);
    try {
      const result = await apiFetch<{ duplicates: DuplicateLead[] }>("/leads/duplicate-check", {
        method: "POST",
        body: JSON.stringify({ name: form.name, clientId: form.clientId })
      });
      if (result.duplicates.length) {
        setDuplicates(result.duplicates);
        setPendingCreate(form);
        return;
      }
      await createLead(form);
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "Couldn't check for duplicate leads.");
    }
  }

  async function saveView(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!operatorId || !savedViewName.trim()) return;
    setSavingView(true);
    setError("");
    try {
      const viewRecord = await apiFetch<SavedView>(`/users/${operatorId}/saved-views`, {
        method: "POST",
        body: JSON.stringify({
          name: savedViewName.trim(),
          configuration: { view, query, ...filters },
          isDefault: false
        })
      });
      setSavedViews((current) => [...current, viewRecord]);
      setSavedViewName("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't save this view.");
    } finally {
      setSavingView(false);
    }
  }

  function applySavedView(id: string) {
    const selected = savedViews.find((item) => item.id === id);
    if (!selected) return;
    const config = selected.configuration;
    if (typeof config.view === "string" && ["table", "kanban", "calendar", "timeline"].includes(config.view)) {
      setView(config.view as ViewMode);
    }
    if (typeof config.query === "string") setQuery(config.query);
    setFilters((current) => ({
      stageKey: typeof config.stageKey === "string" ? config.stageKey : "",
      typeKey: typeof config.typeKey === "string" ? config.typeKey : "",
      clientId: typeof config.clientId === "string" ? config.clientId : "",
      assigneeId: typeof config.assigneeId === "string" ? config.assigneeId : "",
      sourceKey: typeof config.sourceKey === "string" ? config.sourceKey : "",
      fromDate: typeof config.fromDate === "string" ? config.fromDate : "",
      toDate: typeof config.toDate === "string" ? config.toDate : "",
      stuck: typeof config.stuck === "string" ? config.stuck : "",
      inactiveDays: typeof config.inactiveDays === "string" ? config.inactiveDays : ""
    }));
  }

  function exportSelected() {
    if (!selectedLeads.length) return;
    const rows = [
      ["Lead number", "Lead name", "Client", "Type", "Source", "Stage", "Assignees", "Due date", "Completeness"],
      ...selectedLeads.map((item) => [
        item.leadNo, item.name, item.client?.name ?? "", item.type?.label ?? "", item.source?.label ?? "",
        item.stage.label, item.assignees.map((assignment) => assignment.user.name).join("; "),
        item.dueDate ?? "", `${item.completeness.percent}%`
      ])
    ];
    const csv = rows.map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "selected-leads.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function bulkAssign() {
    if (!bulkAssigneeId || !selectedLeads.length) return;
    setBulkWorking(true);
    setError("");
    setNotice("");
    try {
      const result = await apiFetch<BulkActionResult>("/leads/bulk/assign", {
        method: "POST",
        body: JSON.stringify({
          items: selectedLeads.map((item) => ({ leadId: item.id, version: item.version })),
          assignee: { userId: bulkAssigneeId, roleOnLead: bulkRole },
          reason: "Bulk assignment from lead registry"
        })
      });
      const failureMessage = result.results.filter((item) => item.status === "failed").map((item) => item.message ?? item.leadId).join(" ");
      setNotice(`${result.updatedCount} lead(s) updated; ${result.failedCount} failed.`);
      await load();
      if (failureMessage) setError(failureMessage);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't assign the selected leads.");
    } finally {
      setBulkWorking(false);
    }
  }

  async function bulkChangeStage() {
    if (!bulkStageKey || !selectedLeads.length) return;
    setBulkWorking(true);
    setError("");
    setNotice("");
    try {
      const result = await apiFetch<BulkActionResult>("/leads/bulk/stage", {
        method: "POST",
        body: JSON.stringify({
          items: selectedLeads.map((item) => ({ leadId: item.id, version: item.version })),
          stageKey: bulkStageKey,
          reason: bulkStageReason || "Bulk stage change",
          stuckReason: bulkStuckReason || undefined,
          stuckOwnerId: bulkStuckOwnerId || undefined,
          lostReasonId: bulkLostReasonId || undefined
        })
      });
      const failureMessage = result.results
        .filter((item) => item.status === "failed")
        .map((item) => [item.message, ...(item.missing ?? [])].filter(Boolean).join(" "))
        .join(" ");
      setNotice(`${result.updatedCount} lead(s) updated; ${result.failedCount} failed.`);
      await load();
      if (failureMessage) setError(failureMessage);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't change the selected lead stages.");
    } finally {
      setBulkWorking(false);
    }
  }

  function toggleAllVisible(checked: boolean) {
    setSelectedLeadIds(checked ? leads.map((item) => item.id) : []);
  }

  function toggleLeadSelection(leadId: string, checked: boolean) {
    setSelectedLeadIds((current) => checked
      ? [...new Set([...current, leadId])]
      : current.filter((id) => id !== leadId));
  }

  const title = view === "kanban" ? "Pipeline" : "All leads";
  const selectedType = configuration?.leadTypes.find((type) => type.key === form.typeKey);
  const isRequired = (field: string) => Boolean(selectedType?.requiredFields.includes(field));
  const selectedLeads = leads.filter((item) => selectedLeadIds.includes(item.id));
  const calendarDays = useMemo(() => {
    const firstDay = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1);
    const gridStart = new Date(firstDay.getFullYear(), firstDay.getMonth(), 1 - firstDay.getDay());
    return Array.from({ length: 42 }, (_, index) => new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + index));
  }, [calendarMonth]);
  const dueLeadsByDate = useMemo(() => {
    const grouped = new Map<string, Lead[]>();
    for (const item of leads) {
      if (!item.dueDate) continue;
      const key = item.dueDate.slice(0, 10);
      grouped.set(key, [...(grouped.get(key) ?? []), item]);
    }
    return grouped;
  }, [leads]);
  const timelineBounds = useMemo(() => {
    const timestamps = leads.flatMap((item) => [item.timelineStart, item.timelineEnd])
      .filter((value): value is string => Boolean(value))
      .map((value) => new Date(value).getTime())
      .filter(Number.isFinite);
    if (!timestamps.length) return null;
    const minimum = Math.min(...timestamps);
    const maximum = Math.max(...timestamps);
    return { minimum, maximum: Math.max(maximum, minimum + 86400000) };
  }, [leads]);

  return (
    <AppShell>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted">Lead management</p>
          <h1 className="font-heading text-[26px] font-bold leading-tight text-ink">{title}</h1>
          <p className="mt-1 text-sm text-muted">Manage client opportunities from intake through the pipeline.</p>
        </div>
        <Button onClick={() => { setShowCreate(true); setFormError(""); setDuplicates([]); setPendingCreate(null); }}>
          <Plus size={16} /> Add lead
        </Button>
      </div>

      <section className="kpi-grid mb-5" aria-label="Lead registry summary">
        {[
          ["Leads shown", counts.shown],
          ["Engineering or costing", counts.engineering],
          ["Quoted", counts.quoted],
          ["Without assignee", counts.unassigned],
          ["Stuck", counts.stuck]
        ].map(([label, value]) => (
          <Card className="kpi-card" key={label}>
            <div className="kpi-label">{label}</div>
            <div className="kpi-value">{value}</div>
          </Card>
        ))}
      </section>

      <Card className="mb-4 p-4">
        <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); void load(); }}>
          <label className="min-w-56 flex-1">
            <span className="field-label">Search leads, clients, BOQ notes and updates</span>
            <span className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" size={16} />
              <input className="form-input pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search the registry" />
            </span>
          </label>
          <label className="min-w-36">
            <span className="field-label">Stage</span>
            <select className="form-input" value={filters.stageKey} onChange={(event) => updateFilter("stageKey", event.target.value)}>
              <option value="">All stages</option>
              {configuration?.stages.map((stage) => <option key={stage.id} value={stage.key}>{stage.label}</option>)}
            </select>
          </label>
          <label className="min-w-36">
            <span className="field-label">Type</span>
            <select className="form-input" value={filters.typeKey} onChange={(event) => updateFilter("typeKey", event.target.value)}>
              <option value="">All types</option>
              {configuration?.leadTypes.map((type) => <option key={type.id} value={type.key}>{type.label}</option>)}
            </select>
          </label>
          <label className="min-w-40">
            <span className="field-label">Client</span>
            <select className="form-input" value={filters.clientId} onChange={(event) => updateFilter("clientId", event.target.value)}>
              <option value="">All clients</option>
              {clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
            </select>
          </label>
          <label className="min-w-40">
            <span className="field-label">Assignee</span>
            <select className="form-input" value={filters.assigneeId} onChange={(event) => updateFilter("assigneeId", event.target.value)}>
              <option value="">All assignees</option>
              {users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
            </select>
          </label>
          <label className="min-w-32">
            <span className="field-label">Source</span>
            <select className="form-input" value={filters.sourceKey} onChange={(event) => updateFilter("sourceKey", event.target.value)}>
              <option value="">All sources</option>
              {configuration?.leadSources.map((source) => <option key={source.id} value={source.key}>{source.label}</option>)}
            </select>
          </label>
          <label className="min-w-32">
            <span className="field-label">Due from</span>
            <input className="form-input" type="date" value={filters.fromDate} onChange={(event) => updateFilter("fromDate", event.target.value)} />
          </label>
          <label className="min-w-32">
            <span className="field-label">Due to</span>
            <input className="form-input" type="date" value={filters.toDate} onChange={(event) => updateFilter("toDate", event.target.value)} />
          </label>
          <label className="min-w-32">
            <span className="field-label">Stuck</span>
            <select className="form-input" value={filters.stuck} onChange={(event) => updateFilter("stuck", event.target.value)}>
              <option value="">Any</option>
              <option value="true">Stuck only</option>
              <option value="false">Exclude stuck</option>
            </select>
          </label>
          <label className="min-w-28">
            <span className="field-label">Inactive days</span>
            <input className="form-input" min="1" type="number" value={filters.inactiveDays} onChange={(event) => updateFilter("inactiveDays", event.target.value)} placeholder="Any" />
          </label>
          <Button type="submit" variant="secondary"><Search size={15} /> Apply filters</Button>
          <Button type="button" variant="ghost" onClick={() => {
            setQuery("");
            setFilters({ stageKey: "", typeKey: "", clientId: "", assigneeId: "", sourceKey: "", fromDate: "", toDate: "", stuck: "", inactiveDays: "" });
          }}>Clear</Button>
        </form>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Lead views">
            {([
              ["table", "Table", List],
              ["kanban", "Kanban", Columns3],
              ["calendar", "Calendar", CalendarDays],
              ["timeline", "Timeline", Timer]
            ] as const).map(([key, label, Icon]) => (
              <button
                aria-selected={view === key}
                className={view === key ? "view-tab view-tab-active" : "view-tab"}
                key={key}
                onClick={() => setView(key)}
                role="tab"
                type="button"
              >
                <Icon size={15} /> {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select className="form-input min-w-40" aria-label="Apply saved view" defaultValue="" onChange={(event) => applySavedView(event.target.value)}>
              <option value="">Saved views</option>
              {savedViews.map((saved) => <option key={saved.id} value={saved.id}>{saved.name}</option>)}
            </select>
            <form className="flex items-center gap-2" onSubmit={saveView}>
              <input className="form-input min-w-36" aria-label="Saved view name" value={savedViewName} onChange={(event) => setSavedViewName(event.target.value)} placeholder="View name" />
              <Button size="sm" variant="secondary" disabled={!operatorId || !savedViewName.trim() || savingView}>
                <Save size={14} /> Save view
              </Button>
            </form>
          </div>
        </div>
        {!operatorId && <p className="mt-2 text-xs text-muted">Select a team member in the top bar to save personal views and attribute changes.</p>}
      </Card>

      {notice && <div className="mb-4 rounded-md border border-success/30 bg-success-background p-3 text-sm text-success" role="status">{notice}</div>}
      {error && <div className="mb-4 rounded-md border border-danger/30 bg-danger-background p-3 text-sm text-danger" role="alert">{error}</div>}
      {view === "table" && !loading && (
        <Card className="mb-4 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div><h2 className="font-semibold">Bulk actions</h2><p className="text-xs text-muted">{selectedLeadIds.length} lead(s) selected from the current result page</p></div>
            <Button size="sm" variant="secondary" disabled={!selectedLeads.length} onClick={exportSelected}>Export selected CSV</Button>
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            <section className="rounded-md border border-line p-3">
              <h3 className="mb-2 text-sm font-semibold">Assign selected leads</h3>
              <div className="flex flex-wrap gap-2">
                <select className="form-input min-w-44 flex-1" value={bulkAssigneeId} onChange={(event) => setBulkAssigneeId(event.target.value)}>
                  <option value="">Select team member</option>
                  {users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
                </select>
                <select className="form-input min-w-36" value={bulkRole} onChange={(event) => setBulkRole(event.target.value)}>
                  <option value="contributor">Contributor</option><option value="lead engineer">Lead engineer</option>
                  <option value="estimator">Estimator</option><option value="sales">Sales</option>
                  <option value="support">Support</option><option value="project manager">Project manager</option>
                </select>
                <Button disabled={!selectedLeads.length || !bulkAssigneeId || bulkWorking} onClick={() => void bulkAssign()}>Assign</Button>
              </div>
              <p className="mt-2 text-xs text-muted">The selected person is added to each lead. Existing assignees are retained.</p>
            </section>
            <section className="rounded-md border border-line p-3">
              <h3 className="mb-2 text-sm font-semibold">Change selected stages</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                <select className="form-input" value={bulkStageKey} onChange={(event) => setBulkStageKey(event.target.value)}>
                  <option value="">Select destination stage</option>
                  {configuration?.stages.map((stage) => <option key={stage.id} value={stage.key}>{stage.label}</option>)}
                </select>
                <input className="form-input" value={bulkStageReason} onChange={(event) => setBulkStageReason(event.target.value)} placeholder="Reason (optional)" />
                {bulkStageKey === "stuck" && <>
                  <input className="form-input" value={bulkStuckReason} onChange={(event) => setBulkStuckReason(event.target.value)} placeholder="Stuck reason" />
                  <select className="form-input" value={bulkStuckOwnerId} onChange={(event) => setBulkStuckOwnerId(event.target.value)}>
                    <option value="">Select stuck owner</option>
                    {users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
                  </select>
                </>}
                {bulkStageKey === "lost" && <select className="form-input" value={bulkLostReasonId} onChange={(event) => setBulkLostReasonId(event.target.value)}>
                  <option value="">Select lost reason</option>
                  {configuration?.lostReasons.map((reason) => <option key={reason.id} value={reason.id}>{reason.label}</option>)}
                </select>}
              </div>
              <div className="mt-2 flex justify-end"><Button disabled={!selectedLeads.length || !bulkStageKey || bulkWorking} onClick={() => void bulkChangeStage()}>Apply stage change</Button></div>
              <p className="mt-2 text-xs text-muted">Each lead is checked against the normal server-side stage gates. Failed records remain unchanged.</p>
            </section>
          </div>
        </Card>
      )}

      {loading ? (
        <Card className="p-8 text-center text-sm text-muted">Loading lead records…</Card>
      ) : leads.length === 0 ? (
        <Card className="p-10 text-center">
          <Workflow className="mx-auto mb-3 text-muted" size={30} />
          <h2 className="font-heading text-lg font-semibold">No lead records found</h2>
          <p className="mt-1 text-sm text-muted">Adjust the filters or add the first lead for this workspace.</p>
          <Button className="mt-4" onClick={() => setShowCreate(true)}><Plus size={15} /> Add lead</Button>
        </Card>
      ) : (
        <>
          {view === "table" && (
            <Card className="overflow-hidden">
              <div className="table-scroll">
                <table className="data-table">
                  <thead><tr><th><input aria-label="Select all visible leads" type="checkbox" checked={leads.length > 0 && leads.every((item) => selectedLeadIds.includes(item.id))} onChange={(event) => toggleAllVisible(event.target.checked)} /></th><th>Lead</th><th>Client</th><th>Type</th><th>Assignees</th><th>Stage</th><th>Due date</th><th>Completeness</th></tr></thead>
                  <tbody>
                    {leads.map((lead) => (
                      <tr key={lead.id}>
                        <td><input aria-label={`Select ${lead.name}`} type="checkbox" checked={selectedLeadIds.includes(lead.id)} onChange={(event) => toggleLeadSelection(lead.id, event.target.checked)} /></td>
                        <td><Link className="table-link" href={`/leads/${lead.id}`}>{lead.name}</Link><div className="text-xs text-muted">{lead.leadNo}</div></td>
                        <td>{lead.client?.name ?? <span className="italic text-muted">Missing client</span>}</td>
                        <td>{lead.type?.label ?? "—"}</td>
                        <td>{lead.assignees.map((item) => item.user.name).join(", ") || <span className="italic text-muted">Unassigned</span>}</td>
                        <td><StageChip stage={lead.stage} /></td>
                        <td>{displayDate(lead.dueDate)}</td>
                        <td><div className="flex min-w-28 items-center gap-2"><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-background"><div className="h-full rounded-full bg-accent" style={{ width: `${lead.completeness.percent}%` }} /></div><span className="text-xs tabular-nums text-muted">{lead.completeness.percent}%</span></div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {view === "kanban" && (
            <div className="kanban-scroll">
              <div className="kanban-grid" style={{ gridTemplateColumns: `repeat(${configuration?.stages.length ?? 8}, minmax(250px, 1fr))` }}>
                {configuration?.stages.map((stage) => {
                  const items = leads.filter((lead) => lead.stage.key === stage.key);
                  return (
                    <section className="kanban-column" key={stage.id} aria-label={stage.label}>
                      <div className="mb-3 flex items-center justify-between"><h2 className="font-heading font-semibold">{stage.label}</h2><span className="rounded-full bg-background px-2 py-0.5 text-xs text-muted">{items.length}</span></div>
                      <div className="space-y-2">
                        {items.map((lead) => (
                          <Link className="lead-card" href={`/leads/${lead.id}`} key={lead.id}>
                            <div className="mb-2 flex items-center justify-between gap-2"><span className="text-[11px] text-muted">{lead.leadNo}</span><span className="rounded-full bg-accent-background px-2 py-0.5 text-[11px] text-accent">{lead.type?.label ?? "No type"}</span></div>
                            <div className="font-semibold text-ink">{lead.name}</div>
                            <div className="mt-1 text-xs text-muted">{lead.client?.name ?? "Missing client"}</div>
                            <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted"><span>{lead.assignees.map((item) => item.user.name).join(", ") || "Unassigned"}</span><span>{lead.completeness.percent}%</span></div>
                          </Link>
                        ))}
                        {!items.length && <div className="rounded-md border border-dashed border-line p-4 text-center text-xs text-muted">No leads in this stage</div>}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
          )}

          {view === "calendar" && (
            <Card className="p-4">
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="font-heading text-lg font-semibold">{calendarMonth.toLocaleDateString("en-PH", { month: "long", year: "numeric" })}</h2>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" aria-label="Previous month" onClick={() => setCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1))}><ChevronLeft size={15} /></Button>
                  <Button size="sm" variant="secondary" aria-label="Next month" onClick={() => setCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1))}><ChevronRight size={15} /></Button>
                </div>
              </div>
              <div className="grid grid-cols-7 gap-2 text-center text-xs font-semibold text-muted">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <div key={day} className="py-2">{day}</div>)}</div>
              <div className="grid grid-cols-7 gap-2">
                {calendarDays.map((day) => {
                  const key = dateKey(day);
                  const dayLeads = dueLeadsByDate.get(key) ?? [];
                  const inMonth = day.getMonth() === calendarMonth.getMonth();
                  return <div className={inMonth ? "min-h-28 rounded-md border border-line p-2" : "min-h-28 rounded-md border border-line bg-background p-2 text-muted"} key={key}>
                    <div className="mb-2 text-xs font-semibold">{day.getDate()}</div>
                    <div className="space-y-1">
                      {dayLeads.slice(0, 3).map((item) => <Link className="block truncate rounded bg-accent-background px-1.5 py-1 text-[11px] text-accent" href={`/leads/${item.id}`} key={item.id}>{item.name}</Link>)}
                      {dayLeads.length > 3 && <span className="text-[10px] text-muted">+{dayLeads.length - 3} more</span>}
                    </div>
                  </div>;
                })}
              </div>
            </Card>
          )}

          {view === "timeline" && (
            <Card className="p-4">
              <h2 className="mb-4 font-heading text-lg font-semibold">Lead timeline</h2>
              <div className="space-y-4">
                {leads.map((item) => {
                  const start = item.timelineStart ? new Date(item.timelineStart).getTime() : null;
                  const end = item.timelineEnd ? new Date(item.timelineEnd).getTime() : start;
                  const range = timelineBounds ? timelineBounds.maximum - timelineBounds.minimum : 1;
                  const left = start !== null && timelineBounds ? Math.max(0, Math.min(100, ((start - timelineBounds.minimum) / range) * 100)) : 0;
                  const width = start !== null && end !== null && timelineBounds ? Math.max(2, Math.min(100 - left, ((Math.max(end, start + 86400000) - start) / range) * 100)) : 0;
                  return <div className="timeline-row" key={item.id}>
                    <div className="min-w-52">
                      <Link className="table-link" href={`/leads/${item.id}`}>{item.name}</Link>
                      <div className="text-xs text-muted">{item.client?.name ?? "Missing client"}</div>
                    </div>
                    <div className="flex-1">
                      {start !== null && end !== null ? <div className="relative h-3 rounded-full bg-background">
                        <div className="absolute inset-y-0 rounded-full bg-accent" style={{ left: `${left}%`, width: `${width}%` }} title={`${displayDate(item.timelineStart)} – ${displayDate(item.timelineEnd)}`} />
                      </div> : <span className="text-xs italic text-muted">Timeline dates not set</span>}
                    </div>
                    <div className="min-w-40 text-right text-xs text-muted">{displayDate(item.timelineStart)} – {displayDate(item.timelineEnd)}</div>
                  </div>;
                })}
              </div>
            </Card>
          )}
        </>
      )}

      {showCreate && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowCreate(false); }}>
          <section aria-labelledby="create-lead-title" aria-modal="true" className="modal-panel" role="dialog">
            <div className="mb-4 flex items-start justify-between">
              <div><h2 className="font-heading text-xl font-semibold" id="create-lead-title">Add lead</h2><p className="mt-1 text-sm text-muted">Create a lead with its client, type, source and first assignee.</p></div>
              <button aria-label="Close" className="icon-button" onClick={() => setShowCreate(false)} type="button"><X size={18} /></button>
            </div>
            {duplicates.length > 0 && pendingCreate && (
              <div className="mb-4 rounded-md border border-warning/40 bg-warning-background p-3" role="alert">
                <p className="text-sm font-semibold text-ink">Similar leads were found</p>
                <p className="mt-1 text-xs text-muted">Open an existing lead or continue creating this one.</p>
                <div className="mt-2 space-y-2">
                  {duplicates.map((duplicate) => (
                    <div className="flex items-center justify-between gap-2 rounded-md bg-panel p-2" key={duplicate.id}>
                      <div><Link className="table-link" href={`/leads/${duplicate.id}`}>{duplicate.name}</Link><div className="text-xs text-muted">{duplicate.leadNo} · {duplicate.stage} · {duplicate.similarityPercent}% match</div></div>
                      <ArrowRight size={15} />
                    </div>
                  ))}
                </div>
                <Button className="mt-3" size="sm" onClick={() => void createLead(pendingCreate)}>Create anyway</Button>
              </div>
            )}
            <form className="space-y-3" onSubmit={submitLead}>
              <label><span className="field-label">Lead name *</span><input autoFocus className="form-input" maxLength={240} required value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} /></label>
              <label><span className="field-label">Client *</span><select className="form-input" required value={form.clientId} onChange={(event) => setForm((current) => ({ ...current, clientId: event.target.value, contactId: "", siteId: "" }))}><option value="">Select client</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select></label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label><span className="field-label">Lead type *</span><select className="form-input" required value={form.typeKey} onChange={(event) => setForm((current) => ({ ...current, typeKey: event.target.value }))}>{configuration?.leadTypes.map((type) => <option key={type.id} value={type.key}>{type.label}</option>)}</select></label>
                <label><span className="field-label">Lead source *</span><select className="form-input" required value={form.sourceKey} onChange={(event) => setForm((current) => ({ ...current, sourceKey: event.target.value }))}>{configuration?.leadSources.map((source) => <option key={source.id} value={source.key}>{source.label}</option>)}</select></label>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label><span className="field-label">First assignee *</span><select className="form-input" required value={form.assigneeId} onChange={(event) => setForm((current) => ({ ...current, assigneeId: event.target.value }))}><option value="">Select team member</option>{users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</select></label>
                <label><span className="field-label">Role on lead</span><select className="form-input" value={form.roleOnLead} onChange={(event) => setForm((current) => ({ ...current, roleOnLead: event.target.value }))}><option value="lead engineer">Lead engineer</option><option value="estimator">Estimator</option><option value="sales">Sales</option><option value="support">Support</option><option value="project manager">Project manager</option></select></label>
              </div>
              <label><span className="field-label">Design objectives{isRequired("designObjectives") ? " *" : ""}</span><textarea className="form-input min-h-20" required={isRequired("designObjectives")} value={form.designObjectives} onChange={(event) => setForm((current) => ({ ...current, designObjectives: event.target.value }))} /></label>
              <label><span className="field-label">Description{isRequired("description") ? " *" : ""}</span><textarea className="form-input min-h-16" required={isRequired("description")} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} /></label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label><span className="field-label">Scope in{isRequired("scopeIn") ? " *" : ""}</span><textarea className="form-input min-h-16" required={isRequired("scopeIn")} value={form.scopeIn} onChange={(event) => setForm((current) => ({ ...current, scopeIn: event.target.value }))} /></label>
                <label><span className="field-label">Scope out{isRequired("scopeOut") ? " *" : ""}</span><textarea className="form-input min-h-16" required={isRequired("scopeOut")} value={form.scopeOut} onChange={(event) => setForm((current) => ({ ...current, scopeOut: event.target.value }))} /></label>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label><span className="field-label">Client contact{isRequired("contactId") ? " *" : ""}</span><select className="form-input" required={isRequired("contactId")} value={form.contactId} onChange={(event) => setForm((current) => ({ ...current, contactId: event.target.value }))}><option value="">No contact selected</option>{clientOptions.contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.name}</option>)}</select></label>
                <label><span className="field-label">Client site{isRequired("siteId") ? " *" : ""}</span><select className="form-input" required={isRequired("siteId")} value={form.siteId} onChange={(event) => setForm((current) => ({ ...current, siteId: event.target.value }))}><option value="">Select site</option>{clientOptions.sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}</select></label>
              </div>
              <label><span className="field-label">Applicable standards{isRequired("standards") ? " *" : ""}</span><textarea className="form-input min-h-16" required={isRequired("standards")} value={form.standards} onChange={(event) => setForm((current) => ({ ...current, standards: event.target.value }))} /></label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <label><span className="field-label">Due date{isRequired("dueDate") ? " *" : ""}</span><input className="form-input" required={isRequired("dueDate")} type="date" value={form.dueDate} onChange={(event) => setForm((current) => ({ ...current, dueDate: event.target.value }))} /></label>
                <label><span className="field-label">Timeline start{isRequired("timelineStart") ? " *" : ""}</span><input className="form-input" required={isRequired("timelineStart")} type="date" value={form.timelineStart} onChange={(event) => setForm((current) => ({ ...current, timelineStart: event.target.value }))} /></label>
                <label><span className="field-label">Timeline end{isRequired("timelineEnd") ? " *" : ""}</span><input className="form-input" required={isRequired("timelineEnd")} type="date" value={form.timelineEnd} onChange={(event) => setForm((current) => ({ ...current, timelineEnd: event.target.value }))} /></label>
                <label><span className="field-label">Priority{isRequired("priority") ? " *" : ""}</span><select className="form-input" required={isRequired("priority")} value={form.priority} onChange={(event) => setForm((current) => ({ ...current, priority: event.target.value }))}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
              </div>
              {formError && <p className="text-sm text-danger" role="alert">{formError}</p>}
              <div className="flex justify-end gap-2 border-t border-line pt-3">
                <Button onClick={() => setShowCreate(false)} type="button" variant="secondary">Cancel</Button>
                <Button disabled={!users.length || !clients.length} type="submit"><Plus size={15} /> Create lead</Button>
              </div>
            </form>
          </section>
        </div>
      )}
    </AppShell>
  );
}
