import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { store } from '../db/store.js';
import { sseHub } from '../services/sse.js';
import { createInitialTicket, processIncomingCustomerMessage, resolveBossDecision } from '../services/pipeline.js';
import { getAiUsageStats } from '../services/openrouter.js';
import type { BootstrapPayload, SystemStatus } from '../../shared/types.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 3,
  },
});

export const apiRouter = Router();

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function deriveGateToken(code: string): string {
  return crypto.createHmac('sha256', code).update('mini_office_gate_v1').digest('hex');
}

async function getSystemStatus(): Promise<SystemStatus> {
  const ai = await getAiUsageStats();
  return {
    database: store.isNeonConnected ? 'neon_connected' : 'memory_fallback',
    aiEngine: ai.liveOpenRouter ? 'openrouter_live' : 'smart_simulation',
    virusTotal: process.env.VIRUSTOTAL_API_KEY?.trim() ? 'connected' : 'not_connected',
    twilioReady: Boolean(process.env.TWILIO_ACCOUNT_SID?.trim() && process.env.TWILIO_AUTH_TOKEN?.trim()),
    calendarSync: 'neon_db_calendar',
    accessGateEnabled: Boolean(process.env.DEMO_ACCESS_CODE?.trim()),
    dailyAiCalls: ai.dailyAiCalls,
    dailyAiBudget: ai.dailyAiBudget,
    activeModels: ai.activeModels,
    timezone: 'America/New_York (EST UTC-5)',
    currency: 'USD',
  };
}

function isUnlocked(req: Request): boolean {
  const code = process.env.DEMO_ACCESS_CODE?.trim();
  if (!code) return true;
  const cookieHeader = req.headers.cookie || '';
  const match = cookieHeader.match(/(?:^|;\s*)mini_office_gate=([^;]+)/);
  if (!match?.[1]) return false;
  return safeEqual(match[1], deriveGateToken(code));
}

apiRouter.get('/auth/check', (req: Request, res: Response) => {
  res.json({
    gateEnabled: Boolean(process.env.DEMO_ACCESS_CODE?.trim()),
    unlocked: isUnlocked(req),
  });
});

apiRouter.post('/auth/unlock', (req: Request, res: Response) => {
  const expected = process.env.DEMO_ACCESS_CODE?.trim();
  if (!expected) {
    res.json({ unlocked: true });
    return;
  }
  const provided = String(req.body?.code || '').trim();
  if (!provided || !safeEqual(provided, expected)) {
    res.status(401).json({ error: 'Invalid demo access code.' });
    return;
  }
  const isHttps = req.secure || String(req.headers['x-forwarded-proto'] || '').includes('https');
  const token = deriveGateToken(expected);
  res.setHeader(
    'Set-Cookie',
    `mini_office_gate=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${isHttps ? '; Secure' : ''}`
  );
  res.json({ unlocked: true });
});

apiRouter.use((req, res, next) => {
  if (!isUnlocked(req)) {
    res.status(401).json({ error: 'Demo access code required.' });
    return;
  }
  next();
});

apiRouter.get('/health', async (_req: Request, res: Response) => {
  res.json({ status: 'ok', ...(await getSystemStatus()) });
});

apiRouter.get('/bootstrap', async (_req: Request, res: Response) => {
  const [organizations, customers, calendarSlots, messages, tickets, auditLogs, status] = await Promise.all([
    store.getOrganizations(),
    store.getCustomers(),
    store.getCalendarSlots(),
    store.getMessages(),
    store.getTickets(),
    store.getAuditLogs(),
    getSystemStatus(),
  ]);
  const payload: BootstrapPayload = {
    organizations,
    customers,
    calendarSlots,
    messages,
    tickets,
    auditLogs,
    status,
  };
  res.json(payload);
});

apiRouter.get('/events', (_req: Request, res: Response) => {
  sseHub.addClient(res);
});

const messageSendSchema = z.object({
  orgSlug: z.enum(['cleaning', 'real_estate']).default('cleaning'),
  messageText: z.string().max(2000).optional().default(''),
  customerName: z.string().max(100).optional().default('SMS Client'),
  customerPhone: z.string().max(32).optional().default('+1 (305) 555-0184'),
});

apiRouter.post('/messages/send', upload.array('files', 3), async (req: Request, res: Response) => {
  try {
    const parsed = messageSendSchema.safeParse({
      orgSlug: req.body?.orgSlug === 'real_estate' ? 'real_estate' : 'cleaning',
      messageText: typeof req.body?.messageText === 'string' ? req.body.messageText.trim() : '',
      customerName: typeof req.body?.customerName === 'string' && req.body.customerName.trim() ? req.body.customerName.trim() : 'SMS Client',
      customerPhone: typeof req.body?.customerPhone === 'string' && req.body.customerPhone.trim() ? req.body.customerPhone.trim() : '+1 (305) 555-0184',
    });
    if (!parsed.success) {
      res.status(400).json({ error: 'Message exceeds safety limits (max 2,000 chars).', issues: parsed.error.issues });
      return;
    }

    const { orgSlug, messageText, customerName, customerPhone } = parsed.data;
    const uploadedFiles = ((req.files as Express.Multer.File[]) || []).map((f) => ({
      originalname: f.originalname,
      mimetype: f.mimetype,
      size: f.size,
      buffer: f.buffer,
    }));

    if (!messageText && uploadedFiles.length === 0) {
      res.status(400).json({ error: 'Message text or at least one file is required.' });
      return;
    }

    const text = messageText || `[Sent ${uploadedFiles.length} attachment(s)]`;
    const ticket = await createInitialTicket({
      orgSlug,
      customerName,
      customerPhone,
      messageText: text,
      channel: 'sms_sim',
    });

    void processIncomingCustomerMessage({
      orgSlug,
      customerName,
      customerPhone,
      messageText: text,
      channel: 'sms_sim',
      files: uploadedFiles,
      existingTicket: ticket,
    }).catch(async (err) => {
      console.error('[Pipeline Async Error]:', err);
      ticket.status = 'rejected';
      ticket.bossNote = `System error: ${(err as Error).message}`;
      ticket.resolvedAt = new Date().toISOString();
      await store.upsertTicket(ticket).catch(() => {});
    });

    res.status(202).json({ ticket });
  } catch (err) {
    console.error('[API] /messages/send error:', err);
    res.status(500).json({ error: 'Failed to queue message.' });
  }
});

const decisionSchema = z.object({
  action: z.enum(['approve', 'edit_send', 'rewrite', 'reject', 'no_reply']),
  editedReply: z.string().max(2000).optional(),
  bossNote: z.string().max(500).optional(),
});

apiRouter.post('/tickets/:id/decision', async (req: Request, res: Response) => {
  const parsed = decisionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid decision payload', issues: parsed.error.issues });
    return;
  }
  try {
    const ticket = await resolveBossDecision({
      ticketId: String(req.params.id),
      ...parsed.data,
    });
    res.json({ ticket });
  } catch (err) {
    const statusCode = (err as Error & { statusCode?: number }).statusCode || 404;
    res.status(statusCode).json({ error: (err as Error).message });
  }
});

// ==================== CUSTOMER CRM ENDPOINTS ====================

const customerCreateSchema = z.object({
  orgSlug: z.enum(['cleaning', 'real_estate']),
  name: z.string().min(1).max(100),
  phone: z.string().min(4).max(32),
  language: z.string().max(30).optional(),
  notes: z.string().max(500).optional(),
  status: z.enum(['active', 'vip', 'blocked']).optional(),
});

apiRouter.post('/customers', async (req: Request, res: Response) => {
  const parsed = customerCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid customer data', issues: parsed.error.issues });
    return;
  }
  const customer = await store.upsertCustomer(parsed.data);
  await store.addAuditLog({
    id: `audit_${Date.now()}`,
    organizationId: null,
    ticketCode: null,
    actor: 'Pam (CRM Registry)',
    action: 'CUSTOMER_SAVED',
    detail: `Registered/updated ${customer.name} (${customer.phone}) [${customer.status.toUpperCase()}].`,
    level: 'info',
    createdAt: new Date().toISOString(),
  });
  res.json({ customer });
});

const customerStatusSchema = z.object({
  orgSlug: z.enum(['cleaning', 'real_estate']),
  phone: z.string().min(4).max(32),
  status: z.enum(['active', 'vip', 'blocked']),
  notes: z.string().max(500).optional(),
});

apiRouter.patch('/customers/status', async (req: Request, res: Response) => {
  const parsed = customerStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid customer status payload' });
    return;
  }
  const customer = await store.setCustomerStatus(
    parsed.data.orgSlug,
    parsed.data.phone,
    parsed.data.status,
    parsed.data.notes
  );
  await store.addAuditLog({
    id: `audit_${Date.now()}`,
    organizationId: null,
    ticketCode: null,
    actor: 'Security / Boss',
    action: parsed.data.status === 'blocked' ? 'CUSTOMER_BLOCKED' : 'CUSTOMER_STATUS_UPDATED',
    detail: `${customer.name} (${customer.phone}) set to ${customer.status.toUpperCase()}.`,
    level: parsed.data.status === 'blocked' ? 'error' : 'info',
    createdAt: new Date().toISOString(),
  });
  res.json({ customer });
});

// ==================== DB CALENDAR ENDPOINTS ====================

const calendarCreateSchema = z.object({
  orgSlug: z.enum(['cleaning', 'real_estate']),
  title: z.string().min(2).max(120),
  slotDate: z.string().min(4).max(20),
  slotTimeEst: z.string().min(3).max(30),
  assignedTo: z.string().min(2).max(80),
});

apiRouter.post('/calendar', async (req: Request, res: Response) => {
  const parsed = calendarCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid calendar slot', issues: parsed.error.issues });
    return;
  }
  const slot = await store.addCalendarSlot({
    ...parsed.data,
    status: 'available',
  });
  res.json({ slot });
});

const calendarPatchSchema = z.object({
  orgSlug: z.enum(['cleaning', 'real_estate']).optional(),
  status: z.enum(['available', 'booked']),
  customerName: z.string().max(100).optional().nullable(),
  customerPhone: z.string().max(32).optional().nullable(),
});

apiRouter.patch('/calendar/:id', async (req: Request, res: Response) => {
  const parsed = calendarPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid calendar update' });
    return;
  }
  const slot = await store.updateCalendarSlotStatus(
    String(req.params.id),
    parsed.data.status,
    parsed.data.customerName,
    parsed.data.customerPhone,
    parsed.data.orgSlug
  );
  if (!slot) {
    res.status(404).json({ error: 'Calendar slot not found' });
    return;
  }
  res.json({ slot });
});

apiRouter.delete('/calendar/:id', async (req: Request, res: Response) => {
  const orgSlug =
    req.query.orgSlug === 'cleaning' || req.query.orgSlug === 'real_estate'
      ? req.query.orgSlug
      : undefined;
  await store.deleteCalendarSlot(String(req.params.id), orgSlug);
  res.json({ ok: true });
});

// ==================== ORGANIZATION RULES ====================

const orgUpdateSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  brandGuidelines: z.string().max(8000).optional(),
  pricingCatalog: z.string().max(4000).optional(),
  calendarSlots: z.string().max(1500).optional(),
  forbiddenTopics: z.string().max(1500).optional(),
  approvalMode: z.enum(['auto_pilot', 'baa']).optional(),
  minJuryScore: z.number().int().min(50).max(100).optional(),
  sensitiveKeywords: z.array(z.string().min(1).max(40)).max(30).optional(),
});

apiRouter.patch('/organizations/:slug', async (req: Request, res: Response) => {
  const slug = req.params.slug === 'real_estate' ? 'real_estate' : req.params.slug === 'cleaning' ? 'cleaning' : null;
  if (!slug) {
    res.status(400).json({ error: 'Unknown organization slug.' });
    return;
  }
  const parsed = orgUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid organization settings', issues: parsed.error.issues });
    return;
  }
  const updated = await store.updateOrganization(slug, parsed.data);
  if (!updated) {
    res.status(404).json({ error: 'Organization not found.' });
    return;
  }
  await store.addAuditLog({
    id: `audit_${Date.now()}`,
    organizationId: updated.id,
    ticketCode: null,
    actor: 'Regional Boss',
    action: 'RULES_UPDATED',
    detail: `Updated ${updated.name}: mode=${updated.approvalMode.toUpperCase()}, minJuryScore=${updated.minJuryScore}.`,
    level: 'info',
    createdAt: new Date().toISOString(),
  });
  res.json({ organization: updated });
});

apiRouter.post('/demo/reset', async (_req: Request, res: Response) => {
  await store.resetDemo();
  res.json({ ok: true });
});
