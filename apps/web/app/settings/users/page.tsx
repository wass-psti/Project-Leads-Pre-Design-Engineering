"use client";

import { useEffect, useState, type FormEvent } from "react";
import { UserPlus, Users } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ApiError, apiFetch } from "@/lib/api";

type User = {
  id: string; name: string; email: string; jobTitle: string | null;
  disciplineTags: string[]; status: string; version: number; role: { key: string; name: string };
};

const roles = [
  { key: "admin", label: "Admin" },
  { key: "sales_estimator", label: "Sales / estimator" },
  { key: "engineer", label: "Engineer" },
  { key: "viewer", label: "Viewer" }
];

export default function TeamDirectoryPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ name: "", email: "", roleKey: "engineer", jobTitle: "", disciplineTags: "" });
  const [replacement, setReplacement] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const directory = await apiFetch<User[]>("/users?includeDeactivated=true");
      setUsers(directory);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't load the team directory.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await apiFetch("/users", {
        method: "POST",
        body: JSON.stringify({
          name: form.name.trim(),
          email: form.email.trim(),
          roleKey: form.roleKey,
          jobTitle: form.jobTitle || undefined,
          disciplineTags: form.disciplineTags.split(",").map((tag) => tag.trim()).filter(Boolean)
        })
      });
      setForm({ name: "", email: "", roleKey: "engineer", jobTitle: "", disciplineTags: "" });
      window.dispatchEvent(new Event("plpde:users-updated"));
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't add the team member.");
    } finally {
      setSaving(false);
    }
  }

  async function deactivate(user: User) {
    setSaving(true);
    setError("");
    try {
      await apiFetch(`/users/${user.id}/deactivate`, {
        method: "POST",
        body: JSON.stringify({ reassignToUserId: replacement[user.id] || undefined })
      });
      window.dispatchEvent(new Event("plpde:users-updated"));
      await load();
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 409) {
        const payload = reason.payload as { openLeads?: Array<{ leadNo: string; name: string }>; openTasks?: Array<{ title: string }> } | null;
        const leadCount = payload?.openLeads?.length ?? 0;
        const taskCount = payload?.openTasks?.length ?? 0;
        setError(`${reason.message} ${leadCount} open lead(s) and ${taskCount} open task(s) need reassignment.`);
      } else {
        setError(reason instanceof Error ? reason.message : "Couldn't deactivate the team member.");
      }
    } finally {
      setSaving(false);
    }
  }

  const activeUsers = users.filter((user) => user.status === "ACTIVE");

  return (
    <AppShell>
      <div className="mb-5">
        <p className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted">Administration</p>
        <h1 className="font-heading text-[26px] font-bold leading-tight text-ink">Team directory</h1>
        <p className="mt-1 text-sm text-muted">Maintain the people available for lead assignment and audit attribution.</p>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(300px,0.8fr)_minmax(0,1.2fr)]">
        <Card className="p-4">
          <div className="mb-4 flex items-center gap-2"><UserPlus size={18} /><h2 className="font-heading text-lg font-semibold">Add team member</h2></div>
          <form className="space-y-3" onSubmit={createUser}>
            <label><span className="field-label">Full name *</span><input className="form-input" required value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} /></label>
            <label><span className="field-label">Work email *</span><input className="form-input" required type="email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} /></label>
            <label><span className="field-label">Role</span><select className="form-input" value={form.roleKey} onChange={(event) => setForm((current) => ({ ...current, roleKey: event.target.value }))}>{roles.map((role) => <option key={role.key} value={role.key}>{role.label}</option>)}</select></label>
            <label><span className="field-label">Job title</span><input className="form-input" value={form.jobTitle} onChange={(event) => setForm((current) => ({ ...current, jobTitle: event.target.value }))} /></label>
            <label><span className="field-label">Discipline tags</span><input className="form-input" value={form.disciplineTags} onChange={(event) => setForm((current) => ({ ...current, disciplineTags: event.target.value }))} placeholder="PLC, SCADA, Instrumentation" /><span className="field-help">Separate tags with commas.</span></label>
            <div className="rounded-md border border-warning/40 bg-warning-background p-3 text-xs text-muted">This creates a team directory record for assignment. It does not create login credentials or change application authentication.</div>
            <Button disabled={saving} type="submit"><UserPlus size={15} /> Add team member</Button>
          </form>
        </Card>

        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-line p-4"><div className="flex items-center gap-2"><Users size={18} /><h2 className="font-heading text-lg font-semibold">Team members</h2></div><span className="text-xs text-muted">{activeUsers.length} active</span></div>
          {loading ? <p className="p-6 text-sm text-muted">Loading directory…</p> : (
            <div className="divide-y divide-line">
              {users.map((user) => (
                <div className="flex flex-wrap items-center justify-between gap-3 p-4" key={user.id}>
                  <div className="min-w-48 flex-1">
                    <div className="font-semibold text-ink">{user.name}</div>
                    <div className="text-xs text-muted">{user.email} · {user.jobTitle ?? user.role.name}</div>
                    <div className="mt-1 flex flex-wrap gap-1">{user.disciplineTags.map((tag) => <span className="rounded-full bg-background px-2 py-0.5 text-[11px] text-muted" key={tag}>{tag}</span>)}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={user.status === "ACTIVE" ? "status-pill status-pill-success" : "status-pill"}>{user.status}</span>
                    {user.status === "ACTIVE" && <div className="flex flex-wrap gap-2">
                      <select aria-label={`Reassign open work for ${user.name}`} className="form-input min-w-40" value={replacement[user.id] ?? ""} onChange={(event) => setReplacement((current) => ({ ...current, [user.id]: event.target.value }))}>
                        <option value="">No reassignment</option>
                        {activeUsers.filter((candidate) => candidate.id !== user.id).map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
                      </select>
                      <Button disabled={saving} onClick={() => void deactivate(user)} size="sm" variant="secondary">Deactivate</Button>
                    </div>}
                  </div>
                </div>
              ))}
              {!users.length && <p className="p-6 text-sm text-muted">No team members yet. Add the first team member to enable lead assignment.</p>}
            </div>
          )}
        </Card>
      </div>
      {error && <div className="mt-4 rounded-md border border-danger/30 bg-danger-background p-3 text-sm text-danger" role="alert">{error}</div>}
    </AppShell>
  );
}
