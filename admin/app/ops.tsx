"use client";

import { useEffect, useState } from "react";
import { platformFetch } from "../lib/backendAuth";

type NumberRow = { id: string; e164: string; provider: string; status: string; tenant_id: string | null; daily_cap: number | null };
type Report = { id: string; category: string; description: string; created_at: string };
type Flag = { reason: string; n: number };

export function OperatorOps({ busy, onError, onNotice }: { busy: boolean; onError: (m: string) => void; onNotice: (m: string) => void }) {
  const [numbers, setNumbers] = useState<NumberRow[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [flags, setFlags] = useState<Flag[]>([]);
  const [e164, setE164] = useState("");
  const [banner, setBanner] = useState({ title: "", body: "", severity: "info" });

  async function load() {
    const [n, s, f, settings] = await Promise.all([
      platformFetch("/v1/platform/numbers"),
      platformFetch("/v1/platform/support"),
      platformFetch("/v1/platform/flags"),
      platformFetch("/v1/platform/settings"),
    ]);
    setNumbers(n.numbers || []);
    setReports(s.reports || []);
    setFlags(f.counts || []);
    const a = settings.settings?.announcement || {};
    setBanner({ title: a.title || "", body: a.body || "", severity: a.severity || "info" });
  }

  useEffect(() => {
    void load().catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load operations"));
  }, [onError]);

  async function addNumber() {
    try {
      await platformFetch("/v1/platform/numbers", { method: "POST", body: JSON.stringify({ e164 }) });
      setE164("");
      onNotice("Number saved. Buying numbers stays manual.");
      await load();
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Could not save number");
    }
  }

  async function saveBanner() {
    try {
      await platformFetch("/v1/platform/settings/announcement", {
        method: "PUT",
        body: JSON.stringify({ value: banner }),
      });
      onNotice("Announcement saved.");
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Could not save announcement");
    }
  }

  return (
    <div className="mt-6 space-y-4">
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
        <h2 className="text-sm font-semibold">Announcement</h2>
        <p className="mt-1 text-sm text-[var(--fg-muted)]">Shown inside every signed-in workspace. Leave the title empty to hide it.</p>
        <div className="mt-3 grid gap-2">
          <input className="input-field" placeholder="Title" value={banner.title} onChange={(e) => setBanner({ ...banner, title: e.target.value })} />
          <input className="input-field" placeholder="Body" value={banner.body} onChange={(e) => setBanner({ ...banner, body: e.target.value })} />
          <select className="input-field !w-auto" value={banner.severity} onChange={(e) => setBanner({ ...banner, severity: e.target.value })}>
            <option value="info">info</option>
            <option value="warning">warning</option>
          </select>
          <button type="button" className="btn-primary w-fit" disabled={busy} onClick={() => void saveBanner()}>Save announcement</button>
        </div>
      </section>
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
        <h2 className="text-sm font-semibold">Numbers</h2>
        <p className="mt-1 text-sm text-[var(--fg-muted)]">Type a number you already have. Nothing is purchased from here.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input className="input-field max-w-xs" placeholder="+9198xxxxxxx" value={e164} onChange={(e) => setE164(e.target.value)} />
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void addNumber()}>Add</button>
        </div>
        <ul className="mt-3 space-y-1 text-sm">
          {numbers.map((n) => <li key={n.id}>{n.e164} · {n.status} · {n.provider}</li>)}
          {numbers.length === 0 && <li className="text-[var(--fg-muted)]">No numbers yet. Shared default comes from the environment.</li>}
        </ul>
      </section>
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
        <h2 className="text-sm font-semibold">Flagged calls</h2>
        <ul className="mt-2 text-sm text-[var(--fg-muted)]">
          {flags.map((f) => <li key={f.reason}>{f.reason}: {f.n}</li>)}
          {flags.length === 0 && <li>No flags.</li>}
        </ul>
      </section>
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
        <h2 className="text-sm font-semibold">Support inbox</h2>
        <ul className="mt-2 space-y-2 text-sm">
          {reports.map((r) => (
            <li key={r.id} className="border-t border-[var(--border)] pt-2">
              <p className="font-semibold">{r.category} · {new Date(r.created_at).toLocaleString("en-IN")}</p>
              <p className="text-[var(--fg-muted)]">{r.description}</p>
            </li>
          ))}
          {reports.length === 0 && <li className="text-[var(--fg-muted)]">No reports.</li>}
        </ul>
      </section>
    </div>
  );
}
