"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Building2, Plus, Search, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { apiFetch } from "@/lib/api";

type Client = {
  id: string;
  name: string;
  industry: string | null;
  address: string | null;
  preferredCurrency: { code: string; name: string } | null;
  preferredLanguage: string | null;
  _count: { contacts: number; sites: number; leads: number };
};
type ClientPage = { items: Client[]; page: number; pageSize: number; total: number };
type Duplicate = { id: string; name: string; industry: string | null; similarityPercent: number };
type ClientForm = { name: string; industry: string; address: string; notes: string; preferredCurrencyCode: string; preferredLanguage: string };

const initialForm: ClientForm = {
  name: "",
  industry: "",
  address: "",
  notes: "",
  preferredCurrencyCode: "PHP",
  preferredLanguage: "en-PH"
};

export default function ClientsPage() {
  const [clients, setClients] = useState<Client[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState<ClientForm>(initialForm);
  const [duplicates, setDuplicates] = useState<Duplicate[]>([]);
  const [pendingCreate, setPendingCreate] = useState<ClientForm | null>(null);
  const [formError, setFormError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const result = await apiFetch<ClientPage>(`/clients?page=1&pageSize=100&q=${encodeURIComponent(query)}`);
      setClients(result.items);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't load clients.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function createClient(values: ClientForm) {
    setFormError("");
    try {
      const created = await apiFetch<Client>("/clients", {
        method: "POST",
        body: JSON.stringify({
          name: values.name.trim(),
          industry: values.industry || undefined,
          address: values.address || undefined,
          notes: values.notes || undefined,
          preferredCurrencyCode: values.preferredCurrencyCode || undefined,
          preferredLanguage: values.preferredLanguage || undefined
        })
      });
      setShowCreate(false);
      setForm(initialForm);
      setDuplicates([]);
      setPendingCreate(null);
      await load();
      window.location.assign(`/clients/${created.id}`);
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "Couldn't create the client.");
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    setDuplicates([]);
    try {
      const result = await apiFetch<{ duplicates: Duplicate[] }>("/clients/duplicate-check", {
        method: "POST",
        body: JSON.stringify({ name: form.name })
      });
      if (result.duplicates.length) {
        setDuplicates(result.duplicates);
        setPendingCreate(form);
        return;
      }
      await createClient(form);
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "Couldn't check for duplicate clients.");
    }
  }

  return (
    <AppShell>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted">Client management</p>
          <h1 className="font-heading text-[26px] font-bold leading-tight text-ink">Clients</h1>
          <p className="mt-1 text-sm text-muted">Maintain client organizations, contacts, sites and linked opportunities.</p>
        </div>
        <Button onClick={() => { setShowCreate(true); setFormError(""); setDuplicates([]); setPendingCreate(null); }}>
          <Plus size={16} /> Add client
        </Button>
      </div>

      <Card className="mb-4 p-4">
        <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); void load(); }}>
          <label className="min-w-60 flex-1">
            <span className="field-label">Search clients</span>
            <span className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" size={16} />
              <input className="form-input pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Client name, industry or notes" />
            </span>
          </label>
          <Button type="submit" variant="secondary"><Search size={15} /> Search</Button>
          <span className="ml-auto text-xs text-muted">{clients.length} clients shown</span>
        </form>
      </Card>

      {error && <div className="mb-4 rounded-md border border-danger/30 bg-danger-background p-3 text-sm text-danger" role="alert">{error}</div>}
      {loading ? (
        <Card className="p-8 text-center text-sm text-muted">Loading clients…</Card>
      ) : clients.length === 0 ? (
        <Card className="p-10 text-center">
          <Building2 className="mx-auto mb-3 text-muted" size={30} />
          <h2 className="font-heading text-lg font-semibold">No clients found</h2>
          <p className="mt-1 text-sm text-muted">Add a client to start registering leads and contacts.</p>
          <Button className="mt-4" onClick={() => setShowCreate(true)}><Plus size={15} /> Add client</Button>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Client</th><th>Industry</th><th>Contacts</th><th>Sites</th><th>Leads</th><th>Currency</th><th>Language</th></tr></thead>
              <tbody>
                {clients.map((client) => (
                  <tr key={client.id}>
                    <td><Link className="table-link" href={`/clients/${client.id}`}>{client.name}</Link><div className="text-xs text-muted">{client.address ?? "No address recorded"}</div></td>
                    <td>{client.industry ?? "—"}</td>
                    <td className="tabular-nums">{client._count.contacts}</td>
                    <td className="tabular-nums">{client._count.sites}</td>
                    <td className="tabular-nums">{client._count.leads}</td>
                    <td>{client.preferredCurrency?.code ?? "—"}</td>
                    <td>{client.preferredLanguage ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {showCreate && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowCreate(false); }}>
          <section aria-labelledby="create-client-title" aria-modal="true" className="modal-panel" role="dialog">
            <div className="mb-4 flex items-start justify-between">
              <div><h2 className="font-heading text-xl font-semibold" id="create-client-title">Add client</h2><p className="mt-1 text-sm text-muted">Create a client master record.</p></div>
              <button aria-label="Close" className="icon-button" onClick={() => setShowCreate(false)} type="button"><X size={18} /></button>
            </div>
            {duplicates.length > 0 && pendingCreate && (
              <div className="mb-4 rounded-md border border-warning/40 bg-warning-background p-3" role="alert">
                <p className="text-sm font-semibold text-ink">Similar clients were found</p>
                <p className="mt-1 text-xs text-muted">Open an existing client or continue creating this record.</p>
                <div className="mt-2 space-y-2">
                  {duplicates.map((duplicate) => (
                    <div className="flex items-center justify-between gap-2 rounded-md bg-panel p-2" key={duplicate.id}>
                      <div><Link className="table-link" href={`/clients/${duplicate.id}`}>{duplicate.name}</Link><div className="text-xs text-muted">{duplicate.industry ?? "Industry not set"} · {duplicate.similarityPercent}% match</div></div>
                    </div>
                  ))}
                </div>
                <Button className="mt-3" size="sm" onClick={() => void createClient(pendingCreate)}>Create anyway</Button>
              </div>
            )}
            <form className="space-y-3" onSubmit={submit}>
              <label><span className="field-label">Client name *</span><input autoFocus className="form-input" maxLength={200} required value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} /></label>
              <label><span className="field-label">Industry</span><input className="form-input" value={form.industry} onChange={(event) => setForm((current) => ({ ...current, industry: event.target.value }))} /></label>
              <label><span className="field-label">Address</span><textarea className="form-input min-h-16" value={form.address} onChange={(event) => setForm((current) => ({ ...current, address: event.target.value }))} /></label>
              <label><span className="field-label">Notes</span><textarea className="form-input min-h-20" value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} /></label>
              <label><span className="field-label">Preferred currency</span><select className="form-input" value={form.preferredCurrencyCode} onChange={(event) => setForm((current) => ({ ...current, preferredCurrencyCode: event.target.value }))}><option value="PHP">PHP — Philippine peso</option><option value="USD">USD — US dollar</option><option value="EUR">EUR — Euro</option><option value="SGD">SGD — Singapore dollar</option><option value="SAR">SAR — Saudi riyal</option></select></label>
              <label><span className="field-label">Preferred language</span><input className="form-input" maxLength={20} value={form.preferredLanguage} onChange={(event) => setForm((current) => ({ ...current, preferredLanguage: event.target.value }))} placeholder="en-PH" /></label>
              {formError && <p className="text-sm text-danger" role="alert">{formError}</p>}
              <div className="flex justify-end gap-2 border-t border-line pt-3">
                <Button onClick={() => setShowCreate(false)} type="button" variant="secondary">Cancel</Button>
                <Button type="submit"><Plus size={15} /> Create client</Button>
              </div>
            </form>
          </section>
        </div>
      )}
    </AppShell>
  );
}
