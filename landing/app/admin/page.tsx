"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "../../lib/supabase/client";
import { platformFetch } from "../../lib/backendAuth";

type Overview = {
  health?: { status?: string; automatic_calling?: string; demo_calls?: string };
  queue?: { size?: number; oldest_wait_seconds?: number | null };
  breaker?: { open?: boolean };
  tenants?: { id: string; name: string; plan: string | null; users: number; leads: number; calls: number; last_active: string | null }[];
  demo?: { requests_today: number; calls_triggered_today: number };
  settings?: Record<string, { active?: boolean; start?: string; end?: string }>;
};

export default function LandingAdminPage() {
  const router = useRouter();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hours, setHours] = useState({ start: "09:00", end: "20:00" });
  const [email, setEmail] = useState<string | null>(null);

  async function load() {
    setError(null);
    try {
      const supabase = createClient();
      const { data: session } = await supabase.auth.getUser();
      setEmail(session.user?.email || null);
      const body = await platformFetch("/v1/platform/overview");
      setData(body);
      setHours({
        start: body.settings?.calling_window?.start || "09:00",
        end: body.settings?.calling_window?.end || "20:00",
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not load platform overview");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function saveWindow() {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await platformFetch("/v1/platform/settings/calling_window", {
        method: "PUT",
        body: JSON.stringify({ value: { ...data?.settings?.calling_window, ...hours } }),
      });
      setNotice("Calling hours saved.");
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  async function emergency(active: boolean) {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      let confirm: string | undefined;
      if (active) {
        confirm = window.prompt('Type STOP CALLING to pause calling in every workspace.') || "";
        if (confirm !== "STOP CALLING") return;
      } else if (!window.confirm("Clear the emergency stop?")) {
        return;
      }
      await platformFetch("/v1/platform/emergency-stop", {
        method: "POST",
        body: JSON.stringify({ active, confirm, reason: "Landing admin" }),
      });
      setNotice(active ? "Emergency stop is on." : "Emergency stop cleared.");
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not update stop");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace("/admin/login");
  }

  const stopped = Boolean(data?.settings?.emergency_stop?.active);

  return (
    <main className="min-h-screen bg-[var(--bg)] px-4 py-10 md:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--accent)]">cortexflow.in/admin</p>
            <h1 className="mt-2 font-serif text-4xl">Platform control</h1>
            <p className="mt-2 max-w-2xl text-sm text-[var(--fg-muted)]">
              Segregated from the CRM. Never shows lead names, phones, transcripts, or messages. Signed in as {email || "…"}.
            </p>
          </div>
          <div className="flex gap-2">
            <Link href="/" className="btn-secondary !py-2 text-sm">Site</Link>
            <button type="button" className="btn-secondary !py-2 text-sm" onClick={() => void signOut()}>Sign out</button>
          </div>
        </div>

        {error && <p className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {notice && <p className="mt-6 rounded-xl border border-[var(--teal)]/30 bg-[var(--teal-soft)] px-4 py-3 text-sm text-[var(--teal)]">{notice}</p>}

        {!data && !error && <p className="mt-8 text-sm text-[var(--fg-muted)]">Loading overview…</p>}

        {data && (
          <div className="mt-8 space-y-6">
            <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["API", data.health?.status || "unknown"],
                ["Queue", String(data.queue?.size ?? "—")],
                ["Breaker", data.breaker?.open ? "open" : "closed"],
                ["Calling", data.health?.automatic_calling || "disabled"],
              ].map(([label, value]) => (
                <div key={label} className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--fg-muted)]">{label}</p>
                  <p className="mt-2 font-serif text-3xl">{value}</p>
                </div>
              ))}
            </section>

            <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
              <h2 className="text-sm font-semibold">Emergency stop</h2>
              <p className="mt-1 text-sm text-[var(--fg-muted)]">
                {stopped ? "On — campaigns will not dial." : "Off — workspaces follow their own switches."}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {stopped ? (
                  <button type="button" className="btn-secondary" disabled={busy} onClick={() => void emergency(false)}>Clear the stop</button>
                ) : (
                  <button type="button" className="rounded-full border border-red-500/40 px-4 py-2 text-sm font-semibold text-red-600" disabled={busy} onClick={() => void emergency(true)}>
                    Stop all calling
                  </button>
                )}
              </div>
            </section>

            <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
              <h2 className="text-sm font-semibold">Calling window</h2>
              <p className="mt-1 text-sm text-[var(--fg-muted)]">Workspaces cannot widen these hours.</p>
              <div className="mt-4 flex flex-wrap items-end gap-3">
                <label className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--fg-muted)]">Start
                  <input type="time" className="input-field mt-1" value={hours.start} onChange={(e) => setHours({ ...hours, start: e.target.value })} />
                </label>
                <label className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--fg-muted)]">End
                  <input type="time" className="input-field mt-1" value={hours.end} onChange={(e) => setHours({ ...hours, end: e.target.value })} />
                </label>
                <button type="button" className="btn-primary" disabled={busy} onClick={() => void saveWindow()}>{busy ? "Saving…" : "Save hours"}</button>
              </div>
            </section>

            <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
              <h2 className="text-sm font-semibold">Demo usage (today)</h2>
              <p className="mt-2 text-sm text-[var(--fg-muted)]">
                Requests: {data.demo?.requests_today ?? 0} · Calls triggered: {data.demo?.calls_triggered_today ?? 0}
              </p>
            </section>

            <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
              <h2 className="text-sm font-semibold">Tenants</h2>
              <p className="mt-1 text-sm text-[var(--fg-muted)]">Counts only — no lead content.</p>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-[11px] uppercase tracking-wider text-[var(--fg-muted)]">
                    <tr>
                      <th className="py-2 pr-3">Workspace</th>
                      <th className="py-2 pr-3">Plan</th>
                      <th className="py-2 pr-3">Users</th>
                      <th className="py-2 pr-3">Leads</th>
                      <th className="py-2 pr-3">Calls</th>
                      <th className="py-2">Last active</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.tenants || []).map((t) => (
                      <tr key={t.id} className="border-t border-[var(--border)]">
                        <td className="py-2.5 pr-3 font-medium">{t.name || t.id.slice(0, 8)}</td>
                        <td className="py-2.5 pr-3">{t.plan || "—"}</td>
                        <td className="py-2.5 pr-3">{t.users}</td>
                        <td className="py-2.5 pr-3">{t.leads}</td>
                        <td className="py-2.5 pr-3">{t.calls}</td>
                        <td className="py-2.5">{t.last_active ? new Date(t.last_active).toLocaleString("en-IN") : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {(data.tenants || []).length === 0 && <p className="mt-3 text-sm text-[var(--fg-muted)]">No tenants returned.</p>}
              </div>
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
