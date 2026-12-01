import React, { useCallback, useEffect, useState } from 'react';
import {
  Settings,
  ScrollText,
  RotateCcw,
  Lock,
  MessageSquare,
  Monitor,
  Smartphone,
  Volume2,
  VolumeX,
  Play,
} from 'lucide-react';
import type { BootstrapPayload, OfficeEvent } from '../shared/types.js';
import {
  checkAuthGate,
  fetchBootstrap,
  resetDemoData,
  sendBossDecision,
  sendCustomerSms,
  subscribeOfficeEvents,
  unlockAccessGate,
  updateOrganization,
} from './api.js';
import { PixelOfficeCanvas } from './components/PixelOfficeCanvas.js';
import { CustomerSmsPanel } from './components/CustomerSmsPanel.js';
import { BossApprovalPanel } from './components/BossApprovalPanel.js';
import { RulesConfigModal } from './components/RulesConfigModal.js';
import { TraceLogsModal } from './components/TraceLogsModal.js';

export const App: React.FC = () => {
  const [gateLocked, setGateLocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');

  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [activeOrgSlug, setActiveOrgSlug] = useState<'cleaning' | 'real_estate'>('cleaning');
  const [activeCustomerPhone, setActiveCustomerPhone] = useState<string>('+1 (305) 555-0184');
  const [eventQueue, setEventQueue] = useState<OfficeEvent[]>([]);
  const [sending, setSending] = useState(false);
  const [busyTicketId, setBusyTicketId] = useState<string | null>(null);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [showLogsModal, setShowLogsModal] = useState(false);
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
  } | null>(null);

  const showToast = useCallback((text: string, tone: 'ok' | 'warn' | 'info' = 'ok') => {
    setToast({ text, tone });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 3200);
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

  useEffect(() => {
    let cleanupSse: (() => void) | undefined;

    (async () => {
      try {
        const auth = await checkAuthGate();
        if (auth.gateEnabled && !auth.unlocked) {
          setGateLocked(true);
          return;
        }
        await loadAll();
        cleanupSse = subscribeOfficeEvents((evt) => {
          setEventQueue((prev) => [...prev.slice(-24), evt]);
          if (
            evt.stage === 'boss_pending' ||
            evt.stage === 'auto_sent' ||
            evt.stage === 'boss_approved' ||
            evt.stage === 'boss_rejected' ||
            evt.stage === 'security_blocked'
          ) {
            void loadAll();
          }
        });
      } catch (err) {
        setErrorBanner((err as Error).message);
      }
    })();

    return () => cleanupSse?.();
  }, [loadAll]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await unlockAccessGate(pinInput);
    if (!ok) {
      setPinError('Invalid access code.');
      return;
    }
    setGateLocked(false);
    setPinError('');
    await loadAll();
  };

  if (gateLocked) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#0b0f17]">
        <form
          onSubmit={handleUnlock}
          className="w-full max-w-sm rounded-2xl bg-[#131a26] border-2 border-indigo-500/50 p-6 space-y-4 shadow-2xl"
        >
          <div className="flex items-center gap-2.5 text-amber-400">
            <Lock className="w-5 h-5" />
            <h1 className="font-pixel font-extrabold text-sm">MINI OFFICE AI — ACCESS GATE</h1>
          </div>
          <p className="text-xs text-slate-400">
            Enter the demo access code to unlock the Multi-AI Pixel Office.
          </p>
          <input
            type="password"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="Access code..."
            className="w-full px-3 py-2 rounded-lg bg-[#0b1019] border border-slate-700 text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          {pinError && <div className="text-xs text-rose-400 font-bold">{pinError}</div>}
          <button
            type="submit"
            className="w-full py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-xs"
          >
            Unlock Office
          </button>
        </form>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-300 font-pixel text-xs">
        {errorBanner ? `Error: ${errorBanner}` : 'Booting Mini Office AI HQ...'}
      </div>
    );
  }

  const activeOrg =
    data.organizations.find((o) => o.slug === activeOrgSlug) || data.organizations[0];
  const pendingBossCount = data.tickets.filter((t) => t.status === 'pending_boss').length;
  const totalBlocked = data.tickets.filter((t) => t.status === 'quarantined').length;

  const handleSendSms = async (params: {
    orgSlug: 'real_estate' | 'cleaning';
    customerName: string;
    customerPhone: string;
    messageText: string;
    files: File[];
  }) => {
    setSending(true);
    setErrorBanner('');
    setOptimisticMsg({
      orgSlug: params.orgSlug,
      customerPhone: params.customerPhone,
      text: params.messageText || `[Sent ${params.files.length} attachment(s)]`,
      fileNames: params.files.map((f) => f.name),
    });
    try {
      const { ticket: queued } = await sendCustomerSms(params);
      // Poll gently until background pipeline finishes (immune to HTTP timeouts & SSE buffering)
      let finishedTicket = queued;
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 1200));
        const latest = await loadAll();
        const found = latest?.tickets.find((t) => t.id === queued.id);
        if (found && found.status !== 'processing') {
          finishedTicket = found;
          break;
        }
      }

      // Guarantee full visual choreography even if SSE was partially or fully buffered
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
            message: `New SMS for ${finishedTicket.orgName} arrived at the door!`,
            statusPill: `${finishedTicket.ticketCode} • INCOMING`,
            timestamp: new Date().toISOString(),
          },
          {
            id: `syn_2_${finishedTicket.id}`,
            stage: 'security_scanning',
            ticketCode: finishedTicket.ticketCode,
            orgSlug: finishedTicket.orgSlug,
            speaker: 'SECURITY DESK (DWIGHT)',
            message: 'Scanning message, links, and files with Magic Bytes, URLhaus & VirusTotal...',
            statusPill: `${finishedTicket.ticketCode} • SCANNING`,
            timestamp: new Date().toISOString(),
          },
        ];
        if (finishedTicket.status === 'quarantined') {
          synthetic.push({
            id: `syn_3_${finishedTicket.id}`,
            stage: 'security_blocked',
            ticketCode: finishedTicket.ticketCode,
            orgSlug: finishedTicket.orgSlug,
            speaker: 'SECURITY DESK — RED ALERT!',
            message: finishedTicket.escalationReasons[0] || 'Threat quarantined before reaching AI agents!',
            statusPill: `${finishedTicket.ticketCode} • BLOCKED`,
            timestamp: new Date().toISOString(),
          });
        } else {
          synthetic.push(
            {
              id: `syn_3_${finishedTicket.id}`,
              stage: 'security_passed',
              ticketCode: finishedTicket.ticketCode,
              orgSlug: finishedTicket.orgSlug,
              speaker: 'SECURITY DESK (DWIGHT)',
              message: 'Scan cleared! Handing verified folder to Reception Pam.',
              statusPill: `${finishedTicket.ticketCode} • SAFE`,
              timestamp: new Date().toISOString(),
            },
            ...(finishedTicket.isHighImportance
              ? [
                  {
                    id: `syn_3b_${finishedTicket.id}`,
                    stage: 'manager_waking' as const,
                    ticketCode: finishedTicket.ticketCode,
                    orgSlug: finishedTicket.orgSlug,
                    speaker: 'DWIGHT → SLEEPING MANAGER AI',
                    message: `VIP ALERT! ${finishedTicket.importanceReason || 'High-importance message detected'} — Waking Executive Manager AI!`,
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
              speaker: 'RECEPTION (PAM) → QA DESKS',
              message: `Checking ${finishedTicket.orgName} DB & EST Calendar, drafting reply and passing to Brand/Msg QA.`,
              statusPill: `${finishedTicket.ticketCode} • DRAFT + QA`,
              timestamp: new Date().toISOString(),
            },
            {
              id: `syn_5_${finishedTicket.id}`,
              stage: 'jury_deliberating',
              ticketCode: finishedTicket.ticketCode,
              orgSlug: finishedTicket.orgSlug,
              speaker: 'CONFERENCE ROOM — 4-AI JURY',
              message: 'Claude Sonnet, Gemini, GPT & DeepSeek are rapidly debating all 4 pillars...',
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
              speaker: 'EXECUTIVE MANAGER AI (HIGH-TIER)',
              message: `Supervising all 4 jurors (${finishedTicket.managerVerdict.score}/100): ${finishedTicket.managerVerdict.oversightNote}`,
              statusPill: `${finishedTicket.ticketCode} • MGR AUDIT`,
              jurorVotes: finishedTicket.juryVerdicts,
              timestamp: new Date().toISOString(),
            });
          }
          if (finishedTicket.attempts > 1) {
            synthetic.push({
              id: `syn_5b_${finishedTicket.id}`,
              stage: 'jury_rewrite',
              ticketCode: finishedTicket.ticketCode,
              orgSlug: finishedTicket.orgSlug,
              speaker: 'JURY → RECEPTION AUTO-REWRITE',
              message: 'Jury requested an improvement; Reception Pam rewrote the draft and re-audited!',
              statusPill: `${finishedTicket.ticketCode} • SELF-CORRECT`,
              timestamp: new Date().toISOString(),
            });
          }
          synthetic.push({
            id: `syn_6_${finishedTicket.id}`,
            stage: finishedTicket.status === 'auto_sent' ? 'auto_sent' : 'boss_pending',
            ticketCode: finishedTicket.ticketCode,
            orgSlug: finishedTicket.orgSlug,
            speaker: finishedTicket.status === 'auto_sent' ? 'AUTO-PILOT → SMS TRUCK' : 'BOSS CORNER OFFICE',
            message:
              finishedTicket.status === 'auto_sent'
                ? `Unanimous Jury approval (${finishedTicket.avgOverallScore}/100)! Loading papers into SMS Express Truck.`
                : `Delivered to Boss desk for manual approval (${finishedTicket.avgOverallScore}/100 Jury score).`,
            statusPill:
              finishedTicket.status === 'auto_sent'
                ? `${finishedTicket.ticketCode} • SHIPPED`
                : `${finishedTicket.ticketCode} • BOSS QUEUE`,
            jurorVotes: finishedTicket.juryVerdicts,
            timestamp: new Date().toISOString(),
          });
        }
        const missing = synthetic.filter((s) => !existingStages.has(s.stage));
        return [...prev.slice(-16), ...missing];
      });
    } catch (err) {
      setErrorBanner((err as Error).message);
    } finally {
      setOptimisticMsg(null);
      setSending(false);
    }
  };

  const handleDecision = async (params: {
    ticketId: string;
    action: 'approve' | 'edit_send' | 'rewrite' | 'reject';
    editedReply?: string;
    bossNote?: string;
  }) => {
    setBusyTicketId(params.ticketId);
    try {
      const { ticket } = await sendBossDecision(params);
      setEventQueue((prev) => [
        ...prev.slice(-20),
        {
          id: `syn_dec_${Date.now()}`,
          stage:
            params.action === 'reject'
              ? 'boss_rejected'
              : params.action === 'rewrite'
                ? 'jury_rewrite'
                : 'boss_approved',
          ticketCode: ticket.ticketCode,
          orgSlug: ticket.orgSlug,
          speaker: 'BOSS CORNER OFFICE',
          message:
            params.action === 'reject'
              ? `Ticket ${ticket.ticketCode} rejected and saved to Rejected Log.`
              : params.action === 'rewrite'
                ? `Boss requested rewrite on ${ticket.ticketCode}.`
                : `Approved! Papers loaded into SMS Express Truck and dispatched!`,
          statusPill:
            params.action === 'reject'
              ? `${ticket.ticketCode} • REJECTED`
              : `${ticket.ticketCode} • SHIPPED`,
          timestamp: new Date().toISOString(),
        },
      ]);
      await loadAll();
      showToast(
        params.action === 'reject'
          ? `Ticket ${ticket.ticketCode} rejected & saved to Rejected Log.`
          : params.action === 'rewrite'
            ? `AI Jury rewrote ${ticket.ticketCode}!`
            : `Approved! ${ticket.ticketCode} loaded on SMS Express Truck.`,
        params.action === 'reject' ? 'warn' : 'ok'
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
      `${activeOrg.name} switched to ${nextMode === 'baa' ? 'BAA (Boss Approves All)' : 'Auto-Pilot'}.`,
      'info'
    );
  };

  const handleRunTour = async () => {
    if (sending) return;
    showToast('Running Live Demo Showcase...', 'info');
    await handleSendSms({
      orgSlug: activeOrg.slug,
      customerName: 'Alex Rivera',
      customerPhone: activeCustomerPhone,
      messageText:
        activeOrg.slug === 'cleaning'
          ? 'Hi! Can I get 35% off a 3BR Deep Clean Friday morning, and also tell me about your Brickell Condo?'
          : 'Hi! Can you drop 20% off the Brickell Bay 2BR Condo and send a maid to clean it before Thursday 11 AM EST?',
      files: [],
    });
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
    showToast('Demo data cleanly reset in Neon DB.', 'info');
  };

  return (
    <div className="min-h-screen lg:h-screen flex flex-col p-2.5 md:p-3.5 pb-20 lg:pb-3.5 max-w-[1680px] mx-auto space-y-2.5 lg:overflow-hidden relative">
      {/* Floating Toast */}
      {toast && (
        <div
          className={`fixed top-4 right-4 z-50 px-3.5 py-2 rounded-xl border text-xs font-bold shadow-2xl backdrop-blur ${
            toast.tone === 'warn'
              ? 'bg-rose-950/90 border-rose-500/60 text-rose-200'
              : toast.tone === 'info'
                ? 'bg-sky-950/90 border-sky-500/60 text-sky-200'
                : 'bg-emerald-950/90 border-emerald-500/60 text-emerald-200'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Top HQ Control Bar */}
      <header className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[#111826]/95 backdrop-blur border border-[#253248] shadow-lg shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="px-2.5 py-1 rounded bg-amber-500 text-slate-950 font-pixel font-extrabold text-[11px]">
            MINI OFFICE AI
          </span>
          <h1 className="font-pixel font-extrabold text-xs md:text-sm tracking-tight text-slate-100">
            THE OFFICE HQ // 2 BUSINESSES • SECURITY • 4-AI JURY • MGR AI
          </h1>
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
              data.status.database === 'neon_connected'
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                : 'bg-sky-500/15 text-sky-300 border-sky-500/40'
            }`}
          >
            {data.status.database === 'neon_connected' ? '🟢 Neon DB' : '⚡ Local Demo DB'}
          </span>
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
              data.status.aiEngine === 'openrouter_live'
                ? 'bg-purple-500/20 text-purple-300 border-purple-500/40'
                : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
            }`}
          >
            {data.status.aiEngine === 'openrouter_live'
              ? `🤖 OpenRouter Live (${data.status.dailyAiCalls}/${data.status.dailyAiBudget})`
              : '🧪 Smart Sim (Add OpenRouter Key)'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            disabled={sending}
            onClick={handleRunTour}
            title="Launch a 1-click live demo showcase for the client"
            className="pixel-btn px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-pixel font-bold text-[11px] flex items-center gap-1"
          >
            <Play className="w-3 h-3" /> Demo Tour
          </button>
          <button
            type="button"
            onClick={handleQuickToggleMode}
            className={`pixel-btn px-2.5 py-1 rounded font-pixel font-bold text-[11px] ${
              activeOrg.approvalMode === 'baa'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-sky-600 text-white'
            }`}
            title="Switch active company between Auto-Pilot and Boss Approves All (BAA)"
          >
            {activeOrg.approvalMode === 'baa' ? '👑 BAA' : '🚀 Auto-Pilot'}
          </button>
          <button
            type="button"
            onClick={() => setShowRulesModal(true)}
            className="pixel-btn px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-pixel font-bold text-[11px] flex items-center gap-1"
          >
            <Settings className="w-3.5 h-3.5" /> Rules
          </button>
          <button
            type="button"
            onClick={() => setShowLogsModal(true)}
            className="pixel-btn px-2.5 py-1 rounded bg-slate-700 hover:bg-slate-600 text-white font-pixel font-bold text-[11px] flex items-center gap-1"
          >
            <ScrollText className="w-3.5 h-3.5" /> Logs ({data.auditLogs.length})
          </button>
          <button
            type="button"
            onClick={() => setSoundEnabled((s) => !s)}
            title={soundEnabled ? 'Mute retro office SFX' : 'Enable retro office SFX'}
            className={`pixel-btn px-2 py-1 rounded font-pixel font-bold text-[11px] flex items-center gap-1 ${
              soundEnabled
                ? 'bg-sky-600/30 text-sky-300 border-sky-500/40'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            SFX
          </button>
          <button
            type="button"
            onClick={handleReset}
            title="Click twice to safely reset demo conversations and tickets"
            className={`pixel-btn px-2 py-1 rounded font-pixel font-bold text-[11px] flex items-center gap-1 ${
              confirmReset
                ? 'bg-rose-600 hover:bg-rose-500 text-white animate-pulse'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" /> {confirmReset ? 'Confirm?' : 'Reset'}
          </button>
        </div>
      </header>

      {errorBanner && (
        <div className="rounded-lg bg-rose-950/70 border border-rose-500/50 px-3 py-2 text-xs text-rose-200 font-semibold shrink-0">
          {errorBanner}
        </div>
      )}

      {/* 3-Column Desktop Workstation (3 / 6 / 3) / Tabbed iPhone PWA Layout */}
      <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        <section className={`lg:col-span-3 min-h-0 ${mobileTab === 'sms' ? 'block' : 'hidden lg:block'}`}>
          <CustomerSmsPanel
            organizations={data.organizations}
            activeOrg={activeOrg}
            onSelectOrg={setActiveOrgSlug}
            activeCustomerPhone={activeCustomerPhone}
            onSelectPhone={setActiveCustomerPhone}
            messages={data.messages}
            optimisticMsg={optimisticMsg}
            sending={sending}
            onSend={handleSendSms}
          />
        </section>

        <section className={`lg:col-span-6 min-h-0 ${mobileTab === 'office' ? 'block' : 'hidden lg:block'}`}>
          <PixelOfficeCanvas
            activeOrg={activeOrg}
            eventQueue={eventQueue}
            tickets={data.tickets}
            activeModels={data.status.activeModels}
            soundEnabled={soundEnabled}
            pendingBossCount={pendingBossCount}
            totalProcessed={data.tickets.length}
            totalBlocked={totalBlocked}
          />
        </section>

        <section className={`lg:col-span-3 min-h-0 ${mobileTab === 'boss' ? 'block' : 'hidden lg:block'}`}>
          <BossApprovalPanel
            tickets={data.tickets}
            busyTicketId={busyTicketId}
            onDecision={handleDecision}
          />
        </section>
      </main>

      {/* Mobile / iPhone Bottom Navigation Bar */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#131924]/95 backdrop-blur border-t border-slate-700 px-3 py-2 grid grid-cols-3 gap-2">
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
          <Monitor className="w-4 h-4" /> Office
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('boss')}
          className={`py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 relative ${
            mobileTab === 'boss' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800/80 text-slate-300'
          }`}
        >
          <Smartphone className="w-4 h-4" /> Boss
          {pendingBossCount > 0 && (
            <span className="ml-1 px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-extrabold">
              {pendingBossCount}
            </span>
          )}
        </button>
      </nav>

      {/* Modals */}
      {showRulesModal && (
        <RulesConfigModal
          organizations={data.organizations}
          initialSlug={activeOrgSlug}
          status={data.status}
          onClose={() => setShowRulesModal(false)}
          onSaveOrg={async (slug, patch) => {
            await updateOrganization(slug, patch);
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
