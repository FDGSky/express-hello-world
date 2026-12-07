import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { processIncomingCustomerMessage } from '../services/pipeline.js';

export const twilioRouter = Router();

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Cryptographic Twilio X-Twilio-Signature HMAC-SHA1 verification
 * Prevents attackers from spoofing webhook POSTs to drain AI credits or inject fake tickets.
 */
function verifyTwilioSignature(req: Request, authToken: string): boolean {
  const providedSig = String(req.headers['x-twilio-signature'] || '').trim();
  if (!providedSig) return false;

  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
  if (!host) return false;

  const fullUrl = `${proto}://${host}${req.originalUrl}`;
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const sortedKeys = Object.keys(body).sort();
  let data = fullUrl;
  for (const key of sortedKeys) {
    data += key + String(body[key] ?? '');
  }

  const expectedSig = crypto.createHmac('sha1', authToken).update(data, 'utf8').digest('base64');
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Real Twilio SMS Webhook (US A2P 10DLC ready)
 * Configure your Twilio phone number Messaging webhook to:
 *   POST https://<your-render-url>/api/webhooks/twilio/sms
 */
twilioRouter.post('/sms', async (req: Request, res: Response) => {
  try {
    const authToken = process.env.TWILIO_AUTH_TOKEN?.trim();
    if (!authToken) {
      if (process.env.ALLOW_UNSIGNED_TWILIO_DEV !== 'true') {
        res.status(503).json({ error: 'Twilio webhook is disabled until TWILIO_AUTH_TOKEN is configured.' });
        return;
      }
    } else if (!verifyTwilioSignature(req, authToken)) {
      res.status(403).json({ error: 'Invalid or missing X-Twilio-Signature.' });
      return;
    }

    const fromPhone = String(req.body?.From || '+1 (000) 000-0000').trim().slice(0, 32);
    const toPhone = String(req.body?.To || '').trim().slice(0, 32);
    const bodyText = String(req.body?.Body || '').trim().slice(0, 2000);

    const realtyPhone = process.env.TWILIO_PHONE_REALESTATE?.trim();
    const orgSlug = realtyPhone && toPhone === realtyPhone ? 'real_estate' : 'cleaning';

    const ticket = await processIncomingCustomerMessage({
      orgSlug,
      customerName: `SMS ${fromPhone}`,
      customerPhone: fromPhone,
      messageText: bodyText || '[Empty SMS]',
      channel: 'twilio_sms',
      files: [],
    });

    res.type('text/xml');
    if (ticket.status === 'auto_sent' && ticket.finalReply) {
      res.send(`<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escapeXml(ticket.finalReply)}</Message></Response>`);
      return;
    }

    // In BAA or escalated mode, hold reply until Boss approves in web/iPhone app
    res.send('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
  } catch (err) {
    console.error('[Twilio Webhook] Error:', err);
    res.status(500).type('text/xml').send('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
  }
});
