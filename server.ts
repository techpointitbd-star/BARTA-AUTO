import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import type { ReadableStream as NodeReadableStream } from 'stream/web';
import express, { type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { buildAndroidProjectZip } from './server-android-template';
import type {
  IntegrationReadiness,
  PhoneBridgeConfig,
  Platform,
  Product,
  ReplyLog,
  StoreSettings,
} from './src/types';

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');
const MAX_LOGS = 200;

interface StoreData {
  products: Product[];
  settings: StoreSettings;
  logs: ReplyLog[];
  phoneBridge: PhoneBridgeConfig;
}

function createDefaultPhoneBridge(): PhoneBridgeConfig {
  return {
    enabled: true,
    pairingToken: crypto.randomBytes(12).toString('hex'),
    ignoreGroups: true,
    cooldownSeconds: 15,
    allowWhatsapp: true,
    allowWhatsappBusiness: true,
    allowMessenger: true,
    allowedPages: '',
    ignoredContacts: '',
    lastPingAt: null,
    lastSender: null,
    lastApp: null,
  };
}

const DEFAULT_STORE: StoreData = {
  products: [
    {
      id: 'prod-1',
      name: 'ম্যাট ব্ল্যাক স্মার্টওয়াচ Pro S9',
      sku: 'SW-S9-BLK',
      category: 'গ্যাজেট ও ইলেকট্রনিক্স',
      price: 2450,
      stock: 18,
      inStock: true,
      shortDescription:
        'ব্লুটুথ কলিং, হার্ট রেট ও স্লিপ মনিটর, IP68 ওয়াটার রেজিস্ট্যান্ট এবং একবার চার্জে ৫–৭ দিন ব্যাটারি ব্যাকআপ। সাথে ৬ মাসের সার্ভিস ওয়ারেন্টি।',
      variants: 'কালার: ম্যাট ব্ল্যাক, সিলভার | স্ট্র্যাপ: সিলিকন ও ম্যাগনেটিক',
      imageUrl: '/src/assets/images/product_smartwatch_1798173543768.jpg',
    },
    {
      id: 'prod-2',
      name: 'ওয়্যারলেস ইয়ারবাডস ANC Lite',
      sku: 'EB-ANC-WHT',
      category: 'অডিও ডিভাইস',
      price: 1650,
      stock: 32,
      inStock: true,
      shortDescription:
        'অ্যাক্টিভ নয়েজ ক্যান্সেলেশন, ক্লিয়ার কল মাইক্রোফোন, টাইপ-সি ফাস্ট চার্জিং কেস এবং একটানা ২৪ ঘণ্টা প্লেব্যাক সময়।',
      variants: 'কালার: ম্যাট হোয়াইট, চারকোল ব্ল্যাক',
      imageUrl: '/src/assets/images/product_earbuds_1798173543442.jpg',
    },
    {
      id: 'prod-3',
      name: 'হ্যান্ডক্রাফটেড লেদার বাইফোল্ড ওয়ালেট',
      sku: 'WL-ESP-01',
      category: 'ফ্যাশন ও এক্সেসরিজ',
      price: 890,
      stock: 0,
      inStock: false,
      shortDescription:
        '১০০% আসল ফুল-গ্রেইন গরুর চামড়ায় তৈরি স্লিম ওয়ালেট। ৬টি কার্ড স্লট, ২টি নোট কম্পার্টমেন্ট এবং RFID সুরক্ষা।',
      variants: 'কালার: ডার্ক এসপ্রেসো ব্রাউন, ট্যান',
      imageUrl: '/src/assets/images/product_leather_wallet_1798173551397.jpg',
    },
  ],
  settings: {
    shopName: 'টেকপয়েন্ট শপ বিডি',
    deliveryInsideDhaka: 70,
    deliveryOutsideDhaka: 130,
    deliveryTime: 'ঢাকার ভেতরে ২৪ ঘণ্টা এবং ঢাকার বাইরে ২–৩ কার্যদিবস',
    paymentMethods: 'ক্যাশ অন ডেলিভারি (পণ্য দেখে পেমেন্ট), বিকাশ এবং নগদ',
    orderPhone: '01700-000000',
    replyTone: 'friendly',
    fallbackInstruction:
      'অর্ডার কনফার্ম করতে কাস্টমারের নাম, পূর্ণ ঠিকানা এবং মোবাইল নম্বর চাইতে হবে। কোনো প্রোডাক্ট স্টকে না থাকলে তা নম্রভাবে জানিয়ে প্রি-অর্ডার বা বিকল্প প্রোডাক্টের কথা বলবেন।',
    autoReplyEnabled: true,
  },
  logs: [],
  phoneBridge: createDefaultPhoneBridge(),
};

function ensureStoreFile(): StoreData {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(STORE_FILE)) {
      const fresh = structuredClone(DEFAULT_STORE);
      fresh.phoneBridge = createDefaultPhoneBridge();
      fs.writeFileSync(STORE_FILE, JSON.stringify(fresh, null, 2), 'utf-8');
      return fresh;
    }
    const raw = fs.readFileSync(STORE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    const bridge = parsed.phoneBridge
      ? { ...createDefaultPhoneBridge(), ...parsed.phoneBridge }
      : createDefaultPhoneBridge();
    if (!bridge.pairingToken) {
      bridge.pairingToken = crypto.randomBytes(12).toString('hex');
    }
    return {
      products: Array.isArray(parsed.products) ? parsed.products : structuredClone(DEFAULT_STORE.products),
      settings: parsed.settings ? { ...DEFAULT_STORE.settings, ...parsed.settings } : structuredClone(DEFAULT_STORE.settings),
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      phoneBridge: bridge,
    };
  } catch (err) {
    console.error('Failed to read store.json, using defaults:', err);
    return structuredClone(DEFAULT_STORE);
  }
}

let store: StoreData = ensureStoreFile();

// In-memory dedup & per-sender cooldown guards for noisy Android notifications
const recentNotificationHashes = new Map<string, number>();
const senderLastReplyAt = new Map<string, number>();

function saveStore(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to persist store.json:', err);
  }
}

function getReadiness(): IntegrationReadiness {
  return {
    whatsappConfigured: Boolean(
      process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
    ),
    messengerConfigured: Boolean(process.env.MESSENGER_PAGE_ACCESS_TOKEN),
    verifyTokenConfigured: Boolean(process.env.META_VERIFY_TOKEN),
    notificationSecretConfigured: Boolean(process.env.NOTIFICATION_WEBHOOK_SECRET),
  };
}

function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

let aiClient: GoogleGenAI | null = null;
function getAiClient(): GoogleGenAI {
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
        retryOptions: { attempts: 1 },
      },
    } as ConstructorParameters<typeof GoogleGenAI>[0]);
  }
  return aiClient;
}

interface GeneratedReplyResult {
  reply: string;
  matchedProductId: string | null;
  matchedProductName: string | null;
  intent: string;
}

const TONE_MAP: Record<StoreSettings['replyTone'], string> = {
  friendly: 'বন্ধুত্বপূর্ণ, আন্তরিক এবং প্রফেশনাল বাংলা (সালাম বা শুভেচ্ছাসহ সংক্ষিপ্ত উত্তর)।',
  formal: 'মার্জিত, আনুষ্ঠানিক এবং সম্মানজনক বাংলা।',
  concise: 'সরাসরি, অত্যন্ত সংক্ষিপ্ত ও পয়েন্ট-আকারে উত্তর।',
};

function normalizeProductList(products: Product[]): string {
  if (!products.length) return 'বর্তমানে ক্যাটালগে কোনো প্রোডাক্ট যোগ করা হয়নি।';
  return products
    .map((p) => {
      const stockText = p.inStock && p.stock > 0 ? `স্টকে আছে (${p.stock} টি)` : 'স্টক আউট (সাময়িকভাবে শেষ)';
      return [
        `- ID: ${p.id}`,
        `  নাম: ${p.name}`,
        `  SKU: ${p.sku}`,
        `  ক্যাটাগরি: ${p.category}`,
        `  মূল্য: ${p.price} টাকা`,
        `  অবস্থা: ${stockText}`,
        `  ভ্যারিয়েন্ট: ${p.variants || 'উল্লেখ নেই'}`,
        `  বিবরণ: ${p.shortDescription}`,
      ].join('\n');
    })
    .join('\n\n');
}

async function generateProductReply(
  customerMessage: string,
  platform: Platform,
  senderName?: string
): Promise<GeneratedReplyResult> {
  const { settings, products } = store;

  const platformLabel =
    platform === 'whatsapp'
      ? 'WhatsApp'
      : platform === 'messenger'
        ? 'Facebook Messenger'
        : 'ফোন নোটিফিকেশন (WhatsApp/Messenger)';

  const systemInstruction = `আপনি "${settings.shopName}" এর একজন দক্ষ, নির্ভরযোগ্য কাস্টমার সাপোর্ট ও সেলস রিপ্রেজেন্টেটিভ।
কাস্টমারের মেসেজটি এসেছে ${platformLabel} থেকে${senderName ? ` (প্রেরক: ${senderName})` : ''}।

দোকানের তথ্য ও নীতিমালা:
- ডেলিভারি চার্জ (ঢাকার ভেতরে): ${settings.deliveryInsideDhaka} টাকা
- ডেলিভারি চার্জ (ঢাকার বাইরে): ${settings.deliveryOutsideDhaka} টাকা
- ডেলিভারি সময়: ${settings.deliveryTime}
- পেমেন্ট পদ্ধতি: ${settings.paymentMethods}
- সরাসরি যোগাযোগের নম্বর: ${settings.orderPhone}
- কথাবার্তার ধরণ: ${TONE_MAP[settings.replyTone]}
- অতিরিক্ত নির্দেশনা: ${settings.fallbackInstruction}

বর্তমান প্রোডাক্ট ক্যাটালগ:
${normalizeProductList(products)}

কঠোর নিয়ম:
১. শুধুমাত্র উপরের ক্যাটালগ এবং দোকানের তথ্য ব্যবহার করে উত্তর দিন। কোনো দাম বা তথ্য নিজে বানিয়ে বলবেন না।
২. কাস্টমার বাংলায় লিখলে বাংলায়, Banglish-এ লিখলে সহজ বাংলায় (প্রয়োজনে পণ্যের নাম ইংরেজিতে রেখে), এবং ইংরেজিতে লিখলে ইংরেজিতে উত্তর দিন।
৩. হোয়াটসঅ্যাপ বা মেসেঞ্জারে পড়ার জন্য উত্তরটি পরিষ্কার, সংক্ষিপ্ত (সাধারণত ২–৫ লাইন) ও সরাসরি কাজের রাখুন। অপ্রয়োজনীয় ভূমিকা বা মার্কডাউন স্টার চিহ্ন (**) ব্যবহার করবেন না।
৪. যদি কোনো নির্দিষ্ট প্রোডাক্টের সাথে মেলে, তার সঠিক id এবং নাম matchedProductId ও matchedProductName এ দিন, নতুবা null দিন।`;

  let interaction;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      interaction = await getAiClient().interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: customerMessage,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'minimal' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: {
                type: 'string',
                description: 'The exact ready-to-send customer reply message without markdown asterisks.',
              },
              matchedProductId: {
                type: ['string', 'null'],
                description: 'Exact ID of the matching product from the catalog, or null if none matched.',
              },
              matchedProductName: {
                type: ['string', 'null'],
                description: 'Name of the matched product from the catalog, or null if none matched.',
              },
              intent: {
                type: 'string',
                description:
                  'Short Bengali label for customer intent, e.g., দাম জানতে চাওয়া, স্টক যাচাই, ডেলিভারি তথ্য, অর্ডার আগ্রহ, সাধারণ প্রশ্ন.',
              },
            },
            required: ['reply', 'matchedProductId', 'matchedProductName', 'intent'],
          },
        },
      });
      break;
    } catch (err) {
      lastErr = err;
      const errMsg = err instanceof Error ? err.message.toLowerCase() : '';
      const isTransient =
        errMsg.includes('timeout') ||
        errMsg.includes('timed out') ||
        errMsg.includes('503') ||
        errMsg.includes('504') ||
        errMsg.includes('500') ||
        errMsg.includes('unavailable') ||
        errMsg.includes('fetch failed') ||
        errMsg.includes('econnreset');
      if (attempt === 0 && isTransient) {
        await new Promise((resolve) => setTimeout(resolve, 750));
        continue;
      }
      throw err;
    }
  }

  if (!interaction) {
    throw lastErr ?? new Error('Gemini API returned no response.');
  }

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Gemini API returned an empty response.');
  }

  let parsed: GeneratedReplyResult;
  try {
    parsed = JSON.parse(rawText) as GeneratedReplyResult;
  } catch {
    parsed = {
      reply: rawText,
      matchedProductId: null,
      matchedProductName: null,
      intent: 'সাধারণ প্রশ্ন',
    };
  }

  // Cross-check matchedProductId against live catalog
  const matched = parsed.matchedProductId
    ? products.find((p) => p.id === parsed.matchedProductId) ?? null
    : null;

  return {
    reply: String(parsed.reply || '').trim(),
    matchedProductId: matched ? matched.id : null,
    matchedProductName: matched ? matched.name : null,
    intent: String(parsed.intent || 'সাধারণ প্রশ্ন').trim(),
  };
}

function appendLog(log: ReplyLog): void {
  store.logs.unshift(log);
  if (store.logs.length > MAX_LOGS) {
    store.logs = store.logs.slice(0, MAX_LOGS);
  }
  saveStore();
}

async function sendWhatsAppReply(toPhone: string, text: string): Promise<{ ok: boolean; error?: string }> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneId) {
    return { ok: false, error: 'WHATSAPP_ACCESS_TOKEN বা WHATSAPP_PHONE_NUMBER_ID সেট করা নেই।' };
  }
  const resp = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: toPhone,
      type: 'text',
      text: { body: text },
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    return { ok: false, error: `WhatsApp Graph API error (${resp.status}): ${errText.slice(0, 180)}` };
  }
  return { ok: true };
}

async function sendMessengerReply(recipientId: string, text: string): Promise<{ ok: boolean; error?: string }> {
  const token = process.env.MESSENGER_PAGE_ACCESS_TOKEN;
  if (!token) {
    return { ok: false, error: 'MESSENGER_PAGE_ACCESS_TOKEN সেট করা নেই।' };
  }
  const resp = await fetch(`https://graph.facebook.com/v21.0/me/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      recipient: { id: recipientId },
      message: { text },
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    return { ok: false, error: `Messenger Graph API error (${resp.status}): ${errText.slice(0, 180)}` };
  }
  return { ok: true };
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message: 'API Key সঠিক নয় বা অনুমতি নেই। Settings > Secrets প্যানেল থেকে কী যাচাই করুন।',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'দৈনিক কোটা বা রেট লিমিট শেষ হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
    };
  }
  return {
    status: 500,
    message: `উত্তর তৈরি করতে সমস্যা হয়েছে: ${raw.slice(0, 220)}`,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Bootstrap endpoint for dashboard state
  app.get('/api/bootstrap', (_req: Request, res: Response) => {
    res.json({
      products: store.products,
      settings: store.settings,
      logs: store.logs,
      readiness: getReadiness(),
      phoneBridge: store.phoneBridge,
    });
  });

  // Phone bridge live status & polling endpoint
  app.get('/api/phone-bridge/status', (_req: Request, res: Response) => {
    const phoneLogs = store.logs.filter((l) => l.source === 'phone_notification').slice(0, 20);
    res.json({
      phoneBridge: store.phoneBridge,
      recentPhoneLogs: phoneLogs,
    });
  });

  // Update phone bridge rules & filters
  app.put('/api/phone-bridge', (req: Request, res: Response) => {
    const b = req.body ?? {};
    const cooldownRaw = Number(b.cooldownSeconds ?? store.phoneBridge.cooldownSeconds);
    const cooldownSeconds = Number.isNaN(cooldownRaw)
      ? store.phoneBridge.cooldownSeconds
      : Math.min(300, Math.max(0, Math.round(cooldownRaw)));

    store.phoneBridge = {
      ...store.phoneBridge,
      enabled: b.enabled !== undefined ? Boolean(b.enabled) : store.phoneBridge.enabled,
      ignoreGroups:
        b.ignoreGroups !== undefined ? Boolean(b.ignoreGroups) : store.phoneBridge.ignoreGroups,
      cooldownSeconds,
      allowWhatsapp:
        b.allowWhatsapp !== undefined ? Boolean(b.allowWhatsapp) : store.phoneBridge.allowWhatsapp,
      allowWhatsappBusiness:
        b.allowWhatsappBusiness !== undefined
          ? Boolean(b.allowWhatsappBusiness)
          : store.phoneBridge.allowWhatsappBusiness,
      allowMessenger:
        b.allowMessenger !== undefined
          ? Boolean(b.allowMessenger)
          : store.phoneBridge.allowMessenger,
      allowedPages:
        typeof b.allowedPages === 'string'
          ? b.allowedPages.trim().slice(0, 400)
          : store.phoneBridge.allowedPages,
      ignoredContacts:
        typeof b.ignoredContacts === 'string'
          ? b.ignoredContacts.trim().slice(0, 400)
          : store.phoneBridge.ignoredContacts,
    };
    saveStore();
    res.json(store.phoneBridge);
  });

  // Rotate pairing token
  app.post('/api/phone-bridge/rotate-token', (_req: Request, res: Response) => {
    store.phoneBridge = {
      ...store.phoneBridge,
      pairingToken: crypto.randomBytes(12).toString('hex'),
    };
    saveStore();
    res.json(store.phoneBridge);
  });

  // One-click download: Ready MacroDroid setup guide with prefilled live URL
  app.get('/api/phone-bridge/download/macrodroid-guide', (req: Request, res: Response) => {
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
    const host = req.headers.host || `localhost:${PORT}`;
    const baseUrl = process.env.APP_URL?.startsWith('http')
      ? process.env.APP_URL.replace(/\/$/, '')
      : `${proto}://${host}`;
    const url = `${baseUrl}/api/webhooks/notification?token=${store.phoneBridge.pairingToken}&format=text`;
    const content = [
      'বার্তা অটো — MacroDroid রেডি সেটআপ নির্দেশিকা (Android)',
      '======================================================',
      '',
      '১. Play Store থেকে "MacroDroid" ইনস্টল করুন এবং Notification Access অনুমতি দিন।',
      '২. "Add Macro" এ চাপুন:',
      '   - Trigger: Device Events → Notification → Notification Received',
      '     Select Application: WhatsApp, WhatsApp Business, Messenger',
      '     Text Content: Any',
      '',
      '   - Action 1: Web Interactions → HTTP Request',
      '     Request Method: POST',
      `     URL: ${url}`,
      '     Content Type: application/json',
      '     Request Body:',
      '       {"app":"{not_app_package}","sender":"{not_title}","message":"{not_text}"}',
      '     Save HTTP Response in String Variable: barta_reply',
      '',
      '   - Action 2: Applications → Reply to Notification',
      '     Text: {lv=barta_reply}',
      '',
      '৩. Macro টি Save ও Enable করুন। ব্যস — ফোন অনলাইন থাকলে প্রতিটি নোটিফিকেশনে সাথে সাথে অটো রিপ্লাই যাবে।',
      '',
    ].join('\n');

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="barta-auto-macrodroid-setup.txt"');
    res.send(content);
  });

  // One-click download: Complete ready-to-build Android Studio + GitHub Actions APK project ZIP
  app.get('/api/phone-bridge/download/android-project', async (req: Request, res: Response) => {
    try {
      const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
      const host = req.headers.host || `localhost:${PORT}`;
      const requestedOrigin = typeof req.query.origin === 'string' ? req.query.origin.trim() : '';
      const validRequestedOrigin = /^https:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(requestedOrigin)
        ? requestedOrigin
        : '';
      const envAppUrl =
        process.env.APP_URL && /^https?:\/\//.test(process.env.APP_URL)
          ? process.env.APP_URL.replace(/\/$/, '')
          : '';
      const baseUrl = validRequestedOrigin || envAppUrl || `${proto}://${host}`;
      const webhookUrl = `${baseUrl}/api/webhooks/notification?token=${store.phoneBridge.pairingToken}`;

      const zipBuffer = await buildAndroidProjectZip({
        shopName: store.settings.shopName,
        webhookUrl,
        allowWhatsapp: store.phoneBridge.allowWhatsapp,
        allowWhatsappBusiness: store.phoneBridge.allowWhatsappBusiness,
        allowMessenger: store.phoneBridge.allowMessenger,
        ignoreGroups: store.phoneBridge.ignoreGroups,
        allowedPages: store.phoneBridge.allowedPages,
        ignoredContacts: store.phoneBridge.ignoredContacts,
        cooldownSeconds: store.phoneBridge.cooldownSeconds,
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="barta-auto-android-apk.zip"');
      res.send(zipBuffer);
    } catch (err) {
      console.error('Failed to build Android project ZIP:', err);
      res.status(500).json({ error: 'Android প্রজেক্ট ZIP তৈরি করা যায়নি।' });
    }
  });

  // One-click download: Ready Android Kotlin NotificationListenerService source
  app.get('/api/phone-bridge/download/android-service', (req: Request, res: Response) => {
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
    const host = req.headers.host || `localhost:${PORT}`;
    const baseUrl = process.env.APP_URL?.startsWith('http')
      ? process.env.APP_URL.replace(/\/$/, '')
      : `${proto}://${host}`;
    const endpoint = `${baseUrl}/api/webhooks/notification?token=${store.phoneBridge.pairingToken}`;

    const kotlinCode = `package com.bartaauto.bridge

import android.app.Notification
import android.app.RemoteInput
import android.content.Intent
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Barta Auto — Standalone Android Notification Auto-Reply Service
 * Endpoint pre-configured for your store.
 * Enable Notification Access in Android Settings after installing.
 */
class BartaNotificationService : NotificationListenerService() {

    private val executor = Executors.newSingleThreadExecutor()
    private val webhookUrl = "${endpoint}"
    private val allowedPackages = setOf(
        "com.whatsapp",
        "com.whatsapp.w4b",
        "com.facebook.orca"
    )

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val pkg = sbn.packageName ?: return
        if (!allowedPackages.contains(pkg)) return

        val extras = sbn.notification.extras ?: return
        val sender = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim() ?: return
        val message = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim() ?: return
        val isGroup = extras.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION, false)
        if (message.isEmpty()) return

        val replyAction = findReplyAction(sbn.notification) ?: return

        executor.execute {
            try {
                val payload = JSONObject().apply {
                    put("app", pkg)
                    put("sender", sender)
                    put("message", message)
                    put("isGroup", isGroup)
                }

                val conn = (URL(webhookUrl).openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 8000
                    readTimeout = 15000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                }

                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                    writer.write(payload.toString())
                    writer.flush()
                }

                if (conn.responseCode in 200..299) {
                    val body = conn.inputStream.bufferedReader(Charsets.UTF_8).readText()
                    val json = JSONObject(body)
                    val replyText = json.optString("reply", "").trim()
                    if (replyText.isNotEmpty() && !json.optBoolean("skipped", false)) {
                        sendDirectReply(replyAction, replyText)
                    }
                }
                conn.disconnect()
            } catch (e: Exception) {
                e.printStackTrace()
            }
        }
    }

    private fun findReplyAction(notification: Notification): Notification.Action? {
        val actions = notification.actions ?: return null
        return actions.firstOrNull { action ->
            val inputs = action.remoteInputs
            inputs != null && inputs.any { it.allowFreeFormInput }
        }
    }

    private fun sendDirectReply(action: Notification.Action, replyText: String) {
        val remoteInputs = action.remoteInputs ?: return
        val intent = Intent()
        val bundle = Bundle()
        for (input in remoteInputs) {
            bundle.putCharSequence(input.resultKey, replyText)
        }
        RemoteInput.addResultsToIntent(remoteInputs, intent, bundle)
        action.actionIntent.send(this, 0, intent)
    }

    override fun onDestroy() {
        executor.shutdown()
        super.onDestroy()
    }
}
`;

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="BartaNotificationService.kt"');
    res.send(kotlinCode);
  });

  // Live simulator endpoint using Gemini Interactions API
  app.post('/api/simulate', async (req: Request, res: Response) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const platformRaw = req.body?.platform;
    const platform: Platform =
      platformRaw === 'messenger'
        ? 'messenger'
        : platformRaw === 'notification'
          ? 'notification'
          : 'whatsapp';
    const senderName =
      typeof req.body?.senderName === 'string' && req.body.senderName.trim()
        ? req.body.senderName.trim().slice(0, 60)
        : 'কাস্টমার (টেস্ট)';

    if (!message || message.length > 1000) {
      res.status(400).json({ error: 'অনুগ্রহ করে ১–১০০০ অক্ষরের মধ্যে একটি মেসেজ লিখুন।' });
      return;
    }

    const startedAt = Date.now();
    try {
      const result = await generateProductReply(message, platform, senderName);
      const latencyMs = Date.now() - startedAt;
      const logEntry: ReplyLog = {
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        timestamp: new Date().toISOString(),
        platform,
        source: 'simulator',
        senderName,
        customerMessage: message,
        replyMessage: result.reply,
        matchedProductId: result.matchedProductId,
        matchedProductName: result.matchedProductName,
        intent: result.intent,
        latencyMs,
        status: 'simulated',
      };
      appendLog(logEntry);

      const sampleWebhookPayload =
        platform === 'whatsapp'
          ? {
              object: 'whatsapp_business_account',
              entry: [
                {
                  changes: [
                    {
                      field: 'messages',
                      value: {
                        messages: [
                          {
                            from: '8801700000000',
                            type: 'text',
                            text: { body: message },
                          },
                        ],
                      },
                    },
                  ],
                },
              ],
            }
          : platform === 'messenger'
            ? {
                object: 'page',
                entry: [
                  {
                    messaging: [
                      {
                        sender: { id: 'PSID_DEMO_12345' },
                        message: { text: message },
                      },
                    ],
                  },
                ],
              }
            : {
                app: 'whatsapp',
                sender: senderName,
                message,
              };

      res.json({
        log: logEntry,
        webhookPayload: sampleWebhookPayload,
      });
    } catch (err) {
      console.error('Simulation error:', err);
      const { status, message: errMsg } = formatGeminiError(err);
      res.status(status).json({ error: errMsg });
    }
  });

  // Real Meta Webhook Verification (WhatsApp + Messenger)
  app.get('/api/webhooks/meta', (req: Request, res: Response) => {
    const mode = req.query['hub.mode'];
    const token = String(req.query['hub.verify_token'] ?? '');
    const challenge = String(req.query['hub.challenge'] ?? '');
    const expectedToken = process.env.META_VERIFY_TOKEN || '';

    if (!expectedToken) {
      res.status(503).send('META_VERIFY_TOKEN is not configured on the server.');
      return;
    }

    if (mode === 'subscribe' && safeCompare(token, expectedToken)) {
      res.status(200).send(challenge);
      return;
    }

    res.sendStatus(403);
  });

  // Real Meta Webhook Event Receiver (WhatsApp Cloud API + Messenger Platform)
  app.post('/api/webhooks/meta', async (req: Request, res: Response) => {
    const body = req.body;
    if (!body || typeof body !== 'object') {
      res.sendStatus(400);
      return;
    }

    // Acknowledge Meta immediately
    res.sendStatus(200);

    if (!store.settings.autoReplyEnabled) {
      return;
    }

    // Handle WhatsApp Business Cloud API payload
    if (body.object === 'whatsapp_business_account' && Array.isArray(body.entry)) {
      for (const entry of body.entry) {
        const changes = Array.isArray(entry?.changes) ? entry.changes : [];
        for (const change of changes) {
          const messages = Array.isArray(change?.value?.messages) ? change.value.messages : [];
          const contacts = Array.isArray(change?.value?.contacts) ? change.value.contacts : [];
          for (const msg of messages) {
            if (msg?.type !== 'text' || !msg?.text?.body || !msg?.from) continue;
            const senderPhone = String(msg.from);
            const senderName = String(contacts[0]?.profile?.name || senderPhone);
            const textBody = String(msg.text.body).slice(0, 1000);
            const startedAt = Date.now();
            try {
              const generated = await generateProductReply(textBody, 'whatsapp', senderName);
              const sendRes = await sendWhatsAppReply(senderPhone, generated.reply);
              appendLog({
                id: `log-${crypto.randomUUID().slice(0, 8)}`,
                timestamp: new Date().toISOString(),
                platform: 'whatsapp',
                source: 'meta_webhook',
                senderName,
                customerMessage: textBody,
                replyMessage: generated.reply,
                matchedProductId: generated.matchedProductId,
                matchedProductName: generated.matchedProductName,
                intent: generated.intent,
                latencyMs: Date.now() - startedAt,
                status: sendRes.ok ? 'sent' : 'logged',
                errorMessage: sendRes.ok ? undefined : sendRes.error,
              });
            } catch (err) {
              console.error('WhatsApp webhook processing error:', err);
              const { message: errMsg } = formatGeminiError(err);
              appendLog({
                id: `log-${crypto.randomUUID().slice(0, 8)}`,
                timestamp: new Date().toISOString(),
                platform: 'whatsapp',
                source: 'meta_webhook',
                senderName,
                customerMessage: textBody,
                replyMessage: '',
                matchedProductId: null,
                matchedProductName: null,
                intent: 'ত্রুটি',
                latencyMs: Date.now() - startedAt,
                status: 'failed',
                errorMessage: errMsg,
              });
            }
          }
        }
      }
    }

    // Handle Facebook Messenger Platform payload
    if (body.object === 'page' && Array.isArray(body.entry)) {
      for (const entry of body.entry) {
        const events = Array.isArray(entry?.messaging) ? entry.messaging : [];
        for (const event of events) {
          if (event?.message?.is_echo) continue;
          const senderId = event?.sender?.id ? String(event.sender.id) : '';
          const textBody = event?.message?.text ? String(event.message.text).slice(0, 1000) : '';
          if (!senderId || !textBody) continue;
          const startedAt = Date.now();
          try {
            const generated = await generateProductReply(textBody, 'messenger', `Messenger ${senderId.slice(-4)}`);
            const sendRes = await sendMessengerReply(senderId, generated.reply);
            appendLog({
              id: `log-${crypto.randomUUID().slice(0, 8)}`,
              timestamp: new Date().toISOString(),
              platform: 'messenger',
              source: 'meta_webhook',
              senderName: `User ${senderId.slice(-4)}`,
              customerMessage: textBody,
              replyMessage: generated.reply,
              matchedProductId: generated.matchedProductId,
              matchedProductName: generated.matchedProductName,
              intent: generated.intent,
              latencyMs: Date.now() - startedAt,
              status: sendRes.ok ? 'sent' : 'logged',
              errorMessage: sendRes.ok ? undefined : sendRes.error,
            });
          } catch (err) {
            console.error('Messenger webhook processing error:', err);
            const { message: errMsg } = formatGeminiError(err);
            appendLog({
              id: `log-${crypto.randomUUID().slice(0, 8)}`,
              timestamp: new Date().toISOString(),
              platform: 'messenger',
              source: 'meta_webhook',
              senderName: `User ${senderId.slice(-4)}`,
              customerMessage: textBody,
              replyMessage: '',
              matchedProductId: null,
              matchedProductName: null,
              intent: 'ত্রুটি',
              latencyMs: Date.now() - startedAt,
              status: 'failed',
              errorMessage: errMsg,
            });
          }
        }
      }
    }
  });

  // Real Android Notification Listener / AutoResponder WA / MacroDroid / Tasker webhook
  app.post('/api/webhooks/notification', async (req: Request, res: Response) => {
    const body = req.body ?? {};
    const format = String(req.query.format ?? '').toLowerCase();

    // Authenticate via env secret (if set) OR dashboard pairing token
    const envSecret = process.env.NOTIFICATION_WEBHOOK_SECRET || '';
    const providedToken = String(
      req.query.token ??
        req.headers['x-webhook-secret'] ??
        body?.secret ??
        body?.token ??
        ''
    );

    const expectedToken = envSecret || store.phoneBridge.pairingToken;
    if (expectedToken && (!providedToken || !safeCompare(providedToken, expectedToken))) {
      res.status(401).json({ error: 'টোকেনটি সঠিক নয়। ড্যাশবোর্ড থেকে নতুন URL কপি করুন।' });
      return;
    }

    // Parse AutoResponder WA/Messenger format ({ query: { sender, message, isGroup }, appPackageName })
    // as well as MacroDroid/Tasker/Custom format ({ app, sender, title, message, text })
    const queryObj = body?.query && typeof body.query === 'object' ? body.query : null;
    const rawMessage = queryObj?.message ?? body?.message ?? body?.text ?? '';
    const rawSender = queryObj?.sender ?? body?.sender ?? body?.title ?? '';
    const rawApp = String(
      body?.appPackageName ?? body?.messengerPackageName ?? body?.app ?? ''
    ).toLowerCase();
    const isGroup = Boolean(queryObj?.isGroup ?? body?.isGroup ?? false);

    const message = typeof rawMessage === 'string' ? rawMessage.trim() : '';
    const senderName =
      typeof rawSender === 'string' && rawSender.trim()
        ? rawSender.trim().slice(0, 80)
        : 'ফোন নোটিফিকেশন';

    const platform: Platform = rawApp.includes('orca') || rawApp.includes('messenger') || rawApp.includes('facebook')
      ? 'messenger'
      : rawApp.includes('whatsapp') || rawApp.includes('w4b')
        ? 'whatsapp'
        : 'notification';

    if (!message || message.length > 1000) {
      res.status(400).json({ error: 'Valid "message" text (1-1000 chars) is required.' });
      return;
    }

    // Update live connection timestamp
    store.phoneBridge.lastPingAt = new Date().toISOString();
    store.phoneBridge.lastSender = senderName;
    store.phoneBridge.lastApp =
      platform === 'whatsapp' ? 'WhatsApp' : platform === 'messenger' ? 'Messenger' : 'Notification';
    saveStore();

    // Respect global & bridge pause switches
    if (!store.settings.autoReplyEnabled || !store.phoneBridge.enabled) {
      if (format === 'text') {
        res.type('text/plain').send('');
        return;
      }
      res.status(200).json({
        skipped: true,
        reason: 'Phone auto-reply is paused.',
        reply: '',
        replies: [],
      });
      return;
    }

    // Bypass app/page/dedup/cooldown filters when running explicit test ping
    const isTestPing = Boolean(body?.isTest);
    const isWhatsappBusiness = rawApp.includes('w4b');

    if (!isTestPing) {
      // Respect app filters (WhatsApp vs WhatsApp Business vs Messenger)
      if (isWhatsappBusiness && !store.phoneBridge.allowWhatsappBusiness) {
        res.status(200).json({ skipped: true, reason: 'WhatsApp Business replies disabled.', reply: '', replies: [] });
        return;
      }
      if (platform === 'whatsapp' && !isWhatsappBusiness && !store.phoneBridge.allowWhatsapp) {
        res.status(200).json({ skipped: true, reason: 'WhatsApp replies disabled.', reply: '', replies: [] });
        return;
      }
      if (platform === 'messenger' && !store.phoneBridge.allowMessenger) {
        res.status(200).json({ skipped: true, reason: 'Messenger replies disabled.', reply: '', replies: [] });
        return;
      }

      // Respect group ignore filter
      if (isGroup && store.phoneBridge.ignoreGroups) {
        res.status(200).json({ skipped: true, reason: 'Group notifications ignored.', reply: '', replies: [] });
        return;
      }

      // Respect specific Page/account allowlist & contact blocklist
      const contextText = `${senderName} ${String(body?.context ?? body?.title ?? '')}`.toLowerCase();
      const allowList = (store.phoneBridge.allowedPages || '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (allowList.length > 0 && !allowList.some((token) => contextText.includes(token))) {
        res.status(200).json({
          skipped: true,
          reason: `নির্দিষ্ট পেইজ/চ্যাট তালিকার বাইরে (${senderName}).`,
          reply: '',
          replies: [],
        });
        return;
      }

      const blockList = (store.phoneBridge.ignoredContacts || '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (blockList.length > 0 && blockList.some((token) => contextText.includes(token))) {
        res.status(200).json({
          skipped: true,
          reason: `ব্লক করা তালিকাভুক্ত চ্যাট (${senderName}).`,
          reply: '',
          replies: [],
        });
        return;
      }
    }

    const now = Date.now();
    const senderKey = `${platform}|${senderName}`;
    const dedupKey = `${platform}|${senderName}|${message}`;
    if (!isTestPing) {
      const lastSameMsg = recentNotificationHashes.get(dedupKey);
      if (lastSameMsg && now - lastSameMsg < 10_000) {
        res.status(200).json({ skipped: true, reason: 'Duplicate notification ignored.', reply: '', replies: [] });
        return;
      }

      const cooldownMs = Math.max(0, store.phoneBridge.cooldownSeconds) * 1000;
      const lastReplyTime = senderLastReplyAt.get(senderKey);
      if (cooldownMs > 0 && lastReplyTime && now - lastReplyTime < cooldownMs) {
        res.status(200).json({
          skipped: true,
          reason: `Sender cooldown active (${store.phoneBridge.cooldownSeconds}s).`,
          reply: '',
          replies: [],
        });
        return;
      }

      if (recentNotificationHashes.size > 500) recentNotificationHashes.clear();
      if (senderLastReplyAt.size > 500) senderLastReplyAt.clear();
    }

    const startedAt = Date.now();
    try {
      const generated = await generateProductReply(message, platform, senderName);
      if (!isTestPing) {
        const doneAt = Date.now();
        recentNotificationHashes.set(dedupKey, doneAt);
        senderLastReplyAt.set(senderKey, doneAt);
      }
      appendLog({
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        timestamp: new Date().toISOString(),
        platform,
        source: 'phone_notification',
        senderName,
        customerMessage: message,
        replyMessage: generated.reply,
        matchedProductId: generated.matchedProductId,
        matchedProductName: generated.matchedProductName,
        intent: generated.intent,
        latencyMs: Date.now() - startedAt,
        status: 'sent',
      });

      if (format === 'text') {
        res.type('text/plain; charset=utf-8').send(generated.reply);
        return;
      }

      // Compatible with AutoResponder WA/Messenger ({ replies: [{ message }] }),
      // MacroDroid / Tasker / Custom Kotlin APK ({ reply })
      res.json({
        reply: generated.reply,
        matchedProductName: generated.matchedProductName,
        intent: generated.intent,
        replies: [{ message: generated.reply }],
      });
    } catch (err) {
      console.error('Notification webhook error:', err);
      const { status, message: errMsg } = formatGeminiError(err);
      res.status(status).json({ error: errMsg });
    }
  });

  // Product Catalog CRUD
  app.post('/api/products', (req: Request, res: Response) => {
    const b = req.body ?? {};
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    const price = Number(b.price);
    const stock = Number(b.stock ?? 0);

    if (!name || Number.isNaN(price) || price < 0) {
      res.status(400).json({ error: 'প্রোডাক্টের নাম এবং সঠিক মূল্য প্রদান করুন।' });
      return;
    }

    const newProduct: Product = {
      id: `prod-${crypto.randomUUID().slice(0, 8)}`,
      name: name.slice(0, 120),
      sku: String(b.sku || `SKU-${Math.floor(1000 + Math.random() * 9000)}`).trim().slice(0, 40),
      category: String(b.category || 'সাধারণ').trim().slice(0, 60),
      price: Math.round(price),
      stock: Math.max(0, Math.round(Number.isNaN(stock) ? 0 : stock)),
      inStock: b.inStock !== undefined ? Boolean(b.inStock) : stock > 0,
      shortDescription: String(b.shortDescription || '').trim().slice(0, 500),
      variants: String(b.variants || '').trim().slice(0, 200),
      imageUrl: typeof b.imageUrl === 'string' && b.imageUrl.startsWith('/') ? b.imageUrl : undefined,
    };

    store.products.unshift(newProduct);
    saveStore();
    res.status(201).json(newProduct);
  });

  app.put('/api/products/:id', (req: Request, res: Response) => {
    const idx = store.products.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'প্রোডাক্ট পাওয়া যায়নি।' });
      return;
    }

    const existing = store.products[idx];
    const b = req.body ?? {};
    const price = b.price !== undefined ? Number(b.price) : existing.price;
    const stock = b.stock !== undefined ? Number(b.stock) : existing.stock;

    if (Number.isNaN(price) || price < 0) {
      res.status(400).json({ error: 'সঠিক মূল্য প্রদান করুন।' });
      return;
    }

    const updated: Product = {
      ...existing,
      name: typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 120) : existing.name,
      sku: typeof b.sku === 'string' ? b.sku.trim().slice(0, 40) : existing.sku,
      category: typeof b.category === 'string' ? b.category.trim().slice(0, 60) : existing.category,
      price: Math.round(price),
      stock: Math.max(0, Math.round(Number.isNaN(stock) ? existing.stock : stock)),
      inStock: b.inStock !== undefined ? Boolean(b.inStock) : existing.inStock,
      shortDescription:
        typeof b.shortDescription === 'string'
          ? b.shortDescription.trim().slice(0, 500)
          : existing.shortDescription,
      variants: typeof b.variants === 'string' ? b.variants.trim().slice(0, 200) : existing.variants,
    };

    store.products[idx] = updated;
    saveStore();
    res.json(updated);
  });

  app.delete('/api/products/:id', (req: Request, res: Response) => {
    const before = store.products.length;
    store.products = store.products.filter((p) => p.id !== req.params.id);
    if (store.products.length === before) {
      res.status(404).json({ error: 'প্রোডাক্ট পাওয়া যায়নি।' });
      return;
    }
    saveStore();
    res.json({ ok: true });
  });

  // Settings update
  app.put('/api/settings', (req: Request, res: Response) => {
    const b = req.body ?? {};
    const validTones: StoreSettings['replyTone'][] = ['friendly', 'formal', 'concise'];
    const tone: StoreSettings['replyTone'] = validTones.includes(b.replyTone)
      ? b.replyTone
      : store.settings.replyTone;

    store.settings = {
      shopName:
        typeof b.shopName === 'string' && b.shopName.trim()
          ? b.shopName.trim().slice(0, 80)
          : store.settings.shopName,
      deliveryInsideDhaka: Math.max(
        0,
        Math.round(Number(b.deliveryInsideDhaka ?? store.settings.deliveryInsideDhaka))
      ),
      deliveryOutsideDhaka: Math.max(
        0,
        Math.round(Number(b.deliveryOutsideDhaka ?? store.settings.deliveryOutsideDhaka))
      ),
      deliveryTime:
        typeof b.deliveryTime === 'string'
          ? b.deliveryTime.trim().slice(0, 140)
          : store.settings.deliveryTime,
      paymentMethods:
        typeof b.paymentMethods === 'string'
          ? b.paymentMethods.trim().slice(0, 160)
          : store.settings.paymentMethods,
      orderPhone:
        typeof b.orderPhone === 'string'
          ? b.orderPhone.trim().slice(0, 40)
          : store.settings.orderPhone,
      replyTone: tone,
      fallbackInstruction:
        typeof b.fallbackInstruction === 'string'
          ? b.fallbackInstruction.trim().slice(0, 400)
          : store.settings.fallbackInstruction,
      autoReplyEnabled:
        b.autoReplyEnabled !== undefined
          ? Boolean(b.autoReplyEnabled)
          : store.settings.autoReplyEnabled,
    };

    saveStore();
    res.json(store.settings);
  });

  // Clear logs
  app.delete('/api/logs', (_req: Request, res: Response) => {
    store.logs = [];
    saveStore();
    res.json({ ok: true });
  });

  // In-app Android APK update checker & direct downloader (GitHub Releases + optional private GITHUB_TOKEN)
  interface CachedUpdateMeta {
    fetchedAt: number;
    versionCode: number;
    versionName: string;
    tagName: string;
    releaseNotes: string;
    githubReleaseUrl: string;
    assetApiUrl: string | null;
    browserDownloadUrl: string | null;
    sizeBytes: number;
    publishedAt: string | null;
    canDirectDownload: boolean;
  }

  let cachedUpdateMeta: CachedUpdateMeta | null = null;
  const UPDATE_CACHE_MS = 120_000;

  function getLocalGradleVersion(): { versionCode: number; versionName: string } {
    try {
      const gradlePath = path.resolve(process.cwd(), 'android-apk/app/build.gradle.kts');
      const raw = fs.readFileSync(gradlePath, 'utf8');
      const codeMatch = raw.match(/versionCode\s*=\s*(\d+)/);
      const nameMatch = raw.match(/versionName\s*=\s*"([^"]+)"/);
      return {
        versionCode: codeMatch ? Number(codeMatch[1]) : 1,
        versionName: nameMatch ? nameMatch[1] : '1.0.0',
      };
    } catch {
      return { versionCode: 1, versionName: '1.0.0' };
    }
  }

  async function fetchLatestReleaseMeta(forceRefresh = false): Promise<CachedUpdateMeta> {
    if (!forceRefresh && cachedUpdateMeta && Date.now() - cachedUpdateMeta.fetchedAt < UPDATE_CACHE_MS) {
      return cachedUpdateMeta;
    }

    const repo = (process.env.GITHUB_REPO || 'techpointitbd-star/BARTA-AUTO').trim();
    const ghToken = (process.env.GITHUB_TOKEN || '').trim();
    const directOverrideUrl = (process.env.APP_UPDATE_APK_URL || '').trim();
    const validDirectOverride = directOverrideUrl.startsWith('https://') ? directOverrideUrl : '';

    const localVer = getLocalGradleVersion();
    const envCode = Number(process.env.APP_LATEST_VERSION_CODE || 0);
    const envName = (process.env.APP_LATEST_VERSION_NAME || '').trim();
    const fallbackReleaseUrl = `https://github.com/${repo}/releases/latest`;

    let meta: CachedUpdateMeta = {
      fetchedAt: Date.now(),
      versionCode: envCode > 0 ? envCode : localVer.versionCode,
      versionName: envName || localVer.versionName,
      tagName: `v${envName || localVer.versionName}`,
      releaseNotes: 'নতুন আপডেট পাওয়া যাচ্ছে। টাইমআউট সমাধান ও ইন-অ্যাপ আপডেট সিস্টেম যুক্ত হয়েছে।',
      githubReleaseUrl: fallbackReleaseUrl,
      assetApiUrl: null,
      browserDownloadUrl: validDirectOverride || null,
      sizeBytes: 0,
      publishedAt: null,
      canDirectDownload: Boolean(validDirectOverride),
    };

    try {
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'barta-auto-server',
      };
      if (ghToken) {
        headers.Authorization = `Bearer ${ghToken}`;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const ghRes = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (ghRes.ok) {
        const rel = (await ghRes.json()) as {
          tag_name?: string;
          name?: string;
          body?: string;
          html_url?: string;
          published_at?: string;
          assets?: Array<{
            name?: string;
            size?: number;
            url?: string;
            browser_download_url?: string;
          }>;
        };

        const bodyText = rel.body || '';
        const codeInBody = bodyText.match(/VERSION_CODE\s*[:=]\s*(\d+)/i);
        const codeInTag = (rel.tag_name || '').match(/[-_]b(\d+)$/i);
        const parsedCode = codeInBody
          ? Number(codeInBody[1])
          : codeInTag
            ? Number(codeInTag[1])
            : envCode > 0
              ? envCode
              : localVer.versionCode;

        const cleanTagName = (rel.tag_name || '')
          .replace(/^v/i, '')
          .replace(/[-_]b\d+$/i, '')
          .trim();

        const apkAsset = (rel.assets || []).find((a) => (a.name || '').toLowerCase().endsWith('.apk'));
        const cleanNotes = bodyText
          .replace(/VERSION_CODE\s*[:=]\s*\d+/gi, '')
          .trim()
          .slice(0, 500);

        meta = {
          fetchedAt: Date.now(),
          versionCode: parsedCode > 0 ? parsedCode : localVer.versionCode,
          versionName: cleanTagName || envName || localVer.versionName,
          tagName: rel.tag_name || `v${localVer.versionName}`,
          releaseNotes: cleanNotes || meta.releaseNotes,
          githubReleaseUrl: rel.html_url || fallbackReleaseUrl,
          assetApiUrl: apkAsset?.url || null,
          browserDownloadUrl: validDirectOverride || apkAsset?.browser_download_url || null,
          sizeBytes: apkAsset?.size || 0,
          publishedAt: rel.published_at || null,
          canDirectDownload: Boolean(validDirectOverride || (apkAsset && (ghToken || apkAsset.browser_download_url))),
        };
      }
    } catch {
      // Keep fallback metadata silently when GitHub API is unreachable or repo is private without token
    }

    cachedUpdateMeta = meta;
    return meta;
  }

  app.get('/api/app-update/latest', async (req: Request, res: Response) => {
    const force = req.query.refresh === '1';
    const meta = await fetchLatestReleaseMeta(force);

    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
    const host = req.headers.host || `localhost:${PORT}`;
    const envAppUrl =
      process.env.APP_URL && /^https?:\/\//.test(process.env.APP_URL)
        ? process.env.APP_URL.replace(/\/$/, '')
        : '';
    const baseUrl = envAppUrl || `${proto}://${host}`;

    res.json({
      versionCode: meta.versionCode,
      versionName: meta.versionName,
      tagName: meta.tagName,
      releaseNotes: meta.releaseNotes,
      downloadUrl: `${baseUrl}/api/app-update/apk`,
      githubReleaseUrl: meta.githubReleaseUrl,
      canDirectDownload: meta.canDirectDownload,
      sizeBytes: meta.sizeBytes,
      publishedAt: meta.publishedAt,
    });
  });

  app.get('/api/app-update/apk', async (_req: Request, res: Response) => {
    const meta = await fetchLatestReleaseMeta(false);
    const ghToken = (process.env.GITHUB_TOKEN || '').trim();
    const directOverrideUrl = (process.env.APP_UPDATE_APK_URL || '').trim();

    try {
      const targetUrl = directOverrideUrl.startsWith('https://')
        ? directOverrideUrl
        : ghToken && meta.assetApiUrl
          ? meta.assetApiUrl
          : meta.browserDownloadUrl;

      if (!targetUrl) {
        res.status(404).json({
          error:
            'এখনো সরাসরি ডাউনলোডের APK রিলিজ পাওয়া যায়নি। GitHub রিপোজিটরিটি Private হলে সার্ভারে GITHUB_TOKEN দিন অথবা Releases থেকে একবার ডাউনলোড করুন।',
          githubReleaseUrl: meta.githubReleaseUrl,
        });
        return;
      }

      const headers: Record<string, string> = {
        'User-Agent': 'barta-auto-server',
      };
      if (ghToken && targetUrl === meta.assetApiUrl) {
        headers.Authorization = `Bearer ${ghToken}`;
        headers.Accept = 'application/octet-stream';
      } else {
        headers.Accept = 'application/vnd.android.package-archive, application/octet-stream, */*';
      }

      const upstream = await fetch(targetUrl, {
        headers,
        redirect: 'follow',
      });

      if (!upstream.ok || !upstream.body) {
        res.status(upstream.status === 404 ? 404 : 502).json({
          error:
            'GitHub থেকে APK ডাউনলোড করা যায়নি। রিপোজিটরি Private হলে GitHub Token সেট করুন অথবা নিচের লিংক থেকে রিলিজ পেজ খুলুন।',
          githubReleaseUrl: meta.githubReleaseUrl,
        });
        return;
      }

      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="barta-auto-v${meta.versionName}.apk"`
      );
      const contentLen = upstream.headers.get('content-length');
      if (contentLen) {
        res.setHeader('Content-Length', contentLen);
      }

      const nodeStream = Readable.fromWeb(upstream.body as unknown as NodeReadableStream<Uint8Array>);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      console.error('APK update proxy error:', err);
      res.status(502).json({
        error: 'APK আপডেট সার্ভারের সাথে সংযোগ করা যায়নি।',
        githubReleaseUrl: meta.githubReleaseUrl,
      });
    }
  });

  // Fast health check route for Cloud Run
  app.get('/healthz', (_req: Request, res: Response) => {
    res.status(200).send('ok');
  });

  // Vite middlewares in dev / static files in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Barta Auto server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
