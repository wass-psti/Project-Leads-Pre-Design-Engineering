"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api";

type Photo = { id: string; originalName: string; mimeType: string; sizeBytes: number; checksum: string; status: string; scannedAt: string };

export function SiteVisitPhotos({ endpoint }: { endpoint: string }) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [links, setLinks] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    void apiFetch<Photo[]>(endpoint).then((value) => { if (active) setPhotos(value); })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Could not load photos."); });
    return () => { active = false; };
  }, [endpoint]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const body = new FormData();
      body.append("photo", file);
      const saved = await apiFetch<Photo>(endpoint, { method: "POST", body });
      setPhotos((current) => [...current.filter((item) => item.id !== saved.id), saved]);
      form.reset();
      setFile(null);
      setNotice("Photo uploaded and scanned.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not upload photo.");
    } finally {
      setBusy(false);
    }
  }

  async function getLink(id: string) {
    setError("");
    try {
      const result = await apiFetch<{ url: string; expiresInSeconds: number }>(endpoint + "/" + id + "/download");
      setLinks((current) => ({ ...current, [id]: result.url }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not prepare photo download.");
    }
  }

  return <section aria-label="Uploaded site visit photos" className="mt-3 border-t border-line pt-3">
    <h4 className="font-medium">Uploaded photographs</h4>
    <p className="text-xs text-muted">JPEG, PNG or WebP up to 5 MB. Files are scanned before storage.</p>
    <form aria-label="Upload site visit photo" className="my-2 flex flex-wrap items-center gap-2" onSubmit={upload}>
      <label className="min-w-0"><span className="field-label">Choose photo</span><input className="max-w-full text-sm" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => setFile(event.target.files?.[0] ?? null)} required/></label>
      <Button type="submit" size="sm" disabled={busy || !file}>{busy ? "Uploading…" : "Upload photo"}</Button>
    </form>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    {notice && <p role="status" className="text-sm text-success">{notice}</p>}
    {photos.length === 0 && <p className="text-xs text-muted">No uploaded photographs.</p>}
    <ul className="space-y-2">{photos.map((photo) => <li key={photo.id} className="flex flex-wrap items-center gap-2 rounded-md border border-line p-2">
      <div className="min-w-0 flex-1"><p className="break-all font-medium">{photo.originalName}</p><p className="text-xs text-muted">{photo.sizeBytes.toLocaleString()} bytes · {photo.status === "READY" && photo.scannedAt ? "Scanned" : photo.status}</p></div>
      <Button type="button" size="sm" variant="secondary" onClick={() => void getLink(photo.id)}>Get photo link</Button>
      {links[photo.id] && <a className="table-link" href={links[photo.id]} rel="noreferrer" download>Download {photo.originalName}</a>}
    </li>)}</ul>
  </section>;
}
