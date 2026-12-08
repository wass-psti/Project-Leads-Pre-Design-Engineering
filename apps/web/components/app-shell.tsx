"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Bell,
  BookOpen,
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
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { apiFetch } from "@/lib/api";
import { hostedSessionMode } from "@/lib/hosted-session";

type NavigationItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  disabled?: boolean;
};

type DirectoryUser = {
  id: string;
  name: string;
  email: string;
  status: string;
  role: { name: string };
};

const navigationGroups: Array<{ label: string; items: NavigationItem[] }> = [
  {
    label: "Workspace",
    items: [
      { label: "Home", href: "/", icon: Home },
      { label: "Pipeline", href: "/pipeline", icon: Workflow },
      { label: "All leads", href: "/leads", icon: ClipboardList },
      { label: "Clients", href: "/clients", icon: Building2 },
      { label: "Knowledge base", href: "/knowledge", icon: BookOpen }
    ]
  },
  {
    label: "Commercial",
    items: [
      { label: "Product catalog", href: "/catalog", icon: Package },
      { label: "Suppliers", href: "/suppliers", icon: Truck },
      { label: "Supplier RFQs", href: "/rfqs", icon: ClipboardCheck },
      { label: "Quotes", href: "/quotes", icon: FileText, disabled: true }
    ]
  },
  { label: "Delivery", items: [{ label: "Projects", href: "/projects", icon: FolderKanban, disabled: true }] },
  { label: "Insights", items: [{ label: "Dashboards", href: "/dashboards", icon: BarChart3, disabled: true }] },
  {
    label: "People",
    items: [
      { label: "Team directory", href: "/settings/users", icon: Users },
      { label: "Team workload", href: "/workload", icon: Users }
    ]
  },
  { label: "Administration", items: [{ label: "Settings", href: "/settings/lead-types", icon: Settings }] }
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [operatorId, setOperatorId] = useState("");
  const [rfqAvailable,setRfqAvailable]=useState(false);
  const [unread,setUnread]=useState(0);
  useEffect(()=>{let generation=0;function refresh(){const current=++generation;setUnread(0);void apiFetch<{unread:number}>("/collaboration/notifications").then(value=>{if(current===generation)setUnread(value.unread);}).catch(()=>{});}refresh();window.addEventListener("plpde:operator-changed",refresh);window.addEventListener("plpde:notifications-changed",refresh);return()=>{generation++;window.removeEventListener("plpde:operator-changed",refresh);window.removeEventListener("plpde:notifications-changed",refresh);};},[pathname]);

  const refreshUsers = useCallback(async () => {
    try {
      const directory = await apiFetch<DirectoryUser[]>("/users");
      setUsers(directory);
      const savedId = window.localStorage.getItem("plpde.operatorId") ?? "";
      const stillActive = directory.some((user) => user.id === savedId);
      if (savedId && stillActive) {
        setOperatorId(savedId);
      } else if (savedId && !stillActive) {
        setOperatorId("");
        window.localStorage.removeItem("plpde.operatorId");
      }
    } catch {
      setUsers([]);
    }
  }, []);

  useEffect(() => {
    void refreshUsers();
    const handleDirectoryUpdate = () => void refreshUsers();
    window.addEventListener("plpde:users-updated", handleDirectoryUpdate);
    return () => window.removeEventListener("plpde:users-updated", handleDirectoryUpdate);
  }, [refreshUsers]);

  useEffect(()=>{let generation=0;function refresh(){const current=++generation;setRfqAvailable(false);void apiFetch<{commercial:boolean}>("/rfqs/access").then(value=>{if(current===generation)setRfqAvailable(value.commercial);}).catch(()=>{});}refresh();window.addEventListener("plpde:operator-changed",refresh);return()=>{generation++;window.removeEventListener("plpde:operator-changed",refresh);};},[]);

  function changeOperator(nextId: string) {
    setOperatorId(nextId);
    if (nextId) window.localStorage.setItem("plpde.operatorId", nextId);
    else window.localStorage.removeItem("plpde.operatorId");
    window.dispatchEvent(new Event("plpde:operator-changed"));
  }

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
              {group.items.filter(item=>item.href!=="/rfqs"||rfqAvailable).map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
                if (item.disabled) {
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
                }

                return (
                  <Link
                    aria-current={active ? "page" : undefined}
                    className={active ? "nav-item nav-item-active" : "nav-item"}
                    href={item.href}
                    key={item.label}
                  >
                    <Icon aria-hidden="true" size={17} strokeWidth={1.8} />
                    <span>{item.label}</span>
                  </Link>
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
          <Link href="/notifications" className="flex items-center gap-1 text-sm" aria-label={"Notifications, "+unread+" unread"}><Bell size={17}/><span>{unread}</span></Link>
          {!hostedSessionMode&&<label className="operator-select">
            <span>Audit attribution (optional)</span>
            <select
              aria-label="Current operator for audit attribution"
              value={operatorId}
              onChange={(event) => changeOperator(event.target.value)}
            >
              <option value="">Not selected</option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>{user.name} · {user.role.name}</option>
              ))}
            </select>
          </label>}
        </header>
        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
