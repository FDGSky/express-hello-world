import React, { useState } from 'react';
import {
  Ban,
  BellOff,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Edit3,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  XCircle,
} from 'lucide-react';
import type { ApprovalTicket, CustomerRecord } from '../../shared/types.js';
import { formatEstDateTime, splitFileName } from '../api.js';

interface BossApprovalPanelProps {
  activeOrgName: string;
  tickets: ApprovalTicket[];
  customers: CustomerRecord[];
  busyTicketId: string | null;
  onDecision: (params: {
    ticketId: string;
    action: 'approve' | 'edit_send' | 'rewrite' | 'reject' | 'no_reply';
    editedReply?: string;
    bossNote?: string;
  }) => Promise<void>;
  onToggleBlockSender: (params: {
    orgSlug: 'real_estate' | 'cleaning';
    phone: string;
    currentlyBlocked: boolean;
  }) => Promise<void>;
}

const QUICK_REJECT_REASONS = [
  'Off-brand tone',
  'Unauthorized discount/price',
  'Cross-business info leak',
  'Wrong language / incomplete',
  'Needs human phone call',
];

export const BossApprovalPanel: React.FC<BossApprovalPanelProps> = ({
  activeOrgName,
  tickets,
  customers,
  busyTicketId,
  onDecision,
  onToggleBlockSender,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [rewriteId, setRewriteId] = useState<string | null>(null);
  const [rewriteNote, setRewriteNote] = useState('');
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [expandedJuryIds, setExpandedJuryIds] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState<'pending' | 'rejected' | 'all'>('pending');

  const pendingCount = tickets.filter((t) => t.status === 'pending_boss').length;
  const rejectedCount = tickets.filter((t) => t.status === 'rejected' || t.status === 'quarantined').length;

  const visibleTickets =
    filter === 'pending'
      ? tickets.filter((t) => t.status === 'pending_boss')
      : filter === 'rejected'
        ? tickets.filter((t) => t.status === 'rejected' || t.status === 'quarantined')
        : tickets;

  const isPhoneBlocked = (orgSlug: 'real_estate' | 'cleaning', phone: string) =>
    customers.some((c) => c.orgSlug === orgSlug && c.phone === phone && c.status === 'blocked');

  const exportRejectedCsv = () => {
    const rows = tickets
      .filter((t) => t.status === 'rejected' || t.status === 'quarantined')
      .map((t) => [
        t.ticketCode,
        t.orgName,
        t.customerName,
        t.customerPhone,
        t.status,
        (t.bossNote || t.escalationReasons[0] || '').replace(/"/g, '""'),
        t.incomingText.replace(/"/g, '""'),
        formatEstDateTime(t.createdAt),
      ]);
    const header = ['Ticket', 'Business', 'Customer', 'Phone', 'Status', 'Reason', 'IncomingSMS', 'TimestampEST'];
    const csv = [header, ...rows].map((r) => r.map((c) => `"${c}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rejected-chats-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const PillarBar = ({ label, score, color }: { label: string; score: number; color: string }) => (
    <div className="bg-[#080e1a] border border-slate-800 rounded px-1.5 py-1">
      <div className="flex items-center justify-between text-[9px] font-bold">
        <span className="text-slate-400">{label}</span>
        <span
          className={`tabular-nums ${
            score >= 80 ? 'text-emerald-300' : score >= 65 ? 'text-amber-300' : 'text-rose-300'
          }`}
        >
          {score}%
        </span>
      </div>
      <div className="h-1 mt-0.5 rounded-full bg-slate-800 overflow-hidden">
        <div
          className={`h-full rounded-full transition-[width] duration-300 ease-out ${color}`}
          style={{ width: `${Math.max(4, Math.min(100, score))}%` }}
        />
      </div>
    </div>
  );

  return (
    <div className="phone-frame bg-[#0e1525] flex flex-col justify-between h-full min-h-0">
      {/* Boss Header */}
      <div className="bg-[#162033] px-3.5 py-2.5 border-b border-slate-700 space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-500 flex items-center justify-center text-slate-950 font-extrabold shadow shrink-0">
              <Smartphone className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-xs text-amber-400 whitespace-nowrap">3. BOSS QUEUE</div>
              <div className="text-[10px] text-slate-400 truncate" title={activeOrgName}>
                {activeOrgName}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {rejectedCount > 0 && (
              <button
                type="button"
                aria-label="Export rejected and quarantined chats to CSV"
                onClick={exportRejectedCsv}
                title="Export Rejected & Quarantined Chats to CSV"
                className="btn-press px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[10px] font-bold text-rose-300 flex items-center gap-1"
              >
                <Download className="w-3 h-3" aria-hidden="true" /> CSV
              </button>
            )}
            <span className="opt-center px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 font-extrabold text-xs tabular-nums">
              {pendingCount}
            </span>
          </div>
        </div>

        {/* 3 Tabs */}
        <div className="grid grid-cols-3 gap-1.5 text-[10px]">
          <button
            type="button"
            onClick={() => setFilter('pending')}
            className={`btn-press py-1.5 rounded-lg font-bold border tabular-nums ${
              filter === 'pending'
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                : 'bg-slate-800/70 text-slate-400 border-slate-700'
            }`}
          >
            Pending ({pendingCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter('rejected')}
            className={`btn-press py-1.5 rounded-lg font-bold border tabular-nums ${
              filter === 'rejected'
                ? 'bg-rose-500/20 text-rose-300 border-rose-500/50'
                : 'bg-slate-800/70 text-slate-400 border-slate-700'
            }`}
          >
            Blocked/Rej ({rejectedCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`btn-press py-1.5 rounded-lg font-bold border tabular-nums ${
              filter === 'all'
                ? 'bg-sky-500/20 text-sky-300 border-sky-500/50'
                : 'bg-slate-800/70 text-slate-400 border-slate-700'
            }`}
          >
            All ({tickets.length})
          </button>
        </div>
      </div>

      {/* Tickets Feed */}
      <div className="flex-1 boss-bg p-3 pb-4 space-y-3 overflow-y-auto text-xs">
        {visibleTickets.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 px-4 py-10 space-y-2">
            <ShieldCheck className="w-10 h-10 text-emerald-500/60" aria-hidden="true" />
            <div className="font-bold text-slate-300">
              {filter === 'rejected'
                ? 'No rejected or quarantined chats yet'
                : filter === 'pending'
                  ? 'All clear! Auto-Pilot is handling routine SMS.'
                  : 'No tickets yet'}
            </div>
            <p className="text-[11px] leading-relaxed">
              {filter === 'rejected'
                ? 'Malicious threats, abuse blocks, No-Reply dismissals, and Boss rejections are logged here with 1-click sender blocking.'
                : 'Run the Live Multi-Client Test or send a VIP / Policy Trap SMS to watch escalations land here.'}
            </p>
          </div>
        )}

        {visibleTickets.map((t, idx) => {
          const isPending = t.status === 'pending_boss';
          const isBusy = busyTicketId === t.id;
          const isEditing = editingId === t.id;
          const isRewriting = rewriteId === t.id;
          const isRejecting = rejectingId === t.id;
          const juryOpen = Boolean(expandedJuryIds[t.id]);
          const blocked = isPhoneBlocked(t.orgSlug, t.customerPhone);
          const avgTone = t.avgToneScore || t.avgOverallScore;
          const avgPolicy = t.avgPolicyScore || t.avgBrandScore;

          return (
            <div
              key={t.id}
              style={{ animationDelay: `${Math.min(idx, 5) * 30}ms` }}
              className={`ui-card-in rounded-xl border p-2.5 space-y-2 ${
                isPending
                  ? 'bg-[#162033] border-amber-500/60'
                  : t.status === 'quarantined' || t.status === 'rejected'
                    ? 'bg-[#1f1420] border-rose-500/50'
                    : 'bg-[#121d2d] border-emerald-500/40'
              }`}
            >
              {/* Card Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono font-extrabold text-amber-300 tabular-nums">{t.ticketCode}</span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-bold text-slate-200">
                      {t.orgSlug === 'cleaning' ? '🧹' : '🏢'} {t.orgName}
                    </span>
                    {t.isHighImportance && (
                      <span
                        title={t.importanceReason || 'High-Importance VIP message'}
                        className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/60 text-[10px] font-extrabold text-amber-300"
                      >
                        💎 VIP
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5 tabular-nums">
                    {t.customerName} ({t.customerPhone}) • {formatEstDateTime(t.createdAt)}
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[9.5px] font-extrabold uppercase shrink-0 ${
                    t.status === 'pending_boss'
                      ? 'bg-amber-500 text-slate-950'
                      : t.status === 'auto_sent' || t.status === 'approved_sent'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                  }`}
                >
                  {t.status.replace('_', ' ')}
                </span>
              </div>

              {/* Rejected / Quarantined Reason Banner + Block Sender */}
              {(t.status === 'rejected' || t.status === 'quarantined') && (
                <div className="rounded-lg bg-rose-950/70 border border-rose-500/50 p-2 text-[11px] text-rose-200 space-y-1.5">
                  <div className="font-extrabold text-rose-300">
                    {t.status === 'quarantined' ? '🛡️ SECURITY QUARANTINE:' : '✕ BOSS DECISION:'}
                  </div>
                  <div>{t.bossNote || t.escalationReasons[0] || 'Rejected by Boss.'}</div>
                  <button
                    type="button"
                    onClick={() =>
                      onToggleBlockSender({
                        orgSlug: t.orgSlug,
                        phone: t.customerPhone,
                        currentlyBlocked: blocked,
                      })
                    }
                    className={`btn-press w-full py-1.5 rounded-lg font-bold text-[10px] flex items-center justify-center gap-1 border ${
                      blocked
                        ? 'bg-emerald-950/70 hover:bg-emerald-900/70 text-emerald-300 border-emerald-500/50'
                        : 'bg-rose-900/80 hover:bg-rose-800 text-white border-rose-400/60'
                    }`}
                  >
                    <Ban className="w-3 h-3" aria-hidden="true" />
                    {blocked ? `Unblock Sender (${t.customerPhone})` : `Block Sender (${t.customerPhone})`}
                  </button>
                </div>
              )}

              {/* Customer Incoming Message */}
              <div className="rounded-lg bg-[#0b111c] p-2 border border-slate-700/80 space-y-1">
                <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
                  <span>CUSTOMER SMS:</span>
                  <span className="flex items-center gap-1 font-semibold">
                    {t.securityVerdict === 'safe' ? (
                      <ShieldCheck className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <ShieldAlert className="w-3 h-3 text-rose-400" aria-hidden="true" />
                    )}
                    {t.securityVerdict.toUpperCase()}
                  </span>
                </div>
                <div className="text-slate-200 leading-snug break-words">{t.incomingText}</div>
                {t.attachments.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {t.attachments.map((att) => {
                      const { base, ext } = splitFileName(att.filename);
                      return (
                        <div
                          key={att.id}
                          title={att.filename}
                          className={`flex items-center gap-1.5 rounded-lg p-1 border text-[10px] ${
                            att.verdict === 'blocked'
                              ? 'bg-rose-950/60 border-rose-500/50 text-rose-200'
                              : 'bg-slate-900 border-emerald-500/40 text-slate-200'
                          }`}
                        >
                          {att.previewDataUrl ? (
                            <img
                              src={att.previewDataUrl}
                              alt={att.filename}
                              className="w-9 h-9 object-cover rounded border border-slate-600"
                            />
                          ) : (
                            <span className="px-1.5 py-1 rounded bg-slate-800 font-mono text-[9px]">FILE</span>
                          )}
                          <div className="min-w-0 max-w-[140px]">
                            <div className="flex items-baseline font-bold">
                              <span className="truncate">{base}</span>
                              {ext && <span className="shrink-0">{ext}</span>}
                            </div>
                            <div className="text-[9px] text-slate-400 tabular-nums">
                              {(att.sizeBytes / 1024).toFixed(1)} KB • {att.verdict.toUpperCase()}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Proposed Draft Reply — placed HIGH so Boss sees draft + action buttons immediately! */}
              {t.draftReply && (
                <div className="rounded-lg bg-[#0d1829] p-2 border border-sky-500/35 space-y-1">
                  <div className="text-[10px] font-bold text-sky-400">
                    {t.finalReply ? 'SENT REPLY:' : 'PROPOSED AI DRAFT:'}
                  </div>
                  {isEditing ? (
                    <div className="space-y-1">
                      <textarea
                        rows={4}
                        aria-label="Edit outgoing SMS reply"
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        className="w-full rounded bg-[#080e19] border border-sky-500 p-2 text-xs text-white focus:outline-none"
                      />
                      <div className="text-[10px] text-slate-400 text-right tabular-nums">
                        {editDraft.length} chars • {Math.max(1, Math.ceil(editDraft.length / 160))} SMS segment(s)
                      </div>
                    </div>
                  ) : (
                    <div className="text-slate-100 leading-snug whitespace-pre-wrap break-words">
                      {t.finalReply || t.draftReply}
                    </div>
                  )}
                </div>
              )}

              {/* Boss Action Buttons IMMEDIATELY ABOVE THE FOLD for pending tickets! */}
              {isPending && isRewriting && (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    enterKeyHint="done"
                    aria-label="Boss rewrite instruction"
                    value={rewriteNote}
                    onChange={(e) => setRewriteNote(e.target.value)}
                    placeholder="Instruction (e.g., Reply in English, offer 12/06/2026)..."
                    className="w-full rounded bg-[#080e19] border border-indigo-500 px-2.5 py-1.5 text-xs text-white focus:outline-none"
                  />
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        await onDecision({
                          ticketId: t.id,
                          action: 'rewrite',
                          bossNote: rewriteNote.trim() || 'Make tone warmer and shorter.',
                        });
                        setRewriteId(null);
                        setRewriteNote('');
                      }}
                      className="btn-press flex-1 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[11px]"
                    >
                      Send Back to Pam
                    </button>
                    <button
                      type="button"
                      onClick={() => setRewriteId(null)}
                      className="btn-press px-3 py-1.5 rounded bg-slate-800 text-slate-300 font-bold text-[11px]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {isPending && isRejecting && (
                <div className="space-y-2 rounded-lg bg-rose-950/40 border border-rose-500/50 p-2">
                  <div className="text-[10px] font-extrabold text-rose-300">REJECTION REASON:</div>
                  <div className="flex flex-wrap gap-1">
                    {QUICK_REJECT_REASONS.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setRejectReason(tag)}
                        className={`btn-press px-2 py-0.5 rounded text-[10px] font-semibold border ${
                          rejectReason === tag
                            ? 'bg-rose-500 text-white border-rose-400'
                            : 'bg-slate-900 text-rose-200 border-rose-500/40'
                        }`}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    enterKeyHint="done"
                    aria-label="Custom rejection reason"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="Or type custom reason..."
                    className="w-full rounded bg-[#080e19] border border-rose-500 px-2.5 py-1.5 text-xs text-white focus:outline-none"
                  />
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy || !rejectReason.trim()}
                      onClick={async () => {
                        await onDecision({
                          ticketId: t.id,
                          action: 'reject',
                          bossNote: rejectReason.trim(),
                        });
                        setRejectingId(null);
                        setRejectReason('');
                      }}
                      className="btn-press flex-1 py-1.5 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white font-bold text-[11px]"
                    >
                      Confirm Reject
                    </button>
                    <button
                      type="button"
                      onClick={() => setRejectingId(null)}
                      className="btn-press px-3 py-1.5 rounded bg-slate-800 text-slate-300 font-bold text-[11px]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {isPending && !isRewriting && !isRejecting && (
                <div className="grid grid-cols-2 gap-1.5">
                  {isEditing ? (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          await onDecision({
                            ticketId: t.id,
                            action: 'edit_send',
                            editedReply: editDraft,
                          });
                          setEditingId(null);
                        }}
                        className="btn-press py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Save &amp; Ship
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="btn-press py-2 rounded-lg bg-slate-800 text-slate-300 font-bold text-xs"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onDecision({ ticketId: t.id, action: 'approve' })}
                        className="btn-press col-span-2 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5 shadow"
                      >
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        {isBusy ? 'Dispatching…' : 'Approve & Dispatch 3D Truck'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setEditingId(t.id);
                          setEditDraft(t.draftReply);
                        }}
                        className="btn-press py-1.5 rounded-lg bg-sky-600/25 hover:bg-sky-600/40 text-sky-300 border border-sky-500/40 font-bold text-[11px] flex items-center justify-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" aria-hidden="true" /> Edit
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setRewriteId(t.id);
                          setRewriteNote('');
                        }}
                        className="btn-press py-1.5 rounded-lg bg-indigo-600/25 hover:bg-indigo-600/40 text-indigo-300 border border-indigo-500/40 font-bold text-[11px] flex items-center justify-center gap-1"
                      >
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Rewrite
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        title="Order zero reply: dismiss this ticket without sending any SMS"
                        onClick={() => onDecision({ ticketId: t.id, action: 'no_reply' })}
                        className="btn-press py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 font-bold text-[11px] flex items-center justify-center gap-1"
                      >
                        <BellOff className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" /> Do Not Reply
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setRejectingId(t.id);
                          setRejectReason('');
                        }}
                        className="btn-press py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 text-rose-300 border border-rose-500/40 font-bold text-[11px] flex items-center justify-center gap-1"
                      >
                        <XCircle className="w-3.5 h-3.5" aria-hidden="true" /> Reject + Note
                      </button>
                    </>
                  )}
                </div>
              )}

              {/* High-Tier Sleeping Manager AI Oversight Verdict (untruncated, crisp wrapping) */}
              {t.managerVerdict && (
                <div className="rounded-lg bg-amber-950/40 border border-amber-400/60 p-2 space-y-1 text-[10px]">
                  <div className="flex items-center justify-between gap-1 font-extrabold flex-wrap">
                    <span className="text-amber-300 flex items-center gap-1">
                      ⚡ GPT-5 MANAGER
                      <span
                        className={`text-[8px] px-1 rounded ${
                          t.managerVerdict.simulated
                            ? 'bg-amber-500/20 text-amber-200'
                            : 'bg-emerald-500/25 text-emerald-300'
                        }`}
                      >
                        {t.managerVerdict.simulated ? 'SIM' : 'LIVE'}
                      </span>
                    </span>
                    <span
                      className={`tabular-nums ${
                        t.managerVerdict.decision === 'approve' ? 'text-emerald-300' : 'text-amber-300'
                      }`}
                    >
                      {t.managerVerdict.score}% • {t.managerVerdict.decision.toUpperCase()}
                    </span>
                  </div>
                  <div className="text-[9.5px] text-amber-200/85 leading-snug">
                    <span className="font-mono text-amber-300">{t.managerVerdict.modelId}</span> — {t.managerVerdict.wokeReason}
                  </div>
                  <div className="text-[10px] text-amber-100 leading-snug">{t.managerVerdict.oversightNote}</div>
                </div>
              )}

              {/* 4-AI Jury Concordance Summary + Collapsible Per-Juror Cards */}
              {t.juryVerdicts.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-extrabold gap-1">
                    <span className="text-sky-300">⚖️ 4-AI JURY CONCORDANCE</span>
                    <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/40 text-sky-200 font-mono tabular-nums">
                      TOTAL {t.avgOverallScore}%
                    </span>
                  </div>

                  {/* 4 Specific Pillar Bars */}
                  <div className="grid grid-cols-2 gap-1">
                    <PillarBar label="1. Brand Voice" score={t.avgBrandScore} color="bg-amber-400" />
                    <PillarBar label="2. Chat Context" score={t.avgContextScore} color="bg-sky-400" />
                    <PillarBar label="3. Sales Tone" score={avgTone} color="bg-emerald-400" />
                    <PillarBar label="4. Policy & Risk" score={avgPolicy} color="bg-purple-400" />
                  </div>

                  {/* Toggle Individual Juror Breakdown */}
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedJuryIds((prev) => ({ ...prev, [t.id]: !prev[t.id] }))
                    }
                    className="btn-press w-full py-1 px-2 rounded-lg bg-[#0b111c] hover:bg-slate-900 border border-slate-700/80 text-[10px] font-semibold text-slate-300 flex items-center justify-between tabular-nums"
                  >
                    <span>
                      {t.juryVerdicts.map((v) => `${v.jurorId.toUpperCase()} ${v.overallScore}%`).join(' • ')}
                    </span>
                    {juryOpen ? (
                      <ChevronUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                  </button>

                  {juryOpen && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {t.juryVerdicts.map((v) => (
                        <div
                          key={v.jurorId}
                          title={`${v.modelId} — ${v.reasoning}`}
                          className="rounded-lg bg-[#0b111c] border border-slate-700/80 px-2 py-1.5 text-[10px]"
                        >
                          <div className="flex items-center justify-between font-bold gap-1">
                            <span className="uppercase text-slate-200 flex items-center gap-1">
                              {v.jurorId}
                              <span
                                className={`text-[8px] px-1 rounded ${
                                  v.simulated
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : 'bg-emerald-500/20 text-emerald-300'
                                }`}
                              >
                                {v.simulated ? 'SIM' : 'LIVE'}
                              </span>
                            </span>
                            <span className={v.vote === 'approve' ? 'text-emerald-400' : 'text-amber-400'}>
                              {v.overallScore}% {v.vote === 'approve' ? '✓' : '⚠'}
                            </span>
                          </div>
                          <div className="text-[8.5px] text-slate-500 font-mono truncate">{v.modelId}</div>
                          <div className="font-mono text-[8.5px] text-slate-400 mt-0.5">
                            B:{v.brandScore}% • C:{v.contextScore}% • T:{v.toneScore ?? v.overallScore}% • P:
                            {v.policyScore ?? v.brandScore}%
                          </div>
                          <div className="text-[9.5px] text-slate-300 leading-snug mt-0.5">{v.reasoning}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Footer */}
      <div className="bg-[#162033] px-3 py-1.5 border-t border-slate-700 text-[10px] text-slate-400 flex items-center justify-between shrink-0">
        <span>📱 PWA Ready • Test Mode</span>
      </div>
    </div>
  );
};
