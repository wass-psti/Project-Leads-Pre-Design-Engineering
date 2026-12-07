"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertCircle, ArrowUpRight, Building2, Briefcase, ClipboardList, Workflow } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { PersonalWorkload } from "@/components/personal-workload";
import { apiFetch } from "@/lib/api";

type Lead = {
  id: string; leadNo: string; name: string; updatedAt: string;
  client: { name: string } | null; stage: { label: string; key: string };
};
type LeadPage = { items: Lead[]; total: number };

export default function HomePage() {
  const [allLeads, setAllLeads] = useState<LeadPage | null>(null);
  const [engineering, setEngineering] = useState(0);
  const [quoted, setQuoted] = useState(0);
  const [stuck, setStuck] = useState(0);
  const [clients, setClients] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    async function load() {
      try {
        const [leads, engineeringLeads, quotedLeads, stuckLeads, clientPage] = await Promise.all([
          apiFetch<LeadPage>("/leads?page=1&pageSize=8"),
          apiFetch<LeadPage>("/leads?stageKey=engineering&pageSize=1"),
          apiFetch<LeadPage>("/leads?stageKey=quoted&pageSize=1"),
          apiFetch<LeadPage>("/leads?stageKey=stuck&pageSize=1"),
          apiFetch<{ total: number }>("/clients?page=1&pageSize=1")
        ]);
        setAllLeads(leads);
        setEngineering(engineeringLeads.total);
        setQuoted(quotedLeads.total);
        setStuck(stuckLeads.total);
        setClients(clientPage.total);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Couldn't load the workspace overview.");
      }
    }
    void load();
  }, []);

  const cards = [
    { label: "All leads", value: allLeads?.total ?? "—", description: "Registered opportunities", icon: Briefcase, href: "/leads" },
    { label: "Engineering", value: engineering, description: "In engineering stage", icon: Workflow, href: "/pipeline" },
    { label: "Quotes sent", value: quoted, description: "In the quoted stage", icon: ClipboardList, href: "/pipeline" },
    { label: "Stuck", value: stuck, description: "Require follow-up", icon: AlertCircle, href: "/pipeline" },
    { label: "Clients", value: clients, description: "Client master records", icon: Building2, href: "/clients" }
  ];

  return (
    <AppShell>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted">Overview</p>
          <h1 className="font-heading text-[26px] font-bold leading-tight text-ink">Project Leads</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">Pre-design engineering workspace for lead intake, technical scoping and commercial preparation.</p>
        </div>
        <Link className="inline-flex items-center gap-2 rounded-md bg-accent px-3 py-2 text-sm font-semibold text-white hover:opacity-90" href="/leads">Open lead registry <ArrowUpRight size={15} /></Link>
      </div>

      <section aria-label="Workspace summary" className="kpi-grid mb-6">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <Link className="block" href={card.href} key={card.label}>
              <Card className="kpi-card h-full transition-colors hover:border-accent/50">
                <div className="flex items-start justify-between gap-3">
                  <div><div className="kpi-label">{card.label}</div><div className="kpi-value">{card.value}</div></div>
                  <div className="rounded-md bg-accent-background p-2 text-accent"><Icon aria-hidden="true" size={19} strokeWidth={1.8} /></div>
                </div>
                <p className="mt-3 text-xs text-muted">{card.description}</p>
              </Card>
            </Link>
          );
        })}
      </section>

      {error && <div className="mb-4 rounded-md border border-danger/30 bg-danger-background p-3 text-sm text-danger" role="alert">{error}</div>}

      <PersonalWorkload/>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(280px,0.8fr)]">
        <Card className="p-4">
          <div className="mb-4 flex items-center justify-between"><div><h2 className="font-heading text-lg font-semibold">Recently updated leads</h2><p className="text-xs text-muted">Latest activity in the lead registry.</p></div><Link className="text-sm font-semibold text-accent hover:underline" href="/leads">View all</Link></div>
          <div className="divide-y divide-line">
            {allLeads?.items.map((lead) => (
              <Link className="flex flex-wrap items-center justify-between gap-3 py-3" href={`/leads/${lead.id}`} key={lead.id}>
                <div><div className="font-semibold text-ink">{lead.name}</div><div className="text-xs text-muted">{lead.leadNo} · {lead.client?.name ?? "Missing client"}</div></div>
                <span className="rounded-full border border-line bg-background px-2.5 py-1 text-xs text-muted">{lead.stage.label}</span>
              </Link>
            ))}
            {allLeads && allLeads.items.length === 0 && <div className="py-8 text-center"><h3 className="font-heading text-lg font-semibold">No lead records yet</h3><p className="mt-1 text-sm text-muted">Add a client and create the first lead to begin the pipeline.</p><Link className="mt-3 inline-block text-sm font-semibold text-accent hover:underline" href="/clients">Open client registry</Link></div>}
            {!allLeads && !error && <p className="py-8 text-center text-sm text-muted">Loading recent leads…</p>}
          </div>
        </Card>

        <Card className="p-4">
          <h2 className="font-heading text-lg font-semibold">Workflow shortcuts</h2>
          <div className="mt-3 space-y-2">
            {[
              { label: "Create a client", description: "Register an organization and its sites.", href: "/clients" },
              { label: "Add a lead", description: "Capture a client opportunity and assign its owner.", href: "/leads" },
              { label: "Review the pipeline", description: "Inspect stage distribution and blocked work.", href: "/pipeline" },
              { label: "Team workload", description: "Review open lead and task assignments.", href: "/workload" },
              { label: "Manage team members", description: "Maintain the directory used for assignment.", href: "/settings/users" },
              { label: "Configure lead types", description: "Edit required fields and default checklists.", href: "/settings/lead-types" }
            ].map((item) => <Link className="block rounded-md border border-line p-3 hover:border-accent/40" href={item.href} key={item.href}><div className="text-sm font-semibold text-ink">{item.label}</div><div className="mt-1 text-xs text-muted">{item.description}</div></Link>)}
          </div>
        </Card>
      </div>
    </AppShell>
  );
}
