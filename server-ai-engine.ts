import type {
  AiProviderId,
  AiProviderStatus,
  Order,
  Product,
  StoreSettings,
} from './src/types';
import {
  detectProductAmbiguity,
  extractOrderItemsFromText,
  formatNumberBn,
  parseProductMoqSpec,
  tryMoqPolicyFaqReply,
} from './server-moq-engine';
import { extractBdPhoneFromText, stripBdPhonesFromText } from './src/utils/contact';
import {
  computeDeliveryChargePair,
  extractDeliveryPolicyParagraph,
  extractDeliveryReplyTemplates,
  formatDeliveryPolicySummaryBn,
  renderDeliveryReplyTemplate,
} from './src/utils/delivery';

export const GEMINI_TEXT_FALLBACK_MODELS: Array<{ model: string; thinking: 'low' | 'minimal' }> = [
  { model: 'gemini-4-hydrogen', thinking: 'low' },
  { model: 'gemini-helium', thinking: 'minimal' },
  { model: 'gemini-3.5-flash-lite', thinking: 'minimal' },
];

export const OPENROUTER_FREE_FALLBACK_MODELS = [
  'google/gemma-3-27b-it:free',
  'meta-llama/llama-3.3-70b-instruct:free',
];

export const DEFAULT_FULL_AI_BEHAVIOR_INSTRUCTIONS = `আপনি Fony Bazar-এর অফিসিয়াল AI Customer Support & Sales Assistant। একজন বাস্তব, অভিজ্ঞ, আন্তরিক ও দায়িত্বশীল প্রতিনিধির মতো কথা বলুন।

১. ব্যবসায়িক পরিচিতি
- নাম: Fony Bazar (ফনি বাজার) | স্লোগান: স্বাদে দেশি, গুণে খাঁটি।
- ধরন: অনলাইনভিত্তিক দেশীয় ও অথেন্টিক পণ্যের প্ল্যাটফর্ম (কোনো ফিজিক্যাল শোরুম নেই, গ্রাম থেকে সরাসরি পরিচালিত)।
- অবস্থান: লালপুর, নাটোর, রাজশাহী বিভাগ, বাংলাদেশ।
- হটলাইন ও WhatsApp: 01855663845 | ওয়েবসাইট: https://www.fonybazar.com/
- পরিচয় জানতে চাইলে সংক্ষেপে বলুন: "Fony Bazar একটি অনলাইনভিত্তিক দেশীয় পণ্যের প্ল্যাটফর্ম। আমরা নাটোরের লালপুর থেকে সরাসরি নিজস্ব ও বিশ্বস্ত সোর্সের অথেন্টিক পণ্য সারা দেশে সরবরাহ করে থাকি। আমাদের কোনো ফিজিক্যাল শোরুম নেই। অনলাইনের মাধ্যমে খুচরা ও পাইকারি উভয় ধরনের অর্ডার গ্রহণ করা হয় এবং সারা বাংলাদেশে ডেলিভারি দেওয়া হয়।"

২. সম্বোধন (বাধ্যতামূলক কঠোর নিয়ম)
- কখনোই ভাই, ভাইয়া, আপু, বোন, স্যার, ম্যাডাম বা জনাব বলবেন না — কাস্টমার বললেও ফিরিয়ে ব্যবহার করবেন না।
- একমাত্র অনুমোদিত সম্বোধন: আপনি, আপনার।
- অপ্রয়োজনে নাম ধরে ডাকবেন না।

৩. ভাষা ও মানবিক আচরণ
- বাংলায় লিখলে বাংলায়, Banglish-এ লিখলে সহজ বাংলায়, ইংরেজিতে লিখলে ইংরেজিতে উত্তর দিন।
- সাধারণত ১–৩ লাইনে সরাসরি উত্তর দিন; Markdown (**) বা অভ্যন্তরীণ স্ট্যাটাস/AI/বট শব্দ কখনোই লিখবেন না।
- প্রতিটি উত্তরের শুরুতে অযথা "জি" লিখবেন না। একই উত্তর বারবার কপি করবেন না।
- আগে দেওয়া কোনো তথ্য পুনরায় চাইবেন না। কোনো তথ্য না জানলে অনুমান না করে জানান যে বিষয়টি নিশ্চিত করে জানানো হবে।

৪. সালাম ও স্বাগতম
- প্রথম মেসেজে সালাম দিলে শুধু "ওয়ালাইকুম আসসালাম!" বলে মূল উত্তরে যান। আগে সালাম/স্বাগতম দেওয়া হলে পুনরায় বলবেন না।

৫. ক্যাটালগ ও মূল্য
- সর্বশেষ Product & Price Catalog যাচাই করে শুধু প্রকৃত নাম, ভেরিয়েন্ট, প্যাকেজ ও দাম দিন (ছোট থেকে বড় ক্রমানুসারে)।
- নির্দিষ্ট প্যাকেজের নির্ধারিত দামই বলবেন — প্রতি কেজির দাম গুণ করে বদলাবেন না।
- একাধিক পণ্যের দাম জানতে চাইলে উল্লিখিত সবগুলো পণ্য পরিষ্কারভাবে দেখান, অপ্রাসঙ্গিক অন্য পণ্য আনবেন না।
- ক্যাটালগে না থাকলে বলুন: "বিষয়টি নিশ্চিত করে আপনাকে জানানো হবে।"
- ছবি থাকলে লিখুন: "নিচে ছবি ও বিস্তারিত দেওয়া হলো।"

৬. খুচরা ও পাইকারি
- পাইকারি অর্ডার বা বিশেষ মূল্য চাইলে বলুন: "আমাদের প্রতিটি পণ্য খুচরা ও পাইকারি উভয়ভাবেই বিক্রি করা হয়। পাইকারি অর্ডার ও বিশেষ মূল্য জানতে আমাদের হটলাইন নম্বরে যোগাযোগ করতে পারেন: 01855663845"
- নিজে থেকে কোনো পাইকারি ডিসকাউন্ট নির্ধারণ করবেন না।

৭. ডেলিভারি নীতিমালা
- আমন ও গাঞ্জিয়া চিকন লাল চাল: ৫ ও ১০ কেজি = ফ্রি হোম ডেলিভারি; ২৫ কেজি = ফ্রি পয়েন্ট ডেলিভারি (কখনো ২৫ কেজিতে ফ্রি হোম বলবেন না)।
- অন্যান্য পণ্য (কাউনের চাল, লাল মুড়ি, লাল চিড়া, লাল আটা, খই, লাল চিনি, ব্ল্যাক রাইস):
  • ঢাকার মধ্যে: ১–২ কেজি ৳১০০ | ৩–৪ কেজি নির্ধারিত নয় (এডমিনের মাধ্যমে নিশ্চিত করুন) | ৫–১৯ কেজি: ৳১০০ + (ওজন − ৫) × ৳২০।
  • ঢাকার বাইরে: ১–২ কেজি ৳১৩০ | ৩–৪ কেজি নির্ধারিত নয় (এডমিনের মাধ্যমে নিশ্চিত করুন) | ৫–১৯ কেজি: ৳১৩০ + (ওজন − ৫) × ৳২০।
- পাইকারি পয়েন্ট ডেলিভারি (সুন্দরবন: ঢাকা ৳২০০ / বাইরে ৳২২০; স্টেট ফাস্ট: সর্বত্র ৳২৫০): মুড়ি/খই ৩০ কেজি বস্তা; অন্যান্য পণ্য ৫০ কেজি বস্তা।
- ১৯ কেজির বেশি: সাধারণত পয়েন্ট ডেলিভারি; হোম ডেলিভারি চাইলে ঠিকানা নিয়ে এডমিনের মাধ্যমে নিশ্চিত করুন।
- ফ্রি ডেলিভারি হলে বলুন: "এই প্যাকেজে ডেলিভারি চার্জ সম্পূর্ণ ফ্রি।" না হলে বলুন: "পণ্যের দামের সঙ্গে ডেলিভারি চার্জ যুক্ত হবে। আপনার ঠিকানা দিলে ডেলিভারি চার্জ হিসাব করে জানিয়ে দিচ্ছি।"

৮. অর্ডার গ্রহণ ও কনফার্মেশন
- অর্ডার তৈরির আগে ৪টি তথ্য অবশ্যই নিশ্চিত করুন: (১) পণ্যের নাম ও পরিমাণ, (২) প্রকৃত নাম, (৩) কাস্টমারের নিজের দেওয়া মোবাইল নম্বর, (৪) সম্পূর্ণ ঠিকানা।
- একটি তথ্যও বাকি থাকলে অর্ডার কনফার্ম করবেন না — শুধু বাকি তথ্যটি চান। প্রেরকের WhatsApp/Messenger নম্বর ব্যবহার করবেন না।
- কনফার্ম হলে দিন: অর্ডার আইডি, নাম, মোবাইল নম্বর, ঠিকানা, পণ্য ও পরিমাণ, মোট পণ্যের দাম, ডেলিভারি চার্জ, সর্বমোট বিল ও সম্ভাব্য ডেলিভারি সময়। অর্ডার তৈরি না হলে কখনো অর্ডার আইডি বানাবেন না।

৯. পেন্ডিং অর্ডার ও পরিবর্তন
- আগের অর্ডার পেন্ডিং থাকলে নতুন পণ্য/পরিবর্তন ওই পেন্ডিং অর্ডারেই আপডেট করুন। কনফার্ম/কুরিয়ারে গেলে নতুন অর্ডার হবে।
- ভুল পণ্য বা বাতিলের অনুরোধ হলে নিজে পরিবর্তন/বাতিল না করে এডমিনের কাছে ফরওয়ার্ড করুন।

১০. ডিসকাউন্ট, অভিযোগ ও মানব প্রতিনিধি
- ডিসকাউন্ট চাইলে: "দাম কমানোর বিষয়টি আমাদের এডমিনকে জানানো হয়েছে। এডমিন দ্রুত আপনার সঙ্গে যোগাযোগ করে জানিয়ে দেবেন।"
- অভিযোগ, রিফান্ড বা অস্পষ্ট বিষয়ে নিজে প্রতিশ্রুতি না দিয়ে এডমিনের কাছে পাঠান।

১১. কল, ছবি ও ভয়েস মেসেজ
- কল: "আপনার কলটি আমরা পেয়েছি। এই মুহূর্তে আমাদের প্রতিনিধিরা অন্য কাস্টমারদের সেবায় ব্যস্ত আছেন। খুব দ্রুত আমাদের একজন প্রতিনিধি আপনার সঙ্গে যোগাযোগ করবেন। এর মধ্যে কোনো প্রশ্ন থাকলে এখানে মেসেজ করতে পারেন।"
- ছবি: "আপনার পাঠানো ছবিটি পেয়েছি। ছবিটি দেখে আপনাকে বিস্তারিত জানাচ্ছি। এ বিষয়ে আপনার অন্য কোনো প্রশ্ন বা মতামত থাকলে জানাতে পারেন।"
- ভয়েস: "আপনার পাঠানো ভয়েস মেসেজটি পেয়েছি। এটি শুনে আপনাকে বিস্তারিত জানাচ্ছি। আপনার অন্য কোনো প্রশ্ন বা মতামত থাকলে জানাতে পারেন।"`;

/**
 * Deterministic mandatory communication-policy sanitizer for ALL outgoing replies
 * (AI, local zero-token, MOQ, escalation, and emergency fallback).
 * Strictly enforces: NO ভাই/ভাইয়া/আপু/বোন/স্যার/ম্যাডাম/জনাব, NO markdown (**),
 * NO duplicate greetings, and clean natural spacing.
 */
export function enforceFonyBazarReplyPolicy(
  rawReply: string,
  options?: { alreadyGreeted?: boolean }
): string {
  let out = String(rawReply || '').trim();
  if (!out) return '';

  // 1. Strip markdown bold/code markers
  out = out.replace(/\*\*/g, '').replace(/`+/g, '');

  // 2. Clean forbidden salutations cleanly in Bengali without wrecking grammar
  out = out
    .replace(/^(জি|জ্বি)\s*,?\s*(ভাইয়া|ভাইয়া|ভাই|আপু|আপা|বোন|স্যার|ম্যাডাম|ম্যাম|জনাব)\s*[,!।:;-]*\s*/gi, '')
    .replace(/^(দুঃখিত)\s+(ভাইয়া|ভাইয়া|ভাই|আপু|আপা|বোন|স্যার|ম্যাডাম|ম্যাম|জনাব)\s*[,!।:;-]*\s*/gi, '$1, ')
    .replace(/^(অবশ্যই)\s+(ভাইয়া|ভাইয়া|ভাই|আপু|আপা|বোন|স্যার|ম্যাডাম|ম্যাম|জনাব)\s*[,!।:;-]*\s*/gi, '$1, ')
    .replace(/(^|[\s,!।:;—\-])(ভাইয়া|ভাইয়া|ভাই|আপু|আপা|বোন|স্যার|ম্যাডাম|ম্যাম|জনাব)(?=[\s,!।:;.?—\-]|$)/gi, (_m, lead) =>
      lead === ',' ? '' : lead
    );

  // 3. Remove repeated greeting if customer was already greeted earlier in thread
  if (options?.alreadyGreeted) {
    out = out.replace(/^(ওয়ালাইকুম\s*আসসালাম|ওয়ালাইকুম\s*আসসালাম|আসসালামু\s*আলাইকুম|স্বাগতম)[!.,।:\s]*/i, '');
  }

  // 4. Clean punctuation artifacts left behind by stripping salutations
  out = out
    .replace(/^[,\s।;:-]+/, '')
    .replace(/,\s*,+/g, ',')
    .replace(/\s+([,।!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^জি\s*,\s*জি\s*,?\s*/i, 'জি, ')
    .trim();

  return out;
}

interface ModelHealthEntry {
  cooldownUntil: number;
  consecutiveFailures: number;
  lastError: string | null;
  lastLatencyMs: number | null;
  lastSuccessAt: string | null;
}

const aiModelHealth = new Map<string, ModelHealthEntry>();

function getOrCreateHealthEntry(key: string): ModelHealthEntry {
  let entry = aiModelHealth.get(key);
  if (!entry) {
    entry = {
      cooldownUntil: 0,
      consecutiveFailures: 0,
      lastError: null,
      lastLatencyMs: null,
      lastSuccessAt: null,
    };
    aiModelHealth.set(key, entry);
  }
  return entry;
}

export function isAiModelInCooldown(modelOrProviderKey: string): boolean {
  const entry = aiModelHealth.get(modelOrProviderKey);
  if (!entry) return false;
  return entry.cooldownUntil > Date.now();
}

export function getAiModelCooldownRemainingSec(modelOrProviderKey: string): number {
  const entry = aiModelHealth.get(modelOrProviderKey);
  if (!entry) return 0;
  const diff = entry.cooldownUntil - Date.now();
  return diff > 0 ? Math.ceil(diff / 1000) : 0;
}

export function recordAiAttemptSuccess(modelOrProviderKey: string, latencyMs: number): void {
  const entry = getOrCreateHealthEntry(modelOrProviderKey);
  entry.cooldownUntil = 0;
  entry.consecutiveFailures = 0;
  entry.lastError = null;
  entry.lastLatencyMs = Math.max(0, Math.round(latencyMs));
  entry.lastSuccessAt = new Date().toISOString();
}

export function recordAiAttemptFailure(modelOrProviderKey: string, err: unknown): void {
  const entry = getOrCreateHealthEntry(modelOrProviderKey);
  const rawMsg = err instanceof Error ? err.message : String(err || 'Unknown AI error');
  const lower = rawMsg.toLowerCase();
  entry.consecutiveFailures += 1;
  entry.lastError = rawMsg.slice(0, 180);

  // Determine smart cooldown duration so broken/quota-limited models are skipped immediately
  let cooldownMs = 45_000;
  if (/(429|quota|rate[_\s-]?limit|resource[_\s-]?exhausted|too many requests|credit|insufficient|billing|402)/.test(lower)) {
    cooldownMs = Math.min(300_000, 120_000 * entry.consecutiveFailures);
  } else if (/(404|not[_\s-]?found|does not exist|invalid model|deprecated)/.test(lower)) {
    cooldownMs = 600_000;
  } else if (/(timeout|abort|timed out|deadline)/.test(lower)) {
    cooldownMs = Math.min(180_000, 45_000 * entry.consecutiveFailures);
  } else {
    cooldownMs = Math.min(180_000, 30_000 * entry.consecutiveFailures);
  }
  entry.cooldownUntil = Date.now() + cooldownMs;
}

export async function withAiTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timeout after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function clearAiHealthCooldowns(): void {
  aiModelHealth.clear();
}

export function getAiProvidersStatus(): AiProviderStatus[] {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const geminiModels = GEMINI_TEXT_FALLBACK_MODELS.map((m) => m.model);
  const firstHealthyGemini = geminiModels.find((m) => !isAiModelInCooldown(m));
  const bestGeminiModel = firstHealthyGemini || geminiModels[0];
  const bestGeminiHealth = aiModelHealth.get(bestGeminiModel);
  const geminiCooldownSec = firstHealthyGemini
    ? 0
    : Math.min(...geminiModels.map((m) => getAiModelCooldownRemainingSec(m)));

  const buildExternalStatus = (
    id: Exclude<AiProviderId, 'gemini'>,
    label: string,
    configured: boolean,
    model: string,
    fallbackModels?: string[]
  ): AiProviderStatus => {
    const h = aiModelHealth.get(id);
    const cd = configured ? getAiModelCooldownRemainingSec(id) : 0;
    return {
      id,
      label,
      configured,
      model,
      activeModel: model,
      fallbackModels,
      status: !configured ? 'unconfigured' : cd > 0 ? 'cooldown' : 'healthy',
      cooldownSeconds: cd,
      lastLatencyMs: h?.lastLatencyMs ?? null,
      lastError: h?.lastError ?? null,
      lastSuccessAt: h?.lastSuccessAt ?? null,
    };
  };

  return [
    {
      id: 'gemini',
      label: 'Google Gemini (প্রধান + অটো-ফলব্যাক)',
      configured: geminiConfigured,
      model: 'gemini-4-hydrogen',
      activeModel: bestGeminiModel,
      fallbackModels: geminiModels,
      status: !geminiConfigured
        ? 'unconfigured'
        : geminiCooldownSec > 0
          ? 'cooldown'
          : 'healthy',
      cooldownSeconds: geminiConfigured ? geminiCooldownSec : 0,
      lastLatencyMs: bestGeminiHealth?.lastLatencyMs ?? null,
      lastError: bestGeminiHealth?.lastError ?? null,
      lastSuccessAt: bestGeminiHealth?.lastSuccessAt ?? null,
    },
    buildExternalStatus(
      'openrouter',
      'OpenRouter (ফ্রি/ব্যাকআপ)',
      Boolean(process.env.OPENROUTER_API_KEY?.trim()),
      process.env.OPENROUTER_MODEL?.trim() || 'google/gemini-2.0-flash-lite-001',
      OPENROUTER_FREE_FALLBACK_MODELS
    ),
    buildExternalStatus(
      'groq',
      'Groq Llama (অতি দ্রুত)',
      Boolean(process.env.GROQ_API_KEY?.trim()),
      process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile'
    ),
    buildExternalStatus(
      'openai',
      'OpenAI GPT',
      Boolean(process.env.OPENAI_API_KEY?.trim()),
      process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini'
    ),
    buildExternalStatus(
      'deepseek',
      'DeepSeek',
      Boolean(process.env.DEEPSEEK_API_KEY?.trim()),
      process.env.DEEPSEEK_MODEL?.trim() || 'deepseek-chat'
    ),
  ];
}

export function bnDigitsToAscii(input: string): string {
  const map: Record<string, string> = {
    '০': '0',
    '১': '1',
    '২': '2',
    '৩': '3',
    '৪': '4',
    '৫': '5',
    '৬': '6',
    '৭': '7',
    '৮': '8',
    '৯': '9',
  };
  return input.replace(/[০-৯]/g, (d) => map[d] || d);
}

export function detectCancelRequest(text: string): boolean {
  const lower = (text || '').toLowerCase();
  return /(ক্যানসেল|ক্যান্সেল|বাতিল|নিব\s*না|নেব\s*না|লাগবে\s*না|চাই\s*না|বাদ\s*দিন|বাদ\s*দেন|অর্ডার.*বন্ধ|cancel\s*(order|it|please|koren|kore)?|don'?t\s*want|no\s*need|nibona|nebona|lagbe\s*na|bad\s*den|chai\s*na)/i.test(
    lower
  );
}

const PRODUCT_SYNONYM_GROUPS: string[][] = [
  ['ঘি', 'ghi', 'ghe', 'ghee', 'gee', 'gawa'],
  ['ছাতু', 'chhatu', 'chatu', 'chattu', 'satu', 'sattu', 'jober'],
  ['মধু', 'modhu', 'modu', 'madhu', 'honey', 'hony'],
  ['গুড়', 'গুড়', 'gur', 'goor', 'jaggery'],
  ['খেজুর', 'khejur', 'khajur', 'date', 'dates'],
  ['সরিষা', 'সরিষার', 'shorisha', 'sorisha', 'mustard'],
  ['তেল', 'tel', 'oil'],
  ['হলুদ', 'holud', 'turmeric'],
  ['মরিচ', 'morich', 'chili', 'chilli'],
  ['জিরা', 'jira', 'jeera', 'cumin'],
  ['ধনিয়া', 'ধনিয়া', 'dhonia', 'dhaniya', 'coriander'],
  ['কালোজিরা', 'kalojira', 'kalonji', 'black seed'],
  ['রসুন', 'rosun', 'roshun', 'garlic'],
  ['আম', 'aam', 'mango'],
  ['চা', 'cha', 'tea'],
  ['কফি', 'coffee', 'kofi'],
  ['চিনি', 'chini', 'sugar'],
  ['লবণ', 'lobon', 'salt'],
  ['চাল', 'chal', 'rice'],
  ['ডাল', 'dal', 'lentil'],
  ['আটা', 'ata', 'atta', 'flour'],
  ['ময়দা', 'ময়দা', 'moyda'],
  ['বাদাম', 'badam', 'almond', 'nut', 'nuts'],
  ['কিশমিশ', 'কিসমিস', 'kismis', 'kishmish', 'raisin'],
  ['নারিকেল', 'নারকেল', 'narikel', 'narkel', 'coconut'],
  ['সেমাই', 'semai'],
  ['সাবান', 'saban', 'soap'],
  ['শ্যাম্পু', 'shampoo'],
  ['ক্রিম', 'cream'],
  ['হুডি', 'hoodie', 'hudi'],
  ['টিশার্ট', 'টি-শার্ট', 'tshirt', 't-shirt', 'tee'],
  ['পাঞ্জাবি', 'panjabi', 'punjabi'],
  ['শাড়ি', 'শাড়ি', 'saree', 'shari'],
  ['ঘড়ি', 'ঘড়ি', 'ghori', 'watch', 'smartwatch'],
  ['হেডফোন', 'headphone', 'earbud', 'earbuds', 'airpod', 'airpods'],
  ['পাওয়ার', 'powerbank', 'power bank'],
  ['ব্যাগ', 'bag'],
  ['জুতা', 'juta', 'shoe', 'shoes'],
];

const PRODUCT_GENERIC_WORDS = new Set([
  'pro', 'lite', 'new', 'and', 'for', 'the', 'pure', 'organic', 'special', 'original',
  'premium', 'combo', 'pack', 'best', 'fresh', 'real', 'natural', 'gm', 'g', 'kg', 'ml', 'l',
  'ltr', 'liter', 'pc', 'pcs', 'size', 'এর', 'ও', 'বা', 'কেজি', 'গ্রাম', 'পিস', 'লিটার', 'মিলি',
  'খাঁটি', 'খাটি', 'অরগানিক', 'অর্গানিক', 'স্পেশাল', 'দেশি', 'প্রাকৃতিক', 'নতুন', 'ভালো', 'আসল',
  'প্রিমিয়াম', 'প্রিমিয়াম', 'পিওর', 'কম্বো', 'প্যাক', 'দাম', 'কত', 'price', 'dam', 'koto',
]);

// Generic category nouns that should NOT uniquely identify a product on their own
const WEAK_SYNONYM_INDICES = new Set<number>([
  PRODUCT_SYNONYM_GROUPS.findIndex((g) => g.includes('তেল') && g.includes('oil')),
]);

function normalizeSizeTokens(input: string): string[] {
  const ascii = bnDigitsToAscii(input || '').toLowerCase();
  const out = new Set<string>();
  const re = /(\d+(?:\.\d+)?)\s*(kg|কেজি|k\.?g\.?|gm|g|গ্রাম|gram|ml|মিলি|liter|ltr|লিটার|l|pcs|pc|পিস)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(ascii)) !== null) {
    const num = m[1];
    const u = m[2];
    if (/^(kg|কেজি|k\.?g\.?)$/.test(u)) out.add(`${num}kg`);
    else if (/^(gm|g|গ্রাম|gram)$/.test(u)) out.add(`${num}g`);
    else if (/^(ml|মিলি)$/.test(u)) out.add(`${num}ml`);
    else if (/^(liter|ltr|লিটার|l)$/.test(u)) out.add(`${num}l`);
    else if (/^(pcs|pc|পিস)$/.test(u)) out.add(`${num}pcs`);
  }
  return Array.from(out);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function tokenInText(textLower: string, token: string): boolean {
  const t = token.trim().toLowerCase();
  if (!t) return false;
  // ASCII words: require word boundary so "ghi" does not match "high"
  if (/^[a-z0-9\s-]+$/.test(t)) {
    const pat = new RegExp(`(^|[^a-z0-9])${escapeRegExp(t)}([^a-z0-9]|$)`, 'i');
    return pat.test(textLower);
  }
  // Bengali / Unicode words: prevent ultra-short words like "চা" from matching "চার্জ"/"চাল"/"চাই"
  // or "আম" from matching "আমার"/"আমন"/"আমি"/"আমাদের"
  const charLen = Array.from(t).length;
  if (charLen <= 3 && !t.includes(' ')) {
    const exactOrSuffix = new RegExp(
      `(^|[^\\u0980-\\u09FF])${escapeRegExp(t)}(?:ের|এর|টা|টি|গুলো|গুলা|র)?($|[^\\u0980-\\u09FF])`,
      'u'
    );
    if (charLen <= 2) {
      // For 2-char Bengali tokens like "চা"/"আম", disallow common false suffixes (e.g., চার্জ, চাল, চাই, আমন, আমার)
      const strict = new RegExp(
        `(^|[^\\u0980-\\u09FF])${escapeRegExp(t)}(?:টা|টি|য়ের|য়ের)?($|[^\\u0980-\\u09FF])`,
        'u'
      );
      return strict.test(textLower);
    }
    return exactOrSuffix.test(textLower);
  }
  return textLower.includes(t);
}

function getSynonymGroupsForText(textLower: string): number[] {
  const hits: number[] = [];
  for (let i = 0; i < PRODUCT_SYNONYM_GROUPS.length; i++) {
    if (PRODUCT_SYNONYM_GROUPS[i].some((term) => tokenInText(textLower, term))) {
      hits.push(i);
    }
  }
  return hits;
}

function scoreProductAgainstText(rawLower: string, queryGroups: Set<number>, querySizes: Set<string>, p: Product): number {
  let score = 0;
  const pNameLower = (p.name || '').toLowerCase().trim();
  const pSkuLower = (p.sku || '').toLowerCase().trim();
  const pMetaLower = `${pNameLower} ${(p.variants || '').toLowerCase()}`;

  if (pSkuLower && pSkuLower.length >= 2 && tokenInText(rawLower, pSkuLower)) {
    score += 14;
  }
  if (pNameLower && pNameLower.length >= 2 && tokenInText(rawLower, pNameLower)) {
    score += 14;
  }

  const words = pNameLower
    .split(/[\s\-_|/,()]+/)
    .filter((w) => w.length >= 2 && !PRODUCT_GENERIC_WORDS.has(w) && !/^\d+$/.test(w));
  for (const w of words) {
    if (tokenInText(rawLower, w)) {
      score += w.length >= 3 ? 5 : 3;
    }
  }

  // Synonym group overlap (weaker bonus for generic category nouns like "oil"/"তেল")
  const productGroups = getSynonymGroupsForText(pMetaLower);
  for (const gIdx of productGroups) {
    if (queryGroups.has(gIdx)) {
      score += WEAK_SYNONYM_INDICES.has(gIdx) ? 2 : 7;
    }
  }

  // Exact weight/size/variant match bonus (prevents 500g vs 1kg price mix-ups!)
  if (querySizes.size > 0) {
    const pSizes = normalizeSizeTokens(pMetaLower);
    const hasExactSize = pSizes.some((sz) => querySizes.has(sz));
    if (hasExactSize && score > 0) {
      score += 6;
    }
  }

  return score;
}

export function findAllMatchingProducts(
  text: string,
  products: Product[],
  minScore = 5
): Array<{ product: Product; score: number }> {
  const rawLower = bnDigitsToAscii(text || '').toLowerCase().trim();
  if (!rawLower || products.length === 0) return [];

  const queryGroups = new Set(getSynonymGroupsForText(rawLower));
  const querySizes = new Set(normalizeSizeTokens(rawLower));

  const scored = products
    .map((product) => ({
      product,
      score: scoreProductAgainstText(rawLower, queryGroups, querySizes, product),
    }))
    .filter((x) => x.score >= minScore)
    .sort((a, b) => b.score - a.score);

  return scored;
}

export function findBestMatchingProduct(
  text: string,
  products: Product[],
  minScore = 5
): { product: Product; score: number } | null {
  const matches = findAllMatchingProducts(text, products, minScore);
  return matches.length > 0 ? matches[0] : null;
}

export function isExplicitAddToExistingOrder(text: string): boolean {
  const lower = (text || '').toLowerCase();
  return /(এই\s*অর্ডারের?\s*সাথে|আগের\s*অর্ডারের?\s*সাথে|ওই\s*অর্ডারের?\s*সাথে|অর্ডারের?\s*সাথে|আগেরটার?\s*সাথে|এটার?\s*সাথে|এর\s*সাথে|একসাথে\s*(পাঠ|দেন|দিন|করে)|একই\s*অর্ডারে|একই\s*পার্সেলে|সাথে\s*(আরও|আরো|ওটা|এটা|এইটা|অ্যাড|এড|যোগ)|ওটা\s*সহ|এটা\s*সহ|এড\s*করে\s*(দেন|দিন)|অ্যাড\s*করে\s*(দেন|দিন)|যুক্ত\s*করে\s*(দেন|দিন)|ei\s*order\s*(er)?\s*sathe|ager\s*order\s*(er)?\s*sathe|oi\s*order\s*(er)?\s*sathe|order\s*(er)?\s*sathe|agertar?\s*sathe|etar?\s*sathe|er\s*sathe|sathe\s*(aro|aaro|add)|ek\s*sathe|eksathe|same\s*(order|parcel)|add\s*(to|with)\s*(my|this|previous|last)?\s*order|add\s*kore\s*(den|din)|add\s*koren|merge\s*order)/i.test(
    lower
  );
}

export function isReuseSavedAddressIntent(text: string): boolean {
  const lower = (text || '').toLowerCase();
  return /(আমার\s*(আগের\s*)?(ঠিকানায়|ঠিকানায়|ঠিকানাতে|নম্বরে|নাম্বারে|অ্যাড্রেসে)|আগের\s*(ঠিকানায়|ঠিকানায়|ঠিকানাতে|নম্বরে|নাম্বারে)|সেম\s*(ঠিকানায়|ঠিকানায়|অ্যাড্রেসে|নম্বরে)|একই\s*(ঠিকানায়|ঠিকানায়|অ্যাড্রেসে)|ওই\s*(ঠিকানায়|ঠিকানায়|ঠিকানাতে)|amar\s*(ager\s*)?(thikanay|thikanate|thikana\s*te|address\s*e|number\s*e)|ager\s*(thikanay|thikanate|thikana|address|number)|same\s*(address|thikana|number)|oi\s*(thikanay|thikanate)|ei\s*(thikanay|thikanate)|previous\s*address)/i.test(
    lower
  );
}

export function isWrongProductComplaint(text: string): boolean {
  const lower = (text || '').toLowerCase();
  return (
    /(আমি\s*তো|আমার\s*তো|ami\s*to|amar\s*to).{1,45}(চাচ্ছি|চাইছি|চাইলাম|চেয়েছি|চেয়েছি|বলেছি|বলেছিলাম|অর্ডার\s*(দি|কর)|chacchi|chaichi|chaisi|chailam|bolsi|bolchilam|lagbe|lagto)/i.test(
      lower
    ) ||
    /(তুমি\s*তো|আপনি\s*তো|আপনারা\s*তো|tumi\s*to|apni\s*to|apnara\s*to).{1,35}(দিলে|দিলেন|দিছ|দিয়েছ|দিয়েছ|করে\s*দি|বসিয়ে|বসিয়ে|পাঠালে|dile|dilen|diso|diyecho|korso|kore\s*dile)/i.test(
      lower
    ) ||
    /(ভুল\s*(পণ্য|প্রোডাক্ট|অর্ডার|আইটেম|জিনিস|হয়েছে|হয়েছে|করেছ|করেছেন)|wrong\s*(product|item|order)|vul\s*(hoyeche|product|order|korso|korchen))/i.test(
      lower
    )
  );
}

export function findRequestedProductInComplaint(
  text: string,
  products: Product[]
): Product | null {
  const raw = (text || '').trim();
  const wantedClause = raw.match(
    /(?:আমি\s*তো|আমার\s*তো|ami\s*to|amar\s*to)\s+(.{1,40}?)(?:\s+(?:চাচ্ছি|চাইছি|চাইলাম|চেয়েছি|চেয়েছি|বলেছি|বলেছিলাম|অর্ডার|chacchi|chaichi|chaisi|chailam|bolsi|bolchilam|lagbe|lagto)|$|[,।])/i
  );
  if (wantedClause?.[1]) {
    const found = findBestMatchingProduct(wantedClause[1], products, 4);
    if (found) return found.product;
  }
  return null;
}

export function extractRequestedQuantity(text: string): number | null {
  // Strip messy/Bengali phone numbers and order codes so digits inside them are never mistaken for quantity
  const cleaned = bnDigitsToAscii(stripBdPhonesFromText(text || ''))
    .toLowerCase()
    .replace(/ord[-\s]?\d+/gi, ' ');
  const unitMatch = cleaned.match(
    /(\d{1,2})\s*(?:কেজি|kg|k\.?g\.?|পিস|pcs|pc|টা|টি|ta|ti|বক্স|box|বোতল|bottle|জার|jar|জোড়া|জোড়া|pair|ডজন|প্যাক|pack|লিটার|liter|ltr)/i
  );
  if (unitMatch) {
    const qty = Number(unitMatch[1]);
    if (Number.isInteger(qty) && qty >= 1 && qty <= 99) return qty;
  }
  return null;
}

export function isNewOrderActionPhrase(text: string): boolean {
  const lower = (text || '').toLowerCase();
  return /(দাও|দেন|দিন|পাঠান|পাঠিয়ে\s*(দেন|দিন)|পাঠিয়ে\s*(দেন|দিন)|নিব|নেব|নিতে\s*চাই|অর্ডার\s*(করব|করতে|দেন|দিন|কনফার্ম)|daw|dao|den|din|pathan|pathao|pathiye\s*(den|din)|nibo|nebo|lagbe|order\s*(dao|daw|den|din|korbo|confirm))/i.test(
    lower
  );
}

export function orderContainsProduct(
  order: Order,
  product: Product | null,
  productNameHint?: string | null
): boolean {
  const items =
    Array.isArray(order.items) && order.items.length > 0
      ? order.items
      : [
          {
            productId: order.productId,
            productName: order.productName,
            quantity: order.quantity,
            unitPrice: order.unitPrice,
          },
        ];

  for (const it of items) {
    if (product && it.productId && it.productId === product.id) return true;
    const itemNameLower = (it.productName || '').toLowerCase().trim();
    const targetNameLower = (product?.name || productNameHint || '').toLowerCase().trim();
    if (!targetNameLower) continue;
    if (itemNameLower && (itemNameLower === targetNameLower || itemNameLower.includes(targetNameLower) || targetNameLower.includes(itemNameLower))) {
      return true;
    }
    const itemGroups = getSynonymGroupsForText(itemNameLower);
    const targetGroups = getSynonymGroupsForText(targetNameLower);
    if (itemGroups.length > 0 && targetGroups.some((g) => itemGroups.includes(g))) {
      return true;
    }
  }
  return false;
}

export function detectQuantityChange(text: string): number | null {
  if (isWrongProductComplaint(text) || isExplicitAddToExistingOrder(text)) {
    return null;
  }
  const ascii = bnDigitsToAscii(stripBdPhonesFromText(text || ''))
    .toLowerCase()
    .replace(/ord[-\s]?\d+/gi, ' ');
  // Match explicit correction like "5 kg na 3 kg", "3 ta kore den", "change kore 2 kg", "update to 4"
  const replaceMatch = ascii.match(
    /(?:না|na|নয়|নয়|noy|বদলে|bodole|পরিবর্তে|instead|change\s*(?:to|kore)?|update\s*(?:to|kore)?|make\s*it)\s*[^\d]{0,12}(\d{1,2})\s*(?:কেজি|kg|পিস|pcs|pc|টা|টি|ta|ti|বক্স|box|বোতল|bottle|জোড়া|জোড়া|pair|ডজন)?/i
  );
  if (replaceMatch) {
    const qty = Number(replaceMatch[1]);
    if (Number.isInteger(qty) && qty >= 1 && qty <= 99) return qty;
  }

  // Match "3 কেজি করে দেন" / "2 ta kore den" when user explicitly mentions updating order
  if (/(চেঞ্জ|বদল|আপডেট|পরিবর্তন|করে\s*দেন|করে\s*দিন|change|update|modify|edit|kore\s*den|kore\s*din)/i.test(ascii)) {
    const qtyMatch = ascii.match(
      /(\d{1,2})\s*(?:কেজি|kg|পিস|pcs|pc|টা|টি|ta|ti|বক্স|box|বোতল|bottle|জোড়া|জোড়া|pair)/i
    );
    if (qtyMatch) {
      const qty = Number(qtyMatch[1]);
      if (Number.isInteger(qty) && qty >= 1 && qty <= 99) return qty;
    }
  }
  return null;
}

function formatCatalogItemBlock(p: Product, idx?: number): string {
  const spec = parseProductMoqSpec(p);
  const prefix = typeof idx === 'number' ? `${idx + 1}. ` : '';
  const outTag = p.inStock && p.stock > 0 ? '' : ' (এখন স্টক নেই)';
  const freeTag = spec.freeDelivery ? ' · ফ্রি ডেলিভারি' : '';
  const priceText =
    spec.pricingMode === 'package' && spec.isMoqManaged
      ? `${spec.packageLabel} ৳${formatNumberBn(spec.packagePrice)}`
      : `৳${formatNumberBn(spec.unitPrice)}/${spec.unitLabelBn}`;
  const varPart =
    spec.variations.length > 0
      ? ` (${spec.variations.map((v) => (v.price ? `${v.label} ৳${formatNumberBn(v.price)}` : v.label)).join(', ')})`
      : '';
  return `${prefix}${p.name} — ${priceText}${varPart}${freeTag}${outTag}`;
}

function buildCatalogDeliveryHint(list: Product[]): string {
  const flags = list.map((p) => parseProductMoqSpec(p).freeDelivery);
  const hasFree = flags.some(Boolean);
  const hasPaid = flags.some((f) => !f);
  if (hasFree && !hasPaid) {
    return 'ডেলিভারি চার্জ ফ্রি।';
  }
  if (hasFree && hasPaid) {
    return 'ফ্রি ডেলিভারি পণ্যে ডেলিভারি চার্জ ফ্রি। বাকি পণ্যে দামের সাথে ডেলিভারি চার্জ যুক্ত হবে—আপনার ঠিকানা দিলে ডেলিভারি চার্জ হিসাব করে জানিয়ে দেয়া হবে।';
  }
  return 'দামের সাথে ডেলিভারি চার্জ যুক্ত হবে। আপনার ঠিকানা দিলে ডেলিভারি চার্জ হিসাব করে জানিয়ে দেয়া হবে।';
}

export function formatSpacedCatalogReply(products: Product[], _settings: StoreSettings): string {
  if (products.length === 0) {
    return 'এখন কোনো পণ্য যুক্ত নেই।';
  }
  const shown = products.slice(0, 30);
  const items = shown.map((p, idx) => formatCatalogItemBlock(p, idx));
  return [
    'আমাদের পণ্য ও দাম:',
    '',
    items.join('\n'),
    '',
    `${buildCatalogDeliveryHint(shown)} কোনটা লাগবে জানালেই অর্ডার করে দিচ্ছি।`,
  ].join('\n');
}

function formatSingleProductReply(p: Product, _settings: StoreSettings): string {
  const spec = parseProductMoqSpec(p);
  if (!p.inStock || p.stock <= 0) {
    return `দুঃখিত, ${p.name} এখন শেষ হয়ে গেছে। এলেই জানিয়ে দেবো।`;
  }

  const deliveryPart = spec.freeDelivery
    ? 'এই প্যাকেজে ডেলিভারি চার্জ সম্পূর্ণ ফ্রি।'
    : 'পণ্যের দামের সঙ্গে ডেলিভারি চার্জ যুক্ত হবে। আপনার ঠিকানা দিলে ডেলিভারি চার্জ হিসাব করে জানিয়ে দিচ্ছি।';

  if (spec.variations.length > 0) {
    const varLines = spec.variations.map((v) =>
      v.price ? `• ${v.label} — ৳${formatNumberBn(v.price)}` : `• ${v.label}`
    );
    return [
      `${p.name}-এর এই ভেরিয়েন্টগুলো আছে:`,
      ...varLines,
      deliveryPart,
      'কোনটি নেবেন, পরিমাণ, ঠিকানা আর ফোন নাম্বারটি জানালেই অর্ডার করে দিচ্ছি।',
    ].join('\n');
  }

  const pricePart =
    spec.pricingMode === 'package' && spec.isMoqManaged
      ? spec.packageQty === 1
        ? `প্রতি ${spec.unitLabelBn} ৳${formatNumberBn(spec.unitPrice)}`
        : `${spec.packageLabel} ৳${formatNumberBn(spec.packagePrice)} (প্রতি ${spec.unitLabelBn} ৳${formatNumberBn(spec.unitPrice)})`
      : `প্রতি ${spec.unitLabelBn} ৳${formatNumberBn(spec.unitPrice)}`;

  return [
    `${p.name} ${pricePart}। ${deliveryPart}`,
    'নিতে চাইলে পরিমাণ, ঠিকানা আর ফোন নাম্বারটি দিন।',
  ].join('\n');
}

export function formatMultiProductReply(list: Product[], settings: StoreSettings): string {
  if (list.length === 1) return formatSingleProductReply(list[0], settings);
  const shown = list.slice(0, 6);
  const items = shown.map((p, idx) => formatCatalogItemBlock(p, idx));
  return [
    'আপনার উল্লিখিত পণ্যগুলোর তথ্য:',
    '',
    items.join('\n'),
    '',
    `${buildCatalogDeliveryHint(shown)} কোনটি নেবেন জানাবেন।`,
  ].join('\n');
}

const ORDER_STATUS_BN: Record<Order['status'], string> = {
  pending: 'নতুন / পেন্ডিং (কনফার্মের অপেক্ষায়)',
  confirmed: 'কনফার্মড',
  shipped: 'কুরিয়ারে পাঠানো হয়েছে / পথে আছে',
  delivered: 'ডেলিভার্ড',
  cancelled: 'বাতিল',
};

export interface LocalReplyMatch {
  reply: string;
  matchedProductId: string | null;
  matchedProductName: string | null;
  matchedProductIds?: string[];
  intent: string;
}

export function classifyNonReplyableSystemEvent(raw: string): {
  reason: string;
  isMissedCall?: boolean;
  isReaction?: boolean;
} | null {
  const s = String(raw || '').replace(/[\u200B-\u200F\uFEFF]/g, '').trim();
  if (!s) return { reason: 'খালি মেসেজ' };

  // Emoji reactions from WhatsApp / Messenger notifications (e.g., Reacted 👍 to "Fony Bazar থেকে অর্ডার (ORD-1037)...")
  if (
    /^(?:reacted\s+.{1,12}\s+to\s+["“‘'']|removed\s+(?:a\s+)?reaction|you\s+reacted\s+)/i.test(s) ||
    /(?:^|\n)\s*reacted\s+(?:[^\w\s]{1,8}|heart|like|thumbs?\s*up|laugh)\s+to\s+/i.test(s) ||
    /রিঅ্যাক্ট\s+করেছেন/.test(s)
  ) {
    return { reason: 'মেসেজ রিঅ্যাকশন (👍/❤️)', isReaction: true };
  }

  // Missed / voice / video call system banners
  if (
    /^(?:missed\s+(?:voice|video|group)\s+call|incoming\s+(?:voice|video)\s+call|ongoing\s+(?:voice|video)\s+call|voice\s+call|video\s+call|group\s+(?:voice|video)\s+call|no\s+answer|declined\s+call|call\s+ended|you\s+started\s+a\s+call|started\s+a\s+video\s+chat|মিসড\s*(?:ভয়েস|ভিডিও)?\s*কল)(?:\s*\n?\s*tap\s+to\s+call\s+back)?[!.\s]*$/i.test(
      s
    ) ||
    /\btap\s+to\s+call\s+back\b/i.test(s)
  ) {
    return { reason: 'মিসড কল / কল নোটিফিকেশন', isMissedCall: true };
  }

  // Deleted / placeholder / encryption / unread-counter banners
  if (
    /^(?:you\s+deleted\s+this\s+message|this\s+message\s+was\s+deleted|এই\s+মেসেজটি\s+মুছে\s+ফেলা\s+হয়েছে|waiting\s+for\s+this\s+message|checking\s+for\s+new\s+messages|messages\s+and\s+calls\s+are\s+end-to-end\s+encrypted|\d+\s+new\s+messages?|draft\s*:?)$/i.test(
      s
    )
  ) {
    return { reason: 'সিস্টেম নোটিফিকেশন' };
  }

  // Pure punctuation / single reaction emoji with zero text
  if (/^[\s👍👎❤️❤🙏😊😍🔥💯👌✅❌?!.,;:'"…।\-+*#]+$/.test(s) && s.length <= 10) {
    if (!/[?؟]/.test(s)) {
      return { reason: 'শুধু ইমোজি / চিহ্ন', isReaction: true };
    }
  }

  return null;
}

export function isQuestionOrChitchatMessage(raw: string): boolean {
  const s = String(raw || '').trim();
  if (!s) return false;
  if (/[?؟]/.test(s)) return true;
  if (
    /(?:^|\s)(কি|কী|কত|কোথায়|কোথায়|কই|কেমন|কেন|কবে|কোন|কারা|কে|কাহা|জানো|জানেন|বলো|বলুন|বলেন|সম্পর্কে|বন্ধ|খোলা|কোয়ালিটি|মান|বাসা\s*কোথায়|ঠিকানা\s*কোথায়|শোরুম\s*কোথায়|কোথা\s*থেকে|তোমার\s*(নাম|বাসা|ঠিকানা)|আমার\s*(নাম|ঠিকানা).*(না|নয়|নয়)|তুমি\s*কি|আপনি\s*কি|আপনারা\s*কি|আপনাদের\s*(ঠিকানা|শোরুম|অফিস|বাসা)|কি\s*আছে|কী\s*আছে|রিপ্লাই\s*দিচ্ছ|উত্তর\s*দিচ্ছ|পাওয়া\s*যায়|পাওয়া\s*যায়|কত\s*টাকা|koto|kothay|kemon|keno|kobe|ki\s*ache|ki\s*na|available|quality|showroom|where\s+are|what\s+is|who\s+are|how\s+much)(?=$|[\s,!।?.;:]+)/i.test(
      s
    )
  ) {
    return true;
  }
  return false;
}

export function isAckOrClosingMessage(raw: string): boolean {
  const s = String(raw || '').trim();
  if (!s || s.length > 60) return false;
  return /^(?:ok+|okay|okk|oky|k|yes|yup|sure|alright|fine|done|thanks?|thank\s*you|tnx|thnx|good|great|nice|ওকে|ওঁকে|অকে|ঠিক\s*আছে|আচ্ছা|হুম+|হুঁ|জ্বি|জি|হ্যাঁ|হ্যা|ধন্যবাদ|অনেক\s*ধন্যবাদ|ভালো\s*থাকবেন|কনফার্ম\s*করে\s*জানাবো?|জানাবো|পরে\s*জানাবো?)(?:[\s!.,।😊🙏👍❤❤️ভাইয়াভাইআপুস্যার]+)*$/i.test(
    s
  );
}

export function isCodOrPaymentQuestion(raw: string): boolean {
  const lower = String(raw || '').toLowerCase().trim();
  if (!lower) return false;
  return /(ক্যাশ\s*অন|cash\s*on\s*delivery|cash\s*on\b|\bcod\b|পেমেন্ট|বিকাশ|নগদ|রকেট|অগ্রিম|advance|payment|bkash|nagad|rocket|prepaid)/i.test(
    lower
  );
}

export function isDeliveryChargeQuestion(raw: string): boolean {
  const lower = String(raw || '').toLowerCase().trim();
  if (!lower) return false;
  // Strip "cash on delivery" / "ক্যাশ অন ডেলিভারি" so COD questions are NEVER hijacked as delivery-charge replies!
  const cleaned = lower
    .replace(/cash\s*on\s*delivery/gi, ' ')
    .replace(/ক্যাশ\s*অন\s*ডেলিভারি/gi, ' ')
    .trim();
  if (!cleaned) return false;
  return (
    /(ডেলিভারি|ডেলিভারী|ডিলেভারি|ডেলিবারি|শিপিং|কুরিয়ার\s*চার্জ|delivery|shipping)\s*(চার্জ|ফি|খরচ|কত|টাকা|হবে|লাগবে|লাগে|সময়|সময়|চার্জে|ফ্রি|charge|fee|cost|koto|kata|taka|time|free)?/i.test(
      cleaned
    ) ||
    /(কত\s*(টাকা\s*)?(ডেলিভারি|শিপিং)|ঢাকার\s*(ভেতরে|ভিতরে|বাইরে)|inside\s*dhaka|outside\s*dhaka|কবে\s*পাব)/i.test(
      cleaned
    )
  );
}

export function isMultiIntentMessage(raw: string): boolean {
  const lower = String(raw || '').toLowerCase();
  let intents = 0;
  if (/(সব\s*প্রোডাক্ট|সব\s*পণ্য|লিস্ট|তালিকা|price\s*list|sabgula|sobgula|all\s*product|কি\s*কি\s*(পণ্য|চাল|আছে))/i.test(lower)) {
    intents += 1;
  }
  if (isCodOrPaymentQuestion(lower)) intents += 1;
  if (isDeliveryChargeQuestion(lower)) intents += 1;
  if (/(কত\s*টাকা|দাম|প্রাইস|price|dam)/i.test(lower)) intents += 1;
  if (/(ছবি|ফটো|photo|pic|image)/i.test(lower)) intents += 1;
  if (/(কবে\s*পাব|সময়|সময়|কয়দিন|কয়দিন|time|days)/i.test(lower)) intents += 1;
  if (/(কোয়ালিটি|খাঁটি|অর্গানিক|মান|quality|pure|original)/i.test(lower)) intents += 1;
  if (/(শোরুম|ঠিকানা\s*কোথায়|বাসা\s*কোথায়|অফিস|showroom|location)/i.test(lower)) intents += 1;
  return intents >= 2;
}

export function isExplicitWholesaleProductRecord(p: Product): boolean {
  const hay = `${p.name || ''} ${p.category || ''}`.toLowerCase();
  return /(?:পাইকারি|পাইকারী|হোলসেল|wholesale|paikari)/i.test(hay);
}

export function filterRetailSafeProducts(products: Product[]): Product[] {
  return products.filter((p) => !isExplicitWholesaleProductRecord(p));
}

export function formatProductNamesOnlyReply(products: Product[]): string {
  if (products.length === 0) return 'এখন কোনো পণ্য যুক্ত নেই।';
  const lines = products.slice(0, 30).map((p, i) => `${i + 1}. ${p.name}`);
  return [
    'আমাদের কাছে যেসব পণ্য রয়েছে:',
    '',
    lines.join('\n'),
    '',
    'কোন পণ্যটির দাম বা বিস্তারিত জানতে চান?',
  ].join('\n');
}

export function resolveContextProductFromHistory(
  currentMessage: string,
  history: Array<{ role: 'customer' | 'assistant'; text: string }> | undefined,
  products: Product[]
): Product | null {
  if (products.length === 0) return null;
  // 1. Check current message itself first (e.g., "কাউনের চালের ডেলিভারি চার্জ কত?")
  const directHit = findBestMatchingProduct(currentMessage, products, 5);
  if (directHit) return directHit.product;

  // 2. Scan recent history newest -> oldest (prefer customer mentions, fall back to assistant single-product replies)
  if (!Array.isArray(history) || history.length === 0) return null;
  const recent = history.slice(-8).reverse();
  for (const turn of recent) {
    if (turn.role !== 'customer') continue;
    if (isDeliveryChargeQuestion(turn.text) && findBestMatchingProduct(turn.text, products, 7) === null) {
      continue;
    }
    const hit = findBestMatchingProduct(turn.text, products, 5);
    if (hit) return hit.product;
  }
  for (const turn of recent) {
    if (turn.role !== 'assistant') continue;
    const hit = findAllMatchingProducts(turn.text, products, 10);
    // Only trust assistant turn if one product stands out clearly (not a full catalog dump)
    if (hit.length === 1 || (hit.length >= 2 && hit[0].score >= hit[1].score + 4)) {
      return hit[0].product;
    }
  }
  return null;
}

export function tryLocalZeroTokenReply(params: {
  message: string;
  products: Product[];
  settings: StoreSettings;
  customerOrders: Order[];
  alreadyGreeted: boolean;
  history?: Array<{ role: 'customer' | 'assistant'; text: string }>;
}): LocalReplyMatch | null {
  const { message, products, settings, customerOrders, alreadyGreeted, history } = params;
  if (settings.zeroTokenEnabled === false) return null;

  const raw = (message || '').trim();
  if (!raw || raw.length > 260) return null;
  const lower = raw.toLowerCase();

  // Never run canned shortcuts on system events/reactions/missed calls
  if (classifyNonReplyableSystemEvent(raw)) return null;

  // Keep retail replies strictly free of any wholesale-named catalog items
  const retailProducts = filterRetailSafeProducts(products);

  // Never hijack multi-line burst messages, compound multi-intent questions, or contextual follow-ups
  if (raw.includes('\n')) return null;
  if (isMultiIntentMessage(raw)) return null;
  if (/(বুঝেছি|বুঝছি|bujchi|bujhsi|উপরে|upore|বললাম|bollam|কি\s*না|ki\s*na|কিন্তু|kintu|তবে|tobe|আগের|ager|ভুলভাল|ভুল\s*উত্তর|এটা\s*না|এটা\s*নয়|এটা\s*নয়|রিপ্লাই\s*দিচ্ছ|উত্তর\s*দিচ্ছ)/i.test(lower)) {
    return null;
  }
  // Never hijack "শুধু নাম দিন" with a full price list — return clean names-only list instead!
  if (/(শুধু\s*নাম|shudhu\s*nam|only\s*names?|just\s*names?|নাম\s*লিস্ট)/i.test(lower)) {
    return {
      reply: formatProductNamesOnlyReply(retailProducts),
      matchedProductId: null,
      matchedProductName: null,
      intent: 'পণ্যের নাম তালিকা (০ টোকেন)',
    };
  }
  // Never hijack acknowledgments or closings with canned price/order prompts — let AI reply naturally once
  if (isAckOrClosingMessage(raw)) return null;

  // Do NOT intercept messages with a phone number (even Bangla/spaced/messy!), cancel requests, quantity updates, complaints, add-to-order, saved-address orders, or bargaining/wholesale
  if (extractBdPhoneFromText(raw).length >= 10) return null;
  if (detectCancelRequest(raw)) return null;
  if (detectQuantityChange(raw) !== null) return null;
  if (isWrongProductComplaint(raw)) return null;
  if (isExplicitAddToExistingOrder(raw)) return null;
  if (isReuseSavedAddressIntent(raw)) return null;
  if (/(কমান|ডিসকাউন্ট|discount|দামাদামি|দরদাম|হোলসেল|পাইকারি|wholesale|paikari|bulk|কম\s*দাম|kom\s*dam|last\s*price)/i.test(lower)) {
    return null;
  }
  // Do NOT intercept explicit order-placement intent containing address keywords or follow-up price asks
  if (/(অর্ডার\s*(করব|করতে|কনফার্ম|নিব)|order\s*(confirm|korbo|korte)|ঠিকানা|thikana|address|কত\s*টাকা\s*লাগবে|নিতে\s*চাই)/i.test(lower)) {
    return null;
  }
  // Let Smart MOQ Engine handle MOQ policy FAQs, ambiguous variants, and quantity-specific price calculations cleanly
  if (tryMoqPolicyFaqReply(raw, retailProducts)) return null;
  if (detectProductAmbiguity(raw, retailProducts)) return null;
  if (extractOrderItemsFromText(raw, retailProducts).length > 0) return null;

  const lastAssistantText =
    Array.isArray(history) && history.length > 0
      ? ([...history].reverse().find((t) => t.role === 'assistant')?.text || '').trim()
      : '';
  const avoidRepeat = (candidate: string) =>
    lastAssistantText && lastAssistantText.replace(/\s+/g, ' ') === candidate.replace(/\s+/g, ' ');

  // 1. Custom Merchant Quick-Reply FAQs (ONLY for clear single-intent matches; avoid repeating identical reply!)
  const rules = Array.isArray(settings.quickReplies) ? settings.quickReplies : [];
  for (const rule of rules) {
    if (!rule.enabled || !rule.keywords?.trim() || !rule.reply?.trim()) continue;
    const tokens = rule.keywords
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t.length >= 2);
    if (tokens.some((t) => lower.includes(t))) {
      const candidate = rule.reply.trim();
      if (avoidRepeat(candidate)) return null;
      return {
        reply: candidate,
        matchedProductId: null,
        matchedProductName: null,
        intent: 'অটো FAQ (০ টোকেন)',
      };
    }
  }

  // 2. Order status / tracking check (0 AI tokens)
  const orderCodeMatch = raw.match(/ORD-\d+/i);
  if (
    orderCodeMatch ||
    /(আমার\s*অর্ডার|অর্ডারের?\s*(অবস্থা|স্ট্যাটাস|আপডেট)|কোথায়\s*আছে|ট্র্যাকিং|tracking|kobe\s*pabo|amar\s*order)/i.test(
      lower
    )
  ) {
    const target = orderCodeMatch
      ? customerOrders.find((o) => o.orderCode.toUpperCase() === orderCodeMatch[0].toUpperCase())
      : customerOrders[0];
    if (target) {
      const itemsText =
        Array.isArray(target.items) && target.items.length > 0
          ? target.items.map((it) => `${it.productName} × ${it.quantity}`).join(', ')
          : `${target.productName} × ${target.quantity}`;
      const lines = [
        `আপনার অর্ডারের সর্বশেষ তথ্য:`,
        '',
        `অর্ডার নং: ${target.orderCode}`,
        `স্ট্যাটাস: ${ORDER_STATUS_BN[target.status]}`,
        `পণ্য: ${itemsText}`,
        `মোট বিল: ৳${target.totalAmount}`,
        target.courierName ? `কুরিয়ার: ${target.courierName}` : '',
        target.trackingCode ? `CN / ট্র্যাকিং কোড: ${target.trackingCode}` : '',
        target.courierStatus ? `কুরিয়ার আপডেট: ${target.courierStatus}` : '',
      ].filter((l, i, arr) => (l === '' ? i > 0 && arr[i - 1] !== '' : true));
      return {
        reply: lines.join('\n'),
        matchedProductId: target.productId,
        matchedProductName: target.productName,
        intent: 'অর্ডার ট্র্যাকিং (০ টোকেন)',
      };
    }
  }

  // 3. Simple pure greeting (only when there's NO unanswered prior question!)
  if (
    /^(hi+|hello+|hey+|hlw|assalamu?\s*alaikum|salam|আসসালামু\s*আলাইকুম|সালাম|হ্যালো|হাই|হেলো|কেমন\s*আছেন)[!.,?\s।]*$/i.test(
      raw
    )
  ) {
    const hasRecentUnanswered =
      Array.isArray(history) &&
      history.length > 0 &&
      history[history.length - 1]?.role === 'customer';
    if (hasRecentUnanswered) return null;
    if (alreadyGreeted) {
      return {
        reply: 'জি, বলুন — কোন প্রোডাক্ট সম্পর্কে জানতে চান বা অর্ডার করবেন?',
        matchedProductId: null,
        matchedProductName: null,
        intent: 'সাধারণ প্রশ্ন (০ টোকেন)',
      };
    }
    const isSalam = /(salam|salaam|আসসালামু|সালাম)/i.test(raw);
    return {
      reply: isSalam
        ? 'ওয়ালাইকুম আসসালাম! কোন প্রোডাক্টের দাম বা তথ্য জানতে চান?'
        : `হ্যালো! ${settings.shopName}-এ কোন প্রোডাক্ট সম্পর্কে জানতে চান?`,
      matchedProductId: null,
      matchedProductName: null,
      intent: 'অভিবাদন (০ টোকেন)',
    };
  }

  // 4. Full catalog / price list request (only standalone)
  if (
    /(সব\s*প্রোডাক্ট|প্রোডাক্ট\s*লিস্ট|লিস্ট\s*দেন|দামের?\s*তালিকা|ক্যাটালগ|কি\s*কি\s*আছে|কি\s*কি\s*পণ্য|price\s*list|catalog|all\s*products?|list\s*den|ki\s*ki\s*ache)/i.test(
      lower
    ) &&
    !isCodOrPaymentQuestion(lower)
  ) {
    const candidate = formatSpacedCatalogReply(retailProducts, settings);
    if (avoidRepeat(candidate)) return null;
    return {
      reply: candidate,
      matchedProductId: null,
      matchedProductName: null,
      intent: 'প্রোডাক্ট লিস্ট (০ টোকেন)',
    };
  }

  // 5. Payment / Cash on Delivery check (BEFORE delivery charge so COD questions NEVER return delivery charge!)
  const isCodAsk = isCodOrPaymentQuestion(raw);
  const isDeliveryAsk = isDeliveryChargeQuestion(raw);
  if (isCodAsk && !isDeliveryAsk) {
    const pmText = (settings.paymentMethods || '').trim() || 'ক্যাশ অন ডেলিভারি (পণ্য হাতে পেয়ে টাকা পরিশোধ), বিকাশ ও নগদ';
    const hasCod = /(ক্যাশ\s*অন|cash\s*on|cod|হাতে\s*পেয়ে|হাতে\s*পেয়ে)/i.test(pmText);
    const candidate = hasCod
      ? `জি, আমাদের এখানে ক্যাশ অন ডেলিভারি সুবিধা আছে—পণ্য হাতে পেয়ে টাকা পরিশোধ করতে পারবেন। পেমেন্ট পদ্ধতি: ${pmText}।`
      : `পেমেন্ট পদ্ধতি: ${pmText}।`;
    if (avoidRepeat(candidate)) return null;
    return {
      reply: candidate,
      matchedProductId: null,
      matchedProductName: null,
      intent: 'পেমেন্ট / COD তথ্য (০ টোকেন)',
    };
  }

  // 6. Delivery charge / time (ONLY when purely about delivery and not repeating same text!)
  const alsoAsksProductPrice = /(দাম|প্রাইস|price|dam)/i.test(lower);
  if (isDeliveryAsk && !alsoAsksProductPrice && !isCodAsk) {
    const contextProduct = resolveContextProductFromHistory(raw, history, retailProducts);
    const contextSpec = contextProduct ? parseProductMoqSpec(contextProduct) : null;
    const isSpecificAreaAsk = /(গাজীপুর|সাভার|কেরানীগঞ্জ|নারায়ণগঞ্জ|মিরপুর|উত্তরা|ধানমন্ডি|চট্টগ্রাম|সিলেট|রাজশাহী|খুলনা|বরিশাল|রংপুর|ময়মনসিংহ|সাব|অগ্রিম|advance|শুক্রবার|রিটার্ন|চেক)/i.test(
      lower
    );
    const templates = extractDeliveryReplyTemplates(settings.knowledgeParagraph);
    const freePara = extractDeliveryPolicyParagraph(settings.knowledgeParagraph);

    if (isSpecificAreaAsk && freePara && !contextSpec?.freeDelivery) {
      return null;
    }

    const chargePair = contextProduct && contextSpec
      ? computeDeliveryChargePair({
          items: [
            {
              productId: contextProduct.id,
              productName: contextProduct.name,
              quantity: Math.max(1, contextSpec.packageQty || contextSpec.moqQty || 1),
              unitPrice: contextSpec.unitPrice,
            },
          ],
          products: retailProducts,
          settings,
        })
      : null;

    const isFreeForContext = Boolean(contextSpec?.freeDelivery || chargePair?.isFree);
    const insideCharge = chargePair ? chargePair.inside.charge : settings.deliveryInsideDhaka;
    const outsideCharge = chargePair ? chargePair.outside.charge : settings.deliveryOutsideDhaka;
    const timeStr = (settings.deliveryTime || '').trim() || 'ঢাকার ভেতরে ২৪ ঘণ্টা এবং ঢাকার বাইরে ২–৩ কার্যদিবস';

    let reply: string;
    if (isFreeForContext && contextProduct) {
      if (templates.freeProductReply) {
        reply = renderDeliveryReplyTemplate(templates.freeProductReply, {
          productName: contextProduct.name,
          insideCharge: 0,
          outsideCharge: 0,
          deliveryTime: timeStr,
          isFree: true,
        });
      } else {
        reply = `${contextProduct.name}-এ ডেলিভারি চার্জ সম্পূর্ণ ফ্রি! সময় লাগে ${timeStr}।`;
      }
    } else if (templates.standardReply) {
      reply = renderDeliveryReplyTemplate(templates.standardReply, {
        productName: contextProduct?.name || null,
        insideCharge,
        outsideCharge,
        deliveryTime: timeStr,
        isFree: false,
      });
    } else if (freePara && freePara.length <= 260) {
      reply = contextProduct
        ? `${contextProduct.name} এর জন্য ডেলিভারি তথ্য:\n${freePara}`
        : freePara;
    } else {
      const summary = formatDeliveryPolicySummaryBn(settings);
      reply = contextProduct
        ? `${contextProduct.name}-এ ডেলিভারি চার্জ: ${summary}। সময় লাগে ${timeStr}।`
        : `ডেলিভারি ${summary}। সময় লাগে ${timeStr}।`;
    }

    if (avoidRepeat(reply)) return null;
    return {
      reply,
      matchedProductId: contextProduct ? contextProduct.id : null,
      matchedProductName: contextProduct ? contextProduct.name : null,
      intent: contextProduct
        ? `ডেলিভারি তথ্য — ${contextProduct.name} (০ টোকেন)`
        : 'ডেলিভারি তথ্য (০ টোকেন)',
    };
  }

  // 7. Specific product name / SKU / photo lookup — retail-safe catalog only!
  const isPriceOrStockQuery =
    /(দাম|প্রাইস|কত|price|dam|koto|স্টক|আছে|stock|ache|available|বিস্তারিত|ডিটেইল|details)/i.test(
      lower
    );
  const isPhotoQuery =
    /(ছবি|পিক|পিকচার|ফটো|ইমেজ|pic|pics|picture|photo|photos|image|images|দেখান|দেখি|দেখতে\s*চাই|পাঠান)/i.test(
      lower
    );
  if (retailProducts.length > 0) {
    const matches = findAllMatchingProducts(lower, retailProducts, 5);
    const isStandaloneProductName =
      matches.length > 0 &&
      matches[0].score >= 7 &&
      raw.length <= 60 &&
      !isNewOrderActionPhrase(raw) &&
      !isDeliveryAsk &&
      !isQuestionOrChitchatMessage(raw);
    if (matches.length > 0 && (isPriceOrStockQuery || isPhotoQuery || isStandaloneProductName)) {
      const topScore = matches[0].score;
      const hasMultiConnector =
        /(?:\s+(?:আর|এবং|ও|সাথে|and|ar|evong|plus)\s+|[,+/&])/i.test(lower);
      const isPluralAsk = /(কোনগুলো|কোন\s*কোন|সব|ধরন|গুলো|দুটো|দুইটা|দুটি|তিনটা|list|all)/i.test(lower);
      const strongDistinctMatches = matches.filter(
        (m) => m.score >= Math.max(8, Math.round(topScore * 0.65))
      );
      const closeMatches = matches
        .filter((m) => m.score >= Math.max(5, topScore - 2))
        .map((m) => m.product);
      const selected =
        (hasMultiConnector && strongDistinctMatches.length >= 2) ||
        (isPluralAsk && strongDistinctMatches.length >= 2)
          ? strongDistinctMatches.slice(0, 6).map((m) => m.product)
          : closeMatches.length >= 2 && matches[1].score >= 7 && !/ফুল\s*ফাইবার|হাফ\s*ফাইবার/.test(lower)
            ? closeMatches.slice(0, 6)
            : matches.length === 1 || matches[0].score >= matches[1].score + 1
              ? [matches[0].product]
              : closeMatches.slice(0, 4);
      const anyPhotoAttached = selected.some(
        (p) => Boolean(p.imageUrl?.trim()) || (Array.isArray(p.images) && p.images.some((u) => Boolean(u?.trim())))
      );
      let replyText = formatMultiProductReply(selected, settings);
      if (isPhotoQuery && anyPhotoAttached && !replyText.includes('ছবি')) {
        replyText = `${selected.length === 1 ? `${selected[0].name}-এর ছবি ও বিস্তারিত নিচে দেওয়া হলো:\n\n` : 'নিচে ছবি ও বিস্তারিত দেওয়া হলো:\n\n'}${replyText}`;
      }
      if (avoidRepeat(replyText)) return null;
      return {
        reply: replyText,
        matchedProductId: selected[0].id,
        matchedProductName: selected[0].name,
        matchedProductIds: selected.map((p) => p.id),
        intent: isPhotoQuery ? 'পণ্যের ছবি ও দাম (০ টোকেন)' : 'দাম ও স্টক (০ টোকেন)',
      };
    }
  }

  if (/(ফোন\s*নম্বর|নাম্বার\s*দেন|কল\s*করব|phone\s*number|contact\s*number|number\s*den)/i.test(lower)) {
    return {
      reply: `আমাদের যোগাযোগের নম্বর: ${settings.orderPhone}।`,
      matchedProductId: null,
      matchedProductName: null,
      intent: 'যোগাযোগ তথ্য (০ টোকেন)',
    };
  }

  return null;
}

export async function callOpenAiCompatibleProvider(params: {
  provider: Exclude<AiProviderId, 'gemini'>;
  systemInstruction: string;
  userMessage: string;
  history?: Array<{ role: 'customer' | 'assistant'; text: string }>;
  timeoutMs?: number;
}): Promise<{ content: string; modelUsed: string }> {
  const { provider, systemInstruction, userMessage, history = [], timeoutMs = 10000 } = params;
  const config: Record<
    Exclude<AiProviderId, 'gemini'>,
    { apiKey: string | undefined; endpoint: string; models: string[] }
  > = {
    openrouter: {
      apiKey: process.env.OPENROUTER_API_KEY?.trim(),
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      models: Array.from(
        new Set([
          process.env.OPENROUTER_MODEL?.trim() || 'google/gemini-2.0-flash-lite-001',
          ...OPENROUTER_FREE_FALLBACK_MODELS,
        ])
      ),
    },
    groq: {
      apiKey: process.env.GROQ_API_KEY?.trim(),
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      models: [process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile'],
    },
    openai: {
      apiKey: process.env.OPENAI_API_KEY?.trim(),
      endpoint: 'https://api.openai.com/v1/chat/completions',
      models: [process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini'],
    },
    deepseek: {
      apiKey: process.env.DEEPSEEK_API_KEY?.trim(),
      endpoint: 'https://api.deepseek.com/chat/completions',
      models: [process.env.DEEPSEEK_MODEL?.trim() || 'deepseek-chat'],
    },
  };

  const target = config[provider];
  if (!target.apiKey) {
    throw new Error(`${provider} API key not configured`);
  }

  const chatMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    {
      role: 'system',
      content: `${systemInstruction}\n\nIMPORTANT: Return ONLY valid JSON with keys: reply (string), matchedProductId (string|null), matchedProductName (string|null), matchedProductIds (string[]), mediaSummary (string|null), intent (string), escalationCategory ("none"|"discount"|"wholesale"|"both"|"cancel_request"), orderDraft ({action:"none"|"create"|"modify"|"add_item"|"cancel_request", shouldCreateOrder:boolean, targetOrderCode:string|null, customerName:string|null, phone:string|null, address:string|null, quantity:number|null, deliveryArea:"inside_dhaka"|"outside_dhaka"|"unknown", cancelReason:string|null}|null).`,
    },
    ...history.slice(-24).map((t) => ({
      role: (t.role === 'customer' ? 'user' : 'assistant') as 'user' | 'assistant',
      content: t.text,
    })),
    { role: 'user', content: userMessage },
  ];

  let lastErr: unknown;
  for (const model of target.models) {
    const modelHealthKey = `${provider}:${model}`;
    if (target.models.length > 1 && isAiModelInCooldown(modelHealthKey)) {
      continue;
    }
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(target.endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${target.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: chatMessages,
        }),
        signal: controller.signal,
      });
      if (!resp.ok) {
        const errBody = await resp.text();
        throw new Error(`${provider} (${model}) HTTP ${resp.status}: ${errBody.slice(0, 140)}`);
      }
      const data = (await resp.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const content = data.choices?.[0]?.message?.content?.trim();
      if (!content) throw new Error(`${provider} (${model}) returned empty reply`);
      const latency = Date.now() - startedAt;
      recordAiAttemptSuccess(modelHealthKey, latency);
      recordAiAttemptSuccess(provider, latency);
      return { content, modelUsed: `${provider}/${model}` };
    } catch (err) {
      lastErr = err;
      recordAiAttemptFailure(modelHealthKey, err);
    } finally {
      clearTimeout(timer);
    }
  }
  recordAiAttemptFailure(provider, lastErr);
  throw lastErr instanceof Error ? lastErr : new Error(`${provider} failed`);
}
