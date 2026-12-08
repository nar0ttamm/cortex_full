'use client';

import { useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { BrandMark } from '../components/BrandMark';
import { ThemeToggle } from '../components/ThemeToggle';
import { INDUSTRIES, type BusinessDetails } from '@/lib/onboarding';

type FormData = BusinessDetails & { email: string; password: string };

const INITIAL: FormData = {
  fullName: '',
  companyName: '',
  phone: '',
  email: '',
  password: '',
  position: '',
  industry: '',
  address: '',
  gstin: '',
};

type PlanOption = { id: string; name: string; tagline: string; amount_paise: number | null; purchasable: boolean; contactSales?: boolean };

function priceLabel(p: PlanOption) {
  if (p.contactSales) return 'Talk to us';
  if (!p.amount_paise) return 'Price shown at checkout';
  return `${new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(p.amount_paise / 100)} / 30 days`;
}

function StepIndicator({ step }: { step: number }) {
  const labels = ['Account', 'Business', 'Plan'];
  return (
    <ol className="mb-8 flex items-center gap-2" aria-label="Signup progress">
      {labels.map((label, i) => {
        const s = i + 1;
        return (
          <li key={label} className="flex items-center gap-2">
            <span
              aria-current={s === step ? 'step' : undefined}
              className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${
                s < step
                  ? 'bg-[var(--accent)] text-white'
                  : s === step
                    ? 'border border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)]'
              }`}
            >
              {s < step ? '✓' : s}
            </span>
            <span className={`text-xs ${s === step ? 'font-semibold text-[var(--fg)]' : 'hidden text-[var(--fg-muted)] sm:inline'}`}>{label}</span>
            {s < labels.length && <span className={`h-px w-5 sm:w-10 ${s < step ? 'bg-[var(--accent)]' : 'bg-[var(--border)]'}`} />}
          </li>
        );
      })}
    </ol>
  );
}

function Field({
  id, label, type = 'text', value, onChange, placeholder, required = false, hint, autoComplete,
}: {
  id: string; label: string; type?: string; value: string; onChange: (v: string) => void;
  placeholder?: string; required?: boolean; hint?: string; autoComplete?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--fg-muted)]">
        {label} {required ? <span className="text-[var(--accent)]">*</span> : <span className="normal-case tracking-normal">(optional)</span>}
      </label>
      <input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoComplete={autoComplete} required={required} className="cf-input" />
      {hint && <p className="mt-1 text-[11px] text-[var(--fg-muted)]">{hint}</p>}
    </div>
  );
}

function SignupForm() {
  const params = useSearchParams();
  const [step, setStep] = useState(1);
  const [data, setData] = useState<FormData>(() => ({
    ...INITIAL,
    industry: INDUSTRIES.includes(params.get('industry') || '') ? (params.get('industry') as string) : '',
  }));
  const [plan, setPlan] = useState<string>(() => (['starter', 'growth', 'enterprise'].includes(params.get('plan') || '') ? (params.get('plan') as string) : 'trial'));
  const [plans, setPlans] = useState<PlanOption[]>([]);

  useEffect(() => {
    const api = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');
    fetch(`${api}/v1/billing/plans`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setPlans(d?.plans || []))
      .catch(() => setPlans([]));
  }, []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [confirmEmail, setConfirmEmail] = useState(false);

  const set = (field: keyof FormData) => (v: string) => setData((d) => ({ ...d, [field]: v }));

  function validateAccount() {
    if (!data.fullName.trim()) return 'Enter your full name.';
    if (!/^\S+@\S+\.\S+$/.test(data.email.trim())) return 'Enter a valid email address.';
    if (data.password.length < 8) return 'Use a password of at least 8 characters.';
    if (data.phone.replace(/\D/g, '').length < 10) return 'Enter a phone number with country code.';
    return null;
  }

  function validateBusiness() {
    if (!data.companyName.trim()) return 'Enter your company name.';
    if (!data.industry) return 'Select your industry.';
    if (data.gstin && !/^[0-9A-Z]{15}$/i.test(data.gstin.trim())) return 'A GSTIN has 15 letters and digits.';
    return null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const invalid = validateBusiness();
    if (invalid) { setError(invalid); setStep(2); return; }
    setLoading(true);
    setError('');

    const business: BusinessDetails = {
      fullName: data.fullName.trim(),
      companyName: data.companyName.trim(),
      phone: data.phone.trim(),
      position: data.position.trim(),
      industry: data.industry,
      address: data.address.trim(),
      gstin: data.gstin.trim().toUpperCase(),
      plan,
    };

    try {
      const supabase = createClient();
      const { data: authData, error: signUpError } = await supabase.auth.signUp({
        email: data.email.trim(),
        password: data.password,
        options: {
          // Kept on the account so setup can finish after email confirmation.
          data: { full_name: business.fullName, onboarding: business },
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(plan === 'trial' ? '/welcome' : `/welcome?plan=${plan}`)}`,
        },
      });
      if (signUpError) throw new Error(signUpError.message);
      if (!authData.user) throw new Error('We could not create your account. Try again.');

      if (!authData.session) {
        setConfirmEmail(true);
        setLoading(false);
        return;
      }

      const res = await fetch('/api/onboarding/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(business),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Your account was created, but the workspace was not. Sign in to finish setup.');

      window.location.assign(plan === 'trial' ? '/?welcome=1' : `/billing?plan=${plan}&from=signup`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setLoading(false);
    }
  }

  if (confirmEmail) {
    return (
      <div className="text-center">
        <h2 className="font-serif text-2xl text-[var(--fg)]">Confirm your email</h2>
        <p className="mt-2 text-sm text-[var(--fg-muted)]">
          We sent a confirmation link to <span className="font-semibold text-[var(--fg)]">{data.email}</span>. Open it to finish creating {data.companyName || 'your workspace'}.
        </p>
        <p className="mt-4 text-xs text-[var(--fg-muted)]">Your business details are saved. You will not need to enter them again.</p>
        <Link href="/login" className="cf-btn-secondary mt-6 inline-flex">Go to sign in</Link>
      </div>
    );
  }

  return (
    <>
      <StepIndicator step={step} />
      {error && (
        <div role="alert" className="mb-5 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </div>
      )}

      {step === 1 && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const invalid = validateAccount();
            if (invalid) { setError(invalid); return; }
            setError('');
            setStep(2);
          }}
        >
          <h2 className="mb-2 font-serif text-2xl text-[var(--fg)]">Create your account</h2>
          <Field id="su-name" label="Full name" value={data.fullName} onChange={set('fullName')} placeholder="Your name" required autoComplete="name" />
          <Field id="su-email" label="Work email" type="email" value={data.email} onChange={set('email')} placeholder="you@company.com" required autoComplete="email" />
          <Field id="su-password" label="Password" type="password" value={data.password} onChange={set('password')} placeholder="At least 8 characters" required autoComplete="new-password" />
          <Field id="su-phone" label="Phone" type="tel" value={data.phone} onChange={set('phone')} placeholder="+91 98765 43210" required hint="Include the country code." autoComplete="tel" />
          <button type="submit" className="cf-btn-primary mt-2 w-full">Continue</button>
        </form>
      )}

      {step === 2 && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const invalid = validateBusiness();
            if (invalid) { setError(invalid); return; }
            setError('');
            setStep(3);
          }}
        >
          <h2 className="mb-2 font-serif text-2xl text-[var(--fg)]">About your business</h2>
          <Field id="su-company" label="Company name" value={data.companyName} onChange={set('companyName')} placeholder="Acme Real Estate" required autoComplete="organization" />
          <div>
            <label htmlFor="su-industry" className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--fg-muted)]">
              Industry <span className="text-[var(--accent)]">*</span>
            </label>
            <select id="su-industry" value={data.industry} onChange={(e) => set('industry')(e.target.value)} className="cf-input" required>
              <option value="">Select industry…</option>
              {INDUSTRIES.map((ind) => <option key={ind} value={ind}>{ind}</option>)}
            </select>
          </div>
          <Field id="su-position" label="Your role" value={data.position} onChange={set('position')} placeholder="Founder, Sales head…" autoComplete="organization-title" />
          <Field id="su-address" label="City or address" value={data.address} onChange={set('address')} placeholder="Pune, Maharashtra" />
          <Field id="su-gstin" label="GSTIN" value={data.gstin} onChange={set('gstin')} placeholder="22AAAAA0000A1Z5" hint="Used on invoices. You can add it later in Settings." />
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={() => { setError(''); setStep(1); }} className="cf-btn-secondary flex-1">Back</button>
            <button type="submit" className="cf-btn-primary flex-[2]">Continue</button>
          </div>
        </form>
      )}

      {step === 3 && (
        <form className="space-y-4" onSubmit={handleSubmit}>
          <h2 className="mb-1 font-serif text-2xl text-[var(--fg)]">Choose how to start</h2>
          <p className="text-sm text-[var(--fg-muted)]">You can change plans later from Plan &amp; billing.</p>
          <fieldset className="space-y-2">
            <legend className="sr-only">Plan</legend>
            {[
              { id: 'trial', name: '3-day free trial', tagline: 'Full workspace for 3 days. No payment details needed.', price: 'Free' },
              ...(plans.length ? plans : [
                { id: 'starter', name: 'Starter', tagline: 'Small teams starting with AI calling.', amount_paise: null, purchasable: false },
                { id: 'growth', name: 'Growth', tagline: 'Growing sales teams with integrations and assignment.', amount_paise: null, purchasable: false },
                { id: 'enterprise', name: 'Enterprise', tagline: 'Custom limits and onboarding with our team.', amount_paise: null, purchasable: false, contactSales: true },
              ] as PlanOption[]).map((p) => ({ id: p.id, name: p.name, tagline: p.tagline, price: priceLabel(p) })),
            ].map((opt) => (
              <label
                key={opt.id}
                className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition-colors ${
                  plan === opt.id ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)]' : 'border-[var(--border)] hover:border-[var(--accent)]/30'
                }`}
              >
                <input type="radio" name="plan" value={opt.id} checked={plan === opt.id} onChange={() => setPlan(opt.id)} className="mt-1 accent-[var(--accent)]" />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--fg)]">{opt.name}</span>
                    <span className="text-xs font-semibold text-[var(--accent)]">{opt.price}</span>
                  </span>
                  <span className="mt-0.5 block text-xs text-[var(--fg-muted)]">{opt.tagline}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="text-[11px] text-[var(--fg-muted)]">
            {plan === 'trial'
              ? 'Your workspace is ready as soon as you finish. No card is collected.'
              : plan === 'enterprise'
                ? 'Your workspace starts on the 3-day trial while our team sets up Enterprise with you.'
                : 'Your workspace starts on the 7-day trial. You will be taken to secure payment next; you can also pay later.'}
          </p>
          <div className="flex gap-3 pt-1">
            <button type="button" onClick={() => { setError(''); setStep(2); }} className="cf-btn-secondary flex-1">Back</button>
            <button type="submit" disabled={loading} className="cf-btn-primary flex-[2]">
              {loading ? 'Creating your workspace…' : plan === 'trial' ? 'Start free trial' : 'Create workspace'}
            </button>
          </div>
        </form>
      )}

      <p className="mt-6 text-center text-sm text-[var(--fg-muted)]">
        Already have an account?{' '}
        <Link href="/login" className="font-semibold text-[var(--accent)] hover:text-[var(--accent-hover)]">Sign in</Link>
      </p>
    </>
  );
}

export default function SignupPage() {
  return (
    <div className="relative min-h-screen overflow-hidden bg-[var(--bg)] px-4 py-12">
      <div className="pointer-events-none absolute -left-[10%] top-[-18%] h-[520px] w-[520px] rounded-full bg-[var(--accent-soft)] blur-[120px]" />
      <div className="pointer-events-none absolute -right-[8%] bottom-[-16%] h-[420px] w-[420px] rounded-full bg-[var(--teal-soft)] blur-[100px]" />
      <div className="absolute right-4 top-4 z-20"><ThemeToggle /></div>
      <div className="relative z-10 mx-auto w-full max-w-lg">
        <div className="mb-8 text-center">
          <div className="mb-5 flex justify-center"><BrandMark href="https://www.cortexflow.in" /></div>
          <h1 className="font-serif text-4xl leading-tight">Start with CortexFlow</h1>
          <p className="mt-2 text-sm text-[var(--fg-muted)]">Three short steps, then you are in your CRM.</p>
        </div>
        <div className="cf-card p-5 shadow-[var(--shadow-md)] sm:p-8">
          <Suspense fallback={null}><SignupForm /></Suspense>
        </div>
        <p className="mt-4 text-center text-xs text-[var(--fg-muted)]">
          <Link href="/legal/terms">Terms</Link>
          {' · '}
          <Link href="/legal/privacy">Privacy</Link>
          {' · '}
          <Link href="/legal/calling">Calling policy</Link>
          {' · Draft pending legal review'}
        </p>
      </div>
    </div>
  );
}
