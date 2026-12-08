import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

const PAGES: Record<string, { title: string; body: string[] }> = {
  terms: {
    title: "Terms of Service",
    body: [
      "These terms govern use of CortexFlow AI, a calling and CRM product for sales teams in India.",
      "A workspace owner is responsible for the people they add, the leads they upload, and the calls their workspace places.",
      "Calling stays off until the owner turns it on. CortexFlow does not place calls, send WhatsApp messages, or send email on its own while those switches are off.",
      "The product is provided as available. Outages, carrier failures, and third-party AI services can interrupt a call.",
    ],
  },
  privacy: {
    title: "Privacy Policy",
    body: [
      "CortexFlow stores workspace data, lead contact details, call outcomes, and appointment times so the sales team can work.",
      "Passwords are handled by the sign-in service. Staff of a workspace see only the leads their role allows.",
      "The platform owner does not use lead names, phone numbers, or call transcripts in the owner console.",
      "You can ask for a copy or deletion of your workspace data by emailing the address on the contact page.",
    ],
  },
  calling: {
    title: "Acceptable Use and Calling Policy",
    body: [
      "Call only people your business has a lawful reason to call. Do not upload purchased lists you are not allowed to use.",
      "The agent must say it is an AI assistant if the person asks. It must not pretend to be a human.",
      "Calling hours default to Monday to Saturday, 9:00 to 20:00 India time. A person can still place a manual call outside that window only after confirming it.",
      "Stop calling a person who asks you to stop. Not-interested outcomes do not send a follow-up message.",
    ],
  },
  refunds: {
    title: "Refund and Cancellation",
    body: [
      "Paid plans are not sold inside the product yet. The screen says to contact us before a paid plan starts.",
      "The trial is 7 days. Cancelling means asking us to close the workspace. We do not charge a fee to close a trial.",
      "If a paid plan is agreed later, the refund terms in that agreement replace this notice.",
    ],
  },
  cookies: {
    title: "Cookie notice",
    body: [
      "The CRM keeps a sign-in cookie so you stay logged in, and a local setting for night or day mode.",
      "The marketing site does not run an advertising cookie.",
      "Blocking cookies will sign you out of the CRM.",
    ],
  },
};

export function generateStaticParams() {
  return Object.keys(PAGES).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const page = PAGES[slug];
  return { title: page ? `${page.title} — CortexFlow AI` : "Legal — CortexFlow AI" };
}

export default async function LegalPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = PAGES[slug];
  if (!page) notFound();
  return (
    <main className="container-page py-16">
      <p className="rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-3 text-sm font-medium text-[var(--fg)]">
        Draft pending legal review. This is not legal advice.
      </p>
      <h1 className="mt-8 font-serif text-4xl">{page.title}</h1>
      <div className="mt-6 max-w-2xl space-y-4 text-sm leading-relaxed text-[var(--fg-muted)]">
        {page.body.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
      </div>
      <Link href="/" className="mt-8 inline-block text-sm font-semibold">Back to CortexFlow</Link>
    </main>
  );
}
