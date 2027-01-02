import type { Escalation, Order, OrderItem, OrderStatus, Product } from '../types';
import {
  PAYMENT_METHOD_LABELS_BN,
  formatDueBreakdownText,
  resolveOrderPaymentBreakdown,
} from './payment';

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'নতুন / পেন্ডিং',
  confirmed: 'কনফার্মড',
  shipped: 'কুরিয়ারে / পথে',
  delivered: 'ডেলিভার্ড',
  cancelled: 'বাতিল',
};

const UNICODE_DIGIT_MAP: Record<string, string> = {
  // Bengali digits
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
  // Arabic-Indic digits
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  // Persian / Extended Arabic-Indic digits
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

const SPOKEN_DIGIT_WORDS: Array<[RegExp, string]> = [
  [/(?:^|[\s,;|])(জিরো|শূন্য|শূণ্য|zero|oh)(?=$|[\s,;|])/gi, '0'],
  [/(?:^|[\s,;|])(ওয়ান|ওয়ান|এক|one)(?=$|[\s,;|])/gi, '1'],
  [/(?:^|[\s,;|])(টু|দুই|two)(?=$|[\s,;|])/gi, '2'],
  [/(?:^|[\s,;|])(থ্রি|থ্রী|তিন|three)(?=$|[\s,;|])/gi, '3'],
  [/(?:^|[\s,;|])(ফোর|চার|four)(?=$|[\s,;|])/gi, '4'],
  [/(?:^|[\s,;|])(ফাইভ|পাঁচ|পাচ|five)(?=$|[\s,;|])/gi, '5'],
  [/(?:^|[\s,;|])(সিক্স|ছয়|ছয়|six)(?=$|[\s,;|])/gi, '6'],
  [/(?:^|[\s,;|])(সেভেন|সাত|seven)(?=$|[\s,;|])/gi, '7'],
  [/(?:^|[\s,;|])(এইট|আট|eight)(?=$|[\s,;|])/gi, '8'],
  [/(?:^|[\s,;|])(নাইন|নয়|নয়|nine)(?=$|[\s,;|])/gi, '9'],
];

/** Converts Bengali/Arabic/Persian digits to English ASCII 0-9 and strips invisible zero-width characters. */
export function digitsToEnglish(input: string): string {
  return (input || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[০-৯٠-٩۰-۹]/g, (ch) => UNICODE_DIGIT_MAP[ch] || ch);
}

function replaceSpokenDigits(input: string): string {
  let out = input;
  // Repeat twice so adjacent spoken words can match cleanly
  for (let i = 0; i < 2; i++) {
    for (const [re, digit] of SPOKEN_DIGIT_WORDS) {
      out = out.replace(re, ` ${digit} `);
    }
  }
  return out;
}

/**
 * Converts ANY messy BD phone input (Bangla digits, spaces, dashes, +880, 00880, missing leading 0, dots, spoken words)
 * into clean courier-ready English 11-digit format: "01XXXXXXXXX".
 */
export function normalizeBdPhoneLocal(phone: string): string {
  const ascii = digitsToEnglish(phone || '');
  // Extract directly from raw digits first; if short, also try spoken-word conversion
  let digits = ascii.replace(/\D+/g, '');
  if (digits.length < 10) {
    digits = replaceSpokenDigits(ascii).replace(/\D+/g, '');
  }
  if (!digits) return '';
  if (digits.startsWith('00880') && digits.length >= 15) {
    const local = `0${digits.slice(5, 15)}`;
    if (/^01[3-9]\d{8}$/.test(local)) return local;
  }
  if (digits.startsWith('880') && digits.length >= 13) {
    const local = `0${digits.slice(3, 13)}`;
    if (/^01[3-9]\d{8}$/.test(local)) return local;
  }
  if (digits.startsWith('8801') && digits.length >= 13) {
    const local = digits.slice(2, 13);
    if (/^01[3-9]\d{8}$/.test(local)) return local;
  }
  if (digits.startsWith('01') && digits.length === 11 && /^01[3-9]\d{8}$/.test(digits)) {
    return digits;
  }
  if (digits.startsWith('1') && digits.length === 10 && /^1[3-9]\d{8}$/.test(digits)) {
    return `0${digits}`;
  }
  // If pasted extra trailing chars/digits, extract the valid BD mobile sequence
  const embedded = digits.match(/(?:00880|880|88)?(0?1[3-9]\d{8})/);
  if (embedded?.[1]) {
    return embedded[1].length === 10 ? `0${embedded[1]}` : embedded[1];
  }
  return digits;
}

/**
 * Extracts the FIRST Bangladesh mobile number from arbitrary messy Bengali/Banglish text
 * (e.g., "আমার নাম্বার ০১৮৫৫-৬৬৩ ৮৪৫" or "+৮৮০ ১৭১১.২২৩৩৪৪" or "জিরো ওয়ান সেভেন...")
 * and returns clean English "01XXXXXXXXX".
 */
export function extractBdPhoneFromText(text: string): string {
  const ascii = digitsToEnglish(text || '');
  // Match optional +88/0088/88 prefix followed by 01[3-9] or 1[3-9] and 8 digits with ANY separators
  const sep = '[\\s\\-._/()|]*';
  const pattern = new RegExp(
    `(?:(?:\\+|00)?88${sep})?(?:0${sep})?1${sep}[3-9](?:${sep}\\d){8}(?!\\d)`,
    'g'
  );
  const match = ascii.match(pattern);
  if (match && match.length > 0) {
    const normalized = normalizeBdPhoneLocal(match[0]);
    if (/^01[3-9]\d{8}$/.test(normalized)) return normalized;
  }

  // Secondary check: spoken Bengali/English digit words
  const spokenConverted = replaceSpokenDigits(ascii);
  const spokenMatch = spokenConverted.match(pattern);
  if (spokenMatch && spokenMatch.length > 0) {
    const normalized = normalizeBdPhoneLocal(spokenMatch[0]);
    if (/^01[3-9]\d{8}$/.test(normalized)) return normalized;
  }

  return '';
}

/** Strips messy/Bengali/spaced BD phone numbers from text cleanly. */
export function stripBdPhonesFromText(text: string): string {
  const ascii = digitsToEnglish(text || '');
  const sep = '[\\s\\-._/()|]*';
  const pattern = new RegExp(
    `(?:(?:\\+|00)?88${sep})?(?:0${sep})?1${sep}[3-9](?:${sep}\\d){8}(?!\\d)`,
    'g'
  );
  return ascii.replace(pattern, ' ').replace(/\s{2,}/g, ' ').trim();
}

const INVALID_NAME_TOKENS = new Set([
  'কি', 'কী', 'কত', 'কোন', 'কবে', 'কোথায়', 'কোথায়', 'কেমন', 'কেন', 'হবে', 'দেন', 'দিন', 'দাও', 'নিব', 'নেব',
  'লাগবে', 'চাই', 'আছে', 'নেই', 'নাই', 'ভাই', 'ভাইয়া', 'ভাইয়া', 'আপু', 'বস', 'স্যার', 'বলুন', 'বলেন',
  'ঠিকানা', 'মোবাইল', 'ফোন', 'নাম্বার', 'নম্বর', 'অর্ডার', 'ডেলিভারি', 'দাম', 'প্রাইস', 'টাকা', 'কেজি',
  'গ্রাম', 'লিটার', 'পিস', 'বক্স', 'প্যাকেট', 'বোতল', 'কাস্টমার', 'আমি', 'আমার', 'তোমার', 'আপনার', 'আপনারা',
  'সম্পর্কে', 'জানো', 'জানেন', 'বন্ধ', 'খোলা', 'বাসা', 'কোয়ালিটি', 'ধন্যবাদ', 'ওকে', 'ওঁকে', 'আচ্ছা',
  'এটা', 'নয়', 'নয়', 'না', 'হ্যাঁ', 'হ্যা', 'জি', 'জ্বি', 'ভুল', 'সঠিক',
  'phone', 'mobile', 'number', 'address', 'order', 'delivery', 'price', 'yes', 'no', 'ok', 'okay',
  'hi', 'hello', 'hey', 'salam', 'sir', 'vai', 'bhai', 'apu', 'what', 'koto', 'lagbe', 'chai', 'den',
  'din', 'daw', 'nibo', 'nebo', 'kg', 'pcs', 'liter', 'gm', 'dhaka', 'customer', 'name', 'nam',
  'missed', 'voice', 'video', 'call', 'reacted', 'deleted', 'message', 'thanks', 'thank',
]);

/**
 * Extracts a customer's real name when explicitly provided in chat (Bangla, Banglish, or English).
 * Examples: "আমার নাম রফিকুল ইসলাম", "নাম: করিম আহমেদ", "Name: Tanvir", "my name is Rahim".
 */
export function extractCustomerNameFromText(text: string): string {
  const raw = (text || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (!raw || raw.length < 4 || raw.length > 400) return '';
  // Reject denials/corrections like "আমার নাম তো এটা না" and WhatsApp system banners
  if (/(?:আমার\s+নাম\s*(?:তো|টা)?\s*এটা\s*(?:না|নয়|নয়)|missed\s+(?:voice|video)\s+call|reacted\s+.+\s+to\s+)/i.test(raw)) {
    return '';
  }

  const patterns: RegExp[] = [
    /(?:^|[\s,;|।!?\n])(?:আমার\s+নাম|amr\s+nam|amar\s+nam|amar\s+name|my\s+name(?:\s+is)?)\s*[:=\-–—]?\s*([^\n,;।|!?]{2,60})/i,
    /(?:^|[\s,;|।!?\n])(?:নাম|nam|name)\s*[:=\-–—]\s*([^\n,;।|!?]{2,60})/i,
    /(?:^|\n)\s*(?:নাম|nam|name)\s+([^\n,;।|!?]{2,50})/i,
    /(?:^|[\s,;|।!?\n])(?:i\s*am|i'm|this\s+is)\s+([A-Za-z][A-Za-z.\s]{1,40})/i,
  ];

  for (const re of patterns) {
    const match = raw.match(re);
    if (!match?.[1]) continue;
    let candidate = stripBdPhonesFromText(match[1]);

    // Trim at trailing address/phone/order markers on the same line (Unicode-safe — avoids ASCII \b bug on Bengali text)
    candidate = candidate
      .split(
        /\s+(?:ঠিকানা|thikana|address|addr|মোবাইল|ফোন|নাম্বার|নম্বর|mobile|phone|number|cell|বাসা|house|রোড|road|গ্রাম|gram|থানা|thana|জেলা|district|পোস্ট|অর্ডার|order|লাগবে|lagbe|চাই|chai|দেন|den|দিন|din|নিব|নেব|nibo|nebo|পাঠান|পাঠাও|কেজি|kg|গ্রাম|gm|লিটার|liter|পিস|pcs|এবং|আর|ও)(?=$|[\s:.,;\-–—])/i
      )[0]
      .trim();

    // Remove stray punctuation & leading/trailing hyphens or colons
    candidate = candidate
      .replace(/^[\s:.,;\-–—"'`()[\]{}]+|[\s:.,;\-–—"'`()[\]{}]+$/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

    // Reject if it contains digits, is too short/long, or has too many words
    if (candidate.length < 2 || candidate.length > 50) continue;
    if (/\d|[০-৯]/.test(candidate)) continue;
    if (/[?!؟@#$%^*+=<>~\\/]/.test(candidate)) continue;
    const words = candidate.split(/\s+/).filter(Boolean);
    if (words.length < 1 || words.length > 5) continue;

    // Reject if all words are stopwords/generic terms or sentence looks like a question/complaint
    const lowerWords = words.map((w) => w.toLowerCase());
    if (lowerWords.every((w) => INVALID_NAME_TOKENS.has(w))) continue;
    if (words.length === 1 && INVALID_NAME_TOKENS.has(lowerWords[0])) continue;
    if (/(হবে|দেন|দিন|দাও|কত|কোথায়|কোথায়|বলুন|বলেন|কেন|কবে|জানো|জানেন|আছে|নয়|নয়)\s*$/.test(candidate)) continue;
    if (/^(কি|কী|কোন|কত|হয়|না|হ্যাঁ|হ্যা|জি|জ্বি|তো|আমার|তোমার|আপনার)$/i.test(lowerWords[0])) continue;

    return candidate;
  }

  return '';
}

const INVISIBLE_BIDI_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

/** Removes invisible zero-width/bidi characters and WhatsApp's leading "~" push-name prefix. */
export function cleanProfileNameText(value?: string | null): string {
  return String(value || '')
    .replace(INVISIBLE_BIDI_RE, '')
    .replace(/\u00A0/g, ' ')
    .replace(/^\s*~\s*/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Returns true if the given name string is actually just a phone number
 * (e.g. "+880 1841-728221", "01841-728221", "8801841728221", "০১৮৪১-৭২৮২২১").
 */
export function isPhoneLikeName(value?: string | null): boolean {
  const cleaned = cleanProfileNameText(value);
  if (!cleaned) return false;
  const ascii = digitsToEnglish(cleaned);
  // Reject if it contains any letters (Latin, Bengali, etc.)
  if (/[A-Za-z\u0980-\u09FF]/.test(ascii)) return false;
  // Must contain only digits and typical phone punctuation
  if (!/^[\d\s+\-()._/|]+$/.test(ascii)) return false;
  const digits = ascii.replace(/\D+/g, '');
  if (digits.length < 10 || digits.length > 15) return false;
  const normalized = normalizeBdPhoneLocal(ascii);
  return normalized.length >= 10 && normalized.length <= 15;
}

/** Returns true for generic fallback labels that should be replaced once a real name arrives. */
export function isPlaceholderCustomerName(value?: string | null): boolean {
  const cleaned = cleanProfileNameText(value);
  if (!cleaned) return true;
  const lower = cleaned.toLowerCase();
  if (
    lower === 'কাস্টমার' ||
    lower === 'ফোন নোটিফিকেশন' ||
    lower === 'customer' ||
    lower === 'unknown'
  ) {
    return true;
  }
  return /^কাস্টমার\s*\(?\d{3,6}\)?$/.test(cleaned);
}

/**
 * Separates phone numbers from customer names cleanly.
 * Never allows a phone-only string (e.g. "+880 1841-728221") to stay in displayName:
 * it moves the normalized phone into `phone`, prefers a real WhatsApp profile name,
 * and otherwise returns a clean placeholder like "কাস্টমার (8221)".
 */
export function cleanCustomerNameAndPhone(
  rawName?: string | null,
  rawPhone?: string | null,
  profileName?: string | null
): {
  displayName: string;
  phone: string;
  whatsappProfileName: string;
  nameIsPlaceholder: boolean;
} {
  const rawPhoneClean = String(rawPhone || '').replace(INVISIBLE_BIDI_RE, '').trim();
  let phone = normalizeBdPhoneLocal(rawPhoneClean) || rawPhoneClean.slice(0, 30);

  const profileCandidate = cleanProfileNameText(profileName);
  let validProfileName = '';
  if (profileCandidate) {
    if (isPhoneLikeName(profileCandidate)) {
      if (!phone) phone = normalizeBdPhoneLocal(profileCandidate);
    } else if (!isPlaceholderCustomerName(profileCandidate)) {
      validProfileName = profileCandidate.slice(0, 80);
    }
  }

  const nameCandidate = cleanProfileNameText(rawName);
  if (!nameCandidate || isPhoneLikeName(nameCandidate)) {
    if (nameCandidate && isPhoneLikeName(nameCandidate) && !phone) {
      phone = normalizeBdPhoneLocal(nameCandidate);
    }
    if (validProfileName) {
      return {
        displayName: validProfileName,
        phone,
        whatsappProfileName: validProfileName,
        nameIsPlaceholder: false,
      };
    }
    const last4 = phone.replace(/\D+/g, '').slice(-4);
    return {
      displayName: last4 ? `কাস্টমার (${last4})` : 'কাস্টমার',
      phone,
      whatsappProfileName: '',
      nameIsPlaceholder: true,
    };
  }

  if (isPlaceholderCustomerName(nameCandidate)) {
    if (validProfileName) {
      return {
        displayName: validProfileName,
        phone,
        whatsappProfileName: validProfileName,
        nameIsPlaceholder: false,
      };
    }
    const last4 = phone.replace(/\D+/g, '').slice(-4);
    return {
      displayName: nameCandidate.slice(0, 80) || (last4 ? `কাস্টমার (${last4})` : 'কাস্টমার'),
      phone,
      whatsappProfileName: '',
      nameIsPlaceholder: true,
    };
  }

  return {
    displayName: nameCandidate.slice(0, 80),
    phone,
    whatsappProfileName: validProfileName,
    nameIsPlaceholder: false,
  };
}

/** International WhatsApp-ready format: "8801XXXXXXXXX" */
export function normalizeBdPhone(phone: string): string {
  const local = normalizeBdPhoneLocal(phone);
  if (!local) return '';
  if (/^01[3-9]\d{8}$/.test(local)) return `88${local}`;
  if (local.startsWith('880') && local.length >= 13) return local;
  return local;
}

export function buildTelUrl(phone: string): string {
  const local = normalizeBdPhoneLocal(phone);
  if (/^01[3-9]\d{8}$/.test(local)) return `tel:${local}`;
  const digits = digitsToEnglish(phone || '').replace(/[^\d+]/g, '');
  return digits ? `tel:${digits}` : '';
}

export type OrderUnitKind = 'kg' | 'l' | 'pcs';

export function resolveOrderItemUnit(
  item: Pick<OrderItem, 'productId' | 'productName'>,
  products: Product[] = []
): OrderUnitKind {
  const cleanName = String(item.productName || '').trim().toLowerCase();
  const matched =
    (item.productId ? products.find((p) => p.id === item.productId) : undefined) ||
    (cleanName
      ? products.find((p) => {
          const pName = p.name.trim().toLowerCase();
          return pName === cleanName || cleanName.includes(pName) || pName.includes(cleanName);
        })
      : undefined);

  const meta = digitsToEnglish(
    `${matched?.variants || ''} ${matched?.shortDescription || ''} ${matched?.name || ''} ${item.productName || ''}`
  ).toLowerCase();

  // Check explicit "একক:" setting first so merchant config always wins
  const explicitUnit = meta.match(
    /(?:^|\|\s*|\s)একক\s*[:\-]\s*(কেজি|গ্রাম|লিটার|মিলি|পিস|বোতল|প্যাকেট|kg|gm|g|gram|liter|ltr|l|ml|pcs|bottle|packet)/i
  );
  if (explicitUnit) {
    const u = explicitUnit[1].toLowerCase();
    if (/^(লিটার|মিলি|liter|ltr|l|ml)$/.test(u)) return 'l';
    if (/^(পিস|বোতল|প্যাকেট|pcs|bottle|packet)$/.test(u)) return 'pcs';
    return 'kg';
  }

  // Check explicit package/MOQ phrase unit (e.g. "প্যাকেজ: ১ লিটার", "প্যাকেজ: ৫০০ গ্রাম")
  const pkgUnit = meta.match(
    /(?:প্যাকেজ|moq)\s*(?:\/\s*moq)?\s*[:\-]\s*[\d.]+\s*(কেজি|গ্রাম|লিটার|মিলি|পিস|বোতল|প্যাকেট|kg|gm|g|gram|liter|ltr|l|ml|pcs|bottle|packet)/i
  );
  if (pkgUnit) {
    const u = pkgUnit[1].toLowerCase();
    if (/^(লিটার|মিলি|liter|ltr|l|ml)$/.test(u)) return 'l';
    if (/^(পিস|বোতল|প্যাকেট|pcs|bottle|packet)$/.test(u)) return 'pcs';
    return 'kg';
  }

  if (/(লিটারভিত্তিক|লিটার|liter|litre|ltr|\bml\b|মিলি)/i.test(meta)) return 'l';
  if (/(কেজি|kg|গ্রাম|gm|gram)/i.test(meta)) return 'kg';
  if (/(পিস|বোতল|প্যাকেট|pcs|piece|bottle|packet|বক্স|box)/i.test(meta)) return 'pcs';
  return 'pcs';
}

export function getOrderUnitLabelBn(unit: OrderUnitKind): string {
  if (unit === 'kg') return 'কেজি';
  if (unit === 'l') return 'লিটার';
  return 'পিস';
}

export function formatOrderItemQty(qty: number, unit: OrderUnitKind): string {
  const safe = Math.round(Math.max(0.01, Number(qty) || 0) * 1000) / 1000;
  if (unit === 'kg') {
    if (safe < 1) return `${Math.round(safe * 1000)} গ্রাম`;
    return `${safe} কেজি`;
  }
  if (unit === 'l') {
    if (safe < 1) return `${Math.round(safe * 1000)} মিলি`;
    return `${safe} লিটার`;
  }
  return `${safe} পিস`;
}

export function summarizeOrderWeight(
  items: OrderItem[],
  products: Product[] = []
): { totalKg: number; totalLiters: number; totalPcs: number; summaryText: string } {
  let totalKg = 0;
  let totalLiters = 0;
  let totalPcs = 0;
  for (const it of items) {
    const qty = Math.max(0, Number(it.quantity) || 0);
    if (qty <= 0) continue;
    const unit = resolveOrderItemUnit(it, products);
    if (unit === 'kg') totalKg += qty;
    else if (unit === 'l') totalLiters += qty;
    else totalPcs += qty;
  }
  totalKg = Math.round(totalKg * 1000) / 1000;
  totalLiters = Math.round(totalLiters * 1000) / 1000;
  totalPcs = Math.round(totalPcs * 1000) / 1000;

  const parts: string[] = [];
  if (totalKg > 0) parts.push(formatOrderItemQty(totalKg, 'kg'));
  if (totalLiters > 0) parts.push(formatOrderItemQty(totalLiters, 'l'));
  return { totalKg, totalLiters, totalPcs, summaryText: parts.join(' · ') };
}

export function getEffectiveOrderItems(order: Order): OrderItem[] {
  if (Array.isArray(order.items) && order.items.length > 0) {
    return order.items;
  }
  return [
    {
      productId: order.productId,
      productName: order.productName || 'পণ্য',
      quantity: Math.max(0.01, Number(order.quantity) || 1),
      unitPrice: Math.max(0, Number(order.unitPrice) || 0),
    },
  ];
}

const BN_MONTHS_SHORT = [
  'জানু',
  'ফেব্রু',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টে',
  'অক্টো',
  'নভে',
  'ডিসে',
];

const BN_DIGIT_CHARS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

function toBnDigits(str: string | number): string {
  return String(str).replace(/\d/g, (d) => BN_DIGIT_CHARS[Number(d)] ?? d);
}

export function formatOrderDateTimeBn(isoDate?: string): string {
  if (!isoDate) return '';
  const ms = Date.parse(isoDate);
  if (!Number.isFinite(ms)) return '';
  // Shift to Asia/Dhaka (UTC+6) and read UTC components for deterministic output
  const dhaka = new Date(ms + 6 * 60 * 60 * 1000);
  const day = toBnDigits(dhaka.getUTCDate());
  const month = BN_MONTHS_SHORT[dhaka.getUTCMonth()] || '';
  const year = toBnDigits(dhaka.getUTCFullYear());
  let hour24 = dhaka.getUTCHours();
  const min = String(dhaka.getUTCMinutes()).padStart(2, '0');
  const ampm = hour24 >= 12 ? 'PM' : 'AM';
  let hour12 = hour24 % 12;
  if (hour12 === 0) hour12 = 12;
  const hourStr = toBnDigits(String(hour12).padStart(2, '0'));
  const minStr = toBnDigits(min);
  return `${day} ${month} ${year} · ${hourStr}:${minStr} ${ampm}`;
}

export function buildOrderInvoiceText(
  order: Order,
  shopName?: string,
  products: Product[] = [],
  options?: { plain?: boolean }
): string {
  const plain = Boolean(options?.plain);
  const items = getEffectiveOrderItems(order);
  const weightSummary = summarizeOrderWeight(items, products);
  const subtotal = Math.round(
    items.reduce(
      (sum, it) =>
        sum + Math.max(0, Number(it.unitPrice) || 0) * Math.max(0.01, Number(it.quantity) || 1),
      0
    )
  );
  const itemLines = items.map((it) => {
    const cleanName = String(it.productName || 'পণ্য').trim();
    const qty = Math.max(0.01, Number(it.quantity) || 1);
    const price = Math.max(0, Number(it.unitPrice) || 0);
    const lineTotal = Math.round(price * qty);
    const unit = resolveOrderItemUnit(it, products);
    const alreadyHasUnit = /\d\s*(kg|কেজি|gm|গ্রাম|লিটার|liter|litre|ltr|ml|মিলি|পিস|pcs)\b/i.test(
      cleanName
    );
    const qtyText = alreadyHasUnit && qty === 1 ? '' : ` — ${formatOrderItemQty(qty, unit)}`;
    const priceText = lineTotal > 0 ? ` (৳${lineTotal})` : '';
    return `• ${cleanName}${qtyText}${priceText}`;
  });

  const cleanAddress = (order.address || '')
    .replace(/^(?:(?:ডেলিভারি\s*ঠিকানা|ঠিকানা|address)\s*[:\-–=]?\s+)+/i, '')
    .trim();
  const displayShop = (shopName || '').trim() || 'ফানি বাজার';
  const deliveryCharge = Math.max(0, Math.round(Number(order.deliveryCharge) || 0));
  const discount = Math.max(0, Math.round(Number(order.discount) || 0));
  const totalBill =
    Number(order.totalAmount) > 0
      ? Math.round(Number(order.totalAmount))
      : Math.max(0, subtotal + deliveryCharge - discount);
  const bold = (s: string) => (plain ? s : `*${s}*`);

  const payment = resolveOrderPaymentBreakdown({
    totalAmount: totalBill,
    deliveryCharge,
    advanceAmount: order.advanceAmount,
    paymentType: order.paymentType,
    paymentMethod: order.paymentMethod,
    codAmount: order.codAmount,
  });
  const hasExplicitMethod = Boolean(order.paymentMethod && order.paymentMethod !== 'cod');
  const methodSuffix = hasExplicitMethod
    ? ` (${PAYMENT_METHOD_LABELS_BN[payment.paymentMethod]})`
    : '';
  const dueInfo = formatDueBreakdownText({
    total: totalBill,
    delivery: deliveryCharge,
    advance: payment.advanceAmount,
  });
  const dueDetailNote = dueInfo.label
    .replace(/\s*=\s*৳\d+$/, '')
    .replace(/\s*\(([^)]+)\)/g, ' · $1')
    .trim();

  const paymentLines: string[] = [];
  if (totalBill > 0) {
    if (payment.isFullPrepaid) {
      paymentLines.push(
        bold(`সর্বমোট বিল: ৳${totalBill}`),
        `পরিশোধিত${methodSuffix}: ৳${payment.advanceAmount}`,
        bold('বাকি / প্রদেয়: ৳0 (ফুল পেমেন্ট সম্পন্ন ✅)')
      );
    } else if (payment.advanceAmount > 0) {
      const detailParen =
        dueDetailNote && dueDetailNote !== `বাকি ৳${payment.codAmount}`
          ? ` (${dueDetailNote})`
          : '';
      paymentLines.push(
        `সর্বমোট বিল: ৳${totalBill}`,
        `অ্যাডভান্স জমা${methodSuffix}: ৳${payment.advanceAmount}`,
        bold(`বাকি / প্রদেয়: ৳${payment.codAmount}${detailParen}`)
      );
    } else {
      // Unpaid default COD — keep clean default format unchanged
      paymentLines.push(bold(`সর্বমোট: ৳${totalBill}`));
    }
  }

  const lines: string[] = [
    `${bold(`${displayShop} থেকে অর্ডার`)}${order.orderCode ? ` (${order.orderCode})` : ''}`,
    order.customerName ? `নাম: ${order.customerName}` : '',
    cleanAddress ? `ঠিকানা: ${cleanAddress}` : '',
    order.phone ? `ফোন: ${order.phone}` : '',
    '',
    bold('পণ্য:'),
    ...itemLines,
    '',
    weightSummary.summaryText ? `মোট ওজন: ${weightSummary.summaryText}` : '',
    deliveryCharge === 0 ? 'ডেলিভারি চার্জ: ফ্রি' : `ডেলিভারি চার্জ: ৳${deliveryCharge}`,
    discount > 0 ? `ডিসকাউন্ট: -৳${discount}` : '',
    ...paymentLines,
  ];

  return lines
    .filter((line, idx, arr) => (line === '' ? idx > 0 && arr[idx - 1] !== '' : true))
    .join('\n')
    .trim();
}

export function buildWhatsAppOrderUrl(
  order: Order,
  shopName?: string,
  products: Product[] = []
): string {
  const waPhone = normalizeBdPhone(order.phone);
  if (!waPhone) return '';
  const message = buildOrderInvoiceText(order, shopName, products);
  return `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`;
}

export function buildWhatsAppEscalationUrl(esc: Escalation, shopName?: string): string {
  const waPhone = normalizeBdPhone(esc.phone);
  if (!waPhone) return '';
  if (esc.category === 'cancel_request') {
    const message = [
      `আসসালামু আলাইকুম ${esc.senderName}!`,
      shopName ? `${shopName} থেকে যোগাযোগ করছি।` : 'আমাদের টিম থেকে যোগাযোগ করছি।',
      `আপনার অর্ডার ক্যানসেল সংক্রান্ত মেসেজটি পেয়েছি${
        esc.matchedProductName ? ` (${esc.matchedProductName})` : ''
      }।`,
      'কোনো সমস্যা বা পরিবর্তনের প্রয়োজন থাকলে জানাতে পারেন — আমরা সাহায্য করতে প্রস্তুত।',
    ].join('\n');
    return `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`;
  }
  const topic =
    esc.category === 'wholesale'
      ? 'হোলসেল / পাইকারি মূল্য'
      : esc.category === 'both'
        ? 'হোলসেল ও বিশেষ ডিসকাউন্ট'
        : esc.category === 'other'
          ? 'আপনার পাঠানো মেসেজ / বিশেষ সহায়তা'
          : 'বিশেষ দাম / ডিসকাউন্ট';
  const message = [
    `আসসালামু আলাইকুম ${esc.senderName}!`,
    shopName ? `${shopName} থেকে যোগাযোগ করছি।` : 'আমাদের টিম থেকে যোগাযোগ করছি।',
    `আপনার ${topic} সংক্রান্ত মেসেজটি পেয়েছি${
      esc.matchedProductName ? ` (${esc.matchedProductName})` : ''
    }।`,
    'আপনি কয় পিস নিতে চান জানালে আমরা আপনার জন্য সেরা দামটি জানিয়ে দেবো।',
  ].join('\n');

  return `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`;
}

function inferCourierUnitLabel(
  productName: string,
  productId: string | null | undefined,
  products: Product[] = []
): string {
  const matched =
    (productId ? products.find((p) => p.id === productId) : undefined) ||
    products.find(
      (p) =>
        p.name.trim().toLowerCase() === productName.trim().toLowerCase() ||
        productName.toLowerCase().includes(p.name.trim().toLowerCase())
    );
  const haystack = `${matched?.variants || ''} ${matched?.shortDescription || ''} ${productName}`.toLowerCase();
  if (/(লিটার|liter|litre|ltr|\bl\b|মিলি|\bml\b)/i.test(haystack)) return 'লিটার';
  if (/(পিস|বোতল|প্যাকেট|pcs|piece|bottle|packet)/i.test(haystack)) return 'পিস';
  if (/(কেজি|kg|গ্রাম|gm|g\b)/i.test(haystack)) return 'kg';
  return 'kg';
}

function formatQtyPlain(q: number): string {
  const rounded = Math.round(q * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

/**
 * Formats ONLY product names and their quantities/weights (e.g. "কাউনের চাল 2 kg").
 * Never includes customer name, phone, address, order source, or internal notes.
 */
export function formatCourierProductLines(order: Order, products: Product[] = []): string[] {
  const items = getEffectiveOrderItems(order);
  const lines: string[] = [];
  for (const it of items) {
    const cleanName = String(it.productName || '').trim();
    if (!cleanName) continue;
    const qty = Math.max(0.05, Number(it.quantity) || 1);
    // Avoid duplicating unit if product name already ends with an explicit qty+unit phrase like "(2 kg)"
    const alreadyHasUnit = /\d\s*(kg|কেজি|gm|গ্রাম|লিটার|liter|litre|ltr|ml|পিস|pcs)\b/i.test(cleanName);
    if (alreadyHasUnit && qty === 1) {
      lines.push(cleanName);
    } else {
      const unit = inferCourierUnitLabel(cleanName, it.productId, products);
      lines.push(`${cleanName} ${formatQtyPlain(qty)} ${unit}`);
    }
  }
  return lines;
}

/** Single-line product-only note sent to Steadfast / Pathao / RedX delivery note field. */
export function buildCourierProductOnlyNote(order: Order, products: Product[] = []): string {
  return formatCourierProductLines(order, products).join(', ').slice(0, 250);
}

function getDhakaTodayFormatted(): string {
  const dhakaMs = Date.now() + 6 * 60 * 60 * 1000;
  const dt = new Date(dhakaMs);
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = dt.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Returns true if the stored ID looks like a Steadfast customer tracking code
 * (e.g. "SFR261230ST99DC9AABD") rather than a numeric Parcel/Consignment ID ("339924709").
 */
export function isSteadfastTrackingCode(value?: string | null): boolean {
  const s = String(value || '').replace(/^#/, '').trim();
  return /^SFR[A-Z0-9]{8,}$/i.test(s);
}

/** Returns the merchant-facing Parcel / Consignment ID (never returns an SFR tracking code). */
export function getDisplayParcelId(order: Order): string {
  const cid = String(order.consignmentId || '').replace(/^#/, '').trim();
  if (cid && !isSteadfastTrackingCode(cid)) return cid;
  const trk = String(order.trackingCode || '').replace(/^#/, '').trim();
  if (trk && !isSteadfastTrackingCode(trk) && /^\d{5,15}$/.test(trk)) return trk;
  return '';
}

/**
 * Builds the WhatsApp courier dispatch list for 1 or more selected orders:
 * Today's date, then blank-line separated blocks with Parcel/Consignment ID + products/kg under it.
 */
export function buildCourierWhatsAppDispatchText(
  selectedOrders: Order[],
  products: Product[] = []
): string {
  const dateStr = getDhakaTodayFormatted();
  const blocks = selectedOrders.map((order) => {
    const parcelId = getDisplayParcelId(order);
    const header = parcelId ? `#${parcelId}` : `অর্ডার: ${order.orderCode}`;
    const prodLines = formatCourierProductLines(order, products);
    return [header, ...prodLines].join('\n');
  });
  return [`তারিখ: ${dateStr}`, ...blocks].join('\n\n');
}

export function buildCourierWhatsAppDispatchUrl(
  selectedOrders: Order[],
  products: Product[] = []
): string {
  const text = buildCourierWhatsAppDispatchText(selectedOrders, products);
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

