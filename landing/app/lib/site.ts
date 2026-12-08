export const CRM_URL = "https://crm.cortexflow.in";
export const CRM_SIGNIN = `${CRM_URL}/login`;
export const CRM_SIGNUP = `${CRM_URL}/signup`;
export const CONTACT_EMAIL = "hello@cortexflow.in";
export const SITE_NAME = "CortexFlow AI";
export const SITE_URL = "https://cortexflow.in";
export const BACKEND_URL = (process.env.NEXT_PUBLIC_BACKEND_URL || "https://cortex-backend-api.vercel.app").replace(/\/$/, "");

export const NAV_LINKS = [
  { label: "How it works", href: "/#how-it-works" },
  { label: "Languages", href: "/#languages" },
  { label: "Try the agent", href: "/try-agent" },
  { label: "FAQ", href: "/#faq" },
  { label: "Resources", href: "/resources" },
] as const;

export const FAQS = [
  {
    id: "01",
    q: "What is CortexFlow AI?",
    a: "CortexFlow AI is a calling CRM for sales teams. It dials new leads, qualifies the conversation, books a site visit, and keeps WhatsApp, email, and call history on one desk.",
  },
  {
    id: "02",
    q: "How fast does the AI call a new lead?",
    a: "When calling is switched on for a workspace, new consented leads can be dialled within about two minutes inside the calling window. Calling stays off until the workspace owner turns it on.",
  },
  {
    id: "03",
    q: "Which languages does the agent speak?",
    a: "English, Hindi, and Hinglish are first-class. Tamil, Telugu, and Marathi follow the caller’s language on the same stack and are measured on the eval bench.",
  },
  {
    id: "04",
    q: "Is my data isolated from other customers?",
    a: "Yes. Each workspace is tenant-isolated. Roles decide who sees which leads. The platform owner console never shows lead names, phones, or transcripts.",
  },
  {
    id: "05",
    q: "Can I try the agent before signing up?",
    a: "Yes. Open Try the agent on this site. Voice demo stays off until the platform turns it on; when voice is off you get a text chat against a fictional sample project that never touches real tenant data.",
  },
] as const;
