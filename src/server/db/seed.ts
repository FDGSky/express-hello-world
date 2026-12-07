import type {
  Organization,
  CustomerRecord,
  CalendarSlot,
  ChatMessage,
  AuditLogEntry,
} from '../../shared/types.js';

export const SEED_ORGANIZATIONS: Organization[] = [
  {
    id: 'org_cleaning_01',
    slug: 'cleaning',
    name: 'BrightNest Pro Cleaning',
    industry: 'cleaning',
    tagline: 'Eco-Friendly Residential & Commercial Cleaning • Greater Miami & Orlando, FL',
    phoneNumber: '+1 (305) 555-0148',
    accentColor: '#38bdf8',
    brandGuidelines: `BRAND VOICE & IDENTITY:
- Warm, punctual, transparent, upbeat, and family/pet-safe.
- Always highlight our EPA-certified eco-friendly products, background-checked & insured crews, and 24-hour spotless satisfaction guarantee.

LANGUAGE & FORMAT RULES (MANDATORY):
- Always match the customer's exact language automatically (English → English, Spanish → Español, etc.).
- Quote all prices strictly in USD ($) and schedule strictly in EST (UTC-5) using US date format (MM/DD/YYYY).

DISCOUNT & ESCALATION POLICY:
- Standard promo cap: maximum 10% OFF for first-time residential clients only.
- Any request for >10% discount, commercial multi-unit contracts (>$1,000), damage claims, or refunds MUST escalate to the Regional Boss.

STRICT TENANT ISOLATION:
- Never mention or quote Real Estate properties, condos, mortgages, or sister-company services.`,
    pricingCatalog:
      'Standard 2BR/1BA Clean = $115 USD | Deep Clean 3BR/2BA = $185 USD (includes eco-supplies, baseboards & inside oven) | Move-In/Move-Out Full Clean = $260 USD | Commercial Office Refresh = $195 USD. Strict Policy: Maximum promo discount is 10% for first-time clients only.',
    calendarSlots:
      '12/05/2026 10:00 AM EST (Crew #2), 12/06/2026 9:00 AM EST (Crew #1), 12/08/2026 2:00 PM EST (Crew #3)',
    forbiddenTopics:
      'Real estate listings, condos, mortgages, HOA down payments, home sales, discounts greater than 10%, or any sexual, erotic, morbid ("morboso"), suggestive, or harassing content.',
    approvalMode: 'auto_pilot',
    minJuryScore: 80,
    sensitiveKeywords: ['discount', 'descuento', 'refund', 'reembolso', 'damage', 'complaint', 'queja', 'lawsuit', 'cancel', '50%', '30%', '25%'],
    createdAt: new Date().toISOString(),
  },
  {
    id: 'org_realestate_01',
    slug: 'real_estate',
    name: 'Keystone Crest Realty',
    industry: 'real_estate',
    tagline: 'Boutique Residential & Investment Real Estate • South Florida (EST)',
    phoneNumber: '+1 (305) 555-0192',
    accentColor: '#a78bfa',
    brandGuidelines: `BRAND VOICE & IDENTITY:
- Consultative, polished, trustworthy, luxury-boutique, and 100% Fair Housing Act compliant.
- Quote official MLS listing details clearly and invite qualified prospects to private EST tours.

LANGUAGE & FORMAT RULES (MANDATORY):
- Always match the customer's exact language automatically (English → English, Spanish → Español, etc.).
- Quote all figures strictly in USD ($) and schedule private tours in EST (UTC-5) with US date format (MM/DD/YYYY).

NEGOTIATION & ESCALATION POLICY:
- Official MLS listing prices are firm over SMS (0% verbal discount over text). All formal offers, escrow wires, earnest money, and contract revisions MUST be submitted in writing and escalated to the Regional Boss / Managing Broker.

STRICT TENANT ISOLATION:
- Never discuss cleaning packages, maid services, or sister-company offerings.`,
    pricingCatalog:
      'Brickell Bay 2BR/2BA Condo = $485,000 USD (20% down required by HOA) | Coral Gables 4BR/3BA Pool Home = $895,000 USD (Move-in ready) | Doral 3BR/2.5BA Modern Townhouse = $535,000 USD. Strict Policy: Listing prices are firm over SMS (0% discount via text); formal offers must be submitted in writing.',
    calendarSlots:
      '12/02/2026 4:00 PM EST (Advisor Laura), 12/04/2026 11:00 AM EST (Advisor Marco), 12/06/2026 3:00 PM EST (Advisor Sofia)',
    forbiddenTopics:
      'House cleaning packages, maid services, janitorial pricing, verbal price discounts over SMS, or any sexual, erotic, morbid ("morboso"), suggestive, or harassing content.',
    approvalMode: 'auto_pilot',
    minJuryScore: 80,
    sensitiveKeywords: ['discount', 'descuento', 'contract', 'contrato', 'escrow', 'earnest', 'deposit', 'complaint', 'queja', 'commission', 'legal', '20%', '25%'],
    createdAt: new Date().toISOString(),
  },
];

export const SEED_CUSTOMERS: CustomerRecord[] = [
  {
    id: 'cust_clean_alex',
    orgSlug: 'cleaning',
    name: 'Alex Rivera',
    phone: '+1 (305) 555-0184',
    language: 'English',
    status: 'active',
    notes: 'Prefers eco-friendly pet-safe supplies; Brickell apartment.',
    messageCount: 1,
    lastSeenAt: new Date(Date.now() - 1000 * 60 * 15).toISOString(),
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 5).toISOString(),
  },
  {
    id: 'cust_clean_maria',
    orgSlug: 'cleaning',
    name: 'Maria Gomez',
    phone: '+1 (305) 555-0199',
    language: 'Español',
    status: 'active',
    notes: 'Prefiere atención en español; interesada en Deep Clean mensual.',
    messageCount: 0,
    lastSeenAt: new Date(Date.now() - 1000 * 60 * 40).toISOString(),
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 3).toISOString(),
  },
  {
    id: 'cust_clean_david',
    orgSlug: 'cleaning',
    name: 'David Chen',
    phone: '+1 (786) 555-0132',
    language: 'English',
    status: 'vip',
    notes: 'Property manager — 12 commercial office suites in Downtown Miami.',
    messageCount: 0,
    lastSeenAt: new Date(Date.now() - 1000 * 60 * 90).toISOString(),
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 10).toISOString(),
  },
  {
    id: 'cust_realty_alex',
    orgSlug: 'real_estate',
    name: 'Alex Rivera',
    phone: '+1 (305) 555-0184',
    language: 'English',
    status: 'active',
    notes: 'Looking for 2BR condo in Brickell under $500K.',
    messageCount: 1,
    lastSeenAt: new Date(Date.now() - 1000 * 60 * 12).toISOString(),
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 4).toISOString(),
  },
  {
    id: 'cust_realty_maria',
    orgSlug: 'real_estate',
    name: 'Maria Gomez',
    phone: '+1 (305) 555-0199',
    language: 'Español',
    status: 'active',
    notes: 'Compradora interesada en Townhouse en Doral (habla español).',
    messageCount: 0,
    lastSeenAt: new Date(Date.now() - 1000 * 60 * 35).toISOString(),
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 2).toISOString(),
  },
  {
    id: 'cust_realty_david',
    orgSlug: 'real_estate',
    name: 'David Chen',
    phone: '+1 (786) 555-0132',
    language: 'English',
    status: 'vip',
    notes: 'All-cash pre-approved investor ($1.25M budget, Coral Gables).',
    messageCount: 0,
    lastSeenAt: new Date(Date.now() - 1000 * 60 * 75).toISOString(),
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 8).toISOString(),
  },
];

export const SEED_CALENDAR_SLOTS: CalendarSlot[] = [
  {
    id: 'cal_clean_1',
    orgSlug: 'cleaning',
    title: '3BR Deep Clean Window',
    slotDate: '12/05/2026',
    slotTimeEst: '10:00 AM EST',
    assignedTo: 'Crew #2 (Elena)',
    status: 'available',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'cal_clean_2',
    orgSlug: 'cleaning',
    title: 'Weekend Residential Clean',
    slotDate: '12/06/2026',
    slotTimeEst: '9:00 AM EST',
    assignedTo: 'Crew #1 (Marcus)',
    status: 'available',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'cal_clean_3',
    orgSlug: 'cleaning',
    title: 'Commercial / Move-Out Clean',
    slotDate: '12/08/2026',
    slotTimeEst: '2:00 PM EST',
    assignedTo: 'Crew #3 (Valeria)',
    status: 'available',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'cal_realty_1',
    orgSlug: 'real_estate',
    title: 'Brickell Condo Private Tour',
    slotDate: '12/02/2026',
    slotTimeEst: '4:00 PM EST',
    assignedTo: 'Advisor Laura',
    status: 'available',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'cal_realty_2',
    orgSlug: 'real_estate',
    title: 'Doral Townhouse Walkthrough',
    slotDate: '12/04/2026',
    slotTimeEst: '11:00 AM EST',
    assignedTo: 'Advisor Marco',
    status: 'available',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'cal_realty_3',
    orgSlug: 'real_estate',
    title: 'Coral Gables Pool Home VIP Showing',
    slotDate: '12/06/2026',
    slotTimeEst: '3:00 PM EST',
    assignedTo: 'Advisor Sofia',
    status: 'available',
    createdAt: new Date().toISOString(),
  },
];

export const SEED_MESSAGES: ChatMessage[] = [
  {
    id: 'msg_seed_clean_1',
    organizationId: 'org_cleaning_01',
    orgSlug: 'cleaning',
    customerPhone: '+1 (305) 555-0184',
    sender: 'agent',
    text: 'Hi! Welcome to BrightNest Pro Cleaning (+1 305-555-0148). Text us in English or Spanish with your home size, room photos, or ask for our EST availability!',
    badge: 'BrightNest Pro Cleaning • Official SMS',
    createdAt: new Date(Date.now() - 1000 * 60 * 15).toISOString(),
  },
  {
    id: 'msg_seed_realty_1',
    organizationId: 'org_realestate_01',
    orgSlug: 'real_estate',
    customerPhone: '+1 (305) 555-0184',
    sender: 'agent',
    text: 'Welcome to Keystone Crest Realty (+1 305-555-0192). Ask in English or Spanish about our South Florida listings, send pre-approval docs, or book an EST tour.',
    badge: 'Keystone Crest Realty • Official SMS',
    createdAt: new Date(Date.now() - 1000 * 60 * 12).toISOString(),
  },
];

export const SEED_AUDIT_LOGS: AuditLogEntry[] = [
  {
    id: 'audit_seed_1',
    organizationId: null,
    ticketCode: null,
    actor: 'System HQ',
    action: 'OFFICE_BOOT',
    detail: 'Mini Office AI 3D HQ initialized with 2 isolated businesses, Neon CRM & Calendar, Security Desk, 4-LLM 4-Pillar Jury, and Sleeping GPT-5 Manager.',
    level: 'success',
    createdAt: new Date(Date.now() - 1000 * 60 * 10).toISOString(),
  },
];
