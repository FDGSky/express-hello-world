import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Cpu,
  Database,
  FileText,
  Phone,
  Plus,
  Save,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import type { ApprovalMode, CalendarSlot, Organization, SystemStatus } from '../../shared/types.js';

interface RulesConfigModalProps {
  organizations: Organization[];
  calendarSlots: CalendarSlot[];
  initialSlug?: 'cleaning' | 'real_estate';
  status: SystemStatus;
  onClose: () => void;
  onSaveOrg: (
    slug: 'real_estate' | 'cleaning',
    patch: {
      name: string;
      brandGuidelines: string;
      pricingCatalog: string;
      calendarSlots: string;
      forbiddenTopics: string;
      approvalMode: ApprovalMode;
      minJuryScore: number;
      sensitiveKeywords: string[];
    }
  ) => Promise<void>;
  onAddCalendarSlot: (params: {
    orgSlug: 'real_estate' | 'cleaning';
    title: string;
    slotDate: string;
    slotTimeEst: string;
    assignedTo: string;
  }) => Promise<void>;
  onToggleCalendarSlot: (
    id: string,
    nextStatus: 'available' | 'booked',
    orgSlug: 'real_estate' | 'cleaning'
  ) => Promise<void>;
  onDeleteCalendarSlot: (id: string, orgSlug: 'real_estate' | 'cleaning') => Promise<void>;
}

export const RulesConfigModal: React.FC<RulesConfigModalProps> = ({
  organizations,
  calendarSlots,
  initialSlug = 'cleaning',
  status,
  onClose,
  onSaveOrg,
  onAddCalendarSlot,
  onToggleCalendarSlot,
  onDeleteCalendarSlot,
}) => {
  const [selectedSlug, setSelectedSlug] = useState<'cleaning' | 'real_estate'>(initialSlug);
  const [activeTab, setActiveTab] = useState<'guidelines' | 'calendar'>('guidelines');
  const current = organizations.find((o) => o.slug === selectedSlug) || organizations[0];

  const [name, setName] = useState(current.name);
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>(current.approvalMode);
  const [minJuryScore, setMinJuryScore] = useState(current.minJuryScore);
  const [brandGuidelines, setBrandGuidelines] = useState(current.brandGuidelines);
  const [pricingCatalog, setPricingCatalog] = useState(current.pricingCatalog);
  const [forbiddenTopics, setForbiddenTopics] = useState(current.forbiddenTopics);
  const [keywordsText, setKeywordsText] = useState(current.sensitiveKeywords.join(', '));
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');

  const [slotTitle, setSlotTitle] = useState('');
  const [slotDate, setSlotDate] = useState('12/10/2026');
  const [slotTimeEst, setSlotTimeEst] = useState('11:00 AM EST');
  const [assignedTo, setAssignedTo] = useState(selectedSlug === 'cleaning' ? 'Crew #2' : 'Advisor Laura');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const orgCalendarSlots = calendarSlots.filter((s) => s.orgSlug === selectedSlug);

  const handleSwitch = (slug: 'cleaning' | 'real_estate') => {
    const org = organizations.find((o) => o.slug === slug);
    if (!org) return;
    setSelectedSlug(slug);
    setName(org.name);
    setApprovalMode(org.approvalMode);
    setMinJuryScore(org.minJuryScore);
    setBrandGuidelines(org.brandGuidelines);
    setPricingCatalog(org.pricingCatalog);
    setForbiddenTopics(org.forbiddenTopics);
    setKeywordsText(org.sensitiveKeywords.join(', '));
    setAssignedTo(slug === 'cleaning' ? 'Crew #2' : 'Advisor Laura');
    setSavedNotice('');
  };

  const handleSave = async () => {
    setSaving(true);
    setSavedNotice('');
    try {
      await onSaveOrg(selectedSlug, {
        name: name.trim(),
        brandGuidelines: brandGuidelines.trim(),
        pricingCatalog: pricingCatalog.trim(),
        calendarSlots: current.calendarSlots,
        forbiddenTopics: forbiddenTopics.trim(),
        approvalMode,
        minJuryScore,
        sensitiveKeywords: keywordsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setSavedNotice('✓ Saved permanently to Neon PostgreSQL!');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slotTitle.trim() || !slotDate.trim() || !slotTimeEst.trim()) return;
    await onAddCalendarSlot({
      orgSlug: selectedSlug,
      title: slotTitle.trim(),
      slotDate: slotDate.trim(),
      slotTimeEst: slotTimeEst.trim(),
      assignedTo: assignedTo.trim() || 'Assigned Team',
    });
    setSlotTitle('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="ui-backdrop-in fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3"
    >
      <div className="ui-modal-in w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden rounded-2xl bg-[#101828] border border-indigo-500/40 shadow-2xl text-xs">
        {/* Sticky Modal Header */}
        <div className="px-5 py-3.5 bg-[#152035] border-b border-slate-700/80 flex items-center justify-between gap-2 shrink-0">
          <div>
            <h2 id="rules-modal-title" className="font-bold text-sm text-indigo-300 flex items-center gap-2 flex-wrap">
              BUSINESS GUIDELINES, NEON DB CALENDAR & STATUS
              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[10px]">
                DEMO TEST MODE
              </span>
            </h2>
            <p className="text-[11px] text-slate-400">
              Brand Guidelines & EST Calendar are persisted live in Neon PostgreSQL and read by Pam & all 5 AIs.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close Guidelines and Calendar modal"
            onClick={onClose}
            className="btn-press p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 pb-6 space-y-4">
          {/* Honest Cloud & Integration Status Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="rounded-xl bg-[#0b111d] border border-white/[0.08] p-2.5 space-y-1">
              <div className="flex items-center gap-1.5 text-slate-400 font-bold text-[10px]">
                <Database className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" /> NEON POSTGRES
              </div>
              <div className={`font-bold text-[11px] ${status.database === 'neon_connected' ? 'text-emerald-400' : 'text-amber-400'}`}>
                {status.database === 'neon_connected' ? 'Connected (Live DB)' : 'Memory Fallback'}
              </div>
            </div>

            <div className="rounded-xl bg-[#0b111d] border border-white/[0.08] p-2.5 space-y-1">
              <div className="flex items-center gap-1.5 text-slate-400 font-bold text-[10px]">
                <Cpu className="w-3.5 h-3.5 text-purple-400" aria-hidden="true" /> OPENROUTER 5-AI
              </div>
              <div className={`font-bold text-[11px] tabular-nums ${status.aiEngine === 'openrouter_live' ? 'text-emerald-400' : 'text-amber-400'}`}>
                {status.aiEngine === 'openrouter_live'
                  ? `Live (${status.dailyAiCalls}/${status.dailyAiBudget})`
                  : 'Not Connected (Sim)'}
              </div>
            </div>

            <div className="rounded-xl bg-[#0b111d] border border-white/[0.08] p-2.5 space-y-1">
              <div className="flex items-center gap-1.5 text-slate-400 font-bold text-[10px]">
                <Shield className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" /> CLOUD ANTIVIRUS
              </div>
              <div className={`font-bold text-[11px] ${status.virusTotal === 'connected' ? 'text-emerald-400' : 'text-amber-300'}`}>
                {status.virusTotal === 'connected' ? 'Connected (VT v3)' : 'Not Connected (Local Shield)'}
              </div>
            </div>

            <div className="rounded-xl bg-[#0b111d] border border-white/[0.08] p-2.5 space-y-1">
              <div className="flex items-center gap-1.5 text-slate-400 font-bold text-[10px]">
                <Phone className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> TWILIO US SMS
              </div>
              <div className={`font-bold text-[11px] ${status.twilioReady ? 'text-emerald-400' : 'text-amber-300'}`}>
                {status.twilioReady ? 'Connected (Live SMS)' : 'Not Connected (Test Sim)'}
              </div>
            </div>
          </div>

          {/* Live AI Roster */}
          <div className="rounded-xl bg-[#0b111d] border border-white/[0.08] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[10px]">
            <span className="font-bold text-slate-300">LIVE OPENROUTER ROSTER:</span>
            <span className="text-slate-400">
              Pam: <strong className="text-sky-300">{status.activeModels?.support || 'openai/gpt-4o-mini'}</strong> • Jury:{' '}
              <strong className="text-amber-300">{status.activeModels?.claude || 'anthropic/claude-sonnet-4.5'}</strong>,{' '}
              <strong className="text-sky-300">{status.activeModels?.gemini || 'google/gemini-2.5-flash-lite'}</strong>,{' '}
              <strong className="text-emerald-300">{status.activeModels?.gpt || 'openai/gpt-4.1-mini'}</strong>,{' '}
              <strong className="text-purple-300">{status.activeModels?.deepseek || 'deepseek/deepseek-chat'}</strong> •
              Sleeping Manager: <strong className="text-yellow-300">{status.activeModels?.manager || 'openai/gpt-5'}</strong>
            </span>
          </div>

          {/* Business Switcher + Section Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => handleSwitch('cleaning')}
                className={`btn-press px-4 py-1.5 rounded-lg font-bold border ${
                  selectedSlug === 'cleaning'
                    ? 'bg-sky-500/20 text-sky-300 border-sky-500'
                    : 'bg-slate-900 text-slate-400 border-slate-700'
                }`}
              >
                🧹 Cleaning Business
              </button>
              <button
                type="button"
                onClick={() => handleSwitch('real_estate')}
                className={`btn-press px-4 py-1.5 rounded-lg font-bold border ${
                  selectedSlug === 'real_estate'
                    ? 'bg-purple-500/20 text-purple-300 border-purple-500'
                    : 'bg-slate-900 text-slate-400 border-slate-700'
                }`}
              >
                🏢 Real Estate Business
              </button>
            </div>

            <div className="flex gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setActiveTab('guidelines')}
                className={`btn-press px-3 py-1.5 rounded-lg font-bold border flex items-center gap-1.5 ${
                  activeTab === 'guidelines'
                    ? 'bg-indigo-500/25 text-indigo-200 border-indigo-400'
                    : 'bg-slate-900 text-slate-400 border-slate-700'
                }`}
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" /> Brand Guidelines (DB)
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('calendar')}
                className={`btn-press px-3 py-1.5 rounded-lg font-bold border flex items-center gap-1.5 tabular-nums ${
                  activeTab === 'calendar'
                    ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400'
                    : 'bg-slate-900 text-slate-400 border-slate-700'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" aria-hidden="true" /> EST Calendar DB ({orgCalendarSlots.length})
              </button>
            </div>
          </div>

          {activeTab === 'guidelines' ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Business Name</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-[#090e18] border border-slate-700 text-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Approval Mode</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setApprovalMode('baa')}
                      className={`btn-press py-1.5 rounded-lg font-bold border ${
                        approvalMode === 'baa'
                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                          : 'bg-[#090e18] text-slate-300 border-slate-700'
                      }`}
                    >
                      BAA (Approve All)
                    </button>
                    <button
                      type="button"
                      onClick={() => setApprovalMode('auto_pilot')}
                      className={`btn-press py-1.5 rounded-lg font-bold border ${
                        approvalMode === 'auto_pilot'
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                          : 'bg-[#090e18] text-slate-300 border-slate-700'
                      }`}
                    >
                      Auto-Pilot
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-300 mb-1 tabular-nums">
                    Minimum 4-AI Jury Concordance ({minJuryScore}%)
                  </label>
                  <input
                    type="range"
                    min={60}
                    max={95}
                    value={minJuryScore}
                    onChange={(e) => setMinJuryScore(Number(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-300 mb-1">
                    Boss Escalation Keywords (EN &amp; ES, comma-separated)
                  </label>
                  <input
                    type="text"
                    value={keywordsText}
                    onChange={(e) => setKeywordsText(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-[#090e18] border border-slate-700 text-white"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1 gap-2">
                  <label className="font-bold text-slate-300">
                    Extensive Brand Guidelines Playbook (up to 8,000 chars — Neon DB)
                  </label>
                  <span className="text-[10px] text-emerald-400 font-mono tabular-nums shrink-0">
                    {brandGuidelines.length}/8000 • 🟢 Live DB
                  </span>
                </div>
                <textarea
                  rows={5}
                  value={brandGuidelines}
                  onChange={(e) => setBrandGuidelines(e.target.value)}
                  className="w-full p-2.5 rounded-lg bg-[#090e18] border border-slate-700 text-white font-mono text-[11px] leading-relaxed"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Official USD Pricing &amp; Services</label>
                  <textarea
                    rows={3}
                    value={pricingCatalog}
                    onChange={(e) => setPricingCatalog(e.target.value)}
                    className="w-full p-2.5 rounded-lg bg-[#090e18] border border-slate-700 text-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Forbidden Cross-Business Topics</label>
                  <textarea
                    rows={3}
                    value={forbiddenTopics}
                    onChange={(e) => setForbiddenTopics(e.target.value)}
                    className="w-full p-2.5 rounded-lg bg-[#090e18] border border-slate-700 text-white"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl bg-[#0b111d] border border-emerald-500/40 p-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div>
                  <div className="font-bold text-emerald-300">🟢 Neon PostgreSQL Calendar Active</div>
                  <div className="text-slate-400">
                    Pam &amp; the 4-AI Jury automatically read every <strong>AVAILABLE</strong> slot below in real time.
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[10px] font-bold">
                  Google Calendar / Cal.com: Not Connected (DB Mode)
                </span>
              </div>

              <form
                onSubmit={handleCreateSlot}
                className="rounded-xl bg-[#0b111d] border border-white/[0.08] p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
              >
                <div className="sm:col-span-4">
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">APPOINTMENT TITLE</label>
                  <input
                    type="text"
                    enterKeyHint="next"
                    value={slotTitle}
                    onChange={(e) => setSlotTitle(e.target.value)}
                    placeholder={selectedSlug === 'cleaning' ? 'e.g., 2BR Standard Clean' : 'e.g., Brickell Private Showing'}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#070b12] border border-slate-700 text-white text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">DATE (MM/DD/YYYY)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    enterKeyHint="next"
                    value={slotDate}
                    onChange={(e) => setSlotDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#070b12] border border-slate-700 text-white text-xs tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">TIME (EST)</label>
                  <input
                    type="text"
                    enterKeyHint="next"
                    value={slotTimeEst}
                    onChange={(e) => setSlotTimeEst(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#070b12] border border-slate-700 text-white text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">CREW / ADVISOR</label>
                  <input
                    type="text"
                    enterKeyHint="done"
                    value={assignedTo}
                    onChange={(e) => setAssignedTo(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#070b12] border border-slate-700 text-white text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    disabled={!slotTitle.trim()}
                    className="btn-press w-full py-1.5 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-extrabold flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add Slot
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                {orgCalendarSlots.map((slot) => (
                  <div
                    key={slot.id}
                    className={`rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                      slot.status === 'available'
                        ? 'bg-[#121d31] border-emerald-500/40'
                        : 'bg-slate-900/70 border-white/[0.08]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-white flex items-center gap-2 flex-wrap">
                        <span>{slot.title}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                            slot.status === 'available'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {slot.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                        📅 {slot.slotDate} • 🕒 {slot.slotTimeEst} • 👤 {slot.assignedTo}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onToggleCalendarSlot(
                            slot.id,
                            slot.status === 'available' ? 'booked' : 'available',
                            slot.orgSlug
                          )
                        }
                        className="btn-press px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 font-bold text-[11px]"
                      >
                        {slot.status === 'available' ? 'Mark Booked' : 'Re-Open Slot'}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete calendar slot ${slot.title}`}
                        onClick={() => onDeleteCalendarSlot(slot.id, slot.orgSlug)}
                        title="Delete calendar slot"
                        className="btn-press p-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-500/40"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Modal Footer — Save button ALWAYS visible even on 800px height screens! */}
        {activeTab === 'guidelines' && (
          <div className="px-5 py-3 bg-[#152035] border-t border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
            <span className="text-emerald-400 font-bold">{savedNotice}</span>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="action-btn px-5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold flex items-center gap-1.5"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              {saving ? 'Saving…' : 'Save Guidelines to Neon DB'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
