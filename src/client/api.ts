import type {
  ApprovalMode,
  ApprovalTicket,
  BootstrapPayload,
  CalendarSlot,
  CustomerRecord,
  OfficeEvent,
  Organization,
} from '../shared/types.js';

export function formatEstTime(iso: string): string {
  try {
    return (
      new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).format(new Date(iso)) + ' EST'
    );
  } catch {
    return iso;
  }
}

export function formatEstDateTime(iso: string): string {
  try {
    return (
      new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        month: '2-digit',
        day: '2-digit',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).format(new Date(iso)) + ' EST'
    );
  } catch {
    return iso;
  }
}

export function splitFileName(filename: string): { base: string; ext: string } {
  const dot = filename.lastIndexOf('.');
  if (dot <= 0 || dot >= filename.length - 1) {
    return { base: filename, ext: '' };
  }
  return { base: filename.slice(0, dot), ext: filename.slice(dot) };
}

export async function checkAuthGate(): Promise<{ gateEnabled: boolean; unlocked: boolean }> {
  const res = await fetch('/api/auth/check');
  if (!res.ok) throw new Error('Failed to check access gate');
  return res.json();
}

export async function unlockAccessGate(code: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch('/api/auth/unlock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  if (res.ok) return { ok: true };
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  return { ok: false, error: body?.error || `Access denied (HTTP ${res.status}).` };
}

export async function fetchBootstrap(): Promise<BootstrapPayload> {
  const res = await fetch('/api/bootstrap');
  if (!res.ok) throw new Error(`Bootstrap failed (${res.status})`);
  return res.json();
}

export async function sendCustomerSms(params: {
  orgSlug: 'real_estate' | 'cleaning';
  customerName: string;
  customerPhone: string;
  messageText: string;
  files: File[];
}): Promise<{ ticket: ApprovalTicket }> {
  const form = new FormData();
  form.append('orgSlug', params.orgSlug);
  form.append('customerName', params.customerName);
  form.append('customerPhone', params.customerPhone);
  form.append('messageText', params.messageText);
  for (const file of params.files) {
    form.append('files', file);
  }
  const res = await fetch('/api/messages/send', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Send failed' }));
    throw new Error(err.error || 'Failed to send SMS');
  }
  return res.json();
}

export async function sendBossDecision(params: {
  ticketId: string;
  action: 'approve' | 'edit_send' | 'rewrite' | 'reject' | 'no_reply';
  editedReply?: string;
  bossNote?: string;
}): Promise<{ ticket: ApprovalTicket }> {
  const res = await fetch(`/api/tickets/${encodeURIComponent(params.ticketId)}/decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: params.action,
      editedReply: params.editedReply,
      bossNote: params.bossNote,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Decision failed' }));
    throw new Error(err.error || 'Failed to submit decision');
  }
  return res.json();
}

export async function saveCustomer(params: {
  orgSlug: 'real_estate' | 'cleaning';
  name: string;
  phone: string;
  language?: string;
  notes?: string;
  status?: 'active' | 'vip' | 'blocked';
}): Promise<{ customer: CustomerRecord }> {
  const res = await fetch('/api/customers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to save customer' }));
    throw new Error(err.error || 'Failed to save customer');
  }
  return res.json();
}

export async function setCustomerStatus(params: {
  orgSlug: 'real_estate' | 'cleaning';
  phone: string;
  status: 'active' | 'vip' | 'blocked';
  notes?: string;
}): Promise<{ customer: CustomerRecord }> {
  const res = await fetch('/api/customers/status', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to update customer status' }));
    throw new Error(err.error || 'Failed to update customer status');
  }
  return res.json();
}

export async function createCalendarSlot(params: {
  orgSlug: 'real_estate' | 'cleaning';
  title: string;
  slotDate: string;
  slotTimeEst: string;
  assignedTo: string;
}): Promise<{ slot: CalendarSlot }> {
  const res = await fetch('/api/calendar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) throw new Error('Failed to create calendar slot');
  return res.json();
}

export async function updateCalendarSlot(
  id: string,
  patch: {
    orgSlug?: 'real_estate' | 'cleaning';
    status: 'available' | 'booked';
    customerName?: string | null;
    customerPhone?: string | null;
  }
): Promise<{ slot: CalendarSlot }> {
  const res = await fetch(`/api/calendar/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error('Failed to update calendar slot');
  return res.json();
}

export async function deleteCalendarSlot(id: string, orgSlug?: 'real_estate' | 'cleaning'): Promise<void> {
  const qs = orgSlug ? `?orgSlug=${encodeURIComponent(orgSlug)}` : '';
  const res = await fetch(`/api/calendar/${encodeURIComponent(id)}${qs}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete calendar slot');
}

export async function updateOrganization(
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
): Promise<{ organization: Organization }> {
  const res = await fetch(`/api/organizations/${slug}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Update failed' }));
    throw new Error(err.error || 'Failed to update business settings');
  }
  return res.json();
}

export async function resetDemoData(): Promise<void> {
  const res = await fetch('/api/demo/reset', { method: 'POST' });
  if (!res.ok) throw new Error('Failed to reset demo');
}

export function subscribeOfficeEvents(
  onEvent: (evt: OfficeEvent) => void,
  onStatusChange?: (connected: boolean) => void
): () => void {
  const es = new EventSource('/api/events');
  es.onopen = () => onStatusChange?.(true);
  es.onerror = () => onStatusChange?.(false);
  es.onmessage = (msg) => {
    onStatusChange?.(true);
    try {
      const parsed = JSON.parse(msg.data) as OfficeEvent;
      onEvent(parsed);
    } catch {
      // ignore malformed pings
    }
  };
  return () => {
    onStatusChange?.(false);
    es.close();
  };
}
