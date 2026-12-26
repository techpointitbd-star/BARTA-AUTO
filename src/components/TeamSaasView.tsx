import { useEffect, useState } from 'react';
import {
  Users,
  Building2,
  Zap,
  Cpu,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Save,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
} from 'lucide-react';
import type {
  AiProviderId,
  AiProviderStatus,
  QuickReplyRule,
  ReplyStats,
  StoreSettings,
  TeamMember,
  UserRole,
  WorkspaceSummary,
} from '../types';
import { apiFetch } from '../utils/api';

interface TeamSaasViewProps {
  settings: StoreSettings;
  teamMembers: TeamMember[];
  workspaces: WorkspaceSummary[];
  aiProviders: AiProviderStatus[];
  replyStats: ReplyStats;
  currentRole: UserRole;
  onSettingsSaved: (next: StoreSettings) => void;
  onTeamMembersChange: (next: TeamMember[]) => void;
  onWorkspacesChange: (next: WorkspaceSummary[]) => void;
}

const ROLE_LABELS: Record<UserRole, string> = {
  owner: 'মূল মালিক (Owner)',
  admin: 'অ্যাডমিন',
  moderator: 'মডারেটর',
  staff: 'স্টাফ',
};

const ROLE_BADGE_CLASSES: Record<UserRole, string> = {
  owner: 'bg-slate-900 text-white border-slate-900',
  admin: 'bg-teal-50 text-teal-800 border-teal-200',
  moderator: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  staff: 'bg-slate-100 text-slate-700 border-slate-200',
};

const DEFAULT_PROVIDER_ORDER: AiProviderId[] = [
  'gemini',
  'openrouter',
  'groq',
  'openai',
  'deepseek',
];

export function TeamSaasView({
  settings,
  teamMembers,
  workspaces,
  aiProviders,
  replyStats,
  currentRole,
  onSettingsSaved,
  onTeamMembersChange,
  onWorkspacesChange,
}: TeamSaasViewProps) {
  // Team state
  const [memberEmail, setMemberEmail] = useState('');
  const [memberName, setMemberName] = useState('');
  const [memberRole, setMemberRole] = useState<UserRole>('moderator');
  const [teamBusy, setTeamBusy] = useState(false);
  const [teamNotice, setTeamNotice] = useState<string | null>(null);
  const [teamError, setTeamError] = useState<string | null>(null);

  // SaaS workspace state
  const [wsName, setWsName] = useState('');
  const [wsOwnerEmail, setWsOwnerEmail] = useState('');
  const [wsBusy, setWsBusy] = useState(false);
  const [wsNotice, setWsNotice] = useState<string | null>(null);
  const [wsError, setWsError] = useState<string | null>(null);

  // Zero-token FAQ + AI order state
  const [zeroTokenEnabled, setZeroTokenEnabled] = useState(settings.zeroTokenEnabled !== false);
  const [quickReplies, setQuickReplies] = useState<QuickReplyRule[]>(settings.quickReplies || []);
  const [providerOrder, setProviderOrder] = useState<AiProviderId[]>(
    settings.preferredAiOrder && settings.preferredAiOrder.length > 0
      ? settings.preferredAiOrder
      : DEFAULT_PROVIDER_ORDER
  );
  const [newKeywords, setNewKeywords] = useState('');
  const [newReply, setNewReply] = useState('');
  const [savingAi, setSavingAi] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    setZeroTokenEnabled(settings.zeroTokenEnabled !== false);
    setQuickReplies(Array.isArray(settings.quickReplies) ? settings.quickReplies : []);
    if (Array.isArray(settings.preferredAiOrder) && settings.preferredAiOrder.length > 0) {
      setProviderOrder(settings.preferredAiOrder);
    }
  }, [settings]);

  const canManage = currentRole === 'owner' || currentRole === 'admin';

  const totalReplies =
    (replyStats.localRepliesCount || 0) +
    (replyStats.aiRepliesCount || 0) +
    (replyStats.fallbackRepliesCount || 0);
  const savedPercent =
    totalReplies > 0 ? Math.round(((replyStats.localRepliesCount || 0) / totalReplies) * 100) : 0;

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    if (!memberEmail.trim()) return;
    setTeamBusy(true);
    setTeamNotice(null);
    setTeamError(null);
    try {
      const res = await apiFetch('/api/team', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: memberEmail.trim(),
          displayName: memberName.trim(),
          role: memberRole,
          active: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'টিম মেম্বার যোগ করা যায়নি।');
      }
      onTeamMembersChange(data.teamMembers || []);
      setMemberEmail('');
      setMemberName('');
      setTeamNotice('টিম মেম্বার সফলভাবে যুক্ত/আপডেট হয়েছে। এখন তিনি Google দিয়ে লগইন করলেই কাজ করতে পারবেন।');
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setTeamBusy(false);
    }
  }

  async function handleDeleteMember(email: string) {
    setTeamBusy(true);
    setTeamNotice(null);
    setTeamError(null);
    try {
      const res = await apiFetch(`/api/team/${encodeURIComponent(email)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'মুছে ফেলা যায়নি।');
      }
      onTeamMembersChange(data.teamMembers || []);
      setTeamNotice('সদস্যের অ্যাক্সেস সরিয়ে দেওয়া হয়েছে।');
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setTeamBusy(false);
    }
  }

  async function handleCreateWorkspace(e: React.FormEvent) {
    e.preventDefault();
    if (!wsName.trim() || !wsOwnerEmail.trim()) return;
    setWsBusy(true);
    setWsNotice(null);
    setWsError(null);
    try {
      const res = await apiFetch('/api/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: wsName.trim(),
          ownerEmail: wsOwnerEmail.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'নতুন SaaS শপ তৈরি করা যায়নি।');
      }
      onWorkspacesChange(data.workspaces || []);
      setWsName('');
      setWsOwnerEmail('');
      setWsNotice(`নতুন কাস্টমার শপ "${data.workspace?.name}" সফলভাবে নিবন্ধিত হয়েছে।`);
    } catch (err) {
      setWsError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setWsBusy(false);
    }
  }

  function handleAddQuickReply() {
    const kw = newKeywords.trim();
    const rp = newReply.trim();
    if (!kw || !rp) {
      setAiError('কী-ওয়ার্ড এবং উত্তর দুটোই লিখুন।');
      return;
    }
    setAiError(null);
    const rule: QuickReplyRule = {
      id: `qr-${Date.now()}`,
      keywords: kw,
      reply: rp,
      enabled: true,
    };
    setQuickReplies((prev) => [rule, ...prev]);
    setNewKeywords('');
    setNewReply('');
  }

  function handleToggleQuickReply(id: string) {
    setQuickReplies((prev) =>
      prev.map((rule) => (rule.id === id ? { ...rule, enabled: !rule.enabled } : rule))
    );
  }

  function handleRemoveQuickReply(id: string) {
    setQuickReplies((prev) => prev.filter((rule) => rule.id !== id));
  }

  function moveProvider(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= providerOrder.length) return;
    const next = [...providerOrder];
    const tmp = next[index];
    next[index] = next[target];
    next[target] = tmp;
    setProviderOrder(next);
  }

  async function handleSaveAiAndFaq() {
    setSavingAi(true);
    setAiNotice(null);
    setAiError(null);
    try {
      const payload: StoreSettings = {
        ...settings,
        zeroTokenEnabled,
        quickReplies,
        preferredAiOrder: providerOrder,
      };
      const res = await apiFetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'সেটিংস সংরক্ষণ করা যায়নি।');
      }
      onSettingsSaved(data as StoreSettings);
      setAiNotice('জিরো-টোকেন FAQ ও AI ব্যাকআপ অগ্রাধিকার সফলভাবে সেভ হয়েছে!');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setSavingAi(false);
    }
  }

  const providerMap = new Map(aiProviders.map((p) => [p.id, p]));
  const orderedProviderIds: AiProviderId[] = [
    ...providerOrder,
    ...DEFAULT_PROVIDER_ORDER.filter((id) => !providerOrder.includes(id)),
  ];

  return (
    <div className="space-y-6">
      {/* KPI Strip: AI Quota Saver + Team */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-gradient-to-br from-slate-900 to-teal-900 text-white rounded-xl p-4 shadow-xs">
          <p className="text-xs text-teal-100/90">টোকেন সাশ্রয়ের হার</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{savedPercent}%</p>
          <p className="mt-1 text-[11px] text-teal-100/80">
            ০ টোকেনে উত্তর: {replyStats.localRepliesCount || 0} টি
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">AI দিয়ে রিপ্লাই</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
            {replyStats.aiRepliesCount || 0}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 truncate">
            সর্বশেষ: {replyStats.lastProvider || 'এখনো হয়নি'}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">ব্যাকআপ মোডে উত্তর</p>
          <p className="mt-1 text-2xl font-bold text-indigo-700 tabular-nums">
            {replyStats.fallbackRepliesCount || 0}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">মূল কোটা শেষ হলে স্বয়ংক্রিয়</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">টিম সদস্য / SaaS শপ</p>
          <p className="mt-1 text-2xl font-bold text-teal-700 tabular-nums">
            {teamMembers.length} / {workspaces.length}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">সুরক্ষিত Google লগইন</p>
        </div>
      </section>

      {/* Card 1: Zero-Token Smart FAQ + Auto-Reply Saver */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Zap className="h-4.5 w-4.5 text-amber-600" />
              জিরো-টোকেন স্মার্ট রিপ্লাই ও কাস্টম FAQ
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              পণ্যের লিস্ট, দাম, ডেলিভারি চার্জ, পেমেন্ট ও সাধারণ প্রশ্ন AI ছাড়াই (০ টোকেন) সাথে সাথে উত্তর দেবে।
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg">
            <input
              type="checkbox"
              checked={zeroTokenEnabled}
              onChange={(e) => setZeroTokenEnabled(e.target.checked)}
              className="h-4 w-4 accent-teal-700"
            />
            <span>জিরো-টোকেন মোড চালু</span>
          </label>
        </div>

        {/* Add quick reply form */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <input
            type="text"
            value={newKeywords}
            onChange={(e) => setNewKeywords(e.target.value)}
            placeholder="কী-ওয়ার্ড (কমা দিয়ে, যেমন: লোকেশন, দোকান কোথায়, ঠিকানা)"
            className="md:col-span-4 h-10 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          <input
            type="text"
            value={newReply}
            onChange={(e) => setNewReply(e.target.value)}
            placeholder="সরাসরি উত্তর (যেমন: আমাদের শোরুম মিরপুর ১০, ঢাকা — প্রতিদিন সকাল ১০টা–রাত ৯টা খোলা।)"
            className="md:col-span-6 h-10 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          <button
            type="button"
            onClick={handleAddQuickReply}
            className="md:col-span-2 h-10 px-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            FAQ যোগ
          </button>
        </div>

        {quickReplies.length === 0 ? (
          <p className="text-xs text-slate-500 py-3">
            এখনো কোনো কাস্টম FAQ যোগ করা হয়নি। পণ্যের নাম, দাম, ডেলিভারি চার্জ ও সালামের উত্তর আগে থেকেই জিরো-টোকেনে চালু আছে।
          </p>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {quickReplies.map((rule) => (
              <div
                key={rule.id}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/40"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-900">
                    শব্দ: <span className="text-teal-800">{rule.keywords}</span>
                  </p>
                  <p className="text-xs text-slate-600 whitespace-pre-line">{rule.reply}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleQuickReply(rule.id)}
                    className={`h-8 px-2.5 text-[11px] font-medium rounded-md border cursor-pointer ${
                      rule.enabled
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-slate-100 text-slate-500 border-slate-200'
                    }`}
                  >
                    {rule.enabled ? 'চালু' : 'বন্ধ'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveQuickReply(rule.id)}
                    className="h-8 w-8 inline-flex items-center justify-center text-slate-400 hover:text-red-600 border border-slate-200 rounded-md cursor-pointer"
                    aria-label="FAQ মুছুন"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Card 2: Multi-Provider AI Failover Chain (NO API key inputs — server-side env only!) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="border-b border-slate-200 pb-4">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Cpu className="h-4.5 w-4.5 text-teal-700" />
            মাল্টি-প্রোভাইডার AI ব্যাকআপ অগ্রাধিকার
          </h2>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            একটি AI প্রোভাইডারের কোটা শেষ হলে বা সমস্যা হলে সিস্টেম স্বয়ংক্রিয়ভাবে নিচের ক্রম অনুযায়ী পরেরটিতে চলে যাবে। নিরাপত্তার জন্য সব API কী শুধুমাত্র সার্ভারের এনভায়রনমেন্ট সেটিংসে রাখা হয়।
          </p>
        </div>

        <div className="space-y-2">
          {orderedProviderIds.map((id, idx) => {
            const info = providerMap.get(id);
            const configured = Boolean(info?.configured);
            return (
              <div
                key={id}
                className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="h-7 w-7 rounded-lg bg-slate-900 text-white text-xs font-bold inline-flex items-center justify-center shrink-0 tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {info?.label || id}
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono truncate">
                      {info?.model || 'default'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`px-2 py-0.5 text-[11px] font-medium rounded-md border ${
                      configured
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-slate-100 text-slate-500 border-slate-200'
                    }`}
                  >
                    {configured ? 'সার্ভারে যুক্ত আছে' : 'সার্ভারে যুক্ত নেই'}
                  </span>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveProvider(idx, -1)}
                    className="h-8 w-8 inline-flex items-center justify-center border border-slate-200 rounded-md bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    aria-label="উপরে নিন"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === orderedProviderIds.length - 1}
                    onClick={() => moveProvider(idx, 1)}
                    className="h-8 w-8 inline-flex items-center justify-center border border-slate-200 rounded-md bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    aria-label="নিচে নিন"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {aiError && (
          <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{aiError}</span>
          </div>
        )}
        {aiNotice && (
          <div className="flex items-start gap-2 p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{aiNotice}</span>
          </div>
        )}

        <div className="flex justify-end pt-1">
          <button
            type="button"
            disabled={savingAi || !canManage}
            onClick={handleSaveAiAndFaq}
            className="h-10 px-5 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs font-medium rounded-lg inline-flex items-center gap-2 cursor-pointer"
          >
            <Save className="h-4 w-4" />
            {savingAi ? 'সেভ হচ্ছে...' : 'FAQ ও ব্যাকআপ ক্রম সেভ করুন'}
          </button>
        </div>
      </section>

      {/* Card 3: Team & Role Management (Shared Cloud Shop) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="border-b border-slate-200 pb-4">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Users className="h-4.5 w-4.5 text-indigo-700" />
            টিম ও রোল ম্যানেজমেন্ট (একই দোকানে সবার সিঙ্কড কাজ)
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            এখানে মডারেটর বা স্টাফের Google ইমেইল যুক্ত করলে তারা আলাদা ডিভাইস থেকে লগইন করে একই অর্ডার ও ক্যানসেল অনুরোধ পরিচালনা করতে পারবেন।
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[11px] bg-slate-50 border border-slate-200 rounded-lg p-3 text-slate-600">
          <div>
            <strong className="text-slate-900">অ্যাডমিন:</strong> সবকিছু পরিবর্তন, টিম ও SaaS শপ পরিচালনা।
          </div>
          <div>
            <strong className="text-slate-900">মডারেটর:</strong> অর্ডার, ক্যানসেল অনুরোধ, দামাদামি ফলো-আপ, সিমুলেটর।
          </div>
          <div>
            <strong className="text-slate-900">স্টাফ:</strong> শুধু অর্ডার ও ফলো-আপ আপডেট এবং লগ দেখা।
          </div>
        </div>

        <form onSubmit={handleAddMember} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <input
            type="email"
            required
            value={memberEmail}
            onChange={(e) => setMemberEmail(e.target.value)}
            placeholder="টিম মেম্বারের Google ইমেইল"
            className="sm:col-span-4 h-10 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          <input
            type="text"
            value={memberName}
            onChange={(e) => setMemberName(e.target.value)}
            placeholder="নাম (ঐচ্ছিক)"
            className="sm:col-span-3 h-10 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          <select
            value={memberRole}
            onChange={(e) => setMemberRole(e.target.value as UserRole)}
            className="sm:col-span-3 h-10 px-3 text-xs border border-slate-200 rounded-lg bg-white"
          >
            <option value="moderator">মডারেটর</option>
            <option value="staff">স্টাফ</option>
            <option value="admin">অ্যাডমিন</option>
          </select>
          <button
            type="submit"
            disabled={teamBusy || !canManage}
            className="sm:col-span-2 h-10 px-3 bg-indigo-700 hover:bg-indigo-800 disabled:bg-slate-300 text-white text-xs font-medium rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            যুক্ত করুন
          </button>
        </form>

        {teamError && (
          <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{teamError}</span>
          </div>
        )}
        {teamNotice && (
          <div className="flex items-start gap-2 p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{teamNotice}</span>
          </div>
        )}

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
          {teamMembers.map((m) => (
            <div
              key={m.email}
              className="p-3.5 flex flex-wrap items-center justify-between gap-3 bg-white"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 truncate flex items-center gap-2">
                  {m.displayName || m.email}
                  {m.role === 'owner' && (
                    <ShieldCheck className="h-4 w-4 text-teal-700 shrink-0" />
                  )}
                </p>
                <p className="text-xs text-slate-500 font-mono truncate">{m.email}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`px-2.5 py-0.5 text-[11px] font-medium border rounded-md ${ROLE_BADGE_CLASSES[m.role]}`}
                >
                  {ROLE_LABELS[m.role]}
                </span>
                {m.role !== 'owner' && canManage && (
                  <button
                    type="button"
                    disabled={teamBusy}
                    onClick={() => handleDeleteMember(m.email)}
                    className="h-8 w-8 inline-flex items-center justify-center text-slate-400 hover:text-red-600 border border-slate-200 rounded-md cursor-pointer"
                    aria-label="সদস্য সরান"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Card 4: SaaS Multi-Tenant Customer Shops */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="border-b border-slate-200 pb-4">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Building2 className="h-4.5 w-4.5 text-teal-700" />
            SaaS কাস্টমার শপ রেজিস্ট্রি
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            ভবিষ্যতে অন্য ব্যবসায়ীদের কাছে এই সেবা বিক্রি করলে তাদের আলাদা শপ ও মালিকের ইমেইল এখানে নিবন্ধন করতে পারবেন।
          </p>
        </div>

        <form onSubmit={handleCreateWorkspace} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <input
            type="text"
            required
            value={wsName}
            onChange={(e) => setWsName(e.target.value)}
            placeholder="নতুন দোকানের নাম"
            className="sm:col-span-5 h-10 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          <input
            type="email"
            required
            value={wsOwnerEmail}
            onChange={(e) => setWsOwnerEmail(e.target.value)}
            placeholder="দোকান মালিকের Google ইমেইল"
            className="sm:col-span-5 h-10 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          <button
            type="submit"
            disabled={wsBusy || !canManage}
            className="sm:col-span-2 h-10 px-3 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs font-medium rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            শপ তৈরি
          </button>
        </form>

        {wsError && (
          <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{wsError}</span>
          </div>
        )}
        {wsNotice && (
          <div className="flex items-start gap-2 p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{wsNotice}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {workspaces.map((ws) => (
            <div
              key={ws.id}
              className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-slate-900 truncate">{ws.name}</p>
                <span className="px-2 py-0.5 text-[10px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-md shrink-0">
                  {ws.active ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                </span>
              </div>
              <p className="text-xs text-slate-600 font-mono truncate">{ws.ownerEmail}</p>
              <p className="text-[11px] text-slate-400 font-mono">আইডি: {ws.id}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
