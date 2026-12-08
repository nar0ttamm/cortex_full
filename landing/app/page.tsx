import Link from "next/link";
import { AgentOrbitVisual } from "./components/AgentOrbitVisual";
import { BookDemoButton } from "./components/BookDemoButton";
import { FaqAccordion } from "./components/FaqAccordion";
import { FeatureBento } from "./components/FeatureBento";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { HeroBackground } from "./components/HeroBackground";
import { HowItWorks } from "./components/HowItWorks";
import { IndustryGallery } from "./components/IndustryGallery";
import { LanguagesSection } from "./components/LanguagesSection";
import { LeadCallVisitFlow } from "./components/LeadCallVisitFlow";
import { MetricsStrip } from "./components/MetricsStrip";
import { PipelineInfographic } from "./components/PipelineInfographic";
import { PricingCarousel } from "./components/PricingCarousel";
import { ScrollReveal } from "./components/ScrollReveal";
import { SectionReveal } from "./components/SectionReveal";
import { SecuritySection } from "./components/SecuritySection";
import { UseCases } from "./components/UseCases";
import { CalendarMark, GmailMark, PhoneMark, WhatsAppMark } from "./components/BrandMarks";
import { IconArrow } from "./components/icons";
import { CONTACT_EMAIL, FAQS, SITE_NAME, SITE_URL } from "./lib/site";

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      name: SITE_NAME,
      url: SITE_URL,
      email: CONTACT_EMAIL,
      logo: `${SITE_URL}/logo.png`,
    },
    {
      "@type": "SoftwareApplication",
      name: SITE_NAME,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      url: SITE_URL,
      description:
        "AI calling CRM that dials leads, qualifies conversations, and books site visits for sales teams in India.",
    },
    {
      "@type": "FAQPage",
      mainEntity: FAQS.map((faq) => ({
        "@type": "Question",
        name: faq.q,
        acceptedAnswer: { "@type": "Answer", text: faq.a },
      })),
    },
  ],
};

export default function Home() {
  return (
    <div className="min-h-screen">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Header />
      <main>
        <section className="relative overflow-hidden px-4 pb-16 pt-28 md:px-6 md:pb-28 md:pt-40">
          <HeroBackground />
          <div className="relative z-10 mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-[1.05fr_0.95fr]">
            <div>
              <ScrollReveal>
                <p className="eyebrow">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                  CortexFlow AI
                </p>
              </ScrollReveal>
              <ScrollReveal delay={60}>
                <h1 className="mt-5 font-serif text-[2.6rem] leading-[1.05] tracking-tight sm:text-5xl md:text-6xl lg:text-[4.25rem]">
                  The agentic sales floor that
                  <span className="italic text-[var(--accent)]"> never clocks out.</span>
                </h1>
              </ScrollReveal>
              <ScrollReveal delay={120}>
                <p className="mt-5 max-w-xl text-base leading-relaxed text-[var(--fg-muted)] md:text-lg">
                  Call every lead, qualify the conversation, and book the site visit — with WhatsApp, email, and voice on one desk.
                </p>
              </ScrollReveal>
              <ScrollReveal delay={180}>
                <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <Link href="/try-agent" className="btn-primary">
                    Try the agent
                    <IconArrow className="h-4 w-4" />
                  </Link>
                  <Link href="/get-started" className="btn-secondary">
                    Get started
                  </Link>
                  <BookDemoButton />
                </div>
              </ScrollReveal>
              <ScrollReveal delay={240}>
                <div className="mt-8 flex flex-wrap items-center gap-3">
                  <span className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--fg-muted)]">Works with</span>
                  {[WhatsAppMark, GmailMark, CalendarMark, PhoneMark].map((Mark, i) => (
                    <span key={i} className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)] bg-white">
                      <Mark className="h-5 w-5" />
                    </span>
                  ))}
                </div>
              </ScrollReveal>
            </div>
            <ScrollReveal delay={80}>
              <AgentOrbitVisual />
            </ScrollReveal>
          </div>
        </section>

        <section className="px-4 pb-10 md:px-6">
          <div className="container-page">
            <MetricsStrip />
          </div>
        </section>

        <section className="px-4 pb-8 md:px-6">
          <div className="container-page">
            <LeadCallVisitFlow />
          </div>
        </section>

        <section id="product" className="px-4 py-16 md:px-6 md:py-24">
          <SectionReveal>
            <div className="container-page">
              <p className="eyebrow">Product</p>
              <h2 className="mt-3 max-w-3xl font-serif text-4xl leading-tight md:text-5xl">
                Calling, context, and conversion <span className="italic text-[var(--accent)]">in one composition.</span>
              </h2>
              <div className="mt-10">
                <FeatureBento />
              </div>
            </div>
          </SectionReveal>
        </section>

        <section id="how-it-works" className="px-4 py-16 md:px-6 md:py-24">
          <SectionReveal>
            <div className="container-page">
              <p className="eyebrow">How it works</p>
              <h2 className="mt-3 max-w-2xl font-serif text-4xl leading-tight md:text-5xl">
                Three moves. <span className="italic text-[var(--accent)]">No extra tools.</span>
              </h2>
              <div className="mt-10">
                <HowItWorks />
              </div>
            </div>
          </SectionReveal>
        </section>

        <section className="bg-[var(--bg-warm)] px-4 py-16 md:px-6 md:py-24">
          <SectionReveal>
            <div className="container-page">
              <PipelineInfographic />
            </div>
          </SectionReveal>
        </section>

        <section className="px-4 py-16 md:px-6 md:py-24">
          <SectionReveal>
            <div className="container-page">
              <p className="eyebrow">Use cases</p>
              <h2 className="mt-3 max-w-2xl font-serif text-4xl leading-tight md:text-5xl">
                Built first for <span className="italic text-[var(--accent)]">real estate sales floors.</span>
              </h2>
              <div className="mt-10">
                <UseCases />
              </div>
              <div className="mt-10">
                <IndustryGallery />
              </div>
            </div>
          </SectionReveal>
        </section>

        <section id="languages" className="bg-[var(--bg-warm)] px-4 py-16 md:px-6 md:py-24">
          <SectionReveal>
            <div className="container-page">
              <LanguagesSection />
            </div>
          </SectionReveal>
        </section>

        <section id="security" className="bg-[var(--bg-warm)] px-4 py-16 md:px-6 md:py-24">
          <SectionReveal>
            <div className="container-page">
              <SecuritySection />
            </div>
          </SectionReveal>
        </section>

        <section id="pricing" className="px-4 py-16 md:px-6 md:py-24">
          <SectionReveal>
            <div className="container-page">
              <p className="eyebrow">Pricing</p>
              <h2 className="mt-3 font-serif text-4xl md:text-5xl">
                Simple on purpose. <span className="italic text-[var(--accent)]">Start on a trial.</span>
              </h2>
              <p className="mt-4 max-w-xl text-[var(--fg-muted)]">
                Choose a workspace size. Numbers are confirmed during onboarding — no surprise SKUs.
              </p>
              <PricingCarousel />
            </div>
          </SectionReveal>
        </section>

        <section id="faq" className="px-4 py-16 md:px-6 md:py-24">
          <SectionReveal>
            <div className="container-page grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
              <div>
                <p className="eyebrow">FAQ</p>
                <h2 className="mt-3 font-serif text-4xl leading-tight md:text-5xl">
                  Straight answers, <span className="italic text-[var(--accent)]">no theatre.</span>
                </h2>
                <p className="mt-4 text-[var(--fg-muted)]">
                  Prefer a human? Request a demo or write to the team.
                </p>
                <div className="mt-6">
                  <BookDemoButton className="btn-primary" label="Request a demo" />
                </div>
              </div>
              <FaqAccordion />
            </div>
          </SectionReveal>
        </section>

        <section id="contact" className="px-4 pb-20 md:px-6">
          <SectionReveal>
            <div className="container-page relative overflow-hidden rounded-[2rem] bg-[var(--bg-ink)] px-6 py-12 text-white md:px-14 md:py-16">
              <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(226,75,27,0.55),transparent_68%)] blur-2xl" />
              <div className="pointer-events-none absolute -bottom-20 left-10 h-56 w-56 rounded-full bg-[radial-gradient(circle,rgba(26,107,99,0.45),transparent_68%)] blur-2xl" />
              <div className="relative z-10 grid items-center gap-8 md:grid-cols-[1.3fr_0.7fr]">
                <div>
                  <h2 className="font-serif text-4xl leading-tight md:text-5xl">
                    Ready when the next lead lands.
                  </h2>
                  <p className="mt-4 max-w-xl text-white/75">
                    Try the agent, start a workspace, or write to the team for a custom rollout.
                  </p>
                </div>
                <div className="flex flex-col gap-3">
                  <Link href="/try-agent" className="inline-flex items-center justify-center rounded-full bg-[var(--accent)] px-6 py-3.5 text-sm font-bold text-white">
                    Try the agent
                  </Link>
                  <Link href="/get-started" className="inline-flex items-center justify-center rounded-full border border-white/25 px-6 py-3.5 text-sm font-bold text-white">
                    Get started
                  </Link>
                  <a
                    href={`mailto:${CONTACT_EMAIL}`}
                    className="inline-flex items-center justify-center rounded-full border border-white/25 px-6 py-3.5 text-sm font-bold text-white"
                  >
                    {CONTACT_EMAIL}
                  </a>
                </div>
              </div>
            </div>
          </SectionReveal>
        </section>
      </main>
      <Footer />
    </div>
  );
}
