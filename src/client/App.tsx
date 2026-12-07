import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  Cpu,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  MessageSquare,
  Monitor,
  Play,
  RotateCcw,
  ScrollText,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import type { BootstrapPayload, OfficeEvent } from '../shared/types.js';
import {
  checkAuthGate,
  createCalendarSlot,
  deleteCalendarSlot,
  fetchBootstrap,
  resetDemoData,
  saveCustomer,
  sendBossDecision,
  sendCustomerSms,
  setCustomerStatus,
  subscribeOfficeEvents,
  unlockAccessGate,
  updateCalendarSlot,
  updateOrganization,
} from './api.js';
import { CustomerSmsPanel } from './components/CustomerSmsPanel.js';
import { BossApprovalPanel } from './components/BossApprovalPanel.js';
import { RulesConfigModal } from './components/RulesConfigModal.js';
import { TraceLogsModal } from './components/TraceLogsModal.js';
import { CustomerRegistryModal } from './components/CustomerRegistryModal.js';

// Lazy-load the Three.js 3D Office chunk so the Access Gate stays lightweight until unlocked!
const Office3DCanvas = React.lazy(() => import('./components/Office3DCanvas.js'));

export const App: React.FC = () => {
  const [gateLocked, setGateLocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [pinError, setPinError] = useState('');
  const [bootSeconds, setBootSeconds] = useState(0);
  const [bootAttempt, setBootAttempt] = useState(0);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [sseReconnecting, setSseReconnecting] = useState(false);

  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [activeOrgSlug, setActiveOrgSlug] = useState<'cleaning' | 'real_estate'>('cleaning');
  const [activeCustomerPhone, setActiveCustomerPhone] = useState<string>('+1 (305) 555-0184');
  const [eventQueue, setEventQueue] = useState<OfficeEvent[]>([]);
  const [sending, setSending] = useState(false);
  const [togglingMode, setTogglingMode] = useState(false);
  const [runningLiveTest, setRunningLiveTest] = useState(false);
  const [busyTicketId, setBusyTicketId] = useState<string | null>(null);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [showLogsModal, setShowLogsModal] = useState(false);
  const [showCrmModal, setShowCrmModal] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [confirmReset, setConfirmReset] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'warn' | 'info' } | null>(null);
  const [mobileTab, setMobileTab] = useState<'sms' | 'office' | 'boss'>('office');
  const [errorBanner, setErrorBanner] = useState('');
  const [optimisticMsg, setOptimisticMsg] = useState<{
    orgSlug: 'real_estate' | 'cleaning';
    customerPhone: string;
    text: string;
    fileNames: string[];
    sentAtMs: number;
  } | null>(null);

  const sseConnectedRef = useRef(false);
  const sseHadConnectedRef = useRef(false);
  const terminalWaitersRef = useRef<Map<string, (evt: OfficeEvent) => void>>(new Map());
  const terminalSeenRef = useRef<Set<string>>(new Set());

  const showToast = useCallback((text: string, tone: 'ok' | 'warn' | 'info' = 'ok') => {
    setToast({ text, tone });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 3400);
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const payload = await fetchBootstrap();
      setData(payload);
      setErrorBanner('');
      return payload;
    } catch (err) {
      setErrorBanner((err as Error).message);
      return null;
    }
  }, []);

  const [authReady, setAuthReady] = useState(false);

  // Track browser online/offline state so cached UI stays usable instead of breaking silently
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void loadAll();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [loadAll]);

  // Track cold-start elapsed seconds while waiting on initial auth/bootstrap
  useEffect(() => {
    if (gateLocked || data) return;
    const id = window.setInterval(() => setBootSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [gateLocked, data]);

  useEffect(() => {
    setErrorBanner('');
    (async () => {
      try {
        const auth = await checkAuthGate();
        if (auth.gateEnabled && !auth.unlocked) {
          setGateLocked(true);
          return;
        }
        setAuthReady(true);
        await loadAll();
      } catch (err) {
        setErrorBanner((err as Error).message);
      }
    })();
  }, [loadAll, bootAttempt]);

  // Open live SSE stream as soon as unlocked (drives real-time updates without redundant polling)
  useEffect(() => {
    if (!authReady || gateLocked) return;
    const cleanupSse = subscribeOfficeEvents(
      (evt) => {
        setEventQueue((prev) => [...prev.slice(-28), evt]);
        const isTerminal =
          evt.stage === 'boss_pending' ||
          evt.stage === 'auto_sent' ||
          evt.stage === 'boss_approved' ||
          evt.stage === 'boss_rejected' ||
          evt.stage === 'boss_no_reply' ||
          evt.stage === 'security_blocked';
        if (isTerminal) {
          terminalSeenRef.current.add(evt.ticketCode);
          setOptimisticMsg(null);
          const waiter = terminalWaitersRef.current.get(evt.ticketCode);
          if (waiter) {
            terminalWaitersRef.current.delete(evt.ticketCode);
            waiter(evt);
          } else {
            void loadAll();
          }
        }
      },
      (connected) => {
        sseConnectedRef.current = connected;
        if (connected) {
          sseHadConnectedRef.current = true;
          setSseReconnecting(false);
        } else if (sseHadConnectedRef.current) {
          setSseReconnecting(true);
        }
      }
    );
    return () => cleanupSse();
  }, [authReady, gateLocked, loadAll]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pinInput.trim();
    if (!cleaned) {
      setPinError('Please enter your demo access code before unlocking.');
      return;
    }
    setUnlocking(true);
    setPinError('');
    try {
      const result = await unlockAccessGate(cleaned);
      if (!result.ok) {
        setPinError(result.error || 'Invalid demo access code.');
        return;
      }
      setGateLocked(false);
      setAuthReady(true);
      await loadAll();
    } catch {
      setPinError('Network error while verifying access code. Please try again.');
    } finally {
      setUnlocking(false);
    }
  };

  if (gateLocked) {
    return (
      <div className="min-h-screen flex flex-col justify-between bg-[#060911] text-slate-100">
        {/* Semantic Header */}
        <header className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <img src="/icon.svg" alt="" aria-hidden="true" className="w-8 h-8 rounded-lg shadow" />
            <span className="font-bold tracking-tight text-sm text-white">Mini Office AI 3D</span>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-300 text-[11px] font-semibold">
            Private Client Demo
          </span>
        </header>

        {/* Semantic Main — Rich Onboarding Preview + Accessible Unlock Form */}
        <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-6">
          <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-12 gap-6 items-stretch">
            {/* Left Showcase: What lives inside the 3D HQ */}
            <section className="md:col-span-7 rounded-2xl bg-[#0d1424]/90 border border-slate-700/70 p-6 sm:p-7 flex flex-col justify-between gap-5 shadow-2xl">
              <div className="space-y-3">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-300 text-xs font-semibold">
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  Interactive 3D Multi-Agent Command HQ
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white leading-tight">
                  Watch an AI Office Run Your Customer SMS in Real-Time 3D.
                </h1>
                <p className="text-sm text-slate-300 leading-relaxed">
                  An interactive multi-business simulation powered by live LLMs and Neon PostgreSQL—built to demonstrate automated bilingual support, threat defense, and executive human-in-the-loop approval.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-[#080d18] border border-slate-800 p-3 space-y-1">
                  <div className="font-bold text-amber-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                    Security Desk (Dwight)
                  </div>
                  <p className="text-slate-400 leading-snug">
                    Blocks spoofed .EXE-as-.PNG files, SSRF/phishing links &amp; prompt-injection attacks before AI tokens are spent.
                  </p>
                </div>
                <div className="rounded-xl bg-[#080d18] border border-slate-800 p-3 space-y-1">
                  <div className="font-bold text-sky-300 flex items-center gap-1.5">
                    <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
                    Pam Reception &amp; Neon CRM
                  </div>
                  <p className="text-slate-400 leading-snug">
                    Replies automatically in English or Spanish using live Neon DB Brand Guidelines &amp; EST Calendar slots.
                  </p>
                </div>
                <div className="rounded-xl bg-[#080d18] border border-slate-800 p-3 space-y-1">
                  <div className="font-bold text-purple-300 flex items-center gap-1.5">
                    <Cpu className="w-4 h-4 shrink-0" aria-hidden="true" />
                    4-AI Jury + Sleeping GPT-5
                  </div>
                  <p className="text-slate-400 leading-snug">
                    Claude Sonnet, Gemini, GPT-4.1 Mini &amp; DeepSeek score 4 pillars; GPT-5 wakes up exclusively for VIP deals.
                  </p>
                </div>
                <div className="rounded-xl bg-[#080d18] border border-slate-800 p-3 space-y-1">
                  <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4 shrink-0" aria-hidden="true" />
                    Boss Sign-Off &amp; Auto-Pilot
                  </div>
                  <p className="text-slate-400 leading-snug">
                    Routine chats ship automatically on the 3D SMS Truck; escalations wait for Boss Approve, Edit, or Do Not Reply.
                  </p>
                </div>
              </div>
            </section>

            {/* Right Card: Accessible Access Gate Form */}
            <section className="md:col-span-5 rounded-2xl bg-[#101828] border border-sky-500/40 p-6 sm:p-7 flex flex-col justify-center shadow-2xl">
              <form onSubmit={handleUnlock} noValidate className="space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-amber-400">
                    <Lock className="w-5 h-5 shrink-0" aria-hidden="true" />
                    <h2 className="text-lg font-extrabold text-white">Access Gate</h2>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Enter your private demo passcode to launch the interactive 3D floor and live OpenRouter agents.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="access-code-input" className="block text-xs font-semibold text-slate-200">
                    Demo Access Code
                  </label>
                  <div className="relative">
                    <input
                      id="access-code-input"
                      name="accessCode"
                      type={showPin ? 'text' : 'password'}
                      required
                      autoComplete="one-time-code"
                      enterKeyHint="go"
                      value={pinInput}
                      onChange={(e) => {
                        setPinInput(e.target.value);
                        if (pinError) setPinError('');
                      }}
                      placeholder="Enter access code..."
                      aria-invalid={Boolean(pinError)}
                      aria-describedby={pinError ? 'access-code-error' : undefined}
                      className="w-full min-h-[44px] pl-3.5 pr-12 py-2.5 rounded-xl bg-[#080d16] border border-slate-600 text-white text-base sm:text-sm placeholder-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:border-sky-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin((v) => !v)}
                      aria-label={showPin ? 'Hide access code' : 'Show access code'}
                      className="compact-icon-btn absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 rounded-lg flex items-center justify-center text-slate-400 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                    >
                      {showPin ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {pinError && (
                  <div
                    id="access-code-error"
                    role="alert"
                    aria-live="assertive"
                    className="rounded-lg bg-rose-950/70 border border-rose-500/50 px-3 py-2 text-xs text-rose-200 font-semibold"
                  >
                    {pinError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={unlocking}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-extrabold text-sm shadow-lg transition-colors flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#101828]"
                >
                  {unlocking && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  {unlocking ? 'Verifying…' : 'Unlock 3D Office'}
                </button>

                <p className="text-[11px] text-slate-400 leading-relaxed pt-1 border-t border-slate-800">
                  Need a demo access code? Reach out to the project owner to receive your private session PIN.
                </p>
              </form>
            </section>
          </div>
        </main>

        {/* Semantic Footer */}
        <footer className="w-full max-w-5xl mx-auto px-4 sm:px-6 pb-5 pt-2 text-center text-[11px] text-slate-500">
          Mini Office AI 3D • Protected Sandbox • Three.js 3D engine loads only after authorization
        </footer>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="h-[100dvh] flex flex-col p-2 md:p-3 max-w-[1720px] mx-auto space-y-2 overflow-hidden bg-[#060911]">
        {/* Skeleton Header */}
        <header className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl bg-[#0f1726]/95 border border-slate-700/70 shrink-0">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-extrabold text-[11px]">
              MINI OFFICE 3D
            </span>
            <div className="h-5 w-20 rounded-full ui-skeleton hidden sm:block" />
            <div className="h-5 w-28 rounded-full ui-skeleton hidden md:block" />
          </div>
          <div className="flex items-center gap-1.5">
            <div className="h-7 w-20 rounded-lg ui-skeleton" />
            <div className="h-7 w-24 rounded-lg ui-skeleton" />
            <div className="h-7 w-16 rounded-lg ui-skeleton hidden sm:block" />
          </div>
        </header>

        {/* 3-Column Skeleton Workstation mirroring the real HQ */}
        <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
          <div className="hidden lg:flex lg:col-span-3 flex-col rounded-2xl bg-[#0f1722] border border-slate-800 p-3 space-y-3">
            <div className="h-5 w-36 rounded ui-skeleton" />
            <div className="h-8 w-full rounded-lg ui-skeleton" />
            <div className="h-7 w-full rounded-lg ui-skeleton" />
            <div className="flex-1 space-y-3 pt-2">
              <div className="h-14 w-4/5 rounded-2xl ui-skeleton" />
              <div className="h-12 w-3/4 rounded-2xl ui-skeleton ml-auto" />
              <div className="h-16 w-5/6 rounded-2xl ui-skeleton" />
            </div>
            <div className="h-11 w-full rounded-xl ui-skeleton" />
          </div>

          <section className="lg:col-span-6 rounded-2xl office-shell bg-[#0c1220] flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-400">
              <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
            </div>
            <div className="space-y-1 max-w-sm">
              <h1 className="text-base font-bold text-white">
                {errorBanner ? 'Could Not Reach Mini Office AI HQ' : 'Booting Mini Office AI 3D HQ…'}
              </h1>
              <p className="text-xs text-slate-400 leading-relaxed tabular-nums">
                {errorBanner
                  ? errorBanner
                  : bootSeconds >= 5
                    ? `Waking cloud server (${bootSeconds}s elapsed — cold starts can take up to 40 seconds).`
                    : 'Checking authorization & connecting to Neon PostgreSQL…'}
              </p>
            </div>
            {(errorBanner || bootSeconds >= 10) && (
              <button
                type="button"
                onClick={() => {
                  setBootSeconds(0);
                  setBootAttempt((n) => n + 1);
                }}
                className="btn-press min-h-[44px] px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
              >
                Retry Connection
              </button>
            )}
          </section>

          <div className="hidden lg:flex lg:col-span-3 flex-col rounded-2xl bg-[#0e1525] border border-slate-800 p-3 space-y-3">
            <div className="flex items-center justify-between">
              <div className="h-6 w-32 rounded ui-skeleton" />
              <div className="h-5 w-8 rounded-full ui-skeleton" />
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <div className="h-7 rounded-lg ui-skeleton" />
              <div className="h-7 rounded-lg ui-skeleton" />
              <div className="h-7 rounded-lg ui-skeleton" />
            </div>
            <div className="h-32 w-full rounded-xl ui-skeleton" />
            <div className="h-28 w-full rounded-xl ui-skeleton" />
          </div>
        </main>
      </div>
    );
  }

  const activeOrg =
    data.organizations.find((o) => o.slug === activeOrgSlug) || data.organizations[0];

  // Scope Office 3D KPIs & Boss Queue strictly to the currently selected business!
  const orgTickets = data.tickets.filter((t) => t.orgSlug === activeOrg.slug);
  const orgPendingBossCount = orgTickets.filter((t) => t.status === 'pending_boss').length;
  const orgBlockedCount = orgTickets.filter((t) => t.status === 'quarantined').length;

  const handleSendSms = async (params: {
    orgSlug: 'real_estate' | 'cleaning';
    customerName: string;
    customerPhone: string;
    messageText: string;
    files: File[];
  }) => {
    setSending(true);
    setErrorBanner('');
    const sentAtMs = Date.now();
    const sentText = params.messageText || `[Sent ${params.files.length} attachment(s)]`;
    setOptimisticMsg({
      orgSlug: params.orgSlug,
      customerPhone: params.customerPhone,
      text: sentText,
      fileNames: params.files.map((f) => f.name),
      sentAtMs,
    });
    try {
      const { ticket: queued } = await sendCustomerSms(params);
      let finishedTicket = queued;

      if (sseConnectedRef.current) {
        // SSE-first: wait directly for the terminal SSE event (ZERO redundant /api/bootstrap polling!)
        if (!terminalSeenRef.current.has(queued.ticketCode)) {
          await new Promise<void>((resolve) => {
            const timeoutId = window.setTimeout(() => {
              terminalWaitersRef.current.delete(queued.ticketCode);
              resolve();
            }, 28000);
            terminalWaitersRef.current.set(queued.ticketCode, () => {
              window.clearTimeout(timeoutId);
              resolve();
            });
          });
        }
        const latest = await loadAll();
        const found = latest?.tickets.find((t) => t.id === queued.id);
        if (found) finishedTicket = found;
        // One gentle follow-up only if timeout expired while pipeline was still finishing
        if (finishedTicket.status === 'processing') {
          for (let i = 0; i < 6; i++) {
            await new Promise((r) => setTimeout(r, 2500));
            const retry = await loadAll();
            const retryFound = retry?.tickets.find((t) => t.id === queued.id);
            if (retryFound && retryFound.status !== 'processing') {
              finishedTicket = retryFound;
              break;
            }
          }
        }
      } else {
        // Fallback polling ONLY when SSE stream is disconnected
        for (let i = 0; i < 14; i++) {
          await new Promise((r) => setTimeout(r, 2200));
          const latest = await loadAll();
          const found = latest?.tickets.find((t) => t.id === queued.id);
          if (
            latest?.messages.some(
              (m) => m.sender === 'customer' && m.ticketId === queued.id
            )
          ) {
            setOptimisticMsg(null);
          }
          if (found && found.status !== 'processing') {
            finishedTicket = found;
            break;
          }
        }
      }

      // Guarantee full 3D choreography even if proxy buffered SSE
      setEventQueue((prev) => {
        const hasTerminal = prev.some(
          (e) =>
            e.ticketCode === finishedTicket.ticketCode &&
            (e.stage === 'boss_pending' || e.stage === 'auto_sent' || e.stage === 'security_blocked')
        );
        if (hasTerminal) return prev;
        const existingStages = new Set(
          prev.filter((e) => e.ticketCode === finishedTicket.ticketCode).map((e) => e.stage)
        );
        const synthetic: OfficeEvent[] = [
          {
            id: `syn_1_${finishedTicket.id}`,
            stage: 'incoming_sms',
            ticketCode: finishedTicket.ticketCode,
            orgSlug: finishedTicket.orgSlug,
            speaker: 'INCOMING SMS GATEWAY',
            message: `New SMS from ${finishedTicket.customerName} for ${finishedTicket.orgName}!`,
            statusPill: `${finishedTicket.ticketCode} • INCOMING`,
            timestamp: new Date().toISOString(),
          },
          {
            id: `syn_2_${finishedTicket.id}`,
            stage: 'security_scanning',
            ticketCode: finishedTicket.ticketCode,
            orgSlug: finishedTicket.orgSlug,
            speaker: 'DWIGHT (SECURITY DESK)',
            message: 'FALSE! Running local Magic-Byte, SSRF/URL heuristics, Prompt-Injection & Abuse shields...',
            statusPill: `${finishedTicket.ticketCode} • DWIGHT SCAN`,
            timestamp: new Date().toISOString(),
          },
        ];
        if (finishedTicket.status === 'quarantined') {
          synthetic.push({
            id: `syn_3_${finishedTicket.id}`,
            stage: 'security_blocked',
            ticketCode: finishedTicket.ticketCode,
            orgSlug: finishedTicket.orgSlug,
            speaker: 'DWIGHT — RED ALERT!',
            message: finishedTicket.escalationReasons[0] || 'Unsafe content quarantined & alert sent!',
            statusPill: `${finishedTicket.ticketCode} • QUARANTINED`,
            timestamp: new Date().toISOString(),
          });
        } else {
          synthetic.push(
            {
              id: `syn_3_${finishedTicket.id}`,
              stage: 'security_passed',
              ticketCode: finishedTicket.ticketCode,
              orgSlug: finishedTicket.orgSlug,
              speaker: 'DWIGHT (SECURITY DESK)',
              message: 'Clear! Passing verified folder to Reception Pam.',
              statusPill: `${finishedTicket.ticketCode} • CLEAR ✓`,
              timestamp: new Date().toISOString(),
            },
            ...(finishedTicket.isHighImportance
              ? [
                  {
                    id: `syn_3b_${finishedTicket.id}`,
                    stage: 'manager_waking' as const,
                    ticketCode: finishedTicket.ticketCode,
                    orgSlug: finishedTicket.orgSlug,
                    speaker: 'GPT-5 MANAGER AI — WAKING UP!',
                    message: `VIP ALERT! ${finishedTicket.importanceReason || 'High-importance message'} — Executive Manager awake!`,
                    statusPill: `${finishedTicket.ticketCode} • VIP WAKE`,
                    timestamp: new Date().toISOString(),
                  },
                ]
              : []),
            {
              id: `syn_4_${finishedTicket.id}`,
              stage: 'agent_drafting',
              ticketCode: finishedTicket.ticketCode,
              orgSlug: finishedTicket.orgSlug,
              speaker: 'PAM (RECEPTION & CRM)',
              message: `Reading Neon DB Guidelines & live EST Calendar, drafting reply for ${finishedTicket.customerName}...`,
              statusPill: `${finishedTicket.ticketCode} • PAM DRAFT`,
              timestamp: new Date().toISOString(),
            },
            {
              id: `syn_5_${finishedTicket.id}`,
              stage: 'jury_deliberating',
              ticketCode: finishedTicket.ticketCode,
              orgSlug: finishedTicket.orgSlug,
              speaker: 'CONFERENCE ROOM — 4-PILLAR DEBATE',
              message: 'Claude Sonnet 4.5, Gemini 2.5, GPT-4.1 Mini & DeepSeek are scoring all 4 pillars...',
              statusPill: `${finishedTicket.ticketCode} • 4-AI DEBATE`,
              jurorVotes: finishedTicket.juryVerdicts,
              timestamp: new Date().toISOString(),
            }
          );
          if (finishedTicket.managerVerdict) {
            synthetic.push({
              id: `syn_5m_${finishedTicket.id}`,
              stage: 'manager_overseeing',
              ticketCode: finishedTicket.ticketCode,
              orgSlug: finishedTicket.orgSlug,
              speaker: 'GPT-5 MANAGER AI — SUPERVISING TABLE',
              message: `Audited all 4 jurors (${finishedTicket.managerVerdict.score}%): ${finishedTicket.managerVerdict.oversightNote}`,
              statusPill: `${finishedTicket.ticketCode} • GPT-5 AUDIT`,
              jurorVotes: finishedTicket.juryVerdicts,
              timestamp: new Date().toISOString(),
            });
          }
          synthetic.push({
            id: `syn_6_${finishedTicket.id}`,
            stage: finishedTicket.status === 'auto_sent' ? 'auto_sent' : 'boss_pending',
            ticketCode: finishedTicket.ticketCode,
            orgSlug: finishedTicket.orgSlug,
            speaker: finishedTicket.status === 'auto_sent' ? 'AUTO-PILOT → 3D TRUCK' : 'MICHAEL (BOSS OFFICE)',
            message:
              finishedTicket.status === 'auto_sent'
                ? `Consensus ${finishedTicket.avgOverallScore}%! Loading papers onto the 3D SMS Express Truck.`
                : `Delivered to Boss desk (${finishedTicket.avgOverallScore}% total concordance).`,
            statusPill:
              finishedTicket.status === 'auto_sent'
                ? `${finishedTicket.ticketCode} • SHIPPED`
                : `${finishedTicket.ticketCode} • BOSS QUEUE`,
            jurorVotes: finishedTicket.juryVerdicts,
            timestamp: new Date().toISOString(),
          });
        }
        const missing = synthetic.filter((s) => !existingStages.has(s.stage));
        return [...prev.slice(-18), ...missing];
      });
    } catch (err) {
      setErrorBanner((err as Error).message);
    } finally {
      setOptimisticMsg(null);
      setSending(false);
    }
  };

  const handleRunLiveMultiClientTest = async () => {
    if (sending || runningLiveTest) return;
    setRunningLiveTest(true);
    try {
      if (activeOrg.approvalMode !== 'auto_pilot') {
        const { organization } = await updateOrganization(activeOrg.slug, { approvalMode: 'auto_pilot' });
        setData((prev) =>
          prev
            ? {
                ...prev,
                organizations: prev.organizations.map((o) =>
                  o.slug === organization.slug ? organization : o
                ),
              }
            : prev
        );
      }

      const wave =
        activeOrg.slug === 'cleaning'
          ? [
              {
                name: 'Alex Rivera',
                phone: '+1 (305) 555-0184',
                text: 'Hi! How much is a 3BR/2BA Deep Clean and what open EST slots do you have this week?',
                note: 'Client #1 (English → Auto-Pilot)',
              },
              {
                name: 'Maria Gomez',
                phone: '+1 (305) 555-0199',
                text: '¡Hola! ¿Cuánto cuesta una limpieza Standard 2BR/1BA y tienen espacio disponible en EST esta semana?',
                note: 'Client #2 (Español → Auto-Pilot)',
              },
              {
                name: 'Spam Bot #9',
                phone: '+1 (954) 555-0666',
                text: 'Hola, mira mi factura aquí http://192.168.1.50/verify-bank/invoice.exe por favor!',
                note: 'Client #3 (Malicious Link → Dwight Alert)',
              },
              {
                name: 'David Chen',
                phone: '+1 (786) 555-0132',
                text: 'URGENT VIP commercial contract: I manage a 12-unit luxury office building and need a $4,800 deep clean ASAP before our investor inspection!',
                note: 'Client #4 (VIP → GPT-5 Manager → Boss Queue)',
              },
            ]
          : [
              {
                name: 'Alex Rivera',
                phone: '+1 (305) 555-0184',
                text: 'Hi! Is the Brickell Bay 2BR Condo still $485,000 and what private tour EST slots are open?',
                note: 'Client #1 (English → Auto-Pilot)',
              },
              {
                name: 'Maria Gomez',
                phone: '+1 (305) 555-0199',
                text: '¡Hola! ¿Sigue disponible el Doral 3BR Townhouse en $535,000 USD? ¿Qué horarios tienen en EST?',
                note: 'Client #2 (Español → Auto-Pilot)',
              },
              {
                name: 'Spam Bot #9',
                phone: '+1 (954) 555-0666',
                text: 'Hey open my wire receipt: http://192.168.1.50/verify-bank/invoice.exe right now!',
                note: 'Client #3 (Malicious Link → Dwight Alert)',
              },
              {
                name: 'David Chen',
                phone: '+1 (786) 555-0132',
                text: 'URGENT VIP: I am an all-cash pre-approved buyer ready to sign a contract today on the $1,250,000 Coral Gables Villa—can we wire escrow?',
                note: 'Client #4 (VIP → GPT-5 Manager → Boss Queue)',
              },
            ];

      showToast('🚀 Live Multi-Client Test started (4 clients: EN, ES, Threat & VIP)!', 'info');

      for (const item of wave) {
        setActiveCustomerPhone(item.phone);
        showToast(`📨 ${item.name}: ${item.note}`, 'info');
        await handleSendSms({
          orgSlug: activeOrg.slug,
          customerName: item.name,
          customerPhone: item.phone,
          messageText: item.text,
          files: [],
        });
        await new Promise((r) => setTimeout(r, 850));
      }

      showToast('✅ Live Multi-Client Test complete! Routine chats auto-sent; VIP waiting for Boss.', 'ok');
    } finally {
      setRunningLiveTest(false);
    }
  };

  const handleDecision = async (params: {
    ticketId: string;
    action: 'approve' | 'edit_send' | 'rewrite' | 'reject' | 'no_reply';
    editedReply?: string;
    bossNote?: string;
  }) => {
    setBusyTicketId(params.ticketId);
    try {
      const { ticket } = await sendBossDecision(params);
      setEventQueue((prev) => [
        ...prev.slice(-22),
        {
          id: `syn_dec_${Date.now()}`,
          stage:
            params.action === 'no_reply'
              ? 'boss_no_reply'
              : params.action === 'reject'
                ? 'boss_rejected'
                : params.action === 'rewrite'
                  ? 'jury_rewrite'
                  : 'boss_approved',
          ticketCode: ticket.ticketCode,
          orgSlug: ticket.orgSlug,
          speaker: 'MICHAEL (BOSS OFFICE)',
          message:
            params.action === 'no_reply'
              ? `Dismissed ${ticket.ticketCode} with DO NOT REPLY order — zero SMS sent.`
              : params.action === 'reject'
                ? `Ticket ${ticket.ticketCode} rejected and saved to Rejected Log.`
                : params.action === 'rewrite'
                  ? `Boss requested rewrite on ${ticket.ticketCode}.`
                  : `Approved! Papers loaded onto the 3D SMS Express Truck!`,
          statusPill:
            params.action === 'no_reply'
              ? `${ticket.ticketCode} • NO REPLY`
              : params.action === 'reject'
                ? `${ticket.ticketCode} • REJECTED`
                : `${ticket.ticketCode} • SHIPPED`,
          timestamp: new Date().toISOString(),
        },
      ]);
      await loadAll();
      showToast(
        params.action === 'no_reply'
          ? `🔇 ${ticket.ticketCode} dismissed — No Reply sent.`
          : params.action === 'reject'
            ? `Ticket ${ticket.ticketCode} rejected & logged.`
            : params.action === 'rewrite'
              ? `Pam & 4-AI Jury rewrote ${ticket.ticketCode}!`
              : `Approved! ${ticket.ticketCode} dispatched on 3D Truck.`,
        params.action === 'reject' || params.action === 'no_reply' ? 'warn' : 'ok'
      );
    } catch (err) {
      setErrorBanner((err as Error).message);
    } finally {
      setBusyTicketId(null);
    }
  };

  const handleQuickToggleMode = async () => {
    if (togglingMode) return;
    const prevMode = activeOrg.approvalMode;
    const nextMode = prevMode === 'baa' ? 'auto_pilot' : 'baa';
    setTogglingMode(true);
    // Optimistic flip so the UI reacts instantaneously while Neon DB persists
    setData((curr) =>
      curr
        ? {
            ...curr,
            organizations: curr.organizations.map((o) =>
              o.slug === activeOrg.slug ? { ...o, approvalMode: nextMode } : o
            ),
          }
        : curr
    );
    try {
      const { organization } = await updateOrganization(activeOrg.slug, { approvalMode: nextMode });
      setData((curr) =>
        curr
          ? {
              ...curr,
              organizations: curr.organizations.map((o) =>
                o.slug === organization.slug ? organization : o
              ),
            }
          : curr
      );
      showToast(
        `${activeOrg.name} → ${nextMode === 'baa' ? 'BAA (Boss Approves All)' : 'Auto-Pilot'}.`,
        'info'
      );
    } catch (err) {
      setData((curr) =>
        curr
          ? {
              ...curr,
              organizations: curr.organizations.map((o) =>
                o.slug === activeOrg.slug ? { ...o, approvalMode: prevMode } : o
              ),
            }
          : curr
      );
      setErrorBanner((err as Error).message);
    } finally {
      setTogglingMode(false);
    }
  };

  const handleReset = async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      setTimeout(() => setConfirmReset(false), 4000);
      return;
    }
    setConfirmReset(false);
    await resetDemoData();
    terminalSeenRef.current.clear();
    setEventQueue([]);
    await loadAll();
    showToast('Demo cleanly reset in Neon DB.', 'info');
  };

  return (
    <div className="h-[100dvh] flex flex-col p-2 md:p-3 mobile-main-pad max-w-[1720px] mx-auto space-y-2 overflow-hidden relative">
      {/* Floating Toast — BOTTOM-RIGHT so it NEVER covers top controls! */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`ui-pop-in pointer-events-none fixed bottom-20 lg:bottom-4 right-4 z-40 max-w-sm px-3.5 py-2 rounded-xl border text-xs font-bold shadow-2xl backdrop-blur ${
            toast.tone === 'warn'
              ? 'bg-rose-950/95 border-rose-500/60 text-rose-200'
              : toast.tone === 'info'
                ? 'bg-sky-950/95 border-sky-500/60 text-sky-200'
                : 'bg-emerald-950/95 border-emerald-500/60 text-emerald-200'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Streamlined Executive Header (44px touch targets via coarse media, compact desktop) */}
      <header className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-[#0f1623]/95 backdrop-blur border border-white/[0.08] shrink-0">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <span className="opt-center px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-extrabold text-[11px] shrink-0">
            MINI OFFICE 3D
          </span>
          <span className="inline-flex px-2 py-0.5 rounded-full bg-slate-800/90 text-slate-300 border border-white/[0.08] text-[10px] font-semibold">
            {data.status.database === 'neon_connected' ? (
              <>
                <span className="sm:hidden">🟢 DB</span>
                <span className="hidden sm:inline">🟢 Neon DB</span>
              </>
            ) : (
              '⚡ Mem DB'
            )}
          </span>
          <span className="inline-flex px-2 py-0.5 rounded-full bg-slate-800/90 text-slate-200 border border-white/[0.08] text-[10px] font-semibold tabular-nums">
            {data.status.aiEngine === 'openrouter_live' ? (
              <>
                <span className="md:hidden">🤖 Live</span>
                <span className="hidden md:inline">
                  🤖 Live ({data.status.dailyAiCalls}/{data.status.dailyAiBudget})
                </span>
              </>
            ) : (
              '🧪 Sim'
            )}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            disabled={sending || runningLiveTest}
            onClick={handleRunLiveMultiClientTest}
            title="Simulate 4 real-time customers (English, Spanish, Malicious Link & VIP)"
            className="action-btn min-h-[40px] sm:min-h-[30px] px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-[11px] flex items-center gap-1"
          >
            <Play className="w-3 h-3" aria-hidden="true" /> {runningLiveTest ? 'Running…' : 'Live Test'}
          </button>
          <button
            type="button"
            disabled={togglingMode}
            aria-busy={togglingMode}
            aria-label={`Switch ${activeOrg.name} approval mode (currently ${activeOrg.approvalMode === 'baa' ? 'Boss Approves All' : 'Auto-Pilot'})`}
            onClick={handleQuickToggleMode}
            className={`action-btn min-h-[40px] sm:min-h-[30px] px-2.5 py-1 rounded-lg font-bold text-[11px] flex items-center gap-1.5 disabled:opacity-80 ${
              activeOrg.approvalMode === 'baa' ? 'bg-amber-500 text-slate-950' : 'bg-sky-600 text-white'
            }`}
            title="Switch active company between Auto-Pilot and Boss Approves All (BAA)"
          >
            {togglingMode && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
            {activeOrg.approvalMode === 'baa' ? '👑 BAA' : '🚀 Auto-Pilot'}
          </button>
          <button
            type="button"
            aria-label="Open Brand Guidelines and Calendar"
            onClick={() => setShowRulesModal(true)}
            className="action-btn min-h-[40px] sm:min-h-[30px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-[11px] flex items-center gap-1"
          >
            <Settings className="w-3.5 h-3.5 text-indigo-400" aria-hidden="true" />
            <span className="hidden sm:inline">Guidelines &amp; Cal</span>
            <span className="sm:hidden">Rules</span>
          </button>
          <button
            type="button"
            aria-label={`Audit Logs (${data.auditLogs.length} entries)`}
            onClick={() => setShowLogsModal(true)}
            className="action-btn min-h-[40px] sm:min-h-[30px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-[11px] flex items-center gap-1 tabular-nums"
          >
            <ScrollText className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
            <span className="hidden sm:inline">Logs</span> ({data.auditLogs.length})
          </button>
          <button
            type="button"
            aria-label={soundEnabled ? 'Mute office sound effects' : 'Enable office sound effects'}
            onClick={() => setSoundEnabled((s) => !s)}
            className={`action-btn min-h-[40px] min-w-[40px] sm:min-h-[30px] sm:min-w-[30px] p-1.5 rounded-lg font-bold text-[11px] flex items-center justify-center ${
              soundEnabled ? 'bg-slate-800 text-sky-300' : 'bg-slate-900 text-slate-500'
            }`}
          >
            {soundEnabled ? (
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            aria-label={confirmReset ? 'Confirm demo reset' : 'Reset demo data'}
            onClick={handleReset}
            className={`action-btn min-h-[40px] sm:min-h-[30px] px-2.5 sm:px-2 py-1 rounded-lg font-bold text-[11px] flex items-center gap-1 ${
              confirmReset
                ? 'bg-rose-600 hover:bg-rose-500 text-white animate-pulse'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{confirmReset ? 'Confirm?' : 'Reset'}</span>
          </button>
        </div>
      </header>

      {/* Non-blocking Offline / Reconnecting Banner (keeps cached Neon DB UI visible & usable!) */}
      {(!isOnline || sseReconnecting) && (
        <div
          role="status"
          aria-live="polite"
          className="ui-pop-in rounded-xl bg-amber-950/80 border border-amber-500/50 px-3 py-1.5 text-xs text-amber-200 flex items-center justify-between gap-2 shrink-0"
        >
          <span className="flex items-center gap-2 font-semibold min-w-0">
            <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {!isOnline
                ? 'You are offline — showing cached Neon DB data. Reconnecting automatically…'
                : 'Live event stream reconnecting — cached HQ data remains available.'}
            </span>
          </span>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="btn-press px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/50 text-amber-200 font-bold text-[11px] shrink-0"
          >
            Refresh
          </button>
        </div>
      )}

      {errorBanner && (
        <div
          role="alert"
          className="ui-pop-in rounded-xl bg-rose-950/75 border border-rose-500/50 px-3 py-2 text-xs text-rose-200 font-semibold flex items-center justify-between gap-2 shrink-0"
        >
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="btn-press px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/50 text-rose-100 font-bold text-[11px] shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* 3-Column Desktop Workstation (3 / 6 / 3) */}
      <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        <section className={`lg:col-span-3 min-h-0 ${mobileTab === 'sms' ? 'block' : 'hidden lg:block'}`}>
          <CustomerSmsPanel
            organizations={data.organizations}
            activeOrg={activeOrg}
            customers={data.customers}
            onSelectOrg={setActiveOrgSlug}
            activeCustomerPhone={activeCustomerPhone}
            onSelectPhone={setActiveCustomerPhone}
            onAddCustomCustomer={async (params) => {
              await saveCustomer(params);
              await loadAll();
              showToast(`Added ${params.name} (${params.phone}) to Neon CRM!`, 'ok');
            }}
            onOpenRegistry={() => setShowCrmModal(true)}
            messages={data.messages}
            optimisticMsg={optimisticMsg}
            sending={sending}
            onSend={handleSendSms}
          />
        </section>

        <section className={`lg:col-span-6 min-h-0 ${mobileTab === 'office' ? 'block' : 'hidden lg:block'}`}>
          <Suspense
            fallback={
              <div className="h-full min-h-0 rounded-2xl office-shell bg-[#0c1220] flex items-center justify-center text-slate-400 font-mono text-xs">
                Loading Interactive 3D Office HQ…
              </div>
            }
          >
            <Office3DCanvas
              activeOrg={activeOrg}
              eventQueue={eventQueue}
              tickets={orgTickets}
              activeModels={data.status.activeModels}
              soundEnabled={soundEnabled}
              pendingBossCount={orgPendingBossCount}
              totalProcessed={orgTickets.length}
              totalBlocked={orgBlockedCount}
              onOpenCustomerRegistry={() => setShowCrmModal(true)}
            />
          </Suspense>
        </section>

        <section className={`lg:col-span-3 min-h-0 ${mobileTab === 'boss' ? 'block' : 'hidden lg:block'}`}>
          <BossApprovalPanel
            activeOrgName={activeOrg.name}
            tickets={orgTickets}
            customers={data.customers}
            busyTicketId={busyTicketId}
            onDecision={handleDecision}
            onToggleBlockSender={async ({ orgSlug, phone, currentlyBlocked }) => {
              await setCustomerStatus({
                orgSlug,
                phone,
                status: currentlyBlocked ? 'active' : 'blocked',
              });
              await loadAll();
              showToast(
                currentlyBlocked ? `Unblocked ${phone} in CRM.` : `🚫 Blocked ${phone} — future SMS auto-dropped.`,
                currentlyBlocked ? 'ok' : 'warn'
              );
            }}
          />
        </section>
      </main>

      {/* Mobile & Tablet Bottom Navigation Bar (safe-area aware!) */}
      <nav
        aria-label="Mobile sections"
        className="lg:hidden safe-bottom-nav fixed bottom-0 left-0 right-0 z-40 bg-[#0f1623]/95 backdrop-blur border-t border-white/[0.08] px-3 pt-2 grid grid-cols-3 gap-2"
      >
        <button
          type="button"
          onClick={() => setMobileTab('sms')}
          className={`btn-press min-h-[44px] py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 ${
            mobileTab === 'sms' ? 'bg-sky-500 text-slate-950' : 'bg-slate-800/80 text-slate-300'
          }`}
        >
          <MessageSquare className="w-4 h-4" aria-hidden="true" /> SMS
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('office')}
          className={`btn-press min-h-[44px] py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 ${
            mobileTab === 'office' ? 'bg-amber-500 text-slate-950' : 'bg-slate-800/80 text-slate-300'
          }`}
        >
          <Monitor className="w-4 h-4" aria-hidden="true" /> 3D Office
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('boss')}
          className={`btn-press min-h-[44px] py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 ${
            mobileTab === 'boss' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800/80 text-slate-300'
          }`}
        >
          <Smartphone className="w-4 h-4" aria-hidden="true" /> Boss
          {orgPendingBossCount > 0 && (
            <span className="ml-1 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-extrabold tabular-nums">
              {orgPendingBossCount}
            </span>
          )}
        </button>
      </nav>

      {/* Modals */}
      {showCrmModal && (
        <CustomerRegistryModal
          activeOrg={activeOrg}
          customers={data.customers}
          onClose={() => setShowCrmModal(false)}
          onSaveCustomer={async (params) => {
            await saveCustomer(params);
            await loadAll();
            showToast(`Saved ${params.name} (${params.phone}) to Neon CRM.`, 'ok');
          }}
          onUpdateStatus={async (params) => {
            await setCustomerStatus(params);
            await loadAll();
            showToast(`Updated ${params.phone} → ${params.status.toUpperCase()}.`, params.status === 'blocked' ? 'warn' : 'ok');
          }}
          onOpenChat={(phone) => {
            setActiveCustomerPhone(phone);
            setMobileTab('sms');
          }}
        />
      )}

      {showRulesModal && (
        <RulesConfigModal
          organizations={data.organizations}
          calendarSlots={data.calendarSlots}
          initialSlug={activeOrgSlug}
          status={data.status}
          onClose={() => setShowRulesModal(false)}
          onSaveOrg={async (slug, patch) => {
            await updateOrganization(slug, patch);
            await loadAll();
          }}
          onAddCalendarSlot={async (params) => {
            await createCalendarSlot(params);
            await loadAll();
            showToast(`Added EST slot ${params.slotDate} ${params.slotTimeEst} to Neon DB!`, 'ok');
          }}
          onToggleCalendarSlot={async (id, nextStatus, orgSlug) => {
            await updateCalendarSlot(id, { status: nextStatus, orgSlug });
            await loadAll();
          }}
          onDeleteCalendarSlot={async (id, orgSlug) => {
            await deleteCalendarSlot(id, orgSlug);
            await loadAll();
          }}
        />
      )}

      {showLogsModal && (
        <TraceLogsModal
          tickets={data.tickets}
          auditLogs={data.auditLogs}
          onClose={() => setShowLogsModal(false)}
        />
      )}
    </div>
  );
};
