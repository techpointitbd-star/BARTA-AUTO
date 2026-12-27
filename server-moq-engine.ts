import type { Product, StoreSettings } from './src/types';

export type MoqUnit = 'kg' | 'l' | 'pcs';

export interface ProductMoqSpec {
  productId: string;
  isMoqManaged: boolean;
  unit: MoqUnit;
  /** True only for weight-based items (kg / converted g). Liquids (liters) are ALWAYS false. */
  eligibleForMixedWeight: boolean;
  packageQty: number; // in base unit (kg or l)
  packageLabel: string; // e.g., "৫ কেজি", "৫০০ গ্রাম", "১ লিটার"
  packagePrice: number; // package price in BDT
  moqQty: number; // minimum qty in base unit (kg or l)
  moqLabel: string; // e.g., "৫ কেজি", "৫০০ গ্রাম", "১ লিটার"
  unitPrice: number; // exact price per 1 kg or 1 liter (packagePrice / packageQty)
  unitLabelBn: string; // "কেজি" | "লিটার" | "পিস"
}

export interface ParsedCartItem {
  product: Product;
  spec: ProductMoqSpec;
  quantity: number; // in base unit (kg or l; e.g., 500g => 0.5, 750g => 0.75, 1.5kg => 1.5)
  rawQtyText: string; // e.g., "৫০০ গ্রাম", "৩ কেজি", "২ লিটার"
  unitPrice: number; // per kg or per l
  lineTotal: number; // exact Math.round(quantity * unitPrice)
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

  const pkgMatch = asciiMeta.match(/প্যাকেজ\s*(?:\/\s*MOQ)?\s*[:\-]\s*([^|।\n]+)/i);
  const moqMatch = asciiMeta.match(/MOQ\s*[:\-]\s*([^|।\n]+)/i);
  const pkgParsed = pkgMatch ? parseQtyUnitPhrase(pkgMatch[1]) : null;
  const moqParsed = moqMatch ? parseQtyUnitPhrase(moqMatch[1]) : null;

  // Fallback: detect weight/liter directly from product name or variants
  const fallbackParsed = !pkgParsed && !moqParsed ? parseQtyUnitPhrase(p.variants || p.name || '') : null;

  const isManaged = Boolean(pkgParsed || moqParsed);
  const resolvedPkg = pkgParsed || moqParsed || fallbackParsed;

  if (!isManaged && !resolvedPkg) {
    return {
      productId: p.id,
      isMoqManaged: false,
      unit: 'pcs',
      eligibleForMixedWeight: false,
      packageQty: 1,
      packageLabel: '১ পিস',
      packagePrice: Math.max(0, Number(p.price) || 0),
      moqQty: 1,
      moqLabel: '১ পিস',
      unitPrice: Math.max(0, Number(p.price) || 0),
      unitLabelBn: 'পিস',
    };
  }

  const unit: MoqUnit = resolvedPkg?.unit || 'kg';
  const packageQty = resolvedPkg && resolvedPkg.qtyBase > 0 ? resolvedPkg.qtyBase : 1;
  const packagePrice = Math.max(0, Number(p.price) || 0);
  const moqQty = moqParsed && moqParsed.qtyBase > 0 ? moqParsed.qtyBase : packageQty;

  // Exact formula: unitPrice = packagePrice / packageQty
  const explicitUnitMatch = asciiMeta.match(/একক\s*মূল্য\s*[:\-]\s*৳?\s*([\d,]+(?:\.\d+)?)\s*\/\s*(কেজি|kg|লিটার|l|liter)/i);
  const computedUnitPrice =
    explicitUnitMatch && Number(explicitUnitMatch[1].replace(/,/g, '')) > 0
      ? Number(explicitUnitMatch[1].replace(/,/g, ''))
      : Math.round((packagePrice / packageQty) * 100) / 100;

  return {
    productId: p.id,
    isMoqManaged: isManaged,
    unit,
    eligibleForMixedWeight: unit === 'kg', // STRICT: liters NEVER count toward 10kg mixed order weight!
    packageQty,
    packageLabel: formatQtyDisplay(packageQty, unit),
    packagePrice,
    moqQty,
    moqLabel: formatQtyDisplay(moqQty, unit),
    unitPrice: computedUnitPrice,
    unitLabelBn: unit === 'kg' ? 'কেজি' : unit === 'l' ? 'লিটার' : 'পিস',
  };
}

export function extractNormalizedQtyFromClause(
  clause: string,
  expectedUnit: MoqUnit
): { quantity: number; rawQtyText: string } | null {
  const ascii = bnToAsciiDigits(clause || '')
    .toLowerCase()
    .replace(/ord[-\s]?\d+/gi, ' ')
    .replace(/(\+?88)?01[3-9]\d{8}/g, ' ');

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
  { keywords: ['গাঞ্জিয়া চিকন ফুল', 'গাঞ্জিয়া ফুল', 'ganjia full'], matchNameIncludes: 'গাঞ্জিয়া চিকন ফুল' },
  { keywords: ['গাঞ্জিয়া চিকন হাফ', 'গাঞ্জিয়া হাফ', 'ganjia half'], matchNameIncludes: 'গাঞ্জিয়া চিকন হাফ' },
  { keywords: ['আমন ফুল', 'amon full', 'aman full'], matchNameIncludes: 'আমন ফুল ফাইবার' },
  { keywords: ['আমন হাফ', 'amon half', 'aman half'], matchNameIncludes: 'আমন হাফ ফাইবার' },
  { keywords: ['আমন লাল চাল', 'আমন চাল', 'amon lal chal', 'amon chal'], matchNameIncludes: 'আমন ফুল ফাইবার' },
  { keywords: ['টেপা বোরো', 'টেপা চাল', 'বোরো চাল', 'tepa', 'boro chal'], matchNameIncludes: 'টেপা বোরো' },
  { keywords: ['কাওনের চাল', 'কাওন চাল', 'কাওন', 'kaon', 'kaoner'], matchNameIncludes: 'কাওনের চাল' },
  { keywords: ['লাল মুড়ি', 'মুড়ি', 'muri'], matchNameIncludes: 'লাল মুড়ি' },
  { keywords: ['লাল চিড়া', 'চিড়া', 'chira'], matchNameIncludes: 'লাল চিড়া' },
  { keywords: ['লাল আটা', 'গমের আটা', 'আটা', 'ata', 'atta'], matchNameIncludes: 'লাল আটা' },
  { keywords: ['জবের ছাতু', 'ছাতু', 'chatu', 'chhatu', 'sattu', 'satu'], matchNameIncludes: 'জবের ছাতু' },
  { keywords: ['ধানের খই', 'খই', 'khoi'], matchNameIncludes: 'ধানের খই' },
  { keywords: ['গাওয়া ঘি', 'ঘি', 'ghi', 'ghe', 'ghee'], matchNameIncludes: 'গাওয়া ঘি' },
  { keywords: ['সরিষার তেল', 'সরিষা তেল', 'তেল', 'sorisha', 'shorisha', 'mustard', 'oil', 'tel'], matchNameIncludes: 'সরিষার তেল' },
  { keywords: ['মোটা দানার লাল চিনি', 'লাল চিনি', 'চিনি', 'chini', 'sugar'], matchNameIncludes: 'লাল চিনি' },
];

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

export function extractOrderItemsFromText(text: string, products: Product[]): ParsedCartItem[] {
  if (!text || products.length === 0) return [];
  // Strip phone numbers and order codes so digits don't get misread as quantities
  const cleaned = text
    .replace(/ORD[-\s]?\d+/gi, ' ')
    .replace(/(\+?88)?[\s-]?01[3-9][\d\s-]{8,10}/g, ' ');

  // Split by newlines, commas, semicolons, "+", "এবং", "আর", "ও" (only when separating items)
  const rawClauses = cleaned
    .split(/[\n,;+]+|\s+(?:এবং|ও|and)\s+/gi)
    .map((c) => c.trim())
    .filter((c) => c.length >= 3);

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
      merged.set(prod.id, {
        ...existing,
        quantity: nextQty,
        rawQtyText: formatQtyDisplay(nextQty, spec.unit),
        lineTotal: Math.round(nextQty * spec.unitPrice),
        meetsOwnMoq: nextQty + 1e-9 >= spec.moqQty,
      });
    } else {
      merged.set(prod.id, {
        product: prod,
        spec,
        quantity: qtyInfo.quantity,
        rawQtyText: qtyInfo.rawQtyText,
        unitPrice: spec.unitPrice,
        lineTotal: Math.round(qtyInfo.quantity * spec.unitPrice),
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
  const itemLines = validation.items.map((it, idx) => {
    const statusNote = it.meetsOwnMoq
      ? ''
      : validation.accepted
        ? ' (১০ কেজি Mixed সুবিধায় গ্রহণযোগ্য)'
        : ` (MOQ: ${it.spec.moqLabel} — কম হয়েছে)`;
    return `${idx + 1}. ${it.product.name}${statusNote}\n   ${it.rawQtyText} × ৳${formatNumberBn(it.unitPrice)}/${it.spec.unitLabelBn} = ৳${formatNumberBn(it.lineTotal)}`;
  });

  const weightLine =
    validation.eligibleWeightKg > 0
      ? `মোট যোগ্য ওজন (Mixed Order হিসাব): ${formatNumberBn(validation.eligibleWeightKg)} কেজি`
      : '';
  const oilLine =
    validation.oilLiters > 0
      ? `সরিষার তেল (আলাদা লিটার হিসাব, ১০ কেজি ওজনে যুক্ত নয়): ${formatNumberBn(validation.oilLiters)} লিটার`
      : '';

  const deliveryLine =
    settings.deliveryInsideDhaka > 0 || settings.deliveryOutsideDhaka > 0
      ? `ডেলিভারি চার্জ (আলাদা): ঢাকার ভেতরে ৳${formatNumberBn(settings.deliveryInsideDhaka)}, ঢাকার বাইরে ৳${formatNumberBn(settings.deliveryOutsideDhaka)}`
      : '';

  const lines = [
    validation.accepted ? 'অর্ডার সামারি:' : 'MOQ যাচাই ফলাফল:',
    '',
    itemLines.join('\n\n'),
    '',
    '──────────────',
    weightLine,
    oilLine,
    `মোট পণ্যমূল্য: ৳${formatNumberBn(validation.subtotal)}`,
    deliveryLine,
    !validation.accepted && validation.productCount > 1 && validation.remainingKgForMixedRule > 0
      ? `১০ কেজি Mixed Order সুবিধার জন্য আরও ${formatNumberBn(validation.remainingKgForMixedRule)} কেজি যোগ্য পণ্য যোগ করুন।`
      : '',
    '',
    validation.policyMessage,
  ];

  return lines
    .filter((l, i, arr) => (l === '' ? i > 0 && arr[i - 1] !== '' : true))
    .join('\n')
    .trim();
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
