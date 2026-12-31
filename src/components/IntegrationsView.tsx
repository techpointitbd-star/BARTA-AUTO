import { useEffect, useState } from 'react';
import {
  Truck,
  Send,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Save,
  Zap,
  ShieldCheck,
  Copy,
  Check,
  Webhook,
} from 'lucide-react';
import type {
  CourierProviderId,
  CourierProviderPublic,
  IntegrationsStatusPayload,
} from '../types';
import { apiFetch } from '../utils/api';

const COURIER_META: Record<
  CourierProviderId,
  { subtitle: string; defaultUrl: string }
> = {
  steadfast: {
    subtitle: 'portal.packzy.com থেকে Api-Key এবং Secret-Key নিয়ে বসান।',
    defaultUrl: 'https://portal.packzy.com/api/v1',
  },
  pathao: {
    subtitle: 'Pathao Merchant Developer API থেকে Client ID, Secret, ইমেইল ও পাসওয়ার্ড দিন।',
    defaultUrl: 'https://api-hermes.pathao.com',
  },
  redx: {
    subtitle: 'RedX Merchant Panel থেকে API Access Token নিয়ে বসান।',
    defaultUrl: 'https://openapi.redx.com.bd/v1.0.0-beta',
  },
};

interface IntegrationsViewProps {
  reloadKey?: number;
  onIntegrationsSaved?: () => Promise<boolean> | void;
}

export function IntegrationsView({ reloadKey = 0, onIntegrationsSaved }: IntegrationsViewProps) {
  const [status, setStatus] = useState<IntegrationsStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [defaultCourier, setDefaultCourier] = useState<CourierProviderId>('steadfast');
  const [autoTrackSync, setAutoTrackSync] = useState(true);

  const [steadfast, setSteadfast] = useState({
    enabled: false,
    baseUrl: COURIER_META.steadfast.defaultUrl,
    apiKey: '',
    secretKey: '',
  });
  const [pathao, setPathao] = useState({
    enabled: false,
    baseUrl: COURIER_META.pathao.defaultUrl,
    storeId: '',
    clientId: '',
    clientSecret: '',
    username: '',
    password: '',
  });
  const [redx, setRedx] = useState({
    enabled: false,
    baseUrl: COURIER_META.redx.defaultUrl,
    storeId: '',
    apiToken: '',
  });
  const [fraudChecker, setFraudChecker] = useState({
    enabled: false,
    baseUrl: 'https://api.bdcourier.com/courier-check',
    apiKey: '',
  });

  const [telegram, setTelegram] = useState({
    enabled: false,
    botToken: '',
    chatId: '',
    notifyOnNewOrder: true,
    notifyOnCourierDispatch: true,
    notifyOnEscalation: true,
  });

  const [savingCouriers, setSavingCouriers] = useState(false);
  const [savingTelegram, setSavingTelegram] = useState(false);
  const [testingProvider, setTestingProvider] = useState<CourierProviderId | null>(null);
  const [testingFraudChecker, setTestingFraudChecker] = useState(false);
  const [testingTelegram, setTestingTelegram] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [courierWebhookToken, setCourierWebhookToken] = useState('');
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  function applyPayload(data: IntegrationsStatusPayload) {
    setStatus(data);
    setDefaultCourier(data.defaultCourier);
    setAutoTrackSync(data.autoTrackSync);

    const sf = data.couriers.find((c) => c.id === 'steadfast');
    const pt = data.couriers.find((c) => c.id === 'pathao');
    const rx = data.couriers.find((c) => c.id === 'redx');

    if (sf) {
      setSteadfast((prev) => ({
        ...prev,
        enabled: sf.enabled,
        baseUrl: sf.baseUrl || COURIER_META.steadfast.defaultUrl,
      }));
    }
    if (pt) {
      setPathao((prev) => ({
        ...prev,
        enabled: pt.enabled,
        baseUrl: pt.baseUrl || COURIER_META.pathao.defaultUrl,
        storeId: pt.storeId || '',
      }));
    }
    if (rx) {
      setRedx((prev) => ({
        ...prev,
        enabled: rx.enabled,
        baseUrl: rx.baseUrl || COURIER_META.redx.defaultUrl,
        storeId: rx.storeId || '',
      }));
    }
    if (data.fraudChecker) {
      setFraudChecker((prev) => ({
        ...prev,
        enabled: data.fraudChecker!.enabled,
        baseUrl: data.fraudChecker!.baseUrl || 'https://api.bdcourier.com/courier-check',
      }));
    }
    setTelegram((prev) => ({
      ...prev,
      enabled: data.telegram.enabled,
      chatId: data.telegram.chatId || '',
      notifyOnNewOrder: data.telegram.notifyOnNewOrder,
      notifyOnCourierDispatch: data.telegram.notifyOnCourierDispatch,
      notifyOnEscalation: data.telegram.notifyOnEscalation,
    }));
  }

  async function loadIntegrations() {
    setLoading(true);
    setError(null);
    try {
      const [intRes, bridgeRes] = await Promise.all([
        apiFetch('/api/integrations'),
        apiFetch('/api/phone-bridge/status').catch(() => null),
      ]);
      const data = await intRes.json();
      if (!intRes.ok) throw new Error(data?.error || 'ইন্টিগ্রেশন তথ্য লোড করা যায়নি।');
      applyPayload(data as IntegrationsStatusPayload);
      if (bridgeRes && bridgeRes.ok) {
        const bridgeData = (await bridgeRes.json().catch(() => ({}))) as { pairingToken?: string };
        if (bridgeData.pairingToken) {
          setCourierWebhookToken(bridgeData.pairingToken);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadIntegrations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  async function handleSaveCouriers() {
    setSavingCouriers(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/integrations/couriers', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          defaultCourier,
          autoTrackSync,
          steadfast,
          pathao,
          redx,
          fraudChecker,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'কুরিয়ার সেটিংস সেভ করা যায়নি।');
      applyPayload(data as IntegrationsStatusPayload);
      // Clear secret inputs after save so masked status stays clear
      setSteadfast((p) => ({ ...p, apiKey: '', secretKey: '' }));
      setPathao((p) => ({ ...p, clientId: '', clientSecret: '', username: '', password: '' }));
      setRedx((p) => ({ ...p, apiToken: '' }));
      setFraudChecker((p) => ({ ...p, apiKey: '' }));
      const cloudSaved = await onIntegrationsSaved?.();
      setNotice(
        cloudSaved === false
          ? 'কুরিয়ার API সেটিংস সার্ভারে সেভ হয়েছে, তবে ক্লাউড ভল্ট ব্যাকআপ নিশ্চিত হয়নি — পুনরায় চেষ্টা করুন।'
          : 'কুরিয়ার API সেটিংস সার্ভারে ও আপনার প্রাইভেট ক্লাউড ভল্টে স্থায়ীভাবে সংরক্ষিত হয়েছে — পাবলিশ করলেও আর রিসেট হবে না!'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'সেভ করতে সমস্যা হয়েছে।');
    } finally {
      setSavingCouriers(false);
    }
  }

  async function handleTestCourier(provider: CourierProviderId) {
    setTestingProvider(provider);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/integrations/couriers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'সংযোগ পরীক্ষা ব্যর্থ হয়েছে।');
      if (data.status) applyPayload(data.status as IntegrationsStatusPayload);
      setNotice(data.message || `${provider} সংযোগ সফল হয়েছে!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'সংযোগ পরীক্ষা ব্যর্থ হয়েছে।');
    } finally {
      setTestingProvider(null);
    }
  }

  async function handleTestFraudChecker() {
    setTestingFraudChecker(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/integrations/fraud-checker/test', {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Multi-Courier API পরীক্ষা ব্যর্থ হয়েছে।');
      if (data.status) applyPayload(data.status as IntegrationsStatusPayload);
      setNotice(data.message || 'Multi-Courier API সংযোগ সফল হয়েছে!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Multi-Courier API পরীক্ষা ব্যর্থ হয়েছে।');
    } finally {
      setTestingFraudChecker(false);
    }
  }

  async function handleSyncAllTracking() {
    setSyncingAll(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/integrations/couriers/sync-all', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'ট্র্যাকিং সিঙ্ক করা যায়নি।');
      if (data.status) applyPayload(data.status as IntegrationsStatusPayload);
      setNotice(
        `মোট ${data.totalChecked ?? 0} টি অর্ডার যাচাই → ${data.updatedCount ?? 0} টি আপডেট · অটো স্ট্যাটাস পরিবর্তন ${data.statusChangedCount ?? 0} টি · হোল্ড/সমস্যা ${data.holdCount ?? 0} টি।`
      );
      if (Array.isArray(data.errors) && data.errors.length > 0) {
        setError(`কিছু অর্ডারে এরর: ${data.errors.slice(0, 2).join(' | ')}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ট্র্যাকিং সিঙ্ক ব্যর্থ হয়েছে।');
    } finally {
      setSyncingAll(false);
    }
  }

  async function handleSaveTelegram() {
    setSavingTelegram(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/integrations/telegram', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(telegram),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'টেলিগ্রাম সেটিংস সেভ করা যায়নি।');
      applyPayload(data as IntegrationsStatusPayload);
      setTelegram((p) => ({ ...p, botToken: '' }));
      const cloudSaved = await onIntegrationsSaved?.();
      setNotice(
        cloudSaved === false
          ? 'টেলিগ্রাম সেটিংস সার্ভারে সেভ হয়েছে, তবে ক্লাউড ভল্ট ব্যাকআপ নিশ্চিত হয়নি — পুনরায় চেষ্টা করুন।'
          : 'টেলিগ্রাম বট সেটিংস সার্ভারে ও আপনার প্রাইভেট ক্লাউড ভল্টে স্থায়ীভাবে সংরক্ষিত হয়েছে — পাবলিশ করলেও আর রিসেট হবে না!'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'টেলিগ্রাম সেভ ব্যর্থ হয়েছে।');
    } finally {
      setSavingTelegram(false);
    }
  }

  async function handleTestTelegram() {
    setTestingTelegram(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/integrations/telegram/test', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'টেস্ট মেসেজ পাঠানো যায়নি।');
      if (data.status) applyPayload(data.status as IntegrationsStatusPayload);
      setNotice(data.message || 'টেলিগ্রামে টেস্ট মেসেজ সফলভাবে পাঠানো হয়েছে!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'টেস্ট মেসেজ পাঠানো যায়নি।');
    } finally {
      setTestingTelegram(false);
    }
  }

  function getCourierInfo(id: CourierProviderId): CourierProviderPublic | undefined {
    return status?.couriers.find((c) => c.id === id);
  }

  const sfInfo = getCourierInfo('steadfast');
  const ptInfo = getCourierInfo('pathao');
  const rxInfo = getCourierInfo('redx');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Truck className="h-4 w-4 text-teal-700" />
            কুরিয়ার API ও টেলিগ্রাম অ্যালার্ট প্যানেল
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Steadfast, Pathao ও RedX সংযুক্ত থাকলে অর্ডার এক ক্লিকে কুরিয়ারে পাঠিয়ে পার্সেল ID পাওয়া যাবে এবং AI অটোমেটিক কাস্টমারকে লাইভ ট্র্যাকিং জানাবে।
          </p>
          <p className="text-[11px] text-emerald-700 mt-1.5 inline-flex items-center gap-1.5 font-medium">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            সব API কী আপনার প্রাইভেট ক্লাউড ভল্টে অটো-সেভ হয় — অ্যাপ আপডেট বা রিপাবলিশ করলেও আর মুছে যাবে না।
          </p>
        </div>
        <button
          type="button"
          onClick={handleSyncAllTracking}
          disabled={syncingAll || loading}
          className="h-9 px-4 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
          {syncingAll ? 'সিঙ্ক হচ্ছে...' : 'সব অর্ডারের ট্র্যাকিং সিঙ্ক করুন'}
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2 p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* Default Courier & Auto-Tracking Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-xs font-medium text-slate-700">ডিফল্ট কুরিয়ার:</label>
          <select
            value={defaultCourier}
            onChange={(e) => setDefaultCourier(e.target.value as CourierProviderId)}
            className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          >
            <option value="steadfast">Steadfast Courier</option>
            <option value="pathao">Pathao Courier</option>
            <option value="redx">RedX Courier</option>
          </select>
        </div>
        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={autoTrackSync}
            onChange={(e) => setAutoTrackSync(e.target.checked)}
            className="h-4 w-4 accent-teal-700 rounded"
          />
          <span>
            অটোমেটিক কুরিয়ার স্ট্যাটাস সিঙ্ক চালু রাখুন (প্রতি ২ মিনিটে ডেলিভার্ড / ক্যানসেল / হোল্ড অটো আপডেট হবে এবং AI-ও লাইভ তথ্য দেবে)
          </span>
        </label>
      </section>

      {courierWebhookToken && (
        <section className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <Webhook className="h-3.5 w-3.5 text-teal-700" />
                তাৎক্ষণিক রিয়েল-টাইম কুরিয়ার Webhook (ঐচ্ছিক — ১ সেকেন্ডে অটো আপডেট)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Steadfast, Pathao বা RedX-এর Webhook সেটিংসে নিচের URL বসালে ডেলিভার্ড, ক্যানসেল বা হোল্ড হওয়ার সাথে সাথেই অর্ডার ট্যাব আপডেট হবে।
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                const url = `${window.location.origin}/api/webhooks/courier?token=${encodeURIComponent(courierWebhookToken)}`;
                try {
                  await navigator.clipboard.writeText(url);
                  setCopiedWebhook(true);
                  setTimeout(() => setCopiedWebhook(false), 1800);
                } catch {
                  // ignore clipboard failure
                }
              }}
              className="h-8 px-3 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-xs font-medium text-slate-800 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {copiedWebhook ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedWebhook ? 'কপি হয়েছে' : 'Webhook URL কপি'}
            </button>
          </div>
          <code className="block w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-[11px] font-mono text-slate-700 overflow-x-auto select-all">
            {`${window.location.origin}/api/webhooks/courier?token=${courierWebhookToken}`}
          </code>
        </section>
      )}

      {/* Courier Provider Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Steadfast */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Steadfast Courier</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">{COURIER_META.steadfast.subtitle}</p>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 shrink-0 cursor-pointer">
              <input
                type="checkbox"
                checked={steadfast.enabled}
                onChange={(e) => setSteadfast({ ...steadfast, enabled: e.target.checked })}
                className="h-4 w-4 accent-teal-700 rounded"
              />
              <span>চালু</span>
            </label>
          </div>
          <div className="text-[11px] flex items-center justify-between text-slate-500">
            <span>
              {sfInfo?.configured ? `সংযুক্ত (শেষ ৪ অক্ষর: ••••${sfInfo.keyLast4})` : 'কী সেট করা হয়নি'}
            </span>
          </div>
          <input
            type="text"
            value={steadfast.baseUrl}
            onChange={(e) => setSteadfast({ ...steadfast, baseUrl: e.target.value })}
            placeholder="Base URL"
            className="h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          <input
            type="password"
            value={steadfast.apiKey}
            onChange={(e) => setSteadfast({ ...steadfast, apiKey: e.target.value })}
            placeholder={sfInfo?.configured ? 'Api-Key (খালি রাখলে আগেরটি থাকবে)' : 'Steadfast Api-Key'}
            className="h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          <input
            type="password"
            value={steadfast.secretKey}
            onChange={(e) => setSteadfast({ ...steadfast, secretKey: e.target.value })}
            placeholder={sfInfo?.configured ? 'Secret-Key (খালি রাখলে আগেরটি থাকবে)' : 'Steadfast Secret-Key'}
            className="h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          {sfInfo?.lastError && (
            <p className="text-[11px] text-red-700 bg-red-50 border border-red-100 rounded p-2">{sfInfo.lastError}</p>
          )}
          <div className="mt-auto pt-2 flex items-center justify-between gap-2">
            <span className="text-[10px] text-slate-400">
              {sfInfo?.lastSyncAt ? `সিঙ্ক: ${new Date(sfInfo.lastSyncAt).toLocaleString('bn-BD')}` : 'কখনো সিঙ্ক হয়নি'}
            </span>
            <button
              type="button"
              onClick={() => handleTestCourier('steadfast')}
              disabled={testingProvider === 'steadfast'}
              className="h-8 px-3 text-xs font-medium border border-slate-200 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
            >
              <Zap className="h-3 w-3 text-teal-700" />
              {testingProvider === 'steadfast' ? 'চেক হচ্ছে...' : 'টেস্ট করুন'}
            </button>
          </div>
        </section>

        {/* Pathao */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Pathao Courier</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">{COURIER_META.pathao.subtitle}</p>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 shrink-0 cursor-pointer">
              <input
                type="checkbox"
                checked={pathao.enabled}
                onChange={(e) => setPathao({ ...pathao, enabled: e.target.checked })}
                className="h-4 w-4 accent-teal-700 rounded"
              />
              <span>চালু</span>
            </label>
          </div>
          <div className="text-[11px] text-slate-500">
            {ptInfo?.configured ? `সংযুক্ত (শেষ ৪ অক্ষর: ••••${ptInfo.keyLast4})` : 'কী সেট করা হয়নি'}
          </div>
          <input
            type="text"
            value={pathao.baseUrl}
            onChange={(e) => setPathao({ ...pathao, baseUrl: e.target.value })}
            placeholder="Base URL"
            className="h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          <input
            type="text"
            value={pathao.storeId}
            onChange={(e) => setPathao({ ...pathao, storeId: e.target.value })}
            placeholder="Store ID (যেমন: 12345)"
            className="h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="password"
              value={pathao.clientId}
              onChange={(e) => setPathao({ ...pathao, clientId: e.target.value })}
              placeholder={ptInfo?.configured ? 'Client ID (নতুন দিলে)' : 'Client ID'}
              className="h-9 px-2.5 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
            <input
              type="password"
              value={pathao.clientSecret}
              onChange={(e) => setPathao({ ...pathao, clientSecret: e.target.value })}
              placeholder={ptInfo?.configured ? 'Client Secret' : 'Client Secret'}
              className="h-9 px-2.5 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={pathao.username}
              onChange={(e) => setPathao({ ...pathao, username: e.target.value })}
              placeholder={ptInfo?.configured ? 'ইমেইল (নতুন দিলে)' : 'Merchant Email'}
              className="h-9 px-2.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
            <input
              type="password"
              value={pathao.password}
              onChange={(e) => setPathao({ ...pathao, password: e.target.value })}
              placeholder={ptInfo?.configured ? 'পাসওয়ার্ড' : 'Password'}
              className="h-9 px-2.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>
          {ptInfo?.lastError && (
            <p className="text-[11px] text-red-700 bg-red-50 border border-red-100 rounded p-2">{ptInfo.lastError}</p>
          )}
          <div className="mt-auto pt-2 flex items-center justify-between gap-2">
            <span className="text-[10px] text-slate-400">
              {ptInfo?.lastSyncAt ? `সিঙ্ক: ${new Date(ptInfo.lastSyncAt).toLocaleString('bn-BD')}` : 'কখনো সিঙ্ক হয়নি'}
            </span>
            <button
              type="button"
              onClick={() => handleTestCourier('pathao')}
              disabled={testingProvider === 'pathao'}
              className="h-8 px-3 text-xs font-medium border border-slate-200 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
            >
              <Zap className="h-3 w-3 text-teal-700" />
              {testingProvider === 'pathao' ? 'চেক হচ্ছে...' : 'টেস্ট করুন'}
            </button>
          </div>
        </section>

        {/* RedX */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">RedX Courier</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">{COURIER_META.redx.subtitle}</p>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 shrink-0 cursor-pointer">
              <input
                type="checkbox"
                checked={redx.enabled}
                onChange={(e) => setRedx({ ...redx, enabled: e.target.checked })}
                className="h-4 w-4 accent-teal-700 rounded"
              />
              <span>চালু</span>
            </label>
          </div>
          <div className="text-[11px] text-slate-500">
            {rxInfo?.configured ? `সংযুক্ত (শেষ ৪ অক্ষর: ••••${rxInfo.keyLast4})` : 'টোকেন সেট করা হয়নি'}
          </div>
          <input
            type="text"
            value={redx.baseUrl}
            onChange={(e) => setRedx({ ...redx, baseUrl: e.target.value })}
            placeholder="Base URL"
            className="h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          <input
            type="text"
            value={redx.storeId}
            onChange={(e) => setRedx({ ...redx, storeId: e.target.value })}
            placeholder="Pickup Store ID (ঐচ্ছিক)"
            className="h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          <input
            type="password"
            value={redx.apiToken}
            onChange={(e) => setRedx({ ...redx, apiToken: e.target.value })}
            placeholder={rxInfo?.configured ? 'API Access Token (খালি রাখলে আগেরটি থাকবে)' : 'RedX API Access Token'}
            className="h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          {rxInfo?.lastError && (
            <p className="text-[11px] text-red-700 bg-red-50 border border-red-100 rounded p-2">{rxInfo.lastError}</p>
          )}
          <div className="mt-auto pt-2 flex items-center justify-between gap-2">
            <span className="text-[10px] text-slate-400">
              {rxInfo?.lastSyncAt ? `সিঙ্ক: ${new Date(rxInfo.lastSyncAt).toLocaleString('bn-BD')}` : 'কখনো সিঙ্ক হয়নি'}
            </span>
            <button
              type="button"
              onClick={() => handleTestCourier('redx')}
              disabled={testingProvider === 'redx'}
              className="h-8 px-3 text-xs font-medium border border-slate-200 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
            >
              <Zap className="h-3 w-3 text-teal-700" />
              {testingProvider === 'redx' ? 'চেক হচ্ছে...' : 'টেস্ট করুন'}
            </button>
          </div>
        </section>
      </div>

      {/* Multi-Courier Fraud & Ratio Checker Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-teal-700" />
              সকল কুরিয়ার একসাথে ফ্রড ও রেশিও চেকার (BD Courier / Multi-Courier API)
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Steadfast-এর তথ্য এমনিতেই স্বয়ংক্রিয়ভাবে আসে। এখানে BD Courier API কী দিলে <strong>Pathao, Steadfast, RedX, Paperfly ও Carrybee</strong> সব কুরিয়ারের মোট ডেলিভারি/ক্যানসেল রেশিও একসাথে ক্লিক ছাড়াই অর্ডার কার্ডে দেখা যাবে।
            </p>
          </div>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 shrink-0 cursor-pointer">
            <input
              type="checkbox"
              checked={fraudChecker.enabled}
              onChange={(e) => setFraudChecker({ ...fraudChecker, enabled: e.target.checked })}
              className="h-4 w-4 accent-teal-700 rounded"
            />
            <span>চালু</span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <input
            type="text"
            value={fraudChecker.baseUrl}
            onChange={(e) => setFraudChecker({ ...fraudChecker, baseUrl: e.target.value })}
            placeholder="https://api.bdcourier.com/courier-check"
            className="h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          <input
            type="password"
            value={fraudChecker.apiKey}
            onChange={(e) => setFraudChecker({ ...fraudChecker, apiKey: e.target.value })}
            placeholder={
              status?.fraudChecker?.configured
                ? `API Key সংযুক্ত (••••${status.fraudChecker.keyLast4}) — খালি রাখলে আগেরটি থাকবে`
                : 'BD Courier / Multi-Courier Bearer API Key'
            }
            className="h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
        </div>

        {status?.fraudChecker?.lastError && (
          <p className="text-[11px] text-red-700 bg-red-50 border border-red-100 rounded p-2">
            {status.fraudChecker.lastError}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            {status?.fraudChecker?.lastCheckAt
              ? `সর্বশেষ চেক: ${new Date(status.fraudChecker.lastCheckAt).toLocaleString('bn-BD')}`
              : 'কী দিয়ে সেভ করার পর টেস্ট করুন।'}
          </span>
          <button
            type="button"
            onClick={handleTestFraudChecker}
            disabled={testingFraudChecker}
            className="h-8 px-3 text-xs font-medium border border-slate-200 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
          >
            <Zap className="h-3 w-3 text-teal-700" />
            {testingFraudChecker ? 'চেক হচ্ছে...' : 'টেস্ট করুন'}
          </button>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
        <p className="text-xs text-slate-600 inline-flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 text-teal-700 shrink-0" />
          সব API কী এনক্রিপ্টেড প্রাইভেট ক্লাউড ভল্টে ও সার্ভারে সংরক্ষিত থাকে এবং ব্রাউজারে পুরো কী কখনো দেখানো হয় না।
        </p>
        <button
          type="button"
          onClick={handleSaveCouriers}
          disabled={savingCouriers}
          className="h-10 px-5 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Save className="h-4 w-4" />
          {savingCouriers ? 'সেভ হচ্ছে...' : 'কুরিয়ার API সেটিংস সেভ করুন'}
        </button>
      </div>

      {/* Telegram Bot Instant Notifications */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Send className="h-4 w-4 text-teal-700" />
              টেলিগ্রাম তাৎক্ষণিক অর্ডার নোটিফিকেশন
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              নতুন অর্ডার, কুরিয়ার CN নম্বর অথবা ক্যানসেল/হোলসেল অনুরোধ এলেই সাথে সাথে আপনার টেলিগ্রামে পূর্ণাঙ্গ তথ্য পৌঁছে যাবে।
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={telegram.enabled}
              onChange={(e) => setTelegram({ ...telegram, enabled: e.target.checked })}
              className="h-4 w-4 accent-teal-700 rounded"
            />
            <span>টেলিগ্রাম অ্যালার্ট চালু রাখুন</span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Telegram Bot Token (@BotFather থেকে)
            </label>
            <input
              type="password"
              value={telegram.botToken}
              onChange={(e) => setTelegram({ ...telegram, botToken: e.target.value })}
              placeholder={
                status?.telegram.configured
                  ? `সংযুক্ত (শেষ ৪ অক্ষর: ••••${status.telegram.tokenLast4}) — খালি রাখলে আগেরটি থাকবে`
                  : '123456789:ABCdef...'
              }
              className="w-full h-10 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Chat ID বা Group ID
            </label>
            <input
              type="text"
              value={telegram.chatId}
              onChange={(e) => setTelegram({ ...telegram, chatId: e.target.value })}
              placeholder="যেমন: -1001234567890 বা 987654321"
              className="w-full h-10 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-5 pt-1 text-xs text-slate-700">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={telegram.notifyOnNewOrder}
              onChange={(e) => setTelegram({ ...telegram, notifyOnNewOrder: e.target.checked })}
              className="h-4 w-4 accent-teal-700 rounded"
            />
            <span>নতুন অর্ডার এলে</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={telegram.notifyOnCourierDispatch}
              onChange={(e) =>
                setTelegram({ ...telegram, notifyOnCourierDispatch: e.target.checked })
              }
              className="h-4 w-4 accent-teal-700 rounded"
            />
            <span>কুরিয়ারে পাঠালে (CN সহ)</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={telegram.notifyOnEscalation}
              onChange={(e) => setTelegram({ ...telegram, notifyOnEscalation: e.target.checked })}
              className="h-4 w-4 accent-teal-700 rounded"
            />
            <span>ক্যানসেল / হোলসেল / দামাদামি এলে</span>
          </label>
        </div>

        {status?.telegram.lastError && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
            সর্বশেষ এরর: {status.telegram.lastError}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <span className="text-[11px] text-slate-400">
            {status?.telegram.lastSentAt
              ? `সর্বশেষ পাঠানো হয়েছে: ${new Date(status.telegram.lastSentAt).toLocaleString('bn-BD')}`
              : 'এখনো কোনো টেস্ট মেসেজ পাঠানো হয়নি'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleTestTelegram}
              disabled={testingTelegram}
              className="h-9 px-4 border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5 text-teal-700" />
              {testingTelegram ? 'পাঠানো হচ্ছে...' : 'টেস্ট মেসেজ পাঠান'}
            </button>
            <button
              type="button"
              onClick={handleSaveTelegram}
              disabled={savingTelegram}
              className="h-9 px-4 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              {savingTelegram ? 'সেভ হচ্ছে...' : 'টেলিগ্রাম সেভ করুন'}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
