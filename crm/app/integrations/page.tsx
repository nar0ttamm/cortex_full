'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell } from '../components/AppShell';
import { Page, PageHeader, Section, Badge, ErrorState, Notice, Skeleton, EmptyState } from '../components/ui';
import { useWorkspace } from '../contexts/WorkspaceContext';
import { getBackendAuthHeaders } from '@/lib/backendAuth';
import { GoogleAdsLogo, GoogleCalendarLogo, MetaLogo, SourceLogo } from '../components/BrandLogos';
import { WhatsAppConnect } from './WhatsAppConnect';
import { MailboxConnect } from './MailboxConnect';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

type Platform = { google_calendar_ready: boolean; meta_ready: boolean; backend_url: string };
type CalendarStatus = {
  connected: boolean;
  configured?: boolean;
  needs_reconnect?: boolean;
  account_email?: string | null;
  calendar_id?: string;
  last_error?: string | null;
  events_synced?: number;
  events_failing?: number;
  last_synced_at?: string | null;
};
type MetaStatus = { connected?: boolean; pages?: { integration_key: string; label: string }[] };
type Integration = { id: string; integration_key: string; integration_type: string; label: string; status: string; webhook_url: string; created_at: string };
type Supported = { key: string; label: string; type: string };
type Log = { id: string; integration_key: string; status: string; lead_id: string | null; error_message: string | null; created_at: string };

const WEBHOOK_HELP: Record<string, string> = {
  generic: 'Post JSON from your website form or any system.',
  zapier: 'Use a Zapier “Webhooks by Zapier → POST” action.',
  make: 'Use a Make “HTTP → Make a request” module.',
  typeform: 'Add this URL under Connect → Webhooks in Typeform.',
  tally: 'Add this URL under Integrations → Webhooks in Tally.',
  indiamart: 'Paste into IndiaMART Lead Manager push API settings.',
  justdial: 'Share with your Justdial account manager for lead push.',
};

const NATIVE_KEYS = new Set(['meta_lead_ads', 'google_lead_forms']);

function when(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function statusTone(status: string): 'teal' | 'gold' | 'danger' | 'muted' {
  if (status === 'success') return 'teal';
  if (status === 'duplicate' || status === 'test') return 'gold';
  if (status === 'rejected' || status === 'error' || status === 'failed') return 'danger';
  return 'muted';
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => { void navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}
      className="shrink-0 rounded-full border border-[var(--border)] px-2.5 py-1 text-xs font-semibold text-[var(--fg-muted)] hover:text-[var(--fg)]"
    >
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

function CardShell({ title, kind, status, children, actions, logo }: { title: string; kind: string; status: React.ReactNode; children?: React.ReactNode; actions?: React.ReactNode; logo?: React.ReactNode }) {
  return (
    <article className="flex flex-col rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {logo}
          <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[var(--fg)]">{title}</h3>
          <p className="mt-0.5 text-[11px] uppercase tracking-wider text-[var(--fg-muted)]">{kind}</p>
          </div>
        </div>
        {status}
      </div>
      <div className="mt-3 flex-1 space-y-3 text-sm text-[var(--fg-muted)]">{children}</div>
      {actions && <div className="mt-4 flex flex-wrap gap-2">{actions}</div>}
    </article>
  );
}

const btn = 'rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50';
const primary = `${btn} bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]`;
const secondary = `${btn} border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--fg)] hover:bg-[var(--bg-warm)]`;
const danger = `${btn} text-red-600 hover:bg-red-500/10 dark:text-red-400`;

export default function IntegrationsPage() {
  const { workspace, canManage } = useWorkspace();
  const tenantId = workspace?.tenantId;
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [cal, setCal] = useState<CalendarStatus | null>(null);
  const [calendars, setCalendars] = useState<{ id: string; summary: string; primary: boolean }[]>([]);
  const [meta, setMeta] = useState<MetaStatus | null>(null);
  const [pages, setPages] = useState<{ id: string; name: string }[]>([]);
  const [selectedPages, setSelectedPages] = useState<string[]>([]);
  const [formPage, setFormPage] = useState('');
  const [forms, setForms] = useState<{ id: string; name: string }[]>([]);
  const [selectedForms, setSelectedForms] = useState<string[]>([]);
  const [supported, setSupported] = useState<Supported[]>([]);
  const [connected, setConnected] = useState<Integration[]>([]);
  const [logs, setLogs] = useState<Log[]>([]);
  const [googleKey, setGoogleKey] = useState('');
  const [googleUrl, setGoogleUrl] = useState('');
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [tests, setTests] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'warn'; text: string } | null>(null);

  const call = useCallback(async (path: string, init?: RequestInit) => {
    const res = await fetch(`${API}${path}`, { ...init, headers: { ...(await getBackendAuthHeaders()), ...(init?.headers || {}) }, cache: 'no-store' });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
    return body;
  }, []);

  const load = useCallback(async () => {
    if (!tenantId) return;
    setError(null);
    try {
      const [p, c, m, s, i, l] = await Promise.allSettled([
        call('/v1/integrations/platform'),
        call('/v1/google-calendar/status'),
        call('/v1/meta/status'),
        call('/v1/integrations/supported'),
        call(`/v1/integrations/${tenantId}`),
        call(`/v1/integrations/${tenantId}/logs?limit=40`),
      ]);
      if (p.status === 'fulfilled') setPlatform(p.value);
      if (c.status === 'fulfilled') setCal(c.value);
      if (m.status === 'fulfilled') setMeta(m.value);
      if (s.status === 'fulfilled') setSupported(s.value.integrations || []);
      if (i.status === 'fulfilled') setConnected(i.value.integrations || []);
      if (l.status === 'fulfilled') setLogs(l.value.logs || []);
      if (i.status === 'rejected') setError(i.reason instanceof Error ? i.reason.message : 'Could not load integrations.');
    } finally {
      setLoading(false);
    }
  }, [tenantId, call]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const ok = q.get('success');
    const err = q.get('error');
    if (ok === 'google_calendar_connected') setNotice({ tone: 'success', text: 'Google Calendar is connected. Choose which calendar receives appointments.' });
    if (ok === 'meta_connected') setNotice({ tone: 'success', text: 'Meta is connected. Load your Pages and choose which ones send leads.' });
    if (err) {
      const map: Record<string, string> = {
        google_calendar_denied: 'Google access was not granted. Nothing was changed.',
        google_calendar_state: 'The Google sign-in link expired. Start the connection again.',
        google_calendar_token_failed: 'Google did not complete the connection. Try again.',
      };
      setNotice({ tone: 'warn', text: map[err] || `The connection was not completed (${err}).` });
    }
    if (ok || err) window.history.replaceState(null, '', window.location.pathname + window.location.hash);
  }, []);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.'); } finally { setBusy(null); }
  };

  const startOAuth = (path: string) => run(path, async () => {
    const data = await call(path);
    if (!data.url) throw new Error('This connection is not available yet.');
    window.location.href = data.url;
  });

  const lastEvent = useMemo(() => {
    const map: Record<string, Log> = {};
    for (const log of logs) if (!map[log.integration_key]) map[log.integration_key] = log;
    return map;
  }, [logs]);

  const webhookSources = connected.filter((c) => !NATIVE_KEYS.has(c.integration_key) && !c.integration_key.startsWith('meta_'));
  const available = supported.filter((s) => s.type === 'webhook' && !NATIVE_KEYS.has(s.key) && !connected.some((c) => c.integration_key === s.key));
  const googleAds = connected.find((c) => c.integration_key === 'google_lead_forms');

  const calStatus = !cal ? null : !cal.connected
    ? <Badge tone="muted">Not connected</Badge>
    : cal.needs_reconnect ? <Badge tone="danger">Reconnect needed</Badge> : <Badge tone="teal">Connected</Badge>;

  return (
    <AppShell>
      <Page>
        <PageHeader
          title="Integrations"
          description="Connect your business calendar and the places your leads come from. Credentials stay on the CortexFlow server; the browser never sees tokens."
          actions={<button type="button" onClick={() => void load()} className={secondary}>Refresh</button>}
        />

        {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
        {error && <ErrorState message={error} onRetry={() => void load()} />}
        {workspace && !canManage && <Notice>You can see connection status. Ask an admin or manager to connect or change integrations.</Notice>}

        {loading ? (
          <div className="grid gap-4 lg:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-44" />)}</div>
        ) : (
          <>
            <section id="calendar" className="scroll-mt-24 space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--fg-muted)]">Calendar</h2>
              <CardShell
                title="Google Calendar"
                logo={<GoogleCalendarLogo />}
                kind="Native OAuth · one calendar for the whole business"
                status={calStatus}
                actions={canManage ? (
                  <>
                    {(!cal?.connected || cal.needs_reconnect) && (
                      <button type="button" disabled={!platform?.google_calendar_ready || busy !== null} onClick={() => void startOAuth('/v1/google-calendar/auth')} className={primary}>
                        {cal?.connected ? 'Reconnect Google' : 'Connect Google account'}
                      </button>
                    )}
                    {cal?.connected && !cal.needs_reconnect && (
                      <button type="button" disabled={busy !== null} onClick={() => void run('calendars', async () => setCalendars((await call('/v1/google-calendar/calendars')).calendars || []))} className={secondary}>
                        Change calendar
                      </button>
                    )}
                    {cal?.connected && (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => {
                          if (!window.confirm('Disconnect Google Calendar? New appointments will stay in CortexFlow but will not appear on Google.')) return;
                          void run('disconnect-cal', async () => { await call('/v1/google-calendar/disconnect', { method: 'DELETE' }); setCalendars([]); await load(); });
                        }}
                        className={danger}
                      >
                        Disconnect
                      </button>
                    )}
                  </>
                ) : undefined}
              >
                {!platform?.google_calendar_ready && (
                  <p className="text-[var(--gold)]">Google sign-in is not configured on the server yet, so the connect button is disabled.</p>
                )}
                {cal?.connected ? (
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-4">
                    <div><dt className="text-[var(--fg-muted)]">Account</dt><dd className="font-medium text-[var(--fg)]">{cal.account_email || 'Unknown'}</dd></div>
                    <div><dt className="text-[var(--fg-muted)]">Calendar</dt><dd className="truncate font-medium text-[var(--fg)]">{cal.calendar_id === 'primary' ? 'Primary' : cal.calendar_id}</dd></div>
                    <div><dt className="text-[var(--fg-muted)]">Appointments on Google</dt><dd className="font-medium text-[var(--fg)]">{cal.events_synced ?? 0}</dd></div>
                    <div><dt className="text-[var(--fg-muted)]">Last sync</dt><dd className="font-medium text-[var(--fg)]">{when(cal.last_synced_at)}</dd></div>
                  </dl>
                ) : (
                  <p>Appointments booked by the AI or your team are added to this calendar automatically. Google does not email attendees on CortexFlow’s behalf.</p>
                )}
                {cal?.needs_reconnect && <p className="text-red-600 dark:text-red-400">{cal.last_error || 'Google access expired or was revoked. Reconnect to resume syncing.'}</p>}
                {(cal?.events_failing ?? 0) > 0 && <p className="text-[var(--gold)]">{cal!.events_failing} upcoming appointment(s) could not be added to Google. Open Appointments to retry.</p>}
                {calendars.length > 0 && (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <label htmlFor="cal-pick" className="sr-only">Business calendar</label>
                    <select id="cal-pick" defaultValue={cal?.calendar_id || ''} className="cf-input !rounded-full !py-2 text-sm" onChange={(e) => {
                      const calendarId = e.target.value;
                      if (!calendarId) return;
                      void run('cal-save', async () => {
                        await call('/v1/google-calendar/calendar', { method: 'POST', body: JSON.stringify({ calendarId }) });
                        setCalendars([]);
                        setNotice({ tone: 'success', text: 'Business calendar saved. New appointments go to this calendar.' });
                        await load();
                      });
                    }}>
                      {calendars.map((c) => <option key={c.id} value={c.id}>{c.summary}{c.primary ? ' (primary)' : ''}</option>)}
                    </select>
                  </div>
                )}
              </CardShell>
            </section>

            <section id="messaging" className="scroll-mt-24 space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--fg-muted)]">Messaging</h2>
              <MailboxConnect canManage={canManage} onNotice={setNotice} />
              <WhatsAppConnect isAdmin={workspace?.role === 'admin'} canManage={canManage} onNotice={setNotice} />
            </section>
            <section id="sources" className="scroll-mt-24 space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--fg-muted)]">Lead sources</h2>
              <div className="grid gap-4 lg:grid-cols-2">
                <CardShell
                  title="Meta Lead Ads"
                  logo={<MetaLogo />}
                  kind="Native OAuth · Facebook and Instagram lead forms"
                  status={meta?.connected ? <Badge tone="teal">{meta.pages?.length || 0} Page(s)</Badge> : <Badge tone="muted">Not connected</Badge>}
                  actions={canManage ? (
                    <>
                      <button type="button" disabled={!platform?.meta_ready || busy !== null} onClick={() => void startOAuth('/v1/meta/auth')} className={meta?.connected ? secondary : primary}>
                        {meta?.connected ? 'Reconnect Meta' : 'Connect Meta'}
                      </button>
                      {meta?.connected && (
                        <button type="button" disabled={busy !== null} onClick={() => void run('pages', async () => {
                          const d = await call('/v1/meta/pages');
                          setPages(d.pages || []);
                          setSelectedPages((meta.pages || []).map((p) => p.integration_key.replace('meta_page_', '')));
                        })} className={secondary}>Choose Pages</button>
                      )}
                      {meta?.connected && (
                        <button type="button" disabled={busy !== null} onClick={() => {
                          if (!window.confirm('Disconnect Meta? Leads from your Pages will stop arriving.')) return;
                          void run('meta-off', async () => { await call('/v1/meta/disconnect', { method: 'DELETE' }); setPages([]); await load(); });
                        }} className={danger}>Disconnect</button>
                      )}
                    </>
                  ) : undefined}
                >
                  {!platform?.meta_ready && <p className="text-[var(--gold)]">Meta app credentials are not configured on the server yet.</p>}
                  <p>Leads are fetched from Meta when a form is submitted, verified by signature, deduplicated by phone, and tagged with the Page and form.</p>
                  {lastEvent.meta_lead_ads && <p className="text-xs">Last lead event: {when(lastEvent.meta_lead_ads.created_at)}</p>}
                  {pages.length > 0 && (
                    <div className="space-y-2 rounded-xl bg-[var(--bg-warm)] p-3">
                      {pages.map((p) => (
                        <label key={p.id} className="flex items-center gap-2 text-sm text-[var(--fg)]">
                          <input type="checkbox" checked={selectedPages.includes(p.id)} onChange={(e) => setSelectedPages(e.target.checked ? [...selectedPages, p.id] : selectedPages.filter((id) => id !== p.id))} />
                          {p.name}
                        </label>
                      ))}
                      <button type="button" disabled={busy !== null} className={primary} onClick={() => void run('pages-save', async () => {
                        await call('/v1/meta/pages', { method: 'POST', body: JSON.stringify({ pageIds: selectedPages }) });
                        setPages([]);
                        setNotice({ tone: 'success', text: 'Selected Pages now send lead form submissions to CortexFlow.' });
                        await load();
                      })}>Save Pages</button>
                    </div>
                  )}
                  {(meta?.pages || []).length > 0 && canManage && (
                    <div className="space-y-2">
                      <label htmlFor="form-page" className="text-xs font-semibold text-[var(--fg)]">Limit to specific forms (optional)</label>
                      <select id="form-page" value={formPage} className="cf-input !rounded-full !py-2 text-sm" onChange={(e) => {
                        const key = e.target.value;
                        setFormPage(key);
                        setForms([]);
                        if (!key) return;
                        void run('forms', async () => {
                          const d = await call(`/v1/meta/forms?pageId=${encodeURIComponent(key.replace('meta_page_', ''))}`);
                          setForms(d.forms || []);
                          setSelectedForms(d.selected_form_ids || []);
                        });
                      }}>
                        <option value="">Choose a Page</option>
                        {(meta?.pages || []).map((p) => <option key={p.integration_key} value={p.integration_key}>{p.label}</option>)}
                      </select>
                      {forms.map((f) => (
                        <label key={f.id} className="flex items-center gap-2 text-sm text-[var(--fg)]">
                          <input type="checkbox" checked={selectedForms.includes(f.id)} onChange={(e) => setSelectedForms(e.target.checked ? [...selectedForms, f.id] : selectedForms.filter((id) => id !== f.id))} />
                          {f.name}
                        </label>
                      ))}
                      {formPage && (
                        <button type="button" disabled={busy !== null} className={secondary} onClick={() => void run('forms-save', async () => {
                          await call('/v1/meta/forms', { method: 'POST', body: JSON.stringify({ pageId: formPage.replace('meta_page_', ''), formIds: selectedForms }) });
                          setNotice({ tone: 'success', text: selectedForms.length ? 'Only the selected forms will create leads.' : 'Every form on this Page will create leads.' });
                        })}>Save form filter</button>
                      )}
                    </div>
                  )}
                </CardShell>

                <CardShell
                  title="Google Ads lead forms"
                  logo={<GoogleAdsLogo />}
                  kind="Native lead-form webhook with a private key"
                  status={googleAds ? <Badge tone="teal">Key saved</Badge> : <Badge tone="muted">Not set up</Badge>}
                >
                  <p>In Google Ads, open your lead form asset → Export leads → Webhook. Paste the URL below and the same key you save here. Google’s “Send test data” is accepted and logged but never added as a lead.</p>
                  {(googleUrl || googleAds) && platform?.backend_url && (
                    <div className="flex items-center gap-2 rounded-xl bg-[var(--bg-warm)] px-3 py-2">
                      <code className="min-w-0 flex-1 truncate text-xs text-[var(--fg)]">{googleUrl || `${platform.backend_url}/v1/google-ads/lead/${tenantId}`}</code>
                      <Copy text={googleUrl || `${platform.backend_url}/v1/google-ads/lead/${tenantId}`} />
                    </div>
                  )}
                  {lastEvent.google_lead_forms && <p className="text-xs">Last event: {when(lastEvent.google_lead_forms.created_at)} · {lastEvent.google_lead_forms.status}</p>}
                  {canManage && (
                    <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => {
                      e.preventDefault();
                      void run('gads', async () => {
                        const d = await call(`/v1/integrations/${tenantId}/google-ads/key`, { method: 'POST', body: JSON.stringify({ google_key: googleKey }) });
                        setGoogleUrl(d.webhook_url);
                        setGoogleKey('');
                        setNotice({ tone: 'success', text: 'Key saved. Paste the URL and the same key into your Google Ads lead form.' });
                        await load();
                      });
                    }}>
                      <label htmlFor="gads-key" className="sr-only">Webhook key</label>
                      <input id="gads-key" type="password" minLength={8} required value={googleKey} onChange={(e) => setGoogleKey(e.target.value)} placeholder={googleAds ? 'Enter a new key to replace it' : 'Choose a key, at least 8 characters'} className="cf-input !rounded-full !py-2 text-sm" />
                      <button type="submit" disabled={busy !== null} className={primary}>Save key</button>
                    </form>
                  )}
                </CardShell>
              </div>

              <Section title="Webhook sources" description="Website forms, Zapier, Make, and lead marketplaces. These are secure webhooks, not native API connections.">
                {webhookSources.length === 0 ? (
                  <EmptyState title="No webhook sources yet" description="Add one below to get a private URL and secret." />
                ) : (
                  <ul className="divide-y divide-[var(--border)]">
                    {webhookSources.map((src) => {
                      const last = lastEvent[src.integration_key];
                      return (
                        <li key={src.id} className="space-y-2 py-4 first:pt-0 last:pb-0">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-3">
                              <SourceLogo sourceKey={src.integration_key} className="h-9 w-9 shrink-0" />
                              <div className="min-w-0">
                              <p className="text-sm font-semibold text-[var(--fg)]">{src.label}</p>
                              <p className="text-xs text-[var(--fg-muted)]">
                                {WEBHOOK_HELP[src.integration_key] || 'Post JSON to this URL.'} Last event: {when(last?.created_at)}{last ? ` · ${last.status}` : ''}
                              </p>
                              </div>
                            </div>
                            {canManage && (
                              <div className="flex flex-wrap gap-2">
                                <button type="button" disabled={busy !== null} className={secondary} onClick={() => void run(`test-${src.integration_key}`, async () => {
                                  const d = await call(`/v1/integrations/${tenantId}/${src.integration_key}/test`, { method: 'POST', body: '{}' });
                                  const r = d.result || {};
                                  setTests((t) => ({
                                    ...t,
                                    [src.integration_key]: r.status === 'would_create'
                                      ? `Mapping works: ${r.mapped?.name || 'name'}, ${r.mapped?.phone || 'no phone'}. Nothing was saved.`
                                      : r.status === 'duplicate' ? 'Mapping works. This phone already exists, so it would be marked duplicate. Nothing was saved.'
                                        : `Rejected: ${r.reason || 'unknown reason'}`,
                                  }));
                                  await load();
                                })}>Send test</button>
                                <button type="button" disabled={busy !== null} className={secondary} onClick={() => {
                                  if (!window.confirm('Create a new secret? The old one stops working immediately.')) return;
                                  void run(`secret-${src.integration_key}`, async () => {
                                    const d = await call(`/v1/integrations/${tenantId}/${src.integration_key}/regenerate-secret`, { method: 'POST' });
                                    setSecrets((s) => ({ ...s, [src.integration_key]: d.webhook_secret }));
                                  });
                                }}>New secret</button>
                                <button type="button" disabled={busy !== null} className={danger} onClick={() => {
                                  if (!window.confirm(`Disconnect ${src.label}? Leads sent to this URL will be rejected.`)) return;
                                  void run(`del-${src.integration_key}`, async () => { await call(`/v1/integrations/${tenantId}/${src.integration_key}`, { method: 'DELETE' }); await load(); });
                                }}>Disconnect</button>
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-2 rounded-xl bg-[var(--bg-warm)] px-3 py-2">
                            <code className="min-w-0 flex-1 truncate text-xs text-[var(--fg)]">{src.webhook_url}</code>
                            <Copy text={src.webhook_url} />
                          </div>
                          <p className="text-xs text-[var(--fg-muted)]">Authenticate with the header <code>x-webhook-secret: &lt;secret&gt;</code> or <code>Authorization: Bearer &lt;secret&gt;</code>. Duplicates are matched by phone, then email.</p>
                          {secrets[src.integration_key] && (
                            <div className="flex items-center gap-2 rounded-xl border border-[var(--gold)]/40 bg-[var(--gold-soft)] px-3 py-2">
                              <code className="min-w-0 flex-1 break-all text-xs text-[var(--fg)]">{secrets[src.integration_key]}</code>
                              <Copy text={secrets[src.integration_key]} />
                            </div>
                          )}
                          {tests[src.integration_key] && <p className="text-xs text-[var(--fg)]">{tests[src.integration_key]}</p>}
                        </li>
                      );
                    })}
                  </ul>
                )}

                {canManage && available.length > 0 && (
                  <div className="mt-5 border-t border-[var(--border)] pt-4">
                    <p className="mb-2 text-xs font-semibold text-[var(--fg)]">Add a webhook source</p>
                    <div className="flex flex-wrap gap-2">
                      {available.map((s) => (
                        <button key={s.key} type="button" disabled={busy !== null} className={secondary} onClick={() => void run(`add-${s.key}`, async () => {
                          await call(`/v1/integrations/${tenantId}`, { method: 'POST', body: JSON.stringify({ integration_key: s.key, label: s.label }) });
                          setNotice({ tone: 'success', text: `${s.label} added. Copy the URL, then create a secret with “New secret”.` });
                          await load();
                        })}><span className="inline-flex items-center gap-2"><SourceLogo sourceKey={s.key} className="h-5 w-5" />{s.label}</span></button>
                      ))}
                    </div>
                  </div>
                )}
              </Section>
            </section>

            <Section title="Recent events" description="The last 40 payloads received from any source, including tests and rejections.">
              {logs.length === 0 ? (
                <p className="py-4 text-center text-sm text-[var(--fg-muted)]">No events received yet.</p>
              ) : (
                <div className="-mx-5 -my-5 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[11px] uppercase tracking-wider text-[var(--fg-muted)]">
                        <th className="px-5 py-3 font-semibold">When</th>
                        <th className="px-3 py-3 font-semibold">Source</th>
                        <th className="px-3 py-3 font-semibold">Result</th>
                        <th className="px-5 py-3 font-semibold">Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {logs.map((log) => (
                        <tr key={log.id}>
                          <td className="whitespace-nowrap px-5 py-2.5 text-xs text-[var(--fg-muted)]">{when(log.created_at)}</td>
                          <td className="px-3 py-2.5 text-xs">{log.integration_key.replace(/_/g, ' ')}</td>
                          <td className="px-3 py-2.5"><Badge tone={statusTone(log.status)}>{log.status}</Badge></td>
                          <td className="max-w-xs truncate px-5 py-2.5 text-xs text-[var(--fg-muted)]">
                            {log.lead_id ? <a href={`/leads/${log.lead_id}`} className="hover:text-[var(--accent)]">Open lead</a> : log.error_message || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>
          </>
        )}
      </Page>
    </AppShell>
  );
}
