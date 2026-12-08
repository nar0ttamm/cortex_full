'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '../components/AppShell';
import { Page, PageHeader, Section, Badge, Notice, ErrorState, Skeleton } from '../components/ui';
import { useWorkspace } from '../contexts/WorkspaceContext';
import { getBackendAuthHeaders } from '@/lib/backendAuth';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

type Plan = { id: string; name: string; tagline: string; amount_paise: number | null; purchasable: boolean; contactSales?: boolean };
type Status = { plan: string | null; status: string; trial_ends_at: string | null; current_period_end: string | null; billing_configured: boolean };

type RazorpayResponse = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void; on: (event: string, cb: (r: { error?: { description?: string } }) => void) => void };
  }
}

function inr(paise: number) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(paise / 100);
}

function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load Razorpay Checkout'));
    document.body.appendChild(s);
  });
}

function BillingContent() {
  const params = useSearchParams();
  const { workspace } = useWorkspace();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [status, setStatus] = useState<Status | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const isAdmin = workspace?.role === 'admin';
  const requested = params.get('plan');

  const load = useCallback(async () => {
    try {
      const headers = await getBackendAuthHeaders();
      const [p, s] = await Promise.all([
        fetch(`${API}/v1/billing/plans`).then((r) => r.json()),
        fetch(`${API}/v1/billing/status`, { headers, cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
      ]);
      setPlans(p.plans || []);
      setStatus(s);
    } catch {
      setError('Could not load billing details.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (params.get('from') === 'signup' && requested) {
      setNotice(requested === 'enterprise'
        ? 'Your workspace is on the 7-day trial. Our team will contact you to set up Enterprise.'
        : 'Your workspace is ready on the 7-day trial. Complete payment below to activate your plan, or continue to the dashboard and pay later.');
    }
  }, [params, requested]);

  const buy = async (plan: Plan) => {
    setBusy(plan.id);
    setError(null);
    try {
      const headers = await getBackendAuthHeaders();
      const res = await fetch(`${API}/v1/billing/checkout`, { method: 'POST', headers, body: JSON.stringify({ plan: plan.id }) });
      const order = await res.json();
      if (!res.ok) throw new Error(order.error || 'Could not start payment.');
      await loadCheckout();
      if (!window.Razorpay) throw new Error('Razorpay Checkout did not load.');
      const rzp = new window.Razorpay({
        key: order.key_id,
        order_id: order.order_id,
        amount: order.amount_paise,
        currency: order.currency,
        name: 'CortexFlow',
        description: `${order.plan_name} · 30 days`,
        prefill: { email: workspace?.email || undefined, name: workspace?.fullName || undefined },
        theme: { color: '#e24b1b' },
        handler: async (r: RazorpayResponse) => {
          const verify = await fetch(`${API}/v1/billing/verify`, { method: 'POST', headers: await getBackendAuthHeaders(), body: JSON.stringify(r) });
          const body = await verify.json().catch(() => ({}));
          setBusy(null);
          if (!verify.ok) { setError(body.error || 'Payment received but not verified. Contact support with your payment id.'); return; }
          setNotice(`${order.plan_name} is active. Thank you.`);
          void load();
        },
        modal: { ondismiss: () => setBusy(null) },
      });
      rzp.on('payment.failed', (r) => { setBusy(null); setError(r.error?.description || 'The payment failed. You were not charged.'); });
      rzp.open();
    } catch (e) {
      setBusy(null);
      setError(e instanceof Error ? e.message : 'Could not start payment.');
    }
  };

  const statusBadge = status && ({
    active: <Badge tone="teal">Active</Badge>,
    trialing: <Badge tone="gold">Trial</Badge>,
    trial_ended: <Badge tone="danger">Trial ended</Badge>,
    expired: <Badge tone="danger">Expired</Badge>,
  } as Record<string, React.ReactNode>)[status.status];

  return (
    <Page>
      <PageHeader
        eyebrow="Settings"
        title="Billing"
        description="Your current plan and payments. Payments go through Razorpay; CortexFlow never sees card details."
        actions={params.get('from') === 'signup' ? <Link href="/" className="cf-btn-secondary !px-4 !py-2 text-sm">Continue to dashboard</Link> : undefined}
      />
      {notice && <Notice tone="success">{notice}</Notice>}
      {error && <ErrorState message={error} />}
      {loading ? (
        <Skeleton className="h-48" />
      ) : (
        <>
          <Section title="Current plan">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-semibold capitalize text-[var(--fg)]">{status?.plan === 'trial' ? '7-day free trial' : status?.plan || '—'}</span>
              {statusBadge}
              {status?.status === 'trialing' && status.trial_ends_at && <span className="text-[var(--fg-muted)]">Trial ends {new Date(status.trial_ends_at).toLocaleString('en-IN')}</span>}
              {status?.status === 'active' && status.current_period_end && <span className="text-[var(--fg-muted)]">Paid through {new Date(status.current_period_end).toLocaleDateString('en-IN')}</span>}
            </div>
          </Section>

          {!status?.billing_configured && (
            <Notice tone="warn">Online payment is not switched on yet. Use Contact us to start a paid plan and we will set it up with you.</Notice>
          )}
          {!isAdmin && <Notice>Only the workspace admin can change the plan.</Notice>}

          <div className="grid gap-4 md:grid-cols-3">
            {plans.map((p) => (
              <article key={p.id} className={`flex flex-col rounded-2xl border p-5 ${requested === p.id ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)]' : 'border-[var(--border)] bg-[var(--bg-elevated)]'}`}>
                <h3 className="font-serif text-2xl text-[var(--fg)]">{p.name}</h3>
                <p className="mt-1 flex-1 text-sm text-[var(--fg-muted)]">{p.tagline}</p>
                <p className="mt-4 text-lg font-semibold text-[var(--fg)]">{p.contactSales ? 'Custom' : p.amount_paise ? `${inr(p.amount_paise)} / 30 days` : 'Price not set yet'}</p>
                {p.contactSales || !status?.billing_configured ? (
                  <a href="mailto:hello@cortexflow.in?subject=CortexFlow%20plan" className="cf-btn-secondary mt-4 !py-2 text-sm">Contact us to start</a>
                ) : (
                  <button
                    type="button"
                    disabled={!isAdmin || !p.purchasable || busy !== null || (status?.status === 'active' && status.plan === p.id)}
                    onClick={() => void buy(p)}
                    className="cf-btn-primary mt-4 !py-2 text-sm"
                    title={!p.purchasable ? 'Online payment is not live yet' : undefined}
                  >
                    {busy === p.id ? 'Opening checkout…' : status?.status === 'active' && status.plan === p.id ? 'Current plan' : `Choose ${p.name}`}
                  </button>
                )}
              </article>
            ))}
          </div>
        </>
      )}
    </Page>
  );
}

export default function BillingPage() {
  return (
    <AppShell>
      <Suspense fallback={<Page><Skeleton className="h-48" /></Page>}>
        <BillingContent />
      </Suspense>
    </AppShell>
  );
}
