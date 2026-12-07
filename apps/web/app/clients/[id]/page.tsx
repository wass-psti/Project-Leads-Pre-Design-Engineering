"use client";
import { DocumentLibrary } from "@/components/document-library";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, Plus, Save } from "lucide-react";
import { useParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { apiFetch } from "@/lib/api";

type Contact = {
  id: string; name: string; roleTitle: string | null; email: string | null;
  phone: string | null; preferredLanguage: string | null; isPrimary: boolean; version: number;
};
type Site = {
  id: string; name: string; address: string; latitude: string | null; longitude: string | null; version: number;
};
type ClientLead = {
  id: string; leadNo: string; name: string; updatedAt: string;
  stage: { key: string; label: string; color: string };
  type: { key: string; label: string } | null;
  source: { key: string; label: string } | null;
  assignees: Array<{ user: { id: string; name: string } }>;
  quotes: Array<{ id: string; quoteNo: string; revision: number; status: string; currencyCode: string; grandTotal: string }>;
  purchaseOrders: Array<{ id: string; poNo: string; poDate: string | null; amount: string; currencyCode: string }>;
};
type ClientDetail = {
  id: string; name: string; industry: string | null; address: string | null; notes: string | null;
  preferredCurrencyCode: string | null; preferredLanguage: string | null; version: number;
  preferredCurrency: { code: string; name: string; minorUnit: number } | null;
  contacts: Contact[]; sites: Site[]; leads: ClientLead[];
  metrics: {
    leadCount: number; quoteCount: number; acceptedQuoteCount: number;
    quoteWinRateCount: number; quoteWinRateValue: number | null;
    quotedValue: string | null; wonValue: string | null;
    quoteValuesByCurrency: Array<{
      currencyCode: string;
      quoteCount: number;
      acceptedQuoteCount: number;
      quotedValue: string;
      wonValue: string;
      quoteWinRateValue: number;
    }>;
    lastInteractionAt: string | null;
  };
};
type ClientOption = { id: string; name: string; version: number };
type ContactForm = { name: string; roleTitle: string; email: string; phone: string; preferredLanguage: string; isPrimary: boolean };
type SiteForm = { name: string; address: string };

const emptyContact: ContactForm = { name: "", roleTitle: "", email: "", phone: "", preferredLanguage: "en-PH", isPrimary: false };
const emptySite: SiteForm = { name: "", address: "" };

function dateLabel(value?: string | null) {
  return value ? new Date(value).toLocaleDateString("en-PH", { day: "2-digit", month: "short", year: "numeric" }) : "Not recorded";
}

export default function ClientDetailPage() {
  const params = useParams<{ id: string }>();
  const clientId = params.id;
  const [client, setClient] = useState<ClientDetail | null>(null);
  const [otherClients, setOtherClients] = useState<ClientOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<"overview" | "contacts" | "sites" | "leads" | "quotes" | "purchase-orders">("overview");
  const [contactForm, setContactForm] = useState<ContactForm>(emptyContact);
  const [siteForm, setSiteForm] = useState<SiteForm>(emptySite);
  const [showContactForm, setShowContactForm] = useState(false);
  const [showSiteForm, setShowSiteForm] = useState(false);
  const [editingContactId, setEditingContactId] = useState("");
  const [editingSiteId, setEditingSiteId] = useState("");
  const [mergeTarget, setMergeTarget] = useState("");
  const [editForm, setEditForm] = useState({ name: "", industry: "", address: "", notes: "", preferredCurrencyCode: "PHP", preferredLanguage: "en-PH" });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [detail, list] = await Promise.all([
        apiFetch<ClientDetail>(`/clients/${clientId}`),
        apiFetch<{ items: ClientOption[] }>("/clients?page=1&pageSize=100")
      ]);
      setClient(detail);
      setOtherClients(list.items.filter((item) => item.id !== clientId));
      setEditForm({
        name: detail.name,
        industry: detail.industry ?? "",
        address: detail.address ?? "",
        notes: detail.notes ?? "",
        preferredCurrencyCode: detail.preferredCurrencyCode ?? "PHP",
        preferredLanguage: detail.preferredLanguage ?? ""
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't load the client record.");
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => { void load(); }, [load]);

  async function saveContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const payload = { ...contactForm, email: contactForm.email.trim() || undefined };
      if (editingContactId) {
        const existing = client?.contacts.find((contact) => contact.id === editingContactId);
        if (!existing) throw new Error("Contact not found. Reload the client record.");
        await apiFetch(`/clients/${clientId}/contacts/${editingContactId}`, {
          method: "PATCH",
          body: JSON.stringify({ ...payload, version: existing.version })
        });
      } else {
        await apiFetch(`/clients/${clientId}/contacts`, { method: "POST", body: JSON.stringify(payload) });
      }
      setContactForm(emptyContact);
      setEditingContactId("");
      setShowContactForm(false);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't save the contact.");
    } finally {
      setSaving(false);
    }
  }

  function editContact(contact: Contact) {
    setEditingContactId(contact.id);
    setContactForm({
      name: contact.name,
      roleTitle: contact.roleTitle ?? "",
      email: contact.email ?? "",
      phone: contact.phone ?? "",
      preferredLanguage: contact.preferredLanguage ?? "",
      isPrimary: contact.isPrimary
    });
    setShowContactForm(true);
  }

  async function archiveContact(contact: Contact) {
    if (!window.confirm(`Archive contact ${contact.name}?`)) return;
    setSaving(true);
    setError("");
    try {
      await apiFetch(`/clients/${clientId}/contacts/${contact.id}`, { method: "DELETE" });
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't archive the contact.");
    } finally {
      setSaving(false);
    }
  }

  async function saveSite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      if (editingSiteId) {
        const existing = client?.sites.find((site) => site.id === editingSiteId);
        if (!existing) throw new Error("Site not found. Reload the client record.");
        await apiFetch(`/clients/${clientId}/sites/${editingSiteId}`, {
          method: "PATCH",
          body: JSON.stringify({ ...siteForm, version: existing.version })
        });
      } else {
        await apiFetch(`/clients/${clientId}/sites`, { method: "POST", body: JSON.stringify(siteForm) });
      }
      setSiteForm(emptySite);
      setEditingSiteId("");
      setShowSiteForm(false);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't save the site.");
    } finally {
      setSaving(false);
    }
  }

  function editSite(site: Site) {
    setEditingSiteId(site.id);
    setSiteForm({ name: site.name, address: site.address });
    setShowSiteForm(true);
  }

  async function archiveSite(site: Site) {
    if (!window.confirm(`Archive site ${site.name}?`)) return;
    setSaving(true);
    setError("");
    try {
      await apiFetch(`/clients/${clientId}/sites/${site.id}`, { method: "DELETE" });
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't archive the site.");
    } finally {
      setSaving(false);
    }
  }

  async function saveClient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client) return;
    setSaving(true);
    setError("");
    try {
      await apiFetch(`/clients/${clientId}`, {
        method: "PATCH",
        body: JSON.stringify({ version: client.version, ...editForm })
      });
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't save the client.");
    } finally {
      setSaving(false);
    }
  }

  async function mergeClient() {
    if (!mergeTarget) return;
    const confirmed = window.confirm("Merge this duplicate client into the selected target? The source client will be archived.");
    if (!confirmed) return;
    setSaving(true);
    setError("");
    try {
      const target = otherClients.find((item) => item.id === mergeTarget);
      if (!target) throw new Error("Select an active target client.");
      await apiFetch(`/clients/${clientId}/merge`, {
        method: "POST",
        body: JSON.stringify({
          targetClientId: mergeTarget,
          sourceVersion: client?.version,
          targetVersion: target.version
        })
      });
      window.location.assign(`/clients/${mergeTarget}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't merge the clients.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <AppShell><Card className="p-8 text-center text-sm text-muted">Loading client…</Card></AppShell>;
  if (!client) return <AppShell><Card className="p-8"><p className="text-sm text-danger">{error || "Client not found."}</p><Link className="table-link mt-3 inline-block" href="/clients">Back to clients</Link></Card></AppShell>;

  const allQuotes = client.leads.flatMap((lead) => lead.quotes.map((quote) => ({ ...quote, leadName: lead.name })));
  const allPurchaseOrders = client.leads.flatMap((lead) => lead.purchaseOrders.map((po) => ({ ...po, leadName: lead.name })));
  const tabs = [
    ["overview", "Overview"],
    ["contacts", `Contacts · ${client.contacts.length}`],
    ["sites", `Sites · ${client.sites.length}`],
    ["leads", `Leads · ${client.leads.length}`],
    ["quotes", `Quotes · ${allQuotes.length}`],
    ["purchase-orders", `Purchase orders · ${allPurchaseOrders.length}`]
  ] as const;

  return (
    <AppShell>
      <Link className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-accent hover:underline" href="/clients"><ArrowLeft size={15} /> Back to clients</Link>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted">Client master</p>
          <h1 className="font-heading text-[26px] font-bold leading-tight text-ink">{client.name}</h1>
          <p className="mt-1 text-sm text-muted">{client.industry ?? "Industry not set"} · {client.address ?? "Address not set"}</p>
        </div>
        <span className="rounded-md border border-line bg-panel px-3 py-2 text-xs font-medium text-muted">{client.preferredCurrency?.code ?? "No preferred currency"}</span>
      </div>

      {error && <div className="mb-4 rounded-md border border-danger/30 bg-danger-background p-3 text-sm text-danger" role="alert">{error}</div>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["Leads", client.metrics.leadCount],
          ["Quotes sent", client.metrics.quoteCount],
          ["Quote win rate", `${client.metrics.quoteWinRateCount}%`],
          ["Win rate by value", client.metrics.quoteWinRateValue === null ? "By currency" : `${client.metrics.quoteWinRateValue}%`]
        ].map(([label, value]) => <Card className="kpi-card" key={label}><div className="kpi-label">{label}</div><div className="kpi-value">{value}</div></Card>)}
      </div>

      <Card className="mt-5 p-4">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Client details">
          {tabs.map(([key, label]) => (
            <button aria-selected={activeTab === key} className={activeTab === key ? "view-tab view-tab-active" : "view-tab"} key={key} onClick={() => setActiveTab(key)} role="tab" type="button">{label}</button>
          ))}
        </div>

        {activeTab === "overview" && (
          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <section>
              <h2 className="mb-3 font-heading text-lg font-semibold">Client information</h2>
              <dl className="detail-list">
                <div><dt>Industry</dt><dd>{client.industry ?? "—"}</dd></div>
                <div><dt>Address</dt><dd>{client.address ?? "—"}</dd></div>
                <div><dt>Preferred currency</dt><dd>{client.preferredCurrency?.name ?? "—"}</dd></div>
                <div><dt>Preferred language</dt><dd>{client.preferredLanguage ?? "—"}</dd></div>
                <div><dt>Last interaction</dt><dd>{dateLabel(client.metrics.lastInteractionAt)}</dd></div>
                <div><dt>Quoted value</dt><dd className="tabular-nums">{client.metrics.quoteValuesByCurrency.map((item) => `${item.currencyCode} ${item.quotedValue}`).join(" · ") || "—"}</dd></div>
                <div><dt>Won value</dt><dd className="tabular-nums">{client.metrics.quoteValuesByCurrency.map((item) => `${item.currencyCode} ${item.wonValue}`).join(" · ") || "—"}</dd></div>
                {client.metrics.quoteValuesByCurrency.length > 0 && (
                  <div className="mt-3 sm:col-span-2">
                    <dt>Quote value by currency</dt>
                    <dd className="mt-2">
                      <div className="table-scroll">
                        <table className="data-table">
                          <thead><tr><th>Currency</th><th>Quotes</th><th>Accepted</th><th>Quoted</th><th>Won</th><th>Win rate</th></tr></thead>
                          <tbody>{client.metrics.quoteValuesByCurrency.map((item) => (
                            <tr key={item.currencyCode}>
                              <td>{item.currencyCode}</td>
                              <td>{item.quoteCount}</td>
                              <td>{item.acceptedQuoteCount}</td>
                              <td className="tabular-nums">{item.quotedValue}</td>
                              <td className="tabular-nums">{item.wonValue}</td>
                              <td>{item.quoteWinRateValue}%</td>
                            </tr>
                          ))}</tbody>
                        </table>
                      </div>
                    </dd>
                  </div>
                )}
              </dl>
              {client.notes && <p className="mt-4 whitespace-pre-wrap text-sm text-muted">{client.notes}</p>}
            </section>
            <section>
              <h2 className="mb-3 font-heading text-lg font-semibold">Edit client</h2>
              <form className="space-y-3" onSubmit={saveClient}>
                <label><span className="field-label">Client name</span><input className="form-input" required value={editForm.name} onChange={(event) => setEditForm((current) => ({ ...current, name: event.target.value }))} /></label>
                <label><span className="field-label">Industry</span><input className="form-input" value={editForm.industry} onChange={(event) => setEditForm((current) => ({ ...current, industry: event.target.value }))} /></label>
                <label><span className="field-label">Address</span><textarea className="form-input min-h-16" value={editForm.address} onChange={(event) => setEditForm((current) => ({ ...current, address: event.target.value }))} /></label>
                <label><span className="field-label">Notes</span><textarea className="form-input min-h-20" value={editForm.notes} onChange={(event) => setEditForm((current) => ({ ...current, notes: event.target.value }))} /></label>
                <label><span className="field-label">Preferred currency</span><select className="form-input" value={editForm.preferredCurrencyCode} onChange={(event) => setEditForm((current) => ({ ...current, preferredCurrencyCode: event.target.value }))}><option value="PHP">PHP</option><option value="USD">USD</option><option value="EUR">EUR</option><option value="SGD">SGD</option><option value="SAR">SAR</option></select></label>
                <label><span className="field-label">Preferred language</span><input className="form-input" maxLength={20} value={editForm.preferredLanguage} onChange={(event) => setEditForm((current) => ({ ...current, preferredLanguage: event.target.value }))} placeholder="en-PH" /></label>
                <Button disabled={saving} type="submit"><Save size={15} /> Save client</Button>
              </form>
              <div className="mt-6 border-t border-line pt-4">
                <h3 className="font-semibold">Merge duplicate client</h3>
                <p className="mt-1 text-xs text-muted">Move leads, contacts and sites into another client. The current client will be archived.</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <select className="form-input min-w-48 flex-1" value={mergeTarget} onChange={(event) => setMergeTarget(event.target.value)}><option value="">Select target client</option>{otherClients.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
                  <Button disabled={!mergeTarget || saving} onClick={() => void mergeClient()} variant="secondary">Merge client</Button>
                </div>
              </div>
            </section>
          </div>
        )}

        {activeTab === "contacts" && (
          <section className="mt-5">
            <div className="mb-3 flex items-center justify-between"><h2 className="font-heading text-lg font-semibold">Contacts</h2><Button size="sm" onClick={() => { setEditingContactId(""); setContactForm(emptyContact); setShowContactForm((value) => !value); }}><Plus size={14} /> Add contact</Button></div>
            {showContactForm && <form className="mb-4 grid gap-3 rounded-md border border-line bg-background p-3 md:grid-cols-2" onSubmit={saveContact}>
              <label><span className="field-label">Name *</span><input className="form-input" required value={contactForm.name} onChange={(event) => setContactForm((current) => ({ ...current, name: event.target.value }))} /></label>
              <label><span className="field-label">Role</span><input className="form-input" value={contactForm.roleTitle} onChange={(event) => setContactForm((current) => ({ ...current, roleTitle: event.target.value }))} /></label>
              <label><span className="field-label">Email</span><input className="form-input" type="email" value={contactForm.email} onChange={(event) => setContactForm((current) => ({ ...current, email: event.target.value }))} /></label>
              <label><span className="field-label">Phone</span><input className="form-input" value={contactForm.phone} onChange={(event) => setContactForm((current) => ({ ...current, phone: event.target.value }))} /></label>
              <label><span className="field-label">Preferred language</span><input className="form-input" value={contactForm.preferredLanguage} onChange={(event) => setContactForm((current) => ({ ...current, preferredLanguage: event.target.value }))} /></label>
              <label className="flex items-center gap-2 text-sm"><input checked={contactForm.isPrimary} onChange={(event) => setContactForm((current) => ({ ...current, isPrimary: event.target.checked }))} type="checkbox" /> Primary contact</label>
              <div className="flex justify-end gap-2 md:col-span-2"><Button onClick={() => { setShowContactForm(false); setEditingContactId(""); setContactForm(emptyContact); }} type="button" variant="secondary">Cancel</Button><Button disabled={saving} type="submit">Save contact</Button></div>
            </form>}
            <div className="table-scroll"><table className="data-table"><thead><tr><th>Name</th><th>Role</th><th>Email</th><th>Phone</th><th>Language</th><th>Actions</th></tr></thead><tbody>{client.contacts.map((contact) => <tr key={contact.id}><td>{contact.name}{contact.isPrimary && <span className="ml-2 rounded-full bg-accent-background px-2 py-0.5 text-[11px] text-accent">Primary</span>}</td><td>{contact.roleTitle ?? "—"}</td><td>{contact.email ?? "—"}</td><td>{contact.phone ?? "—"}</td><td>{contact.preferredLanguage ?? "—"}</td><td><div className="flex gap-2"><Button size="sm" variant="secondary" onClick={() => editContact(contact)}>Edit</Button><Button size="sm" variant="ghost" onClick={() => void archiveContact(contact)} disabled={saving}>Archive</Button></div></td></tr>)}</tbody></table></div>
            {!client.contacts.length && <p className="py-6 text-center text-sm text-muted">No contacts recorded. Add the primary client contact.</p>}
          </section>
        )}

        {activeTab === "sites" && (
          <section className="mt-5">
            <div className="mb-3 flex items-center justify-between"><h2 className="font-heading text-lg font-semibold">Sites</h2><Button size="sm" onClick={() => { setEditingSiteId(""); setSiteForm(emptySite); setShowSiteForm((value) => !value); }}><Plus size={14} /> Add site</Button></div>
            {showSiteForm && <form className="mb-4 grid gap-3 rounded-md border border-line bg-background p-3 md:grid-cols-2" onSubmit={saveSite}>
              <label><span className="field-label">Site name *</span><input className="form-input" required value={siteForm.name} onChange={(event) => setSiteForm((current) => ({ ...current, name: event.target.value }))} /></label>
              <label><span className="field-label">Address *</span><input className="form-input" required value={siteForm.address} onChange={(event) => setSiteForm((current) => ({ ...current, address: event.target.value }))} /></label>
              <div className="flex justify-end gap-2 md:col-span-2"><Button onClick={() => { setShowSiteForm(false); setEditingSiteId(""); setSiteForm(emptySite); }} type="button" variant="secondary">Cancel</Button><Button disabled={saving} type="submit">Save site</Button></div>
            </form>}
            <div className="table-scroll"><table className="data-table"><thead><tr><th>Site</th><th>Address</th><th>Coordinates</th><th>Actions</th></tr></thead><tbody>{client.sites.map((site) => <tr key={site.id}><td>{site.name}</td><td>{site.address}</td><td>{site.latitude && site.longitude ? `${site.latitude}, ${site.longitude}` : "—"}</td><td><div className="flex gap-2"><Button size="sm" variant="secondary" onClick={() => editSite(site)}>Edit</Button><Button size="sm" variant="ghost" onClick={() => void archiveSite(site)} disabled={saving}>Archive</Button></div></td></tr>)}</tbody></table></div>
            {!client.sites.length && <p className="py-6 text-center text-sm text-muted">No sites recorded. Add a client site.</p>}
          </section>
        )}

        {activeTab === "leads" && (
          <section className="mt-5"><h2 className="mb-3 font-heading text-lg font-semibold">Linked leads</h2><div className="table-scroll"><table className="data-table"><thead><tr><th>Lead</th><th>Type</th><th>Stage</th><th>Assignees</th><th>Updated</th></tr></thead><tbody>{client.leads.map((lead) => <tr key={lead.id}><td><Link className="table-link" href={`/leads/${lead.id}`}>{lead.name}</Link><div className="text-xs text-muted">{lead.leadNo}</div></td><td>{lead.type?.label ?? "—"}</td><td>{lead.stage.label}</td><td>{lead.assignees.map((item) => item.user.name).join(", ") || "Unassigned"}</td><td>{dateLabel(lead.updatedAt)}</td></tr>)}</tbody></table></div>{!client.leads.length && <p className="py-6 text-center text-sm text-muted">No leads linked to this client.</p>}</section>
        )}

        {activeTab === "quotes" && (
          <section className="mt-5"><h2 className="mb-3 font-heading text-lg font-semibold">Quotes</h2><div className="table-scroll"><table className="data-table"><thead><tr><th>Quote</th><th>Lead</th><th>Revision</th><th>Status</th><th>Total</th></tr></thead><tbody>{allQuotes.map((quote) => <tr key={quote.id}><td>{quote.quoteNo}</td><td>{quote.leadName}</td><td>R{quote.revision}</td><td>{quote.status}</td><td className="tabular-nums">{quote.grandTotal} {quote.currencyCode}</td></tr>)}</tbody></table></div>{!allQuotes.length && <p className="py-6 text-center text-sm text-muted">No quotations recorded for this client.</p>}</section>
        )}

        {activeTab === "purchase-orders" && (
          <section className="mt-5"><h2 className="mb-3 font-heading text-lg font-semibold">Purchase orders</h2><div className="table-scroll"><table className="data-table"><thead><tr><th>PO number</th><th>Lead</th><th>PO date</th><th>Amount</th></tr></thead><tbody>{allPurchaseOrders.map((po) => <tr key={po.id}><td>{po.poNo}</td><td>{po.leadName}</td><td>{dateLabel(po.poDate)}</td><td className="tabular-nums">{po.amount} {po.currencyCode}</td></tr>)}</tbody></table></div>{!allPurchaseOrders.length && <p className="py-6 text-center text-sm text-muted">No purchase orders recorded for this client.</p>}</section>
        )}
      </Card>
      <div className="mt-4"><DocumentLibrary ownerType="client" ownerId={clientId}/></div>
    </AppShell>
  );
}
