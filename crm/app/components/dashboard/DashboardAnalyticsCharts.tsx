'use client';

import Link from 'next/link';

export type Series = { label: string; value: number; color: string }[];

export const CHART_COLORS = ['var(--accent)', 'var(--teal)', 'var(--gold)', '#f06a3a', 'var(--fg-muted)', '#3d9d93'];

export function BarChart({ data, hrefFor }: { data: Series; hrefFor?: (label: string) => string | undefined }) {
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div className="flex h-40 items-end gap-1.5 pt-2 sm:gap-2" role="img" aria-label={data.map((d) => `${d.label}: ${d.value}`).join(', ')}>
      {data.map((d, i) => {
        const href = hrefFor?.(d.label);
        const inner = (
          <>
            <span className="text-[10px] font-semibold tabular-nums text-[var(--fg-muted)]">{d.value || ''}</span>
            <div className="flex w-full min-h-0 flex-1 items-end">
              <div
                className="w-full rounded-t-md transition-all duration-500"
                style={{ height: `${Math.max((d.value / max) * 100, 3)}%`, backgroundColor: d.color, opacity: d.value ? 1 : 0.25 }}
              />
            </div>
            <span className="line-clamp-2 text-center text-[10px] leading-tight text-[var(--fg-muted)]">{d.label}</span>
          </>
        );
        const cls = 'flex h-full min-w-0 flex-1 flex-col items-center gap-1.5';
        return href ? (
          <Link key={i} href={href} className={`${cls} rounded-lg hover:bg-[var(--bg-warm)]`}>{inner}</Link>
        ) : (
          <div key={i} className={cls}>{inner}</div>
        );
      })}
    </div>
  );
}

export function HorizontalBars({ data, hrefFor, total }: { data: Series; hrefFor?: (label: string) => string | undefined; total?: number }) {
  const max = Math.max(...data.map((d) => d.value), 1);
  const sum = total ?? data.reduce((s, d) => s + d.value, 0);
  return (
    <ul className="space-y-2.5">
      {data.map((d) => {
        const href = hrefFor?.(d.label);
        const row = (
          <>
            <div className="mb-1 flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-medium text-[var(--fg)]">{d.label}</span>
              <span className="shrink-0 tabular-nums text-[var(--fg-muted)]">
                <span className="font-semibold text-[var(--fg)]">{d.value.toLocaleString('en-IN')}</span>
                {sum > 0 && <span className="ml-1.5">{Math.round((d.value / sum) * 100)}%</span>}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-warm)]">
              <div className="h-full rounded-full" style={{ width: `${Math.max((d.value / max) * 100, 2)}%`, backgroundColor: d.color }} />
            </div>
          </>
        );
        return (
          <li key={d.label}>
            {href ? <Link href={href} className="block rounded-lg hover:opacity-80">{row}</Link> : row}
          </li>
        );
      })}
    </ul>
  );
}

export function Funnel({ steps, hrefFor }: { steps: Series; hrefFor?: (label: string) => string | undefined }) {
  const max = steps[0]?.value || 1;
  return (
    <ol className="space-y-2.5">
      {steps.map((s, i) => {
        const prev = i > 0 ? steps[i - 1].value : 0;
        const step = i > 0 && prev > 0 ? Math.round((s.value / prev) * 100) : null;
        const href = hrefFor?.(s.label);
        const body = (
          <>
            <div className="mb-1 flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[var(--fg)]">{s.label}</span>
              <span className="flex items-center gap-2 tabular-nums">
                {step !== null && <span className="text-[var(--fg-muted)]">{step}% of previous</span>}
                <span className="font-semibold text-[var(--fg)]">{s.value.toLocaleString('en-IN')}</span>
              </span>
            </div>
            <div className="h-6 overflow-hidden rounded-lg bg-[var(--bg-warm)]">
              <div className="h-full rounded-lg transition-all duration-700" style={{ width: `${Math.max((s.value / max) * 100, 2)}%`, backgroundColor: s.color }} />
            </div>
          </>
        );
        return <li key={s.label}>{href ? <Link href={href} className="block hover:opacity-90">{body}</Link> : body}</li>;
      })}
    </ol>
  );
}
