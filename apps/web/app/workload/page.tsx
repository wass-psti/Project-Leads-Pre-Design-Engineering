"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Filter, Users } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { apiFetch } from "@/lib/api";

type WorkloadUser = {
  id: string;
  name: string;
  jobTitle: string | null;
  disciplineTags: string[];
  role: { key: string; name: string };
  openLeadCount: number;
  openTaskCount: number;
  openLeads: Array<{ id: string; leadNo: string; name: string; stage: { label: string } }>;
  openTasks: Array<{ id: string; title: string; dueDate: string | null; lead: { id: string; leadNo: string; name: string } }>;
};
type WorkloadResponse = { disciplines: string[]; items: WorkloadUser[] };

export default function WorkloadPage() {
  const [discipline, setDiscipline] = useState("");
  const [workload, setWorkload] = useState<WorkloadResponse>({ disciplines: [], items: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const query = discipline ? `?discipline=${encodeURIComponent(discipline)}` : "";
    void apiFetch<WorkloadResponse>(`/users/workload${query}`)
      .then((result) => { if (active) setWorkload(result); })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Couldn't load team workload."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [discipline]);

  const leadTotal = workload.items.reduce((total, user) => total + user.openLeadCount, 0);
  const taskTotal = workload.items.reduce((total, user) => total + user.openTaskCount, 0);

  return (
    <AppShell>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted">People</p>
          <h1 className="font-heading text-[26px] font-bold leading-tight text-ink">Team workload</h1>
          <p className="mt-1 text-sm text-muted">Review open leads and outstanding tasks by team member.</p>
        </div>
        <label className="min-w-52">
          <span className="field-label"><Filter className="mr-1 inline" size={14} /> Discipline</span>
          <select className="form-input" value={discipline} onChange={(event) => setDiscipline(event.target.value)}>
            <option value="">All disciplines</option>
            {workload.disciplines.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
          </select>
        </label>
      </div>

      {error && <div className="mb-4 rounded-md border border-danger/30 bg-danger-background p-3 text-sm text-danger" role="alert">{error}</div>}

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="kpi-card"><div className="kpi-label">Team members</div><div className="kpi-value">{workload.items.length}</div></Card>
        <Card className="kpi-card"><div className="kpi-label">Open lead assignments</div><div className="kpi-value">{leadTotal}</div></Card>
        <Card className="kpi-card"><div className="kpi-label">Open tasks</div><div className="kpi-value">{taskTotal}</div></Card>
      </div>

      {loading ? (
        <Card className="p-8 text-center text-sm text-muted">Loading team workload…</Card>
      ) : workload.items.length === 0 ? (
        <Card className="p-10 text-center">
          <Users className="mx-auto mb-3 text-muted" size={30} />
          <h2 className="font-heading text-lg font-semibold">No team members match this discipline</h2>
          <p className="mt-1 text-sm text-muted">Choose another discipline or view the full team.</p>
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {workload.items.map((user) => (
            <Card className="p-4" key={user.id}>
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-heading text-lg font-semibold">{user.name}</h2>
                  <p className="text-sm text-muted">{user.jobTitle ?? user.role.name}</p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {user.disciplineTags.map((tag) => <span className="rounded-full bg-background px-2 py-1 text-xs text-muted" key={tag}>{tag}</span>)}
                  </div>
                </div>
                <div className="flex gap-3 text-right text-sm">
                  <div><div className="text-xs text-muted">Open leads</div><div className="text-xl font-semibold tabular-nums">{user.openLeadCount}</div></div>
                  <div><div className="text-xs text-muted">Open tasks</div><div className="text-xl font-semibold tabular-nums">{user.openTaskCount}</div></div>
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <section>
                  <h3 className="mb-2 text-sm font-semibold">Lead assignments</h3>
                  {user.openLeads.length ? <ul className="space-y-2">{user.openLeads.map((item) => (
                    <li key={item.id}><Link className="table-link" href={`/leads/${item.id}`}>{item.leadNo} · {item.name}</Link><div className="text-xs text-muted">{item.stage.label}</div></li>
                  ))}</ul> : <p className="text-xs text-muted">No open lead assignments.</p>}
                </section>
                <section>
                  <h3 className="mb-2 text-sm font-semibold">Outstanding tasks</h3>
                  {user.openTasks.length ? <ul className="space-y-2">{user.openTasks.map((task) => (
                    <li key={task.id}><Link className="table-link" href={`/leads/${task.lead.id}`}>{task.title}</Link><div className="text-xs text-muted">{task.lead.leadNo} · {task.lead.name}</div></li>
                  ))}</ul> : <p className="text-xs text-muted">No outstanding tasks.</p>}
                </section>
              </div>
            </Card>
          ))}
        </div>
      )}
    </AppShell>
  );
}
