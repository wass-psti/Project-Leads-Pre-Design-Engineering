import Link from "next/link";
import {
  BarChart3,
  Building2,
  ClipboardCheck,
  ClipboardList,
  FileText,
  FolderKanban,
  Home,
  Package,
  Settings,
  Truck,
  Users,
  Workflow
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

type NavigationItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  active?: boolean;
};

const navigationGroups: Array<{ label: string; items: NavigationItem[] }> = [
  {
    label: "Workspace",
    items: [
      { label: "Home", href: "/", icon: Home, active: true },
      { label: "Pipeline", href: "/pipeline", icon: Workflow },
      { label: "All leads", href: "/leads", icon: ClipboardList },
      { label: "Clients", href: "/clients", icon: Building2 }
    ]
  },
  {
    label: "Commercial",
    items: [
      { label: "Product catalog", href: "/catalog", icon: Package },
      { label: "Suppliers", href: "/suppliers", icon: Truck },
      { label: "Supplier RFQs", href: "/rfqs", icon: ClipboardCheck },
      { label: "Quotes", href: "/quotes", icon: FileText }
    ]
  },
  { label: "Delivery", items: [{ label: "Projects", href: "/projects", icon: FolderKanban }] },
  { label: "Insights", items: [{ label: "Dashboards", href: "/dashboards", icon: BarChart3 }] },
  { label: "People", items: [{ label: "Team workload", href: "/workload", icon: Users }] },
  { label: "Administration", items: [{ label: "Settings", href: "/settings", icon: Settings }] }
];

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="app-frame">
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="sidebar-brand">
          <div className="brand-mark" aria-hidden="true">
            <Workflow size={19} strokeWidth={1.8} />
          </div>
          <div>
            <div className="font-heading text-[17px] font-bold leading-tight">Project Leads</div>
            <div className="text-[11px] text-slate-300">Pre-design engineering</div>
          </div>
        </div>

        <nav className="sidebar-nav">
          {navigationGroups.map((group) => (
            <div className="nav-group" key={group.label}>
              <div className="nav-group-label">{group.label}</div>
              {group.items.map((item) => {
                const Icon = item.icon;
                if (item.active) {
                  return (
                    <Link
                      aria-current="page"
                      className="nav-item nav-item-active"
                      href={item.href}
                      key={item.label}
                    >
                      <Icon aria-hidden="true" size={17} strokeWidth={1.8} />
                      <span>{item.label}</span>
                    </Link>
                  );
                }

                return (
                  <span
                    aria-disabled="true"
                    className="nav-item nav-item-disabled"
                    key={item.label}
                    title="Available in a later implementation milestone"
                  >
                    <Icon aria-hidden="true" size={17} strokeWidth={1.8} />
                    <span>{item.label}</span>
                  </span>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>

      <div className="main-frame">
        <header className="topbar">
          <div className="text-sm text-muted">
            Work management <span className="mx-2 text-line">/</span>
            <span className="font-medium text-ink">Project Leads</span>
          </div>
          <span className="rounded-full border border-line bg-panel px-3 py-1 text-xs font-medium text-muted">
            Foundation
          </span>
        </header>
        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
