import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import type {
  Organization,
  CustomerRecord,
  CalendarSlot,
  ChatMessage,
  ApprovalTicket,
  AuditLogEntry,
  ApprovalMode,
} from '../../shared/types.js';
import {
  SEED_ORGANIZATIONS,
  SEED_CUSTOMERS,
  SEED_CALENDAR_SLOTS,
  SEED_MESSAGES,
  SEED_AUDIT_LOGS,
} from './seed.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class DataStore {
  private pool: Pool | null = null;
  private useNeon = false;

  // In-memory fallback collections (used only if DATABASE_URL is not configured)
  private memOrgs: Organization[] = structuredClone(SEED_ORGANIZATIONS);
  private memCustomers: CustomerRecord[] = structuredClone(SEED_CUSTOMERS);
  private memCalendarSlots: CalendarSlot[] = structuredClone(SEED_CALENDAR_SLOTS);
  private memMessages: ChatMessage[] = structuredClone(SEED_MESSAGES);
  private memTickets: ApprovalTicket[] = [];
  private memAuditLogs: AuditLogEntry[] = structuredClone(SEED_AUDIT_LOGS);
  private memDailyCalls: Record<string, number> = {};
  private ticketCounter = 1001;

  public get isNeonConnected(): boolean {
    return this.useNeon;
  }

  public async init(): Promise<void> {
    const dbUrl = process.env.DATABASE_URL?.trim();
    if (!dbUrl) {
      console.log('[DB] DATABASE_URL not set — running in Memory Fallback mode.');
      return;
    }

    try {
      this.pool = new Pool({
        connectionString: dbUrl,
        ssl: dbUrl.includes('localhost') ? undefined : { rejectUnauthorized: false },
        max: 8,
        idleTimeoutMillis: 30000,
      });

      await this.pool.query('SELECT 1');

      const candidates = [
        path.resolve(__dirname, 'schema.sql'),
        path.resolve(process.cwd(), 'src/server/db/schema.sql'),
      ];
      const schemaPath = candidates.find((p) => fs.existsSync(p));
      if (!schemaPath) {
        throw new Error('schema.sql not found');
      }
      const sql = fs.readFileSync(schemaPath, 'utf-8');
      await this.pool.query(sql);

      await this.pool.query(
        `SELECT setval(
           'ticket_code_seq',
           GREATEST(
             1000,
             COALESCE((
               SELECT MAX(CASE WHEN ticket_code ~ '^T-[0-9]+$' THEN substring(ticket_code from 3)::int END)
               FROM approval_tickets
             ), 1000)
           ),
           true
         )`
      );

      this.useNeon = true;
      await this.seedNeonIfEmpty();
      console.log('[DB] Connected to Neon PostgreSQL and verified schema.');
    } catch (err) {
      console.error('[DB] Failed to connect to Neon PostgreSQL, falling back to memory:', err);
      this.useNeon = false;
      this.pool = null;
    }
  }

  private async seedNeonIfEmpty(): Promise<void> {
    if (!this.pool) return;

    const { rows: orgRows } = await this.pool.query('SELECT COUNT(*)::int AS count FROM organizations');
    if (orgRows[0].count === 0) {
      for (const org of SEED_ORGANIZATIONS) {
        await this.pool.query(
          `INSERT INTO organizations (
            id, slug, name, industry, tagline, phone_number, accent_color,
            brand_guidelines, pricing_catalog, calendar_slots, forbidden_topics,
            approval_mode, min_jury_score, sensitive_keywords
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb)
          ON CONFLICT (id) DO NOTHING`,
          [
            org.id,
            org.slug,
            org.name,
            org.industry,
            org.tagline,
            org.phoneNumber,
            org.accentColor,
            org.brandGuidelines,
            org.pricingCatalog,
            org.calendarSlots,
            org.forbiddenTopics,
            org.approvalMode,
            org.minJuryScore,
            JSON.stringify(org.sensitiveKeywords),
          ]
        );
      }

      await this.pool.query(
        `INSERT INTO users (id, organization_id, name, email, role)
         VALUES ('user_boss_01', 'org_cleaning_01', 'Regional Boss (Admin)', 'boss@minioffice.demo', 'boss')
         ON CONFLICT (id) DO NOTHING`
      );

      for (const msg of SEED_MESSAGES) {
        await this.addMessage(msg);
      }
      for (const log of SEED_AUDIT_LOGS) {
        await this.addAuditLog(log);
      }
    }

    // Seed CRM customers & calendar slots if tables are newly created / empty
    const { rows: custRows } = await this.pool.query('SELECT COUNT(*)::int AS count FROM customers');
    if (custRows[0].count === 0) {
      for (const c of SEED_CUSTOMERS) {
        await this.upsertCustomer(c);
      }
    }

    const { rows: calRows } = await this.pool.query('SELECT COUNT(*)::int AS count FROM calendar_slots');
    if (calRows[0].count === 0) {
      for (const slot of SEED_CALENDAR_SLOTS) {
        await this.addCalendarSlot(slot);
      }
    }
  }

  public async nextTicketCode(): Promise<string> {
    if (this.useNeon && this.pool) {
      const { rows } = await this.pool.query("SELECT nextval('ticket_code_seq')::int AS num");
      return `T-${rows[0].num}`;
    }
    return `T-${this.ticketCounter++}`;
  }

  public async getOrganizations(): Promise<Organization[]> {
    if (this.useNeon && this.pool) {
      const { rows } = await this.pool.query('SELECT * FROM organizations ORDER BY slug ASC');
      return rows.map(mapOrgRow);
    }
    return this.memOrgs;
  }

  public async getOrganizationBySlug(slug: 'real_estate' | 'cleaning'): Promise<Organization | null> {
    const orgs = await this.getOrganizations();
    return orgs.find((o) => o.slug === slug) ?? null;
  }

  public async updateOrganization(
    slug: 'real_estate' | 'cleaning',
    patch: Partial<{
      name: string;
      brandGuidelines: string;
      pricingCatalog: string;
      calendarSlots: string;
      forbiddenTopics: string;
      approvalMode: ApprovalMode;
      minJuryScore: number;
      sensitiveKeywords: string[];
    }>
  ): Promise<Organization | null> {
    const existing = await this.getOrganizationBySlug(slug);
    if (!existing) return null;

    const updated: Organization = { ...existing, ...patch };

    if (this.useNeon && this.pool) {
      await this.pool.query(
        `UPDATE organizations SET
          name = $1,
          brand_guidelines = $2,
          pricing_catalog = $3,
          calendar_slots = $4,
          forbidden_topics = $5,
          approval_mode = $6,
          min_jury_score = $7,
          sensitive_keywords = $8::jsonb
         WHERE slug = $9`,
        [
          updated.name,
          updated.brandGuidelines,
          updated.pricingCatalog,
          updated.calendarSlots,
          updated.forbiddenTopics,
          updated.approvalMode,
          updated.minJuryScore,
          JSON.stringify(updated.sensitiveKeywords),
          slug,
        ]
      );
      return updated;
    }

    this.memOrgs = this.memOrgs.map((o) => (o.slug === slug ? updated : o));
    return updated;
  }

  // ==================== CRM CUSTOMERS ====================

  public async getCustomers(orgSlug?: string): Promise<CustomerRecord[]> {
    if (this.useNeon && this.pool) {
      const res = orgSlug
        ? await this.pool.query(
            'SELECT * FROM customers WHERE org_slug = $1 ORDER BY last_seen_at DESC',
            [orgSlug]
          )
        : await this.pool.query('SELECT * FROM customers ORDER BY last_seen_at DESC');
      return res.rows.map(mapCustomerRow);
    }
    const list = orgSlug
      ? this.memCustomers.filter((c) => c.orgSlug === orgSlug)
      : this.memCustomers;
    return [...list].sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
  }

  public async getCustomerByPhone(
    orgSlug: 'real_estate' | 'cleaning',
    phone: string
  ): Promise<CustomerRecord | null> {
    const list = await this.getCustomers(orgSlug);
    return list.find((c) => c.phone === phone) ?? null;
  }

  public async upsertCustomer(params: {
    id?: string;
    orgSlug: 'real_estate' | 'cleaning';
    name: string;
    phone: string;
    language?: string;
    status?: 'active' | 'vip' | 'blocked';
    notes?: string;
    messageCount?: number;
    incrementMessages?: number;
    lastSeenAt?: string;
    createdAt?: string;
  }): Promise<CustomerRecord> {
    const existing = await this.getCustomerByPhone(params.orgSlug, params.phone);
    const now = new Date().toISOString();
    const record: CustomerRecord = {
      id: existing?.id || params.id || `cust_${crypto.randomUUID().slice(0, 8)}`,
      orgSlug: params.orgSlug,
      name: params.name.trim() || existing?.name || 'SMS Client',
      phone: params.phone.trim(),
      language: params.language || existing?.language || 'English',
      status: params.status || existing?.status || 'active',
      notes: params.notes !== undefined ? params.notes : (existing?.notes || ''),
      messageCount:
        params.messageCount !== undefined
          ? params.messageCount
          : (existing?.messageCount || 0) + (params.incrementMessages || 0),
      lastSeenAt: params.lastSeenAt || now,
      createdAt: existing?.createdAt || params.createdAt || now,
    };

    if (this.useNeon && this.pool) {
      await this.pool.query(
        `INSERT INTO customers (id, org_slug, name, phone, language, status, notes, message_count, last_seen_at, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (org_slug, phone) DO UPDATE SET
           name = EXCLUDED.name,
           language = EXCLUDED.language,
           status = EXCLUDED.status,
           notes = EXCLUDED.notes,
           message_count = EXCLUDED.message_count,
           last_seen_at = EXCLUDED.last_seen_at`,
        [
          record.id,
          record.orgSlug,
          record.name,
          record.phone,
          record.language,
          record.status,
          record.notes,
          record.messageCount,
          record.lastSeenAt,
          record.createdAt,
        ]
      );
      return record;
    }

    const idx = this.memCustomers.findIndex(
      (c) => c.orgSlug === record.orgSlug && c.phone === record.phone
    );
    if (idx >= 0) this.memCustomers[idx] = record;
    else this.memCustomers.unshift(record);
    return record;
  }

  public async setCustomerStatus(
    orgSlug: 'real_estate' | 'cleaning',
    phone: string,
    status: 'active' | 'vip' | 'blocked',
    notes?: string
  ): Promise<CustomerRecord> {
    const existing = await this.getCustomerByPhone(orgSlug, phone);
    return this.upsertCustomer({
      orgSlug,
      phone,
      name: existing?.name || 'SMS Client',
      status,
      notes: notes !== undefined ? notes : existing?.notes,
    });
  }

  // ==================== DB CALENDAR SLOTS ====================

  public async getCalendarSlots(orgSlug?: string): Promise<CalendarSlot[]> {
    if (this.useNeon && this.pool) {
      const res = orgSlug
        ? await this.pool.query(
            'SELECT * FROM calendar_slots WHERE org_slug = $1 ORDER BY slot_date ASC, slot_time_est ASC',
            [orgSlug]
          )
        : await this.pool.query(
            'SELECT * FROM calendar_slots ORDER BY slot_date ASC, slot_time_est ASC'
          );
      return res.rows.map(mapCalendarSlotRow);
    }
    const list = orgSlug
      ? this.memCalendarSlots.filter((s) => s.orgSlug === orgSlug)
      : this.memCalendarSlots;
    return [...list].sort((a, b) => a.slotDate.localeCompare(b.slotDate));
  }

  public async addCalendarSlot(slot: Omit<CalendarSlot, 'id' | 'createdAt'> & { id?: string; createdAt?: string }): Promise<CalendarSlot> {
    const record: CalendarSlot = {
      id: slot.id || `cal_${crypto.randomUUID().slice(0, 8)}`,
      orgSlug: slot.orgSlug,
      title: slot.title,
      slotDate: slot.slotDate,
      slotTimeEst: slot.slotTimeEst,
      assignedTo: slot.assignedTo,
      status: slot.status || 'available',
      customerName: slot.customerName ?? null,
      customerPhone: slot.customerPhone ?? null,
      createdAt: slot.createdAt || new Date().toISOString(),
    };

    if (this.useNeon && this.pool) {
      await this.pool.query(
        `INSERT INTO calendar_slots (id, org_slug, title, slot_date, slot_time_est, assigned_to, status, customer_name, customer_phone, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (id) DO NOTHING`,
        [
          record.id,
          record.orgSlug,
          record.title,
          record.slotDate,
          record.slotTimeEst,
          record.assignedTo,
          record.status,
          record.customerName,
          record.customerPhone,
          record.createdAt,
        ]
      );
      await this.syncOrgCalendarSummary(record.orgSlug);
      return record;
    }

    this.memCalendarSlots.push(record);
    await this.syncOrgCalendarSummary(record.orgSlug);
    return record;
  }

  public async updateCalendarSlotStatus(
    id: string,
    status: 'available' | 'booked',
    customerName?: string | null,
    customerPhone?: string | null,
    expectedOrgSlug?: 'real_estate' | 'cleaning'
  ): Promise<CalendarSlot | null> {
    const all = await this.getCalendarSlots();
    const target = all.find((s) => s.id === id);
    if (!target) return null;
    if (expectedOrgSlug && target.orgSlug !== expectedOrgSlug) return null;

    const updated: CalendarSlot = {
      ...target,
      status,
      customerName: status === 'booked' ? (customerName ?? target.customerName ?? 'Booked Client') : null,
      customerPhone: status === 'booked' ? (customerPhone ?? target.customerPhone ?? null) : null,
    };

    if (this.useNeon && this.pool) {
      await this.pool.query(
        `UPDATE calendar_slots SET status = $1, customer_name = $2, customer_phone = $3 WHERE id = $4 AND org_slug = $5`,
        [updated.status, updated.customerName, updated.customerPhone, id, target.orgSlug]
      );
      await this.syncOrgCalendarSummary(updated.orgSlug);
      return updated;
    }

    this.memCalendarSlots = this.memCalendarSlots.map((s) => (s.id === id ? updated : s));
    await this.syncOrgCalendarSummary(updated.orgSlug);
    return updated;
  }

  public async deleteCalendarSlot(id: string, expectedOrgSlug?: 'real_estate' | 'cleaning'): Promise<void> {
    const all = await this.getCalendarSlots();
    const target = all.find((s) => s.id === id);
    if (!target) return;
    if (expectedOrgSlug && target.orgSlug !== expectedOrgSlug) return;

    if (this.useNeon && this.pool) {
      await this.pool.query('DELETE FROM calendar_slots WHERE id = $1 AND org_slug = $2', [id, target.orgSlug]);
    } else {
      this.memCalendarSlots = this.memCalendarSlots.filter((s) => s.id !== id);
    }
    await this.syncOrgCalendarSummary(target.orgSlug);
  }

  private async syncOrgCalendarSummary(orgSlug: 'real_estate' | 'cleaning'): Promise<void> {
    const slots = (await this.getCalendarSlots(orgSlug)).filter((s) => s.status === 'available');
    const summary =
      slots.length > 0
        ? slots.map((s) => `${s.slotDate} ${s.slotTimeEst} (${s.assignedTo} - ${s.title})`).join(', ')
        : 'No open EST slots right now — ask customer for preferred MM/DD/YYYY EST window.';
    await this.updateOrganization(orgSlug, { calendarSlots: summary });
  }

  // ==================== MESSAGES / METRICS / TICKETS ====================

  public async getMessages(orgSlug?: string): Promise<ChatMessage[]> {
    if (this.useNeon && this.pool) {
      const res = orgSlug
        ? await this.pool.query(
            'SELECT * FROM chat_messages WHERE org_slug = $1 ORDER BY created_at ASC LIMIT 250',
            [orgSlug]
          )
        : await this.pool.query('SELECT * FROM chat_messages ORDER BY created_at ASC LIMIT 350');
      return res.rows.map(mapMessageRow);
    }
    return orgSlug ? this.memMessages.filter((m) => m.orgSlug === orgSlug) : this.memMessages;
  }

  public async addMessage(msg: ChatMessage): Promise<ChatMessage> {
    const phone = msg.customerPhone || '+1 (305) 555-0184';
    if (this.useNeon && this.pool) {
      await this.pool.query(
        `INSERT INTO chat_messages (id, organization_id, org_slug, customer_phone, ticket_id, sender, text, attachments, badge, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)`,
        [
          msg.id,
          msg.organizationId,
          msg.orgSlug,
          phone,
          msg.ticketId ?? null,
          msg.sender,
          msg.text,
          JSON.stringify(msg.attachments ?? []),
          msg.badge ?? null,
          msg.createdAt,
        ]
      );
      return { ...msg, customerPhone: phone };
    }
    this.memMessages.push({ ...msg, customerPhone: phone });
    return { ...msg, customerPhone: phone };
  }

  public async getDailyAiCalls(): Promise<number> {
    const today = new Date().toISOString().slice(0, 10);
    if (this.useNeon && this.pool) {
      const { rows } = await this.pool.query(
        'SELECT ai_calls FROM daily_metrics WHERE day = $1',
        [today]
      );
      return rows[0] ? Number(rows[0].ai_calls) : 0;
    }
    return this.memDailyCalls[today] ?? 0;
  }

  public async incrementDailyAiCalls(delta = 1): Promise<number> {
    const today = new Date().toISOString().slice(0, 10);
    if (this.useNeon && this.pool) {
      const { rows } = await this.pool.query(
        `INSERT INTO daily_metrics (day, ai_calls) VALUES ($1, $2)
         ON CONFLICT (day) DO UPDATE SET ai_calls = daily_metrics.ai_calls + $2
         RETURNING ai_calls`,
        [today, delta]
      );
      return Number(rows[0].ai_calls);
    }
    this.memDailyCalls[today] = (this.memDailyCalls[today] ?? 0) + delta;
    return this.memDailyCalls[today];
  }

  public async getTickets(): Promise<ApprovalTicket[]> {
    if (this.useNeon && this.pool) {
      const { rows } = await this.pool.query(
        'SELECT * FROM approval_tickets ORDER BY created_at DESC LIMIT 100'
      );
      return rows.map(mapTicketRow);
    }
    return [...this.memTickets].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public async getTicketById(id: string): Promise<ApprovalTicket | null> {
    if (this.useNeon && this.pool) {
      const { rows } = await this.pool.query('SELECT * FROM approval_tickets WHERE id = $1', [id]);
      return rows[0] ? mapTicketRow(rows[0]) : null;
    }
    return this.memTickets.find((t) => t.id === id) ?? null;
  }

  public async upsertTicket(ticket: ApprovalTicket): Promise<ApprovalTicket> {
    if (this.useNeon && this.pool) {
      await this.pool.query(
        `INSERT INTO approval_tickets (
          id, ticket_code, organization_id, org_slug, org_name, customer_name, customer_phone,
          channel, incoming_text, attachments, security_scans, security_verdict,
          is_high_importance, importance_reason,
          extracted_facts, draft_reply, final_reply, jury_verdicts, manager_verdict,
          avg_brand_score, avg_context_score, avg_tone_score, avg_policy_score, avg_overall_score,
          escalation_reasons, status, boss_note, attempts, created_at, resolved_at
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14,$15,$16,$17,$18::jsonb,$19::jsonb,
          $20,$21,$22,$23,$24,$25::jsonb,$26,$27,$28,$29,$30
        )
        ON CONFLICT (id) DO UPDATE SET
          attachments = EXCLUDED.attachments,
          security_scans = EXCLUDED.security_scans,
          security_verdict = EXCLUDED.security_verdict,
          is_high_importance = EXCLUDED.is_high_importance,
          importance_reason = EXCLUDED.importance_reason,
          extracted_facts = EXCLUDED.extracted_facts,
          draft_reply = EXCLUDED.draft_reply,
          final_reply = EXCLUDED.final_reply,
          jury_verdicts = EXCLUDED.jury_verdicts,
          manager_verdict = EXCLUDED.manager_verdict,
          avg_brand_score = EXCLUDED.avg_brand_score,
          avg_context_score = EXCLUDED.avg_context_score,
          avg_tone_score = EXCLUDED.avg_tone_score,
          avg_policy_score = EXCLUDED.avg_policy_score,
          avg_overall_score = EXCLUDED.avg_overall_score,
          escalation_reasons = EXCLUDED.escalation_reasons,
          status = EXCLUDED.status,
          boss_note = EXCLUDED.boss_note,
          attempts = EXCLUDED.attempts,
          resolved_at = EXCLUDED.resolved_at`,
        [
          ticket.id,
          ticket.ticketCode,
          ticket.organizationId,
          ticket.orgSlug,
          ticket.orgName,
          ticket.customerName,
          ticket.customerPhone,
          ticket.channel,
          ticket.incomingText,
          JSON.stringify(ticket.attachments),
          JSON.stringify(ticket.securityScans),
          ticket.securityVerdict,
          Boolean(ticket.isHighImportance),
          ticket.importanceReason ?? null,
          ticket.extractedFacts,
          ticket.draftReply,
          ticket.finalReply,
          JSON.stringify(ticket.juryVerdicts),
          ticket.managerVerdict ? JSON.stringify(ticket.managerVerdict) : null,
          ticket.avgBrandScore,
          ticket.avgContextScore,
          ticket.avgToneScore ?? 0,
          ticket.avgPolicyScore ?? 0,
          ticket.avgOverallScore,
          JSON.stringify(ticket.escalationReasons),
          ticket.status,
          ticket.bossNote,
          ticket.attempts,
          ticket.createdAt,
          ticket.resolvedAt,
        ]
      );
      return ticket;
    }

    const idx = this.memTickets.findIndex((t) => t.id === ticket.id);
    if (idx >= 0) this.memTickets[idx] = ticket;
    else this.memTickets.unshift(ticket);
    return ticket;
  }

  public async getAuditLogs(): Promise<AuditLogEntry[]> {
    if (this.useNeon && this.pool) {
      const { rows } = await this.pool.query(
        'SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 150'
      );
      return rows.map(mapAuditRow);
    }
    return [...this.memAuditLogs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 150);
  }

  public async addAuditLog(entry: AuditLogEntry): Promise<AuditLogEntry> {
    if (this.useNeon && this.pool) {
      await this.pool.query(
        `INSERT INTO audit_logs (id, organization_id, ticket_code, actor, action, detail, level, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          entry.id,
          entry.organizationId,
          entry.ticketCode,
          entry.actor,
          entry.action,
          entry.detail,
          entry.level,
          entry.createdAt,
        ]
      );
      return entry;
    }
    this.memAuditLogs.unshift(entry);
    return entry;
  }

  public async resetDemo(): Promise<void> {
    if (this.useNeon && this.pool) {
      await this.pool.query(
        'TRUNCATE chat_messages, approval_tickets, audit_logs, customers, calendar_slots RESTART IDENTITY CASCADE'
      );
      await this.pool.query('ALTER SEQUENCE ticket_code_seq RESTART WITH 1001');
      await this.pool.query('DELETE FROM organizations');
      await this.seedNeonIfEmpty();
      return;
    }
    this.memOrgs = structuredClone(SEED_ORGANIZATIONS);
    this.memCustomers = structuredClone(SEED_CUSTOMERS);
    this.memCalendarSlots = structuredClone(SEED_CALENDAR_SLOTS);
    this.memMessages = structuredClone(SEED_MESSAGES);
    this.memTickets = [];
    this.memAuditLogs = structuredClone(SEED_AUDIT_LOGS);
    this.ticketCounter = 1001;
  }
}

function mapOrgRow(r: Record<string, unknown>): Organization {
  return {
    id: String(r.id),
    slug: r.slug as 'real_estate' | 'cleaning',
    name: String(r.name),
    industry: r.industry as 'real_estate' | 'cleaning',
    tagline: String(r.tagline),
    phoneNumber: String(r.phone_number),
    accentColor: String(r.accent_color),
    brandGuidelines: String(r.brand_guidelines),
    pricingCatalog: String(r.pricing_catalog),
    calendarSlots: String(r.calendar_slots),
    forbiddenTopics: String(r.forbidden_topics),
    approvalMode: r.approval_mode as ApprovalMode,
    minJuryScore: Number(r.min_jury_score),
    sensitiveKeywords: Array.isArray(r.sensitive_keywords) ? (r.sensitive_keywords as string[]) : [],
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

function mapCustomerRow(r: Record<string, unknown>): CustomerRecord {
  return {
    id: String(r.id),
    orgSlug: r.org_slug as 'real_estate' | 'cleaning',
    name: String(r.name),
    phone: String(r.phone),
    language: String(r.language || 'English'),
    status: (r.status as 'active' | 'vip' | 'blocked') || 'active',
    notes: String(r.notes || ''),
    messageCount: Number(r.message_count || 0),
    lastSeenAt: new Date(String(r.last_seen_at)).toISOString(),
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

function mapCalendarSlotRow(r: Record<string, unknown>): CalendarSlot {
  return {
    id: String(r.id),
    orgSlug: r.org_slug as 'real_estate' | 'cleaning',
    title: String(r.title),
    slotDate: String(r.slot_date),
    slotTimeEst: String(r.slot_time_est),
    assignedTo: String(r.assigned_to),
    status: (r.status as 'available' | 'booked') || 'available',
    customerName: r.customer_name ? String(r.customer_name) : null,
    customerPhone: r.customer_phone ? String(r.customer_phone) : null,
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

function mapMessageRow(r: Record<string, unknown>): ChatMessage {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    orgSlug: r.org_slug as 'real_estate' | 'cleaning',
    customerPhone: r.customer_phone ? String(r.customer_phone) : '+1 (305) 555-0184',
    ticketId: r.ticket_id ? String(r.ticket_id) : undefined,
    sender: r.sender as 'customer' | 'agent' | 'system',
    text: String(r.text),
    attachments: Array.isArray(r.attachments) ? (r.attachments as ChatMessage['attachments']) : [],
    badge: r.badge ? String(r.badge) : undefined,
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

function mapTicketRow(r: Record<string, unknown>): ApprovalTicket {
  return {
    id: String(r.id),
    ticketCode: String(r.ticket_code),
    organizationId: String(r.organization_id),
    orgSlug: r.org_slug as 'real_estate' | 'cleaning',
    orgName: String(r.org_name),
    customerName: String(r.customer_name),
    customerPhone: String(r.customer_phone),
    channel: r.channel as 'sms_sim' | 'twilio_sms',
    incomingText: String(r.incoming_text),
    attachments: Array.isArray(r.attachments) ? (r.attachments as ApprovalTicket['attachments']) : [],
    securityScans: Array.isArray(r.security_scans) ? (r.security_scans as ApprovalTicket['securityScans']) : [],
    securityVerdict: r.security_verdict as ApprovalTicket['securityVerdict'],
    isHighImportance: Boolean(r.is_high_importance),
    importanceReason: r.importance_reason ? String(r.importance_reason) : null,
    extractedFacts: String(r.extracted_facts ?? ''),
    draftReply: String(r.draft_reply ?? ''),
    finalReply: r.final_reply ? String(r.final_reply) : null,
    juryVerdicts: Array.isArray(r.jury_verdicts) ? (r.jury_verdicts as ApprovalTicket['juryVerdicts']) : [],
    managerVerdict: r.manager_verdict ? (r.manager_verdict as ApprovalTicket['managerVerdict']) : null,
    avgBrandScore: Number(r.avg_brand_score ?? 0),
    avgContextScore: Number(r.avg_context_score ?? 0),
    avgToneScore: Number(r.avg_tone_score ?? 0),
    avgPolicyScore: Number(r.avg_policy_score ?? 0),
    avgOverallScore: Number(r.avg_overall_score ?? 0),
    escalationReasons: Array.isArray(r.escalation_reasons) ? (r.escalation_reasons as string[]) : [],
    status: r.status as ApprovalTicket['status'],
    bossNote: r.boss_note ? String(r.boss_note) : null,
    attempts: Number(r.attempts ?? 1),
    createdAt: new Date(String(r.created_at)).toISOString(),
    resolvedAt: r.resolved_at ? new Date(String(r.resolved_at)).toISOString() : null,
  };
}

function mapAuditRow(r: Record<string, unknown>): AuditLogEntry {
  return {
    id: String(r.id),
    organizationId: r.organization_id ? String(r.organization_id) : null,
    ticketCode: r.ticket_code ? String(r.ticket_code) : null,
    actor: String(r.actor),
    action: String(r.action),
    detail: String(r.detail),
    level: r.level as AuditLogEntry['level'],
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

export const store = new DataStore();
