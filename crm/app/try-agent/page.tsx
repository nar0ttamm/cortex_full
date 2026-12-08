'use client';

import Link from 'next/link';
import { AppShell } from '../components/AppShell';
import { Page, PageHeader, Notice } from '../components/ui';

export default function TryAgentPage() {
  return (
    <AppShell>
      <Page>
        <PageHeader title="Try the agent" description="A practice chat would send every message to the paid AI service. That stays off until you choose to spend on it." />
        <Notice tone="info">Practice chat and “Call me” are off. Calling is also off for the whole product, so this button cannot dial your phone.</Notice>
        <p className="text-sm text-[var(--fg-muted)]">
          The live agent prompt, visit booking, and call safety rules are already in the product. They run only when a real call is allowed. Knowledge for the agent is on the <Link href="/knowledge" className="font-medium text-[var(--accent)]">Knowledge</Link> page.
        </p>
      </Page>
    </AppShell>
  );
}
