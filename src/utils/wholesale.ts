import type {
  Product,
  WholesaleConfig,
  WholesaleCourierId,
  WholesaleCourierOption,
  WholesaleProductRule,
} from '../types';
import {
  bnToAsciiDigits,
  formatNumberBn,
  formatQtyDisplay,
  normalizeBanglaOrthography,
  parseProductMoqSpec,
  type MoqUnit,
} from './productPricing';

export const DEFAULT_WHOLESALE_COURIERS: WholesaleCourierOption[] = [
  {
    id: 'sundarban',
    label: 'সুন্দরবন কুরিয়ার সার্ভিস',
    enabled: true,
    chargeType: 'flat',
    baseCharge: 200,
    perKgCharge: 12,
    note: 'পয়েন্ট ডেলিভারি — কুরিয়ার অফিস থেকে সংগ্রহ করতে হবে',
  },
  {
    id: 'steadfast',
    label: 'স্টেডফাস্ট কুরিয়ার সার্ভিস',
    enabled: true,
    chargeType: 'flat',
    baseCharge: 180,
    perKgCharge: 10,
    note: 'পয়েন্ট ডেলিভারি — কুরিয়ার অফিস থেকে সংগ্রহ করতে হবে',
  },
  {
    id: 'point_pickup',
    label: 'অন্যান্য পয়েন্ট ডেলিভারি',
    enabled: true,
    chargeType: 'flat',
    baseCharge: 150,
    perKgCharge: 8,
    note: 'পয়েন্ট ডেলিভারি — কুরিয়ার অফিস থেকে সংগ্রহ করতে হবে',
  },
];

export const DEFAULT_WHOLESALE_HEADER_NOTE =
  'পাইকারি/হোলসেল মূল্যে নিতে প্রতিটি পণ্যের নির্ধারিত মিনিমাম পরিমাণ অনুযায়ী অর্ডার করতে হবে। সব ডেলিভারি পয়েন্ট ডেলিভারি — কুরিয়ার অফিসে গিয়ে সংগ্রহ করতে হবে।';

export const DEFAULT_WHOLESALE_CONFIG: WholesaleConfig = {
  enabled: true,
  headerNote: DEFAULT_WHOLESALE_HEADER_NOTE,
  couriers: DEFAULT_WHOLESALE_COURIERS,
  items: [],
};

const VALID_COURIER_IDS: WholesaleCourierId[] = ['sundarban', 'steadfast', 'point_pickup'];

function sanitizeUnit(val: unknown): MoqUnit {
  if (val === 'l' || val === 'pcs' || val === 'kg') return val;
  return 'kg';
}

function sanitizeNonNeg(val: unknown, fallback = 0, max = 1000000): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(max, Math.round(n * 100) / 100);
}

export function normalizeWholesaleConfig(raw: unknown): WholesaleConfig {
  const src = raw && typeof raw === 'object' ? (raw as Partial<WholesaleConfig>) : {};
  const rawCouriers = Array.isArray(src.couriers) ? src.couriers : [];

  const couriers: WholesaleCourierOption[] = VALID_COURIER_IDS.map((cid) => {
    const def = DEFAULT_WHOLESALE_COURIERS.find((c) => c.id === cid)!;
    const found = rawCouriers.find((c) => c && c.id === cid);
    if (!found) return { ...def };
    return {
      id: cid,
      label:
        typeof found.label === 'string' && found.label.trim()
          ? found.label.trim().slice(0, 80)
          : def.label,
      enabled: found.enabled !== false,
      chargeType: found.chargeType === 'per_kg' ? 'per_kg' : 'flat',
      baseCharge: Math.round(sanitizeNonNeg(found.baseCharge, def.baseCharge, 50000)),
      perKgCharge: sanitizeNonNeg(found.perKgCharge, def.perKgCharge, 5000),
      note:
        typeof found.note === 'string' && found.note.trim()
          ? found.note.trim().slice(0, 200)
          : def.note,
    };
  });

  const seenIds = new Set<string>();
  const rawItems = Array.isArray(src.items) ? src.items : [];
  const items: WholesaleProductRule[] = [];
  for (const r of rawItems) {
    if (!r || typeof r !== 'object') continue;
    const pid = String(r.productId || '').trim().slice(0, 128);
    if (!pid || seenIds.has(pid)) continue;
    seenIds.add(pid);
    items.push({
      productId: pid,
      enabled: r.enabled !== false,
      wholesalePrice: sanitizeNonNeg(r.wholesalePrice, 0, 1000000),
      minQty: Math.max(0.1, sanitizeNonNeg(r.minQty, 10, 10000)),
      unit: sanitizeUnit(r.unit),
      deliveryNote: typeof r.deliveryNote === 'string' ? r.deliveryNote.trim().slice(0, 180) : '',
      updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt.slice(0, 60) : undefined,
    });
  }

  return {
    enabled: src.enabled !== false,
    headerNote:
      typeof src.headerNote === 'string'
        ? src.headerNote.trim().slice(0, 600)
        : DEFAULT_WHOLESALE_HEADER_NOTE,
    couriers,
    items,
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt.slice(0, 60) : undefined,
  };
}

export function unitLabelBn(unit: MoqUnit): string {
  if (unit === 'l') return 'লিটার';
  if (unit === 'pcs') return 'পিস';
  return 'কেজি';
}

export function computeWholesaleCourierCharge(
  courier: WholesaleCourierOption,
  totalWeightQty = 0
): number {
  if (courier.chargeType === 'per_kg') {
    const qty = totalWeightQty > 0 ? totalWeightQty : 1;
    return Math.round(qty * Math.max(0, courier.perKgCharge));
  }
  return Math.round(Math.max(0, courier.baseCharge));
}

export function formatCourierRateLabel(courier: WholesaleCourierOption): string {
  if (courier.chargeType === 'per_kg') {
    return `৳${formatNumberBn(courier.perKgCharge)}/কেজি`;
  }
  return courier.baseCharge === 0 ? 'ফ্রি' : `৳${formatNumberBn(courier.baseCharge)} (ফ্ল্যাট)`;
}

/**
 * Matches a specific product mentioned inside a customer's wholesale message.
 */
function matchWholesaleProduct(
  message: string,
  candidates: Array<{ product: Product; rule: WholesaleProductRule }>
): { product: Product; rule: WholesaleProductRule } | null {
  const norm = normalizeBanglaOrthography(message).trim();
  if (!norm || candidates.length === 0) return null;

  const exact = candidates.find((c) => {
    const pn = normalizeBanglaOrthography(c.product.name).trim();
    return pn.length >= 3 && norm.includes(pn);
  });
  if (exact) return exact;

  const stop = new Set([
    'পাইকারি',
    'পাইকারী',
    'হোলসেল',
    'দাম',
    'কত',
    'কেজি',
    'লিটার',
    'পিস',
    'ডেলিভারি',
    'চার্জ',
    'কুরিয়ার',
    'খাটি',
    'দেশি',
    'লাল',
    'চাল',
    'তেল',
    'kg',
    'tk',
    'wholesale',
    'paikari',
  ]);
  let best: { c: { product: Product; rule: WholesaleProductRule }; score: number } | null = null;
  for (const c of candidates) {
    const tokens = normalizeBanglaOrthography(c.product.name)
      .split(/[\s\-_|/,()]+/)
      .filter((t) => t.length >= 2 && !stop.has(t));
    let score = 0;
    for (const t of tokens) {
      if (norm.includes(t)) score += t.length >= 3 ? 5 : 3;
    }
    if (score >= 5 && (!best || score > best.score)) {
      best = { c, score };
    }
  }
  return best ? best.c : null;
}

function extractRequestedWholesaleQty(message: string): { qty: number; unit: MoqUnit } | null {
  const ascii = bnToAsciiDigits(message || '').toLowerCase();
  const m = ascii.match(
    /(\d+(?:\.\d+)?)\s*(কেজি|kg|k\.?g\.?|লিটার|liter|ltr|l|পিস|pcs|pc|বস্তা|কার্টন)/i
  );
  if (!m) return null;
  const qty = Number(m[1]);
  if (!Number.isFinite(qty) || qty <= 0 || qty > 50000) return null;
  const u = m[2];
  if (/^(লিটার|liter|ltr|l)$/.test(u)) return { qty, unit: 'l' };
  if (/^(পিস|pcs|pc|বস্তা|কার্টন)$/.test(u)) return { qty, unit: 'pcs' };
  return { qty, unit: 'kg' };
}

export function getActiveWholesaleEntries(
  config: WholesaleConfig | undefined | null,
  products: Product[]
): Array<{ product: Product; rule: WholesaleProductRule }> {
  if (!config || !config.enabled) return [];
  const pMap = new Map<string, Product>();
  for (const p of products) pMap.set(p.id, p);

  const out: Array<{ product: Product; rule: WholesaleProductRule }> = [];
  for (const r of config.items || []) {
    if (!r.enabled || r.wholesalePrice <= 0) continue;
    const prod = pMap.get(r.productId);
    if (!prod) continue;
    out.push({ product: prod, rule: r });
  }
  return out;
}

/**
 * Generates an instant, accurate Bengali wholesale reply pulled directly from the Wholesale Tab config.
 * Returns null if wholesale tab is disabled or has no active priced products.
 */
export function buildWholesaleCatalogReply(
  config: WholesaleConfig | undefined | null,
  products: Product[],
  opts?: { message?: string; shopName?: string }
): string | null {
  if (!config || !config.enabled) return null;
  const entries = getActiveWholesaleEntries(config, products);
  if (entries.length === 0) return null;

  const activeCouriers = (config.couriers || []).filter((c) => c.enabled);
  const message = (opts?.message || '').trim();
  const matched = message ? matchWholesaleProduct(message, entries) : null;
  const reqQty = message ? extractRequestedWholesaleQty(message) : null;

  const buildCourierLines = (weightForCalc = 0) => {
    if (activeCouriers.length === 0) return '';
    const rows = activeCouriers.map((c) => {
      const rateStr =
        weightForCalc > 0 && c.chargeType === 'per_kg'
          ? `৳${formatNumberBn(computeWholesaleCourierCharge(c, weightForCalc))} (৳${formatNumberBn(c.perKgCharge)}/কেজি × ${formatNumberBn(weightForCalc)})`
          : formatCourierRateLabel(c);
      return `• ${c.label}: ${rateStr}${c.note ? ` — ${c.note}` : ''}`;
    });
    return `\n\nডেলিভারি চার্জ (সবগুলো পয়েন্ট ডেলিভারি — কুরিয়ার অফিস থেকে সংগ্রহ):\n${rows.join('\n')}`;
  };

  // Specific product wholesale quote
  if (matched) {
    const { product, rule } = matched;
    const uBn = unitLabelBn(rule.unit);
    const minStr = formatQtyDisplay(rule.minQty, rule.unit);
    const noteLine = rule.deliveryNote?.trim() ? `\nনোট: ${rule.deliveryNote.trim()}` : '';
    const retailSpec = parseProductMoqSpec(product);
    const stockLine = product.inStock ? 'স্টকে আছে।' : 'বর্তমানে স্টক শেষ।';

    if (reqQty && reqQty.qty > 0) {
      const qtyForCalc = reqQty.qty;
      const lineTotal = Math.round(qtyForCalc * rule.wholesalePrice);
      const meetsMin = qtyForCalc + 1e-9 >= rule.minQty;
      if (!meetsMin) {
        return [
          `ভাইয়া, ${product.name} পাইকারি দরে নিতে হলে কমপক্ষে ${minStr} অর্ডার করতে হবে।`,
          `পাইকারি দর: ৳${formatNumberBn(rule.wholesalePrice)}/${uBn} (মিনিমাম ${minStr} = ৳${formatNumberBn(Math.round(rule.minQty * rule.wholesalePrice))})${noteLine}`,
          buildCourierLines(rule.unit === 'kg' ? rule.minQty : 0).trimStart(),
          'কতটুকু অর্ডার করবেন জানাবেন?',
        ]
          .filter(Boolean)
          .join('\n');
      }
      return [
        `জি ভাইয়া, পাইকারি হিসাব — ${product.name}:`,
        `• পরিমাণ: ${formatQtyDisplay(qtyForCalc, rule.unit)}`,
        `• পাইকারি দর: ৳${formatNumberBn(rule.wholesalePrice)}/${uBn}`,
        `• পণ্যের মোট মূল্য: ৳${formatNumberBn(lineTotal)}${noteLine}${buildCourierLines(rule.unit === 'kg' ? qtyForCalc : 0)}`,
        '',
        'পাইকারি অর্ডার কনফার্ম করতে আপনার নাম, ফোন নাম্বার, জেলা ও পছন্দের কুরিয়ার অফিসের নাম পাঠিয়ে দিন।',
      ].join('\n');
    }

    return [
      `জি ভাইয়া, ${product.name} এর পাইকারি তথ্য:`,
      `• পাইকারি দাম: ৳${formatNumberBn(rule.wholesalePrice)}/${uBn} (খুচরা ৳${formatNumberBn(retailSpec.unitPrice)}/${retailSpec.unitLabelBn})`,
      `• সর্বনিম্ন অর্ডার: ${minStr}`,
      `• অবস্থা: ${stockLine}${noteLine}${buildCourierLines(rule.unit === 'kg' ? rule.minQty : 0)}`,
      '',
      'কতটুকু লাগবে জানালে মোট হিসাব করে দিচ্ছি।',
    ].join('\n');
  }

  // Full wholesale catalog list
  const header =
    opts?.shopName?.trim()
      ? `${opts.shopName.trim()} — পাইকারি / হোলসেল মূল্য তালিকা:`
      : 'আমাদের পাইকারি / হোলসেল মূল্য তালিকা:';
  const productLines = entries.map(({ product, rule }, idx) => {
    const uBn = unitLabelBn(rule.unit);
    const minStr = formatQtyDisplay(rule.minQty, rule.unit);
    const extra = rule.deliveryNote?.trim() ? ` | ${rule.deliveryNote.trim()}` : '';
    const stockTag = product.inStock ? '' : ' [স্টক শেষ]';
    return `${idx + 1}. ${product.name}${stockTag} — ৳${formatNumberBn(rule.wholesalePrice)}/${uBn} (মিনিমাম ${minStr})${extra}`;
  });

  const policyLine = config.headerNote?.trim() ? `\n\n${config.headerNote.trim()}` : '';

  return [
    header,
    '',
    productLines.join('\n'),
    policyLine,
    buildCourierLines(0),
    '',
    'কোন পণ্য কতটুকু নিতে চান এবং কোন কুরিয়ারে নেবেন জানালে মোট বিল হিসাব করে দিচ্ছি।',
  ]
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Compact verified wholesale context injected into AI prompt when relevant.
 */
export function buildWholesaleContextForAi(
  config: WholesaleConfig | undefined | null,
  products: Product[]
): string {
  const entries = getActiveWholesaleEntries(config, products);
  if (!config || entries.length === 0) return '';
  const rows = entries.map(({ product, rule }, i) => {
    const uBn = unitLabelBn(rule.unit);
    return `${i + 1}. ${product.name} | পাইকারি: ৳${rule.wholesalePrice}/${uBn} | মিনিমাম: ${formatQtyDisplay(rule.minQty, rule.unit)}${rule.deliveryNote ? ` | নোট: ${rule.deliveryNote}` : ''}`;
  });
  const couriers = (config.couriers || [])
    .filter((c) => c.enabled)
    .map((c) => `${c.label}: ${formatCourierRateLabel(c)} (${c.note})`)
    .join(' | ');
  return `\n\n[পাইকারি / হোলসেল ট্যাবের চূড়ান্ত তালিকা — পাইকারি প্রশ্নে হুবহু এই দাম ও মিনিমাম ব্যবহার করুন]:\n${rows.join('\n')}\nকুরিয়ার (সবগুলো পয়েন্ট ডেলিভারি — কুরিয়ার অফিস থেকে সংগ্রহ): ${couriers}\n${config.headerNote || ''}`;
}
