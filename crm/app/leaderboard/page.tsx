'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '../components/AppShell';
import { Page, PageHeader, ErrorState } from '../components/ui';
import { useWorkspace } from '../contexts/WorkspaceContext';

type Row = { name: string; leads: number; interested: number; confirmed: number };

export default function LeaderboardPage() {
  const { workspace } = useWorkspace();
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch('/api/stats', { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error || 'Could not load the leaderboard.');
        return;
      }
      setRows(body.overview?.team || []);
    })();
  }, []);

  const executive = workspace?.role === 'executive';
  const mine = rows.find((row) => row.name && workspace?.fullName && row.name === workspace.fullName);
  const rank = mine ? rows.filter((row) => row.leads > mine.leads).length + 1 : null;

  return (
    <AppShell>
      <Page>
        <PageHeader title="Leaderboard" description="Leads handled in the last 30 days. This page is not in the sidebar. Open it from Home or search." />
        {error && <ErrorState message={error} />}
        {executive && (
          <p className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4 text-sm text-[var(--fg)]">
            {workspace?.fullName || 'You'} {rank ? `are ranked ${rank} by leads handled.` : 'do not have a ranked card for this period yet.'}
          </p>
        )}
        {!executive && (
          <div className="overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)]">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-[var(--fg-muted)]">
                  <th className="px-4 py-3">Rank</th>
                  <th className="px-4 py-3">Person</th>
                  <th className="px-4 py-3 text-right">Leads</th>
                  <th className="px-4 py-3 text-right">Interested</th>
                  <th className="px-4 py-3 text-right">Confirmed</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={`${row.name}-${index}`} className="border-t border-[var(--border)]">
                    <td className="px-4 py-3 tabular-nums">{index + 1}</td>
                    <td className="px-4 py-3 font-medium">{row.name}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{row.leads}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{row.interested}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{row.confirmed}</td>
                  </tr>
                ))}
                {rows.length === 0 && !error && (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-[var(--fg-muted)]">No leads in this period.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        <Link href="/" className="text-sm font-medium text-[var(--accent)]">Back to Home</Link>
      </Page>
    </AppShell>
  );
}
