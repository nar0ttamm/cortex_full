import type { Metadata } from "next";
import { Instrument_Serif, Plus_Jakarta_Sans } from "next/font/google";
import { PageLoader } from "./components/PageLoader";
import { ScrollProgress } from "./components/ScrollProgress";
import { SITE_NAME, SITE_URL } from "./lib/site";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-plus-jakarta",
  subsets: ["latin"],
  display: "swap",
});

const instrument = Instrument_Serif({
  variable: "--font-instrument",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_NAME} — calling CRM that never clocks out`,
    template: `%s — ${SITE_NAME}`,
  },
  description:
    "CortexFlow AI calls every lead, qualifies conversations, books site visits, and keeps WhatsApp, email, and call history in one CRM for sales teams in India.",
  alternates: { canonical: "/" },
  icons: {
    icon: [{ url: "/favicon.png", type: "image/png" }],
    apple: "/favicon.png",
  },
  openGraph: {
    type: "website",
    url: SITE_URL,
    siteName: SITE_NAME,
    title: `${SITE_NAME} — calling CRM that never clocks out`,
    description:
      "AI calls your leads, qualifies them, and books the visit — while your team stays focused on closing.",
    images: [{ url: "/logo.png", alt: "CortexFlow AI logo" }],
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE_NAME} — calling CRM that never clocks out`,
    description:
      "AI calls your leads, qualifies them, and books the visit — while your team stays focused on closing.",
    images: ["/logo.png"],
  },
  robots: { index: true, follow: true },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${jakarta.variable} ${instrument.variable} antialiased`}>
        <ScrollProgress />
        <PageLoader />
        {children}
      </body>
    </html>
  );
}
