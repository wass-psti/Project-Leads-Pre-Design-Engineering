import { AlertCircle, ArrowUpRight, Briefcase, ClipboardList, Wrench } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const summaryCards = [
  { label: "All leads", value: "—", description: "Lead registry connects in Phase 1", icon: Briefcase },
  { label: "Engineering", value: "—", description: "Pre-design workspace connects in Phase 1", icon: Wrench },
  { label: "Quotes sent", value: "—", description: "Quote workflow connects in Phase 2", icon: ClipboardList },
  { label: "Needs attention", value: "—", description: "Operational indicators connect in Phase 1", icon: AlertCircle }
];

export default function HomePage() {
  return (
    <AppShell>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted">Overview</p>
          <h1 className="font-heading text-[26px] font-bold leading-tight text-ink">Project Leads</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Pre-design engineering workspace for lead intake, technical scoping and commercial preparation.
          </p>
        </div>
        <span className="rounded-md border border-line bg-panel px-3 py-2 text-xs font-medium text-muted">
          Native application foundation
        </span>
      </div>

      <section aria-label="Workspace summary" className="kpi-grid mb-6">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          return (
            <Card className="kpi-card" key={card.label}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="kpi-label">{card.label}</div>
                  <div className="kpi-value">{card.value}</div>
                </div>
                <div className="rounded-md bg-accent-background p-2 text-accent">
                  <Icon aria-hidden="true" size={19} strokeWidth={1.8} />
                </div>
              </div>
              <p className="mt-3 text-xs text-muted">{card.description}</p>
            </Card>
          );
        })}
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(280px,0.8fr)]">
        <Card className="content-panel">
          <CardHeader>
            <CardTitle>Lead activity</CardTitle>
            <CardDescription>
              The live lead registry will appear here when Phase 1 lead intake is connected.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex min-h-48 flex-col items-center justify-center rounded-md border border-dashed border-line bg-[#F8FAFC] px-5 text-center">
              <div className="mb-3 rounded-full bg-accent-background p-3 text-accent">
                <ClipboardList aria-hidden="true" size={23} />
              </div>
              <h3 className="font-heading text-lg font-semibold text-ink">No lead records connected</h3>
              <p className="mt-1 max-w-md text-sm text-muted">
                This clean foundation contains no demonstration records. Lead creation, pipeline views and persistent activity are the next functional implementation.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="content-panel">
          <CardHeader>
            <CardTitle>Implementation sequence</CardTitle>
            <CardDescription>The application is being delivered in requirement-aligned modules.</CardDescription>
          </CardHeader>
          <CardContent>
            <ol className="space-y-4">
              <li className="flex gap-3">
                <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-success/10 text-success">
                  <ArrowUpRight size={15} />
                </span>
                <div>
                  <div className="text-sm font-semibold text-ink">Foundation and data layer</div>
                  <p className="text-xs text-muted">Repository, schema, seed data and CI.</p>
                </div>
              </li>
              <li className="flex gap-3">
                <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border border-line text-muted">
                  <span className="text-xs font-semibold">2</span>
                </span>
                <div>
                  <div className="text-sm font-semibold text-ink">Leads and engineering</div>
                  <p className="text-xs text-muted">Clients, pipeline, assignments, engineering registers and BOQ.</p>
                </div>
              </li>
              <li className="flex gap-3">
                <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border border-line text-muted">
                  <span className="text-xs font-semibold">3</span>
                </span>
                <div>
                  <div className="text-sm font-semibold text-ink">Commercial and handover</div>
                  <p className="text-xs text-muted">Quotes, supplier RFQs, documents and project handover.</p>
                </div>
              </li>
            </ol>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
