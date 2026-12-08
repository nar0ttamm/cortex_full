'use client';

import { useCallback, useEffect, useState } from 'react';
import { Badge } from '../components/ui';
import { GmailLogo, OutlookLogo } from '../components/BrandLogos';
import { getBackendAuthHeaders } from '@/lib/backendAuth';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

type Mailbox = { provider: 'gmail' | 'outlook'; email: string; is_default: boolean; status: string };
type Payload = {
  mailboxes: Mailbox[];
  domain_sender: { email: string | null; name: string; active: boolean };
  oauth?: { gmail: boolean; outlook: boolean };
};

const PROVIDERS = [
  { id: 'gmail' as const, title: 'Gmail', logo: <GmailLogo />, blurb: 'One click. Lead and site visit emails go out from your own Gmail address. Nothing else to set up.' },
  { id: 'outlook' as const, title: 'Outlook', logo: <OutlookLogo />, blurb: 'One click. Lead and site visit emails go out from your own Outlook address. Nothing else to set up.' },
];

const RETURN_ERRORS: Record<string, string> = {
  gmail_denied: 'Gmail connection was cancelled.',
  outlook_denied: 'Outlook connection was cancelled.',
  gmail_state: 'The Gmail connection expired. Try again.',
  outlook_state: 'The Outlook connection expired. Try again.',
  gmail_token: 'Gmail did not finish connecting. Try again.',
  outlook_token: 'Outlook did not finish connecting. Try again.',
  gmail_not_configured: 'Gmail connection is not switched on for CortexFlow yet.',
  outlook_not_configured: 'Outlook connection is not switched on for CortexFlow yet.',
};

const btn = 'rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50';
const primary = `${btn} bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]`;
const secondary = `${btn} border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--fg)] hover:bg-[var(--bg-warm)]`;
const danger = `${btn} text-red-600 hover:bg-red-500/10 dark:text-red-400`;

export function MailboxConnect({ canManage, onNotice }: { canManage: boolean; onNotice: (n: { tone: 'success' | 'warn'; text: string }) => void }) {
  const [data, setData] = useState<Payload | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`${API}/v1/email/mailboxes`, { headers: await getBackendAuthHeaders(), cache: 'no-store' });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'Could not load mailboxes');
    setData(body);
  }, []);

  useEffect(() => { void load().catch((e) => setError(e instanceof Error ? e.message : 'Could not load mailboxes')); }, [load]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const success = params.get('success');
    const returned = params.get('error');
    if (success === 'gmail_connected') onNotice({ tone: 'success', text: 'Gmail is the sender for CortexFlow email.' });
    if (success === 'outlook_connected') onNotice({ tone: 'success', text: 'Outlook is the sender for CortexFlow email.' });
    if (returned && RETURN_ERRORS[returned]) onNotice({ tone: 'warn', text: RETURN_ERRORS[returned] });
    if (success?.endsWith('_connected') || (returned && RETURN_ERRORS[returned])) {
      const url = new URL(window.location.href);
      url.searchParams.delete('success');
      url.searchParams.delete('error');
      window.history.replaceState({}, '', `${url.pathname}${url.search}#messaging`);
    }
  }, [onNotice]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.'); } finally { setBusy(null); }
  };

  const byProvider = (id: 'gmail' | 'outlook') => data?.mailboxes.find((m) => m.provider === id);
  const ready = (id: 'gmail' | 'outlook') => data?.oauth?.[id] !== false;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {PROVIDERS.map((provider) => {
        const saved = byProvider(provider.id);
        return (
          <article key={provider.id} className="flex flex-col rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                {provider.logo}
                <div>
                  <h3 className="text-sm font-semibold text-[var(--fg)]">{provider.title}</h3>
                  <p className="mt-0.5 text-[11px] uppercase tracking-wider text-[var(--fg-muted)]">Your business email</p>
                </div>
              </div>
              {saved?.is_default ? <Badge tone="teal">Sending</Badge> : saved ? <Badge tone="gold">Saved</Badge> : <Badge tone="muted">Not connected</Badge>}
            </div>
            <div className="mt-3 flex-1 space-y-3 text-sm text-[var(--fg-muted)]">
              <p>{provider.blurb}</p>
              {saved && <p className="text-xs">Mailbox <span className="font-medium text-[var(--fg)]">{saved.email}</span>{saved.is_default ? ' sends your lead and site visit emails.' : ' is saved. Press Use for sending to switch to it.'}</p>}
              {!saved && data?.domain_sender?.active && (
                <p className="text-xs">Until you connect one, these emails go from {data.domain_sender.email || 'the CortexFlow address'}.</p>
              )}
              <p className="text-xs">Login and password-reset emails always come from CortexFlow.</p>
              {!ready(provider.id) && <p className="text-xs text-[var(--gold)]">{provider.title} connection is not switched on for CortexFlow yet.</p>}
              {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
            </div>
            {canManage && (
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" className={saved ? secondary : primary} disabled={busy !== null || !ready(provider.id)} onClick={() => void run(provider.id, async () => {
                  const res = await fetch(`${API}/v1/email/mailboxes/${provider.id}/auth`, { headers: await getBackendAuthHeaders() });
                  const body = await res.json().catch(() => ({}));
                  if (!res.ok || !body.url) throw new Error(body.error || `Could not start ${provider.title} sign-in`);
                  window.location.href = body.url;
                })}>
                  {saved ? 'Reconnect' : `Connect ${provider.title}`}
                </button>
                {saved && !saved.is_default && (
                  <button type="button" className={primary} disabled={busy !== null} onClick={() => void run(`use-${provider.id}`, async () => {
                    const res = await fetch(`${API}/v1/email/mailboxes/${provider.id}/default`, { method: 'POST', headers: await getBackendAuthHeaders() });
                    const body = await res.json().catch(() => ({}));
                    if (!res.ok) throw new Error(body.error || 'Could not switch the sender');
                    onNotice({ tone: 'success', text: `${provider.title} is now the sender for CortexFlow email.` });
                    await load();
                  })}>Use for sending</button>
                )}
                {saved && (
                  <button type="button" className={danger} disabled={busy !== null} onClick={() => {
                    if (!window.confirm(`Disconnect ${provider.title}? CortexFlow email goes back to the domain sender.`)) return;
                    void run(`off-${provider.id}`, async () => {
                      const res = await fetch(`${API}/v1/email/mailboxes/${provider.id}`, { method: 'DELETE', headers: await getBackendAuthHeaders() });
                      const body = await res.json().catch(() => ({}));
                      if (!res.ok) throw new Error(body.error || 'Could not disconnect');
                      onNotice({ tone: 'success', text: `${provider.title} is disconnected. Email uses the CortexFlow domain again.` });
                      await load();
                    });
                  }}>Disconnect</button>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
