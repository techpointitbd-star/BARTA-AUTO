import type {
  InventoryConfig,
  Order,
  OrderItem,
  PointCourierCalcMode,
  Product,
  ProductCostHistoryEntry,
  ProfitLossConfig,
  ProfitLossCourierRules,
  ProfitLossDailyEntry,
  ProfitLossOrderOverride,
  WholesaleConfig,
} from '../types';
import { getEffectiveOrderItems, resolveOrderItemUnit, summarizeOrderWeight, type OrderUnitKind } from './contact';
import { isDateInFilter, type DateFilterState } from './dateFilter';
import { resolveOrderPaymentBreakdown } from './payment';

export const DEFAULT_MURI_KEYWORDS = 'মুড়ি,মুড়ি,muri,পuffed rice';

export const DEFAULT_PROFIT_LOSS_COURIER_RULES: ProfitLossCourierRules = {
  // Latest Steadfast Courier Bangladesh standard rates (2025–2026)
  homeInsideHalfKg: 65,
  homeInsideDhaka: 75,
  homeSubDhaka: 105,
  homeOutsideHalfKg: 115,
  homeOutsideDhaka: 135,
  homeExtraPerKg: 20,
  // Point Delivery: category per-kg rates (editable anytime)
  pointCalcMode: 'per_kg_category',
  pointGeneralPerKgRate: 5,
  pointMuriPerKgRate: 8,
  muriKeywords: DEFAULT_MURI_KEYWORDS,
  // Alternative fallback modes
  pointDiscountFlat: 15,
  pointDiscountPct: 20,
  pointFlatInside: 60,
  pointFlatOutside: 120,
  pointPerKgExtra: 0,
  packagingPerOrder: 0,
  codChargePercent: 1,
};

export const DEFAULT_PROFIT_LOSS_CONFIG: ProfitLossConfig = {
  courierRules: { ...DEFAULT_PROFIT_LOSS_COURIER_RULES },
  dailyEntries: {},
  orderOverrides: {},
  productCostOverrides: {},
  costHistory: {},
};

function clampNonNeg(val: unknown, fallback = 0, max = 50000000): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(max, Math.round(n * 100) / 100);
}

function clampOptionalNonNeg(val: unknown, max = 50000000): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.min(max, Math.round(n * 100) / 100);
}

function sanitizeCalcMode(val: unknown): PointCourierCalcMode {
  if (
    val === 'per_kg_category' ||
    val === 'discount_pct' ||
    val === 'flat' ||
    val === 'discount_flat'
  ) {
    return val;
  }
  return 'per_kg_category';
}

export function normalizeProfitLossConfig(raw: unknown): ProfitLossConfig {
  const src = raw && typeof raw === 'object' ? (raw as Partial<ProfitLossConfig>) : {};
  const r = src.courierRules && typeof src.courierRules === 'object' ? (src.courierRules as Partial<ProfitLossCourierRules>) : {};
  const d = DEFAULT_PROFIT_LOSS_COURIER_RULES;

  const muriKeywordsRaw =
    typeof r.muriKeywords === 'string' && r.muriKeywords.trim()
      ? r.muriKeywords.trim().slice(0, 200)
      : d.muriKeywords;

  const courierRules: ProfitLossCourierRules = {
    homeInsideHalfKg: Math.round(clampNonNeg(r.homeInsideHalfKg, d.homeInsideHalfKg, 50000)),
    homeInsideDhaka: Math.round(clampNonNeg(r.homeInsideDhaka, d.homeInsideDhaka, 50000)),
    homeSubDhaka: Math.round(clampNonNeg(r.homeSubDhaka, d.homeSubDhaka, 50000)),
    homeOutsideHalfKg: Math.round(clampNonNeg(r.homeOutsideHalfKg, d.homeOutsideHalfKg, 50000)),
    homeOutsideDhaka: Math.round(clampNonNeg(r.homeOutsideDhaka, d.homeOutsideDhaka, 50000)),
    homeExtraPerKg: Math.round(clampNonNeg(r.homeExtraPerKg, d.homeExtraPerKg, 5000)),
    pointCalcMode: sanitizeCalcMode(r.pointCalcMode),
    pointGeneralPerKgRate: clampNonNeg(r.pointGeneralPerKgRate, d.pointGeneralPerKgRate, 5000),
    pointMuriPerKgRate: clampNonNeg(r.pointMuriPerKgRate, d.pointMuriPerKgRate, 5000),
    muriKeywords: muriKeywordsRaw,
    pointDiscountFlat: Math.round(clampNonNeg(r.pointDiscountFlat, d.pointDiscountFlat, 50000)),
    pointDiscountPct: Math.min(95, clampNonNeg(r.pointDiscountPct, d.pointDiscountPct, 95)),
    pointFlatInside: Math.round(clampNonNeg(r.pointFlatInside, d.pointFlatInside, 50000)),
    pointFlatOutside: Math.round(clampNonNeg(r.pointFlatOutside, d.pointFlatOutside, 50000)),
    pointPerKgExtra: clampNonNeg(r.pointPerKgExtra, d.pointPerKgExtra, 5000),
    packagingPerOrder: Math.round(clampNonNeg(r.packagingPerOrder, d.packagingPerOrder, 50000)),
    codChargePercent: Math.min(20, clampNonNeg(r.codChargePercent, d.codChargePercent, 20)),
  };

  const dailyEntries: Record<string, ProfitLossDailyEntry> = {};
  if (src.dailyEntries && typeof src.dailyEntries === 'object') {
    const keys = Object.keys(src.dailyEntries).slice(-400);
    for (const k of keys) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
      const e = src.dailyEntries[k];
      if (!e || typeof e !== 'object') continue;
      const courierAdj = clampOptionalNonNeg(e.courierAdjustment);
      dailyEntries[k] = {
        date: k,
        fbAdCost: Math.round(clampNonNeg(e.fbAdCost, 0)),
        extraCost: Math.round(clampNonNeg(e.extraCost, 0)),
        ...(typeof e.extraNote === 'string' && e.extraNote.trim()
          ? { extraNote: e.extraNote.trim().slice(0, 160) }
          : {}),
        ...(courierAdj !== undefined ? { courierAdjustment: Math.round(courierAdj) } : {}),
      };
    }
  }

  const orderOverrides: Record<string, ProfitLossOrderOverride> = {};
  if (src.orderOverrides && typeof src.orderOverrides === 'object') {
    const keys = Object.keys(src.orderOverrides).slice(-1000);
    for (const oid of keys) {
      const o = src.orderOverrides[oid];
      if (!o || typeof o !== 'object') continue;
      const at = clampOptionalNonNeg(o.actualTotal);
      const cc = clampOptionalNonNeg(o.courierCost);
      const rc = clampOptionalNonNeg(o.returnCharge);
      const ec = clampOptionalNonNeg(o.extraCost);
      const adv = clampOptionalNonNeg(o.advanceAmount);
      const advRef = typeof o.advanceRefunded === 'boolean' ? o.advanceRefunded : undefined;
      const deliveryMode = o.deliveryMode === 'point' || o.deliveryMode === 'home' ? o.deliveryMode : undefined;
      const channel = o.channel === 'wholesale' || o.channel === 'retail' ? o.channel : undefined;
      if (
        at === undefined &&
        cc === undefined &&
        rc === undefined &&
        ec === undefined &&
        adv === undefined &&
        advRef === undefined &&
        !deliveryMode &&
        !channel
      ) {
        continue;
      }
      orderOverrides[String(oid).slice(0, 128)] = {
        orderId: String(oid).slice(0, 128),
        ...(at !== undefined ? { actualTotal: Math.round(at) } : {}),
        ...(cc !== undefined ? { courierCost: Math.round(cc) } : {}),
        ...(rc !== undefined ? { returnCharge: Math.round(rc) } : {}),
        ...(ec !== undefined ? { extraCost: Math.round(ec) } : {}),
        ...(adv !== undefined ? { advanceAmount: Math.round(adv) } : {}),
        ...(advRef !== undefined ? { advanceRefunded: advRef } : {}),
        ...(deliveryMode ? { deliveryMode } : {}),
        ...(channel ? { channel } : {}),
      };
    }
  }

  const productCostOverrides: Record<string, number> = {};
  if (src.productCostOverrides && typeof src.productCostOverrides === 'object') {
    const keys = Object.keys(src.productCostOverrides).slice(-500);
    for (const k of keys) {
      const val = clampOptionalNonNeg(src.productCostOverrides[k], 10000000);
      if (val !== undefined && val > 0) {
        productCostOverrides[String(k).slice(0, 160)] = val;
      }
    }
  }

  const costHistory: Record<string, ProductCostHistoryEntry[]> = {};
  if (src.costHistory && typeof src.costHistory === 'object') {
    const keys = Object.keys(src.costHistory).slice(-500);
    for (const k of keys) {
      const rawList = src.costHistory[k];
      if (!Array.isArray(rawList)) continue;
      const byDate = new Map<string, ProductCostHistoryEntry>();
      for (const item of rawList.slice(-120)) {
        if (!item || typeof item !== 'object') continue;
        const dt = typeof item.effectiveDate === 'string' ? item.effectiveDate.trim().slice(0, 10) : '';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) continue;
        const uc = clampOptionalNonNeg(item.unitCost, 10000000);
        if (uc === undefined || uc <= 0) continue;
        const note =
          typeof item.note === 'string' && item.note.trim()
            ? item.note.trim().slice(0, 120)
            : undefined;
        const updatedAt =
          typeof item.updatedAt === 'string' && item.updatedAt.trim()
            ? item.updatedAt.trim().slice(0, 60)
            : `${dt}T00:00:00.000Z`;
        const prevEntry = byDate.get(dt);
        if (!prevEntry || updatedAt >= prevEntry.updatedAt) {
          byDate.set(dt, {
            effectiveDate: dt,
            unitCost: Math.round(uc * 100) / 100,
            ...(note ? { note } : {}),
            updatedAt,
          });
        }
      }
      const sorted = Array.from(byDate.values()).sort((a, b) =>
        a.effectiveDate === b.effectiveDate
          ? a.updatedAt.localeCompare(b.updatedAt)
          : a.effectiveDate.localeCompare(b.effectiveDate)
      );
      if (sorted.length > 0) {
        costHistory[String(k).slice(0, 160)] = sorted;
      }
    }
  }

  return {
    courierRules,
    dailyEntries,
    orderOverrides,
    productCostOverrides,
    costHistory,
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt.slice(0, 60) : undefined,
  };
}

export function getDhakaDateKey(value: string | Date = new Date()): string {
  const ms = typeof value === 'string' ? Date.parse(value) : value.getTime();
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const BASELINE_COST_DATE = '2020-01-01';

/** Returns chronological universal cost history entries for a product. */
export function getUniversalCostHistory(
  costHistory: Record<string, ProductCostHistoryEntry[]> | undefined,
  keys: Array<string | undefined | null>
): ProductCostHistoryEntry[] {
  if (!costHistory) return [];
  for (const rawKey of keys) {
    if (!rawKey) continue;
    const list = costHistory[rawKey];
    if (Array.isArray(list) && list.length > 0) {
      return [...list].sort((a, b) =>
        a.effectiveDate === b.effectiveDate
          ? a.updatedAt.localeCompare(b.updatedAt)
          : a.effectiveDate.localeCompare(b.effectiveDate)
      );
    }
  }
  return [];
}

/**
 * Resolves the exact universal buying/production cost active on a specific Dhaka date (YYYY-MM-DD).
 * Picks the latest entry with effectiveDate <= targetDate so future updates NEVER alter past orders.
 */
export function getUniversalCostAtDate(
  config: Pick<ProfitLossConfig, 'costHistory' | 'productCostOverrides'> | null | undefined,
  productId: string | undefined | null,
  productName: string | undefined | null,
  targetDate?: string
): { unitCost: number; effectiveDate: string; matchedHistory: boolean } | null {
  if (!config) return null;
  const cleanName = normKey(productName || '');
  const lookupKeys = [productId || '', cleanName];
  const history = getUniversalCostHistory(config.costHistory, lookupKeys);
  if (history.length > 0) {
    const cleanTarget =
      targetDate && /^\d{4}-\d{2}-\d{2}$/.test(targetDate.slice(0, 10))
        ? targetDate.slice(0, 10)
        : getDhakaDateKey(new Date());
    let chosen: ProductCostHistoryEntry | null = null;
    for (const entry of history) {
      if (entry.effectiveDate <= cleanTarget) {
        chosen = entry;
      } else {
        break;
      }
    }
    if (chosen) {
      return {
        unitCost: chosen.unitCost,
        effectiveDate: chosen.effectiveDate,
        matchedHistory: true,
      };
    }
    // Order is strictly older than the earliest recorded entry -> lock to earliest recorded rate
    return {
      unitCost: history[0].unitCost,
      effectiveDate: history[0].effectiveDate,
      matchedHistory: true,
    };
  }
  for (const k of lookupKeys) {
    if (!k) continue;
    const ov = config.productCostOverrides?.[k];
    if (typeof ov === 'number' && ov > 0) {
      return { unitCost: ov, effectiveDate: '', matchedHistory: false };
    }
  }
  return null;
}

/**
 * Records a new universal buying/production cost starting on effectiveDate (YYYY-MM-DD).
 * Automatically preserves the previous rate as a baseline entry (2020-01-01) if no history
 * exists yet so historical orders before effectiveDate remain untouched!
 */
export function recordUniversalCostUpdate(
  rawConfig: ProfitLossConfig | null | undefined,
  input: {
    costKey: string;
    unitCost: number;
    effectiveDate?: string;
    baselineCost?: number;
    note?: string;
  }
): ProfitLossConfig {
  const config = normalizeProfitLossConfig(rawConfig);
  const key = String(input.costKey || '').trim().slice(0, 160);
  if (!key) return config;

  const cleanDate =
    input.effectiveDate && /^\d{4}-\d{2}-\d{2}$/.test(input.effectiveDate.trim().slice(0, 10))
      ? input.effectiveDate.trim().slice(0, 10)
      : getDhakaDateKey(new Date());
  const nextCost = Math.round(Math.max(0, Number(input.unitCost) || 0) * 100) / 100;
  const nowIso = new Date().toISOString();

  const nextOverrides = { ...config.productCostOverrides };
  const nextHistory: Record<string, ProductCostHistoryEntry[]> = { ...(config.costHistory || {}) };

  if (nextCost <= 0) {
    // Clearing cost removes active override (history stays intact if already recorded)
    delete nextOverrides[key];
    return {
      ...config,
      productCostOverrides: nextOverrides,
      costHistory: nextHistory,
      updatedAt: nowIso,
    };
  }

  const existing = [...(nextHistory[key] || [])].sort((a, b) =>
    a.effectiveDate.localeCompare(b.effectiveDate)
  );

  // Protect past orders automatically: seed prior known rate before today's change!
  if (existing.length === 0) {
    const prevRate =
      typeof input.baselineCost === 'number' && input.baselineCost > 0
        ? Math.round(input.baselineCost * 100) / 100
        : nextOverrides[key] && nextOverrides[key] > 0
          ? nextOverrides[key]
          : 0;
    if (prevRate > 0 && Math.abs(prevRate - nextCost) > 1e-6 && cleanDate > BASELINE_COST_DATE) {
      existing.push({
        effectiveDate: BASELINE_COST_DATE,
        unitCost: prevRate,
        note: 'পূর্বের রেট',
        updatedAt: '2020-01-01T00:00:00.000Z',
      });
    }
  }

  const sameDateIdx = existing.findIndex((e) => e.effectiveDate === cleanDate);
  const newEntry: ProductCostHistoryEntry = {
    effectiveDate: cleanDate,
    unitCost: nextCost,
    ...(input.note?.trim() ? { note: input.note.trim().slice(0, 120) } : {}),
    updatedAt: nowIso,
  };
  if (sameDateIdx >= 0) {
    existing[sameDateIdx] = newEntry;
  } else {
    existing.push(newEntry);
  }
  existing.sort((a, b) =>
    a.effectiveDate === b.effectiveDate
      ? a.updatedAt.localeCompare(b.updatedAt)
      : a.effectiveDate.localeCompare(b.effectiveDate)
  );

  nextHistory[key] = existing;

  // Keep productCostOverrides synced to the latest rate active today (or latest entry)
  const today = getDhakaDateKey(new Date());
  let latestActive = existing[existing.length - 1];
  for (const e of existing) {
    if (e.effectiveDate <= today) latestActive = e;
  }
  nextOverrides[key] = latestActive.unitCost;

  return {
    ...config,
    productCostOverrides: nextOverrides,
    costHistory: nextHistory,
    updatedAt: nowIso,
  };
}

/** Removes a single cost history entry (e.g. accidental date/typo) and re-syncs current override. */
export function removeUniversalCostHistoryEntry(
  rawConfig: ProfitLossConfig | null | undefined,
  costKey: string,
  effectiveDate: string
): ProfitLossConfig {
  const config = normalizeProfitLossConfig(rawConfig);
  const key = String(costKey || '').trim();
  const existing = config.costHistory?.[key];
  if (!existing || existing.length === 0) return config;

  const remaining = existing.filter((e) => e.effectiveDate !== effectiveDate);
  const nextHistory = { ...(config.costHistory || {}) };
  const nextOverrides = { ...config.productCostOverrides };

  if (remaining.length === 0) {
    delete nextHistory[key];
    delete nextOverrides[key];
  } else {
    nextHistory[key] = remaining;
    const today = getDhakaDateKey(new Date());
    let latestActive = remaining[remaining.length - 1];
    for (const e of remaining) {
      if (e.effectiveDate <= today) latestActive = e;
    }
    nextOverrides[key] = latestActive.unitCost;
  }

  return {
    ...config,
    productCostOverrides: nextOverrides,
    costHistory: nextHistory,
    updatedAt: new Date().toISOString(),
  };
}

export type SteadfastZone = 'inside_dhaka' | 'sub_dhaka' | 'outside_dhaka';

const SUB_DHAKA_RE =
  /সাভার|savar|গাজীপুর|gazipur|নারায়ণগঞ্জ|নারায়নগঞ্জ|narayanganj|কেরানীগঞ্জ|কেরানিগঞ্জ|keraniganj|টঙ্গী|টংগী|tongi|আশুলিয়া|আশুলিয়া|ashulia|ধামরাই|dhamrai|রূপগঞ্জ|rupganj|কালিয়াকৈর|kaliakair|মাওনা|mawna|শ্রীপুর|sreepur|জয়দেবপুর|joydebpur/i;

export function detectSteadfastZone(order: Pick<Order, 'deliveryArea' | 'address'>): SteadfastZone {
  const addr = String(order.address || '');
  if (addr && SUB_DHAKA_RE.test(addr)) return 'sub_dhaka';
  if (order.deliveryArea === 'inside_dhaka') return 'inside_dhaka';
  return 'outside_dhaka';
}

export function getSteadfastZoneLabelBn(zone: SteadfastZone): string {
  if (zone === 'inside_dhaka') return 'ঢাকা';
  if (zone === 'sub_dhaka') return 'সাব-ঢাকা';
  return 'বাইরে';
}

function toAsciiDigits(text: string): string {
  return text.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
}

export function isMuriProductName(name: string, keywordsCsv?: string): boolean {
  const norm = String(name || '').toLowerCase().replace(/\u09dc/g, 'ড়');
  const kws = String(keywordsCsv || DEFAULT_MURI_KEYWORDS)
    .split(',')
    .map((k) => k.trim().toLowerCase().replace(/\u09dc/g, 'ড়'))
    .filter(Boolean);
  return kws.some((kw) => norm.includes(kw));
}

function extractEmbeddedKgFromName(name: string): number {
  const ascii = toAsciiDigits(String(name || '').toLowerCase());
  const kgMatch = ascii.match(/(\d+(?:\.\d+)?)\s*(?:কেজি|কেজী|kgs?|kg)(?=$|[^a-z])/i);
  if (kgMatch) {
    const val = Number(kgMatch[1]);
    if (Number.isFinite(val) && val > 0 && val <= 500) return val;
  }
  const gmMatch = ascii.match(/(\d+(?:\.\d+)?)\s*(?:গ্রাম|grams?|gm|g)(?=$|[^a-z])/i);
  if (gmMatch) {
    const val = Number(gmMatch[1]);
    if (Number.isFinite(val) && val > 0 && val <= 50000) return Math.round((val / 1000) * 1000) / 1000;
  }
  return 0;
}

export function summarizeOrderWeightByCategory(
  items: OrderItem[],
  products: Product[],
  muriKeywords?: string
): { totalKg: number; generalKg: number; muriKg: number; hasMuri: boolean } {
  let generalKg = 0;
  let muriKg = 0;
  let hasMuri = false;

  for (const it of items) {
    const qty = Math.max(0, Number(it.quantity) || 0);
    if (qty <= 0) continue;
    const itemName = String(it.productName || '');
    const isMuri = isMuriProductName(itemName, muriKeywords);
    if (isMuri) hasMuri = true;

    const unit = resolveOrderItemUnit(it, products);
    const embedded = extractEmbeddedKgFromName(itemName);
    const isPackLike = /বস্তা|sack|প্যাকেট|packet|pack|জার|jar|ব্যাগ|bag|কার্টুন|carton|ড্রাম|drum|বক্স|box|বোতল|bottle/i.test(itemName);

    let itemKg = 0;
    if (embedded > 0 && (isPackLike || unit !== 'kg' || /\([^)]*(?:কেজি|কেজী|kg|গ্রাম|gm|gram|g)(?:[^a-z][^)]*)?\)/i.test(itemName))) {
      itemKg = embedded * qty;
    } else if (unit === 'kg') {
      itemKg = qty;
    } else if (embedded > 0) {
      itemKg = embedded * qty;
    } else if (unit === 'l') {
      itemKg = qty; // treat 1L ≈ 1kg for courier weight estimate
    }

    if (isMuri) muriKg += itemKg;
    else generalKg += itemKg;
  }

  generalKg = Math.round(generalKg * 1000) / 1000;
  muriKg = Math.round(muriKg * 1000) / 1000;
  const totalKg = Math.round((generalKg + muriKg) * 1000) / 1000;
  return { totalKg, generalKg, muriKg, hasMuri };
}

export function computeSteadfastHomeRate(
  zone: SteadfastZone,
  rules: ProfitLossCourierRules,
  weightKg = 0
): { cost: number; formulaText: string } {
  const effectiveWeight = weightKg > 0 ? weightKg : 1;
  const zoneLabel = getSteadfastZoneLabelBn(zone);

  if (effectiveWeight <= 0.5) {
    const halfCost =
      zone === 'inside_dhaka'
        ? rules.homeInsideHalfKg
        : zone === 'sub_dhaka'
          ? rules.homeSubDhaka
          : rules.homeOutsideHalfKg;
    return { cost: Math.round(halfCost), formulaText: `${zoneLabel} ≤০.৫ কেজি` };
  }

  const base1Kg =
    zone === 'inside_dhaka'
      ? rules.homeInsideDhaka
      : zone === 'sub_dhaka'
        ? rules.homeSubDhaka
        : rules.homeOutsideDhaka;

  if (effectiveWeight <= 1) {
    return {
      cost: Math.round(base1Kg),
      formulaText: weightKg > 0 ? `${zoneLabel} ≤১ কেজি` : `${zoneLabel} (১ কেজি বেস)`,
    };
  }

  const extraKg = Math.ceil(effectiveWeight - 1);
  const extraCost = extraKg * rules.homeExtraPerKg;
  return {
    cost: Math.round(base1Kg + extraCost),
    formulaText: `${zoneLabel} ৳${base1Kg}+${extraKg}×৳${rules.homeExtraPerKg}`,
  };
}

export function computePointCategoryRate(
  generalKg: number,
  muriKg: number,
  rules: ProfitLossCourierRules,
  hasMuriFallback = false
): { cost: number; formulaText: string } {
  const gRate = rules.pointGeneralPerKgRate;
  const mRate = rules.pointMuriPerKgRate;
  if (generalKg <= 0 && muriKg <= 0) {
    const fallbackCost = hasMuriFallback ? mRate : gRate;
    return {
      cost: Math.round(fallbackCost),
      formulaText: hasMuriFallback ? `মুড়ি ১ কেজি×৳${mRate}` : `১ কেজি×৳${gRate}`,
    };
  }
  const total = Math.round(generalKg * gRate + muriKg * mRate);
  const parts: string[] = [];
  if (muriKg > 0) parts.push(`মুড়ি ${Number(muriKg.toFixed(2))}×৳${mRate}`);
  if (generalKg > 0) parts.push(`অন্য ${Number(generalKg.toFixed(2))}×৳${gRate}`);
  return { cost: total, formulaText: parts.join(' + ') };
}

export function computePointRatePreview(
  area: 'inside_dhaka' | 'outside_dhaka',
  rules: ProfitLossCourierRules,
  weightKg = 0,
  muriKg = 0
): number {
  if (rules.pointCalcMode === 'per_kg_category') {
    return computePointCategoryRate(weightKg, muriKg, rules).cost;
  }
  const homeBase = area === 'inside_dhaka' ? rules.homeInsideDhaka : rules.homeOutsideDhaka;
  let base = homeBase;
  if (rules.pointCalcMode === 'discount_flat') {
    base = Math.max(0, homeBase - rules.pointDiscountFlat);
  } else if (rules.pointCalcMode === 'discount_pct') {
    base = Math.max(0, Math.round(homeBase * (1 - rules.pointDiscountPct / 100)));
  } else {
    base = area === 'inside_dhaka' ? rules.pointFlatInside : rules.pointFlatOutside;
  }
  const extraWeight = weightKg > 0 && rules.pointPerKgExtra > 0 ? Math.round(weightKg * rules.pointPerKgExtra) : 0;
  return Math.round(base + extraWeight);
}

export function computeCourierBreakdown(params: {
  order: Pick<Order, 'deliveryArea' | 'address'>;
  items: OrderItem[];
  products: Product[];
  rules: ProfitLossCourierRules;
  deliveryMode: 'home' | 'point';
}): {
  cost: number;
  zone: SteadfastZone;
  generalKg: number;
  muriKg: number;
  totalKg: number;
  formulaText: string;
} {
  const { order, items, products, rules, deliveryMode } = params;
  const zone = detectSteadfastZone(order);
  const cat = summarizeOrderWeightByCategory(items, products, rules.muriKeywords);

  if (deliveryMode === 'home') {
    const sf = computeSteadfastHomeRate(zone, rules, cat.totalKg);
    return {
      cost: sf.cost,
      zone,
      generalKg: cat.generalKg,
      muriKg: cat.muriKg,
      totalKg: cat.totalKg,
      formulaText: sf.formulaText,
    };
  }

  if (rules.pointCalcMode === 'per_kg_category') {
    const pt = computePointCategoryRate(cat.generalKg, cat.muriKg, rules, cat.hasMuri);
    return {
      cost: pt.cost,
      zone,
      generalKg: cat.generalKg,
      muriKg: cat.muriKg,
      totalKg: cat.totalKg,
      formulaText: pt.formulaText,
    };
  }

  const area: 'inside_dhaka' | 'outside_dhaka' = zone === 'inside_dhaka' ? 'inside_dhaka' : 'outside_dhaka';
  const ptCost = computePointRatePreview(area, rules, cat.totalKg, 0);
  const zoneLabel = getSteadfastZoneLabelBn(zone);
  return {
    cost: ptCost,
    zone,
    generalKg: cat.generalKg,
    muriKg: cat.muriKg,
    totalKg: cat.totalKg,
    formulaText:
      rules.pointCalcMode === 'discount_flat'
        ? `${zoneLabel} পয়েন্ট (-৳${rules.pointDiscountFlat})`
        : rules.pointCalcMode === 'discount_pct'
          ? `${zoneLabel} পয়েন্ট (-${rules.pointDiscountPct}%)`
          : `${zoneLabel} ফ্ল্যাট পয়েন্ট`,
  };
}

export function detectOrderDeliveryMode(
  order: Order,
  override?: ProfitLossOrderOverride
): 'home' | 'point' {
  if (override?.deliveryMode === 'point' || override?.deliveryMode === 'home') {
    return override.deliveryMode;
  }
  if (order.courierDeliveryType === 'point' || order.courierDeliveryType === 'home') {
    return order.courierDeliveryType;
  }
  if (/পয়েন্ট ডেলিভারি|পয়েন্ট ডেলিভারি|point delivery|hub pickup/i.test(String(order.courierStatus || ''))) {
    return 'point';
  }
  return 'home';
}

export function detectOrderChannel(
  order: Order,
  items: OrderItem[],
  weightKg: number,
  deliveryMode: 'home' | 'point',
  override?: ProfitLossOrderOverride
): 'retail' | 'wholesale' {
  if (override?.channel === 'wholesale' || override?.channel === 'retail') {
    return override.channel;
  }
  if (deliveryMode === 'point') return 'wholesale';
  const hay = `${order.orderCode || ''} ${order.notes || ''} ${order.customerProblem || ''}`;
  if (/(হোলসেল|পাইকারি|পাইকারী|wholesale|paikari|বস্তা|জার)/i.test(hay)) return 'wholesale';
  if (weightKg >= 20) return 'wholesale';
  if (items.some((it) => Number(it.quantity) >= 15)) return 'wholesale';
  return 'retail';
}

function normKey(s: string): string {
  return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export type CostSource = 'override' | 'order_purchase' | 'wholesale' | 'inventory' | 'unset';

export function resolveItemUnitCost(params: {
  item: OrderItem;
  channel: 'retail' | 'wholesale';
  products: Product[];
  wholesaleConfig?: WholesaleConfig | null;
  inventoryConfig?: InventoryConfig | null;
  costOverrides: Record<string, number>;
  costHistory?: Record<string, ProductCostHistoryEntry[]>;
  effectiveDate?: string;
}): { unitCost: number; source: CostSource; costKey: string } {
  const {
    item,
    channel,
    products,
    wholesaleConfig,
    inventoryConfig,
    costOverrides,
    costHistory,
    effectiveDate,
  } = params;
  const cleanName = normKey(item.productName);
  const prod =
    (item.productId ? products.find((p) => p.id === item.productId) : undefined) ||
    (cleanName
      ? products.find((p) => {
          const pn = normKey(p.name);
          return pn === cleanName || cleanName.includes(pn) || pn.includes(cleanName);
        })
      : undefined);

  const costKey = prod?.id || item.productId || cleanName || 'unknown';

  // 1. Date-effective universal cost history (guarantees past orders stay locked to their period's rate!)
  if (costHistory) {
    const histHit = getUniversalCostAtDate(
      { costHistory, productCostOverrides: {} },
      prod?.id || item.productId,
      item.productName,
      effectiveDate
    );
    if (histHit && histHit.unitCost > 0) {
      return { unitCost: histHit.unitCost, source: 'override', costKey };
    }
  }

  // 2. Direct P&L override fallback (merchant edited without history)
  if (prod?.id && costOverrides[prod.id] > 0) {
    return { unitCost: costOverrides[prod.id], source: 'override', costKey };
  }
  if (item.productId && costOverrides[item.productId] > 0) {
    return { unitCost: costOverrides[item.productId], source: 'override', costKey };
  }
  if (cleanName && costOverrides[cleanName] > 0) {
    return { unitCost: costOverrides[cleanName], source: 'override', costKey };
  }

  // Helper to lookup wholesale per-unit cost (costPrice / packQty)
  const findWholesaleCost = (): number => {
    if (!wholesaleConfig || !Array.isArray(wholesaleConfig.items)) return 0;
    const rule = wholesaleConfig.items.find(
      (r) =>
        (prod?.id && r.productId === prod.id) ||
        (item.productId && r.productId === item.productId) ||
        (r.productName && cleanName && (normKey(r.productName) === cleanName || cleanName.includes(normKey(r.productName)) || normKey(r.productName).includes(cleanName)))
    );
    if (!rule) return 0;
    if (Array.isArray(rule.packs) && rule.packs.length > 0) {
      const packsWithCost = rule.packs.filter((pk) => pk.costPrice && pk.costPrice > 0 && pk.packQty > 0);
      if (packsWithCost.length > 0) {
        const bestPack = packsWithCost[0];
        return Math.round((bestPack.costPrice! / bestPack.packQty) * 100) / 100;
      }
    }
    if (rule.costPrice && rule.costPrice > 0) {
      const divisor = rule.minQty > 0 ? rule.minQty : 1;
      return Math.round((rule.costPrice / divisor) * 100) / 100;
    }
    return 0;
  };

  // Helper to lookup inventory avgCostPrice
  const findInventoryCost = (): number => {
    if (!inventoryConfig || !Array.isArray(inventoryConfig.itemStates)) return 0;
    const st = inventoryConfig.itemStates.find(
      (s) => (prod?.id && s.productId === prod.id) || (item.productId && s.productId === item.productId)
    );
    return st && st.avgCostPrice > 0 ? st.avgCostPrice : 0;
  };

  if (channel === 'wholesale') {
    const wc = findWholesaleCost();
    if (wc > 0) return { unitCost: wc, source: 'wholesale', costKey };
    const ic = findInventoryCost();
    if (ic > 0) return { unitCost: ic, source: 'inventory', costKey };
  } else {
    const ic = findInventoryCost();
    if (ic > 0) return { unitCost: ic, source: 'inventory', costKey };
    const wc = findWholesaleCost();
    if (wc > 0) return { unitCost: wc, source: 'wholesale', costKey };
  }

  return { unitCost: 0, source: 'unset', costKey };
}

export type CourierLifecycle =
  | 'unbooked_pending'
  | 'unbooked_cancelled'
  | 'courier_in_transit'
  | 'courier_delivered'
  | 'courier_returned';

export type ProfitLossOrderScope = 'booked' | 'delivered_only';

export function classifyOrderCourierLifecycle(order: Order): CourierLifecycle {
  const cs = String(order.courierStatus || '').trim();
  const isBooked = Boolean(
    (order.consignmentId && String(order.consignmentId).trim()) ||
      (order.trackingCode && String(order.trackingCode).trim()) ||
      (order.courierName && String(order.courierName).trim()) ||
      order.status === 'shipped' ||
      order.status === 'delivered'
  );

  if (!isBooked) {
    return order.status === 'cancelled' ? 'unbooked_cancelled' : 'unbooked_pending';
  }

  const isPartialDelivered = /partial[_\s-]?delivered/i.test(cs);
  const csCancelled =
    /(?:^|[\s·,_-])(?:cancelled|canceled|return|returned)(?:$|[\s·,_-])|ক্যানসেল|ক্যান্সেল|রিটার্ন/i.test(
      cs
    );
  const csDelivered =
    /(?:^|[\s·,_-])(?:delivered|received)(?:$|[\s·,_-])|ডেলিভার্ড|রিসিভ/i.test(cs);

  if (order.status === 'cancelled' || (csCancelled && !isPartialDelivered)) {
    return 'courier_returned';
  }
  if (order.status === 'delivered' || csDelivered || isPartialDelivered) {
    return 'courier_delivered';
  }
  return 'courier_in_transit';
}

export interface ComputedOrderPnL {
  order: Order;
  dateKey: string;
  lifecycle: CourierLifecycle;
  isReturned: boolean;
  channel: 'retail' | 'wholesale';
  deliveryMode: 'home' | 'point';
  steadfastZone: SteadfastZone;
  courierFormula: string;
  generalKg: number;
  muriKg: number;
  weightKg: number;
  listSubtotal: number;
  deliveryCollected: number;
  discountAmount: number;
  priceAdjustment: number;
  productRevenue: number;
  revenue: number;
  revenueOverridden: boolean;
  /** True when an old order has totalAmount===0 despite having priced items (likely zeroed for courier COD) */
  isZeroCodSuspect: boolean;
  /** True invoice total before advance deduction */
  invoiceTotal: number;
  /** Advance/prepaid cash already collected outside courier COD */
  advanceAmount: number;
  advanceOverridden: boolean;
  advanceRefunded: boolean;
  /** Amount retained on a returned order (offsets courier loss) */
  advanceRetainedOnReturn: number;
  /** Exact amount courier collects (COD). Zero for full prepaid! */
  codAmount: number;
  isFullPrepaid: boolean;
  paymentType: import('../types').OrderPaymentType;
  paymentMethod: import('../types').OrderPaymentMethod;
  productCost: number;
  courierCost: number;
  courierOverridden: boolean;
  returnCharge: number;
  extraCost: number;
  extraOverridden: boolean;
  codCharge: number;
  grossProfit: number;
  netProfit: number;
  hasMissingCost: boolean;
  costFromOrderPurchase: boolean;
}

export interface ComputedDailyPnL {
  date: string;
  orderCount: number;
  deliveredCount: number;
  inTransitCount: number;
  returnedCount: number;
  retailCount: number;
  wholesaleCount: number;
  revenue: number;
  productRevenue: number;
  discountTotal: number;
  deliveryCollected: number;
  advanceReceived: number;
  codCollected: number;
  codInTransit: number;
  codCharge: number;
  returnCharge: number;
  cogs: number;
  autoCourierCost: number;
  courierCost: number;
  courierAdjusted: boolean;
  orderExtraCost: number;
  dailyExtraCost: number;
  dailyExtraNote: string;
  fbAdCost: number;
  totalExpenses: number;
  netProfit: number;
  marginPct: number;
}

export type ProfitTier = 'high' | 'good' | 'low' | 'loss' | 'unset';

export interface ComputedProductPnL {
  costKey: string;
  productId: string | null;
  productName: string;
  unit: OrderUnitKind;
  qtySold: number;
  orderCount: number;
  retailQty: number;
  wholesaleQty: number;
  channel: 'retail' | 'wholesale' | 'mixed';
  listRevenue: number;
  discountAllocated: number;
  revenue: number;
  avgSoldUnitPrice: number;
  cost: number;
  profit: number;
  marginPct: number | null;
  unitCost: number;
  costSource: CostSource;
  hasCost: boolean;
  tier: ProfitTier;
}

export interface ProfitLossReport {
  orderRows: ComputedOrderPnL[];
  dailyRows: ComputedDailyPnL[];
  productRows: ComputedProductPnL[];
  totals: {
    totalOrders: number;
    deliveredCount: number;
    inTransitCount: number;
    courierReturnedCount: number;
    excludedPendingCount: number;
    excludedCancelledCount: number;
    cancelledCount: number;
    returnLoss: number;
    retailOrders: number;
    wholesaleOrders: number;
    totalRevenue: number;
    totalProductRevenue: number;
    totalDeliveryCollected: number;
    totalDiscounts: number;
    totalNetCourierGap: number;
    totalAdvanceReceived: number;
    totalAdvanceRetainedOnReturn: number;
    totalAdvanceRefunded: number;
    totalCodCollected: number;
    totalCodInTransit: number;
    totalCodCharge: number;
    totalReturnCharge: number;
    totalCashIn: number;
    fullPrepaidCount: number;
    partialAdvanceCount: number;
    zeroCodSuspectCount: number;
    realizedRevenue: number;
    realizedNetProfit: number;
    inTransitExpectedProfit: number;
    breakevenOrders: number | null;
    totalCogs: number;
    totalCourierCost: number;
    totalExtraCost: number;
    totalFbAdCost: number;
    totalExpenses: number;
    grossProfit: number;
    netProfit: number;
    netMarginPct: number;
    roas: number | null;
    adCostPerOrder: number | null;
    missingCostOrderCount: number;
    /** Exact arithmetic reconciliation residual (should always be 0) */
    reconciliationGap: number;
  };
}

export function computeProfitLossReport(params: {
  orders: Order[];
  products: Product[];
  wholesaleConfig?: WholesaleConfig | null;
  inventoryConfig?: InventoryConfig | null;
  config: ProfitLossConfig;
  dateFilter: DateFilterState;
  scope?: ProfitLossOrderScope;
}): ProfitLossReport {
  const {
    orders,
    products,
    wholesaleConfig,
    inventoryConfig,
    config,
    dateFilter,
    scope = 'booked',
  } = params;
  const rules = config.courierRules;

  // Map per-order purchase records from Inventory (supports full-supplier & mixed supplier + own-stock orders!)
  const orderPurchaseRecordMap = new Map<string, import('../types').InventoryOrderPurchase>();
  for (const op of inventoryConfig?.orderPurchases || []) {
    if (op.orderId && op.source === 'supplier' && op.totalCost > 0) {
      orderPurchaseRecordMap.set(op.orderId, op);
    }
  }

  let deliveredCount = 0;
  let inTransitCount = 0;
  let courierReturnedCount = 0;
  let excludedPendingCount = 0;
  let excludedCancelledCount = 0;
  let returnLoss = 0;

  const orderRows: ComputedOrderPnL[] = [];
  const productAgg = new Map<string, ComputedProductPnL>();
  const dailyMap = new Map<string, ComputedDailyPnL>();

  const ensureDay = (dateKey: string): ComputedDailyPnL => {
    let row = dailyMap.get(dateKey);
    if (!row) {
      const entry = config.dailyEntries[dateKey];
      row = {
        date: dateKey,
        orderCount: 0,
        deliveredCount: 0,
        inTransitCount: 0,
        returnedCount: 0,
        retailCount: 0,
        wholesaleCount: 0,
        revenue: 0,
        productRevenue: 0,
        discountTotal: 0,
        deliveryCollected: 0,
        advanceReceived: 0,
        codCollected: 0,
        codInTransit: 0,
        codCharge: 0,
        returnCharge: 0,
        cogs: 0,
        autoCourierCost: 0,
        courierCost: 0,
        courierAdjusted: false,
        orderExtraCost: 0,
        dailyExtraCost: Math.round(entry?.extraCost || 0),
        dailyExtraNote: entry?.extraNote || '',
        fbAdCost: Math.round(entry?.fbAdCost || 0),
        totalExpenses: 0,
        netProfit: 0,
        marginPct: 0,
      };
      dailyMap.set(dateKey, row);
    }
    return row;
  };

  for (const order of orders) {
    if (!isDateInFilter(order.createdAt, dateFilter)) continue;

    const lifecycle = classifyOrderCourierLifecycle(order);
    if (lifecycle === 'unbooked_pending') {
      excludedPendingCount++;
      continue;
    }
    if (lifecycle === 'unbooked_cancelled') {
      excludedCancelledCount++;
      continue;
    }
    if (scope === 'delivered_only' && lifecycle === 'courier_in_transit') {
      excludedPendingCount++;
      continue;
    }

    const isReturned = lifecycle === 'courier_returned';
    if (lifecycle === 'courier_delivered') deliveredCount++;
    else if (lifecycle === 'courier_in_transit') inTransitCount++;
    else if (lifecycle === 'courier_returned') courierReturnedCount++;

    const dateKey = getDhakaDateKey(order.createdAt) || getDhakaDateKey(new Date());
    const override = config.orderOverrides[order.id];
    const items = getEffectiveOrderItems(order);
    const weightInfo = summarizeOrderWeight(items, products);
    const deliveryMode = detectOrderDeliveryMode(order, override);
    const channel = detectOrderChannel(order, items, weightInfo.totalKg, deliveryMode, override);

    // Exact line list amounts from the actual unit prices saved on this order
    const lineListRevs = items.map((it) => {
      const qty = Math.max(0.01, Number(it.quantity) || 1);
      return Math.round(Math.max(0, Number(it.unitPrice) || 0) * qty);
    });
    const listSubtotal = lineListRevs.reduce((s, v) => s + v, 0);
    const deliveryCharged = Math.round(Math.max(0, Number(order.deliveryCharge) || 0));
    const explicitDiscount = Math.round(Math.max(0, Number(order.discount) || 0));

    // True invoice total (accrual basis — NEVER corrupted by setting courier COD = 0!)
    const hasOrderTotal =
      order.totalAmount !== undefined &&
      order.totalAmount !== null &&
      Number.isFinite(Number(order.totalAmount)) &&
      Number(order.totalAmount) >= 0;
    const computedInvoiceFallback = Math.max(0, listSubtotal + deliveryCharged - explicitDiscount);
    const revenueOverridden = override?.actualTotal !== undefined;
    const rawOrderTotal = hasOrderTotal ? Math.round(Number(order.totalAmount)) : computedInvoiceFallback;
    const invoiceTotal = Math.max(
      0,
      Math.round(revenueOverridden ? override!.actualTotal! : rawOrderTotal)
    );

    // Detect legacy orders where merchant previously set totalAmount=0 just to send COD=0 to courier
    const isZeroCodSuspect =
      !isReturned &&
      !revenueOverridden &&
      invoiceTotal === 0 &&
      listSubtotal > 0 &&
      !(order.advanceAmount && order.advanceAmount > 0) &&
      order.paymentType !== 'full_prepaid';

    // Exact advance / COD payment breakdown (single source of truth)
    const advanceOverridden = override?.advanceAmount !== undefined;
    const payment = resolveOrderPaymentBreakdown({
      totalAmount: invoiceTotal,
      deliveryCharge: deliveryCharged,
      advanceAmount: advanceOverridden ? override!.advanceAmount : order.advanceAmount,
      paymentType: order.paymentType,
      paymentMethod: order.paymentMethod,
      codAmount: advanceOverridden ? undefined : order.codAmount,
    });
    const advanceRefunded = Boolean(override?.advanceRefunded);

    // On returned parcels after courier dispatch:
    // - Non-refundable advance (kept to cover courier) offsets courier loss!
    // - Refunded advance yields ৳0 revenue so full courier + return charge is counted as real loss.
    const advanceRetainedOnReturn =
      isReturned && !advanceRefunded ? payment.advanceAmount : 0;
    const revenue = isReturned ? advanceRetainedOnReturn : invoiceTotal;
    const deliveryCollected = isReturned
      ? Math.min(deliveryCharged, advanceRetainedOnReturn)
      : Math.min(deliveryCharged, revenue);
    const productRevenue = isReturned
      ? Math.max(0, advanceRetainedOnReturn - deliveryCollected)
      : Math.max(0, revenue - deliveryCollected);
    const priceAdjustment = isReturned ? 0 : productRevenue - listSubtotal;
    const discountAmount = isReturned ? 0 : Math.max(0, listSubtotal - productRevenue);

    // Courier expense is ALWAYS real once booked with courier (even if returned/cancelled after dispatch!)
    const courierCalc = computeCourierBreakdown({
      order,
      items,
      products,
      rules,
      deliveryMode,
    });
    const autoCourier = courierCalc.cost;
    const courierOverridden = override?.courierCost !== undefined;
    const courierCost = courierOverridden ? Math.round(override!.courierCost!) : autoCourier;
    const returnCharge =
      isReturned && override?.returnCharge !== undefined
        ? Math.round(override.returnCharge)
        : 0;

    // CA-accurate COD charge: applies ONLY on actual cash collected by courier (`codAmount`),
    // NEVER on prepaid/advance amounts and NEVER on returned orders!
    const codBaseForFee = isReturned ? 0 : payment.codAmount;
    const codCharge =
      rules.codChargePercent > 0 && codBaseForFee > 0
        ? Math.round(codBaseForFee * (rules.codChargePercent / 100))
        : 0;
    const extraOverridden = override?.extraCost !== undefined;
    const baseExtra = extraOverridden ? Math.round(override!.extraCost!) : rules.packagingPerOrder;
    const extraCost = Math.round(baseExtra + codCharge);

    let productCost = 0;
    let hasMissingCost = false;
    let costFromOrderPurchase = false;

    if (!isReturned) {
      // Allocate actual productRevenue across line items proportionally so Σ allocated === productRevenue exactly
      const allocatedLineRevs: number[] = [];
      if (items.length > 0) {
        let runningSum = 0;
        let largestIdx = 0;
        for (let i = 0; i < items.length; i++) {
          if (listSubtotal > 0) {
            const share = Math.round((lineListRevs[i] / listSubtotal) * productRevenue);
            allocatedLineRevs.push(share);
            runningSum += share;
            if (lineListRevs[i] > lineListRevs[largestIdx]) largestIdx = i;
          } else {
            const share = Math.round(productRevenue / items.length);
            allocatedLineRevs.push(share);
            runningSum += share;
          }
        }
        const diff = productRevenue - runningSum;
        if (diff !== 0) {
          allocatedLineRevs[largestIdx] = Math.max(0, allocatedLineRevs[largestIdx] + diff);
        }
      }

      const opRec = orderPurchaseRecordMap.get(order.id);
      const isMixedOp = Boolean(opRec && opRec.isMixedSource);
      const isFullSupplierOp = Boolean(opRec && !isMixedOp && opRec.totalCost > 0);
      if (isFullSupplierOp && opRec) {
        productCost = Math.round(opRec.totalCost);
        costFromOrderPurchase = true;
      }

      const allocatedPurchaseCosts: number[] = [];
      if (isFullSupplierOp && items.length > 0) {
        let costSum = 0;
        let largestIdx = 0;
        for (let i = 0; i < items.length; i++) {
          const share =
            listSubtotal > 0
              ? Math.round((lineListRevs[i] / listSubtotal) * productCost)
              : Math.round(productCost / items.length);
          allocatedPurchaseCosts.push(share);
          costSum += share;
          if (lineListRevs[i] > lineListRevs[largestIdx]) largestIdx = i;
        }
        const cDiff = productCost - costSum;
        if (cDiff !== 0) {
          allocatedPurchaseCosts[largestIdx] = Math.max(0, allocatedPurchaseCosts[largestIdx] + cDiff);
        }
      }

      const usedOpIndices = new Set<number>();
      const findMatchedOpItem = (it: OrderItem, idx: number) => {
        if (!opRec) return null;
        const cleanItName = normKey(it.productName);
        if (it.productId) {
          const foundIdx = opRec.items.findIndex(
            (opi, j) => !usedOpIndices.has(j) && opi.productId === it.productId
          );
          if (foundIdx >= 0) {
            usedOpIndices.add(foundIdx);
            return opRec.items[foundIdx];
          }
        }
        if (cleanItName) {
          const foundIdx = opRec.items.findIndex(
            (opi, j) => !usedOpIndices.has(j) && normKey(opi.productName) === cleanItName
          );
          if (foundIdx >= 0) {
            usedOpIndices.add(foundIdx);
            return opRec.items[foundIdx];
          }
        }
        if (idx < opRec.items.length && !usedOpIndices.has(idx)) {
          usedOpIndices.add(idx);
          return opRec.items[idx];
        }
        return null;
      };

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const qty = Math.max(0.01, Number(it.quantity) || 1);
        const lineListRev = lineListRevs[i];
        const actualLineRev = allocatedLineRevs[i] ?? lineListRev;
        const lineDiscount = Math.max(0, lineListRev - actualLineRev);
        const unit = resolveOrderItemUnit(it, products);
        const resolved = resolveItemUnitCost({
          item: it,
          channel,
          products,
          wholesaleConfig,
          inventoryConfig,
          costOverrides: config.productCostOverrides,
          costHistory: config.costHistory,
          effectiveDate: dateKey,
        });

        let lineCost = 0;
        if (isFullSupplierOp) {
          lineCost = allocatedPurchaseCosts[i] ?? 0;
        } else if (isMixedOp && opRec) {
          const matchedOp = findMatchedOpItem(it, i);
          const itemSrc = matchedOp?.source || opRec.source;
          if (matchedOp && itemSrc === 'supplier' && matchedOp.lineCost > 0) {
            lineCost = Math.round(matchedOp.lineCost);
            costFromOrderPurchase = true;
            productCost += lineCost;
          } else if (resolved.unitCost > 0) {
            lineCost = Math.round(resolved.unitCost * qty);
            productCost += lineCost;
          } else {
            hasMissingCost = true;
          }
        } else {
          lineCost = resolved.unitCost > 0 ? Math.round(resolved.unitCost * qty) : 0;
          if (resolved.unitCost > 0) {
            productCost += lineCost;
          } else {
            hasMissingCost = true;
          }
        }

        // Aggregate per product using ACTUAL sold revenue (excludes returned/cancelled parcels!)
        let agg = productAgg.get(resolved.costKey);
        if (!agg) {
          agg = {
            costKey: resolved.costKey,
            productId: it.productId || null,
            productName: it.productName || 'পণ্য',
            unit,
            qtySold: 0,
            orderCount: 0,
            retailQty: 0,
            wholesaleQty: 0,
            channel,
            listRevenue: 0,
            discountAllocated: 0,
            revenue: 0,
            avgSoldUnitPrice: 0,
            cost: 0,
            profit: 0,
            marginPct: null,
            unitCost: resolved.unitCost,
            costSource: costFromOrderPurchase ? 'order_purchase' : resolved.source,
            hasCost: false,
            tier: 'unset',
          };
          productAgg.set(resolved.costKey, agg);
        }
        agg.qtySold = Math.round((agg.qtySold + qty) * 1000) / 1000;
        agg.orderCount += 1;
        if (channel === 'wholesale') agg.wholesaleQty = Math.round((agg.wholesaleQty + qty) * 1000) / 1000;
        else agg.retailQty = Math.round((agg.retailQty + qty) * 1000) / 1000;
        agg.channel =
          agg.retailQty > 0 && agg.wholesaleQty > 0
            ? 'mixed'
            : agg.wholesaleQty > 0
              ? 'wholesale'
              : 'retail';
        agg.listRevenue += lineListRev;
        agg.discountAllocated += lineDiscount;
        agg.revenue += actualLineRev;
        agg.cost += lineCost;
        if (lineCost > 0) agg.hasCost = true;
        if (resolved.unitCost > 0) {
          agg.unitCost = resolved.unitCost;
          agg.costSource = resolved.source;
        }
      }
    }

    const grossProfit = Math.round(productRevenue - productCost);
    const netProfit = Math.round(revenue - productCost - courierCost - returnCharge - extraCost);
    if (isReturned && netProfit < 0) {
      returnLoss += Math.abs(netProfit);
    }

    orderRows.push({
      order,
      dateKey,
      lifecycle,
      isReturned,
      channel,
      deliveryMode,
      steadfastZone: courierCalc.zone,
      courierFormula: courierCalc.formulaText,
      generalKg: courierCalc.generalKg,
      muriKg: courierCalc.muriKg,
      weightKg: courierCalc.totalKg > 0 ? courierCalc.totalKg : weightInfo.totalKg,
      listSubtotal,
      deliveryCollected,
      discountAmount,
      priceAdjustment,
      productRevenue,
      revenue,
      revenueOverridden,
      isZeroCodSuspect,
      invoiceTotal,
      advanceAmount: payment.advanceAmount,
      advanceOverridden,
      advanceRefunded,
      advanceRetainedOnReturn,
      codAmount: isReturned ? 0 : payment.codAmount,
      isFullPrepaid: payment.isFullPrepaid,
      paymentType: payment.paymentType,
      paymentMethod: payment.paymentMethod,
      productCost: Math.round(productCost),
      courierCost,
      courierOverridden,
      returnCharge,
      extraCost,
      extraOverridden,
      codCharge,
      grossProfit,
      netProfit,
      hasMissingCost,
      costFromOrderPurchase,
    });

    const day = ensureDay(dateKey);
    day.orderCount += 1;
    if (lifecycle === 'courier_delivered') day.deliveredCount += 1;
    else if (lifecycle === 'courier_in_transit') day.inTransitCount += 1;
    else if (lifecycle === 'courier_returned') day.returnedCount += 1;
    if (channel === 'wholesale') day.wholesaleCount += 1;
    else day.retailCount += 1;
    day.revenue += revenue;
    day.productRevenue += productRevenue;
    day.discountTotal += discountAmount;
    day.deliveryCollected += deliveryCollected;
    if (!isReturned || !advanceRefunded) {
      day.advanceReceived += payment.advanceAmount;
    }
    if (lifecycle === 'courier_delivered') {
      day.codCollected += payment.codAmount;
    } else if (lifecycle === 'courier_in_transit') {
      day.codInTransit += payment.codAmount;
    }
    day.codCharge += codCharge;
    day.returnCharge += returnCharge;
    day.cogs += Math.round(productCost);
    day.autoCourierCost += courierCost;
    day.orderExtraCost += extraCost;
  }

  // Also include days in date range that have FB ad / extra cost entered even with 0 orders
  for (const [dateKey, entry] of Object.entries(config.dailyEntries)) {
    if (!isDateInFilter(`${dateKey}T12:00:00+06:00`, dateFilter)) continue;
    if ((entry.fbAdCost || 0) > 0 || (entry.extraCost || 0) > 0 || entry.courierAdjustment !== undefined) {
      ensureDay(dateKey);
    }
  }

  // Finalize daily rows
  const dailyRows = Array.from(dailyMap.values()).sort((a, b) => b.date.localeCompare(a.date));
  let totalRevenue = 0;
  let totalProductRevenue = 0;
  let totalDeliveryCollected = 0;
  let totalDiscounts = 0;
  let totalCogs = 0;
  let totalCourierCost = 0;
  let totalReturnCharge = 0;
  let totalCodCharge = 0;
  let totalAdvanceReceived = 0;
  let totalCodCollected = 0;
  let totalCodInTransit = 0;
  let totalExtraCost = 0;
  let totalFbAdCost = 0;
  let totalDailyOverhead = 0;
  let retailOrders = 0;
  let wholesaleOrders = 0;

  for (const day of dailyRows) {
    const entry = config.dailyEntries[day.date];
    if (entry?.courierAdjustment !== undefined && entry.courierAdjustment >= 0) {
      day.courierCost = Math.round(entry.courierAdjustment);
      day.courierAdjusted = true;
    } else {
      day.courierCost = Math.round(day.autoCourierCost);
      day.courierAdjusted = false;
    }
    day.totalExpenses = Math.round(
      day.cogs + day.courierCost + day.returnCharge + day.orderExtraCost + day.dailyExtraCost + day.fbAdCost
    );
    day.netProfit = Math.round(day.revenue - day.totalExpenses);
    day.marginPct = day.revenue > 0 ? Math.round((day.netProfit / day.revenue) * 1000) / 10 : 0;

    totalRevenue += day.revenue;
    totalProductRevenue += day.productRevenue;
    totalDeliveryCollected += day.deliveryCollected;
    totalDiscounts += day.discountTotal;
    totalAdvanceReceived += day.advanceReceived;
    totalCodCollected += day.codCollected;
    totalCodInTransit += day.codInTransit;
    totalCodCharge += day.codCharge;
    totalReturnCharge += day.returnCharge;
    totalCogs += day.cogs;
    totalCourierCost += day.courierCost;
    totalExtraCost += day.orderExtraCost + day.dailyExtraCost;
    totalDailyOverhead += day.dailyExtraCost;
    totalFbAdCost += day.fbAdCost;
    retailOrders += day.retailCount;
    wholesaleOrders += day.wholesaleCount;
  }

  // Finalize product rows with profit tiers based on ACTUAL sold revenue
  const productRows: ComputedProductPnL[] = Array.from(productAgg.values())
    .map((p) => {
      const avgSoldUnitPrice = p.qtySold > 0 ? Math.round((p.revenue / p.qtySold) * 100) / 100 : 0;
      if (!p.hasCost || p.cost <= 0) {
        return {
          ...p,
          avgSoldUnitPrice,
          profit: 0,
          marginPct: null,
          tier: 'unset' as ProfitTier,
        };
      }
      const profit = Math.round(p.revenue - p.cost);
      const marginPct = p.revenue > 0 ? Math.round((profit / p.revenue) * 1000) / 10 : 0;
      let tier: ProfitTier = 'good';
      if (profit < 0) tier = 'loss';
      else if (marginPct >= 25) tier = 'high';
      else if (marginPct >= 10) tier = 'good';
      else tier = 'low';
      return {
        ...p,
        avgSoldUnitPrice,
        profit,
        marginPct,
        tier,
      };
    })
    .sort((a, b) => {
      if (a.hasCost !== b.hasCost) return a.hasCost ? -1 : 1;
      return b.profit - a.profit;
    });

  const totalOrders = orderRows.length;
  const totalExpenses = Math.round(
    totalCogs + totalCourierCost + totalReturnCharge + totalExtraCost + totalFbAdCost
  );
  const totalNetCourierGap = Math.round(totalDeliveryCollected - totalCourierCost - totalReturnCharge);
  const grossProfit = Math.round(totalProductRevenue - totalCogs);
  const netProfit = Math.round(totalRevenue - totalExpenses);
  const netMarginPct = totalRevenue > 0 ? Math.round((netProfit / totalRevenue) * 1000) / 10 : 0;
  const roas = totalFbAdCost > 0 ? Math.round((totalRevenue / totalFbAdCost) * 100) / 100 : null;
  const adCostPerOrder = totalFbAdCost > 0 && totalOrders > 0 ? Math.round(totalFbAdCost / totalOrders) : null;
  const missingCostOrderCount = orderRows.filter((r) => r.hasMissingCost).length;

  // CA Cashflow & Realized vs Expected Reconciliation
  let totalAdvanceRetainedOnReturn = 0;
  let totalAdvanceRefunded = 0;
  let fullPrepaidCount = 0;
  let partialAdvanceCount = 0;
  let zeroCodSuspectCount = 0;
  let realizedRevenue = 0;
  let realizedContribution = 0;
  let inTransitExpectedProfit = 0;
  let activeContribSum = 0;
  let activeOrderCount = 0;

  for (const r of orderRows) {
    if (r.isZeroCodSuspect) zeroCodSuspectCount++;
    if (!r.isReturned && r.isFullPrepaid) fullPrepaidCount++;
    else if (!r.isReturned && r.advanceAmount > 0 && !r.isFullPrepaid) partialAdvanceCount++;
    if (r.isReturned) {
      if (r.advanceRefunded) totalAdvanceRefunded += r.advanceAmount;
      else totalAdvanceRetainedOnReturn += r.advanceAmount;
    }
    if (r.lifecycle === 'courier_in_transit') {
      inTransitExpectedProfit += r.netProfit;
    } else {
      realizedRevenue += r.revenue;
      realizedContribution += r.netProfit;
    }
    if (!r.isReturned) {
      activeContribSum += r.netProfit;
      activeOrderCount++;
    }
  }

  const fixedOverhead = Math.round(totalFbAdCost + totalDailyOverhead);
  const avgProfitPerActiveOrder =
    activeOrderCount > 0 ? activeContribSum / activeOrderCount : 0;
  const breakevenOrders =
    fixedOverhead > 0 && avgProfitPerActiveOrder > 0
      ? Math.ceil(fixedOverhead / avgProfitPerActiveOrder)
      : null;

  const courierAdjDelta = Math.round(
    dailyRows.reduce((s, d) => s + (d.courierCost - d.autoCourierCost), 0)
  );
  const realizedNetProfit = Math.round(realizedContribution - fixedOverhead - courierAdjDelta);
  const totalCashIn = Math.round(totalAdvanceReceived + totalCodCollected);
  const reconciliationGap = Math.round(
    totalRevenue - (totalAdvanceReceived + totalCodCollected + totalCodInTransit)
  );

  return {
    orderRows: orderRows.sort((a, b) => b.order.createdAt.localeCompare(a.order.createdAt)),
    dailyRows,
    productRows,
    totals: {
      totalOrders,
      deliveredCount,
      inTransitCount,
      courierReturnedCount,
      excludedPendingCount,
      excludedCancelledCount,
      cancelledCount: excludedCancelledCount + courierReturnedCount,
      returnLoss: Math.round(returnLoss),
      retailOrders,
      wholesaleOrders,
      totalRevenue,
      totalProductRevenue,
      totalDeliveryCollected,
      totalDiscounts,
      totalNetCourierGap,
      totalAdvanceReceived: Math.round(totalAdvanceReceived),
      totalAdvanceRetainedOnReturn: Math.round(totalAdvanceRetainedOnReturn),
      totalAdvanceRefunded: Math.round(totalAdvanceRefunded),
      totalCodCollected: Math.round(totalCodCollected),
      totalCodInTransit: Math.round(totalCodInTransit),
      totalCodCharge: Math.round(totalCodCharge),
      totalReturnCharge: Math.round(totalReturnCharge),
      totalCashIn,
      fullPrepaidCount,
      partialAdvanceCount,
      zeroCodSuspectCount,
      realizedRevenue: Math.round(realizedRevenue),
      realizedNetProfit,
      inTransitExpectedProfit: Math.round(inTransitExpectedProfit),
      breakevenOrders,
      totalCogs,
      totalCourierCost,
      totalExtraCost,
      totalFbAdCost,
      totalExpenses,
      grossProfit,
      netProfit,
      netMarginPct,
      roas,
      adCostPerOrder,
      missingCostOrderCount,
      reconciliationGap,
    },
  };
}
