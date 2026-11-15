export const INDUSTRIES = [
  'Real Estate',
  'Education',
  'Healthcare',
  'Finance & Insurance',
  'Retail & E-commerce',
  'Technology',
  'Manufacturing',
  'Travel & Hospitality',
  'Automotive',
  'Other',
];

/** Signup details; validated by the API in backend/services/onboarding.js. */
export type BusinessDetails = {
  fullName: string;
  companyName: string;
  phone: string;
  position: string;
  industry: string;
  address: string;
  gstin: string;
  plan?: string;
};
