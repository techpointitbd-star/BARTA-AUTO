import { useEffect, useState } from 'react';
import { Copy, Check, Save, AlertCircle, ChevronDown, RotateCcw } from 'lucide-react';
import type { IntegrationReadiness, StoreSettings } from '../types';
import { apiFetch } from '../utils/api';

interface SetupGuideViewProps {
  settings: StoreSettings;
  readiness: IntegrationReadiness;
  onSettingsSaved: (next: StoreSettings) => void;
}

export function SetupGuideView({ settings, readiness, onSettingsSaved }: SetupGuideViewProps) {
  const [form, setForm] = useState<StoreSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [resettingMemory, setResettingMemory] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);

  const settingsDigest = JSON.stringify({
    shopName: settings.shopName,
    deliveryInsideDhaka: settings.deliveryInsideDhaka,
    deliveryOutsideDhaka: settings.deliveryOutsideDhaka,
    deliveryTime: settings.deliveryTime,
    paymentMethods: settings.paymentMethods,
    orderPhone: settings.orderPhone,
    replyTone: settings.replyTone,
    fallbackInstruction: settings.fallbackInstruction,
    autoReplyEnabled: settings.autoReplyEnabled,
    updatedAt: settings.updatedAt || '',
  });

  useEffect(() => {
    if (!isDirty) {
      setForm(settings);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsDigest, isDirty]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const metaWebhookUrl = `${origin}/api/webhooks/meta`;

  function copyValue(key: string, value: string) {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaveMessage(null);
    setSaveError(null);
    try {
      const res = await apiFetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'নীতিমালা সংরক্ষণ করা যায়নি।');
      }
      onSettingsSaved(data as StoreSettings);
      setIsDirty(false);
      setForm(data as StoreSettings);
      setSaveMessage(
        data.memoryReset
          ? 'নতুন নীতিমালা সেভ হয়েছে এবং আগের চ্যাট মেমরি রিসেট করা হয়েছে — এখন থেকে AI শুধুমাত্র এই সর্বশেষ নিয়মটিই অনুসরণ করবে।'
          : 'দোকানের নীতিমালা সংরক্ষণ হয়েছে — পরবর্তী প্রতিটি রিপ্লাইয়ে এই সর্বশেষ নিয়মটি কার্যকর হবে।'
      );
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setSaving(false);
    }
  }

  async function handleResetMemory() {
    setResettingMemory(true);
    setSaveError(null);
    setSaveMessage(null);
    try {
      const res = await apiFetch('/api/ai/reset-memory', { method: 'POST' });
      if (!res.ok) throw new Error('মেমরি রিসেট করা যায়নি।');
      setSaveMessage('আগের সব চ্যাট মেমরি মুছে ফেলা হয়েছে! AI এখন শুধু সর্বশেষ নীতিমালা মেনে উত্তর দেবে।');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setResettingMemory(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Primary: Store Policy & Auto-Reply Rules */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="pb-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              দোকানের তথ্য ও রিপ্লাই নীতিমালা
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              কোনো অফিসিয়াল Meta লিংক ছাড়াই সরাসরি নোটিফিকেশন থেকে যাওয়া প্রতিটি রিপ্লাই এই নিয়ম মেনে
              তৈরি হবে
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.autoReplyEnabled}
              onChange={(e) => {
                setIsDirty(true);
                setForm({ ...form, autoReplyEnabled: e.target.checked });
              }}
              className="h-4 w-4 accent-teal-700 rounded"
            />
            <span>অটো-রিপ্লাই চালু রাখুন</span>
          </label>
        </div>

        <form onSubmit={handleSaveSettings} className="mt-5 space-y-4">
          {saveError && (
            <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{saveError}</span>
            </div>
          )}
          {saveMessage && (
            <div className="p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-800">
              {saveMessage}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">দোকানের নাম</label>
              <input
                type="text"
                value={form.shopName}
                onChange={(e) => {
                  setIsDirty(true);
                  setForm({ ...form, shopName: e.target.value });
                }}
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                ঢাকার ভেতরে ডেলিভারি (৳)
              </label>
              <input
                type="number"
                min="0"
                value={form.deliveryInsideDhaka}
                onChange={(e) => {
                  setIsDirty(true);
                  setForm({ ...form, deliveryInsideDhaka: Number(e.target.value) });
                }}
                className="w-full h-10 px-3 text-sm tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                ঢাকার বাইরে ডেলিভারি (৳)
              </label>
              <input
                type="number"
                min="0"
                value={form.deliveryOutsideDhaka}
                onChange={(e) => {
                  setIsDirty(true);
                  setForm({ ...form, deliveryOutsideDhaka: Number(e.target.value) });
                }}
                className="w-full h-10 px-3 text-sm tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">ডেলিভারি সময়</label>
              <input
                type="text"
                value={form.deliveryTime}
                onChange={(e) => {
                  setIsDirty(true);
                  setForm({ ...form, deliveryTime: e.target.value });
                }}
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                পেমেন্ট পদ্ধতি
              </label>
              <input
                type="text"
                value={form.paymentMethods}
                onChange={(e) => {
                  setIsDirty(true);
                  setForm({ ...form, paymentMethods: e.target.value });
                }}
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                অর্ডার / হটলাইন নম্বর
              </label>
              <input
                type="text"
                value={form.orderPhone}
                onChange={(e) => {
                  setIsDirty(true);
                  setForm({ ...form, orderPhone: e.target.value });
                }}
                className="w-full h-10 px-3 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                কথাবার্তার ধরণ
              </label>
              <select
                value={form.replyTone}
                onChange={(e) => {
                  setIsDirty(true);
                  setForm({
                    ...form,
                    replyTone: e.target.value as StoreSettings['replyTone'],
                  });
                }}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              >
                <option value="friendly">বন্ধুত্বপূর্ণ ও আন্তরিক</option>
                <option value="formal">আনুষ্ঠানিক ও মার্জিত</option>
                <option value="concise">সংক্ষিপ্ত ও সরাসরি</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                অতিরিক্ত নির্দেশনা (যেমন অর্ডার কনফার্মেশন নিয়ম)
              </label>
              <input
                type="text"
                value={form.fallbackInstruction}
                onChange={(e) => {
                  setIsDirty(true);
                  setForm({ ...form, fallbackInstruction: e.target.value });
                }}
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={resettingMemory}
              onClick={handleResetMemory}
              className="h-10 px-4 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {resettingMemory ? 'রিসেট হচ্ছে...' : 'আগের চ্যাট মেমরি রিসেট করুন'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              {saving ? 'সংরক্ষণ হচ্ছে...' : 'নীতিমালা সংরক্ষণ করুন'}
            </button>
          </div>
        </form>
      </section>

      {/* Optional collapsed advanced section so Meta never gets in the way */}
      <details className="bg-white border border-slate-200 rounded-xl p-5 group">
        <summary className="list-none flex items-center justify-between gap-3 cursor-pointer text-sm font-medium text-slate-700">
          <span>ঐচ্ছিক (অ্যাডভান্সড): ভবিষ্যতে অফিসিয়াল API যুক্ত করতে চাইলে</span>
          <ChevronDown className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-4 pt-4 border-t border-slate-200 space-y-3 text-xs text-slate-600">
          <p className="leading-relaxed">
            আপনার সরাসরি ফোন নোটিফিকেশন সিস্টেমের জন্য এগুলো মোটেও লাগবে না। ভবিষ্যতে কখনো অফিসিয়াল
            Webhook সংযোগ করতে চাইলে নিচের ঠিকানাটি ব্যবহার করতে পারবেন।
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 min-w-0 truncate px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-800">
              {metaWebhookUrl}
            </code>
            <button
              type="button"
              onClick={() => copyValue('meta', metaWebhookUrl)}
              className="h-8 px-3 border border-slate-200 rounded-lg font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedKey === 'meta' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-teal-700" />
                  কপি হয়েছে
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  কপি
                </>
              )}
            </button>
          </div>
          <p className="text-slate-500">
            বর্তমান অবস্থা: WhatsApp {readiness.whatsappConfigured ? 'সংযুক্ত' : 'অসংযুক্ত'} ·
            Messenger {readiness.messengerConfigured ? 'সংযুক্ত' : 'অসংযুক্ত'}
          </p>
        </div>
      </details>
    </div>
  );
}
