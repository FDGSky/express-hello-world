import type { ApprovalTicket } from '../../shared/types.js';

export async function sendTwilioSms(params: {
  to: string;
  fromOrgSlug: 'cleaning' | 'real_estate';
  body: string;
}): Promise<{ sent: boolean; detail: string }> {
  const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const token = process.env.TWILIO_AUTH_TOKEN?.trim();
  const from =
    params.fromOrgSlug === 'real_estate'
      ? process.env.TWILIO_PHONE_REALESTATE?.trim()
      : process.env.TWILIO_PHONE_CLEANING?.trim();

  if (!sid || !token || !from) {
    return { sent: false, detail: 'Twilio outbound credentials not configured.' };
  }

  try {
    const auth = Buffer.from(`${sid}:${token}`).toString('base64');
    const form = new URLSearchParams({
      To: params.to,
      From: from,
      Body: params.body,
    });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { sent: false, detail: `Twilio HTTP ${res.status}: ${errText.slice(0, 120)}` };
    }
    return { sent: true, detail: `Twilio SMS delivered to ${params.to}` };
  } catch (err) {
    return { sent: false, detail: `Twilio error: ${(err as Error).message}` };
  }
}

export async function notifyBossPendingTicket(ticket: ApprovalTicket): Promise<void> {
  const alertPhone = process.env.BOSS_ALERT_PHONE?.trim();
  const webhookUrl = process.env.BOSS_ALERT_WEBHOOK_URL?.trim();

  if (alertPhone) {
    await sendTwilioSms({
      to: alertPhone,
      fromOrgSlug: ticket.orgSlug,
      body: `[Mini Office AI] ${ticket.ticketCode} (${ticket.orgName}) needs Boss approval. Jury: ${ticket.avgOverallScore}/100. Open app to Approve/Reject.`,
    });
  }

  if (webhookUrl) {
    try {
      await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: `👑 Boss Approval Needed [${ticket.ticketCode}] • ${ticket.orgName}\nCustomer: ${ticket.customerName} (${ticket.customerPhone})\nJury: ${ticket.avgOverallScore}/100\nDraft: ${ticket.draftReply}`,
          ticketCode: ticket.ticketCode,
          orgName: ticket.orgName,
          avgScore: ticket.avgOverallScore,
        }),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // Non-blocking alert
    }
  }
}
