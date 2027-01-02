import type {
  Product,
  WholesaleConfig,
  WholesaleCourierId,
  WholesaleCourierOption,
  WholesalePackOption,
  WholesalePackType,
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

export const WHOLESALE_PACK_TYPE_LABELS: Record<WholesalePackType, string> = {
  loose_sack: 'লুজ বস্তা',
  sack: 'বস্তা',
  packet: 'প্যাকেট',
  jar_loose: 'জার (লুজ)',
  kg: 'কেজি',
  liter: 'লিটার',
  pcs: 'পিস',
};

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
  'পাইকারি/হোলসেল মূল্যে নিতে নির্ধারিত বস্তা/জার/প্যাকেট অনুযায়ী অর্ডার করতে হবে। সব ডেলিভারি পয়েন্ট ডেলিভারি — কুরিয়ার অফিস থেকে সংগ্রহ করতে হবে।';

export const DEFAULT_WHOLESALE_CONFIG: WholesaleConfig = {
  enabled: true,
  headerNote: DEFAULT_WHOLESALE_HEADER_NOTE,
  couriers: DEFAULT_WHOLESALE_COURIERS,
  items: [],
};

const VALID_COURIER_IDS: WholesaleCourierId[] = ['sundarban', 'steadfast', 'point_pickup'];
const VALID_PACK_TYPES: WholesalePackType[] = [
  'loose_sack',
  'sack',
  'packet',
  'jar_loose',
  'kg',
  'liter',
  'pcs',
];

function sanitizeUnit(val: unknown): MoqUnit {
  if (val === 'l' || val === 'pcs' || val === 'kg') return val;
  return 'kg';
}

function sanitizePackType(val: unknown): WholesalePackType {
  if (typeof val === 'string' && VALID_PACK_TYPES.includes(val as WholesalePackType)) {
    return val as WholesalePackType;
  }
  return 'loose_sack';
}

function sanitizeNonNeg(val: unknown, fallback = 0, max = 10000000): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(max, Math.round(n * 100) / 100);
}

function sanitizeOptionalPositive(val: unknown, max = 10000000): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.min(max, Math.round(n * 100) / 100);
}

function sanitizeOptionalNonNegPct(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.min(94, Math.round(n * 10) / 10);
}

export function normalizeWholesalePack(raw: unknown, idx = 0): WholesalePackOption | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<WholesalePackOption>;
  const id = String(p.id || `pack-${idx + 1}`).trim().slice(0, 80) || `pack-${idx + 1}`;
  const packType = sanitizePackType(p.packType);
  const unit = sanitizeUnit(p.unit);
  const packQty = Math.max(0.05, sanitizeNonNeg(p.packQty, 1, 100000));
  const sellingPrice = sanitizeNonNeg(p.sellingPrice, 0, 10000000);
  const label =
    typeof p.label === 'string' && p.label.trim()
      ? p.label.trim().slice(0, 120)
      : `${formatQtyDisplay(packQty, unit)} ${WHOLESALE_PACK_TYPE_LABELS[packType]}`;
  const costPrice = sanitizeOptionalPositive(p.costPrice);
  const minProfitPrice = sanitizeOptionalPositive(p.minProfitPrice);
  const minProfitPercent = sanitizeOptionalNonNegPct(p.minProfitPercent);

  return {
    id,
    label,
    packType,
    packQty,
    unit,
    sellingPrice,
    enabled: p.enabled !== false,
    ...(costPrice !== undefined ? { costPrice } : {}),
    ...(minProfitPrice !== undefined ? { minProfitPrice } : {}),
    ...(minProfitPercent !== undefined ? { minProfitPercent } : {}),
  };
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

    const packsRaw = Array.isArray(r.packs) ? r.packs : [];
    const seenPackIds = new Set<string>();
    const packs: WholesalePackOption[] = [];
    for (let i = 0; i < packsRaw.length && packs.length < 20; i++) {
      const pk = normalizeWholesalePack(packsRaw[i], i);
      if (!pk || seenPackIds.has(pk.id)) continue;
      seenPackIds.add(pk.id);
      packs.push(pk);
    }

    const firstActivePack = packs.find((pk) => pk.enabled !== false && pk.sellingPrice > 0) || packs[0];
    const unit = firstActivePack ? firstActivePack.unit : sanitizeUnit(r.unit);
    const wholesalePrice = firstActivePack
      ? firstActivePack.sellingPrice
      : sanitizeNonNeg(r.wholesalePrice, 0, 10000000);
    const minQty = firstActivePack
      ? firstActivePack.packQty
      : Math.max(0.1, sanitizeNonNeg(r.minQty, 10, 10000));

    const costPrice = sanitizeOptionalPositive(r.costPrice);
    const minProfitPrice = sanitizeOptionalPositive(r.minProfitPrice);
    const minProfitPercent = sanitizeOptionalNonNegPct(r.minProfitPercent);
    const productName =
      typeof r.productName === 'string' && r.productName.trim()
        ? r.productName.trim().slice(0, 160)
        : undefined;
    const category =
      typeof r.category === 'string' && r.category.trim()
        ? r.category.trim().slice(0, 80)
        : undefined;
    const subtitle =
      typeof r.subtitle === 'string' && r.subtitle.trim()
        ? r.subtitle.trim().slice(0, 140)
        : undefined;

    const baseUnitPrice = sanitizeOptionalPositive(r.baseUnitPrice);
    const allowLooseQty =
      typeof r.allowLooseQty === 'boolean' ? r.allowLooseQty : true;

    items.push({
      productId: pid,
      ...(productName ? { productName } : {}),
      ...(category ? { category } : {}),
      ...(subtitle ? { subtitle } : {}),
      enabled: r.enabled !== false,
      wholesalePrice,
      minQty,
      unit,
      ...(baseUnitPrice !== undefined ? { baseUnitPrice } : {}),
      allowLooseQty,
      deliveryNote: typeof r.deliveryNote === 'string' ? r.deliveryNote.trim().slice(0, 180) : '',
      ...(packs.length > 0 ? { packs } : {}),
      ...(costPrice !== undefined ? { costPrice } : {}),
      ...(minProfitPrice !== undefined ? { minProfitPrice } : {}),
      ...(minProfitPercent !== undefined ? { minProfitPercent } : {}),
      updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt.slice(0, 60) : undefined,
    });
  }

  return {
    enabled: src.enabled !== false,
    headerNote:
      typeof src.headerNote === 'string'
        ? src.headerNote.trim().slice(0, 750)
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

export function formatBdtInt(amount: number): string {
  const rounded = Math.round(Number(amount) || 0);
  return `৳${rounded.toLocaleString('en-US')}`;
}

/**
 * Resolves the effective per-unit (1 kg / 1 L / 1 pcs) wholesale selling rate.
 * Priority: explicit baseUnitPrice > smallest enabled pack's (sellingPrice / packQty) > rule.wholesalePrice / minQty.
 */
export function resolveWholesaleBaseUnitPrice(rule: WholesaleProductRule): number {
  if (typeof rule.baseUnitPrice === 'number' && Number.isFinite(rule.baseUnitPrice) && rule.baseUnitPrice > 0) {
    return Math.round(rule.baseUnitPrice * 100) / 100;
  }
  const activePacks = Array.isArray(rule.packs)
    ? rule.packs
        .filter((pk) => pk.enabled !== false && pk.sellingPrice > 0 && pk.packQty > 0)
        .sort((a, b) => a.packQty - b.packQty)
    : [];
  if (activePacks.length > 0) {
    const p = activePacks[0];
    return Math.round((p.sellingPrice / p.packQty) * 100) / 100;
  }
  if (rule.wholesalePrice > 0) {
    const divisor = rule.minQty > 1 ? rule.minQty : 1;
    return Math.round((rule.wholesalePrice / divisor) * 100) / 100;
  }
  return 0;
}

/**
 * Resolves merchant-private per-unit wholesale buying cost (if saved on packs or rule).
 */
export function resolveWholesaleBaseUnitCost(rule: WholesaleProductRule): number {
  const activePacks = Array.isArray(rule.packs)
    ? rule.packs
        .filter((pk) => pk.enabled !== false && typeof pk.costPrice === 'number' && pk.costPrice > 0 && pk.packQty > 0)
        .sort((a, b) => a.packQty - b.packQty)
    : [];
  if (activePacks.length > 0) {
    const p = activePacks[0];
    return Math.round(((p.costPrice || 0) / p.packQty) * 100) / 100;
  }
  if (typeof rule.costPrice === 'number' && rule.costPrice > 0) {
    const divisor = rule.minQty > 1 ? rule.minQty : 1;
    return Math.round((rule.costPrice / divisor) * 100) / 100;
  }
  return 0;
}

export interface WholesaleMarginResult {
  hasCost: boolean;
  sellingPrice: number;
  costPrice: number;
  profitAmount: number | null;
  marginPercent: number | null;
  markupPercent: number | null;
  breakEvenPrice: number | null;
  minSafePrice: number | null;
  minSafeProfit: number | null;
  roomToDiscount: number | null;
  unitSellingPrice: number;
  unitCostPrice: number | null;
  status: 'unset' | 'healthy' | 'thin' | 'loss';
}

/**
 * Computes merchant-private profit, margin %, markup %, break-even cost,
 * and minimum profitable selling price for a single wholesale lot/pack.
 * NEVER pass the output of this function to AI prompts or customer replies.
 */
export function computeWholesaleMargin(params: {
  sellingPrice: number;
  costPrice?: number;
  minProfitPrice?: number;
  minProfitPercent?: number;
  packQty?: number;
}): WholesaleMarginResult {
  const sellingPrice = Math.max(0, Number(params.sellingPrice) || 0);
  const costPrice = Math.max(0, Number(params.costPrice) || 0);
  const qty = Math.max(0.05, Number(params.packQty) || 1);
  const hasCost = costPrice > 0;
  const unitSellingPrice = Math.round((sellingPrice / qty) * 100) / 100;
  const unitCostPrice = hasCost ? Math.round((costPrice / qty) * 100) / 100 : null;

  if (!hasCost) {
    const manualFloor =
      typeof params.minProfitPrice === 'number' && params.minProfitPrice > 0
        ? Math.round(params.minProfitPrice)
        : null;
    return {
      hasCost: false,
      sellingPrice,
      costPrice: 0,
      profitAmount: null,
      marginPercent: null,
      markupPercent: null,
      breakEvenPrice: null,
      minSafePrice: manualFloor,
      minSafeProfit: null,
      roomToDiscount: manualFloor !== null ? Math.round(sellingPrice - manualFloor) : null,
      unitSellingPrice,
      unitCostPrice: null,
      status: 'unset',
    };
  }

  const profitAmount = Math.round(sellingPrice - costPrice);
  const marginPercent =
    sellingPrice > 0 ? Math.round(((sellingPrice - costPrice) / sellingPrice) * 1000) / 10 : null;
  const markupPercent =
    costPrice > 0 ? Math.round(((sellingPrice - costPrice) / costPrice) * 1000) / 10 : null;
  const breakEvenPrice = Math.round(costPrice);

  let minSafePrice = breakEvenPrice;
  if (typeof params.minProfitPrice === 'number' && params.minProfitPrice > 0) {
    minSafePrice = Math.round(params.minProfitPrice);
  } else if (
    typeof params.minProfitPercent === 'number' &&
    params.minProfitPercent > 0 &&
    params.minProfitPercent < 95
  ) {
    minSafePrice = Math.ceil(costPrice / (1 - params.minProfitPercent / 100));
  }

  const minSafeProfit = Math.round(minSafePrice - costPrice);
  const roomToDiscount = Math.round(sellingPrice - minSafePrice);

  let status: WholesaleMarginResult['status'] = 'healthy';
  if (sellingPrice < costPrice) status = 'loss';
  else if (sellingPrice < minSafePrice) status = 'thin';

  return {
    hasCost: true,
    sellingPrice,
    costPrice,
    profitAmount,
    marginPercent,
    markupPercent,
    breakEvenPrice,
    minSafePrice,
    minSafeProfit,
    roomToDiscount,
    unitSellingPrice,
    unitCostPrice,
    status,
  };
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

export interface ActiveWholesaleEntry {
  productId: string;
  name: string;
  category: string;
  subtitle: string;
  inStock: boolean;
  retailUnitPrice: number | null;
  retailUnitLabel: string;
  rule: WholesaleProductRule;
  packs: WholesalePackOption[];
}

/**
 * Returns active wholesale items (supports both retail-linked AND standalone wholesale entries).
 */
export function getActiveWholesaleEntries(
  config: WholesaleConfig | undefined | null,
  products: Product[]
): ActiveWholesaleEntry[] {
  if (!config || !config.enabled) return [];
  const pMap = new Map<string, Product>();
  for (const p of products) pMap.set(p.id, p);

  const out: ActiveWholesaleEntry[] = [];
  for (const r of config.items || []) {
    if (!r.enabled) continue;
    const prod = pMap.get(r.productId);
    const activePacks = Array.isArray(r.packs)
      ? r.packs.filter((pk) => pk.enabled !== false && pk.sellingPrice > 0)
      : [];

    if (activePacks.length === 0 && r.wholesalePrice <= 0) continue;

    const name = (prod?.name || r.productName || '').trim();
    if (!name) continue;

    const spec = prod ? parseProductMoqSpec(prod) : null;
    const fallbackPacks: WholesalePackOption[] =
      activePacks.length > 0
        ? activePacks
        : [
            {
              id: `legacy-${r.productId}`,
              label: `${formatQtyDisplay(r.minQty, r.unit)} (মিনিমাম)`,
              packType: r.unit === 'l' ? 'jar_loose' : 'loose_sack',
              packQty: r.minQty,
              unit: r.unit,
              sellingPrice: Math.round(r.wholesalePrice * r.minQty),
              enabled: true,
            },
          ];

    // Note: if legacy item had per-kg wholesalePrice (no packs array), check carefully:
    const displayPacks: WholesalePackOption[] =
      activePacks.length > 0
        ? activePacks
        : fallbackPacks.map((pk) => ({
            ...pk,
            sellingPrice: r.wholesalePrice,
          }));

    out.push({
      productId: r.productId,
      name,
      category: (r.category || prod?.category || 'অন্যান্য পণ্য').trim(),
      subtitle: (r.subtitle || '').trim(),
      inStock: prod ? prod.inStock : true,
      retailUnitPrice: spec ? spec.unitPrice : null,
      retailUnitLabel: spec ? spec.unitLabelBn : unitLabelBn(r.unit),
      rule: r,
      packs:
        activePacks.length > 0
          ? activePacks
          : [
              {
                ...displayPacks[0],
                label: `প্রতি ${unitLabelBn(r.unit)} (মিনিমাম ${formatQtyDisplay(r.minQty, r.unit)})`,
                packQty: 1,
                sellingPrice: r.wholesalePrice,
              },
            ],
    });
  }
  return out;
}

/**
 * Matches one or more specific products mentioned inside a customer's wholesale message.
 */
function matchWholesaleEntries(
  message: string,
  candidates: ActiveWholesaleEntry[]
): ActiveWholesaleEntry[] {
  const norm = normalizeBanglaOrthography(message).trim();
  if (!norm || candidates.length === 0) return [];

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
    'বস্তা',
    'প্যাকেট',
    'লুজ',
    'জার',
    'kg',
    'tk',
    'wholesale',
    'paikari',
  ]);

  const keywordChecks: Array<{ msgRe: RegExp; nameRe: RegExp }> = [
    { msgRe: /(মুড়ি|মুরি)/, nameRe: /(মুড়ি|মুরি)/ },
    { msgRe: /(চিড়া|চিরা)/, nameRe: /(চিড়া|চিরা)/ },
    { msgRe: /খই/, nameRe: /খই/ },
    { msgRe: /ঘি/, nameRe: /ঘি/ },
    { msgRe: /সরিষা|তেল/, nameRe: /সরিষা|তেল/ },
    { msgRe: /চিনি/, nameRe: /চিনি/ },
    { msgRe: /আটা/, nameRe: /আটা/ },
    { msgRe: /ছাতু/, nameRe: /ছাতু/ },
    { msgRe: /কাউন/, nameRe: /কাউন/ },
    { msgRe: /গাঞ্জি/, nameRe: /গাঞ্জি/ },
    { msgRe: /টেপা|বোরো/, nameRe: /টেপা|বোরো/ },
  ];

  const scored: Array<{ c: ActiveWholesaleEntry; score: number }> = [];

  for (const c of candidates) {
    const pn = normalizeBanglaOrthography(c.name).trim();
    let score = 0;
    if (pn.length >= 3 && norm.includes(pn)) {
      score += 20;
    }

    const tokens = normalizeBanglaOrthography(`${c.name} ${c.subtitle}`)
      .split(/[\s\-_|/,()]+/)
      .filter((t) => t.length >= 2 && !stop.has(t));
    for (const t of tokens) {
      if (norm.includes(t)) score += t.length >= 3 ? 5 : 3;
    }
    for (const kc of keywordChecks) {
      if (kc.msgRe.test(norm) && kc.nameRe.test(c.name)) score += 6;
    }
    if (/আমন/.test(norm) && /আমন/.test(c.name) && /চাল/.test(norm) && /চাল/.test(c.name)) {
      score += 6;
    }

    if (score >= 5) {
      scored.push({ c, score });
    }
  }

  if (scored.length === 0) return [];
  scored.sort((a, b) => b.score - a.score);

  // If the customer asked a general list question with no strong specific match, keep single-or-multi smart
  const topScore = scored[0].score;
  const threshold = topScore >= 20 ? 6 : 6;
  const unique: ActiveWholesaleEntry[] = [];
  const seen = new Set<string>();
  for (const item of scored) {
    if (item.score < threshold && unique.length > 0) continue;
    if (seen.has(item.c.productId)) continue;
    seen.add(item.c.productId);
    unique.push(item.c);
    if (unique.length >= 6) break;
  }

  // Avoid matching unrelated rice varieties when only generic "চাল" was typed (score 5)
  // Already handled because score >= 6 is required for secondary matches and strong match is exact/keyword
  return unique.length > 0 ? unique : [scored[0].c];
}

function extractRequestedWholesaleLot(
  message: string
): { qty: number; kind: 'sack' | 'jar' | 'kg' | 'l' | 'pcs' } | null {
  const ascii = bnToAsciiDigits(message || '').toLowerCase();
  const m = ascii.match(
    /(\d+(?:\.\d+)?)\s*(বস্তা|জার|কার্টন|কেজি|kg|k\.?g\.?|লিটার|liter|ltr|l|পিস|pcs|pc)/i
  );
  if (!m) return null;
  const qty = Number(m[1]);
  if (!Number.isFinite(qty) || qty <= 0 || qty > 50000) return null;
  const u = m[2];
  if (/বস্তা/.test(u)) return { qty, kind: 'sack' };
  if (/জার/.test(u)) return { qty, kind: 'jar' };
  if (/^(লিটার|liter|ltr|l)$/.test(u)) return { qty, kind: 'l' };
  if (/^(পিস|pcs|pc|কার্টন)$/.test(u)) return { qty, kind: 'pcs' };
  return { qty, kind: 'kg' };
}

function formatPublicPackLine(pack: WholesalePackOption, isSinglePack: boolean): string {
  const icon = isSinglePack ? '📦' : '*';
  const perUnit =
    pack.packQty > 1
      ? ` (৳${formatNumberBn(Math.round((pack.sellingPrice / pack.packQty) * 100) / 100)}/${unitLabelBn(pack.unit)})`
      : '';
  return `${icon} ${pack.label} — ${formatBdtInt(pack.sellingPrice)}${perUnit}`;
}

function normalizeHotlinePhone(orderPhone?: string): { localPhone: string; waNum: string } {
  const cleanPhone = (orderPhone || '01855663845').replace(/[^\d+]/g, '') || '01855663845';
  const localPhone = cleanPhone.startsWith('880') ? `0${cleanPhone.slice(3)}` : cleanPhone;
  const waNum = localPhone.startsWith('01') ? `88${localPhone}` : cleanPhone;
  return { localPhone, waNum };
}

/**
 * Strict intent gate: ONLY returns true when the customer explicitly asks about
 * wholesale / bulk / dealer / sack / lot pricing.
 */
export function isExplicitWholesaleIntent(message: string): boolean {
  const text = String(message || '').trim().toLowerCase();
  if (!text) return false;
  return /(হোলসেল|হোল\s*সেল|পাইকারি|পাইকারী|পাইকার|পাইকারি\s*রেট|পাইকারি\s*দাম|রিসেলার|রিসেলিং|ডিলার|ডিস্ট্রিবিউটর|বাল্ক|বস্তা|মণ|কার্টন|ডজন|লট\s*দাম|লট\s*রেট|wholesale|whole\s*sale|paikari|paikar|bulk\s*order|dealer|distributor|dozen|carton|b2b|corporate\s*order)/i.test(
    text
  );
}

/**
 * Clean, polite notice appended to retail replies (NEVER reveals any wholesale price!).
 */
export function buildRetailWholesaleMentionNotice(orderPhone?: string): string {
  const { localPhone } = normalizeHotlinePhone(orderPhone);
  return `ℹ️ আমরা খুচরা ও পাইকারি—দুইভাবেই বিক্রি করি। পাইকারি রেট জানতে মেসেজ করুন “পাইকারি রেট জানতে চাই” অথবা সরাসরি কল করুন: ${localPhone}`;
}

function formatWholesaleEntryTierLines(entry: ActiveWholesaleEntry): string {
  const lines: string[] = [];
  const baseUnitRate = resolveWholesaleBaseUnitPrice(entry.rule);
  const allowLoose = entry.rule.allowLooseQty !== false;
  const baseUnit: MoqUnit = entry.packs[0]?.unit || entry.rule.unit || 'kg';

  const lotPacks = entry.packs.filter(
    (pk) =>
      pk.packType === 'loose_sack' ||
      pk.packType === 'sack' ||
      pk.packType === 'jar_loose'
  );
  const packetPacks = entry.packs.filter((pk) => pk.packType === 'packet');
  const otherPacks = entry.packs.filter(
    (pk) =>
      pk.packType !== 'loose_sack' &&
      pk.packType !== 'sack' &&
      pk.packType !== 'jar_loose' &&
      pk.packType !== 'packet'
  );

  // 1. Loose per-unit rate (if enabled)
  if (allowLoose && baseUnitRate > 0) {
    lines.push(
      `• লুজ: ${formatBdtInt(baseUnitRate)}/প্রতি ${unitLabelBn(baseUnit)}${entry.rule.minQty > 1 ? ` (ন্যূনতম ${formatNumberBn(entry.rule.minQty)} ${unitLabelBn(baseUnit)})` : ''}`
    );
  }

  // 2. Lot / Sack / Jar packs
  if (lotPacks.length > 0) {
    lines.push('• লট / বস্তা / জার:');
    for (const pk of lotPacks) {
      lines.push(`  - ${formatPublicPackLine(pk, false).replace(/^\*\s*/, '')}`);
    }
  }

  // 3. Packet packs
  if (packetPacks.length > 0) {
    lines.push('• প্যাকেট:');
    for (const pk of packetPacks) {
      lines.push(`  - ${formatPublicPackLine(pk, false).replace(/^\*\s*/, '')}`);
    }
  }

  // 4. Other unit packs (if any)
  for (const pk of otherPacks) {
    lines.push(`• ${formatPublicPackLine(pk, false).replace(/^\*\s*/, '')}`);
  }

  // Fallback if somehow none categorized
  if (lines.length === 0) {
    const isSingle = entry.packs.length === 1;
    for (const pk of entry.packs) {
      lines.push(formatPublicPackLine(pk, isSingle));
    }
  }

  return lines.join('\n');
}

function buildPublicContactFooter(shopName?: string, orderPhone?: string): string {
  const { localPhone, waNum } = normalizeHotlinePhone(orderPhone);
  const brand = (shopName || 'FONY BAZAR').trim().toUpperCase();
  return [
    '━━━━━━━━━━━━━━━━━━',
    '✨ পাইকারি ক্রেতাদের জন্য বিশেষ সুবিধা',
    '✅ আকর্ষণীয় পাইকারি মূল্য',
    '✅ লুজ, লট/বস্তা ও প্যাকেটজাত পণ্য',
    '✅ মানসম্মত পণ্য সরবরাহের প্রতিশ্রুতি',
    '━━━━━━━━━━━━━━━━━━',
    `📞 পাইকারি হটলাইন ও অর্ডার: ${localPhone}`,
    `💬 WhatsApp: https://wa.me/${waNum}`,
    '',
    `💜 ${brand}`,
    'স্বাদে দেশি, গুণে খাঁটি।',
  ].join('\n');
}

/**
 * Generates an instant, strictly PUBLIC Bengali wholesale reply from the Wholesale Tab config.
 * SECURITY: NEVER includes costPrice, profit, margin %, minProfitPrice, or retail prices.
 */
export function buildWholesaleCatalogReply(
  config: WholesaleConfig | undefined | null,
  products: Product[],
  opts?: { message?: string; shopName?: string; orderPhone?: string }
): string | null {
  if (!config || !config.enabled) return null;
  const entries = getActiveWholesaleEntries(config, products);
  if (entries.length === 0) return null;

  const activeCouriers = (config.couriers || []).filter((c) => c.enabled);
  const message = (opts?.message || '').trim();
  const isFullListIntent =
    !message || /(তালিকা|লিস্ট|list|সব\s*পণ্য|all\s*product|price\s*list|catalog|ক্যাটালগ)/i.test(message);
  const matchedList = !isFullListIntent ? matchWholesaleEntries(message, entries) : [];
  const reqLot = message ? extractRequestedWholesaleLot(message) : null;
  const cleanPhone = (opts?.orderPhone || '01855663845').replace(/[^\d+]/g, '') || '01855663845';
  const localPhone = cleanPhone.startsWith('880') ? `0${cleanPhone.slice(3)}` : cleanPhone;
  const waNum = localPhone.startsWith('01') ? `88${localPhone}` : cleanPhone;

  const buildCourierLines = (weightForCalc = 0) => {
    if (activeCouriers.length === 0) return '';
    const rows = activeCouriers.map((c) => {
      const rateStr =
        weightForCalc > 0 && c.chargeType === 'per_kg'
          ? `${formatBdtInt(computeWholesaleCourierCharge(c, weightForCalc))} (৳${formatNumberBn(c.perKgCharge)}/কেজি × ${formatNumberBn(weightForCalc)})`
          : formatCourierRateLabel(c);
      return `• ${c.label}: ${rateStr}${c.note ? ` — ${c.note}` : ''}`;
    });
    return `\n\n🚚 ডেলিভারি (পয়েন্ট ডেলিভারি — কুরিয়ার অফিস থেকে সংগ্রহ):\n${rows.join('\n')}`;
  };

  // Multi-product wholesale quote (when wholesaler asks about 2+ products at once)
  if (matchedList.length >= 2) {
    const blocks = matchedList.map((item) => {
      const stockTag = item.inStock ? '' : ' [স্টক শেষ]';
      const subLine = item.subtitle ? `\n${item.subtitle}` : '';
      const noteLine = item.rule.deliveryNote?.trim() ? `\nনোট: ${item.rule.deliveryNote.trim()}` : '';
      const packLines = formatWholesaleEntryTierLines(item);
      return `🔹 *${item.name}*${stockTag}${subLine}\n${packLines}${noteLine}`;
    });
    const combinedKg = matchedList.reduce(
      (sum, item) => sum + (item.packs[0]?.unit === 'kg' ? item.packs[0].packQty : 0),
      0
    );
    return [
      'পাইকারি পণ্যের দর (লুজ / লট / প্যাকেট আলাদাভাবে):',
      '',
      blocks.join('\n\n'),
      buildCourierLines(combinedKg).trimStart(),
      '',
      'একসাথে কোন পণ্য কতটুকু (লুজ কেজি / বস্তা / প্যাকেট) লাগবে জানালে মোট হিসাব ও কুরিয়ার চার্জ পাঠিয়ে দিচ্ছি।',
      `📞 পাইকারি হটলাইন: ${localPhone} | WhatsApp: https://wa.me/${waNum}`,
    ]
      .filter((s) => s !== undefined && s !== null && s !== '')
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  // Specific single product wholesale quote (ONLY public wholesale prices — NEVER retail!)
  if (matchedList.length === 1) {
    const matched = matchedList[0];
    const stockTag = matched.inStock ? '' : ' [স্টক শেষ]';
    const subLine = matched.subtitle ? `\n${matched.subtitle}` : '';
    const noteLine = matched.rule.deliveryNote?.trim()
      ? `\nনোট: ${matched.rule.deliveryNote.trim()}`
      : '';
    const packLines = formatWholesaleEntryTierLines(matched);

    let calcSection = '';
    let calcWeight = 0;
    if (reqLot && reqLot.qty > 0) {
      const wantsPacket = /(প্যাকেট|packet|pkt)/i.test(message);
      const wantsLoose = /(লুজ|loose|বস্তা)/i.test(message) && !wantsPacket;
      const chosenPack =
        (wantsPacket
          ? matched.packs.find((pk) => pk.packType === 'packet')
          : wantsLoose
            ? matched.packs.find((pk) => pk.packType === 'loose_sack' || pk.packType === 'jar_loose' || pk.packType === 'sack')
            : undefined) || matched.packs[0];

      if (reqLot.kind === 'sack' || reqLot.kind === 'jar') {
        const lotTotal = Math.round(reqLot.qty * chosenPack.sellingPrice);
        calcWeight = chosenPack.unit === 'kg' ? reqLot.qty * chosenPack.packQty : 0;
        calcSection = `\n\n🧮 আনুমানিক হিসাব (${formatNumberBn(reqLot.qty)} × ${chosenPack.label}):\n• পণ্যের মোট: ${formatBdtInt(lotTotal)}`;
      } else if (reqLot.kind === chosenPack.unit) {
        if (reqLot.qty + 1e-9 >= chosenPack.packQty && chosenPack.packQty > 0) {
          const unitRate = chosenPack.sellingPrice / chosenPack.packQty;
          const total = Math.round(reqLot.qty * unitRate);
          calcWeight = chosenPack.unit === 'kg' ? reqLot.qty : 0;
          calcSection = `\n\n🧮 আনুমানিক হিসাব (${formatQtyDisplay(reqLot.qty, chosenPack.unit)} — ${chosenPack.label} রেটে):\n• পণ্যের মোট: ${formatBdtInt(total)}`;
        } else {
          calcSection = `\n\nℹ️ পাইকারি দরে নিতে সর্বনিম্ন ${chosenPack.label} নিতে হবে (${formatBdtInt(chosenPack.sellingPrice)})।`;
        }
      }
    }

    return [
      `🔹 *${matched.name}*${stockTag}${subLine}`,
      packLines + noteLine + calcSection,
      buildCourierLines(calcWeight || (matched.packs[0].unit === 'kg' ? matched.packs[0].packQty : 0)).trimStart(),
      '',
      `📞 পাইকারি অর্ডার: ${localPhone} | WhatsApp: https://wa.me/${waNum}`,
    ]
      .filter((s) => s !== undefined && s !== null && s !== '')
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  // Full categorized wholesale catalog list (matching FONY BAZAR layout)
  const brandTitle = (opts?.shopName || 'FONY BAZAR').trim().toUpperCase();
  const grouped = new Map<string, ActiveWholesaleEntry[]>();
  for (const entry of entries) {
    const cat = entry.category || 'অন্যান্য পণ্য';
    if (!grouped.has(cat)) grouped.set(cat, []);
    grouped.get(cat)!.push(entry);
  }

  const categorySections: string[] = [];
  for (const [catName, list] of grouped.entries()) {
    const catIcon = /অন্যান্য/.test(catName) ? '🌿' : '🌾';
    const blocks = list.map((entry) => {
      const stockTag = entry.inStock ? '' : ' [স্টক শেষ]';
      const lines = [`🔹 ${entry.name}${stockTag}`];
      if (entry.subtitle) lines.push(entry.subtitle);
      lines.push(formatWholesaleEntryTierLines(entry));
      if (entry.rule.deliveryNote?.trim()) {
        lines.push(`(${entry.rule.deliveryNote.trim()})`);
      }
      return lines.join('\n');
    });
    categorySections.push(`${catIcon} ${catName}\n\n${blocks.join('\n\n')}`);
  }

  const headerLines = [
    brandTitle,
    '🌾 পাইকারি মূল্য তালিকা',
    '━━━━━━━━━━━━━━━━━━',
    '',
    'স্বাদে দেশি, গুণে খাঁটি।',
  ].join('\n');

  const body = categorySections.join('\n\n━━━━━━━━━━━━━━━━━━\n');
  const footer = buildPublicContactFooter(opts?.shopName, opts?.orderPhone);

  return [headerLines, '', body, '', footer].join('\n').trim();
}

/**
 * Compact verified PUBLIC wholesale context injected into AI prompt.
 * SECURITY: Physically strips/excludes ALL costPrice, profit, margin %, and minProfitPrice fields.
 */
export function buildWholesaleContextForAi(
  config: WholesaleConfig | undefined | null,
  products: Product[]
): string {
  const entries = getActiveWholesaleEntries(config, products);
  if (!config || entries.length === 0) return '';
  const rows = entries.map((e, i) => {
    const baseUnit = resolveWholesaleBaseUnitPrice(e.rule);
    const unitBn = unitLabelBn(e.packs[0]?.unit || e.rule.unit || 'kg');
    const loosePart =
      e.rule.allowLooseQty !== false && baseUnit > 0
        ? `লুজ = ৳${formatNumberBn(baseUnit)}/${unitBn}`
        : '';
    const lotsPart = e.packs
      .filter((pk) => pk.packType !== 'packet')
      .map((pk) => `${pk.label} = ${formatBdtInt(pk.sellingPrice)}`)
      .join(', ');
    const packetsPart = e.packs
      .filter((pk) => pk.packType === 'packet')
      .map((pk) => `${pk.label} = ${formatBdtInt(pk.sellingPrice)}`)
      .join(', ');
    const parts = [
      loosePart,
      lotsPart ? `লট/বস্তা: ${lotsPart}` : '',
      packetsPart ? `প্যাকেট: ${packetsPart}` : '',
    ].filter(Boolean);
    const sub = e.subtitle ? ` [${e.subtitle}]` : '';
    const note = e.rule.deliveryNote ? ` | নোট: ${e.rule.deliveryNote}` : '';
    return `${i + 1}. ${e.name}${sub} (${e.category}): ${parts.join(' | ')}${note}`;
  });
  const couriers = (config.couriers || [])
    .filter((c) => c.enabled)
    .map((c) => `${c.label}: ${formatCourierRateLabel(c)} (${c.note})`)
    .join(' | ');
  return `\n\n[পাইকারি / হোলসেল চূড়ান্ত বিক্রয় মূল্য তালিকা — কঠোর নিয়ম: শুধুমাত্র এই লুজ, লট/বস্তা ও প্যাকেট পাইকারি দামগুলো আলাদা করে বলুন। কোনো খুচরা/রিটেল দাম, কেনা দাম, উৎপাদন খরচ, লাভ, বা সর্বনিম্ন দামের কথা কখনো উল্লেখ করবেন না]:\n${rows.join('\n')}\nকুরিয়ার (সবগুলো পয়েন্ট ডেলিভারি — কুরিয়ার অফিস থেকে সংগ্রহ): ${couriers}\n${config.headerNote || ''}`;
}

interface FonyBazarWholesaleSeed {
  slug: string;
  matchKeywords: string[];
  productName: string;
  category: string;
  subtitle?: string;
  packs: Array<{
    id: string;
    label: string;
    packType: WholesalePackType;
    packQty: number;
    unit: MoqUnit;
    sellingPrice: number;
  }>;
}

const FONY_BAZAR_WHOLESALE_SEEDS: FonyBazarWholesaleSeed[] = [
  {
    slug: 'ws-fony-amon-lal-chal',
    matchKeywords: ['আমন', 'লাল চাল'],
    productName: 'আমন লাল চাল',
    category: 'চাল | RICE',
    subtitle: 'ফুল ফাইবার / হাফ ফাইবার',
    packs: [
      { id: 'pk-amon-50-sack', label: '৫০ কেজি বস্তা', packType: 'sack', packQty: 50, unit: 'kg', sellingPrice: 3000 },
    ],
  },
  {
    slug: 'ws-fony-ganjia-lal-chal',
    matchKeywords: ['গাঞ্জিয়া', 'গাঞ্জিয়া', 'চিকন লাল চাল'],
    productName: 'গাঞ্জিয়া চিকন লাল চাল',
    category: 'চাল | RICE',
    subtitle: 'ফুল ফাইবার / হাফ ফাইবার',
    packs: [
      { id: 'pk-ganjia-50-sack', label: '৫০ কেজি বস্তা', packType: 'sack', packQty: 50, unit: 'kg', sellingPrice: 4700 },
    ],
  },
  {
    slug: 'ws-fony-tepa-boro-chal',
    matchKeywords: ['টেপা', 'বোরো চাল'],
    productName: 'টেপা বোরো চাল',
    category: 'চাল | RICE',
    packs: [
      { id: 'pk-tepa-50-sack', label: '৫০ কেজি বস্তা', packType: 'sack', packQty: 50, unit: 'kg', sellingPrice: 3000 },
    ],
  },
  {
    slug: 'ws-fony-kauner-chal',
    matchKeywords: ['কাউন', 'কাউনের চাল'],
    productName: 'কাউনের চাল',
    category: 'চাল | RICE',
    packs: [
      { id: 'pk-kaun-25-loose', label: '২৫ কেজি লুজ বস্তা', packType: 'loose_sack', packQty: 25, unit: 'kg', sellingPrice: 3000 },
    ],
  },
  {
    slug: 'ws-fony-lal-muri',
    matchKeywords: ['লাল মুড়ি', 'লাল মুড়ি', 'মুড়ি'],
    productName: 'ফাইবারযুক্ত লাল মুড়ি',
    category: 'মুড়ি | চিড়া | খই',
    packs: [
      { id: 'pk-muri-30-loose', label: '৩০ কেজি লুজ বস্তা', packType: 'loose_sack', packQty: 30, unit: 'kg', sellingPrice: 3000 },
      { id: 'pk-muri-30-pkt', label: '৩০ কেজি (৫০০ গ্রাম প্যাকেট)', packType: 'packet', packQty: 30, unit: 'kg', sellingPrice: 3300 },
    ],
  },
  {
    slug: 'ws-fony-lal-chira',
    matchKeywords: ['লাল চিড়া', 'লাল চিড়া', 'চিড়া'],
    productName: 'আমন লাল চিড়া',
    category: 'মুড়ি | চিড়া | খই',
    packs: [
      { id: 'pk-chira-25-loose', label: '২৫ কেজি লুজ বস্তা', packType: 'loose_sack', packQty: 25, unit: 'kg', sellingPrice: 1625 },
      { id: 'pk-chira-25-pkt', label: '২৫ কেজি (১ কেজি প্যাকেট)', packType: 'packet', packQty: 25, unit: 'kg', sellingPrice: 1700 },
    ],
  },
  {
    slug: 'ws-fony-dhaner-khoi',
    matchKeywords: ['খই', 'ধানের খই'],
    productName: 'দেশি ধানের খই',
    category: 'মুড়ি | চিড়া | খই',
    packs: [
      { id: 'pk-khoi-10-pkt', label: '১০ কেজি (৫০০ গ্রাম প্যাকেট)', packType: 'packet', packQty: 10, unit: 'kg', sellingPrice: 1600 },
    ],
  },
  {
    slug: 'ws-fony-lal-ata',
    matchKeywords: ['লাল আটা', 'গমের', 'আটা'],
    productName: 'দেশি গমের ফাইবারযুক্ত লাল আটা',
    category: 'আটা | ছাতু',
    packs: [
      { id: 'pk-ata-25-loose', label: '২৫ কেজি লুজ বস্তা', packType: 'loose_sack', packQty: 25, unit: 'kg', sellingPrice: 1625 },
      { id: 'pk-ata-25-pkt', label: '২৫ কেজি (১ কেজি প্যাকেট)', packType: 'packet', packQty: 25, unit: 'kg', sellingPrice: 1700 },
    ],
  },
  {
    slug: 'ws-fony-jober-satu',
    matchKeywords: ['ছাতু', 'জবের ছাতু', 'যবের ছাতু'],
    productName: 'জবের ছাতু',
    category: 'আটা | ছাতু',
    packs: [
      { id: 'pk-satu-15-loose', label: '১৫ কেজি লুজ বস্তা', packType: 'loose_sack', packQty: 15, unit: 'kg', sellingPrice: 3300 },
      { id: 'pk-satu-15-pkt', label: '১৫ কেজি (১ কেজি প্যাকেট)', packType: 'packet', packQty: 15, unit: 'kg', sellingPrice: 3360 },
    ],
  },
  {
    slug: 'ws-fony-gawa-ghee',
    matchKeywords: ['গাওয়া ঘি', 'গাওয়া ঘি', 'ঘি'],
    productName: 'খাঁটি গাওয়া ঘি',
    category: 'অন্যান্য পণ্য',
    packs: [
      { id: 'pk-ghee-10-jar', label: '১০ কেজি জার (লুজ)', packType: 'jar_loose', packQty: 10, unit: 'kg', sellingPrice: 11000 },
    ],
  },
  {
    slug: 'ws-fony-sorisha-tel',
    matchKeywords: ['সরিষার তেল', 'সরিষা', 'তেল'],
    productName: 'ঘানিতে ভাঙানো খাঁটি সরিষার তেল',
    category: 'অন্যান্য পণ্য',
    packs: [
      { id: 'pk-oil-20-jar', label: '২০ লিটার জার (লুজ)', packType: 'jar_loose', packQty: 20, unit: 'l', sellingPrice: 4200 },
    ],
  },
  {
    slug: 'ws-fony-lal-chini',
    matchKeywords: ['লাল চিনি', 'চিনি'],
    productName: 'দেশীয় চিনিকলে উৎপাদিত মোটা দানার লাল চিনি',
    category: 'অন্যান্য পণ্য',
    packs: [
      { id: 'pk-sugar-50-loose', label: '৫০ কেজি লুজ বস্তা', packType: 'loose_sack', packQty: 50, unit: 'kg', sellingPrice: 6000 },
      { id: 'pk-sugar-50-pkt', label: '৫০ কেজি (১ কেজি প্যাকেট)', packType: 'packet', packQty: 50, unit: 'kg', sellingPrice: 6200 },
    ],
  },
];

/**
 * Builds the exact FONY BAZAR wholesale catalog (12 products, 17 loose/sack/packet/jar tiers).
 * Preserves any merchant-private costPrice / minProfitPrice / minProfitPercent already saved on matching entries.
 */
export function buildFonyBazarWholesalePreset(
  existingProducts: Product[],
  existingConfig?: WholesaleConfig | null
): WholesaleConfig {
  const base = normalizeWholesaleConfig(existingConfig);
  const existingById = new Map<string, WholesaleProductRule>();
  const existingByName = new Map<string, WholesaleProductRule>();
  for (const it of base.items) {
    existingById.set(it.productId, it);
    if (it.productName) existingByName.set(normalizeBanglaOrthography(it.productName), it);
  }

  const usedProductIds = new Set<string>();
  const seededItems: WholesaleProductRule[] = FONY_BAZAR_WHOLESALE_SEEDS.map((seed) => {
    const matchedProd = existingProducts.find((p) => {
      if (usedProductIds.has(p.id)) return false;
      const norm = normalizeBanglaOrthography(p.name);
      return seed.matchKeywords.every((kw) => norm.includes(normalizeBanglaOrthography(kw)));
    });
    const productId = matchedProd ? matchedProd.id : seed.slug;
    usedProductIds.add(productId);

    const prev =
      existingById.get(productId) ||
      existingById.get(seed.slug) ||
      existingByName.get(normalizeBanglaOrthography(seed.productName));

    const prevPackMap = new Map<string, WholesalePackOption>();
    for (const pk of prev?.packs || []) prevPackMap.set(pk.id, pk);

    const packs: WholesalePackOption[] = seed.packs.map((pk) => {
      const oldPk = prevPackMap.get(pk.id);
      return {
        ...pk,
        enabled: true,
        ...(oldPk?.costPrice ? { costPrice: oldPk.costPrice } : {}),
        ...(oldPk?.minProfitPrice ? { minProfitPrice: oldPk.minProfitPrice } : {}),
        ...(oldPk?.minProfitPercent !== undefined ? { minProfitPercent: oldPk.minProfitPercent } : {}),
      };
    });

    return {
      productId,
      productName: seed.productName,
      category: seed.category,
      ...(seed.subtitle ? { subtitle: seed.subtitle } : {}),
      enabled: true,
      wholesalePrice: packs[0].sellingPrice,
      minQty: packs[0].packQty,
      unit: packs[0].unit,
      deliveryNote: prev?.deliveryNote || '',
      packs,
    };
  });

  return {
    ...base,
    enabled: true,
    items: seededItems,
    updatedAt: new Date().toISOString(),
  };
}
