import { useEffect, useState } from 'react';
import {
  Cloud,
  Check,
  Copy,
  RefreshCw,
  Trash2,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { MetaCloudStatusPayload } from '../types';
import { apiFetch } from '../utils/api';

export function MetaCloudCard() {
  const [status, setStatus] = useState<MetaCloudStatusPayload | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [manualPageId, setManualPageId] = useState('');
  const [manualPageName, setManualPageName] = useState('');
  const [showManualPageFields, setShowManualPageFields] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [busyPageId, setBusyPageId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showWebhookDetails, setShowWebhookDetails] = useState(false);
  const [showWaSetup, setShowWaSetup] = useState(false);
  const [waPhoneId, setWaPhoneId] = useState('');
  const [waToken, setWaToken] = useState('');
  const [savingWa, setSavingWa] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const callbackUrl = status ? `${origin}${status.webhookPath}` : `${origin}/api/webhooks/meta`;

  async function loadStatus() {
    try {
      const res = await apiFetch('/api/meta-cloud/status');
      if (!res.ok) return;
      const data = (await res.json()) as MetaCloudStatusPayload;
      setStatus(data);
      if (data.pages.length === 0 || (!data.lastVerifyAt && !data.lastWebhookAt)) {
        setShowWebhookDetails(true);
      }
    } catch {
      // ignore transient load failure
    }
  }

  useEffect(() => {
    loadStatus();
  }, []);

  function copyValue(key: string, value: string) {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  }

  async function handleConnectToken(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = tokenInput.trim();
    if (!trimmed || connecting) return;
    setConnecting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/meta-cloud/connect-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: trimmed,
          pageId: manualPageId.trim() || undefined,
          pageName: manualPageName.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data?.needsManualPageId) {
          setShowManualPageFields(true);
        }
        throw new Error(data?.error || 'টোকেন সংযুক্ত করা যায়নি।');
      }
      setStatus(data.status as MetaCloudStatusPayload);
      setTokenInput('');
      setManualPageId('');
      setManualPageName('');
      setShowManualPageFields(false);
      setNotice(
        data.subscribedCount > 0
          ? `সফল! ${data.connectedCount}টি পেইজ যুক্ত হয়েছে (${data.subscribedCount}টি অটো-সাবস্ক্রাইব সম্পন্ন)। এখন ফোন লক বা বন্ধ থাকলেও ২৪/৭ রিপ্লাই যাবে।`
          : `সফল! ${data.connectedCount}টি পেইজ যুক্ত হয়েছে। এখন শুধু Meta App Dashboard → Messenger → Webhooks-এ নিচের Callback URL ও Verify Token বসিয়ে messages চালু করে দিন।`
      );
      if (data.subscribedCount < data.connectedCount) {
        setShowWebhookDetails(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'সংযোগে সমস্যা হয়েছে।');
    } finally {
      setConnecting(false);
    }
  }

  async function handleTogglePage(pageId: string, enabled: boolean) {
    setBusyPageId(pageId);
    setError(null);
    try {
      const res = await apiFetch(`/api/meta-cloud/pages/${encodeURIComponent(pageId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      if (res.ok) {
        setStatus((await res.json()) as MetaCloudStatusPayload);
      }
    } finally {
      setBusyPageId(null);
    }
  }

  async function handleResubscribe(pageId: string) {
    setBusyPageId(pageId);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/meta-cloud/pages/${encodeURIComponent(pageId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resubscribe: true }),
      });
      if (res.ok) {
        const data = (await res.json()) as MetaCloudStatusPayload & { syncNote?: string };
        setStatus(data);
        setNotice(data.syncNote || 'ওয়েবহুক অটো-সাবস্ক্রিপশন পুনরায় যাচাই করা হয়েছে।');
      }
    } finally {
      setBusyPageId(null);
    }
  }

  async function handleDeletePage(pageId: string) {
    setBusyPageId(pageId);
    setError(null);
    try {
      const res = await apiFetch(`/api/meta-cloud/pages/${encodeURIComponent(pageId)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setStatus((await res.json()) as MetaCloudStatusPayload);
      }
    } finally {
      setBusyPageId(null);
    }
  }

  async function handleRotateVerifyToken() {
    setError(null);
    const res = await apiFetch('/api/meta-cloud/rotate-verify-token', { method: 'POST' });
    if (res.ok) {
      setStatus((await res.json()) as MetaCloudStatusPayload);
      setNotice('নতুন Verify Token তৈরি হয়েছে।');
    }
  }

  async function handleConnectWhatsapp(e: React.FormEvent) {
    e.preventDefault();
    const cleanPhoneId = waPhoneId.replace(/\D/g, '').trim();
    const cleanToken = waToken.trim();
    if (!cleanPhoneId || !cleanToken || savingWa) return;
    setSavingWa(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/meta-cloud/whatsapp-connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumberId: cleanPhoneId, accessToken: cleanToken }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'WhatsApp Cloud সংযুক্ত করা যায়নি।');
      }
      setStatus(data.status as MetaCloudStatusPayload);
      setWaPhoneId('');
      setWaToken('');
      setShowWebhookDetails(true);
      setNotice('সফল! WhatsApp Business Cloud API সংযুক্ত হয়েছে — এখন ছবি ও ভয়েস নোট অটো-পড়ে পণ্যের ছবিসহ উত্তর যাবে।');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'WhatsApp সংযোগে সমস্যা হয়েছে।');
    } finally {
      setSavingWa(false);
    }
  }

  async function handleDisconnectWhatsapp() {
    if (savingWa) return;
    setSavingWa(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/meta-cloud/whatsapp-connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clear: true }),
      });
      const data = await res.json();
      if (res.ok && data?.status) {
        setStatus(data.status as MetaCloudStatusPayload);
        setNotice('ড্যাশবোর্ড থেকে WhatsApp Cloud সংযোগ সরানো হয়েছে।');
      }
    } finally {
      setSavingWa(false);
    }
  }

  const activeCloudCount = status?.pages.filter((p) => p.enabled && p.subscribed).length ?? 0;

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1 max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-teal-700">
            <Cloud className="h-4 w-4" />
            <span>সর্বাধুনিক ২৪/৭ ক্লাউড অটো-রিপ্লাই (ফোন লক ছাড়াই)</span>
          </div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900">
            Meta Business Suite / Facebook পেইজ অটো-কানেক্ট
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            অফিসিয়াল <strong>Meta Access Token</strong> বা <strong>WhatsApp Business Cloud API</strong> যুক্ত করলে
            <strong> ফোন লক বা বন্ধ থাকলেও</strong> ২৪ ঘণ্টা সার্ভার থেকে অটো-রিপ্লাই চলবে—কাস্টমারের পাঠানো{' '}
            <strong>ছবি ও বাংলা ভয়েস নোট অটো পড়ে</strong> প্রোডাক্টের ছবিসহ উত্তর ও অর্ডার তৈরি হবে।
          </p>
        </div>

        <div className="text-right shrink-0">
          <p className="text-[11px] text-slate-500">ক্লাউড সংযুক্ত পেইজ</p>
          <p className="text-xl font-bold text-slate-900 tabular-nums">{activeCloudCount}টি</p>
        </div>
      </div>

      {/* Clear 4-step guide (no Business Verification needed for own pages) */}
      <div className="p-4 bg-teal-50/70 border border-teal-200/80 rounded-lg space-y-2.5 text-xs text-slate-700">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold text-teal-900">
            নিজের পেইজের জন্য Token নেওয়ার ৪ ধাপ (Business Verification ছাড়াই!)
          </p>
          <a
            href="https://developers.facebook.com/apps"
            target="_blank"
            rel="noopener noreferrer"
            className="text-teal-800 font-semibold underline hover:text-teal-950"
          >
            Meta Developers খুলুন
          </a>
        </div>
        <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
          <li>
            <strong>My Apps</strong> থেকে আপনার আগে তৈরি করা অ্যাপটি খুলুন (<strong>Development Mode</strong>-এ থাকলেও নিজের পেইজে কাজ করবে)।
          </li>
          <li>
            বাম মেনু থেকে <strong>Messenger → API Setup</strong> (বা <strong>Messenger Settings</strong>)-এ যান।
          </li>
          <li>
            <strong>Access Tokens</strong> অংশে <strong>Add or Remove Pages</strong> দিয়ে আপনার পেইজ সিলেক্ট করে <strong>Generate Token</strong> চাপুন এবং <code>EAA...</code> টোকেনটি কপি করুন।
          </li>
          <li>
            নিচের বক্সে টোকেন পেস্ট করে <strong>পেইজ অটো-কানেক্ট ও সাবস্ক্রাইব</strong> চাপুন এবং নিচের Callback URL ও Verify Token Meta-এর <strong>Webhooks</strong> অংশে বসিয়ে <strong>messages</strong> চালু করুন।
          </li>
        </ol>
      </div>

      {/* Single-input 1-click auto-connect form */}
      <form onSubmit={handleConnectToken} className="space-y-2.5">
        <label htmlFor="meta-cloud-token" className="block text-xs font-medium text-slate-700">
          Meta Page বা User Access Token দিন (একাধিক পেইজ একসাথে অটো-যুক্ত হবে)
        </label>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            id="meta-cloud-token"
            type="password"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="EAA..."
            autoComplete="off"
            className="flex-1 min-w-0 h-10 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          <button
            type="submit"
            disabled={connecting || !tokenInput.trim()}
            className="h-10 px-5 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            {connecting ? 'অটো-কানেক্ট হচ্ছে...' : 'পেইজ অটো-কানেক্ট ও সাবস্ক্রাইব'}
          </button>
        </div>

        {showManualPageFields ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <div className="space-y-1">
              <label htmlFor="meta-manual-page-id" className="block text-[11px] font-medium text-slate-700">
                Page ID (Meta → Messenger → Access Tokens-এ পেইজের নামের নিচেই থাকে)
              </label>
              <input
                id="meta-manual-page-id"
                type="text"
                inputMode="numeric"
                value={manualPageId}
                onChange={(e) => setManualPageId(e.target.value)}
                placeholder="যেমন: 102938475612345"
                className="w-full h-9 px-3 text-xs font-mono border border-amber-300 bg-amber-50/40 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="meta-manual-page-name" className="block text-[11px] font-medium text-slate-700">
                পেইজের নাম (ঐচ্ছিক)
              </label>
              <input
                id="meta-manual-page-name"
                type="text"
                value={manualPageName}
                onChange={(e) => setManualPageName(e.target.value)}
                placeholder="আপনার Facebook পেইজের নাম"
                className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowManualPageFields(true)}
            className="text-[11px] text-teal-700 hover:underline cursor-pointer"
          >
            Error #100 এলে নিজে থেকে Page ID ও নাম দিতে এখানে চাপুন
          </button>
        )}
      </form>

      {error && (
        <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="flex items-start gap-2 p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-teal-700" />
          <span>{notice}</span>
        </div>
      )}

      {/* Real-time Webhook Handshake & Delivery Diagnostics */}
      {status && status.pages.length > 0 && (
        <div
          className={`p-3.5 rounded-lg border text-xs space-y-1.5 ${
            status.lastWebhookAt
              ? 'bg-teal-50/60 border-teal-200 text-teal-950'
              : status.lastVerifyAt
                ? 'bg-slate-50 border-slate-200 text-slate-800'
                : 'bg-amber-50 border-amber-200 text-amber-950'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">
              {status.lastVerifyAt
                ? `Webhook ভেরিফাই সম্পন্ন (${new Date(status.lastVerifyAt).toLocaleTimeString('bn-BD')})`
                : 'Webhook এখনো Meta থেকে ভেরিফাই হয়নি'}
            </span>
            <button
              type="button"
              onClick={loadStatus}
              className="text-[11px] font-medium underline cursor-pointer"
            >
              রিফ্রেশ
            </button>
          </div>
          {status.lastVerifyError && (
            <p className="text-[11px] text-red-700 font-medium">{status.lastVerifyError}</p>
          )}
          <p className="text-[11px] leading-relaxed">
            {status.lastWebhookAt
              ? `সর্বশেষ Meta ইভেন্ট (${new Date(status.lastWebhookAt).toLocaleTimeString('bn-BD')}, মোট ${status.webhookCount}টি): ${status.lastWebhookSummary || 'রিসিভ হয়েছে'}`
              : 'এখনো Meta থেকে এই সার্ভারে কোনো মেসেজ Webhook আসেনি। নিচের Callback URL ও Verify Token Meta → Messenger → Webhooks-এ সেভ করে messages চালু করুন।'}
          </p>
        </div>
      )}

      {/* Connected Pages List */}
      {status && status.pages.length > 0 && (
        <div className="space-y-2.5 pt-2 border-t border-slate-100">
          <p className="text-xs font-semibold text-slate-800">সংযুক্ত পেইজসমূহ</p>
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
            {status.pages.map((page) => (
              <div
                key={page.id}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/50"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 truncate">
                      {page.name}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">ID: {page.id}</span>
                  </div>
                  <p className="text-xs text-slate-600">
                    {!page.enabled
                      ? 'বন্ধ রাখা হয়েছে'
                      : !page.subscribed
                        ? `সাবস্ক্রাইব অসম্পূর্ণ${page.lastError ? ` — ${page.lastError}` : ''}`
                        : page.lastEventAt
                          ? `সক্রিয় · সর্বশেষ মেসেজ: ${new Date(page.lastEventAt).toLocaleString('bn-BD')}`
                          : 'পেইজ সাবস্ক্রাইব করা আছে — Meta থেকে প্রথম মেসেজ Webhook-এর অপেক্ষায়'}
                  </p>
                  {page.subscribed && page.lastError && (
                    <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1">
                      সর্বশেষ ত্রুটি: {page.lastError}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyPageId === page.id}
                    onClick={() => handleTogglePage(page.id, !page.enabled)}
                    className={`h-8 px-3 text-xs font-medium rounded-lg cursor-pointer transition-colors ${
                      page.enabled
                        ? 'bg-teal-700 text-white hover:bg-teal-800'
                        : 'bg-slate-200 text-slate-800 hover:bg-slate-300'
                    }`}
                  >
                    {page.enabled ? 'চালু' : 'বন্ধ'}
                  </button>
                  <button
                    type="button"
                    disabled={busyPageId === page.id}
                    onClick={() => handleResubscribe(page.id)}
                    title="অটো-সাবস্ক্রাইব পুনরায় চেষ্টা করুন"
                    className="h-8 px-2.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-lg inline-flex items-center gap-1 text-xs cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    সিঙ্ক
                  </button>
                  <button
                    type="button"
                    disabled={busyPageId === page.id}
                    onClick={() => handleDeletePage(page.id)}
                    title="পেইজটি সরিয়ে ফেলুন"
                    className="h-8 w-8 bg-white border border-slate-200 hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-slate-500 rounded-lg inline-flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Collapsible WhatsApp Business Cloud API Connection */}
      <div className="pt-2 border-t border-slate-100">
        <button
          type="button"
          onClick={() => setShowWaSetup((v) => !v)}
          className="w-full flex items-center justify-between text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer py-1"
        >
          <span className="flex items-center gap-2">
            <span>WhatsApp Business Cloud API (ছবি, ভয়েস ও ফটো অটো-রিপ্লাই)</span>
            {status?.whatsappConfigured && (
              <span className="px-2 py-0.5 text-[10px] font-semibold bg-teal-50 text-teal-800 border border-teal-200 rounded-md">
                সংযুক্ত{status.whatsappPhoneNumberId ? ` · ID ${status.whatsappPhoneNumberId}` : ''}
                {status.whatsappTokenLast4 ? ` · ****${status.whatsappTokenLast4}` : ''}
              </span>
            )}
          </span>
          {showWaSetup ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {showWaSetup && (
          <form
            onSubmit={handleConnectWhatsapp}
            className="mt-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3 text-xs"
          >
            <p className="text-slate-600 leading-relaxed">
              Meta Developers → <strong>WhatsApp → API Setup</strong> থেকে{' '}
              <strong>Phone Number ID</strong> এবং <strong>Permanent System User Access Token</strong>{' '}
              বসালে WhatsApp-এর ছবি ও ভয়েস নোট অটো পড়া এবং পণ্যের ছবি অটো পাঠানো চালু হবে।
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label htmlFor="wa-phone-id" className="block text-[11px] font-medium text-slate-700">
                  Phone Number ID
                </label>
                <input
                  id="wa-phone-id"
                  type="text"
                  inputMode="numeric"
                  value={waPhoneId}
                  onChange={(e) => setWaPhoneId(e.target.value)}
                  placeholder={status?.whatsappPhoneNumberId || 'যেমন: 412345678901234'}
                  className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="wa-access-token" className="block text-[11px] font-medium text-slate-700">
                  Permanent Access Token
                </label>
                <input
                  id="wa-access-token"
                  type="password"
                  value={waToken}
                  onChange={(e) => setWaToken(e.target.value)}
                  placeholder={status?.whatsappTokenLast4 ? `সেভ করা (****${status.whatsappTokenLast4})` : 'EAA...'}
                  autoComplete="off"
                  className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">
                WhatsApp Webhook-এর জন্য নিচের একই Callback URL ও Verify Token ব্যবহার করুন এবং{' '}
                <code>messages</code> সাবস্ক্রাইব করুন।
              </span>
              <div className="flex items-center gap-2">
                {status?.whatsappConfigured && !status?.whatsappFromEnv && (
                  <button
                    type="button"
                    disabled={savingWa}
                    onClick={handleDisconnectWhatsapp}
                    className="h-8 px-3 bg-white border border-red-200 text-red-700 hover:bg-red-50 rounded-lg text-[11px] font-medium cursor-pointer"
                  >
                    সংযোগ সরান
                  </button>
                )}
                <button
                  type="submit"
                  disabled={savingWa || !waPhoneId.trim() || !waToken.trim()}
                  className="h-8 px-3.5 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white rounded-lg text-[11px] font-semibold cursor-pointer"
                >
                  {savingWa ? 'সংরক্ষণ হচ্ছে...' : 'WhatsApp Cloud সেভ করুন'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Collapsible 1-time Meta Webhook Callback & Auto Verify Token */}
      <div className="pt-2 border-t border-slate-100">
        <button
          type="button"
          onClick={() => setShowWebhookDetails((v) => !v)}
          className="w-full flex items-center justify-between text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer py-1"
        >
          <span>একবারের Meta Webhook Callback URL ও Verify Token দেখুন (অটো প্রস্তুত)</span>
          {showWebhookDetails ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </button>

        {showWebhookDetails && status && (
          <div className="mt-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3 text-xs">
            <div className="space-y-1">
              <p className="text-slate-600 font-medium">Callback URL (Meta App Dashboard → Messenger → Webhooks)</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 min-w-0 px-2.5 py-2 bg-white border border-slate-200 rounded text-[11px] truncate">
                  {callbackUrl}
                </code>
                <button
                  type="button"
                  onClick={() => copyValue('cb', callbackUrl)}
                  className="h-8 px-3 bg-white border border-slate-200 hover:bg-slate-100 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {copiedKey === 'cb' ? <Check className="h-3.5 w-3.5 text-teal-700" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === 'cb' ? 'কপি হয়েছে' : 'কপি'}
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <p className="text-slate-600 font-medium">Verify Token (অটো-জেনারেটেড)</p>
                {!status.verifyTokenFromEnv && (
                  <button
                    type="button"
                    onClick={handleRotateVerifyToken}
                    className="text-[11px] text-teal-700 hover:underline cursor-pointer"
                  >
                    নতুন তৈরি করুন
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 min-w-0 px-2.5 py-2 bg-white border border-slate-200 rounded text-[11px] truncate">
                  {status.verifyToken}
                </code>
                <button
                  type="button"
                  onClick={() => copyValue('vt', status.verifyToken)}
                  className="h-8 px-3 bg-white border border-slate-200 hover:bg-slate-100 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {copiedKey === 'vt' ? <Check className="h-3.5 w-3.5 text-teal-700" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === 'vt' ? 'কপি হয়েছে' : 'কপি'}
                </button>
              </div>
            </div>

            <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-600 leading-relaxed pt-1">
              <li>
                Meta App Dashboard → <strong>Messenger → Webhooks</strong>-এ উপরের <strong>Callback URL</strong> ও <strong>Verify Token</strong> বসিয়ে <strong>Verify and Save</strong> করুন এবং <strong>messages</strong> ফিল্ড চালু করুন।
              </li>
              <li>
                আপনার <strong>Published / Shared</strong> লাইভ URL-এই Callback URL সেট করা আছে কিনা নিশ্চিত করুন।
              </li>
              <li>
                Meta অ্যাপ <strong>Development Mode</strong>-এ থাকলে শুধু <strong>App Roles (Admin / Developer / Tester)</strong>-এ থাকা Facebook অ্যাকাউন্ট থেকে মেসেজ দিলে অটো-রিপ্লাই আসবে; অন্য সব কাস্টমারের জন্য অ্যাপ <strong>Live Mode</strong> করতে হবে।
              </li>
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
