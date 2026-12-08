'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '../components/ui';
import { WhatsAppLogo } from '../components/BrandLogos';
import { getBackendAuthHeaders } from '@/lib/backendAuth';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

type Status = {
  configured: boolean;
  connected: boolean;
  waba_id?: string;
  phone_number_id?: string;
  display_phone_number?: string | null;
  verified_name?: string | null;
  coexistence?: boolean;
  status?: string;
  last_error?: string | null;
  template_map?: Record<string, { name: string; language: string }>;
};
type Template = { name: string; status: string; language: string; category: string; body: string; variables: number };

/** CortexFlow messages that can go out on WhatsApp, with the values each one fills in. */
const MESSAGE_KEYS: { key: string; label: string; vars: string }[] = [
  { key: 'lead_welcome', label: 'Welcome a new lead', vars: '{{1}} lead name, {{2}} call delay' },
  { key: 'appt_booked_lead', label: 'Site visit confirmed (to lead)', vars: '{{1}} lead name, {{2}} date and time' },
  { key: 'appointment_reminder', label: 'Site visit reminder (to lead)', vars: '{{1}} lead name, {{2}} date and time' },
  { key: 'callback_lead', label: 'Callback scheduled (to lead)', vars: '{{1}} lead name' },
  { key: 'admin_new_lead', label: 'New lead alert (to your team)', vars: '{{1}} lead name, {{2}} phone' },
  { key: 'appt_booked_admin', label: 'Site visit booked (to your team)', vars: '{{1}} lead, {{2}} phone, {{3}} date' },
  { key: 'callback_admin', label: 'Callback requested (to your team)', vars: '{{1}} lead, {{2}} phone' },
];

type FB = {
  init: (o: Record<string, unknown>) => void;
  login: (cb: (r: { authResponse?: { code?: string } }) => void, o: Record<string, unknown>) => void;
};
declare global { interface Window { FB?: FB; fbAsyncInit?: () => void } }

function loadSdk(appId: string, version: string): Promise<FB> {
  if (window.FB) return Promise.resolve(window.FB);
  return new Promise((resolve, reject) => {
    window.fbAsyncInit = () => {
      window.FB!.init({ appId, autoLogAppEvents: true, xfbml: false, version });
      resolve(window.FB!);
    };
    const s = document.createElement('script');
    s.src = 'https://connect.facebook.net/en_US/sdk.js';
    s.async = true;
    s.defer = true;
    s.crossOrigin = 'anonymous';
    s.onerror = () => reject(new Error('Could not load the Facebook SDK. Check that pop-ups and third-party scripts are allowed.'));
    document.body.appendChild(s);
  });
}

async function call(path: string, init?: RequestInit) {
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...(await getBackendAuthHeaders()), ...(init?.headers || {}) }, cache: 'no-store' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

export function WhatsAppConnect({ isAdmin, canManage, onNotice }: { isAdmin: boolean; canManage: boolean; onNotice: (n: { tone: 'success' | 'warn'; text: string }) => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [cfg, setCfg] = useState<{ configured: boolean; app_id: string | null; config_id: string | null; graph_version: string } | null>(null);
  const [mode, setMode] = useState<'new' | 'coexistence'>('new');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [map, setMap] = useState<Record<string, { name: string; language: string }>>({});
  const session = useRef<{ code?: string; waba_id?: string; phone_number_id?: string; business_id?: string; coexistence?: boolean }>({});

  const load = useCallback(async () => {
    try {
      const [s, c] = await Promise.all([call('/v1/whatsapp/status'), call('/v1/whatsapp/config')]);
      setStatus(s);
      setCfg(c);
      setMap(s.template_map || {});
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load WhatsApp status.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const finish = useCallback(async () => {
    const s = session.current;
    if (!s.code || !s.waba_id || !s.phone_number_id) return;
    session.current = {};
    try {
      await call('/v1/whatsapp/embedded-signup', { method: 'POST', body: JSON.stringify(s) });
      onNotice({ tone: 'success', text: s.coexistence ? 'WhatsApp connected. Your WhatsApp Business app keeps working; chat history is being synced.' : 'WhatsApp connected. Map your approved templates below.' });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'WhatsApp was not connected.');
    } finally {
      setBusy(false);
    }
  }, [load, onNotice]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!/(^|\.)facebook\.com$/.test(new URL(event.origin).hostname)) return;
      let data: { type?: string; event?: string; data?: Record<string, string> };
      try { data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data; } catch { return; }
      if (data?.type !== 'WA_EMBEDDED_SIGNUP') return;
      if (data.event === 'CANCEL') { setBusy(false); setError('WhatsApp signup was cancelled. Nothing was changed.'); return; }
      if (data.event === 'ERROR') { setBusy(false); setError(data.data?.error_message || 'Meta reported an error during signup.'); return; }
      if (String(data.event || '').startsWith('FINISH') && data.data) {
        session.current.waba_id = data.data.waba_id;
        session.current.phone_number_id = data.data.phone_number_id;
        session.current.business_id = data.data.business_id;
        session.current.coexistence = data.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING';
        void finish();
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [finish]);

  const connect = async () => {
    if (!cfg?.app_id || !cfg.config_id) return;
    setError(null);
    setBusy(true);
    try {
      const fb = await loadSdk(cfg.app_id, cfg.graph_version);
      fb.login((response) => {
        if (response.authResponse?.code) {
          session.current.code = response.authResponse.code;
          void finish();
        } else {
          setBusy(false);
        }
      }, {
        config_id: cfg.config_id,
        response_type: 'code',
        override_default_response_type: true,
        extras: { setup: {}, ...(mode === 'coexistence' ? { featureType: 'whatsapp_business_app_onboarding' } : {}) },
      });
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : 'Could not start WhatsApp signup.');
    }
  };

  const loadTemplates = async () => {
    setError(null);
    try { setTemplates((await call('/v1/whatsapp/templates')).templates || []); } catch (e) { setError(e instanceof Error ? e.message : 'Could not load templates.'); }
  };

  const saveMap = async () => {
    try {
      const saved = await call('/v1/whatsapp/template-map', { method: 'PUT', body: JSON.stringify({ template_map: map }) });
      setMap(saved.template_map || {});
      onNotice({ tone: 'success', text: 'Template mapping saved. Unmapped messages are skipped, not sent.' });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save templates.');
    }
  };

  const connected = status?.connected && status.status !== 'error';
  const badge = !status ? null : !status.connected ? <Badge tone="muted">Not connected</Badge> : status.status === 'error' ? <Badge tone="danger">Reconnect needed</Badge> : <Badge tone="teal">Connected</Badge>;
  const approved = (templates || []).filter((t) => t.status === 'APPROVED');

  return (
    <article className="flex flex-col rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <WhatsAppLogo />
          <div>
            <h3 className="text-sm font-semibold text-[var(--fg)]">WhatsApp Business</h3>
            <p className="mt-0.5 text-[11px] uppercase tracking-wider text-[var(--fg-muted)]">Sends from your own number</p>
          </div>
        </div>
        {badge}
      </div>

      <div className="mt-3 space-y-3 text-sm text-[var(--fg-muted)]">
        {!cfg?.configured && <p className="text-[var(--gold)]">WhatsApp connection is not switched on for CortexFlow yet. Until then, WhatsApp messages are skipped and you see &quot;Not sent&quot; in Messages.</p>}
        {connected ? (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
            <div><dt>Business</dt><dd className="font-medium text-[var(--fg)]">{status?.verified_name || '—'}</dd></div>
            <div><dt>Number</dt><dd className="font-medium text-[var(--fg)]">{status?.display_phone_number || status?.phone_number_id}</dd></div>
            <div><dt>Mode</dt><dd className="font-medium text-[var(--fg)]">{status?.coexistence ? 'Shared with WhatsApp Business app' : 'CortexFlow only'}</dd></div>
          </dl>
        ) : (
          <>
            <p>Messages go from your own WhatsApp Business number. CortexFlow does not provide or share numbers. You sign in with Facebook, choose or create your WhatsApp Business Account, and verify a number.</p>
            {isAdmin && cfg?.configured && (
              <fieldset className="space-y-2">
                <legend className="mb-1 text-xs font-semibold text-[var(--fg)]">Which number?</legend>
                <label className="flex items-start gap-2"><input type="radio" name="wa-mode" checked={mode === 'new'} onChange={() => setMode('new')} className="mt-1 accent-[var(--accent)]" /><span><span className="font-medium text-[var(--fg)]">A number not on WhatsApp</span> — it will be registered for the API and cannot be used in the WhatsApp apps.</span></label>
                <label className="flex items-start gap-2"><input type="radio" name="wa-mode" checked={mode === 'coexistence'} onChange={() => setMode('coexistence')} className="mt-1 accent-[var(--accent)]" /><span><span className="font-medium text-[var(--fg)]">My existing WhatsApp Business app number</span> — keep using the app on your phone; you will scan a QR code inside WhatsApp to confirm and can choose to share chat history.</span></label>
              </fieldset>
            )}
          </>
        )}
        {status?.last_error && <p className="text-red-600 dark:text-red-400">{status.last_error}</p>}
        {error && <p role="alert" className="text-red-600 dark:text-red-400">{error}</p>}

        {connected && canManage && (
          <div className="space-y-2 rounded-xl bg-[var(--bg-warm)] p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[var(--fg)]">Message templates</p>
              <button type="button" onClick={() => void loadTemplates()} className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-semibold text-[var(--fg)]">{templates ? 'Refresh' : 'Load templates'}</button>
            </div>
            <p className="text-[11px]">WhatsApp only allows approved templates for messages you start. Create them in WhatsApp Manager, then choose one for each message below.</p>
            {templates && (
              <>
                {templates.length > 0 && (
                  <p className="text-[11px]">{approved.length} approved · {templates.filter((t) => t.status === 'PENDING').length} pending · {templates.filter((t) => t.status === 'REJECTED').length} rejected</p>
                )}
                <ul className="space-y-2">
                  {MESSAGE_KEYS.map((m) => (
                    <li key={m.key} className="grid gap-1 sm:grid-cols-[1fr_220px] sm:items-center">
                      <span><span className="text-xs font-medium text-[var(--fg)]">{m.label}</span><span className="block text-[10px]">{m.vars}</span></span>
                      <select
                        aria-label={`Template for ${m.label}`}
                        value={map[m.key] ? `${map[m.key].name}|${map[m.key].language}` : ''}
                        onChange={(e) => {
                          const [name, language] = e.target.value.split('|');
                          setMap((cur) => { const next = { ...cur }; if (name) next[m.key] = { name, language }; else delete next[m.key]; return next; });
                        }}
                        className="cf-input !rounded-full !py-1.5 text-xs"
                      >
                        <option value="">Do not send</option>
                        {approved.map((t) => <option key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`}>{t.name} ({t.language}, {t.variables} var)</option>)}
                      </select>
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={() => void saveMap()} className="rounded-full bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-white">Save templates</button>
              </>
            )}
          </div>
        )}
      </div>

      {isAdmin ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {(!status?.connected || status.status === 'error') && (
            <button type="button" disabled={!cfg?.configured || busy} onClick={() => void connect()} className="rounded-full bg-[#1877F2] px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
              {busy ? 'Waiting for Facebook…' : status?.connected ? 'Reconnect WhatsApp' : 'Connect WhatsApp with Facebook'}
            </button>
          )}
          {status?.connected && (
            <button
              type="button"
              onClick={() => {
                if (!window.confirm('Disconnect WhatsApp? CortexFlow will stop sending and receiving WhatsApp messages for this workspace.')) return;
                void call('/v1/whatsapp/disconnect', { method: 'DELETE' }).then(load).catch((e) => setError(e.message));
              }}
              className="rounded-full px-3.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-500/10 dark:text-red-400"
            >
              Disconnect
            </button>
          )}
        </div>
      ) : canManage ? (
        <p className="mt-4 text-xs text-[var(--fg-muted)]">Only the workspace admin can connect or disconnect WhatsApp.</p>
      ) : null}
    </article>
  );
}
