/** Small brand marks for the Integrations hub (simplified, for recognition only). */

type P = { className?: string };
const box = 'h-10 w-10 shrink-0';

export function GoogleCalendarLogo({ className = box }: P) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <rect x="6" y="6" width="36" height="36" rx="5" fill="#fff" stroke="#dadce0" />
      <path d="M6 14a8 8 0 0 1 8-8h20a8 8 0 0 1 8 8v2H6z" fill="#4285F4" />
      <path d="M42 34v3a5 5 0 0 1-5 5h-3l8-8z" fill="#EA4335" />
      <text x="24" y="35" textAnchor="middle" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="15" fill="#4285F4">31</text>
    </svg>
  );
}

export function MetaLogo({ className = box }: P) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <rect width="48" height="48" rx="10" fill="#EAF2FF" />
      <path d="M13 30c0-6 3-11 6.5-11 2.4 0 4 2.3 6.4 6.6l1.8 3.2c1.6 2.8 2.8 4.2 4.4 4.2 2 0 3.4-2.4 3.4-6 0-3.9-1.8-7.1-4.2-7.1-1.6 0-2.9 1.3-4.3 3.4" fill="none" stroke="#0866FF" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M13 30c0 3 1.3 5 3.4 5 1.8 0 3-1.3 5.2-5.1" fill="none" stroke="#0866FF" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  );
}

export function GoogleAdsLogo({ className = box }: P) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <rect width="48" height="48" rx="10" fill="#F1F5FE" />
      <path d="M21.5 12.5 31 29" stroke="#FBBC04" strokeWidth="7" strokeLinecap="round" />
      <path d="M26.5 12.5 17 29" stroke="#4285F4" strokeWidth="7" strokeLinecap="round" />
      <circle cx="16" cy="33" r="4.5" fill="#34A853" />
    </svg>
  );
}

export function GmailLogo({ className = box }: P) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <rect width="48" height="48" rx="10" fill="#FDECEC" />
      <path d="M10 16.5 24 26l14-9.5V32a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3V16.5Z" fill="#fff" stroke="#EA4335" strokeWidth="2" />
      <path d="M10 16.5 24 26l14-9.5" fill="none" stroke="#EA4335" strokeWidth="2" />
      <path d="M10 16.5V32M38 16.5V32" stroke="#FBBC04" strokeWidth="2" />
    </svg>
  );
}

export function OutlookLogo({ className = box }: P) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <rect width="48" height="48" rx="10" fill="#E8F1FB" />
      <rect x="18" y="13" width="20" height="22" rx="2" fill="#0A66C2" />
      <rect x="9" y="16" width="16" height="16" rx="2" fill="#185ABD" />
      <text x="17" y="27.5" textAnchor="middle" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="11" fill="#fff">O</text>
    </svg>
  );
}

export function WhatsAppLogo({ className = box }: P) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <rect width="48" height="48" rx="10" fill="#E7F8EE" />
      <path d="M24 11a13 13 0 0 0-11.2 19.7L11 37l6.5-1.7A13 13 0 1 0 24 11Z" fill="#25D366" />
      <path d="M30.6 27.6c-.3.8-1.6 1.5-2.3 1.6-.6.1-1.3.1-4.2-1-3.6-1.4-5.9-5.1-6.1-5.3-.2-.3-1.4-1.9-1.4-3.7s.9-2.6 1.3-3c.3-.3.7-.4.9-.4h.7c.2 0 .5 0 .8.6l1 2.5c.1.2.1.5 0 .7l-.4.6-.5.5c-.2.2-.3.4-.1.7.2.4 1 1.6 2.2 2.7 1.5 1.3 2.7 1.7 3.1 1.9.4.2.6.1.8-.1l1.1-1.3c.3-.4.5-.3.8-.2l2.4 1.2c.4.2.6.3.7.4.1.2.1.8-.1 1.5Z" fill="#fff" />
    </svg>
  );
}

function Letter({ bg, fg, text, className = box }: { bg: string; fg: string; text: string; className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <rect width="48" height="48" rx="10" fill={bg} />
      <text x="24" y="30.5" textAnchor="middle" fontFamily="Arial, sans-serif" fontWeight="800" fontSize={text.length > 2 ? 12 : 17} fill={fg}>{text}</text>
    </svg>
  );
}

export function ZapierLogo({ className = box }: P) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <rect width="48" height="48" rx="10" fill="#FFF1EA" />
      <g stroke="#FF4F00" strokeWidth="4" strokeLinecap="round"><path d="M24 12v24M12 24h24M15.5 15.5l17 17M32.5 15.5l-17 17" /></g>
      <rect x="20" y="20" width="8" height="8" fill="#FFF1EA" />
    </svg>
  );
}

export function MakeLogo({ className = box }: P) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <rect width="48" height="48" rx="10" fill="#F4EDFF" />
      <g fill="#6D00CC"><rect x="13" y="16" width="5" height="17" rx="2.5" transform="rotate(-12 15 24)" /><rect x="21.5" y="15" width="5" height="18" rx="2.5" transform="rotate(-12 24 24)" /><rect x="30" y="15" width="5" height="18" rx="2.5" /></g>
    </svg>
  );
}

export const TypeformLogo = (p: P) => <Letter bg="#262627" fg="#fff" text="Tf" {...p} />;
export const TallyLogo = (p: P) => <Letter bg="#F5F5F5" fg="#111" text="T." {...p} />;
export const IndiaMartLogo = (p: P) => <Letter bg="#FDECEC" fg="#D32F2F" text="IM" {...p} />;
export const JustdialLogo = (p: P) => <Letter bg="#FFF3E0" fg="#F57C00" text="Jd" {...p} />;

export function WebhookLogo({ className = box }: P) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <rect width="48" height="48" rx="10" fill="var(--bg-warm)" />
      <circle cx="24" cy="24" r="10" fill="none" stroke="var(--fg-muted)" strokeWidth="2.5" />
      <path d="M14 24h20M24 14c3 3 4.5 6.3 4.5 10S27 31 24 34c-3-3-4.5-6.3-4.5-10S21 17 24 14Z" fill="none" stroke="var(--fg-muted)" strokeWidth="2.5" />
    </svg>
  );
}

export function SourceLogo({ sourceKey, className }: { sourceKey: string; className?: string }) {
  const map: Record<string, (p: P) => JSX.Element> = {
    zapier: ZapierLogo,
    make: MakeLogo,
    typeform: TypeformLogo,
    tally: TallyLogo,
    indiamart: IndiaMartLogo,
    justdial: JustdialLogo,
    meta_lead_ads: MetaLogo,
    google_lead_forms: GoogleAdsLogo,
    generic: WebhookLogo,
    website: WebhookLogo,
  };
  const Logo = map[sourceKey] || WebhookLogo;
  return <Logo className={className} />;
}
