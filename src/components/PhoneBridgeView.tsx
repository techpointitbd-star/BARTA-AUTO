import { useEffect, useState } from 'react';
import {
  Copy,
  Check,
  Download,
  RefreshCw,
  Send,
  AlertCircle,
  Smartphone,
} from 'lucide-react';
import type { PhoneBridgeConfig, ReplyLog } from '../types';
import { apiFetch } from '../utils/api';
import { MetaCloudCard } from './MetaCloudCard';

interface PhoneBridgeViewProps {
  phoneBridge: PhoneBridgeConfig;
  logs: ReplyLog[];
  onPhoneBridgeChange: (next: PhoneBridgeConfig) => void;
  onLogAdded: (log: ReplyLog) => void;
}

type BridgeMethod = 'autoresponder' | 'macrodroid' | 'kotlin';

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'এখনো কোনো সিগন্যাল আসেনি';
  try {
    return new Date(iso).toLocaleString('bn-BD', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      day: 'numeric',
      month: 'short',
    });
  } catch {
    return iso;
  }
}

export function PhoneBridgeView({
  phoneBridge,
  logs,
  onPhoneBridgeChange,
  onLogAdded,
}: PhoneBridgeViewProps) {
  const [method, setMethod] = useState<BridgeMethod>('kotlin');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testMessage, setTestMessage] = useState(
    'আসসালামু আলাইকুম, আপনাদের পণ্যের দাম ও ডেলিভারি চার্জ কত?'
  );
  const [testApp, setTestApp] = useState<'com.whatsapp.w4b' | 'com.facebook.pages.app'>(
    'com.whatsapp.w4b'
  );
  const [testReply, setTestReply] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [livePhoneLogs, setLivePhoneLogs] = useState<ReplyLog[]>(() =>
    logs.filter((l) => l.source === 'phone_notification').slice(0, 12)
  );
  const [localBridge, setLocalBridge] = useState<PhoneBridgeConfig>(phoneBridge);
  const [latestApk, setLatestApk] = useState<{
    versionName: string;
    downloadUrl: string;
    canDirectDownload: boolean;
    publishedAt?: string | null;
  } | null>(null);

  useEffect(() => {
    setLocalBridge(phoneBridge);
  }, [phoneBridge]);

  // Automatically fetch latest published Android APK release from our server
  useEffect(() => {
    let active = true;
    fetch('/api/app-update/latest')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d) return;
        setLatestApk({
          versionName: String(d.versionName || ''),
          downloadUrl: String(d.downloadUrl || '/api/app-update/apk'),
          canDirectDownload: Boolean(d.canDirectDownload),
          publishedAt: d.publishedAt || null,
        });
      })
      .catch(() => {
        // ignore transient update check failure
      });
    return () => {
      active = false;
    };
  }, []);

  // Live poll every 5 seconds so real notifications from the phone appear automatically
  useEffect(() => {
    let active = true;
    async function poll() {
      try {
        const res = await apiFetch('/api/phone-bridge/status');
        if (!res.ok) return;
        const data = (await res.json()) as {
          phoneBridge: PhoneBridgeConfig;
          recentPhoneLogs: ReplyLog[];
        };
        if (!active) return;
        setLocalBridge(data.phoneBridge);
        setLivePhoneLogs(data.recentPhoneLogs);
        if (JSON.stringify(data.phoneBridge) !== JSON.stringify(phoneBridge)) {
          onPhoneBridgeChange(data.phoneBridge);
        }
      } catch {
        // ignore transient poll failure
      }
    }
    const timer = setInterval(poll, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [onPhoneBridgeChange, phoneBridge]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const isPreviewUrl = hostname.startsWith('ais-dev-') || hostname.startsWith('ais-pre-');
  const autoResponderUrl = `${origin}/api/webhooks/notification?token=${localBridge.pairingToken}`;
  const macroDroidUrl = `${origin}/api/webhooks/notification?token=${localBridge.pairingToken}&format=text`;
  const macroDroidBody =
    '{"app":"{not_app_package}","sender":"{not_title}","message":"{not_text}"}';

  function copyText(key: string, value: string) {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  }

  async function updateBridge(patch: Partial<PhoneBridgeConfig>) {
    const nextOptimistic = { ...localBridge, ...patch };
    setLocalBridge(nextOptimistic);
    setSaving(true);
    try {
      const res = await apiFetch('/api/phone-bridge', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) return;
      const saved = (await res.json()) as PhoneBridgeConfig;
      setLocalBridge(saved);
      onPhoneBridgeChange(saved);
    } finally {
      setSaving(false);
    }
  }

  async function handleRotateToken() {
    setRotating(true);
    try {
      const res = await apiFetch('/api/phone-bridge/rotate-token', { method: 'POST' });
      if (!res.ok) return;
      const updated = (await res.json()) as PhoneBridgeConfig;
      setLocalBridge(updated);
      onPhoneBridgeChange(updated);
    } finally {
      setRotating(false);
    }
  }

  async function handleTestNotification() {
    if (!testMessage.trim() || testing) return;
    setTesting(true);
    setTestReply(null);
    setTestError(null);
    try {
      // Uses exact AutoResponder payload format to prove real phone compatibility
      const res = await fetch(
        `/api/webhooks/notification?token=${encodeURIComponent(localBridge.pairingToken)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            appPackageName: testApp,
            query: {
              sender: 'ফোন কানেকশন টেস্ট',
              message: testMessage.trim(),
              isGroup: false,
            },
            isTest: true,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'টেস্ট সফল হয়নি।');
      }
      if (data.skipped) {
        setTestError(`স্কিপ করা হয়েছে: ${data.reason}`);
      } else {
        setTestReply(String(data.reply || ''));
        // Refresh phone feed immediately
        const statusRes = await apiFetch('/api/phone-bridge/status');
        if (statusRes.ok) {
          const statusData = (await statusRes.json()) as {
            phoneBridge: PhoneBridgeConfig;
            recentPhoneLogs: ReplyLog[];
          };
          setLocalBridge(statusData.phoneBridge);
          onPhoneBridgeChange(statusData.phoneBridge);
          setLivePhoneLogs(statusData.recentPhoneLogs);
          if (statusData.recentPhoneLogs[0]) {
            onLogAdded(statusData.recentPhoneLogs[0]);
          }
        }
      }
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'সংযোগে সমস্যা হয়েছে।');
    } finally {
      setTesting(false);
    }
  }

  const totalPhoneReplies = livePhoneLogs.length;

  return (
    <div className="space-y-6">
      {isPreviewUrl && (
        <div
          role="alert"
          className="flex items-center gap-2.5 px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
          <p>
            প্রিভিউ লিংক ফোনের APK-তে কাজ করবে না — <strong>Publish</strong> করা পাবলিক লিংক থেকে Webhook কপি করুন।
          </p>
        </div>
      )}

      {/* One-Tap Ready APK Download & Instant Store Setup */}
      <section className="bg-[#0b1220] text-white border border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1 max-w-xl">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-teal-300">
              <Smartphone className="h-4 w-4" />
              <span>
                Android অ্যাপ{latestApk?.versionName ? ` · v${latestApk.versionName}` : ' · v2.0.0'}
              </span>
            </div>
            <h2 className="font-display text-lg sm:text-xl font-semibold">
              বার্তা অটো মোবাইল কমান্ড সেন্টার
            </h2>
            <p className="text-xs sm:text-sm text-slate-300">
              Obsidian UI, ফুল অটোমেশন ও ১-ক্লিক কুরিয়ার বুকিং।
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <a
              href="/api/app-update/apk"
              download="barta-auto-latest.apk"
              className="h-10 px-5 bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-semibold rounded-xl inline-flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors"
            >
              <Download className="h-4 w-4" />
              APK ডাউনলোড
            </a>
            <button
              type="button"
              onClick={() => copyText('hero-url', autoResponderUrl)}
              className="h-10 px-4 bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.14] text-white text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              {copiedKey === 'hero-url' ? (
                <>
                  <Check className="h-4 w-4 text-teal-300" />
                  কপি হয়েছে
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  লিংক কপি
                </>
              )}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs pt-3 border-t border-white/10">
          <div className="bg-white/[0.05] rounded-xl p-3">
            <p className="font-semibold text-teal-300">১. ইনস্টল করুন</p>
            <p className="text-slate-300 mt-0.5">APK ইনস্টল করে অ্যাপ খুলুন।</p>
          </div>
          <div className="bg-white/[0.05] rounded-xl p-3">
            <p className="font-semibold text-teal-300">২. অনুমতি ও লিংক</p>
            <p className="text-slate-300 mt-0.5">Notification ও Webhook চালু করুন।</p>
          </div>
          <div className="bg-white/[0.05] rounded-xl p-3">
            <p className="font-semibold text-teal-300">৩. স্বয়ংক্রিয় সিঙ্ক</p>
            <p className="text-slate-300 mt-0.5">অর্ডার, কুরিয়ার ও আপডেট অটো-চলবে।</p>
          </div>
        </div>
      </section>

      {/* Cloud API setup for 24/7 image, voice note, and product photo auto-replies */}
      <details className="bg-white border border-slate-200 rounded-xl p-5 group">
        <summary className="list-none flex items-center justify-between gap-3 cursor-pointer text-sm font-medium text-slate-800">
          <span>অ্যাডভান্সড · Meta ক্লাউড API (২৪/৭ ছবি, ভয়েস নোট ও অটো ফটো রিপ্লাই)</span>
          <span className="text-xs text-teal-700 font-medium shrink-0 group-open:hidden">খুলুন</span>
        </summary>
        <div className="mt-4 pt-4 border-t border-slate-100">
          <MetaCloudCard />
        </div>
      </details>

      <div className="px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 leading-relaxed">
        <strong className="text-slate-800">ছবি ও ভয়েস নোট সম্পর্কে:</strong> Android ফোনের নোটিফিকেশন মোড (নিচের APK/AutoResponder) কেবল{' '}
        <strong>টেক্সট মেসেজ</strong> পড়ে টেক্সট রিপ্লাই দিতে পারে — Android নোটিফিকেশনে কাস্টমারের ছবি বা ভয়েস ফাইল থাকে না। কাস্টমারের পাঠানো{' '}
        <strong>ছবি ও ভয়েস নোট পড়া</strong> এবং <strong>প্রোডাক্টের ছবি অটো পাঠানোর</strong> জন্য উপরের{' '}
        <strong>Meta ক্লাউড API</strong> সংযোগ ব্যবহার করুন।
      </div>

      {/* Status summary */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="max-w-3xl">
            <h2 className="text-base font-semibold text-slate-900">
              ফোন সংযোগ ও লাইভ অবস্থা
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              অ্যাপের নতুন আপডেট এলে সেটি স্বয়ংক্রিয়ভাবে আপনার ফোনেই চলে যাবে।
            </p>
          </div>
          <button
            type="button"
            onClick={() => updateBridge({ enabled: !localBridge.enabled })}
            disabled={saving}
            className={`h-10 px-4 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              localBridge.enabled
                ? 'bg-teal-700 hover:bg-teal-800 text-white'
                : 'bg-slate-200 hover:bg-slate-300 text-slate-800'
            }`}
          >
            {localBridge.enabled ? 'ফোন ব্রিজ চালু আছে' : 'ফোন ব্রিজ বন্ধ আছে'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 pt-4 border-t border-slate-200 gap-4 text-sm">
          <div>
            <p className="text-xs text-slate-500">সংযোগ অবস্থা</p>
            <p className="mt-0.5 font-semibold text-slate-900">
              {localBridge.lastPingAt ? 'সক্রিয় সিগন্যাল পাওয়া গেছে' : 'ফোনের প্রথম টেস্টের অপেক্ষায়'}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">ফোন থেকে রিপ্লাই (সাম্প্রতিক)</p>
            <p className="mt-0.5 font-semibold text-slate-900 tabular-nums">
              {totalPhoneReplies} টি
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">সর্বশেষ নোটিফিকেশন</p>
            <p className="mt-0.5 font-medium text-slate-800 tabular-nums">
              {formatRelativeTime(localBridge.lastPingAt)}
              {localBridge.lastApp ? ` · ${localBridge.lastApp}` : ''}
            </p>
          </div>
        </div>
      </section>

      {/* Main 2-column setup + live tester */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Ready-made 2-minute phone setup */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold text-slate-900">
              এক-ক্লিক সেটআপ নির্দেশিকা
            </h3>
            <div className="flex items-center p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setMethod('autoresponder')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                  method === 'autoresponder'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                AutoResponder
              </button>
              <button
                type="button"
                onClick={() => setMethod('macrodroid')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                  method === 'macrodroid'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                MacroDroid
              </button>
              <button
                type="button"
                onClick={() => setMethod('kotlin')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                  method === 'kotlin'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                নিজস্ব APK কোড
              </button>
            </div>
          </div>

          {method === 'autoresponder' && (
            <div className="space-y-4 text-sm text-slate-700">
              <p className="text-xs text-slate-500 leading-relaxed">
                সবচেয়ে সহজ ও দ্রুত পদ্ধতি (সময় মাত্র ২ মিনিট)। Play Store থেকে{' '}
                <strong className="text-slate-800">AutoResponder for WA</strong> অথবা{' '}
                <strong className="text-slate-800">AutoResponder for FB Messenger</strong> ইনস্টল
                করুন।
              </p>

              <ol className="space-y-2.5 list-decimal list-inside leading-relaxed">
                <li>অ্যাপটি খুলে <strong>Notification Access</strong> অনুমতি দিন।</li>
                <li>নতুন Rule যোগ করুন → Message হিসেবে <strong>All</strong> দিন।</li>
                <li>
                  <strong>Connect to own web server</strong> চালু করে নিচের URL টি হুবহু বসান:
                </li>
              </ol>

              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>আপনার রেডি Webhook URL (টোকেনসহ)</span>
                  <button
                    type="button"
                    onClick={handleRotateToken}
                    disabled={rotating}
                    className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    <RefreshCw className={`h-3 w-3 ${rotating ? 'animate-spin' : ''}`} />
                    নতুন টোকেন
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 min-w-0 truncate px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-slate-900">
                    {autoResponderUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText('ar-url', autoResponderUrl)}
                    className="h-9 px-3.5 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedKey === 'ar-url' ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        কপি হয়েছে
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        কপি করুন
                      </>
                    )}
                  </button>
                </div>
              </div>

              <p className="text-xs text-slate-500 pt-1">
                অতিরিক্ত কোনো JSON বা Header লিখতে হবে না — আমাদের সার্ভার সরাসরি AutoResponder-এর
                মেসেজ বুঝে <code className="font-mono">replies</code> ফরম্যাটে উত্তর পাঠাবে।
              </p>
            </div>
          )}

          {method === 'macrodroid' && (
            <div className="space-y-4 text-sm text-slate-700">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-500">
                  Play Store থেকে বিনামূল্যে <strong>MacroDroid</strong> ইনস্টল করে নিচের তথ্য দিন।
                </p>
                <a
                  href="/api/phone-bridge/download/macrodroid-guide"
                  download
                  className="h-8 px-3 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  গাইড ডাউনলোড
                </a>
              </div>

              <div className="space-y-3 text-xs">
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                  <p className="font-semibold text-slate-900">১. Trigger</p>
                  <p className="text-slate-600">
                    Notification Received → WhatsApp Business, Meta Business Suite
                  </p>
                </div>

                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-slate-900">২. Action → HTTP Request (POST)</p>
                    <button
                      type="button"
                      onClick={() => copyText('md-url', macroDroidUrl)}
                      className="text-teal-700 font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === 'md-url' ? 'কপি হয়েছে' : 'URL কপি'}
                    </button>
                  </div>
                  <code className="block truncate font-mono text-slate-800">{macroDroidUrl}</code>
                  <div className="pt-1 flex items-center justify-between">
                    <span className="text-slate-500">Request Body (application/json)</span>
                    <button
                      type="button"
                      onClick={() => copyText('md-body', macroDroidBody)}
                      className="text-teal-700 font-medium cursor-pointer"
                    >
                      {copiedKey === 'md-body' ? 'কপি হয়েছে' : 'Body কপি'}
                    </button>
                  </div>
                  <code className="block p-2 bg-slate-900 text-slate-100 rounded font-mono break-all">
                    {macroDroidBody}
                  </code>
                  <p className="text-slate-600">
                    Response সেভ করুন string ভেরিয়েবল <code className="font-mono">barta_reply</code>-এ।
                  </p>
                </div>

                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                  <p className="font-semibold text-slate-900">৩. Action → Reply to Notification</p>
                  <p className="text-slate-600">
                    Text ঘরে লিখুন: <code className="font-mono">{'{lv=barta_reply}'}</code>
                  </p>
                </div>
              </div>
            </div>
          )}

          {method === 'kotlin' && (
            <div className="space-y-4 text-sm text-slate-700">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900">
                  রেডি Android প্রজেক্ট (v2.0.0)
                </p>
                <p className="text-xs text-slate-500">
                  Obsidian UI, ফুল অটোমেশন ও লাইভ Webhook আগে থেকেই সেট করা।
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href={`/api/phone-bridge/download/android-project?origin=${encodeURIComponent(origin)}`}
                  download="barta-auto-android-apk.zip"
                  className="h-11 px-5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  <Download className="h-4 w-4" />
                  সম্পূর্ণ APK প্রজেক্ট (.zip) ডাউনলোড করুন
                </a>

                <a
                  href="/api/phone-bridge/download/android-service"
                  download="BartaNotificationService.kt"
                  className="h-11 px-4 border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  শুধু .kt ফাইল
                </a>
              </div>

              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>APK-এর ভেতরে যুক্ত করা আপনার লাইভ লিংক (টোকেনসহ)</span>
                  <button
                    type="button"
                    onClick={handleRotateToken}
                    disabled={rotating}
                    className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    <RefreshCw className={`h-3 w-3 ${rotating ? 'animate-spin' : ''}`} />
                    নতুন টোকেন
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 min-w-0 truncate px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-slate-800">
                    {autoResponderUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText('apk-url', autoResponderUrl)}
                    className="h-8 px-3 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedKey === 'apk-url' ? 'কপি হয়েছে' : 'কপি'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs">
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                  <p className="font-semibold text-slate-900">উপায় ১: পিসি ছাড়াই APK বানান</p>
                  <p className="text-slate-600 leading-relaxed">
                    ZIP আনজিপ করে ফ্রি GitHub Repository-তে আপলোড করুন। Actions ট্যাব থেকে ২–৩
                    মিনিটেই ইনস্টলযোগ্য <code className="font-mono">app-debug.apk</code> ডাউনলোড
                    হয়ে যাবে।
                  </p>
                </div>
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                  <p className="font-semibold text-slate-900">উপায় ২: Android Studio দিয়ে</p>
                  <p className="text-slate-600 leading-relaxed">
                    প্রজেক্ট ফোল্ডারটি Android Studio-তে খুলে{' '}
                    <strong>Build → Build APK(s)</strong> চাপুন। ফোনে ইনস্টল করে শুধু Notification
                    Access চালু করে দেবেন।
                  </p>
                </div>
              </div>

              <p className="text-xs text-slate-500">
                ভিতরে যা যা আছে: MainActivity.kt · BartaNotificationService.kt · Prefs.kt ·
                AndroidManifest.xml · Gradle সেটআপ · GitHub Actions অটো-বিল্ডার · বাংলা নির্দেশিকা।
              </p>
            </div>
          )}

          {/* Smart phone safety filters */}
          <div className="pt-5 border-t border-slate-200 space-y-4">
            <h4 className="text-sm font-semibold text-slate-900">অ্যাপ, পেইজ ও নিরাপত্তা ফিল্টার</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <label className="flex items-center gap-2.5 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={localBridge.allowWhatsappBusiness}
                  onChange={(e) => updateBridge({ allowWhatsappBusiness: e.target.checked })}
                  className="h-4 w-4 accent-teal-700 rounded"
                />
                <span>WhatsApp Business</span>
              </label>

              <label className="flex items-center gap-2.5 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={localBridge.allowMetaBusiness !== false}
                  onChange={(e) => updateBridge({ allowMetaBusiness: e.target.checked })}
                  className="h-4 w-4 accent-teal-700 rounded"
                />
                <span>Meta Business Suite (পেইজ মেসেজ)</span>
              </label>

              <label className="flex items-center gap-2.5 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={localBridge.ignoreGroups}
                  onChange={(e) => updateBridge({ ignoreGroups: e.target.checked })}
                  className="h-4 w-4 accent-teal-700 rounded"
                />
                <span>গ্রুপ চ্যাটের মেসেজ বাদ দিন</span>
              </label>

              <div className="flex items-center gap-2 sm:col-span-2">
                <label htmlFor="cooldown-input" className="text-xs text-slate-600 whitespace-nowrap">
                  একই জনের বিরতি (সেকেন্ড, ০ = প্রতিটি মেসেজে সাথে সাথে রিপ্লাই):
                </label>
                <input
                  id="cooldown-input"
                  type="number"
                  min={0}
                  max={300}
                  value={localBridge.cooldownSeconds}
                  onChange={(e) =>
                    setLocalBridge({ ...localBridge, cooldownSeconds: Number(e.target.value) })
                  }
                  onBlur={() => updateBridge({ cooldownSeconds: localBridge.cooldownSeconds })}
                  className="w-20 h-8 px-2 text-xs tabular-nums border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div className="space-y-1">
                <label htmlFor="allowed-pages-input" className="text-xs font-medium text-slate-700">
                  অনুমোদিত পেইজ (কমা দিয়ে)
                </label>
                <input
                  id="allowed-pages-input"
                  type="text"
                  value={localBridge.allowedPages || ''}
                  onChange={(e) =>
                    setLocalBridge({ ...localBridge, allowedPages: e.target.value })
                  }
                  onBlur={() => updateBridge({ allowedPages: localBridge.allowedPages || '' })}
                  placeholder="খালি রাখলে সব পেইজ"
                  className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="ignored-contacts-input" className="text-xs font-medium text-slate-700">
                  ব্লক তালিকা (নাম বা নম্বর)
                </label>
                <input
                  id="ignored-contacts-input"
                  type="text"
                  value={localBridge.ignoredContacts || ''}
                  onChange={(e) =>
                    setLocalBridge({ ...localBridge, ignoredContacts: e.target.value })
                  }
                  onBlur={() => updateBridge({ ignoredContacts: localBridge.ignoredContacts || '' })}
                  placeholder="যেমন: পার্সোনাল, 017..."
                  className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Right: Live Phone Notification Tester + Real Feed */}
        <aside className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Smartphone className="h-4.5 w-4.5 text-teal-700" />
              <h3 className="text-base font-semibold text-slate-900">
                ফোন কানেকশন টেস্ট করুন
              </h3>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              ফোন থেকে যেভাবে নোটিফিকেশন আসবে, ঠিক সেই ফরম্যাটেই এখান থেকে সরাসরি পরীক্ষা করে নিন।
            </p>

            <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-lg gap-1">
              <button
                type="button"
                onClick={() => setTestApp('com.whatsapp.w4b')}
                className={`py-1.5 px-2 text-xs font-medium rounded-md cursor-pointer truncate ${
                  testApp === 'com.whatsapp.w4b'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                WhatsApp Business
              </button>
              <button
                type="button"
                onClick={() => setTestApp('com.facebook.pages.app')}
                className={`py-1.5 px-2 text-xs font-medium rounded-md cursor-pointer truncate ${
                  testApp === 'com.facebook.pages.app'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Meta Business Suite
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={testMessage}
                onChange={(e) => setTestMessage(e.target.value)}
                placeholder="নোটিফিকেশন মেসেজ..."
                className="flex-1 min-w-0 h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
              <button
                type="button"
                onClick={handleTestNotification}
                disabled={testing || !testMessage.trim()}
                className="h-10 px-4 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                {testing ? 'যাচাই হচ্ছে...' : 'টেস্ট'}
              </button>
            </div>

            {testError && (
              <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{testError}</span>
              </div>
            )}

            {testReply && (
              <div className="p-3.5 bg-teal-50/70 border border-teal-100 rounded-lg text-sm space-y-1">
                <p className="text-xs font-medium text-teal-800">ফোনে যে অটো-রিপ্লাই যাবে:</p>
                <p className="text-slate-900 leading-relaxed whitespace-pre-line">{testReply}</p>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                ফোন থেকে আসা লাইভ ফিড
              </h3>
              <span className="text-xs text-slate-500">৫ সেকেন্ড পরপর আপডেট</span>
            </div>

            {livePhoneLogs.length === 0 ? (
              <p className="py-6 text-xs text-slate-500 text-center leading-relaxed">
                এখনো ফোন থেকে কোনো নোটিফিকেশন আসেনি। উপরের টেস্ট বাটনে চাপ দিন অথবা ফোনে অ্যাপ
                সেট করে একটি মেসেজ পাঠান।
              </p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                {livePhoneLogs.slice(0, 15).map((item) => {
                  const isSkipped = item.status === 'logged' || !item.replyMessage;
                  const timeStr = new Date(item.timestamp).toLocaleTimeString('bn-BD', {
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  return (
                    <div
                      key={item.id}
                      className={`py-3 text-xs space-y-1 ${isSkipped ? 'opacity-90' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-2 text-slate-500">
                        <span className="font-semibold text-slate-800 truncate">
                          {item.senderName}
                        </span>
                        <span className="tabular-nums shrink-0">
                          {timeStr} ·{' '}
                          {item.platform === 'whatsapp'
                            ? 'WA Business'
                            : item.platform === 'messenger'
                              ? 'Business Suite'
                              : 'নোটিফিকেশন'}
                          {!isSkipped ? ` · ${(item.latencyMs / 1000).toFixed(1)}s` : ''}
                        </span>
                      </div>
                      <p className="text-slate-600 line-clamp-2 whitespace-pre-line">
                        {item.customerMessage}
                      </p>
                      {isSkipped ? (
                        <p className="text-amber-700 font-medium">
                          {item.intent || 'স্কিপড / বিরতি'}
                        </p>
                      ) : (
                        <p className="text-teal-800 line-clamp-2 whitespace-pre-line">
                          {item.replyMessage}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
