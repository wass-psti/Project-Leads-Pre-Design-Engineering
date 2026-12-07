"use client";

import { useEffect, useState } from "react";
import { ListChecks, Save, Settings2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { apiFetch } from "@/lib/api";

type LeadType = { id: string; key: string; label: string; sortOrder: number; requiredFields: string[]; defaultChecklist: Array<{ key?: string; label?: string }>; isActive: boolean };
type Stage = { id: string; key: string; label: string; sortOrder: number; color: string; isActive: boolean };
type LostReason = { id: string; key: string; label: string; isActive: boolean };
type Configuration = { leadTypes: LeadType[]; stages: Stage[]; lostReasons: LostReason[] };

export default function LeadSettingsPage() {
  const [config, setConfig] = useState<Configuration | null>(null);
  const [checklists, setChecklists] = useState<Record<string, string>>({});
  const [requiredFields, setRequiredFields] = useState<Record<string, string>>({});
  const [stageLabels, setStageLabels] = useState<Record<string, string>>({});
  const [lostLabels, setLostLabels] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    setError("");
    try {
      const result = await apiFetch<Configuration>("/configuration/lead-intake");
      setConfig(result);
      setChecklists(Object.fromEntries(result.leadTypes.map((type) => [
        type.id,
        type.defaultChecklist.map((item) => item.label ?? "").join("\n")
      ])));
      setRequiredFields(Object.fromEntries(result.leadTypes.map((type) => [type.id, type.requiredFields.join(", ")])));
      setStageLabels(Object.fromEntries(result.stages.map((stage) => [stage.id, stage.label])));
      setLostLabels(Object.fromEntries(result.lostReasons.map((reason) => [reason.id, reason.label])));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't load lead configuration.");
    }
  }

  useEffect(() => { void load(); }, []);

  async function saveLeadType(type: LeadType) {
    setSavingId(type.id);
    setError("");
    setNotice("");
    try {
      const checklist = (checklists[type.id] ?? "").split("\n").map((label) => label.trim()).filter(Boolean).map((label, index) => ({
        key: label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `item-${index + 1}`,
        label
      }));
      const fields = (requiredFields[type.id] ?? "").split(",").map((field) => field.trim()).filter(Boolean);
      await apiFetch(`/lead-types/${type.id}`, {
        method: "PATCH",
        body: JSON.stringify({ label: type.label, requiredFields: fields, defaultChecklist: checklist })
      });
      setNotice(`${type.label} configuration saved.`);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't save the lead type.");
    } finally {
      setSavingId("");
    }
  }

  async function saveStage(stage: Stage) {
    setSavingId(stage.id);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/stages/${stage.id}`, {
        method: "PATCH",
        body: JSON.stringify({ label: stageLabels[stage.id] ?? stage.label })
      });
      setNotice("Pipeline stage saved.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't save the pipeline stage.");
    } finally {
      setSavingId("");
    }
  }

  async function saveLostReason(reason: LostReason) {
    setSavingId(reason.id);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/lost-reasons/${reason.id}`, {
        method: "PATCH",
        body: JSON.stringify({ label: lostLabels[reason.id] ?? reason.label })
      });
      setNotice("Lost reason saved.");
      await load();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn't save the lost reason.");
    } finally {
      setSavingId("");
    }
  }

  return (
    <AppShell>
      <div className="mb-5">
        <p className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted">Administration</p>
        <h1 className="font-heading text-[26px] font-bold leading-tight text-ink">Lead configuration</h1>
        <p className="mt-1 text-sm text-muted">Maintain lead type defaults, required fields, pipeline stages and lost reasons.</p>
      </div>
      {error && <div className="mb-4 rounded-md border border-danger/30 bg-danger-background p-3 text-sm text-danger" role="alert">{error}</div>}
      {notice && <div className="mb-4 rounded-md border border-success/30 bg-success-background p-3 text-sm text-success" role="status">{notice}</div>}

      <div className="space-y-5">
        <Card className="p-4">
          <div className="mb-4 flex items-center gap-2"><ListChecks size={18} /><h2 className="font-heading text-lg font-semibold">Lead types and default checklists</h2></div>
          <div className="grid gap-4 xl:grid-cols-2">
            {config?.leadTypes.map((type) => (
              <section className="rounded-md border border-line p-3" key={type.id}>
                <div className="mb-2 flex items-center justify-between"><h3 className="font-semibold">{type.label}</h3><span className="text-xs text-muted">{type.key}</span></div>
                <label><span className="field-label">Required fields (comma-separated)</span><input className="form-input" value={requiredFields[type.id] ?? ""} onChange={(event) => setRequiredFields((current) => ({ ...current, [type.id]: event.target.value }))} /><span className="field-help">Supported fields: name, clientId, typeKey, sourceKey, assignees, designObjectives, scopeIn, scopeOut, dueDate, timelineStart, timelineEnd, siteId, contactId, description, standards, priority. These editable settings are enforced at lead intake.</span></label>
                <label className="mt-3 block"><span className="field-label">Default checklist (one item per line)</span><textarea className="form-input min-h-28" value={checklists[type.id] ?? ""} onChange={(event) => setChecklists((current) => ({ ...current, [type.id]: event.target.value }))} /></label>
                <div className="mt-3 flex justify-end"><Button disabled={savingId === type.id} onClick={() => void saveLeadType(type)} size="sm"><Save size={14} /> Save defaults</Button></div>
              </section>
            ))}
          </div>
        </Card>

        <Card className="p-4">
          <div className="mb-4 flex items-center gap-2"><Settings2 size={18} /><h2 className="font-heading text-lg font-semibold">Pipeline stages</h2></div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {config?.stages.map((stage) => (
              <div className="rounded-md border border-line p-3" key={stage.id}>
                <div className="mb-2 flex items-center justify-between"><span className="text-xs text-muted">{stage.key}</span><span className="text-xs text-muted">Order {stage.sortOrder}</span></div>
                <input className="form-input" value={stageLabels[stage.id] ?? stage.label} onChange={(event) => setStageLabels((current) => ({ ...current, [stage.id]: event.target.value }))} />
                <div className="mt-3 flex justify-end"><Button disabled={savingId === stage.id} onClick={() => void saveStage(stage)} size="sm" variant="secondary">Save stage</Button></div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-4">
          <h2 className="mb-4 font-heading text-lg font-semibold">Lost reasons</h2>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {config?.lostReasons.map((reason) => (
              <div className="flex items-center gap-2 rounded-md border border-line p-3" key={reason.id}>
                <div className="min-w-0 flex-1"><div className="text-xs text-muted">{reason.key}</div><input className="form-input mt-1" value={lostLabels[reason.id] ?? reason.label} onChange={(event) => setLostLabels((current) => ({ ...current, [reason.id]: event.target.value }))} /></div>
                <Button disabled={savingId === reason.id} onClick={() => void saveLostReason(reason)} size="sm" variant="secondary">Save</Button>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </AppShell>
  );
}
