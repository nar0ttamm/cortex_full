"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "../lib/supabase/client";
import { platformFetch } from "../lib/backendAuth";
import { OperatorOps } from "./ops";

type Tenant = {
  id: string;
  name: string;
  plan: string | null;
  status?: string | null;
  trial_ends_at?: string | null;
  users: number;
  leads: number;
  calls: number;
  failed_calls?: number;
  last_active: string | null;
};

type Overview = {
  health?: { status?: string; automatic_calling?: string; demo_calls?: string };
  queue?: { size?: number; oldest_wait_seconds?: number | null };
  breaker?: { open?: boolean };
  tenants?: Tenant[];
  demo?: { requests_today: number; calls_triggered_today: number };
  system?: { database_bytes?: number | null; active_calls?: number; cost_snapshot?: Record<string, number> };
  settings?: Record<string, { active?: boolean; start?: string; end?: string }>;
};

type Activity = { action: string; entity: string | null; at: string };

const PLANS = ["starter", "growth", "enterprise"];
const STATUSES = ["active", "paused", "suspended"];

export default function OperatorHome() {
  const router = useRouter();
  const [tab, setTab] = useState<"overview" | "tenants" | "system" | "ops">("overview");
  const [data, setData] = useState<Overview | null>(null);
  const [events, setEvents] = useState<Activity[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hours, setHours] = useState({ start: "09:00", end: "20:00" });
  const [email, setEmail] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, { plan: string; status: string; trial: string }>>({});

  async function load() {
    setError(null);
    const supabase = createClient();
    const { data: session } = await supabase.auth.getUser();
    setEmail(session.user?.email || null);
    const body = await platformFetch("/v1/platform/overview");
    setData(body);
    setHours({
      start: body.settings?.calling_window?.start || "09:00",
      end: body.settings?.calling_window?.end || "20:00",
    });
    const next: typeof drafts = {};
    for (const t of body.tenants || []) {
      next[t.id] = {
        plan: t.plan || "starter",
        status: t.status || "active",
        trial: t.trial_ends_at ? String(t.trial_ends_at).slice(0, 10) : "",
      };
    }
    setDrafts(next);
    const activity = await platformFetch("/v1/platform/activity").catch(() => ({ events: [] }));
    setEvents(activity.events || []);
  }

  useEffect(() => {
    void load().catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not load"));
  }, []);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await work();
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  }

  async function saveWindow() {
    await run(async () => {
      await platformFetch("/v1/platform/settings/calling_window", {
        method: "PUT",
        body: JSON.stringify({ value: { ...data?.settings?.calling_window, ...hours } }),
      });
      setNotice("Calling hours saved.");
    });
  }

  async function emergency(active: boolean) {
    let confirm: string | undefined;
    if (active) {
      confirm = window.prompt("Type STOP CALLING to pause calling in every workspace.") || "";
      if (confirm !== "STOP CALLING") return;
    } else if (!window.confirm("Clear the emergency stop?")) return;
    await run(async () => {
      await platformFetch("/v1/platform/emergency-stop", {
        method: "POST",
        body: JSON.stringify({ active, confirm, reason: "Operator console" }),
      });
      setNotice(active ? "Emergency stop is on." : "Emergency stop cleared.");
    });
  }

  async function resetBreaker() {
    if (!window.confirm("Reset the dial circuit breaker?")) return;
    await run(async () => {
      await platformFetch("/v1/platform/breaker/reset", { method: "POST", body: "{}" });
      setNotice("Circuit breaker reset.");
    });
  }

  async function saveTenant(id: string) {
    const draft = drafts[id];
    if (!draft) return;
    await run(async () => {
      await platformFetch(`/v1/platform/tenants/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          plan: draft.plan,
          status: draft.status,
          trial_ends_at: draft.trial || null,
        }),
      });
      setNotice("Workspace updated.");
    });
  }

  async function signOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace("/login");
  }

  const stopped = Boolean(data?.settings?.emergency_stop?.active);

  return (
    <main className="min-h-screen bg-[var(--bg)] px-4 py-8 md:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--accent)]">admin.cortexflow.in</p>
            <h1 className="mt-2 font-serif text-4xl">Platform control</h1>
            <p className="mt-2 max-w-2xl text-sm text-[var(--fg-muted)]">
              Counts and switches only. No lead names, phones, transcripts, or messages. Signed in as {email || "…"}.
            </p>
          </div>
          <button type="button" className="btn-secondary !py-2 text-sm" onClick={() => void signOut()}>Sign out</button>
        </div>

        <div className="mt-6 flex gap-2">
          {(["overview", "tenants", "system", "ops"] as const).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-full px-4 py-2 text-sm font-semibold capitalize ${tab === id ? "bg-[var(--bg-ink)] text-white" : "border border-[var(--border)] bg-white"}`}
            >
              {id}
            </button>
          ))}
        </div>

        {error && <p className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {notice && <p className="mt-6 rounded-xl border border-[var(--teal)]/30 bg-[var(--teal-soft)] px-4 py-3 text-sm text-[var(--teal)]">{notice}</p>}
        {!data && !error && <p className="mt-8 text-sm text-[var(--fg-muted)]">Loading…</p>}

        {data && tab === "overview" && (
          <div className="mt-6 space-y-6">
            <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["API", data.health?.status || "unknown"],
                ["Queue", String(data.queue?.size ?? "—")],
                ["Breaker", data.breaker?.open ? "open" : "closed"],
                ["Calling", data.health?.automatic_calling || "disabled"],
                ["Demo calls", data.health?.demo_calls || "disabled"],
                ["Workspaces", String(data.tenants?.length ?? 0)],
                ["Demo requests today", String(data.demo?.requests_today ?? 0)],
                ["Demo dials today", String(data.demo?.calls_triggered_today ?? 0)],
                ["Active calls", String(data.system?.active_calls ?? 0)],
                ["Database", data.system?.database_bytes ? `${Math.round(data.system.database_bytes / 1024 / 1024)} MB` : "—"],
              ].map(([label, value]) => (
                <div key={label} className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--fg-muted)]">{label}</p>
                  <p className="mt-2 font-serif text-3xl">{value}</p>
                </div>
              ))}
            </section>
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
              <h2 className="text-sm font-semibold">Recent operator actions</h2>
              <ul className="mt-3 space-y-2 text-sm text-[var(--fg-muted)]">
                {events.length === 0 && <li>None yet.</li>}
                {events.map((event, i) => (
                  <li key={`${event.at}-${i}`}>{new Date(event.at).toLocaleString("en-IN")} · {event.action}</li>
                ))}
              </ul>
            </section>
          </div>
        )}

        {data && tab === "tenants" && (
          <section className="mt-6 overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
            <h2 className="text-sm font-semibold">Workspaces</h2>
            <p className="mt-1 text-sm text-[var(--fg-muted)]">Plan, status, and trial end. Pausing or suspending a workspace does not dial anyone.</p>
            <table className="mt-4 w-full min-w-[880px] text-left text-sm">
              <thead className="text-[11px] uppercase tracking-wider text-[var(--fg-muted)]">
                <tr>
                  <th className="py-2 pr-3">Workspace</th>
                  <th className="py-2 pr-3">Plan</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Trial ends</th>
                  <th className="py-2 pr-3">Users</th>
                  <th className="py-2 pr-3">Leads</th>
                  <th className="py-2 pr-3">Calls</th>
                  <th className="py-2 pr-3">Failed</th>
                  <th className="py-2"> </th>
                </tr>
              </thead>
              <tbody>
                {(data.tenants || []).map((t) => {
                  const draft = drafts[t.id] || { plan: "starter", status: "active", trial: "" };
                  return (
                    <tr key={t.id} className="border-t border-[var(--border)]">
                      <td className="py-2.5 pr-3 font-medium">{t.name || t.id.slice(0, 8)}</td>
                      <td className="py-2.5 pr-3">
                        <select className="input-field !w-auto !py-1" value={draft.plan} onChange={(e) => setDrafts({ ...drafts, [t.id]: { ...draft, plan: e.target.value } })}>
                          {PLANS.map((plan) => <option key={plan} value={plan}>{plan}</option>)}
                        </select>
                      </td>
                      <td className="py-2.5 pr-3">
                        <select className="input-field !w-auto !py-1" value={draft.status} onChange={(e) => setDrafts({ ...drafts, [t.id]: { ...draft, status: e.target.value } })}>
                          {STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
                        </select>
                      </td>
                      <td className="py-2.5 pr-3">
                        <input type="date" className="input-field !w-auto !py-1" value={draft.trial} onChange={(e) => setDrafts({ ...drafts, [t.id]: { ...draft, trial: e.target.value } })} />
                      </td>
                      <td className="py-2.5 pr-3">{t.users}</td>
                      <td className="py-2.5 pr-3">{t.leads}</td>
                      <td className="py-2.5 pr-3">{t.calls}</td>
                      <td className="py-2.5 pr-3">{t.failed_calls || 0}</td>
                      <td className="py-2.5">
                        <button type="button" className="btn-primary !px-3 !py-1.5 text-xs" disabled={busy} onClick={() => void saveTenant(t.id)}>Save</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}

        {data && tab === "ops" && <OperatorOps busy={busy} onError={setError} onNotice={setNotice} />}

        {data && tab === "system" && (
          <div className="mt-6 space-y-4">
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
              <h2 className="text-sm font-semibold">Emergency stop</h2>
              <p className="mt-1 text-sm text-[var(--fg-muted)]">{stopped ? "On — campaigns will not dial." : "Off — workspaces follow their own switches."}</p>
              <div className="mt-4">
                {stopped ? (
                  <button type="button" className="btn-secondary" disabled={busy} onClick={() => void emergency(false)}>Clear the stop</button>
                ) : (
                  <button type="button" className="rounded-full border border-red-500/40 px-4 py-2 text-sm font-semibold text-red-600" disabled={busy} onClick={() => void emergency(true)}>Stop all calling</button>
                )}
              </div>
            </section>
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
              <h2 className="text-sm font-semibold">Calling window</h2>
              <p className="mt-1 text-sm text-[var(--fg-muted)]">Workspaces cannot widen these hours. Automatic dialing stays off until the queue flag is turned on.</p>
              <div className="mt-4 flex flex-wrap items-end gap-3">
                <label className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--fg-muted)]">Start
                  <input type="time" className="input-field mt-1" value={hours.start} onChange={(e) => setHours({ ...hours, start: e.target.value })} />
                </label>
                <label className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--fg-muted)]">End
                  <input type="time" className="input-field mt-1" value={hours.end} onChange={(e) => setHours({ ...hours, end: e.target.value })} />
                </label>
                <button type="button" className="btn-primary" disabled={busy} onClick={() => void saveWindow()}>Save hours</button>
              </div>
            </section>
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
              <h2 className="text-sm font-semibold">Circuit breaker</h2>
              <p className="mt-1 text-sm text-[var(--fg-muted)]">{data.breaker?.open ? "Open — dialing is paused after system failures." : "Closed."}</p>
              <button type="button" className="btn-secondary mt-4" disabled={busy} onClick={() => void resetBreaker()}>Reset breaker</button>
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
