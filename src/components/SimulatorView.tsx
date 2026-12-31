import { useRef, useState } from 'react';
import {
  Send,
  Copy,
  Check,
  ArrowRight,
  RotateCcw,
  Code2,
  AlertCircle,
  ImagePlus,
  Mic,
  Square,
  X,
} from 'lucide-react';
import type {
  PhoneBridgeConfig,
  Platform,
  Product,
  ReplyImageItem,
  ReplyLog,
  StoreSettings,
} from '../types';
import { ProductThumbnail } from './ProductThumbnail';
import { apiFetch } from '../utils/api';

interface SimulatorViewProps {
  products: Product[];
  settings: StoreSettings;
  logs: ReplyLog[];
  phoneBridge: PhoneBridgeConfig;
  onLogAdded: (log: ReplyLog) => void;
  onNavigatePhone: () => void;
  onNavigateCatalog: () => void;
}

interface ChatMessage {
  id: string;
  role: 'customer' | 'bot';
  text: string;
  time: string;
  platform: Platform;
  mediaPreview?: string;
  mediaKind?: 'image' | 'voice';
  mediaSummary?: string | null;
  replyImages?: ReplyImageItem[];
}

const SAMPLE_PROMPTS: { label: string; text: string; platform: Platform }[] = [
  {
    label: 'পণ্যের দাম ও স্টক',
    text: 'আসসালামু আলাইকুম, আপনাদের কোন কোন পণ্য এখন স্টকে আছে এবং দাম কত?',
    platform: 'whatsapp',
  },
  {
    label: 'ডেলিভারি চার্জ ও সময়',
    text: 'Dhaka er baire delivery charge koto ar koto dine pabo?',
    platform: 'messenger',
  },
  {
    label: 'আগের অর্ডার স্ট্যাটাস',
    text: 'আমার আগের অর্ডারটি এখন কোথায়? কুরিয়ার ট্র্যাকিং নম্বর কত?',
    platform: 'whatsapp',
  },
  {
    label: 'অর্ডার করার নিয়ম',
    text: 'অর্ডার কনফার্ম করতে কী কী তথ্য দিতে হবে? ক্যাশ অন ডেলিভারি হবে?',
    platform: 'messenger',
  },
];

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('bn-BD', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function SimulatorView({
  products,
  settings,
  logs,
  phoneBridge,
  onLogAdded,
  onNavigatePhone,
  onNavigateCatalog,
}: SimulatorViewProps) {
  const [platform, setPlatform] = useState<Platform>('whatsapp');
  const [inputText, setInputText] = useState('');
  const [senderName, setSenderName] = useState('রাফি আহমেদ');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [latestLog, setLatestLog] = useState<ReplyLog | null>(null);
  const [latestReplyImages, setLatestReplyImages] = useState<ReplyImageItem[]>([]);
  const [latestMediaSummary, setLatestMediaSummary] = useState<string | null>(null);
  const [latestPayload, setLatestPayload] = useState<Record<string, unknown> | null>(null);
  const [showPayload, setShowPayload] = useState(false);
  const [copiedReply, setCopiedReply] = useState(false);

  const [mediaBase64, setMediaBase64] = useState<string>('');
  const [mediaMimeType, setMediaMimeType] = useState<string>('');
  const [mediaLabel, setMediaLabel] = useState<string>('');
  const [mediaPreviewUrl, setMediaPreviewUrl] = useState<string>('');
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  const inStockCount = products.filter((p) => p.inStock && p.stock > 0).length;
  const matchedProduct = latestLog?.matchedProductId
    ? products.find((p) => p.id === latestLog.matchedProductId) ?? null
    : null;

  function clearMedia() {
    setMediaBase64('');
    setMediaMimeType('');
    setMediaLabel('');
    setMediaPreviewUrl('');
  }

  function handleFilePicked(file: File | undefined, kind: 'image' | 'voice') {
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      setError('ফাইলের সাইজ ৬ MB এর কম হতে হবে।');
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const commaIdx = dataUrl.indexOf(',');
      const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
      setMediaBase64(b64);
      setMediaMimeType(file.type || (kind === 'image' ? 'image/jpeg' : 'audio/webm'));
      setMediaLabel(file.name || (kind === 'image' ? 'ছবি' : 'ভয়েস মেসেজ'));
      setMediaPreviewUrl(kind === 'image' ? dataUrl : '');
    };
    reader.readAsDataURL(file);
  }

  async function toggleVoiceRecording() {
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      setError(null);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || '');
          const commaIdx = dataUrl.indexOf(',');
          setMediaBase64(commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '');
          setMediaMimeType(blob.type || 'audio/webm');
          setMediaLabel('রেকর্ড করা ভয়েস মেসেজ');
          setMediaPreviewUrl('');
        };
        reader.readAsDataURL(blob);
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      setRecording(true);
    } catch {
      setError('মাইক্রোফোন অনুমতি পাওয়া যায়নি। চাইলে অডিও ফাইল আপলোড করেও টেস্ট করতে পারেন।');
    }
  }

  async function sendSimulatedMessage(textToSend?: string, overridePlatform?: Platform) {
    const cleanText = (textToSend ?? inputText).trim();
    const activePlatform = overridePlatform ?? platform;
    const hasMedia = Boolean(mediaBase64 && mediaMimeType);
    if ((!cleanText && !hasMedia) || loading) return;

    if (overridePlatform) {
      setPlatform(overridePlatform);
    }

    const sentMediaBase64 = mediaBase64;
    const sentMediaMimeType = mediaMimeType;
    const sentMediaKind: 'image' | 'voice' | undefined = sentMediaMimeType.startsWith('image/')
      ? 'image'
      : sentMediaMimeType.startsWith('audio/')
        ? 'voice'
        : undefined;
    const sentPreview = mediaPreviewUrl;
    const sentDisplayText =
      cleanText ||
      (sentMediaKind === 'image'
        ? '[ছবি পাঠানো হয়েছে]'
        : sentMediaKind === 'voice'
          ? '[ভয়েস মেসেজ পাঠানো হয়েছে]'
          : '');

    setError(null);
    setLoading(true);
    setInputText('');
    clearMedia();

    const customerMsg: ChatMessage = {
      id: `c-${Date.now()}`,
      role: 'customer',
      text: sentDisplayText,
      time: new Date().toISOString(),
      platform: activePlatform,
      mediaPreview: sentPreview || undefined,
      mediaKind: sentMediaKind,
    };
    setMessages((prev) => [...prev, customerMsg]);

    try {
      const response = await apiFetch('/api/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: cleanText,
          platform: activePlatform,
          senderName: senderName.trim() || 'কাস্টমার',
          mediaBase64: sentMediaBase64 || undefined,
          mediaMimeType: sentMediaMimeType || undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'উত্তর তৈরি করতে সমস্যা হয়েছে।');
      }

      const log = data.log as ReplyLog;
      const replyImages = Array.isArray(data.replyImages)
        ? (data.replyImages as ReplyImageItem[])
        : [];
      const mediaSummary = typeof data.mediaSummary === 'string' && data.mediaSummary.trim()
        ? data.mediaSummary.trim()
        : null;

      setLatestLog(log);
      setLatestReplyImages(replyImages);
      setLatestMediaSummary(mediaSummary);
      setLatestPayload(data.webhookPayload as Record<string, unknown>);
      onLogAdded(log);

      setMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          role: 'bot',
          text: log.replyMessage,
          time: log.timestamp,
          platform: log.platform,
          mediaSummary,
          replyImages,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }

  function handleCopyReply() {
    if (!latestLog?.replyMessage) return;
    navigator.clipboard.writeText(latestLog.replyMessage);
    setCopiedReply(true);
    setTimeout(() => setCopiedReply(false), 1800);
  }

  function handleResetChat() {
    setMessages([]);
    setLatestLog(null);
    setLatestReplyImages([]);
    setLatestMediaSummary(null);
    setLatestPayload(null);
    setError(null);
    clearMedia();
  }

  const phoneLogsCount = logs.filter((l) => l.source === 'phone_notification').length;

  return (
    <div className="space-y-6">
      {/* Compact single-row KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-5 flex items-baseline justify-between gap-4">
          <div>
            <p className="text-sm text-slate-500">ক্যাটালগে প্রোডাক্ট</p>
            <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">
              {products.length} টি
            </p>
          </div>
          <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
            {inStockCount} টি স্টকে
          </span>
        </div>

        <div className="p-5 flex items-baseline justify-between gap-4">
          <div>
            <p className="text-sm text-slate-500">মোট অটো রিপ্লাই</p>
            <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">
              {logs.length} টি
            </p>
          </div>
          <span className="text-xs text-slate-500 whitespace-nowrap">
            {settings.autoReplyEnabled ? 'সিস্টেম চালু' : 'বিরতিতে আছে'}
          </span>
        </div>

        <div className="p-5 flex items-baseline justify-between gap-4">
          <div>
            <p className="text-sm text-slate-500">ফোন নোটিফিকেশন ব্রিজ</p>
            <p className="mt-1 text-2xl font-semibold text-slate-900">
              {phoneBridge.enabled ? 'চালু আছে' : 'বন্ধ আছে'}
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigatePhone}
            className="text-xs font-medium text-teal-700 hover:text-teal-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            ফোন কানেক্ট ({phoneLogsCount})
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Main 2-column balanced workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Live WhatsApp / Messenger Simulator */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl flex flex-col min-h-[540px]">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                লাইভ রিপ্লাই টেস্টার
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                কাস্টমারের মতো বাংলা, Banglish বা ইংরেজিতে মেসেজ পাঠিয়ে অটো-রিপ্লাই যাচাই করুন
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setPlatform('whatsapp')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    platform === 'whatsapp'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  WhatsApp Business
                </button>
                <button
                  type="button"
                  onClick={() => setPlatform('messenger')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    platform === 'messenger'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Meta Business Suite
                </button>
                <button
                  type="button"
                  onClick={() => setPlatform('notification')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    platform === 'notification'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ফোন নোটিফিকেশন
                </button>
              </div>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleResetChat}
                  title="চ্যাট রিসেট করুন"
                  className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {/* Chat thread area */}
          <div className="flex-1 p-5 overflow-y-auto space-y-4 bg-slate-50/70">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col justify-center py-6">
                <p className="text-sm font-medium text-slate-700 mb-3">
                  দ্রুত টেস্ট করতে নিচের যেকোনো প্রশ্ন পাঠান:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {SAMPLE_PROMPTS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => sendSimulatedMessage(item.text, item.platform)}
                      disabled={loading}
                      className="text-left p-3.5 bg-white border border-slate-200 rounded-lg hover:border-teal-600 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-1">
                        <span>{item.label}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {item.platform === 'whatsapp' ? 'WhatsApp' : 'Messenger'}
                        </span>
                      </div>
                      <p className="text-sm text-slate-800 leading-snug">{item.text}</p>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === 'customer' ? 'items-start' : 'items-end'
                  }`}
                >
                  <div className="text-xs text-slate-500 mb-1 px-1 flex items-center gap-1.5">
                    <span>
                      {msg.role === 'customer' ? senderName || 'কাস্টমার' : settings.shopName}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {msg.platform === 'whatsapp'
                        ? 'WhatsApp'
                        : msg.platform === 'messenger'
                          ? 'Messenger'
                          : 'নোটিফিকেশন'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatTime(msg.time)}</span>
                  </div>
                  <div
                    className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line space-y-2 ${
                      msg.role === 'customer'
                        ? 'bg-white text-slate-900 border border-slate-200'
                        : 'bg-teal-700 text-white'
                    }`}
                  >
                    {msg.mediaPreview && (
                      <img
                        src={msg.mediaPreview}
                        alt="কাস্টমারের ছবি"
                        className="max-h-44 rounded-lg border border-slate-200 object-cover"
                      />
                    )}
                    {msg.mediaKind === 'voice' && !msg.mediaPreview && (
                      <p className="text-xs font-medium opacity-80">ভয়েস মেসেজ সংযুক্ত</p>
                    )}
                    {msg.role === 'bot' && msg.mediaSummary && (
                      <div className="px-2.5 py-1.5 rounded-lg bg-black/15 text-[11px] text-teal-50 leading-snug">
                        মিডিয়া থেকে বোঝা গেছে: {msg.mediaSummary}
                      </div>
                    )}
                    {msg.text && <span>{msg.text}</span>}
                    {msg.role === 'bot' && msg.replyImages && msg.replyImages.length > 0 && (
                      <div className="pt-1.5 space-y-1.5">
                        <p className="text-[11px] text-teal-100 font-medium">
                          সাথে পাঠানো পণ্যের ছবি ({msg.replyImages.length}টি)
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                          {msg.replyImages.map((img, idx) => (
                            <div
                              key={`${img.productId}-${idx}`}
                              className="rounded-lg overflow-hidden bg-white/10 border border-white/20"
                            >
                              <img
                                src={img.url}
                                alt={img.productName}
                                className="h-28 w-full object-cover bg-white"
                              />
                              <p className="px-2 py-1 text-[11px] text-white truncate">
                                {img.productName}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}

            {loading && (
              <div className="flex flex-col items-end">
                <span className="text-xs text-slate-500 mb-1 px-1">রিপ্লাই তৈরি হচ্ছে…</span>
                <div className="bg-slate-200/80 text-slate-600 rounded-xl px-4 py-3 text-sm">
                  ক্যাটালগ, ছবি/ভয়েস ও পূর্বের ইতিহাস যাচাই করে উত্তর লেখা হচ্ছে...
                </div>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3.5 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                <span>{error}</span>
              </div>
            )}
          </div>

          {/* Input composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendSimulatedMessage();
            }}
            className="p-4 border-t border-slate-200 bg-white rounded-b-xl space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <label htmlFor="sender-name" className="text-xs text-slate-500 whitespace-nowrap">
                  প্রেরকের নাম:
                </label>
                <input
                  id="sender-name"
                  type="text"
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  className="w-36 text-xs px-2.5 py-1.5 border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:border-teal-600"
                  placeholder="রাফি আহমেদ"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    handleFilePicked(e.target.files?.[0], 'image');
                    e.target.value = '';
                  }}
                />
                <input
                  ref={audioInputRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    handleFilePicked(e.target.files?.[0], 'voice');
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="h-8 px-2.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  ছবি
                </button>
                <button
                  type="button"
                  onClick={toggleVoiceRecording}
                  className={`h-8 px-2.5 text-xs font-medium border rounded-md inline-flex items-center gap-1 cursor-pointer ${
                    recording
                      ? 'border-red-300 bg-red-50 text-red-700'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {recording ? <Square className="h-3 w-3 fill-current" /> : <Mic className="h-3.5 w-3.5" />}
                  {recording ? 'থামান' : 'ভয়েস রেকর্ড'}
                </button>
                <button
                  type="button"
                  onClick={() => audioInputRef.current?.click()}
                  className="h-8 px-2.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  অডিও ফাইল
                </button>
              </div>
            </div>

            {mediaBase64 && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-900">
                <div className="flex items-center gap-2 min-w-0">
                  {mediaPreviewUrl && (
                    <img src={mediaPreviewUrl} alt="প্রিভিউ" className="h-8 w-8 rounded object-cover" />
                  )}
                  <span className="truncate font-medium">সংযুক্ত: {mediaLabel}</span>
                </div>
                <button
                  type="button"
                  onClick={clearMedia}
                  className="p-1 hover:bg-teal-100 rounded cursor-pointer"
                  aria-label="মুছুন"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div className="flex items-center gap-2.5">
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                disabled={loading}
                placeholder="কাস্টমারের মেসেজ লিখুন বা ছবি/ভয়েস পাঠান..."
                className="flex-1 min-w-0 h-11 px-4 text-sm border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-600"
              />
              <button
                type="submit"
                disabled={loading || (!inputText.trim() && !mediaBase64)}
                className="h-11 px-5 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
              >
                <Send className="h-4 w-4" />
                পাঠান
              </button>
            </div>
          </form>
        </section>

        {/* Right: Matched Product & Webhook Inspector */}
        <aside className="lg:col-span-5 flex flex-col gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex-1 flex flex-col">
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                শনাক্তকৃত প্রোডাক্ট ও বিশ্লেষণ
              </h3>
              {latestLog && (
                <button
                  type="button"
                  onClick={handleCopyReply}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedReply ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-teal-700" />
                      কপি হয়েছে
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      রিপ্লাই কপি
                    </>
                  )}
                </button>
              )}
            </div>

            {!latestLog ? (
              <div className="flex-1 flex flex-col justify-center py-8 text-sm text-slate-500 space-y-2">
                <p className="font-medium text-slate-700">এখনো কোনো টেস্ট মেসেজ পাঠানো হয়নি</p>
                <p className="leading-relaxed">
                  বাম পাশের রিপ্লাই টেস্টার থেকে একটি মেসেজ পাঠালে এখানে কাস্টমারের উদ্দেশ্য, মিল থাকা
                  প্রোডাক্ট, রিপ্লাইয়ের সময় এবং Webhook JSON ডাটা দেখা যাবে।
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-5 flex-1">
                <dl className="divide-y divide-slate-100 text-sm">
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-slate-500">কাস্টমারের উদ্দেশ্য</dt>
                    <dd className="font-medium text-slate-900">{latestLog.intent}</dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-slate-500">রিপ্লাইয়ের সময়</dt>
                    <dd className="font-mono text-xs text-slate-900 tabular-nums">
                      {(latestLog.latencyMs / 1000).toFixed(2)} সেকেন্ড
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-slate-500">চ্যানেল</dt>
                    <dd className="text-slate-900">
                      {latestLog.platform === 'whatsapp'
                        ? 'WhatsApp Business'
                        : latestLog.platform === 'messenger'
                          ? 'Meta Business Suite'
                          : 'ফোন নোটিফিকেশন'}
                    </dd>
                  </div>
                  {latestMediaSummary && (
                    <div className="py-2.5 flex items-start justify-between gap-4">
                      <dt className="text-slate-500 shrink-0">মিডিয়া বিশ্লেষণ</dt>
                      <dd className="text-slate-900 text-right text-xs leading-relaxed">
                        {latestMediaSummary}
                      </dd>
                    </div>
                  )}
                </dl>

                <div className="pt-2 border-t border-slate-100">
                  <p className="text-xs font-medium text-slate-500 mb-3">শনাক্তকৃত প্রোডাক্ট</p>
                  {matchedProduct ? (
                    <div className="flex items-start gap-3.5">
                      <ProductThumbnail
                        src={matchedProduct.imageUrl}
                        alt={matchedProduct.name}
                        className="h-14 w-14"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {matchedProduct.name}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          <span className="font-mono tabular-nums">{matchedProduct.sku}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-slate-800 tabular-nums">
                            ৳{matchedProduct.price.toLocaleString('en-US')}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              matchedProduct.inStock && matchedProduct.stock > 0
                                ? 'text-teal-700'
                                : 'text-amber-700'
                            }
                          >
                            {matchedProduct.inStock && matchedProduct.stock > 0
                              ? `স্টকে ${matchedProduct.stock} টি`
                              : 'স্টক আউট'}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500">
                      নির্দিষ্ট কোনো প্রোডাক্ট নয় — সাধারণ ডেলিভারি বা স্টোর নীতিমালা থেকে উত্তর দেওয়া
                      হয়েছে।
                    </p>
                  )}

                  {latestReplyImages.length > 0 && (
                    <div className="mt-4 pt-3 border-t border-slate-100 space-y-2">
                      <p className="text-xs font-medium text-slate-600">
                        অটো-পাঠানো ছবিসমূহ ({latestReplyImages.length}টি)
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {latestReplyImages.map((img, idx) => (
                          <div
                            key={`${img.productId}-${idx}`}
                            className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50"
                          >
                            <img
                              src={img.url}
                              alt={img.productName}
                              className="h-16 w-full object-cover"
                            />
                            <p className="px-1.5 py-1 text-[10px] text-slate-700 truncate">
                              {img.productName}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setShowPayload((prev) => !prev)}
                    className="text-xs font-medium text-slate-700 hover:text-slate-900 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Code2 className="h-4 w-4 text-slate-500" />
                    {showPayload ? 'Webhook JSON লুকান' : 'Webhook JSON পে-লোড দেখুন'}
                  </button>
                  {showPayload && latestPayload && (
                    <pre className="mt-3 p-3.5 bg-slate-900 text-slate-100 rounded-lg text-xs font-mono overflow-x-auto leading-relaxed">
                      {JSON.stringify(latestPayload, null, 2)}
                    </pre>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">সরাসরি ফোন থেকে চালাবেন?</p>
              <p className="text-xs text-slate-500 mt-0.5">
                কোনো অফিসিয়াল Meta লিংক ছাড়াই সরাসরি নোটিফিকেশন → অটো রিপ্লাই চালু করুন।
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onNavigateCatalog}
                className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                ক্যাটালগ
              </button>
              <button
                type="button"
                onClick={onNavigatePhone}
                className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                ফোন কানেক্ট
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
