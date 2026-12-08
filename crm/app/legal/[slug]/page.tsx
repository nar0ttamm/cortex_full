import Link from 'next/link';
import { notFound } from 'next/navigation';

const PAGES: Record<string, { title: string; body: string[] }> = {
  terms: {
    title: 'Terms of Service',
    body: [
      'These terms govern use of CortexFlow AI.',
      'A workspace owner is responsible for the people they add, the leads they upload, and any calls the workspace places.',
      'Calling stays off until the owner turns it on.',
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    body: [
      'The CRM stores lead contact details, call outcomes, and appointment times for the sales team.',
      'People see only the leads their role allows.',
    ],
  },
  calling: {
    title: 'Acceptable Use and Calling Policy',
    body: [
      'Call only people your business has a lawful reason to call.',
      'If someone asks whether they are speaking to a person, the agent says it is an AI assistant.',
    ],
  },
  refunds: {
    title: 'Refund and Cancellation',
    body: [
      'Paid plans are not sold in the product yet. Contact us before a paid plan starts.',
      'The trial is 7 days.',
    ],
  },
  cookies: {
    title: 'Cookie notice',
    body: [
      'The CRM keeps a sign-in cookie and a night or day preference on this device.',
    ],
  },
};

export function generateStaticParams() {
  return Object.keys(PAGES).map((slug) => ({ slug }));
}

export default async function LegalPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = PAGES[slug];
  if (!page) notFound();
  return (
    <main className="mx-auto max-w-2xl px-4 py-16">
      <p className="rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-3 text-sm font-medium text-[var(--fg)]">
        Draft pending legal review. This is not legal advice.
      </p>
      <h1 className="mt-8 font-serif text-4xl text-[var(--fg)]">{page.title}</h1>
      <div className="mt-6 space-y-4 text-sm leading-relaxed text-[var(--fg-muted)]">
        {page.body.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
      </div>
      <Link href="/signup" className="mt-8 inline-block text-sm font-semibold text-[var(--accent)]">Back to signup</Link>
    </main>
  );
}
