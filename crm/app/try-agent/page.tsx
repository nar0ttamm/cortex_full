'use client';

import Link from 'next/link';
import { AppShell } from '../components/AppShell';
import { Page, PageHeader, Notice } from '../components/ui';

export default function TryAgentPage() {
  return (
    <AppShell>
      <Page>
        <PageHeader title="Try the agent" description="Practice chat and test calls are turned off for now, because each one costs money on the AI service." />
        <Notice tone="info">Practice chat and test calls are turned off. Nothing on this page can call your phone.</Notice>
        <p className="text-sm text-[var(--fg-muted)]">
          You can still shape how the agent talks on the <Link href="/agent" className="font-medium text-[var(--accent)]">AI agent</Link> page, and what it knows on the <Link href="/knowledge" className="font-medium text-[var(--accent)]">Knowledge</Link> page.
        </p>
      </Page>
    </AppShell>
  );
}
