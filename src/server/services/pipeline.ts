import crypto from 'node:crypto';
import type {
  ApprovalTicket,
  ChatMessage,
  OfficeEvent,
  OfficeStage,
} from '../../shared/types.js';
import { store } from '../db/store.js';
import { sseHub } from './sse.js';
import { detectHighImportance, runSecurityGuard, type UploadedFileInput } from './securityGuard.js';
import {
  INAPPROPRIATE_SENTINEL,
  detectMessageLanguage,
  generateSupportDraft,
  runFourModelJury,
  runHighTierManagerOversight,
} from './openrouter.js';
import { notifyBossPendingTicket, sendTwilioSms } from './twilioOutbound.js';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function emitOfficeEvent(
  stage: OfficeStage,
  ticketCode: string,
  orgSlug: 'real_estate' | 'cleaning',
  speaker: string,
  message: string,
  statusPill: string,
  jurorVotes?: OfficeEvent['jurorVotes']
) {
  sseHub.broadcast({
    id: `evt_${crypto.randomUUID().slice(0, 8)}`,
    stage,
    ticketCode,
    orgSlug,
    speaker,
    message,
    statusPill,
    jurorVotes,
    timestamp: new Date().toISOString(),
  });
}

async function logAudit(
  organizationId: string,
  ticketCode: string,
  actor: string,
  action: string,
  detail: string,
  level: 'info' | 'warn' | 'error' | 'success' = 'info'
) {
  await store.addAuditLog({
    id: `audit_${crypto.randomUUID().slice(0, 10)}`,
    organizationId,
    ticketCode,
    actor,
    action,
    detail,
    level,
    createdAt: new Date().toISOString(),
  });
}

export async function createInitialTicket(params: {
  orgSlug: 'real_estate' | 'cleaning';
  customerName: string;
  customerPhone: string;
  messageText: string;
  channel: 'sms_sim' | 'twilio_sms';
}): Promise<ApprovalTicket> {
  const org = await store.getOrganizationBySlug(params.orgSlug);
  if (!org) throw new Error(`Organization not found: ${params.orgSlug}`);

  const ticketId = `tkt_${crypto.randomUUID().slice(0, 10)}`;
  const ticketCode = await store.nextTicketCode();
  const now = new Date().toISOString();

  const ticket: ApprovalTicket = {
    id: ticketId,
    ticketCode,
    organizationId: org.id,
    orgSlug: org.slug,
    orgName: org.name,
    customerName: params.customerName || 'SMS Client',
    customerPhone: params.customerPhone || '+1 (305) 555-0184',
    channel: params.channel,
    incomingText: params.messageText,
    attachments: [],
    securityScans: [],
    securityVerdict: 'safe',
    extractedFacts: '',
    draftReply: '',
    finalReply: null,
    juryVerdicts: [],
    avgBrandScore: 0,
    avgContextScore: 0,
    avgToneScore: 0,
    avgPolicyScore: 0,
    avgOverallScore: 0,
    escalationReasons: [],
    status: 'processing',
    bossNote: null,
    attempts: 1,
    createdAt: now,
    resolvedAt: null,
  };
  await store.upsertTicket(ticket);
  return ticket;
}

export async function processIncomingCustomerMessage(params: {
  orgSlug: 'real_estate' | 'cleaning';
  customerName: string;
  customerPhone: string;
  messageText: string;
  channel: 'sms_sim' | 'twilio_sms';
  files: UploadedFileInput[];
  existingTicket?: ApprovalTicket;
}): Promise<ApprovalTicket> {
  const rawOrg = await store.getOrganizationBySlug(params.orgSlug);
  const otherSlug = params.orgSlug === 'cleaning' ? 'real_estate' : 'cleaning';
  const otherOrg = await store.getOrganizationBySlug(otherSlug);

  if (!rawOrg || !otherOrg) {
    throw new Error(`Organization not found: ${params.orgSlug}`);
  }

  // Pull live open calendar slots directly from Neon DB so Pam & Jury always use live DB availability
  const dbSlots = (await store.getCalendarSlots(rawOrg.slug)).filter((s) => s.status === 'available');
  const org = {
    ...rawOrg,
    calendarSlots:
      dbSlots.length > 0
        ? dbSlots.map((s) => `${s.slotDate} ${s.slotTimeEst} (${s.assignedTo} - ${s.title})`).join(', ')
        : rawOrg.calendarSlots,
  };

  const ticket =
    params.existingTicket ??
    (await createInitialTicket({
      orgSlug: params.orgSlug,
      customerName: params.customerName,
      customerPhone: params.customerPhone,
      messageText: params.messageText,
      channel: params.channel,
    }));

  const ticketId = ticket.id;
  const ticketCode = ticket.ticketCode;
  const now = ticket.createdAt;
  const customerPhone = ticket.customerPhone;
  const detectedLang = detectMessageLanguage(params.messageText);

  // Check if sender is already BLOCKED in CRM!
  const existingCustomer = await store.getCustomerByPhone(org.slug, customerPhone);
  if (existingCustomer?.status === 'blocked') {
    ticket.status = 'quarantined';
    ticket.securityVerdict = 'blocked';
    ticket.escalationReasons = ['Sender phone number is BLOCKED in Customer Registry (CRM).'];
    ticket.bossNote = 'Auto-dropped: sender is blocked by Security / Boss.';
    ticket.resolvedAt = new Date().toISOString();
    await store.upsertTicket(ticket);

    await store.addMessage({
      id: `msg_${crypto.randomUUID().slice(0, 10)}`,
      organizationId: org.id,
      orgSlug: org.slug,
      customerPhone,
      ticketId,
      sender: 'customer',
      text: params.messageText,
      createdAt: now,
    });
    await store.addMessage({
      id: `msg_${crypto.randomUUID().slice(0, 10)}`,
      organizationId: org.id,
      orgSlug: org.slug,
      customerPhone,
      ticketId,
      sender: 'system',
      text:
        detectedLang === 'Español'
          ? '🚫 Este número está bloqueado por seguridad. Tu mensaje no fue procesado.'
          : '🚫 This phone number is currently blocked by Security. Your message was not processed.',
      createdAt: new Date().toISOString(),
    });

    emitOfficeEvent(
      'security_blocked',
      ticketCode,
      org.slug,
      'DWIGHT — BLOCKED SENDER!',
      `DENIED! ${ticket.customerName} (${customerPhone}) is on the blacklist. Zero AI tokens wasted!`,
      `${ticketCode} • BLACKLISTED`
    );
    await logAudit(org.id, ticketCode, 'Security Dwight', 'BLOCKED_SENDER_DROPPED', `${customerPhone} is blocked.`, 'error');
    return ticket;
  }

  // Upsert customer into Neon CRM automatically
  await store.upsertCustomer({
    orgSlug: org.slug,
    name: ticket.customerName,
    phone: customerPhone,
    language: detectedLang,
    incrementMessages: 1,
  });

  // Stage 0: Incoming SMS
  emitOfficeEvent(
    'incoming_sms',
    ticketCode,
    org.slug,
    'INCOMING SMS GATEWAY',
    `New ${detectedLang} SMS from ${ticket.customerName} (${customerPhone}) for ${org.name}${params.files.length > 0 ? ` (+${params.files.length} file)` : ''}!`,
    `${ticketCode} • INCOMING`
  );
  await logAudit(org.id, ticketCode, 'SMS Gateway', 'INCOMING_SMS', `[${detectedLang}] ${params.messageText.slice(0, 150)}`, 'info');
  await sleep(380);

  // Stage 1: Security Guard (Dwight — behind his security desk!)
  emitOfficeEvent(
    'security_scanning',
    ticketCode,
    org.slug,
    'DWIGHT (SECURITY DESK)',
    `FALSE! Nobody enters without clearance. Running local Magic-Byte, SSRF/URL heuristics, EICAR & Prompt-Injection shields on ${params.files.length} file(s)...`,
    `${ticketCode} • DWIGHT SCAN`
  );

  const security = await runSecurityGuard(ticketId, params.messageText, params.files);
  ticket.attachments = security.attachments;
  ticket.securityScans = security.scans;
  ticket.securityVerdict = security.overallVerdict;

  const customerMsg: ChatMessage = {
    id: `msg_${crypto.randomUUID().slice(0, 10)}`,
    organizationId: org.id,
    orgSlug: org.slug,
    customerPhone,
    ticketId,
    sender: 'customer',
    text: params.messageText,
    attachments: security.attachments,
    createdAt: now,
  };
  await store.addMessage(customerMsg);

  await sleep(380);

  if (security.overallVerdict === 'blocked') {
    const failedCheck = security.scans
      .flatMap((s) => s.checks)
      .find((c) => c.status === 'fail');
    const blockReason = failedCheck?.detail || 'Malicious payload quarantined.';
    const isSexualMorbidBlock = failedCheck?.engine === 'Sexual, Morbid & NSFW Content Shield';
    const isAbuseBlock = isSexualMorbidBlock || failedCheck?.engine === 'Abusive & Explicit Content Shield';

    const alertReply = isAbuseBlock
      ? detectedLang === 'Español'
        ? `⚠️ Alerta de Moderación (${org.name}): Tu mensaje fue rechazado automáticamente por contener lenguaje sexual, morboso, explícito u ofensivo. Este canal solo atiende consultas respetuosas relacionadas con nuestros servicios.`
        : `⚠️ Moderation Alert (${org.name}): Your message was automatically rejected for containing sexual, suggestive, explicit, or abusive language. This channel only responds to respectful business inquiries.`
      : detectedLang === 'Español'
        ? `⚠️ Alerta de Seguridad (${org.name}): Se ha encontrado contenido malicioso o inseguro en tu mensaje o archivo adjunto (${blockReason}) y fue bloqueado automáticamente. Por favor reenvía tu consulta sin enlaces sospechosos ni archivos peligrosos.`
        : `⚠️ Security Alert (${org.name}): Malicious or unsafe content was detected in your message or attachment (${blockReason}) and was automatically blocked. Please resend without suspicious links or unsafe files.`;

    ticket.status = 'quarantined';
    ticket.finalReply = alertReply;
    ticket.escalationReasons = [`Blocked by Security Dwight: ${blockReason}`];
    ticket.resolvedAt = new Date().toISOString();
    await store.upsertTicket(ticket);

    emitOfficeEvent(
      'security_blocked',
      ticketCode,
      org.slug,
      isSexualMorbidBlock ? 'DWIGHT — NSFW/MORBO SHIELD!' : isAbuseBlock ? 'DWIGHT — ABUSE SHIELD!' : 'DWIGHT — RED ALERT!',
      isAbuseBlock
        ? `BLOCKED! Sexual, morbid, or abusive message quarantined before reaching Pam (0 AI tokens spent). Boss can permanently block & ignore this number!`
        : `THREAT NEUTRALIZED! ${blockReason} Sent automatic security warning to sender — Boss can permanently block this number!`,
      `${ticketCode} • QUARANTINED`
    );

    // Reply directly to customer with the security or moderation alert!
    await store.addMessage({
      id: `msg_${crypto.randomUUID().slice(0, 10)}`,
      organizationId: org.id,
      orgSlug: org.slug,
      customerPhone,
      ticketId,
      sender: 'agent',
      text: alertReply,
      badge: isSexualMorbidBlock
        ? '🛡️ Security Guard • Sexual & Morbid Content Shield'
        : isAbuseBlock
          ? '🛡️ Security Guard • Abuse & Harassment Shield'
          : '🛡️ Security Guard • Automated Threat Alert',
      createdAt: new Date().toISOString(),
    });

    await logAudit(
      org.id,
      ticketCode,
      'Security Dwight',
      isSexualMorbidBlock ? 'SEXUAL_MORBID_QUARANTINED' : isAbuseBlock ? 'ABUSE_QUARANTINED' : 'THREAT_QUARANTINED',
      blockReason,
      'error'
    );
    return ticket;
  }

  // Dwight High-Importance / VIP Priority Triage
  const importance = detectHighImportance(params.messageText, org.slug, security.attachments.length);
  ticket.isHighImportance = importance.isHighImportance;
  ticket.importanceReason = importance.reason;

  if (importance.isHighImportance) {
    await store.setCustomerStatus(org.slug, customerPhone, 'vip');
  }

  emitOfficeEvent(
    'security_passed',
    ticketCode,
    org.slug,
    'DWIGHT (SECURITY DESK)',
    importance.isHighImportance
      ? `CODE GOLD! ${importance.reason} — Ringing the VIP bell to wake our sleeping GPT-5 Executive Manager!`
      : security.overallVerdict === 'warning'
        ? 'Medium-risk link warning logged. Handing folder to Pam with a yellow flag for Boss.'
        : 'Clear! Bears, Beets, Clean Packets. Passing verified folder to Reception Pam.',
    `${ticketCode} • ${importance.isHighImportance ? 'VIP PRIORITY!' : 'CLEAR ✓'}`
  );

  if (importance.isHighImportance) {
    await sleep(320);
    emitOfficeEvent(
      'manager_waking',
      ticketCode,
      org.slug,
      'EXECUTIVE MANAGER AI — WAKING UP!',
      `Yawn... Dwight rang the VIP alarm (${importance.reason}). Standing up to supervise all 4 jurors!`,
      `${ticketCode} • MANAGER AWAKE`
    );
    await logAudit(org.id, ticketCode, 'Security Dwight', 'VIP_MANAGER_WOKE', importance.reason || 'High importance', 'warn');
  }

  await logAudit(
    org.id,
    ticketCode,
    'Security Dwight',
    'SECURITY_SCAN_OK',
    `Verdict: ${security.overallVerdict.toUpperCase()} (${security.scans.length} target(s) verified).`,
    security.overallVerdict === 'warning' ? 'warn' : 'success'
  );
  await sleep(380);

  const priorMessages = (await store.getMessages(org.slug))
    .filter((m) => m.sender !== 'system' && (m.customerPhone || '+1 (305) 555-0184') === customerPhone)
    .slice(-6)
    .map((m) => ({ sender: m.sender, text: m.text }));

  // Stage 2: Reception (Pam)
  emitOfficeEvent(
    'agent_drafting',
    ticketCode,
    org.slug,
    'PAM (RECEPTION & CRM)',
    `Hi, Pam here! Checking ${org.name}'s Neon DB Guidelines & live EST Calendar, drafting reply in ${detectedLang}...`,
    `${ticketCode} • PAM DRAFTING`
  );

  const supportResult = await generateSupportDraft({
    org,
    otherOrg,
    customerMessage: params.messageText,
    conversationHistory: priorMessages,
    attachments: security.attachments,
    extractedFileNotes: security.extractedFileNotes,
  });

  // Layer-2 Semantic Moderation Catch: if Pam detected subtle sexual/morbid/creepy insinuation, quarantine immediately!
  if (supportResult.draft.includes(INAPPROPRIATE_SENTINEL)) {
    const modReply =
      detectedLang === 'Español'
        ? `⚠️ Alerta de Moderación (${org.name}): Tu mensaje fue rechazado automáticamente por contener lenguaje o insinuaciones sexuales, morbosas o inapropiadas. Solo atendemos consultas respetuosas sobre nuestros servicios.`
        : `⚠️ Moderation Alert (${org.name}): Your message was automatically rejected for containing sexual, suggestive, or inappropriate content. We only respond to respectful service inquiries.`;

    ticket.securityVerdict = 'blocked';
    ticket.status = 'quarantined';
    ticket.draftReply = '';
    ticket.finalReply = modReply;
    ticket.escalationReasons = ['Rejected by Semantic Moderation Shield: subtle sexual, morbid, or harassing insinuation.'];
    ticket.resolvedAt = new Date().toISOString();
    await store.upsertTicket(ticket);

    emitOfficeEvent(
      'security_blocked',
      ticketCode,
      org.slug,
      'PAM & DWIGHT — NSFW REJECTED!',
      'Subtle sexual/morbid insinuation caught & rejected! Zero quote sent — Boss can permanently block this sender.',
      `${ticketCode} • QUARANTINED`
    );

    await store.addMessage({
      id: `msg_${crypto.randomUUID().slice(0, 10)}`,
      organizationId: org.id,
      orgSlug: org.slug,
      customerPhone,
      ticketId,
      sender: 'agent',
      text: modReply,
      badge: '🛡️ Moderation Shield • Sexual & Morbid Content Rejected',
      createdAt: new Date().toISOString(),
    });

    await logAudit(
      org.id,
      ticketCode,
      'Pam + Dwight Moderation',
      'SEMANTIC_NSFW_REJECTED',
      'Subtle sexual, morbid, or inappropriate insinuation rejected before reaching Jury.',
      'error'
    );
    return ticket;
  }

  ticket.extractedFacts = supportResult.extractedFacts;
  ticket.draftReply = supportResult.draft;
  await store.upsertTicket(ticket);
  await logAudit(org.id, ticketCode, 'Pam (Reception AI)', 'DRAFT_CREATED', `[${detectedLang}] ${ticket.draftReply.slice(0, 150)}`, 'info');
  await sleep(380);

  // Stage 3: 4-Model AI Jury Rapid 4-Pillar Debate
  emitOfficeEvent(
    'jury_deliberating',
    ticketCode,
    org.slug,
    'CONFERENCE ROOM — 4-PILLAR DEBATE',
    'Claude Sonnet (Brand), Gemini (Context), GPT (Tone) & DeepSeek (Policy) are scoring all 4 pillars!',
    `${ticketCode} • 4-AI DEBATE`
  );

  let verdicts = await runFourModelJury({
    org,
    otherOrg,
    customerMessage: params.messageText,
    conversationHistory: priorMessages,
    draftReply: ticket.draftReply,
    hasAttachments: security.attachments.length > 0,
  });

  // Automatic 1-pass Self-Correction if Jury requests revisions
  const reviseVotes = verdicts.filter((v) => v.vote === 'revise');
  if (reviseVotes.length > 0) {
    const critiqueSummary = reviseVotes.map((v) => `${v.jurorId.toUpperCase()}: ${v.reasoning}`).join(' | ');
    emitOfficeEvent(
      'jury_rewrite',
      ticketCode,
      org.slug,
      'JURY → PAM AUTO-REWRITE',
      `Jury caught a detail (${critiqueSummary.slice(0, 90)}...). Pam is polishing the draft!`,
      `${ticketCode} • SELF-CORRECT`
    );
    await logAudit(org.id, ticketCode, '4-AI Jury', 'AUTO_REWRITE_TRIGGERED', critiqueSummary, 'warn');

    const improved = await generateSupportDraft({
      org,
      otherOrg,
      customerMessage: params.messageText,
      conversationHistory: priorMessages,
      attachments: security.attachments,
      extractedFileNotes: security.extractedFileNotes,
      juryCritique: critiqueSummary,
    });

    ticket.attempts = 2;
    ticket.draftReply = improved.draft;
    verdicts = await runFourModelJury({
      org,
      otherOrg,
      customerMessage: params.messageText,
      conversationHistory: priorMessages,
      draftReply: ticket.draftReply,
      hasAttachments: security.attachments.length > 0,
    });
  }

  const avgBrand = Math.round(verdicts.reduce((s, v) => s + v.brandScore, 0) / verdicts.length);
  const avgContext = Math.round(verdicts.reduce((s, v) => s + v.contextScore, 0) / verdicts.length);
  const avgTone = Math.round(verdicts.reduce((s, v) => s + (v.toneScore ?? v.overallScore), 0) / verdicts.length);
  const avgPolicy = Math.round(verdicts.reduce((s, v) => s + (v.policyScore ?? v.brandScore), 0) / verdicts.length);
  const avgOverall = Math.round((avgBrand + avgContext + avgTone + avgPolicy) / 4);

  ticket.juryVerdicts = verdicts;
  ticket.avgBrandScore = avgBrand;
  ticket.avgContextScore = avgContext;
  ticket.avgToneScore = avgTone;
  ticket.avgPolicyScore = avgPolicy;
  ticket.avgOverallScore = avgOverall;

  // Stage 3B: High-Tier Sleeping Manager AI Oversight
  const escalateVotes = verdicts.filter((v) => v.vote === 'escalate' || v.vote === 'revise');
  const criticalVetoes = verdicts.filter((v) => v.overallScore < 65);
  const shouldWakeManager = ticket.isHighImportance || escalateVotes.length >= 2 || criticalVetoes.length > 0;

  if (shouldWakeManager) {
    const wokeReason =
      ticket.importanceReason ||
      (criticalVetoes.length > 0
        ? `Critical score veto (${criticalVetoes.map((v) => v.jurorId.toUpperCase()).join(', ')})`
        : `Split 4-AI Jury (${escalateVotes.length}/4 objected)`);

    emitOfficeEvent(
      'manager_overseeing',
      ticketCode,
      org.slug,
      'GPT-5 MANAGER AI — SUPERVISING TABLE',
      `Standing over the 4-AI Conference Table to audit Claude Sonnet, Gemini, GPT & DeepSeek (${wokeReason})...`,
      `${ticketCode} • GPT-5 AUDIT`,
      verdicts
    );

    const managerVerdict = await runHighTierManagerOversight({
      org,
      customerMessage: params.messageText,
      draftReply: ticket.draftReply,
      juryVerdicts: verdicts,
      wokeReason,
    });
    ticket.managerVerdict = managerVerdict;
    await store.upsertTicket(ticket);
    await logAudit(
      org.id,
      ticketCode,
      `Manager AI (${managerVerdict.modelId})`,
      'EXECUTIVE_OVERSIGHT',
      `${managerVerdict.decision.toUpperCase()} (${managerVerdict.score}%): ${managerVerdict.oversightNote}`,
      managerVerdict.decision === 'escalate' ? 'warn' : 'success'
    );
    await sleep(380);
  }

  // Determine Escalation Reasons
  const reasons: string[] = [];
  if (org.approvalMode === 'baa') {
    reasons.push('BAA Mode (Boss Approves All) is active for this business.');
  }
  if (security.overallVerdict === 'warning') {
    reasons.push('Security Guard raised a medium-risk URL/file warning.');
  }
  if (avgOverall < org.minJuryScore) {
    reasons.push(`Jury consensus (${avgOverall}%) is below minimum threshold (${org.minJuryScore}%).`);
  }

  if (escalateVotes.length >= 2) {
    reasons.push(
      `No Jury majority: ${escalateVotes.length}/4 AI Jurors requested review (${escalateVotes
        .map((v) => v.jurorId.toUpperCase())
        .join(', ')}).`
    );
  } else if (criticalVetoes.length > 0) {
    reasons.push(
      `Critical pillar veto (${criticalVetoes
        .map((v) => `${v.jurorId.toUpperCase()} ${v.overallScore}%`)
        .join(', ')}).`
    );
  }

  if (ticket.managerVerdict?.decision === 'escalate') {
    reasons.push(`Executive Manager AI (${ticket.managerVerdict.modelId}) recommended Human Boss sign-off.`);
  }

  const lowerMsg = params.messageText.toLowerCase();
  const matchedKeywords = org.sensitiveKeywords.filter((kw) => {
    const clean = kw.trim().toLowerCase();
    if (!clean || clean === 'free' || clean === 'offer') return false;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return clean.includes('%')
      ? lowerMsg.includes(clean)
      : new RegExp(`\\b${escaped}\\b`, 'i').test(lowerMsg);
  });
  if (matchedKeywords.length > 0) {
    reasons.push(`Sensitive keyword(s) triggered: ${matchedKeywords.join(', ')}.`);
  }

  ticket.escalationReasons = reasons;

  await logAudit(
    org.id,
    ticketCode,
    '4-AI Jury',
    'JURY_VERDICT',
    `Total: ${avgOverall}% | Brand: ${avgBrand}% | Context: ${avgContext}% | Tone: ${avgTone}% | Policy: ${avgPolicy}% | Escalations: ${reasons.length}`,
    reasons.length > 0 ? 'warn' : 'success'
  );

  await sleep(360);

  // Stage 4: Auto-Pilot vs Boss Corner Office (HITL)
  const shouldAutoSend = org.approvalMode === 'auto_pilot' && reasons.length === 0;

  if (shouldAutoSend) {
    ticket.status = 'auto_sent';
    ticket.finalReply = ticket.draftReply;
    ticket.resolvedAt = new Date().toISOString();
    await store.upsertTicket(ticket);

    await store.addMessage({
      id: `msg_${crypto.randomUUID().slice(0, 10)}`,
      organizationId: org.id,
      orgSlug: org.slug,
      customerPhone,
      ticketId,
      sender: 'agent',
      text: ticket.finalReply,
      badge: `${org.name} • Auto-Pilot Sent (Jury ${avgOverall}%)`,
      createdAt: new Date().toISOString(),
    });

    emitOfficeEvent(
      'auto_sent',
      ticketCode,
      org.slug,
      'AUTO-PILOT → SMS EXPRESS TRUCK',
      `Consensus ${avgOverall}% (Brand ${avgBrand}% • Context ${avgContext}% • Tone ${avgTone}% • Policy ${avgPolicy}%)! Loading truck & shipping!`,
      `${ticketCode} • AUTO-SENT`,
      verdicts
    );

    await logAudit(org.id, ticketCode, 'Auto-Pilot', 'SMS_AUTO_SENT', `Delivered automatically (${avgOverall}% consensus).`, 'success');
  } else {
    ticket.status = 'pending_boss';
    await store.upsertTicket(ticket);
    void notifyBossPendingTicket(ticket);

    emitOfficeEvent(
      'boss_pending',
      ticketCode,
      org.slug,
      'MICHAEL (BOSS CORNER OFFICE)',
      `World's Best Boss on deck! ${reasons[0] || 'Awaiting executive sign-off or No-Reply order.'}`,
      `${ticketCode} • BOSS QUEUE`,
      verdicts
    );

    await logAudit(org.id, ticketCode, 'Boss Office', 'QUEUED_FOR_BOSS', reasons.join(' '), 'warn');
  }

  return ticket;
}

class TicketConflictError extends Error {
  public readonly statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = 'TicketConflictError';
  }
}

const resolvingTickets = new Set<string>();

export async function resolveBossDecision(params: {
  ticketId: string;
  action: 'approve' | 'edit_send' | 'rewrite' | 'reject' | 'no_reply';
  editedReply?: string;
  bossNote?: string;
}): Promise<ApprovalTicket> {
  if (resolvingTickets.has(params.ticketId)) {
    throw new TicketConflictError('Ticket decision is already being processed.');
  }
  resolvingTickets.add(params.ticketId);
  try {
    return await executeBossDecision(params);
  } finally {
    resolvingTickets.delete(params.ticketId);
  }
}

async function executeBossDecision(params: {
  ticketId: string;
  action: 'approve' | 'edit_send' | 'rewrite' | 'reject' | 'no_reply';
  editedReply?: string;
  bossNote?: string;
}): Promise<ApprovalTicket> {
  const ticket = await store.getTicketById(params.ticketId);
  if (!ticket) throw new Error('Ticket not found');
  if (ticket.status !== 'pending_boss') {
    throw new TicketConflictError(
      `Ticket ${ticket.ticketCode} is already ${ticket.status.replace('_', ' ')} and cannot be re-dispatched.`
    );
  }

  const rawOrg = await store.getOrganizationBySlug(ticket.orgSlug);
  const otherOrg = await store.getOrganizationBySlug(ticket.orgSlug === 'cleaning' ? 'real_estate' : 'cleaning');
  if (!rawOrg || !otherOrg) throw new Error('Organization not found');

  const dbSlots = (await store.getCalendarSlots(rawOrg.slug)).filter((s) => s.status === 'available');
  const org = {
    ...rawOrg,
    calendarSlots:
      dbSlots.length > 0
        ? dbSlots.map((s) => `${s.slotDate} ${s.slotTimeEst} (${s.assignedTo} - ${s.title})`).join(', ')
        : rawOrg.calendarSlots,
  };

  if (params.action === 'rewrite') {
    ticket.attempts += 1;
    ticket.bossNote = params.bossNote || 'Please refine tone and verify pricing.';
    ticket.status = 'processing';
    await store.upsertTicket(ticket);

    emitOfficeEvent(
      'jury_rewrite',
      ticket.ticketCode,
      ticket.orgSlug,
      'MICHAEL → PAM REWRITE',
      `"Make it punchier!" Boss note: "${ticket.bossNote}". Pam & 4-AI Jury are rewriting...`,
      `${ticket.ticketCode} • REWRITING`
    );

    const priorMessages = (await store.getMessages(org.slug))
      .filter((m) => m.sender !== 'system' && (m.customerPhone || '+1 (305) 555-0184') === ticket.customerPhone)
      .slice(-6)
      .map((m) => ({ sender: m.sender, text: m.text }));

    const newDraft = await generateSupportDraft({
      org,
      otherOrg,
      customerMessage: ticket.incomingText,
      conversationHistory: priorMessages,
      attachments: ticket.attachments,
      extractedFileNotes: [],
      bossInstruction: ticket.bossNote,
    });
    const newVerdicts = await runFourModelJury({
      org,
      otherOrg,
      customerMessage: ticket.incomingText,
      conversationHistory: priorMessages,
      draftReply: newDraft.draft,
      hasAttachments: ticket.attachments.length > 0,
    });

    const avgBrand = Math.round(newVerdicts.reduce((s, v) => s + v.brandScore, 0) / newVerdicts.length);
    const avgContext = Math.round(newVerdicts.reduce((s, v) => s + v.contextScore, 0) / newVerdicts.length);
    const avgTone = Math.round(newVerdicts.reduce((s, v) => s + (v.toneScore ?? v.overallScore), 0) / newVerdicts.length);
    const avgPolicy = Math.round(newVerdicts.reduce((s, v) => s + (v.policyScore ?? v.brandScore), 0) / newVerdicts.length);

    ticket.draftReply = newDraft.draft;
    ticket.juryVerdicts = newVerdicts;
    ticket.avgBrandScore = avgBrand;
    ticket.avgContextScore = avgContext;
    ticket.avgToneScore = avgTone;
    ticket.avgPolicyScore = avgPolicy;
    ticket.avgOverallScore = Math.round((avgBrand + avgContext + avgTone + avgPolicy) / 4);
    ticket.status = 'pending_boss';
    await store.upsertTicket(ticket);

    emitOfficeEvent(
      'boss_pending',
      ticket.ticketCode,
      ticket.orgSlug,
      'BOSS OFFICE — REVISED DRAFT READY',
      `Attempt #${ticket.attempts} re-audited (${ticket.avgOverallScore}% total). Back on Boss desk!`,
      `${ticket.ticketCode} • BOSS QUEUE`,
      newVerdicts
    );

    await logAudit(org.id, ticket.ticketCode, 'Regional Boss', 'REQUESTED_REWRITE', ticket.bossNote, 'info');
    return ticket;
  }

  if (params.action === 'no_reply') {
    ticket.status = 'rejected';
    ticket.finalReply = null;
    ticket.bossNote = params.bossNote?.trim() || 'Boss Order: Do Not Reply (No SMS sent to customer)';
    ticket.resolvedAt = new Date().toISOString();
    await store.upsertTicket(ticket);

    emitOfficeEvent(
      'boss_no_reply',
      ticket.ticketCode,
      ticket.orgSlug,
      'MICHAEL — DO NOT REPLY ORDER',
      `Boss ordered SILENCE on ${ticket.ticketCode}. Dismissed without sending any SMS to the customer!`,
      `${ticket.ticketCode} • NO REPLY`
    );

    await logAudit(org.id, ticket.ticketCode, 'Regional Boss', 'BOSS_NO_REPLY_DISMISSED', ticket.bossNote, 'warn');
    return ticket;
  }

  if (params.action === 'reject') {
    ticket.status = 'rejected';
    ticket.bossNote = params.bossNote || 'Rejected by Boss — not sent to customer.';
    ticket.resolvedAt = new Date().toISOString();
    await store.upsertTicket(ticket);

    await store.addMessage({
      id: `msg_${crypto.randomUUID().slice(0, 10)}`,
      organizationId: org.id,
      orgSlug: org.slug,
      customerPhone: ticket.customerPhone,
      ticketId: ticket.id,
      sender: 'system',
      text: `Ticket ${ticket.ticketCode} was held/rejected by the Regional Boss.`,
      createdAt: new Date().toISOString(),
    });

    emitOfficeEvent(
      'boss_rejected',
      ticket.ticketCode,
      ticket.orgSlug,
      'MICHAEL — REJECTED!',
      `"NO! GOD! PLEASE NO!" Ticket ${ticket.ticketCode} rejected & saved to Rejected Log.`,
      `${ticket.ticketCode} • REJECTED`
    );

    await logAudit(org.id, ticket.ticketCode, 'Regional Boss', 'TICKET_REJECTED', ticket.bossNote, 'error');
    return ticket;
  }

  // Approve or Edit & Send
  const finalText =
    params.action === 'edit_send' && params.editedReply?.trim()
      ? params.editedReply.trim()
      : ticket.draftReply;

  ticket.finalReply = finalText;
  ticket.bossNote = params.bossNote || null;
  ticket.status = 'approved_sent';
  ticket.resolvedAt = new Date().toISOString();
  await store.upsertTicket(ticket);

  if (ticket.channel === 'twilio_sms') {
    const twilioRes = await sendTwilioSms({
      to: ticket.customerPhone,
      fromOrgSlug: ticket.orgSlug,
      body: finalText,
    });
    await logAudit(org.id, ticket.ticketCode, 'Twilio Outbound', twilioRes.sent ? 'SMS_SENT' : 'SMS_SKIPPED', twilioRes.detail, twilioRes.sent ? 'success' : 'warn');
  }

  await store.addMessage({
    id: `msg_${crypto.randomUUID().slice(0, 10)}`,
    organizationId: org.id,
    orgSlug: org.slug,
    customerPhone: ticket.customerPhone,
    ticketId: ticket.id,
    sender: 'agent',
    text: finalText,
    badge: `${org.name} • Approved by Boss ✓`,
    createdAt: new Date().toISOString(),
  });

  emitOfficeEvent(
    'boss_approved',
    ticket.ticketCode,
    ticket.orgSlug,
    'MICHAEL — APPROVED! SHIP IT!',
    `Stamped & loaded onto the SMS Express Truck for ${ticket.customerName}!`,
    `${ticket.ticketCode} • SHIPPED`
  );

  await logAudit(
    org.id,
    ticket.ticketCode,
    'Regional Boss',
    params.action === 'edit_send' ? 'EDITED_AND_APPROVED' : 'APPROVED_AND_SENT',
    finalText.slice(0, 160),
    'success'
  );

  return ticket;
}
