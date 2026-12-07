import React, { Suspense, useCallback, useEffect, useState } from 'react';
import {
  Lock,
  MessageSquare,
  Monitor,
  Play,
  RotateCcw,
  ScrollText,
  Settings,
  Smartphone,
  Volume2,
  VolumeX,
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
  const [pinError, setPinError] = useState('');

  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [activeOrgSlug, setActiveOrgSlug] = useState<'cleaning' | 'real_estate'>('cleaning');
  const [activeCustomerPhone, setActiveCustomerPhone] = useState<string>('+1 (305) 555-0184');
  const [eventQueue, setEventQueue] = useState<OfficeEvent[]>([]);
  const [sending, setSending] = useState(false);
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

  useEffect(() => {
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
  }, [loadAll]);

  // Open live SSE stream as soon as unlocked (works both on fresh unlock AND already-unlocked sessions!)
  useEffect(() => {
    if (!authReady || gateLocked) return;
    const cleanupSse = subscribeOfficeEvents((evt) => {
      setEventQueue((prev) => [...prev.slice(-28), evt]);
      if (
        evt.stage === 'boss_pending' ||
        evt.stage === 'auto_sent' ||
        evt.stage === 'boss_approved' ||
        evt.stage === 'boss_rejected' ||
        evt.stage === 'boss_no_reply' ||
        evt.stage === 'security_blocked'
      ) {
        void loadAll();
      }
    });
    return () => cleanupSse();
  }, [authReady, gateLocked, loadAll]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await unlockAccessGate(pinInput);
    if (!ok) {
      setPinError('Invalid access code.');
      return;
    }
    setGateLocked(false);
    setAuthReady(true);
    setPinError('');
    await loadAll();
  };

  if (gateLocked) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#060911]">
        <form
          onSubmit={handleUnlock}
          className="w-full max-w-sm rounded-2xl bg-[#101828] border border-sky-500/40 p-6 space-y-4 shadow-2xl"
        >
          <div className="flex items-center gap-2.5 text-amber-400">
            <Lock className="w-5 h-5" />
            <h1 className="font-bold text-sm">MINI OFFICE AI 3D — ACCESS GATE</h1>
          </div>
          <p className="text-xs text-slate-400">
            Enter the demo access code to unlock the Interactive 3D Multi-AI Office HQ.
          </p>
          <input
            type="password"
            aria-label="Demo access code"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="Access code..."
            className="w-full px-3 py-2 rounded-lg bg-[#080d16] border border-slate-700 text-white text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
          {pinError && <div className="text-xs text-rose-400 font-bold">{pinError}</div>}
          <button
            type="submit"
            className="w-full py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-xs"
          >
            Unlock 3D Office
          </button>
        </form>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-300 font-mono text-xs">
        {errorBanner ? `Error: ${errorBanner}` : 'Booting Mini Office AI 3D HQ...'}
      </div>
    );
  }

  const activeOrg =
    data.organizations.find((o) => o.slug === activeOrgSlug) || data.organizations[0];

  // Scope Office 3D KPIs strictly to the currently selected business!
  const orgTickets = data.tickets.filter((t) => t.orgSlug === activeOrg.slug);
  const orgPendingBossCount = orgTickets.filter((t) => t.status === 'pending_boss').length;
  const orgBlockedCount = orgTickets.filter((t) => t.status === 'quarantined').length;
  const allPendingBossCount = data.tickets.filter((t) => t.status === 'pending_boss').length;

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
      // Gentle fallback poll only while pipeline is actively running; clears optimisticMsg as soon as persisted
      for (let i = 0; i < 24; i++) {
        await new Promise((r) => setTimeout(r, 1500));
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
            message: 'FALSE! Running local Magic-Byte, SSRF/URL heuristics & Prompt-Injection shields...',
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
            message: finishedTicket.escalationReasons[0] || 'Malicious content quarantined & alert sent!',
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
              message: 'Claude Sonnet, Gemini, GPT-4.1 Mini & DeepSeek are scoring all 4 pillars...',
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
        await updateOrganization(activeOrg.slug, { approvalMode: 'auto_pilot' });
        await loadAll();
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
    const nextMode = activeOrg.approvalMode === 'baa' ? 'auto_pilot' : 'baa';
    await updateOrganization(activeOrg.slug, { approvalMode: nextMode });
    await loadAll();
    showToast(
      `${activeOrg.name} → ${nextMode === 'baa' ? 'BAA (Boss Approves All)' : 'Auto-Pilot'}.`,
      'info'
    );
  };

  const handleReset = async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      setTimeout(() => setConfirmReset(false), 4000);
      return;
    }
    setConfirmReset(false);
    await resetDemoData();
    setEventQueue([]);
    await loadAll();
    showToast('Demo cleanly reset in Neon DB.', 'info');
  };

  return (
    <div className="min-h-screen lg:h-screen flex flex-col p-2 md:p-3 pb-20 lg:pb-3 max-w-[1720px] mx-auto space-y-2 lg:overflow-hidden relative">
      {/* Floating Toast — BOTTOM-RIGHT so it NEVER covers top controls! */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`pointer-events-none fixed bottom-20 lg:bottom-4 right-4 z-40 max-w-sm px-3.5 py-2 rounded-xl border text-xs font-bold shadow-2xl backdrop-blur ${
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

      {/* Streamlined Executive Header (compact on mobile, calm & uncrowded on desktop) */}
      <header className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-[#0f1726]/95 backdrop-blur border border-slate-700/70 shadow-lg shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-extrabold text-[11px] shadow shrink-0">
            MINI OFFICE 3D
          </span>
          <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 text-[10px] font-semibold">
            {data.status.database === 'neon_connected' ? '🟢 Neon DB' : '⚡ Memory DB'}
          </span>
          <span className="hidden md:inline-flex px-2 py-0.5 rounded-full bg-slate-800 text-slate-200 border border-slate-700 text-[10px] font-semibold">
            {data.status.aiEngine === 'openrouter_live'
              ? `🤖 Live (${data.status.dailyAiCalls}/${data.status.dailyAiBudget})`
              : '🧪 Sim Mode'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            disabled={sending || runningLiveTest}
            onClick={handleRunLiveMultiClientTest}
            title="Simulate 4 real-time customers (English, Spanish, Malicious Link & VIP)"
            className="action-btn px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-[11px] flex items-center gap-1"
          >
            <Play className="w-3 h-3" /> {runningLiveTest ? 'Running...' : 'Live Test'}
          </button>
          <button
            type="button"
            onClick={handleQuickToggleMode}
            className={`action-btn px-2.5 py-1 rounded-lg font-bold text-[11px] ${
              activeOrg.approvalMode === 'baa' ? 'bg-amber-500 text-slate-950' : 'bg-sky-600 text-white'
            }`}
            title="Switch active company between Auto-Pilot and Boss Approves All (BAA)"
          >
            {activeOrg.approvalMode === 'baa' ? '👑 BAA' : '🚀 Auto-Pilot'}
          </button>
          <button
            type="button"
            onClick={() => setShowRulesModal(true)}
            className="action-btn px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-[11px] flex items-center gap-1"
          >
            <Settings className="w-3.5 h-3.5 text-indigo-400" />
            <span className="hidden sm:inline">Guidelines & Cal</span>
            <span className="sm:hidden">Rules</span>
          </button>
          <button
            type="button"
            onClick={() => setShowLogsModal(true)}
            className="action-btn px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-[11px] flex items-center gap-1"
          >
            <ScrollText className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Logs</span> ({data.auditLogs.length})
          </button>
          <button
            type="button"
            aria-label={soundEnabled ? 'Mute office sound effects' : 'Enable office sound effects'}
            onClick={() => setSoundEnabled((s) => !s)}
            className={`action-btn p-1.5 rounded-lg font-bold text-[11px] flex items-center ${
              soundEnabled ? 'bg-slate-800 text-sky-300' : 'bg-slate-900 text-slate-500'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            aria-label={confirmReset ? 'Confirm demo reset' : 'Reset demo data'}
            onClick={handleReset}
            className={`action-btn px-2 py-1 rounded-lg font-bold text-[11px] flex items-center gap-1 ${
              confirmReset
                ? 'bg-rose-600 hover:bg-rose-500 text-white animate-pulse'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{confirmReset ? 'Confirm?' : 'Reset'}</span>
          </button>
        </div>
      </header>

      {errorBanner && (
        <div className="rounded-lg bg-rose-950/70 border border-rose-500/50 px-3 py-2 text-xs text-rose-200 font-semibold shrink-0">
          {errorBanner}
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
              <div className="h-full min-h-[460px] rounded-2xl office-shell bg-[#0c1220] flex items-center justify-center text-slate-400 font-mono text-xs">
                Loading Interactive 3D Office HQ...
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
            tickets={data.tickets}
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

      {/* Mobile & Tablet Bottom Navigation Bar */}
      <nav
        aria-label="Mobile sections"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0f1726]/95 backdrop-blur border-t border-slate-700 px-3 py-2 grid grid-cols-3 gap-2"
      >
        <button
          type="button"
          onClick={() => setMobileTab('sms')}
          className={`py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 ${
            mobileTab === 'sms' ? 'bg-sky-500 text-slate-950' : 'bg-slate-800/80 text-slate-300'
          }`}
        >
          <MessageSquare className="w-4 h-4" /> SMS
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('office')}
          className={`py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 ${
            mobileTab === 'office' ? 'bg-amber-500 text-slate-950' : 'bg-slate-800/80 text-slate-300'
          }`}
        >
          <Monitor className="w-4 h-4" /> 3D Office
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('boss')}
          className={`py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 ${
            mobileTab === 'boss' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800/80 text-slate-300'
          }`}
        >
          <Smartphone className="w-4 h-4" /> Boss
          {allPendingBossCount > 0 && (
            <span className="ml-1 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-extrabold">
              {allPendingBossCount}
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
          onToggleCalendarSlot={async (id, nextStatus) => {
            await updateCalendarSlot(id, { status: nextStatus });
            await loadAll();
          }}
          onDeleteCalendarSlot={async (id) => {
            await deleteCalendarSlot(id);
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
