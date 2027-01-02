import type {
  InventoryConfig,
  Product,
  ProfitLossConfig,
  WholesaleConfig,
} from '../types';
import { getDhakaDateKey, getUniversalCostAtDate } from './profitLoss';

export type CostConflictType =
  | 'wholesale_mismatch'
  | 'inventory_mismatch'
  | 'missing_universal_from_wholesale'
  | 'missing_universal_from_inventory';

export interface CostMismatchResult {
  hasConflict: boolean;
  diff: number;
  diffPercent: number;
  direction: 'higher' | 'lower' | 'same';
}

export interface CostAuditEntry {
  id: string;
  type: CostConflictType;
  severity: 'error' | 'warning';
  productId: string;
  productName: string;
  costKey: string;
  packId?: string;
  packLabel?: string;
  universalUnitCost: number;
  localUnitCost: number;
  localSourceLabel: string;
  diff: number;
  reasonBn: string;
  suggestionBn: string;
}

export interface CostAuditSummary {
  entries: CostAuditEntry[];
  mismatchCount: number;
  missingUniversalCount: number;
  wholesaleMismatchCount: number;
  inventoryMismatchCount: number;
  byProductId: Map<string, CostAuditEntry[]>;
}

const DEFAULT_MISMATCH_TOLERANCE_BDT = 0.5;
const DEFAULT_MISMATCH_TOLERANCE_PCT = 1;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function normName(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Checks if a local/stale per-unit buying cost conflicts with the universal
 * rate stored in Costing & Sourcing. Ignores tiny rounding differences (<= ৳0.50 and <= 1%).
 */
export function detectCostMismatch(params: {
  universalUnitCost: number;
  localUnitCost: number;
  toleranceBdt?: number;
  tolerancePct?: number;
}): CostMismatchResult {
  const u = Number(params.universalUnitCost) || 0;
  const l = Number(params.localUnitCost) || 0;
  if (u <= 0 || l <= 0) {
    return { hasConflict: false, diff: 0, diffPercent: 0, direction: 'same' };
  }
  const diff = round2(l - u);
  const absDiff = Math.abs(diff);
  const diffPercent = round2((absDiff / u) * 100);
  const tolBdt = params.toleranceBdt ?? DEFAULT_MISMATCH_TOLERANCE_BDT;
  const tolPct = params.tolerancePct ?? DEFAULT_MISMATCH_TOLERANCE_PCT;
  const hasConflict = absDiff > tolBdt && diffPercent > tolPct;
  return {
    hasConflict,
    diff,
    diffPercent,
    direction: diff > 0 ? 'higher' : diff < 0 ? 'lower' : 'same',
  };
}

/**
 * Resolves the single authoritative per-unit buying/production cost from Costing & Sourcing.
 */
export function resolveUniversalUnitCost(
  financeConfig: Pick<ProfitLossConfig, 'costHistory' | 'productCostOverrides'> | null | undefined,
  productId: string | null | undefined,
  productName: string | null | undefined,
  targetDate?: string
): { unitCost: number; effectiveDate: string; matchedHistory: boolean; hasUniversalCost: boolean } {
  const hit = getUniversalCostAtDate(financeConfig, productId, productName, targetDate);
  if (hit && hit.unitCost > 0) {
    return {
      unitCost: round2(hit.unitCost),
      effectiveDate: hit.effectiveDate || '',
      matchedHistory: Boolean(hit.matchedHistory),
      hasUniversalCost: true,
    };
  }
  return {
    unitCost: 0,
    effectiveDate: '',
    matchedHistory: false,
    hasUniversalCost: false,
  };
}

/**
 * Scans Wholesale & Inventory against Costing & Sourcing (single source of truth)
 * and returns a clean, actionable list of conflicting or duplicate rates.
 */
export function auditAllCostConflicts(params: {
  products: Product[];
  financeConfig: Pick<ProfitLossConfig, 'costHistory' | 'productCostOverrides'> | null | undefined;
  wholesaleConfig?: WholesaleConfig | null;
  inventoryConfig?: InventoryConfig | null;
  targetDate?: string;
}): CostAuditSummary {
  const { products, financeConfig, wholesaleConfig, inventoryConfig } = params;
  const todayKey = params.targetDate || getDhakaDateKey(new Date());

  const productById = new Map<string, Product>();
  const productByName = new Map<string, Product>();
  for (const p of products) {
    productById.set(p.id, p);
    const n = normName(p.name);
    if (n) productByName.set(n, p);
  }

  const entries: CostAuditEntry[] = [];
  const byProductId = new Map<string, CostAuditEntry[]>();

  const pushEntry = (entry: CostAuditEntry) => {
    entries.push(entry);
    const arr = byProductId.get(entry.productId) || [];
    arr.push(entry);
    byProductId.set(entry.productId, arr);
  };

  // 1. Check Wholesale packs & legacy rule costs
  if (wholesaleConfig && Array.isArray(wholesaleConfig.items)) {
    for (const rule of wholesaleConfig.items) {
      if (!rule.productId) continue;
      const matchedProd =
        productById.get(rule.productId) ||
        (rule.productName ? productByName.get(normName(rule.productName)) : undefined);
      const displayName = (rule.productName || matchedProd?.name || 'পণ্য').trim();
      const costKey = matchedProd?.id || rule.productId;
      const uni = resolveUniversalUnitCost(financeConfig, costKey, displayName, todayKey);

      const packs = Array.isArray(rule.packs) ? rule.packs : [];
      if (packs.length > 0) {
        for (const pk of packs) {
          if (pk.enabled === false) continue;
          const packCost = Number(pk.costPrice) || 0;
          const packQty = Number(pk.packQty) || 0;
          if (packCost <= 0 || packQty <= 0) continue;
          const localUnit = round2(packCost / packQty);

          if (uni.hasUniversalCost) {
            const cmp = detectCostMismatch({
              universalUnitCost: uni.unitCost,
              localUnitCost: localUnit,
            });
            if (cmp.hasConflict) {
              pushEntry({
                id: `ws-mis-${rule.productId}-${pk.id}`,
                type: 'wholesale_mismatch',
                severity: 'error',
                productId: costKey,
                productName: displayName,
                costKey,
                packId: pk.id,
                packLabel: pk.label,
                universalUnitCost: uni.unitCost,
                localUnitCost: localUnit,
                localSourceLabel: `হোলসেল (${pk.label})`,
                diff: cmp.diff,
                reasonBn: `কস্টিং ও সোর্সিংয়ে কেনামূল্য ৳${uni.unitCost}, কিন্তু হোলসেল “${pk.label}”-এ ৳${localUnit} বসানো আছে।`,
                suggestionBn:
                  'লাভ-ক্ষতি ও ক্যালকুলেটর ঠিক রাখতে এক রেট ব্যবহার করুন — কস্টিংয়ের রেট নিন অথবা নতুন রেট কস্টিংয়ে আপডেট করুন।',
              });
            }
          } else {
            pushEntry({
              id: `ws-only-${rule.productId}-${pk.id}`,
              type: 'missing_universal_from_wholesale',
              severity: 'warning',
              productId: costKey,
              productName: displayName,
              costKey,
              packId: pk.id,
              packLabel: pk.label,
              universalUnitCost: 0,
              localUnitCost: localUnit,
              localSourceLabel: `হোলসেল (${pk.label})`,
              diff: 0,
              reasonBn: `“${displayName}”-এর খরচ শুধু হোলসেলে (৳${localUnit}) আছে, কস্টিং ও সোর্সিংয়ে নেই।`,
              suggestionBn:
                'সব ট্যাবে অটো হিসাব পেতে এই রেটটি কস্টিং ও সোর্সিংয়ে পাঠিয়ে দিন।',
            });
          }
        }
      } else if (typeof rule.costPrice === 'number' && rule.costPrice > 0) {
        const divisor = rule.minQty > 1 ? rule.minQty : 1;
        const localUnit = round2(rule.costPrice / divisor);
        if (uni.hasUniversalCost) {
          const cmp = detectCostMismatch({
            universalUnitCost: uni.unitCost,
            localUnitCost: localUnit,
          });
          if (cmp.hasConflict) {
            pushEntry({
              id: `ws-leg-mis-${rule.productId}`,
              type: 'wholesale_mismatch',
              severity: 'error',
              productId: costKey,
              productName: displayName,
              costKey,
              universalUnitCost: uni.unitCost,
              localUnitCost: localUnit,
              localSourceLabel: 'হোলসেল',
              diff: cmp.diff,
              reasonBn: `কস্টিং ও সোর্সিংয়ে ৳${uni.unitCost}, কিন্তু হোলসেলে পুরনো রেট ৳${localUnit} রয়েছে।`,
              suggestionBn:
                'হিসাব নির্ভুল রাখতে কস্টিংয়ের রেট সিঙ্ক করুন অথবা নতুন রেট কস্টিংয়ে আপডেট করুন।',
            });
          }
        }
      }
    }
  }

  // 2. Check Inventory average cost vs Costing & Sourcing
  if (inventoryConfig && Array.isArray(inventoryConfig.itemStates)) {
    for (const st of inventoryConfig.itemStates) {
      if (!st.productId || !(st.avgCostPrice > 0)) continue;
      const prod = productById.get(st.productId);
      if (!prod) continue;
      const uni = resolveUniversalUnitCost(financeConfig, prod.id, prod.name, todayKey);
      const localUnit = round2(st.avgCostPrice);

      if (uni.hasUniversalCost) {
        const cmp = detectCostMismatch({
          universalUnitCost: uni.unitCost,
          localUnitCost: localUnit,
        });
        if (cmp.hasConflict) {
          pushEntry({
            id: `inv-mis-${prod.id}`,
            type: 'inventory_mismatch',
            severity: 'warning',
            productId: prod.id,
            productName: prod.name,
            costKey: prod.id,
            universalUnitCost: uni.unitCost,
            localUnitCost: localUnit,
            localSourceLabel: 'ইনভেন্টরি গড় কেনা',
            diff: cmp.diff,
            reasonBn: `কস্টিং ও সোর্সিংয়ে ৳${uni.unitCost}, কিন্তু স্টক/ইনভেন্টরি গড় কেনামূল্য ৳${localUnit}।`,
            suggestionBn:
              'সাপ্লায়ার কেনার দর বদলে থাকলে কস্টিং ও সোর্সিংয়ে নতুন তারিখসহ রেট আপডেট করে দিন।',
          });
        }
      } else {
        pushEntry({
          id: `inv-only-${prod.id}`,
          type: 'missing_universal_from_inventory',
          severity: 'warning',
          productId: prod.id,
          productName: prod.name,
          costKey: prod.id,
          universalUnitCost: 0,
          localUnitCost: localUnit,
          localSourceLabel: 'ইনভেন্টরি গড় কেনা',
          diff: 0,
          reasonBn: `“${prod.name}”-এর কেনামূল্য ইনভেন্টরিতে (৳${localUnit}) আছে, কিন্তু কস্টিং ও সোর্সিংয়ে নেই।`,
          suggestionBn:
            'সব হিসাব এক জায়গা থেকে চালাতে এই রেটটি কস্টিং ও সোর্সিংয়ে সেট করুন।',
        });
      }
    }
  }

  let mismatchCount = 0;
  let missingUniversalCount = 0;
  let wholesaleMismatchCount = 0;
  let inventoryMismatchCount = 0;
  for (const e of entries) {
    if (e.type === 'wholesale_mismatch') {
      mismatchCount++;
      wholesaleMismatchCount++;
    } else if (e.type === 'inventory_mismatch') {
      mismatchCount++;
      inventoryMismatchCount++;
    } else {
      missingUniversalCount++;
    }
  }

  return {
    entries,
    mismatchCount,
    missingUniversalCount,
    wholesaleMismatchCount,
    inventoryMismatchCount,
    byProductId,
  };
}
