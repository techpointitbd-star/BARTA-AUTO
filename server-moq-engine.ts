import type { Product, StoreSettings } from './src/types';
import { stripBdPhonesFromText } from './src/utils/contact';
import {
  computeDeliveryChargePair,
  isProductFreeDelivery,
  isProductPackageMode,
  parseDeliveryPolicy,
} from './src/utils/delivery';

export type MoqUnit = 'kg' | 'l' | 'pcs';

export interface ProductVariationOption {
  label: string;
  price: number | null;
}

export interface ProductMoqSpec {
  productId: string;
  isMoqManaged: boolean;
  pricingMode: 'unit' | 'package';
  freeDelivery: boolean;
  unit: MoqUnit;
  /** True only for weight-based items (kg / converted g). Liquids (liters) are ALWAYS false. */
  eligibleForMixedWeight: boolean;
  packageQty: number; // in base unit (kg or l; always 1 in 'unit' mode)
  packageLabel: string; // e.g., "৫ কেজি", "৫০০ গ্রাম", "১ লিটার"
  packagePrice: number; // package price in BDT (or unit price in 'unit' mode)
  moqQty: number; // minimum qty in base unit (0 means no strict MOQ)
  moqLabel: string; // e.g., "৫ কেজি", "৫০০ গ্রাম", "১ লিটার"
  unitPrice: number; // exact price per 1 kg, 1 liter, or 1 pcs
  unitLabelBn: string; // "কেজি" | "লিটার" | "পিস"
  variations: ProductVariationOption[];
}

export interface ParsedCartItem {
  product: Product;
  spec: ProductMoqSpec;
  quantity: number; // in base unit (kg or l; e.g., 500g => 0.5, 750g => 0.75, 1.5kg => 1.5)
  rawQtyText: string; // e.g., "৫০০ গ্রাম", "৩ কেজি", "২ লিটার"
  unitPrice: number; // effective price per unit (accounts for matched variant price!)
  lineTotal: number; // exact matched variant total OR Math.round(quantity * unitPrice)
  matchedVariantLabel?: string;
  meetsOwnMoq: boolean;
}

export type MoqValidationReason =
  | 'empty'
  | 'single_moq_ok'
  | 'single_below_moq'
  | 'mixed_all_moq_ok'
  | 'mixed_10kg_rule_ok'
  | 'mixed_below_10kg_and_moq';

export interface MoqValidationResult {
  accepted: boolean;
  reason: MoqValidationReason;
  items: ParsedCartItem[];
  productCount: number;
  allIndividualMoqsSatisfied: boolean;
  belowMoqItems: ParsedCartItem[];
  eligibleWeightKg: number; // excludes liters strictly!
  oilLiters: number; // tracked separately, never added to kg weight!
  subtotal: number;
  mixed10kgThreshold: number;
  remainingKgForMixedRule: number;
  policyMessage: string;
}

export const FONY_BAZAR_BRAND = {
  shopName: 'Fony Bazar',
  tagline: 'স্বাদে দেশি, গুণে খাঁটি।',
  website: 'www.fonybazar.com',
  orderPhone: '01855663845',
  mixedWeightThresholdKg: 10,
};

export const FONY_BAZAR_PRODUCTS: Product[] = [
  {
    id: 'fb-01',
    name: 'আমন ফুল ফাইবার লাল চাল',
    sku: 'FB-01',
    category: 'লাল চাল',
    price: 650,
    stock: 100,
    inStock: true,
    variants: 'প্যাকেজ: ৫ কেজি | MOQ: ৫ কেজি | একক মূল্য: ৳১৩০/কেজি',
    shortDescription: 'প্যাকেজ/MOQ: ৫ কেজি = ৳৬৫০ (৳১৩০/কেজি)। একক অর্ডারে সর্বনিম্ন ৫ কেজি; ১০ কেজি+ Mixed Order-এ কম পরিমাণও নেওয়া যাবে।',
  },
  {
    id: 'fb-02',
    name: 'আমন হাফ ফাইবার লাল চাল',
    sku: 'FB-02',
    category: 'লাল চাল',
    price: 650,
    stock: 100,
    inStock: true,
    variants: 'প্যাকেজ: ৫ কেজি | MOQ: ৫ কেজি | একক মূল্য: ৳১৩০/কেজি',
    shortDescription: 'প্যাকেজ/MOQ: ৫ কেজি = ৳৬৫০ (৳১৩০/কেজি)। একক অর্ডারে সর্বনিম্ন ৫ কেজি; ১০ কেজি+ Mixed Order-এ কম পরিমাণও নেওয়া যাবে।',
  },
  {
    id: 'fb-03',
    name: 'গাঞ্জিয়া চিকন ফুল ফাইবার লাল চাল',
    sku: 'FB-03',
    category: 'লাল চাল',
    price: 750,
    stock: 100,
    inStock: true,
    variants: 'প্যাকেজ: ৫ কেজি | MOQ: ৫ কেজি | একক মূল্য: ৳১৫০/কেজি',
    shortDescription: 'প্যাকেজ/MOQ: ৫ কেজি = ৳৭৫০ (৳১৫০/কেজি)। একক অর্ডারে সর্বনিম্ন ৫ কেজি; ১০ কেজি+ Mixed Order-এ কম পরিমাণও নেওয়া যাবে।',
  },
  {
    id: 'fb-04',
    name: 'গাঞ্জিয়া চিকন হাফ ফাইবার লাল চাল',
    sku: 'FB-04',
    category: 'লাল চাল',
    price: 750,
    stock: 100,
    inStock: true,
    variants: 'প্যাকেজ: ৫ কেজি | MOQ: ৫ কেজি | একক মূল্য: ৳১৫০/কেজি',
    shortDescription: 'প্যাকেজ/MOQ: ৫ কেজি = ৳৭৫০ (৳১৫০/কেজি)। একক অর্ডারে সর্বনিম্ন ৫ কেজি; ১০ কেজি+ Mixed Order-এ কম পরিমাণও নেওয়া যাবে।',
  },
  {
    id: 'fb-05',
    name: 'টেপা বোরো চাল',
    sku: 'FB-05',
    category: 'লাল চাল',
    price: 650,
    stock: 100,
    inStock: true,
    variants: 'প্যাকেজ: ৫ কেজি | MOQ: ৫ কেজি | একক মূল্য: ৳১৩০/কেজি',
    shortDescription: 'প্যাকেজ/MOQ: ৫ কেজি = ৳৬৫০ (৳১৩০/কেজি)। একক অর্ডারে সর্বনিম্ন ৫ কেজি; ১০ কেজি+ Mixed Order-এ কম পরিমাণও নেওয়া যাবে।',
  },
  {
    id: 'fb-06',
    name: 'কাওনের চাল',
    sku: 'FB-06',
    category: 'চাল ও শস্য',
    price: 380,
    stock: 100,
    inStock: true,
    variants: 'প্যাকেজ: ২ কেজি | MOQ: ২ কেজি | একক মূল্য: ৳১৯০/কেজি',
    shortDescription: 'প্যাকেজ/MOQ: ২ কেজি = ৳৩৮০ (৳১৯০/কেজি)। একক অর্ডারে সর্বনিম্ন ২ কেজি; ১০ কেজি+ Mixed Order-এ কম পরিমাণও নেওয়া যাবে।',
  },
  {
    id: 'fb-07',
    name: 'ফাইবারযুক্ত লাল মুড়ি',
    sku: 'FB-07',
    category: 'মুড়ি, চিড়া ও খই',
    price: 360,
    stock: 100,
    inStock: true,
    variants: 'প্যাকেজ: ২ কেজি | MOQ: ২ কেজি | একক মূল্য: ৳১৮০/কেজি',
    shortDescription: 'প্যাকেজ/MOQ: ২ কেজি = ৳৩৬০ (৳১৮০/কেজি)। একক অর্ডারে সর্বনিম্ন ২ কেজি; ১০ কেজি+ Mixed Order-এ কম পরিমাণও নেওয়া যাবে।',
  },
  {
    id: 'fb-08',
    name: 'আমনের ফাইবারযুক্ত লাল চিড়া',
    sku: 'FB-08',
    category: 'মুড়ি, চিড়া ও খই',
    price: 120,
    stock: 100,
    inStock: true,
    variants: 'প্যাকেজ: ১ কেজি | MOQ: ১ কেজি | একক মূল্য: ৳১২০/কেজি',
    shortDescription: 'প্যাকেজ/MOQ: ১ কেজি = ৳১২০ (৳১২০/কেজি)। একক অর্ডারে সর্বনিম্ন ১ কেজি; ১০ কেজি+ Mixed Order-এ কম পরিমাণও নেওয়া যাবে।',
  },
  {
    id: 'fb-09',
    name: 'দেশি গমের ফাইবারযুক্ত লাল আটা',
    sku: 'FB-09',
    category: 'আটা ও ছাতু',
    price: 90,
    stock: 100,
    inStock: true,
    variants: 'প্যাকেজ: ১ কেজি | MOQ: ১ কেজি | একক মূল্য: ৳৯০/কেজি',
    shortDescription: 'প্যাকেজ/MOQ: ১ কেজি = ৳৯০ (৳৯০/কেজি)। একক অর্ডারে সর্বনিম্ন ১ কেজি; ১০ কেজি+ Mixed Order-এ কম পরিমাণও নেওয়া যাবে।',
  },
  {
    id: 'fb-10',
    name: 'জবের ছাতু',
    sku: 'FB-10',
    category: 'আটা ও ছাতু',
    price: 300,
    stock: 100,
    inStock: true,
    variants: 'প্যাকেজ: ১ কেজি | MOQ: ১ কেজি | একক মূল্য: ৳৩০০/কেজি',
    shortDescription: 'প্যাকেজ/MOQ: ১ কেজি = ৳৩০০ (৳৩০০/কেজি)। একক অর্ডারে সর্বনিম্ন ১ কেজি; ১০ কেজি+ Mixed Order-এ কম পরিমাণও নেওয়া যাবে।',
  },
  {
    id: 'fb-11',
    name: 'দেশি ধানের খই',
    sku: 'FB-11',
    category: 'মুড়ি, চিড়া ও খই',
    price: 250,
    stock: 100,
    inStock: true,
    variants: 'প্যাকেজ: ১ কেজি | MOQ: ১ কেজি | একক মূল্য: ৳২৫০/কেজি',
    shortDescription: 'প্যাকেজ/MOQ: ১ কেজি = ৳২৫০ (৳২৫০/কেজি)। একক অর্ডারে সর্বনিম্ন ১ কেজি; ১০ কেজি+ Mixed Order-এ কম পরিমাণও নেওয়া যাবে।',
  },
  {
    id: 'fb-12',
    name: 'খাঁটি গাওয়া ঘি',
    sku: 'FB-12',
    category: 'ঘি ও তেল',
    price: 800,
    stock: 100,
    inStock: true,
    variants: 'প্যাকেজ: ৫০০ গ্রাম | MOQ: ৫০০ গ্রাম | একক মূল্য: ৳১৬০০/কেজি',
    shortDescription: 'প্যাকেজ/MOQ: ৫০০ গ্রাম = ৳৮০০ (৳১,৬০০/কেজি)। ৫০০ গ্রাম, ৭৫০ গ্রাম, ১ কেজি, ১.৫ কেজি গ্রহণযোগ্য; ২৫০ গ্রাম নয়।',
  },
  {
    id: 'fb-13',
    name: 'ঘানিতে ভাঙানো খাঁটি সরিষার তেল',
    sku: 'FB-13',
    category: 'ঘি ও তেল',
    price: 300,
    stock: 100,
    inStock: true,
    variants: 'প্যাকেজ: ১ লিটার | MOQ: ১ লিটার | একক মূল্য: ৳৩০০/লিটার | লিটারভিত্তিক (১০ কেজি ওজনে যুক্ত হয় না)',
    shortDescription: 'প্যাকেজ/MOQ: ১ লিটার = ৳৩০০ (৳৩০০/লিটার)। বিশেষ নিয়ম: তেলের লিটার কখনোই ১০ কেজির Mixed Order ওজনে যোগ করা হয় না।',
  },
  {
    id: 'fb-14',
    name: 'দেশীয় চিনিকলে উৎপাদিত মোটা দানার লাল চিনি',
    sku: 'FB-14',
    category: 'চিনি ও মিষ্টি',
    price: 170,
    stock: 100,
    inStock: true,
    variants: 'প্যাকেজ: ১ কেজি | MOQ: ১ কেজি | একক মূল্য: ৳১৭০/কেজি',
    shortDescription: 'প্যাকেজ/MOQ: ১ কেজি = ৳১৭০ (৳১৭০/কেজি)। একক অর্ডারে সর্বনিম্ন ১ কেজি; ১০ কেজি+ Mixed Order-এ কম পরিমাণও নেওয়া যাবে।',
  },
];

export const FONY_BAZAR_KNOWLEDGE_PARAGRAPH = `Fony Bazar – স্বাদে দেশি, গুণে খাঁটি।
ওয়েবসাইট: www.fonybazar.com | WhatsApp / Hotline: 01855663845

স্মার্ট MOQ ও মূল্য হিসাবের চূড়ান্ত নিয়ম:
1. একক মূল্য = প্যাকেজ মূল্য ÷ প্যাকেজের পরিমাণ। মোট মূল্য = একক মূল্য × চাহিদাকৃত পরিমাণ। কোনো অনুমান বা অনুমোদন ছাড়া ডিসকাউন্ট দেওয়া যাবে না।
2. Single Product Order: MOQ-এর সমান বা বেশি যেকোনো পরিমাণ গ্রহণযোগ্য (MOQ গুণিতক নয়)। যেমন ৫ কেজি MOQ হলে ৫, ৬, ৭, ৮, ১০ কেজি গ্রহণযোগ্য কিন্তু ৪ কেজি নয়। ৫০০ গ্রাম MOQ হলে ৫০০ গ্রাম, ৭৫০ গ্রাম, ১ কেজি, ১.৫ কেজি গ্রহণযোগ্য কিন্তু ২৫০ গ্রাম নয়।
3. Multiple / Mixed Product Order:
   - সব প্রোডাক্টের নিজস্ব MOQ পূরণ হলে মোট ওজন ১০ কেজির কম হলেও গ্রহণযোগ্য।
   - কোনো প্রোডাক্টের MOQ পূরণ না হলে সব যোগ্য ওজনভিত্তিক প্রোডাক্টের মোট ওজন কমপক্ষে ১০ কেজি হতে হবে (৫০০ গ্রাম = ০.৫ কেজি, ৭৫০ গ্রাম = ০.৭৫ কেজি, ১,০০০ গ্রাম = ১ কেজি)।
   - ১০ কেজি বা তার বেশি হলে প্রতিটি প্রোডাক্ট MOQ-এর নিচে (যেমন ১ কেজি) নেওয়া যাবে।
   - ১০ কেজির কম এবং কোনো প্রোডাক্ট MOQ-এর নিচে হলে অর্ডার গ্রহণ করা যাবে না।
4. বিশেষ নিয়ম (সরিষার তেল): সরিষার তেলের লিটারকে কখনোই কেজিতে রূপান্তর করা যাবে না এবং ১০ কেজির Mixed Order ওজনে যুক্ত করা যাবে না। তেলের পরিমাণ ও মূল্য আলাদাভাবে দেখাতে হবে।
5. অর্ডার নিশ্চিত করার আগে সম্পূর্ণ অর্ডার সামারি (পণ্য, পরিমাণ, একক মূল্য, মোট মূল্য, আলাদা ডেলিভারি চার্জ ও সর্বমোট বিল) দেখাতে হবে এবং নাম, মোবাইল নম্বর, সম্পূর্ণ ঠিকানা, জেলা ও উপজেলা/থানা সংগ্রহ করতে হবে।`;

export const MSG_MOQ_REJECTED =
  'আপনার নির্বাচিত পরিমাণটি আমাদের নির্ধারিত মিনিমাম অর্ডার কোয়ান্টিটির চেয়ে কম। আপনি চাইলে পরিমাণ বাড়িয়ে অর্ডার করতে পারেন। অথবা একাধিক প্রোডাক্ট মিলিয়ে মোট ১০ কেজি বা তার বেশি অর্ডার করলে প্রতিটি প্রোডাক্টের মিনিমাম কোয়ান্টিটির চেয়ে কম পরিমাণেও নিতে পারবেন।';

export const MSG_ORDER_ACCEPTED_CTA =
  'আপনার অর্ডারটি আমাদের নিয়ম অনুযায়ী গ্রহণযোগ্য। এখন আপনার নাম, মোবাইল নম্বর ও সম্পূর্ণ ঠিকানা দিয়ে অর্ডারটি নিশ্চিত করুন।';

export function buildMixed10kgAcceptedMessage(eligibleWeightKg: number): string {
  const wText = formatNumberBn(eligibleWeightKg);
  return `আপনার একাধিক প্রোডাক্ট মিলিয়ে মোট অর্ডার ${wText} কেজি হয়েছে। তাই আমাদের বিশেষ Mixed Order নিয়ম অনুযায়ী আপনি প্রতিটি প্রোডাক্টের মিনিমাম কোয়ান্টিটির চেয়ে কম পরিমাণেও অর্ডার করতে পারবেন।`;
}

export function bnToAsciiDigits(input: string): string {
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
  return (input || '').replace(/[০-৯]/g, (d) => map[d] || d);
}

export function formatNumberBn(n: number): string {
  const rounded = Math.round(n * 1000) / 1000;
  return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatQtyDisplay(qty: number, unit: MoqUnit): string {
  const rounded = Math.round(qty * 1000) / 1000;
  if (unit === 'kg') {
    if (rounded < 1) {
      return `${Math.round(rounded * 1000)} গ্রাম`;
    }
    return `${rounded} কেজি`;
  }
  if (unit === 'l') {
    if (rounded < 1) {
      return `${Math.round(rounded * 1000)} মিলি`;
    }
    return `${rounded} লিটার`;
  }
  return `${rounded}টি`;
}

function parseQtyUnitPhrase(text: string): { qtyBase: number; unit: MoqUnit; label: string } | null {
  const ascii = bnToAsciiDigits(text || '').toLowerCase();
  const m = ascii.match(
    /(\d+(?:\.\d+)?)\s*(কেজি|kg|k\.?g\.?|গ্রাম|gm|g|gram|লিটার|liter|ltr|l|মিলি|ml)/i
  );
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  const u = m[2];
  if (/^(কেজি|kg|k\.?g\.?)$/.test(u)) {
    return { qtyBase: num, unit: 'kg', label: formatQtyDisplay(num, 'kg') };
  }
  if (/^(গ্রাম|gm|g|gram)$/.test(u)) {
    const kg = Math.round((num / 1000) * 10000) / 10000;
    return { qtyBase: kg, unit: 'kg', label: formatQtyDisplay(kg, 'kg') };
  }
  if (/^(লিটার|liter|ltr|l)$/.test(u)) {
    return { qtyBase: num, unit: 'l', label: formatQtyDisplay(num, 'l') };
  }
  if (/^(মিলি|ml)$/.test(u)) {
    const ltr = Math.round((num / 1000) * 10000) / 10000;
    return { qtyBase: ltr, unit: 'l', label: formatQtyDisplay(ltr, 'l') };
  }
  return null;
}

export function parseProductMoqSpec(p: Product): ProductMoqSpec {
  const meta = `${p.variants || ''} ${p.shortDescription || ''} ${p.name || ''}`;
  const asciiMeta = bnToAsciiDigits(meta);
  const freeDelivery = isProductFreeDelivery(p);
  const explicitUnitModeMatch = asciiMeta.match(/(?:^|\|\s*|\s)একক\s*[:\-]\s*(কেজি|গ্রাম|লিটার|মিলি|পিস|বোতল|প্যাকেট|kg|gm|g|gram|liter|ltr|l|ml|pcs|bottle|packet)/i);
  const pkgMode = isProductPackageMode(p);
  const pricingMode: 'unit' | 'package' = pkgMode ? 'package' : 'unit';

  const pkgMatch = pkgMode ? asciiMeta.match(/প্যাকেজ\s*(?:\/\s*MOQ)?\s*[:\-]\s*([^|।\n]+)/i) : null;
  const moqMatch = asciiMeta.match(/MOQ\s*[:\-]\s*([^|।\n]+)/i);
  const pkgParsed = pkgMatch ? parseQtyUnitPhrase(pkgMatch[1]) : null;
  const moqParsed = moqMatch ? parseQtyUnitPhrase(moqMatch[1]) : null;

  let unitModeUnit: MoqUnit | null = null;
  if (explicitUnitModeMatch) {
    const rawU = explicitUnitModeMatch[1].toLowerCase();
    if (/^(লিটার|মিলি|liter|ltr|l|ml)$/.test(rawU)) unitModeUnit = 'l';
    else if (/^(পিস|বোতল|প্যাকেট|pcs|bottle|packet)$/.test(rawU)) unitModeUnit = 'pcs';
    else unitModeUnit = 'kg';
  }

  // Fallback: detect weight/liter directly from product name or variants ONLY for unit label when in package mode or unlabeled
  const fallbackParsed =
    !pkgParsed && !moqParsed && !unitModeUnit ? parseQtyUnitPhrase(p.variants || p.name || '') : null;

  const isManaged = Boolean(pkgParsed || moqParsed);
  const resolvedPkg = pkgParsed || moqParsed || fallbackParsed;

  const asciiVariantsOnly = bnToAsciiDigits(p.variants || '');
  const varRegex = /(?:ভ্যারিয়েশন|ভেরিয়েন্ট|ভ্যারিয়েন্ট|variants?)\s*[:\-]\s*([^|\n]+)/i;
  const varMatch = asciiVariantsOnly.match(varRegex) || asciiMeta.match(varRegex);
  const variations: ProductVariationOption[] = [];
  if (varMatch) {
    for (const entry of varMatch[1].split(',').map((s) => s.trim()).filter(Boolean)) {
      const m = entry.match(/^(.+?)\s*(?:৳|tk\.?\s*|=\s*৳?)\s*([\d,]+(?:\.\d+)?)\s*(?:টাকা|taka|tk)?$/i);
      if (m) {
        const parsedPrice = Number(m[2].replace(/,/g, ''));
        variations.push({
          label: m[1].replace(/[-–—:\s]+$/, '').trim(),
          price: Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : null,
        });
      } else {
        variations.push({ label: entry, price: null });
      }
    }
  }

  // Explicit UNIT pricing mode (default for newly added products) — price is directly per unit!
  if (pricingMode === 'unit') {
    const unit: MoqUnit = unitModeUnit || moqParsed?.unit || fallbackParsed?.unit || 'pcs';
    const rawPrice = Math.max(0, Number(p.price) || 0);
    const moqQty = moqParsed && moqParsed.qtyBase > 0 ? moqParsed.qtyBase : 0;
    return {
      productId: p.id,
      isMoqManaged: moqQty > 0,
      pricingMode: 'unit',
      freeDelivery,
      unit,
      eligibleForMixedWeight: unit === 'kg',
      packageQty: 1,
      packageLabel: formatQtyDisplay(1, unit),
      packagePrice: rawPrice,
      moqQty,
      moqLabel: moqQty > 0 ? formatQtyDisplay(moqQty, unit) : 'নেই',
      unitPrice: rawPrice,
      unitLabelBn: unit === 'kg' ? 'কেজি' : unit === 'l' ? 'লিটার' : 'পিস',
      variations,
    };
  }

  if (!isManaged && !resolvedPkg) {
    return {
      productId: p.id,
      isMoqManaged: false,
      pricingMode: 'unit',
      freeDelivery,
      unit: 'pcs',
      eligibleForMixedWeight: false,
      packageQty: 1,
      packageLabel: '১ পিস',
      packagePrice: Math.max(0, Number(p.price) || 0),
      moqQty: 0,
      moqLabel: 'নেই',
      unitPrice: Math.max(0, Number(p.price) || 0),
      unitLabelBn: 'পিস',
      variations,
    };
  }

  const unit: MoqUnit = resolvedPkg?.unit || 'kg';
  const packageQty = resolvedPkg && resolvedPkg.qtyBase > 0 ? resolvedPkg.qtyBase : 1;
  const packagePrice = Math.max(0, Number(p.price) || 0);
  const moqQty = moqParsed && moqParsed.qtyBase > 0 ? moqParsed.qtyBase : packageQty;

  // Always prefer exact formula: unitPrice = packagePrice / packageQty (per kg / per liter)
  const explicitUnitMatch = asciiMeta.match(
    /একক\s*(?:মূল্য|দর)\s*[:\-]\s*৳?\s*([\d,]+(?:\.\d+)?)\s*\/\s*(কেজি|kg|লিটার|l|liter)/i
  );
  const exactFormulaPrice = Math.round((packagePrice / packageQty) * 100) / 100;
  const computedUnitPrice =
    explicitUnitMatch &&
    Number(explicitUnitMatch[1].replace(/,/g, '')) > 0 &&
    Math.abs(Number(explicitUnitMatch[1].replace(/,/g, '')) - exactFormulaPrice) <= 2
      ? Number(explicitUnitMatch[1].replace(/,/g, ''))
      : exactFormulaPrice;

  return {
    productId: p.id,
    isMoqManaged: isManaged,
    pricingMode: 'package',
    freeDelivery,
    unit,
    eligibleForMixedWeight: unit === 'kg', // STRICT: liters NEVER count toward 10kg mixed order weight!
    packageQty,
    packageLabel: formatQtyDisplay(packageQty, unit),
    packagePrice,
    moqQty,
    moqLabel: formatQtyDisplay(moqQty, unit),
    unitPrice: computedUnitPrice,
    unitLabelBn: unit === 'kg' ? 'কেজি' : unit === 'l' ? 'লিটার' : 'পিস',
    variations,
  };
}

export function extractNormalizedQtyFromClause(
  clause: string,
  expectedUnit: MoqUnit
): { quantity: number; rawQtyText: string } | null {
  const ascii = bnToAsciiDigits(stripBdPhonesFromText(clause || ''))
    .toLowerCase()
    .replace(/ord[-\s]?\d+/gi, ' ');

  // Handle Bangla fraction phrases first
  if (/(আড়াই|আড়াই|arai)/i.test(ascii)) {
    return { quantity: 2.5, rawQtyText: formatQtyDisplay(2.5, expectedUnit === 'pcs' ? 'kg' : expectedUnit) };
  }
  if (/(দেড়|দেড়|der)/i.test(ascii)) {
    return { quantity: 1.5, rawQtyText: formatQtyDisplay(1.5, expectedUnit === 'pcs' ? 'kg' : expectedUnit) };
  }
  if (/(আধা|অর্ধেক|হাফ\s*কেজি|half\s*kg|half\s*liter|half\s*ltr)/i.test(ascii)) {
    const u = expectedUnit === 'l' ? 'l' : 'kg';
    return { quantity: 0.5, rawQtyText: formatQtyDisplay(0.5, u) };
  }
  if (/(পোয়া|পোয়া|poa)/i.test(ascii)) {
    return { quantity: 0.25, rawQtyText: formatQtyDisplay(0.25, 'kg') };
  }

  // Match explicit number + unit
  const m = ascii.match(
    /(\d+(?:\.\d+)?)\s*(কেজি|kg|k\.?g\.?|গ্রাম|gm|g|gram|লিটার|liter|ltr|l|মিলি|ml|পিস|pcs|pc|টা|টি|ta|ti)/i
  );
  if (m) {
    const num = Number(m[1]);
    if (!Number.isFinite(num) || num <= 0) return null;
    const u = m[2];
    if (/^(কেজি|kg|k\.?g\.?)$/.test(u)) {
      if (num > 500) return null;
      return { quantity: num, rawQtyText: formatQtyDisplay(num, 'kg') };
    }
    if (/^(গ্রাম|gm|g|gram)$/.test(u)) {
      const kg = Math.round((num / 1000) * 10000) / 10000;
      if (kg <= 0 || kg > 500) return null;
      return { quantity: kg, rawQtyText: formatQtyDisplay(kg, 'kg') };
    }
    if (/^(লিটার|liter|ltr|l)$/.test(u)) {
      if (num > 500) return null;
      return { quantity: num, rawQtyText: formatQtyDisplay(num, 'l') };
    }
    if (/^(মিলি|ml)$/.test(u)) {
      const ltr = Math.round((num / 1000) * 10000) / 10000;
      if (ltr <= 0 || ltr > 500) return null;
      return { quantity: ltr, rawQtyText: formatQtyDisplay(ltr, 'l') };
    }
    if (num > 500) return null;
    return { quantity: num, rawQtyText: formatQtyDisplay(num, expectedUnit) };
  }

  // Match "এক কেজি", "দুই কেজি", etc.
  const wordNumMap: Array<[RegExp, number]> = [
    [/(?:^|[\s,])(এক|ek|one)\s*(কেজি|kg|লিটার|liter|ltr|l)/i, 1],
    [/(?:^|[\s,])(দুই|dui|two)\s*(কেজি|kg|লিটার|liter|ltr|l)/i, 2],
    [/(?:^|[\s,])(তিন|tin|three)\s*(কেজি|kg|লিটার|liter|ltr|l)/i, 3],
    [/(?:^|[\s,])(চার|char|four)\s*(কেজি|kg|লিটার|liter|ltr|l)/i, 4],
    [/(?:^|[\s,])(পাঁচ|পাচ|panch|pach|five)\s*(কেজি|kg|লিটার|liter|ltr|l)/i, 5],
    [/(?:^|[\s,])(দশ|dosh|ten)\s*(কেজি|kg|লিটার|liter|ltr|l)/i, 10],
  ];
  for (const [re, val] of wordNumMap) {
    if (re.test(ascii)) {
      return { quantity: val, rawQtyText: formatQtyDisplay(val, expectedUnit) };
    }
  }

  return null;
}

function normalizeBanglaOrthography(text: string): string {
  return bnToAsciiDigits(text || '')
    .toLowerCase()
    .replace(/মুড়ি/g, 'মুড়ি')
    .replace(/চিড়া/g, 'চিড়া')
    .replace(/গাঞ্জিয়া/g, 'গাঞ্জিয়া')
    .replace(/দেশীয়/g, 'দেশীয়')
    .replace(/চিনি\s*কলে/g, 'চিনিকলে')
    .replace(/খাঁটি/g, 'খাটি')
    .replace(/গাওয়া/g, 'গাওয়া')
    .replace(/দেড়/g, 'দেড়')
    .replace(/আড়াই/g, 'আড়াই')
    .replace(/আন্দাজ/g, '');
}

const FONY_SPECIFIC_ALIASES: Array<{ keywords: string[]; matchNameIncludes: string }> = [
  { keywords: ['গাঞ্জিয়া চিকন ফুল', 'গাঞ্জিয়া ফুল', 'ganjia full', 'ganziya full', 'ganzia full'], matchNameIncludes: 'গাঞ্জিয়া চিকন ফুল' },
  { keywords: ['গাঞ্জিয়া চিকন হাফ', 'গাঞ্জিয়া হাফ', 'ganjia half', 'ganziya half', 'ganzia half'], matchNameIncludes: 'গাঞ্জিয়া চিকন হাফ' },
  { keywords: ['আমন ফুল', 'amon full', 'aman full', 'amorn full'], matchNameIncludes: 'আমন ফুল ফাইবার' },
  { keywords: ['আমন হাফ', 'amon half', 'aman half', 'amorn half'], matchNameIncludes: 'আমন হাফ ফাইবার' },
  { keywords: ['টেপা বোরো', 'টেপা চাল', 'বোরো চাল', 'টেপা', 'tepa', 'boro chal'], matchNameIncludes: 'টেপা বোরো' },
  { keywords: ['কাওনের চাল', 'কাওন চাল', 'কাওন', 'kaon', 'kaoner', 'kawon', 'kaun'], matchNameIncludes: 'কাওনের চাল' },
  { keywords: ['লাল মুড়ি', 'মুড়ি', 'muri', 'red muri'], matchNameIncludes: 'লাল মুড়ি' },
  { keywords: ['লাল চিড়া', 'চিড়া', 'chira', 'red chira'], matchNameIncludes: 'লাল চিড়া' },
  { keywords: ['লাল আটা', 'গমের আটা', 'আটা', 'ata', 'atta', 'red atta'], matchNameIncludes: 'লাল আটা' },
  { keywords: ['জবের ছাতু', 'যবের ছাতু', 'ছাতু', 'chatu', 'chhatu', 'sattu', 'satu'], matchNameIncludes: 'জবের ছাতু' },
  { keywords: ['ধানের খই', 'খই', 'khoi'], matchNameIncludes: 'ধানের খই' },
  { keywords: ['গাওয়া ঘি', 'ঘি', 'ghi', 'ghe', 'ghee'], matchNameIncludes: 'গাওয়া ঘি' },
  { keywords: ['সরিষার তেল', 'সরিষা তেল', 'তেল', 'sorisha', 'shorisha', 'sorisa', 'mustard', 'oil', 'tel'], matchNameIncludes: 'সরিষার তেল' },
  { keywords: ['মোটা দানার লাল চিনি', 'লাল চিনি', 'চিনি', 'chini', 'sugar', 'red sugar'], matchNameIncludes: 'লাল চিনি' },
];

export interface AmbiguityClarification {
  groupLabel: string;
  options: Product[];
  message: string;
}

export function detectProductAmbiguity(clauseOrText: string, products: Product[]): AmbiguityClarification | null {
  const norm = normalizeBanglaOrthography(clauseOrText).trim();
  if (!norm || products.length === 0) return null;

  const hasFull = /(ফুল|full)/i.test(norm);
  const hasHalf = /(হাফ|half)/i.test(norm);

  // If user mentions আমন চাল without ফুল/হাফ -> ask politely instead of guessing!
  if (!hasFull && !hasHalf && /(আমন|amon|aman|amorn)/i.test(norm) && !/(চিড়া|chira)/i.test(norm)) {
    const opts = products.filter((p) => {
      const n = normalizeBanglaOrthography(p.name);
      return n.includes('আমন') && (n.includes('ফুল ফাইবার') || n.includes('হাফ ফাইবার'));
    });
    if (opts.length >= 2) {
      const first = parseProductMoqSpec(opts[0]);
      const second = parseProductMoqSpec(opts[1]);
      const priceNote =
        first.packagePrice === second.packagePrice
          ? `দুটোই ${first.packageLabel} ৳${formatNumberBn(first.packagePrice)}`
          : `ফুল ৳${formatNumberBn(first.packagePrice)}, হাফ ৳${formatNumberBn(second.packagePrice)}`;
      return {
        groupLabel: 'আমন লাল চাল (ফুল নাকি হাফ ফাইবার?)',
        options: opts,
        message: `ভাইয়া, আমন লাল চালে ফুল ফাইবার ও হাফ ফাইবার দুটোই আছে (${priceNote})। আপনার কোনটা লাগবে আর কতটুকু?`,
      };
    }
  }

  // If user mentions গাঞ্জিয়া চাল without ফুল/হাফ -> ask politely instead of guessing!
  if (!hasFull && !hasHalf && /(গাঞ্জিয়া|ganjia|ganziya|ganzia)/i.test(norm)) {
    const opts = products.filter((p) => {
      const n = normalizeBanglaOrthography(p.name);
      return n.includes('গাঞ্জিয়া') && (n.includes('ফুল ফাইবার') || n.includes('হাফ ফাইবার'));
    });
    if (opts.length >= 2) {
      const first = parseProductMoqSpec(opts[0]);
      const second = parseProductMoqSpec(opts[1]);
      const priceNote =
        first.packagePrice === second.packagePrice
          ? `দুটোই ${first.packageLabel} ৳${formatNumberBn(first.packagePrice)}`
          : `ফুল ৳${formatNumberBn(first.packagePrice)}, হাফ ৳${formatNumberBn(second.packagePrice)}`;
      return {
        groupLabel: 'গাঞ্জিয়া চিকন লাল চাল (ফুল নাকি হাফ ফাইবার?)',
        options: opts,
        message: `ভাইয়া, গাঞ্জিয়া চিকন লাল চালে ফুল ফাইবার ও হাফ ফাইবার দুটোই আছে (${priceNote})। আপনার কোনটা লাগবে আর কতটুকু?`,
      };
    }
  }

  return null;
}

export function matchProductInClause(clause: string, products: Product[]): Product | null {
  const normClause = normalizeBanglaOrthography(clause).trim();
  if (!normClause || products.length === 0) return null;

  // 1. Exact full product name match
  const byFull = products.find((p) => {
    const pn = normalizeBanglaOrthography(p.name).trim();
    return pn.length >= 3 && normClause.includes(pn);
  });
  if (byFull) return byFull;

  // 2. Specific Fony Bazar / Bengali alias match (longest keyword wins)
  const orderedAliases = [...FONY_SPECIFIC_ALIASES].sort(
    (a, b) => Math.max(...b.keywords.map((k) => k.length)) - Math.max(...a.keywords.map((k) => k.length))
  );
  for (const rule of orderedAliases) {
    const matchedKw = rule.keywords.find((kw) => {
      const k = normalizeBanglaOrthography(kw);
      if (/^[a-z0-9\s]+$/.test(k)) {
        return new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i').test(normClause);
      }
      return normClause.includes(k);
    });
    if (matchedKw) {
      const target = products.find((p) =>
        normalizeBanglaOrthography(p.name).includes(normalizeBanglaOrthography(rule.matchNameIncludes))
      );
      if (target) return target;
    }
  }

  // 3. Generic distinctive word overlap for custom user products
  const stopWords = new Set(['খাটি', 'খাঁটি', 'দেশি', 'দেশীয়', 'ফাইবারযুক্ত', 'ফাইবার', 'লাল', 'চাল', 'কেজি', 'গ্রাম', 'লিটার', 'দাম', 'কত', 'দিন', 'দেন', 'লাগবে', 'চাই', 'অর্ডার', 'kg', 'gm', 'g', 'l', 'ltr', 'liter']);
  let best: { p: Product; score: number } | null = null;
  for (const p of products) {
    const tokens = normalizeBanglaOrthography(p.name)
      .split(/[\s\-_|/,()]+/)
      .filter((t) => t.length >= 2 && !stopWords.has(t));
    let score = 0;
    for (const t of tokens) {
      if (normClause.includes(t)) score += t.length >= 3 ? 5 : 3;
    }
    if (score >= 5 && (!best || score > best.score)) {
      best = { p, score };
    }
  }
  return best ? best.p : null;
}

function splitOrderClauses(text: string): string[] {
  // Strip messy/Bengali phone numbers and order codes so digits don't get misread as quantities
  let cleaned = stripBdPhonesFromText(text || '')
    .replace(/ORD[-\s]?\d+/gi, ' ');

  // Normalize Bengali/Banglish conjunctions as clause separators
  cleaned = cleaned.replace(
    /[\n,;+/]+|\s+(?:এবং|আর|সাথে|সহ|আবার|ও|and|plus|with)\s+/gi,
    ' || '
  );

  // Also split adjacent unpunctuated "qty unit [product] qty unit" patterns cleanly
  const firstPass = cleaned
    .split('||')
    .map((c) => c.trim())
    .filter((c) => c.length >= 2);

  const result: string[] = [];
  const qtyUnitRegex = /(?:[০-৯\d]+(?:\.[০-৯\d]+)?)\s*(?:কেজি|kg|k\.?g\.?|গ্রাম|gm|g|gram|লিটার|liter|ltr|l|মিলি|ml|পিস|pcs|pc|টা|টি)/gi;

  for (const seg of firstPass) {
    const matches = Array.from(seg.matchAll(qtyUnitRegex));
    if (matches.length <= 1) {
      result.push(seg);
      continue;
    }
    // Check if there are multiple product+qty pairs inside one segment
    // Decide split strategy based on whether the segment starts with a number or a product word
    const startsWithQty = matches[0].index !== undefined && matches[0].index <= 2;
    if (startsWithQty) {
      for (let i = 0; i < matches.length; i++) {
        const start = matches[i].index ?? 0;
        const end = i + 1 < matches.length ? (matches[i + 1].index ?? seg.length) : seg.length;
        const piece = seg.slice(start, end).trim();
        if (piece.length >= 2) result.push(piece);
      }
    } else {
      let prevEnd = 0;
      for (let i = 0; i < matches.length; i++) {
        const end = (matches[i].index ?? 0) + matches[i][0].length;
        const piece = seg.slice(prevEnd, end).trim();
        if (piece.length >= 2) result.push(piece);
        prevEnd = end;
      }
    }
  }
  return result.filter((c) => c.length >= 2);
}

function parseVariantQtyUnit(label: string): { qtyBase: number; unit: MoqUnit } | null {
  const weightOrLiquid = parseQtyUnitPhrase(label);
  if (weightOrLiquid) return { qtyBase: weightOrLiquid.qtyBase, unit: weightOrLiquid.unit };
  const ascii = bnToAsciiDigits(label || '').toLowerCase();
  const countMatch = ascii.match(/(\d+(?:\.\d+)?)\s*(?:পিস|pcs|pc|টা|টি|বোতল|bottle|প্যাকেট|packet|বক্স|box)/i);
  if (countMatch) {
    const qty = Number(countMatch[1]);
    if (Number.isFinite(qty) && qty > 0) return { qtyBase: qty, unit: 'pcs' };
  }
  const dozMatch = ascii.match(/(\d+(?:\.\d+)?)\s*(?:ডজন|dozen)/i);
  if (dozMatch) {
    const qty = Number(dozMatch[1]);
    if (Number.isFinite(qty) && qty > 0) return { qtyBase: qty * 12, unit: 'pcs' };
  }
  return null;
}

/**
 * Resolves exact variant pricing for a product + requested quantity + clause text.
 * Priority:
 *  1) Exact quantity+unit match (e.g., 5 kg matches variant "5 কেজি ৳600" instead of 5 × ৳130 = ৳650)
 *  2) Text label match (e.g., "বড় বোতল" / "ফুল ফাইবার")
 *  3) Exact integer multiple of a larger discounted variant (e.g., 10 kg uses 2 × "5 কেজি ৳600" = ৳1200)
 *  4) Base unit price fallback
 */
export function resolveVariantPriceForCartItem(
  spec: ProductMoqSpec,
  quantity: number,
  clauseText = ''
): { unitPrice: number; lineTotal: number; matchedVariantLabel?: string } {
  const safeQty = Math.max(0.05, Number(quantity) || 1);
  const pricedVars = (spec.variations || []).filter(
    (v) => typeof v.price === 'number' && Number.isFinite(v.price) && v.price > 0
  );

  if (pricedVars.length > 0) {
    // 1. Exact quantity + unit match
    for (const v of pricedVars) {
      const parsed = parseVariantQtyUnit(v.label);
      if (parsed && parsed.unit === spec.unit && Math.abs(parsed.qtyBase - safeQty) < 1e-6) {
        const lineTotal = Math.round(v.price!);
        const unitPrice = Math.round((lineTotal / safeQty) * 100) / 100;
        return { unitPrice, lineTotal, matchedVariantLabel: v.label };
      }
    }

    // 2. Non-numeric text variant match (e.g., "বড় বোতল", "ফুল ফাইবার")
    const normClause = normalizeBanglaOrthography(clauseText || '').toLowerCase();
    if (normClause) {
      for (const v of pricedVars) {
        const parsed = parseVariantQtyUnit(v.label);
        if (parsed) continue;
        const normLabel = normalizeBanglaOrthography(v.label).toLowerCase();
        if (normLabel.length >= 2 && normClause.includes(normLabel)) {
          const lineTotal = Math.round(v.price! * safeQty);
          return {
            unitPrice: Math.round(v.price! * 100) / 100,
            lineTotal,
            matchedVariantLabel: v.label,
          };
        }
      }
    }

    // 3. Exact integer multiple of a matching larger pack variant (e.g., 10kg = 2 × 5kg pack)
    let bestMultiple: { unitPrice: number; lineTotal: number; label: string; qtyBase: number } | null = null;
    for (const v of pricedVars) {
      const parsed = parseVariantQtyUnit(v.label);
      if (!parsed || parsed.unit !== spec.unit || parsed.qtyBase <= 0 || parsed.qtyBase >= safeQty) continue;
      const ratio = safeQty / parsed.qtyBase;
      if (Math.abs(ratio - Math.round(ratio)) < 1e-6 && Math.round(ratio) >= 2) {
        const lineTotal = Math.round(v.price! * Math.round(ratio));
        const effUnitPrice = Math.round((lineTotal / safeQty) * 100) / 100;
        if (
          effUnitPrice < spec.unitPrice - 1e-6 &&
          (!bestMultiple || lineTotal < bestMultiple.lineTotal)
        ) {
          bestMultiple = {
            unitPrice: effUnitPrice,
            lineTotal,
            label: `${Math.round(ratio)} × ${v.label}`,
            qtyBase: parsed.qtyBase,
          };
        }
      }
    }
    if (bestMultiple) {
      return {
        unitPrice: bestMultiple.unitPrice,
        lineTotal: bestMultiple.lineTotal,
        matchedVariantLabel: bestMultiple.label,
      };
    }
  }

  return {
    unitPrice: spec.unitPrice,
    lineTotal: Math.round(safeQty * spec.unitPrice),
  };
}

export function extractOrderItemsFromText(text: string, products: Product[]): ParsedCartItem[] {
  if (!text || products.length === 0) return [];
  const rawClauses = splitOrderClauses(text);
  const merged = new Map<string, ParsedCartItem>();

  for (const clause of rawClauses) {
    const prod = matchProductInClause(clause, products);
    if (!prod) continue;
    const spec = parseProductMoqSpec(prod);
    const qtyInfo = extractNormalizedQtyFromClause(clause, spec.unit);
    if (!qtyInfo) continue;

    const existing = merged.get(prod.id);
    if (existing) {
      const nextQty = Math.round((existing.quantity + qtyInfo.quantity) * 1000) / 1000;
      const priced = resolveVariantPriceForCartItem(spec, nextQty, clause);
      merged.set(prod.id, {
        ...existing,
        quantity: nextQty,
        rawQtyText: formatQtyDisplay(nextQty, spec.unit),
        unitPrice: priced.unitPrice,
        lineTotal: priced.lineTotal,
        matchedVariantLabel: priced.matchedVariantLabel,
        meetsOwnMoq: nextQty + 1e-9 >= spec.moqQty,
      });
    } else {
      const priced = resolveVariantPriceForCartItem(spec, qtyInfo.quantity, clause);
      merged.set(prod.id, {
        product: prod,
        spec,
        quantity: qtyInfo.quantity,
        rawQtyText: qtyInfo.rawQtyText,
        unitPrice: priced.unitPrice,
        lineTotal: priced.lineTotal,
        matchedVariantLabel: priced.matchedVariantLabel,
        meetsOwnMoq: qtyInfo.quantity + 1e-9 >= spec.moqQty,
      });
    }
  }

  return Array.from(merged.values());
}

export function validateMoqOrder(
  items: ParsedCartItem[],
  thresholdKg = FONY_BAZAR_BRAND.mixedWeightThresholdKg
): MoqValidationResult {
  if (items.length === 0) {
    return {
      accepted: false,
      reason: 'empty',
      items: [],
      productCount: 0,
      allIndividualMoqsSatisfied: false,
      belowMoqItems: [],
      eligibleWeightKg: 0,
      oilLiters: 0,
      subtotal: 0,
      mixed10kgThreshold: thresholdKg,
      remainingKgForMixedRule: thresholdKg,
      policyMessage: 'অনুগ্রহ করে পণ্যের নাম ও পরিমাণ উল্লেখ করুন।',
    };
  }

  const belowMoqItems = items.filter((it) => !it.meetsOwnMoq);
  const allIndividualMoqsSatisfied = belowMoqItems.length === 0;
  const eligibleWeightKg =
    Math.round(
      items
        .filter((it) => it.spec.eligibleForMixedWeight)
        .reduce((sum, it) => sum + it.quantity, 0) * 1000
    ) / 1000;
  const oilLiters =
    Math.round(
      items
        .filter((it) => it.spec.unit === 'l')
        .reduce((sum, it) => sum + it.quantity, 0) * 1000
    ) / 1000;
  const subtotal = items.reduce((sum, it) => sum + it.lineTotal, 0);
  const remainingKgForMixedRule = Math.max(0, Math.round((thresholdKg - eligibleWeightKg) * 1000) / 1000);

  // Single Product: Quantity >= MOQ -> ACCEPT; else REJECT
  if (items.length === 1) {
    if (allIndividualMoqsSatisfied) {
      return {
        accepted: true,
        reason: 'single_moq_ok',
        items,
        productCount: 1,
        allIndividualMoqsSatisfied: true,
        belowMoqItems: [],
        eligibleWeightKg,
        oilLiters,
        subtotal,
        mixed10kgThreshold: thresholdKg,
        remainingKgForMixedRule,
        policyMessage: MSG_ORDER_ACCEPTED_CTA,
      };
    }
    return {
      accepted: false,
      reason: 'single_below_moq',
      items,
      productCount: 1,
      allIndividualMoqsSatisfied: false,
      belowMoqItems,
      eligibleWeightKg,
      oilLiters,
      subtotal,
      mixed10kgThreshold: thresholdKg,
      remainingKgForMixedRule,
      policyMessage: MSG_MOQ_REJECTED,
    };
  }

  // Multiple Products: All individual MOQs satisfied -> ACCEPT
  if (allIndividualMoqsSatisfied) {
    return {
      accepted: true,
      reason: 'mixed_all_moq_ok',
      items,
      productCount: items.length,
      allIndividualMoqsSatisfied: true,
      belowMoqItems: [],
      eligibleWeightKg,
      oilLiters,
      subtotal,
      mixed10kgThreshold: thresholdKg,
      remainingKgForMixedRule,
      policyMessage: MSG_ORDER_ACCEPTED_CTA,
    };
  }

  // Otherwise: total eligible weight >= 10kg (excluding liters!) -> ACCEPT
  if (eligibleWeightKg + 1e-9 >= thresholdKg) {
    return {
      accepted: true,
      reason: 'mixed_10kg_rule_ok',
      items,
      productCount: items.length,
      allIndividualMoqsSatisfied: false,
      belowMoqItems,
      eligibleWeightKg,
      oilLiters,
      subtotal,
      mixed10kgThreshold: thresholdKg,
      remainingKgForMixedRule: 0,
      policyMessage: `${buildMixed10kgAcceptedMessage(eligibleWeightKg)}\n${MSG_ORDER_ACCEPTED_CTA}`,
    };
  }

  return {
    accepted: false,
    reason: 'mixed_below_10kg_and_moq',
    items,
    productCount: items.length,
    allIndividualMoqsSatisfied: false,
    belowMoqItems,
    eligibleWeightKg,
    oilLiters,
    subtotal,
    mixed10kgThreshold: thresholdKg,
    remainingKgForMixedRule,
    policyMessage: MSG_MOQ_REJECTED,
  };
}

export function formatMoqSummaryReply(
  validation: MoqValidationResult,
  settings: StoreSettings
): string {
  const deliveryPair = computeDeliveryChargePair({
    items: validation.items.map((it) => ({
      productId: it.product.id,
      productName: it.product.name,
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      unit: it.spec.unit,
      freeDelivery: it.spec.freeDelivery,
    })),
    products: validation.items.map((it) => it.product),
    settings,
  });

  if (!validation.accepted) {
    const shortItems = validation.belowMoqItems
      .map((it) => `${it.product.name} কমপক্ষে ${it.spec.moqLabel}`)
      .join(', ');
    const mixedHint =
      validation.productCount > 1 && validation.remainingKgForMixedRule > 0
        ? ` আর ${formatNumberBn(validation.remainingKgForMixedRule)} কেজি যোগ করলে মোট ১০ কেজিতে কম পরিমাণেও নিতে পারবেন।`
        : '';
    return `ভাইয়া, ${shortItems} নিতে হয়।${mixedHint} কতটুকু দেবো জানাবেন?`;
  }

  if (validation.items.length === 1) {
    const it = validation.items[0];
    const deliveryText = deliveryPair.isFree
      ? 'ডেলিভারি ফ্রি।'
      : `ডেলিভারি ঢাকার ভেতরে ৳${formatNumberBn(deliveryPair.inside.charge)}, বাইরে ৳${formatNumberBn(deliveryPair.outside.charge)}।`;
    return [
      `জি ভাইয়া, ${it.product.name} ${it.rawQtyText} মোট ৳${formatNumberBn(it.lineTotal)}। ${deliveryText}`,
      'অর্ডার করতে চাইলে নাম, ঠিকানা আর ফোন নাম্বারটা দিন।',
    ].join('\n');
  }

  const itemLines = validation.items.map((it) => {
    return `• ${it.product.name} ${it.rawQtyText} — ৳${formatNumberBn(it.lineTotal)}`;
  });

  const deliveryText = deliveryPair.isFree
    ? 'ডেলিভারি ফ্রি।'
    : `ডেলিভারি ঢাকার ভেতরে ৳${formatNumberBn(deliveryPair.inside.charge)}, বাইরে ৳${formatNumberBn(deliveryPair.outside.charge)}।`;

  return [
    'জি ভাইয়া, আপনার হিসাব:',
    itemLines.join('\n'),
    `মোট ৳${formatNumberBn(validation.subtotal)}। ${deliveryText}`,
    'কনফার্ম করতে নাম, ঠিকানা আর ফোন নাম্বারটা দিন।',
  ].join('\n');
}

export function hasExplicitMoqManagedProducts(products: Product[]): boolean {
  return products.some((p) => parseProductMoqSpec(p).isMoqManaged);
}

export function getDynamicMoqConfigFromInstruction(knowledgeParagraph?: string): {
  enabled: boolean;
  mixedThresholdKg: number;
} {
  const raw = bnToAsciiDigits(knowledgeParagraph || '').toLowerCase();
  if (!raw.trim()) return { enabled: true, mixedThresholdKg: FONY_BAZAR_BRAND.mixedWeightThresholdKg };
  if (/(moq\s*(বন্ধ|অফ|off|disable|নিয়ম\s*নেই|লাগবে\s*না)|মিনিমাম\s*কোয়ান্টিটি\s*(বন্ধ|নেই|লাগবে\s*না))/i.test(raw)) {
    return { enabled: false, mixedThresholdKg: FONY_BAZAR_BRAND.mixedWeightThresholdKg };
  }
  const threshMatch = raw.match(
    /(?:mixed(?:\s*order)?|মোট\s*(?:যোগ্য\s*)?ওজন|একাধিক\s*প্রোডাক্ট)[^.\n\d]{0,45}(\d+(?:\.\d+)?)\s*(?:কেজি|kg)/i
  );
  if (threshMatch) {
    const num = Number(threshMatch[1]);
    if (Number.isFinite(num) && num >= 1 && num <= 100) {
      return { enabled: true, mixedThresholdKg: num };
    }
  }
  return { enabled: true, mixedThresholdKg: FONY_BAZAR_BRAND.mixedWeightThresholdKg };
}

export function isNewOrderWithItemsIntent(text: string): boolean {
  const lower = (text || '').toLowerCase();
  return /(অর্ডার|order|দাও|দেন|দিন|নিব|নেব|চাই|লাগবে|পাঠাও|পাঠান|daw|den|din|nibo|nebo|lagbe|chai|hobe|হবে|দাম\s*কত|কত\s*টাকা|মোট\s*কত|বিল\s*কত|price|koto|total|bill|summary)/i.test(
    lower
  );
}

export function isPurePriceQuestion(text: string): boolean {
  const lower = (text || '').toLowerCase();
  const asksPrice = /(দাম\s*কত|কত\s*টাকা|কত\s*পড়বে|মোট\s*কত|বিল\s*কত|হিসাব|price|koto|total|bill)/i.test(lower);
  const confirmsOrder = /(অর্ডার\s*(করব|কনফার্ম|দাও|দেন|দিন)|পাঠাও|পাঠান|ঠিকানা|thikana|address|01[3-9]\d{8})/i.test(
    lower.replace(/[\s-]/g, '')
  );
  return asksPrice && !confirmsOrder;
}

export function tryMoqPolicyFaqReply(
  text: string,
  products: Product[],
  thresholdKg = FONY_BAZAR_BRAND.mixedWeightThresholdKg
): string | null {
  const norm = normalizeBanglaOrthography(text).toLowerCase();
  if (!hasExplicitMoqManagedProducts(products)) return null;

  const isOrderAction = /(অর্ডার\s*(করব|কনফার্ম|দাও|দেন|দিন)|পাঠাও|পাঠান|নিব|নেব|01[3-9]\d{8})/i.test(
    norm.replace(/[\s-]/g, '')
  );
  const parsedForFaq = extractOrderItemsFromText(text, products);
  const asksOilRule =
    !isOrderAction &&
    parsedForFaq.length < 2 &&
    /(তেল|oil|tel|sorisha|shorisha)/i.test(norm) &&
    /(?:(?:10|১০)\s*(?:কেজি|kg)|মিক্স|mixed|ওজন|ধরা|যুক্ত|যোগ)/i.test(norm) &&
    /(?:কি|কী|হবে|হয়|ধরা|যুক্ত|যোগ|নিয়ম|rule|count|include|\?)/i.test(norm);
  if (asksOilRule) {
    return 'না, ঘানিতে ভাঙানো খাঁটি সরিষার তেল লিটারভিত্তিক পণ্য। তাই সরিষার তেলের লিটার কখনোই ১০ কেজির Mixed Order ওজনে যোগ হয় না — তেলের পরিমাণ ও মূল্য আলাদাভাবে হিসাব করা হয়।';
  }

  // Don't intercept if customer already gave explicit quantities of products (let calculator handle it!)
  if (parsedForFaq.length > 0) return null;

  const asksMixedRule =
    /(মিক্স|mixed|মিশিয়ে|একাধিক\s*পণ্য|একাধিক\s*প্রোডাক্ট|(?:10|১০)\s*(?:কেজি|kg)\s*(?:নিয়ম|rule))/i.test(norm);
  if (asksMixedRule) {
    return [
      `আমাদের Mixed Order (${formatNumberBn(thresholdKg)} কেজি) নিয়ম:`,
      '',
      '১. প্রতিটি প্রোডাক্টের নিজস্ব মিনিমাম অর্ডার (MOQ) পূরণ করলে মোট ওজন ১০ কেজির কম হলেও অর্ডার নেওয়া হয়।',
      `২. কোনো প্রোডাক্ট MOQ-এর কম নিতে চাইলে সব ওজনভিত্তিক প্রোডাক্ট মিলিয়ে মোট কমপক্ষে ${formatNumberBn(thresholdKg)} কেজি হতে হবে।`,
      '৩. সরিষার তেল লিটারভিত্তিক হওয়ায় তা ১০ কেজির ওজন হিসাবে যুক্ত হয় না।',
    ].join('\n');
  }

  const asksGeneralMoq =
    /(মিনিমাম\s*(কত|অর্ডার|কোয়ান্টিটি)|সর্বনিম্ন\s*(কত|অর্ডার)|moq\s*(কত|কি|কী|নিয়ম)|minimum\s*order)/i.test(norm);
  if (asksGeneralMoq) {
    const managed = products.filter((p) => parseProductMoqSpec(p).isMoqManaged);
    if (managed.length === 0) return null;
    const rows = managed.slice(0, 14).map((p, i) => {
      const s = parseProductMoqSpec(p);
      return `${i + 1}. ${p.name} — MOQ: ${s.moqLabel} (৳${formatNumberBn(s.unitPrice)}/${s.unitLabelBn})`;
    });
    return [
      'প্রতিটি পণ্যের সর্বনিম্ন অর্ডার (MOQ) ও একক দর:',
      '',
      rows.join('\n'),
      '',
      `বিশেষ সুবিধা: একাধিক ওজনভিত্তিক পণ্য মিলিয়ে মোট ${formatNumberBn(thresholdKg)} কেজি হলে MOQ-এর চেয়ে কম পরিমাণেও নিতে পারবেন (সরিষার তেল ১০ কেজির হিসাবে যুক্ত নয়)।`,
    ].join('\n');
  }

  return null;
}

export interface SmartMoqAnalysis {
  enabled: boolean;
  thresholdKg: number;
  items: ParsedCartItem[];
  ambiguities: AmbiguityClarification[];
  validation: MoqValidationResult | null;
  policyFaqReply: string | null;
  suggestedReply: string | null;
  verdictCode: 'disabled' | 'no_items' | 'faq' | 'ambiguity' | 'accepted' | 'mixed_10kg_ok' | 'rejected';
}

export function analyzeMoqInquiry(
  message: string,
  products: Product[],
  settings: StoreSettings
): SmartMoqAnalysis {
  const cfg = getDynamicMoqConfigFromInstruction(settings.knowledgeParagraph);
  const deliveryPolicy = parseDeliveryPolicy(settings.knowledgeParagraph);
  const hasDeliveryRules =
    deliveryPolicy.tiers.length > 0 ||
    deliveryPolicy.freeMinWeightKg !== null ||
    deliveryPolicy.freeMinAmount !== null ||
    products.some((p) => isProductFreeDelivery(p));
  const hasMoq = hasExplicitMoqManagedProducts(products);

  if (!cfg.enabled && !hasDeliveryRules) {
    return {
      enabled: false,
      thresholdKg: cfg.mixedThresholdKg,
      items: [],
      ambiguities: [],
      validation: null,
      policyFaqReply: null,
      suggestedReply: null,
      verdictCode: 'disabled',
    };
  }
  if (!hasMoq && !hasDeliveryRules) {
    return {
      enabled: false,
      thresholdKg: cfg.mixedThresholdKg,
      items: [],
      ambiguities: [],
      validation: null,
      policyFaqReply: null,
      suggestedReply: null,
      verdictCode: 'disabled',
    };
  }

  const faq = hasMoq ? tryMoqPolicyFaqReply(message, products, cfg.mixedThresholdKg) : null;
  if (faq) {
    return {
      enabled: true,
      thresholdKg: cfg.mixedThresholdKg,
      items: [],
      ambiguities: [],
      validation: null,
      policyFaqReply: faq,
      suggestedReply: faq,
      verdictCode: 'faq',
    };
  }

  // Inspect each clause for ambiguous rice variants (আমন/গাঞ্জিয়া without ফুল/হাফ)
  const clauses = splitOrderClauses(message);
  const ambiguities: AmbiguityClarification[] = [];
  for (const clause of clauses) {
    const amb = detectProductAmbiguity(clause, products);
    if (amb && !ambiguities.some((a) => a.groupLabel === amb.groupLabel)) {
      ambiguities.push(amb);
    }
  }

  const items = extractOrderItemsFromText(message, products);
  if (ambiguities.length > 0) {
    return {
      enabled: true,
      thresholdKg: cfg.mixedThresholdKg,
      items,
      ambiguities,
      validation: items.length > 0 ? validateMoqOrder(items, cfg.mixedThresholdKg) : null,
      policyFaqReply: null,
      suggestedReply: ambiguities[0].message,
      verdictCode: 'ambiguity',
    };
  }

  if (items.length === 0) {
    return {
      enabled: true,
      thresholdKg: cfg.mixedThresholdKg,
      items: [],
      ambiguities: [],
      validation: null,
      policyFaqReply: null,
      suggestedReply: null,
      verdictCode: 'no_items',
    };
  }

  const validation = validateMoqOrder(items, cfg.mixedThresholdKg);
  const suggestedReply = formatMoqSummaryReply(validation, settings);
  const verdictCode = validation.accepted
    ? validation.reason === 'mixed_10kg_rule_ok'
      ? 'mixed_10kg_ok'
      : 'accepted'
    : 'rejected';

  return {
    enabled: true,
    thresholdKg: cfg.mixedThresholdKg,
    items,
    ambiguities: [],
    validation,
    policyFaqReply: null,
    suggestedReply,
    verdictCode,
  };
}

export function buildVerifiedMoqContextForAi(
  analysis: SmartMoqAnalysis,
  settings?: StoreSettings
): string {
  if (!analysis.enabled) return '';
  if (analysis.ambiguities.length > 0) {
    return `\n\n[সার্ভার যাচাইকৃত সতর্কতা — অনুমান করবেন না]:\nকাস্টমার অস্পষ্ট পণ্যের নাম লিখেছেন (${analysis.ambiguities.map((a) => a.groupLabel).join(', ')})। নিজের থেকে অনুমান করে দাম বা অর্ডার তৈরি করবেন না — নম্রভাবে নিচের অপশনগুলো দেখিয়ে জানতে চান:\n${analysis.ambiguities[0].message}`;
  }
  if (!analysis.validation || analysis.items.length === 0) return '';
  const v = analysis.validation;
  const rows = v.items.map(
    (it, i) =>
      `${i + 1}. ${it.product.name} | ধরন: ${it.spec.pricingMode === 'package' ? 'প্যাকেজ' : 'একক'} | পরিমাণ: ${it.rawQtyText}${it.matchedVariantLabel ? ` | নির্বাচিত ভেরিয়েন্ট: ${it.matchedVariantLabel} = ৳${it.lineTotal} (অবশ্যই এই ভেরিয়েন্টের দামটাই বলবেন, প্রতি কেজি গুণ করে বাড়তি দাম বলবেন না!)` : ''} | একক দর: ৳${it.unitPrice}/${it.spec.unitLabelBn} | লাইন মোট: ৳${it.lineTotal} | ডেলিভারি: ${it.spec.freeDelivery ? 'ফ্রি ডেলিভারি' : 'নিয়ম অনুযায়ী'} | নিজস্ব MOQ (${it.spec.moqLabel}): ${it.meetsOwnMoq ? 'পূরণ হয়েছে' : 'কম হয়েছে'} | ১০ কেজি ওজন যোগ্য: ${it.spec.eligibleForMixedWeight ? 'হ্যাঁ' : 'না (লিটার)'}`
  );
  let deliveryInfo = '';
  if (settings) {
    const pair = computeDeliveryChargePair({
      items: v.items.map((it) => ({
        productId: it.product.id,
        productName: it.product.name,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        unit: it.spec.unit,
        freeDelivery: it.spec.freeDelivery,
      })),
      products: v.items.map((it) => it.product),
      settings,
    });
    deliveryInfo = pair.isFree
      ? ` | ডেলিভারি চার্জ: ফ্রি (৳0 — ${pair.reasonLabel})`
      : ` | ডেলিভারি চার্জ (${pair.reasonLabel}): ঢাকার ভেতরে ৳${pair.inside.charge}, বাইরে ৳${pair.outside.charge}`;
  }
  return `\n\n[সার্ভার যাচাইকৃত কার্ট, ডেলিভারি ও MOQ হিসাব — হুবহু এই অঙ্ক ব্যবহার করুন, নিজে গণনা করবেন না]:\n${rows.join('\n')}\nযোগ্য মোট ওজন: ${formatNumberBn(v.eligibleWeightKg)} কেজি | সরিষার তেল (আলাদা): ${formatNumberBn(v.oilLiters)} লিটার | পণ্য সাবটোটাল: ৳${formatNumberBn(v.subtotal)}${deliveryInfo} | MOQ ফলাফল: ${v.accepted ? `গ্রহণযোগ্য (${v.reason})` : `প্রত্যাখ্যাত — আরও ${formatNumberBn(v.remainingKgForMixedRule)} কেজি যোগ্য পণ্য দরকার`}`;
}
