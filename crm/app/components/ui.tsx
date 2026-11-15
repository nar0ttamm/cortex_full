'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';

/** Shared CRM building blocks. All colours come from the brand tokens in globals.css. */

export function Page({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className={`mx-auto w-full space-y-6 px-4 py-6 sm:px-6 lg:px-8 ${wide ? 'max-w-[1500px]' : 'max-w-7xl'}`}>
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
      <div className="min-w-0 xl:max-w-xl">
        {eyebrow && <p className="eyebrow mb-1.5">{eyebrow}</p>}
        <h1 className="font-serif text-3xl leading-tight text-[var(--fg)]">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-[var(--fg-muted)]">{description}</p>}
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Section({
  title,
  description,
  actions,
  children,
  className = '',
}: {
  title?: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`cf-card overflow-hidden ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold text-[var(--fg)]">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-[var(--fg-muted)]">{description}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

type Tone = 'default' | 'accent' | 'teal' | 'gold' | 'danger';

const TONE_TEXT: Record<Tone, string> = {
  default: 'text-[var(--fg)]',
  accent: 'text-[var(--accent)]',
  teal: 'text-[var(--teal)]',
  gold: 'text-[var(--gold)]',
  danger: 'text-red-600 dark:text-red-400',
};

export function Metric({
  label,
  value,
  hint,
  tone = 'default',
  href,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: Tone;
  href?: string;
}) {
  const body = (
    <>
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--fg-muted)]">{label}</p>
      <p className={`mt-1.5 font-serif text-[1.75rem] leading-none tabular-nums ${TONE_TEXT[tone]}`}>{value}</p>
      {hint && <p className="mt-1.5 text-xs text-[var(--fg-muted)]">{hint}</p>}
    </>
  );
  const cls = 'block rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-4 shadow-[var(--shadow-sm)]';
  return href ? (
    <Link href={href} className={`${cls} transition-colors hover:border-[var(--accent)]/40`}>{body}</Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function MetricGroup({ title, children, columns = 4 }: { title: string; children: ReactNode; columns?: 3 | 4 | 5 }) {
  const grid = columns === 5 ? 'lg:grid-cols-5' : columns === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4';
  return (
    <div>
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--fg-muted)]">{title}</h2>
      <div className={`grid grid-cols-2 gap-3 sm:grid-cols-3 ${grid}`}>{children}</div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border)] px-6 py-12 text-center">
      <p className="text-sm font-semibold text-[var(--fg)]">{title}</p>
      {description && <p className="mt-1 max-w-md text-sm text-[var(--fg-muted)]">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
      <span>{message}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="rounded-full border border-current px-3 py-1 text-xs font-semibold">
          Retry
        </button>
      )}
    </div>
  );
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' | 'success' }) {
  const cls = {
    info: 'border-[var(--border)] bg-[var(--bg-warm)] text-[var(--fg)]',
    warn: 'border-[var(--gold)]/30 bg-[var(--gold-soft)] text-[var(--fg)]',
    success: 'border-[var(--teal)]/30 bg-[var(--teal-soft)] text-[var(--fg)]',
  }[tone];
  return <div className={`rounded-2xl border px-4 py-3 text-sm ${cls}`}>{children}</div>;
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-[var(--bg-warm)] ${className}`} />;
}

export function Badge({ children, tone = 'default' }: { children: ReactNode; tone?: Tone | 'muted' }) {
  const cls = {
    default: 'bg-[var(--bg-warm)] text-[var(--fg)]',
    muted: 'bg-[var(--bg-warm)] text-[var(--fg-muted)]',
    accent: 'bg-[var(--accent-soft)] text-[var(--accent)]',
    teal: 'bg-[var(--teal-soft)] text-[var(--teal)]',
    gold: 'bg-[var(--gold-soft)] text-[var(--gold)]',
    danger: 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300',
  }[tone];
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${cls}`}>{children}</span>;
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; count?: number }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] p-1">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="tab"
          aria-selected={value === opt.value}
          onClick={() => onChange(opt.value)}
          className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
            value === opt.value ? 'bg-[var(--accent)] text-white' : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
          }`}
        >
          {opt.label}
          {typeof opt.count === 'number' && <span className="ml-1.5 tabular-nums opacity-80">{opt.count.toLocaleString('en-IN')}</span>}
        </button>
      ))}
    </div>
  );
}

export function fmtNumber(n: number | null | undefined) {
  return typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString('en-IN') : '—';
}

export function fmtPct(num: number, den: number) {
  if (!den) return '—';
  return `${Math.round((num / den) * 1000) / 10}%`;
}
