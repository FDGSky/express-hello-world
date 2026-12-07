import React, { useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Crown,
  MessageSquare,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { CustomerRecord, Organization } from '../../shared/types.js';
import { formatEstDateTime } from '../api.js';

interface CustomerRegistryModalProps {
  activeOrg: Organization;
  customers: CustomerRecord[];
  onClose: () => void;
  onSaveCustomer: (params: {
    orgSlug: 'real_estate' | 'cleaning';
    name: string;
    phone: string;
    language?: string;
    notes?: string;
    status?: 'active' | 'vip' | 'blocked';
  }) => Promise<void>;
  onUpdateStatus: (params: {
    orgSlug: 'real_estate' | 'cleaning';
    phone: string;
    status: 'active' | 'vip' | 'blocked';
    notes?: string;
  }) => Promise<void>;
  onOpenChat: (phone: string) => void;
}

export const CustomerRegistryModal: React.FC<CustomerRegistryModalProps> = ({
  activeOrg,
  customers,
  onClose,
  onSaveCustomer,
  onUpdateStatus,
  onOpenChat,
}) => {
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'vip' | 'blocked'>('all');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [language, setLanguage] = useState('English');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const orgCustomers = customers.filter((c) => c.orgSlug === activeOrg.slug);
  const visible = orgCustomers.filter((c) => {
    if (filterStatus !== 'all' && c.status !== filterStatus) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      c.name.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      c.notes.toLowerCase().includes(q) ||
      c.language.toLowerCase().includes(q)
    );
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    if (!cleanName) {
      setFormError('Enter the client’s name (e.g., Carlos Mendez).');
      return;
    }
    if (cleanPhone.replace(/\D/g, '').length < 7) {
      setFormError('Enter a valid phone number with at least 7 digits (e.g., +1 (786) 555-9012).');
      return;
    }
    setFormError('');
    setSaving(true);
    try {
      await onSaveCustomer({
        orgSlug: activeOrg.slug,
        name: cleanName,
        phone: cleanPhone,
        language,
        notes: notes.trim(),
        status: 'active',
      });
      setName('');
      setPhone('');
      setNotes('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="crm-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="ui-backdrop-in fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3"
    >
      <div className="ui-modal-in w-full max-w-4xl max-h-[88vh] overflow-hidden flex flex-col rounded-2xl bg-[#0f1726] border border-sky-500/40 shadow-2xl text-xs">
        {/* Header */}
        <div className="px-5 py-4 bg-[#152035] border-b border-slate-700/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-500/20 border border-sky-400/40 flex items-center justify-center text-sky-300">
              <Users className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="crm-modal-title" className="font-bold text-sm text-white flex items-center gap-2">
                PAM’S CUSTOMER REGISTRY (NEON CRM)
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px]">
                  🟢 Neon DB Synced
                </span>
              </h2>
              <p className="text-[11px] text-slate-400">
                {activeOrg.name} • Manage clients, custom phone numbers, languages, VIP status &amp; security blocks.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close Customer Registry modal"
            onClick={onClose}
            className="btn-press p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Add Custom Phone Number Form */}
        <form
          onSubmit={handleAdd}
          noValidate
          className="px-5 py-3 bg-[#0c1320] border-b border-slate-800 space-y-2"
        >
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
            <div className="sm:col-span-3">
              <label className="block text-[10px] font-bold text-slate-400 mb-1">CLIENT NAME</label>
              <input
                type="text"
                autoComplete="name"
                enterKeyHint="next"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (formError) setFormError('');
                }}
                placeholder="e.g., Carlos Mendez"
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#080d16] border border-slate-700 text-white text-xs focus:outline-none focus:border-sky-500"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[10px] font-bold text-slate-400 mb-1">CUSTOM PHONE NUMBER</label>
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                enterKeyHint="next"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (formError) setFormError('');
                }}
                placeholder="+1 (786) 555-9012"
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#080d16] border border-slate-700 text-white text-xs focus:outline-none focus:border-sky-500"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[10px] font-bold text-slate-400 mb-1">LANGUAGE</label>
              <select
                aria-label="Customer language"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full px-2 py-1.5 rounded-lg bg-[#080d16] border border-slate-700 text-white text-xs"
              >
                <option value="English">English</option>
                <option value="Español">Español</option>
                <option value="Bilingual">Bilingual</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[10px] font-bold text-slate-400 mb-1">NOTES</label>
              <input
                type="text"
                enterKeyHint="done"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional CRM note..."
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#080d16] border border-slate-700 text-white text-xs focus:outline-none focus:border-sky-500"
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={saving}
                className="btn-press w-full py-1.5 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-extrabold flex items-center justify-center gap-1"
              >
                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" /> {saving ? 'Saving…' : 'Add'}
              </button>
            </div>
          </div>
          {formError && (
            <p role="alert" className="text-[11px] text-rose-300 font-semibold">
              {formError}
            </p>
          )}
        </form>

        {/* Search + Filter */}
        <div className="px-4 sm:px-5 py-2.5 bg-[#0f1726] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="search"
              inputMode="search"
              enterKeyHint="search"
              aria-label="Search customers by name, phone, language, or note"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, language, or note..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#080d16] border border-slate-700 text-white text-xs focus:outline-none focus:border-sky-500"
            />
          </div>
          <div className="flex gap-1.5 flex-wrap">
            {(['all', 'active', 'vip', 'blocked'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilterStatus(st)}
                className={`btn-press px-2.5 py-1 rounded-lg font-bold capitalize border text-[11px] tabular-nums ${
                  filterStatus === st
                    ? 'bg-sky-500/20 text-sky-300 border-sky-400/60'
                    : 'bg-slate-900 text-slate-400 border-slate-700'
                }`}
              >
                {st} ({st === 'all' ? orgCustomers.length : orgCustomers.filter((c) => c.status === st).length})
              </button>
            ))}
          </div>
        </div>

        {/* Customer Cards (375px-friendly stacked layout) */}
        <div className="flex-1 overflow-y-auto p-4 pb-5 space-y-2">
          {visible.length === 0 ? (
            <div className="text-center py-10 space-y-2.5 text-slate-400">
              <div className="font-bold text-slate-200">
                {search.trim()
                  ? `No clients matching “${search.trim()}”`
                  : `No ${filterStatus === 'all' ? '' : `${filterStatus} `}clients yet`}
              </div>
              <p className="text-[11px]">
                {search.trim() || filterStatus !== 'all'
                  ? 'Reset your search or status filter to view all registered customers.'
                  : 'Add a custom client phone number above to start a bilingual SMS thread.'}
              </p>
              {(search.trim() || filterStatus !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setFilterStatus('all');
                  }}
                  className="btn-press px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/50 text-sky-300 font-bold text-[11px]"
                >
                  Clear Search &amp; Show All ({orgCustomers.length})
                </button>
              )}
            </div>
          ) : (
            visible.map((c) => (
              <div
                key={c.id}
                className={`rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                  c.status === 'blocked'
                    ? 'bg-rose-950/25 border-rose-500/40'
                    : c.status === 'vip'
                      ? 'bg-amber-950/25 border-amber-400/40'
                      : 'bg-[#131d31] border-white/[0.08]'
                }`}
              >
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-white">{c.name}</span>
                    <span className="font-mono text-[11px] text-sky-300 tabular-nums">{c.phone}</span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300 font-semibold">
                      🌐 {c.language}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                        c.status === 'blocked'
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                          : c.status === 'vip'
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-400/50'
                            : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      }`}
                    >
                      {c.status === 'vip' ? '💎 VIP' : c.status === 'blocked' ? '🚫 BLOCKED' : 'ACTIVE'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {c.notes || 'No notes recorded yet.'} •{' '}
                    <span className="text-slate-500 tabular-nums">
                      {c.messageCount} SMS • Last seen {formatEstDateTime(c.lastSeenAt)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChat(c.phone);
                      onClose();
                    }}
                    className="btn-press px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/40 text-sky-300 font-bold text-[11px] flex items-center gap-1"
                  >
                    <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" /> Chat
                  </button>
                  {c.status !== 'vip' && c.status !== 'blocked' && (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus({ orgSlug: c.orgSlug, phone: c.phone, status: 'vip' })}
                      className="btn-press px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/30 border border-amber-400/40 text-amber-300 font-bold text-[11px] flex items-center gap-1"
                    >
                      <Crown className="w-3.5 h-3.5" aria-hidden="true" /> Mark VIP
                    </button>
                  )}
                  {c.status === 'blocked' ? (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus({ orgSlug: c.orgSlug, phone: c.phone, status: 'active' })}
                      className="btn-press px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-500/40 text-emerald-300 font-bold text-[11px] flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Unblock
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus({ orgSlug: c.orgSlug, phone: c.phone, status: 'blocked' })}
                      className="btn-press px-2.5 py-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-900/80 border border-rose-500/40 text-rose-300 font-bold text-[11px] flex items-center gap-1"
                    >
                      <Ban className="w-3.5 h-3.5" aria-hidden="true" /> Block
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
