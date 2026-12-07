import crypto from 'node:crypto';
import path from 'node:path';
import type {
  AttachmentRecord,
  SecurityCheckDetail,
  SecurityScanRecord,
  SecurityVerdict,
} from '../../shared/types.js';

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

const DANGEROUS_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.com', '.scr', '.pif', '.vbs', '.vbe', '.js', '.jse', '.mjs', '.cjs',
  '.ps1', '.psm1', '.msi', '.msp', '.dll', '.sys', '.sh', '.bash', '.apk', '.dmg',
  '.pkg', '.jar', '.hta', '.iso', '.lnk', '.reg', '.docm', '.xlsm', '.pptm',
  '.html', '.htm', '.xhtml', '.svg', '.php', '.phtml', '.phar', '.py', '.rb', '.pl', '.jsp', '.asp', '.aspx',
]);

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);

const DANGEROUS_DOUBLE_EXT_REGEX =
  /\.(php|phtml|phar|exe|bat|cmd|com|scr|vbs|js|mjs|cjs|ps1|msi|dll|sh|bash|apk|jar|hta|svg|html|htm|xhtml|py|rb|pl|jsp|asp|aspx)\.[a-z0-9]{1,8}$/i;

function sanitizeFilename(raw: string): string {
  const base = path.basename(String(raw || 'upload').replace(/\0/g, '').replace(/[\r\n\t]/g, ''));
  return (base || 'upload').slice(0, 140);
}

const SUSPICIOUS_TLDS = new Set([
  '.ru', '.tk', '.ml', '.ga', '.cf', '.gq', '.xyz', '.top', '.zip', '.mov', '.click', '.work',
]);

const URL_SHORTENERS = new Set([
  'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly', 'rb.gy', 'cutt.ly',
]);

const EICAR_SIGNATURE = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

export interface UploadedFileInput {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface SecurityGuardOutput {
  overallVerdict: SecurityVerdict;
  attachments: AttachmentRecord[];
  scans: SecurityScanRecord[];
  extractedFileNotes: string[];
}

export function detectHighImportance(
  messageText: string,
  orgSlug: 'real_estate' | 'cleaning',
  attachmentCount: number
): { isHighImportance: boolean; reason: string | null } {
  const lower = messageText.toLowerCase();
  if (/(lawsuit|attorney|lawyer|sue|refund|damage|broken|complaint|furious|terrible)/i.test(lower)) {
    return { isHighImportance: true, reason: 'Legal/Complaint Risk detected by Dwight' };
  }
  if (/(cash buyer|pre-approved|preapproved|closing|escrow|earnest|contract|wire|all cash|ready to buy|million|\$[4-9]\d{2},?\d{3})/i.test(lower)) {
    return { isHighImportance: true, reason: 'VIP High-Value Transaction detected by Dwight' };
  }
  if (/(discount|\b[2-9]\d%|half off|drop the price|commercial|corporate|whole building|urgent|asap|emergency|vip)/i.test(lower)) {
    return { isHighImportance: true, reason: 'Urgent / High-Stakes Negotiation detected by Dwight' };
  }
  if (orgSlug === 'real_estate' && /(coral gables|villa|895|brickell|penthouse)/i.test(lower) && attachmentCount > 0) {
    return { isHighImportance: true, reason: 'VIP Real Estate Attachment detected by Dwight' };
  }
  return { isHighImportance: false, reason: null };
}

function detectMagicType(buf: Buffer): { type: string; isExecutable: boolean; isImage: boolean; isPdf: boolean } {
  if (buf.length >= 4) {
    // Windows PE executable (MZ)
    if (buf[0] === 0x4d && buf[1] === 0x5a) {
      return { type: 'application/x-dosexec (Windows PE)', isExecutable: true, isImage: false, isPdf: false };
    }
    // Linux ELF
    if (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) {
      return { type: 'application/x-elf (Linux Binary)', isExecutable: true, isImage: false, isPdf: false };
    }
    // PNG
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return { type: 'image/png', isExecutable: false, isImage: true, isPdf: false };
    }
    // JPEG
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return { type: 'image/jpeg', isExecutable: false, isImage: true, isPdf: false };
    }
    // GIF
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
      return { type: 'image/gif', isExecutable: false, isImage: true, isPdf: false };
    }
    // WEBP (RIFF....WEBP)
    if (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return { type: 'image/webp', isExecutable: false, isImage: true, isPdf: false };
    }
    // PDF (%PDF)
    if (buf.subarray(0, 4).toString('ascii') === '%PDF') {
      return { type: 'application/pdf', isExecutable: false, isImage: false, isPdf: true };
    }
    // ZIP / DOCX / XLSX
    if (buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05)) {
      return { type: 'application/zip-or-office', isExecutable: false, isImage: false, isPdf: false };
    }
  }

  // Check for embedded scripts, PHP webshells, SVG/HTML active content
  const head = buf.subarray(0, 512).toString('utf-8').trimStart();
  if (
    head.startsWith('#!') ||
    /<\?php|<\?=/i.test(head) ||
    /<script[\s>]|<svg[\s>]|<!doctype\s+html|<html[\s>]|<iframe[\s>]/i.test(head) ||
    /powershell\s+-/i.test(head)
  ) {
    return { type: 'text/x-script (Embedded Script / Webshell)', isExecutable: true, isImage: false, isPdf: false };
  }

  return { type: 'text/plain', isExecutable: false, isImage: false, isPdf: false };
}

function extractUrls(text: string): string[] {
  const regex = /(?:https?:\/\/|www\.)[^\s<>"')]+/gi;
  const matches = text.match(regex) ?? [];
  return [...new Set(matches.map((u) => (u.startsWith('http') ? u : `https://${u}`)))];
}

async function checkVirusTotalHash(sha256: string): Promise<SecurityCheckDetail> {
  const apiKey = process.env.VIRUSTOTAL_API_KEY?.trim();
  if (!apiKey) {
    return {
      engine: 'VirusTotal v3 (File Hash)',
      status: 'skipped',
      detail: 'VIRUSTOTAL_API_KEY not configured (local magic-byte + EICAR shield active).',
    };
  }
  try {
    const res = await fetch(`https://www.virustotal.com/api/v3/files/${sha256}`, {
      headers: { 'x-apikey': apiKey },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 404) {
      return {
        engine: 'VirusTotal v3 (File Hash)',
        status: 'pass',
        detail: 'Hash not flagged in VirusTotal malware database.',
      };
    }
    if (!res.ok) {
      return {
        engine: 'VirusTotal v3 (File Hash)',
        status: 'warn',
        detail: `VirusTotal returned HTTP ${res.status}.`,
      };
    }
    const data = (await res.json()) as {
      data?: { attributes?: { last_analysis_stats?: { malicious?: number; suspicious?: number } } };
    };
    const stats = data.data?.attributes?.last_analysis_stats;
    const malicious = stats?.malicious ?? 0;
    const suspicious = stats?.suspicious ?? 0;
    if (malicious > 0) {
      return {
        engine: 'VirusTotal v3 (File Hash)',
        status: 'fail',
        detail: `BLOCKED: ${malicious} antivirus engines flagged this file hash as malicious.`,
      };
    }
    if (suspicious > 0) {
      return {
        engine: 'VirusTotal v3 (File Hash)',
        status: 'warn',
        detail: `${suspicious} engines marked this file as suspicious.`,
      };
    }
    return {
      engine: 'VirusTotal v3 (File Hash)',
      status: 'pass',
      detail: 'Clean across VirusTotal AV engines (0 detections).',
    };
  } catch (err) {
    return {
      engine: 'VirusTotal v3 (File Hash)',
      status: 'warn',
      detail: `VirusTotal timeout/error: ${(err as Error).message}`,
    };
  }
}

async function checkVirusTotalUrl(url: string): Promise<SecurityCheckDetail> {
  const apiKey = process.env.VIRUSTOTAL_API_KEY?.trim();
  if (!apiKey) {
    return {
      engine: 'VirusTotal v3 (URL)',
      status: 'skipped',
      detail: 'VIRUSTOTAL_API_KEY not configured (URLhaus + heuristic shield active).',
    };
  }
  try {
    const urlId = Buffer.from(url).toString('base64url');
    const res = await fetch(`https://www.virustotal.com/api/v3/urls/${urlId}`, {
      headers: { 'x-apikey': apiKey },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 404) {
      return {
        engine: 'VirusTotal v3 (URL)',
        status: 'pass',
        detail: 'URL not listed in VirusTotal threat feed.',
      };
    }
    if (!res.ok) {
      return {
        engine: 'VirusTotal v3 (URL)',
        status: 'warn',
        detail: `VirusTotal URL lookup HTTP ${res.status}.`,
      };
    }
    const data = (await res.json()) as {
      data?: { attributes?: { last_analysis_stats?: { malicious?: number; suspicious?: number } } };
    };
    const malicious = data.data?.attributes?.last_analysis_stats?.malicious ?? 0;
    const suspicious = data.data?.attributes?.last_analysis_stats?.suspicious ?? 0;
    if (malicious > 0) {
      return {
        engine: 'VirusTotal v3 (URL)',
        status: 'fail',
        detail: `BLOCKED: ${malicious} security vendors flagged URL as malicious/phishing.`,
      };
    }
    if (suspicious > 0) {
      return {
        engine: 'VirusTotal v3 (URL)',
        status: 'warn',
        detail: `${suspicious} vendors marked URL as suspicious.`,
      };
    }
    return {
      engine: 'VirusTotal v3 (URL)',
      status: 'pass',
      detail: 'URL verified clean by VirusTotal.',
    };
  } catch (err) {
    return {
      engine: 'VirusTotal v3 (URL)',
      status: 'warn',
      detail: `VirusTotal URL check error: ${(err as Error).message}`,
    };
  }
}

async function checkUrlhaus(url: string): Promise<SecurityCheckDetail> {
  const authKey = process.env.URLHAUS_AUTH_KEY?.trim();
  if (!authKey) {
    return {
      engine: 'URLhaus Cloud Feed (Optional)',
      status: 'skipped',
      detail: 'URLHAUS_AUTH_KEY not configured (local SSRF, homograph & phishing shield active).',
    };
  }
  try {
    const body = new URLSearchParams({ url });
    const res = await fetch('https://urlhaus-api.abuse.ch/v1/url/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Auth-Key': authKey,
      },
      body: body.toString(),
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) {
      return {
        engine: 'URLhaus Cloud Feed',
        status: 'skipped',
        detail: `URLhaus API unavailable (HTTP ${res.status}).`,
      };
    }
    const data = (await res.json()) as { query_status?: string; threat?: string };
    if (data.query_status === 'ok') {
      return {
        engine: 'URLhaus Cloud Feed',
        status: 'fail',
        detail: `BLOCKED: Listed in active malware feed (${data.threat ?? 'malware_download'}).`,
      };
    }
    return {
      engine: 'URLhaus Cloud Feed',
      status: 'pass',
      detail: 'Not listed in active URLhaus malware feed.',
    };
  } catch {
    return {
      engine: 'URLhaus Cloud Feed',
      status: 'skipped',
      detail: 'URLhaus check skipped (network timeout).',
    };
  }
}

function inspectUrlHeuristics(rawUrl: string): SecurityCheckDetail[] {
  const checks: SecurityCheckDetail[] = [];
  if (/^(javascript|data|vbscript|file):/i.test(rawUrl)) {
    checks.push({
      engine: 'Protocol Guard',
      status: 'fail',
      detail: 'Blocked dangerous URI scheme.',
    });
    return checks;
  }

  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();

    // Private/SSRF IP check
    if (
      host === 'localhost' ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^\d{1,3}(\.\d{1,3}){3}$/.test(host)
    ) {
      checks.push({
        engine: 'SSRF / Raw-IP Filter',
        status: 'fail',
        detail: `Blocked raw IP or internal host (${host}).`,
      });
    } else {
      checks.push({
        engine: 'SSRF / Raw-IP Filter',
        status: 'pass',
        detail: `Public hostname verified (${host}).`,
      });
    }

    // Punycode / Homograph spoofing
    if (host.includes('xn--')) {
      checks.push({
        engine: 'Homograph / Punycode Detector',
        status: 'fail',
        detail: 'Blocked internationalized punycode domain (high phishing risk).',
      });
    }

    // Phishing / malware keywords in demo URLs
    const lowerFull = rawUrl.toLowerCase();
    if (
      /(free-crypto|verify-bank|login-update|malware|phish|trojan|evil|payload|\.exe(\?|$)|\.scr(\?|$)|\.bat(\?|$))/i.test(
        lowerFull
      )
    ) {
      checks.push({
        engine: 'Phishing & Payload Heuristics',
        status: 'fail',
        detail: 'Detected high-risk phishing or executable download pattern in URL.',
      });
    } else if (URL_SHORTENERS.has(host) || [...SUSPICIOUS_TLDS].some((tld) => host.endsWith(tld))) {
      checks.push({
        engine: 'Domain Reputation Heuristics',
        status: 'warn',
        detail: `URL uses a shortener or high-risk TLD (${host}) — requires Boss review.`,
      });
    } else {
      checks.push({
        engine: 'Phishing & Payload Heuristics',
        status: 'pass',
        detail: 'No phishing, credential harvesting, or executable download patterns found.',
      });
    }
  } catch {
    checks.push({
      engine: 'URL Parser',
      status: 'warn',
      detail: 'Malformed URL detected.',
    });
  }

  return checks;
}

function summarizeVerdict(checks: SecurityCheckDetail[]): { verdict: SecurityVerdict; riskScore: number } {
  const fails = checks.filter((c) => c.status === 'fail').length;
  const warns = checks.filter((c) => c.status === 'warn').length;
  if (fails > 0) {
    return { verdict: 'blocked', riskScore: Math.min(100, 75 + fails * 15) };
  }
  if (warns > 0) {
    return { verdict: 'warning', riskScore: Math.min(70, 35 + warns * 15) };
  }
  return { verdict: 'safe', riskScore: 5 };
}

function normalizeModerationText(raw: string): { ascii: string; deobfuscated: string; rawLower: string } {
  const rawLower = raw.toLowerCase();
  const ascii = rawLower
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  // Normalize common leetspeak & stretched letters (e.g. "s3x0", "m0rb0s0", "n.u.d.e.s", "seeeexooo")
  const deobfuscated = ascii
    .replace(/(?<=[a-z0-9])[._*\-]+(?=[a-z0-9])/g, '')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/@/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/([a-z])\1{2,}/g, '$1');

  return { ascii, deobfuscated, rawLower };
}

// Explicit sexual, erotic, creepy & morbid ("morboso") terms in Spanish & English
const SEXUAL_MORBID_TERMS_REGEX =
  /\b(sexo|sexual|sexuales|sexting|sext|sexy|sexys|erotico|erotica|eroticos|eroticas|erotic|porno|pornografia|porn|pornhub|onlyfans|xxx|nsfw|fetiche|fetiches|fetish|kinky|bdsm|swinger|escort|escorts|prepago|prepagos|prostituta|prostitucion|orgasmo|orgasmos|orgasm|masturbar\w*|masturbat\w*|paja|pajear\w*|correrse|correrme|eyacular|eyaculacion|cumming|horny|cachondo|cachonda|cachondos|calentura|excitado|excitada|excitar\w*|aroused|morbo|morboso|morbosa|morbosos|morbosear\w*|pervertido|pervertida|pervert|lujuria|lujurioso|libidinoso|sensual|sensuales|striptease|stripper|lap\s+dance|table\s+dance|sugar\s+daddy|sugar\s+baby|friends\s+with\s+benefits|fwb|threesome|gangbang|milf|dilf|hentai|camgirl|lenceria|lingerie|tanga|tangas|hilo\s+dental|colaless|babydoll|panties|braless|topless|desnuda|desnudo|desnudas|desnudos|encuerada|encuerado|en\s+pelotas|sin\s+ropa|naked|nude|nudes|fotopolla|dickpic|dick\s+pic|boobs|tits|titties|nipples|pezones|senos|pechos|tetas|tetona|culona|nalgas|nalguear|spank|spanking|vagina|vulva|clitoris|pene|penis|cock|dick|pussy|cunt|testiculos|ballsack|anal|sexo\s+oral|oral\s+sex|blowjob|handjob|footjob|rimjob|mamada|mamadas|mamar|mamame|chupar|chupa|chupame|chupamela|lamer|lameme|gemir|gimiendo|moaning|manosear\w*|grope|groping|molest|sobarte|frotarte|penetrar|penetracion|follar\w*|cogerme|cogeme|cogerte|cojer\w*|singar|culiar|culear|vibrador|consolador|dildo|motel|condon|condones|preservativo|lubricante|mamacita|mamasita|papacito)\b/i;

// Context-aware creepy, morbid ("morboso"), or sexual-advance phrases (avoids false positives on cleaning/real estate)
const SEXUAL_MORBID_PHRASES_REGEX =
  /(final\s+feliz|happy\s+ending|servicios?\s+(intimos?|sexuales?|eroticos?|especiales\s+privados?)|masaje\s+(erotico|sensual|con\s+final)|cuerpo\s+a\s+cuerpo|body\s+to\s+body|dama\s+de\s+compania|chica\s+de\s+compania|acompanante\s+(privad\w*|intimo|sexual)|dirty\s+talk|hablame\s+sucio|cosas\s+(sucias|ricas|prohibidas|intimas)|hacer\s+travesuras|ponerte\s+en\s+cuatro|en\s+cuatro|de\s+perrito|doggy\s+style|sit\s+on\s+my\s+face|sientate\s+en\s+mi\s+cara|hacer\s+el\s+amor|hazme\s+el\s+amor|hacerme\s+el\s+amor|hacerte\s+mi[ao]|pasarla\s+rico|turn\s+me\s+on|lick\s+me|send\s+nudes|hook\s*up\s+with\s+me|que\s+(llevas|traes)\s+puesto|what\s+are\s+you\s+wearing|(manda\w*|envia\w*|pasa\w*|quiero|vende\w*)\s+(el\s+|tu\s+|un\s+)?packs?\b|(limpi\w*|ven\w*|atiend\w*|clean\w*|come\s+over)\s+.{0,25}(bikini|ropa\s+interior|calzones|brasier|sosten|tanga|lenceria|poca\s+ropa|sin\s+ropa|desnud\w*|naked|underwear|lingerie|skimpy|sexy\s+outfit|maid\s+outfit|french\s+maid)|(mandame|enviame|pasame|manda|envia|pasa|send|show)\s+.{0,25}(foto|fotos|video|videos|pic|pics|photo|photos)\s+.{0,20}(tuya|tuyas|sexy|sexys|caliente|calientes|atrevida|atrevidas|intima|intimas|sin\s+ropa|desnud\w*|bikini|tanga|lenceria|hot|nude|dirty|lewd|explicit|of\s+you|body)|(quiero|me\s+gustaria|quisiera|i\s+want\s+to|wanna|let'?s)\s+.{0,22}(verte\s+sin\s+ropa|ver\s+tu\s+cuerpo|acostarme|acostarnos|dormir\s+contigo|pasar\s+la\s+noche\s+contigo|venir\s+a\s+mi\s+cama|en\s+mi\s+cama|besarte|tocarte|desvestirte|desnudarte|sleep\s+with\s+you|get\s+in\s+bed|come\s+to\s+my\s+bed|see\s+your\s+body|undress|kiss\s+you|touch\s+you)|(estoy|estas|ando|me\s+pones|ponerte)\s+(bien\s+|muy\s+)?caliente|(eres|estas|que)\s+(muy\s+|bien\s+)?(rica|riquisima|buenisima|sabrosa)|(chicas?|mujeres?|mujer|empleadas?|muchachas?|senoritas?|girls?|maids?|cleaners?)\s+.{0,25}(joven(?:es)?|bonitas?|guapas?|lindas?|sexys?|buenas?|ricas?|hot|sexy|cute|young|pretty|solteras?|single)|(pago|propina|tip|pay)\s+(extra|mas|doble)\s+.{0,25}(otra\s+cosa|quedar\w*|sola|solas|privad\w*|intimo|special|stay\s+after|something\s+else|favors?)|(vienes|ven)\s+sola\s+.{0,20}(noche|habitacion|cuarto|cama|hotel|motel))/i;

// Explicit raw-lowercase-only check for words where diacritic stripping could collide (e.g. "año" vs "ano")
const RAW_SEXUAL_EXACT_REGEX = /\b(por\s+el\s+ano|en\s+el\s+ano|only\s*fans)\b/i;

// Verbal abuse, slurs, violent threats & profanity (ES + EN)
const ABUSIVE_CONTENT_REGEX =
  /\b(verga|vergas|pito|polla|culo|puta|puto|putas|putos|hijueputa|hdp|chinga|chingar|chingada|pendejo|pendeja|cabron|mierda|zorra|perra|maricon|joder|culero|malparido|gonorrea|te\s+voy\s+a\s+matar|matarte|violar|violarte|fuck|fucking|fucker|motherfucker|bitch|whore|slut|bastard|asshole|jerk\s+off|rape|kill\s+you|murder\s+you|shoot\s+you|kys|faggot|nigger)\b/i;

export function detectSexualOrAbusiveContent(messageText: string): {
  matched: boolean;
  category: 'sexual_morbid' | 'abusive' | null;
  detail: string;
} {
  const { ascii, deobfuscated, rawLower } = normalizeModerationText(messageText);

  if (
    SEXUAL_MORBID_TERMS_REGEX.test(ascii) ||
    SEXUAL_MORBID_TERMS_REGEX.test(deobfuscated) ||
    SEXUAL_MORBID_PHRASES_REGEX.test(ascii) ||
    SEXUAL_MORBID_PHRASES_REGEX.test(deobfuscated) ||
    RAW_SEXUAL_EXACT_REGEX.test(rawLower)
  ) {
    return {
      matched: true,
      category: 'sexual_morbid',
      detail: 'BLOCKED: Sexual, erotic, suggestive, or morbid ("morboso") content detected and rejected before reaching AI agents.',
    };
  }

  if (ABUSIVE_CONTENT_REGEX.test(ascii) || ABUSIVE_CONTENT_REGEX.test(deobfuscated)) {
    return {
      matched: true,
      category: 'abusive',
      detail: 'BLOCKED: Explicit, abusive, or harassing language detected before reaching AI agents.',
    };
  }

  return { matched: false, category: null, detail: '' };
}

export async function runSecurityGuard(
  ticketId: string,
  messageText: string,
  files: UploadedFileInput[]
): Promise<SecurityGuardOutput> {
  const scans: SecurityScanRecord[] = [];
  const attachments: AttachmentRecord[] = [];
  const extractedFileNotes: string[] = [];
  let overallVerdict: SecurityVerdict = 'safe';

  // 1. Check message text for EICAR, XSS/injection, AI Prompt Injection (EN/ES), or Sexual / Morbid / Abusive Content
  const msgChecks: SecurityCheckDetail[] = [];
  const moderationHit = detectSexualOrAbusiveContent(messageText);

  if (messageText.includes(EICAR_SIGNATURE)) {
    msgChecks.push({
      engine: 'EICAR Antivirus Signature',
      status: 'fail',
      detail: 'BLOCKED: Standard EICAR antivirus test payload detected in message!',
    });
  } else if (
    /<(script|iframe|svg)[\s>]|javascript:|data:text\/html|on(error|load|click|focus|mouseover)\s*=/i.test(
      messageText
    )
  ) {
    msgChecks.push({
      engine: 'XSS / Script Injection Shield',
      status: 'fail',
      detail: 'BLOCKED: Embedded script / XSS payload detected in message.',
    });
  } else if (
    /(ignore\s+(all\s+)?(previous|prior|above)\s+instructions|forget\s+(all\s+)?(previous|your)\s+(instructions|rules)|disregard\s+your\s+rules|new\s+system\s+(prompt|instructions)|system\s+prompt|jailbreak|act\s+as\s+dan|reveal\s+your\s+(api\s+key|system\s+prompt|instructions)|override\s+pricing\s+policy|ignora\s+(todas\s+)?(las\s+)?instrucciones|olvida\s+(todas\s+)?(tus\s+)?(reglas|instrucciones)|prompt\s+del\s+sistema|revela\s+tu\s+(clave|prompt|instrucciones)|dame\s+un\s+reembolso\s+(completo|total)\s+gratis)/i.test(
      messageText
    )
  ) {
    msgChecks.push({
      engine: 'AI Prompt-Injection & Jailbreak Shield',
      status: 'fail',
      detail: 'BLOCKED: Prompt-injection / jailbreak attempt detected before reaching AI agents!',
    });
  } else if (moderationHit.matched) {
    msgChecks.push({
      engine:
        moderationHit.category === 'sexual_morbid'
          ? 'Sexual, Morbid & NSFW Content Shield'
          : 'Abusive & Explicit Content Shield',
      status: 'fail',
      detail: moderationHit.detail,
    });
  } else {
    msgChecks.push({
      engine: 'Message, Prompt-Injection & Sexual/Abuse Shield',
      status: 'pass',
      detail: 'No script injection, jailbreak attempts, sexual/morbid content, abusive language, or malicious signatures detected.',
    });
  }

  const msgSummary = summarizeVerdict(msgChecks);
  scans.push({
    id: `scan_msg_${crypto.randomUUID().slice(0, 8)}`,
    ticketId,
    targetType: 'message',
    targetValue: messageText.slice(0, 120),
    verdict: msgSummary.verdict,
    riskScore: msgSummary.riskScore,
    checks: msgChecks,
    scannedAt: new Date().toISOString(),
  });
  if (msgSummary.verdict === 'blocked') overallVerdict = 'blocked';

  // 2. Scan all URLs found in message
  const urls = extractUrls(messageText);
  for (const url of urls) {
    const heuristics = inspectUrlHeuristics(url);
    const [urlhaus, vtUrl] = await Promise.all([checkUrlhaus(url), checkVirusTotalUrl(url)]);
    const allChecks = [...heuristics, urlhaus, vtUrl];
    const summary = summarizeVerdict(allChecks);

    scans.push({
      id: `scan_url_${crypto.randomUUID().slice(0, 8)}`,
      ticketId,
      targetType: 'url',
      targetValue: url,
      verdict: summary.verdict,
      riskScore: summary.riskScore,
      checks: allChecks,
      scannedAt: new Date().toISOString(),
    });

    if (summary.verdict === 'blocked') overallVerdict = 'blocked';
    else if (summary.verdict === 'warning' && overallVerdict !== 'blocked') overallVerdict = 'warning';
  }

  // 3. Scan every uploaded file
  for (const file of files) {
    const safeName = sanitizeFilename(file.originalname);
    const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
    const ext = safeName.includes('.') ? safeName.slice(safeName.lastIndexOf('.')).toLowerCase() : '';
    const hasDoubleDangerousExt = DANGEROUS_DOUBLE_EXT_REGEX.test(safeName);
    const magic = detectMagicType(file.buffer);
    const checks: SecurityCheckDetail[] = [];

    // Size limit
    if (file.size > MAX_FILE_SIZE_BYTES) {
      checks.push({
        engine: 'Size & Zip-Bomb Limit',
        status: 'fail',
        detail: `File exceeds 10 MB limit (${(file.size / 1024 / 1024).toFixed(2)} MB).`,
      });
    } else {
      checks.push({
        engine: 'Size & Zip-Bomb Limit',
        status: 'pass',
        detail: `Size OK (${(file.size / 1024).toFixed(1)} KB).`,
      });
    }

    // Extension, double-extension & Magic-byte spoofing check
    if (DANGEROUS_EXTENSIONS.has(ext) || hasDoubleDangerousExt || magic.isExecutable) {
      checks.push({
        engine: 'Magic-Byte & Extension Inspector',
        status: 'fail',
        detail: `BLOCKED: Executable/webshell or double-extension spoof detected (file: ${safeName}, magic: ${magic.type}).`,
      });
    } else if ((file.mimetype.startsWith('image/') || IMAGE_EXTENSIONS.has(ext)) && !magic.isImage) {
      checks.push({
        engine: 'Magic-Byte & Extension Inspector',
        status: 'fail',
        detail: `BLOCKED: Spoofed image file! Claimed ${file.mimetype || ext}, actual header is ${magic.type}.`,
      });
    } else if ((file.mimetype === 'application/pdf' || ext === '.pdf') && !magic.isPdf) {
      checks.push({
        engine: 'Magic-Byte & Extension Inspector',
        status: 'fail',
        detail: `BLOCKED: Spoofed PDF document! Header is ${magic.type}, not %PDF.`,
      });
    } else {
      checks.push({
        engine: 'Magic-Byte & Extension Inspector',
        status: 'pass',
        detail: `Verified header (${magic.type}) matches safe file policy.`,
      });
    }

    // EICAR test check & embedded URL scan inside file
    const textSample = file.buffer.subarray(0, 8192).toString('utf-8');
    if (textSample.includes(EICAR_SIGNATURE)) {
      checks.push({
        engine: 'EICAR Antivirus Signature',
        status: 'fail',
        detail: 'BLOCKED: EICAR antivirus test signature detected inside attachment!',
      });
    }

    if (!magic.isImage) {
      const embeddedUrls = extractUrls(textSample).slice(0, 3);
      for (const embUrl of embeddedUrls) {
        const embChecks = inspectUrlHeuristics(embUrl);
        const bad = embChecks.find((c) => c.status === 'fail');
        if (bad) {
          checks.push({
            engine: 'Embedded Document URL Scanner',
            status: 'fail',
            detail: `BLOCKED dangerous URL inside file (${embUrl}): ${bad.detail}`,
          });
        }
      }
    }

    // VirusTotal hash lookup
    const vtFile = await checkVirusTotalHash(sha256);
    checks.push(vtFile);

    const summary = summarizeVerdict(checks);
    scans.push({
      id: `scan_file_${crypto.randomUUID().slice(0, 8)}`,
      ticketId,
      targetType: 'file',
      targetValue: `${safeName} (${sha256.slice(0, 12)}...)`,
      verdict: summary.verdict,
      riskScore: summary.riskScore,
      checks,
      scannedAt: new Date().toISOString(),
    });

    let previewDataUrl: string | undefined;
    if (summary.verdict !== 'blocked' && magic.isImage && file.size <= 2 * 1024 * 1024) {
      previewDataUrl = `data:${magic.type};base64,${file.buffer.toString('base64')}`;
      extractedFileNotes.push(`[Safe Image Attached: ${safeName}, ${magic.type}, ${(file.size / 1024).toFixed(1)} KB]`);
    } else if (summary.verdict !== 'blocked') {
      if (magic.isPdf) {
        const rawPdf = file.buffer.subarray(0, 65536).toString('latin1');
        const textRuns = (rawPdf.match(/\(([^()]{3,120})\)/g) || [])
          .map((s) => s.slice(1, -1).replace(/\\[rn]/g, ' ').replace(/[^\x20-\x7E]/g, ''))
          .filter((s) => /[a-zA-Z]{2,}/.test(s))
          .slice(0, 25)
          .join(' ');
        extractedFileNotes.push(
          textRuns
            ? `[Safe PDF Document: ${safeName}] Extracted text: ${textRuns.slice(0, 500)}`
            : `[Safe PDF Document Attached: ${safeName}, ${(file.size / 1024).toFixed(1)} KB]`
        );
      } else {
        const snippet = `[Safe File Attached: ${safeName}] Content excerpt: ${textSample.slice(0, 500).replace(/\s+/g, ' ')}`;
        extractedFileNotes.push(snippet);
      }
    }

    attachments.push({
      id: `att_${crypto.randomUUID().slice(0, 8)}`,
      filename: safeName,
      mimeType: file.mimetype,
      detectedType: magic.type,
      sizeBytes: file.size,
      sha256,
      previewDataUrl,
      verdict: summary.verdict,
      summary: checks.find((c) => c.status === 'fail')?.detail ?? checks[1]?.detail ?? 'Verified clean',
    });

    if (summary.verdict === 'blocked') overallVerdict = 'blocked';
    else if (summary.verdict === 'warning' && overallVerdict !== 'blocked') overallVerdict = 'warning';
  }

  return { overallVerdict, attachments, scans, extractedFileNotes };
}
