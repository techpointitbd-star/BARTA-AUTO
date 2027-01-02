import type { Product, WholesaleConfig, WholesalePackOption } from '../types';
import { isProductFreeDelivery, isProductPackageMode } from './delivery';
import { parseProductMoqSpec, type MoqUnit } from './productPricing';
import { unitLabelBn } from './wholesale';

function digitsToEnglish(str: string): string {
  return String(str || '').replace(/[০-৯]/g, (d) =>
    String('০১২৩৪৫৬৭৮৯'.indexOf(d))
  );
}

export interface ProductPackageInfo {
  isPackage: boolean;
  includesDelivery: boolean;
  badgeText: string;
}

export interface ProductNameMismatch {
  productId: string;
  catalogName: string;
  wholesaleName: string;
}

export interface WholesaleCalcEntryLike {
  productId: string;
  name: string;
  category?: string;
  subtitle?: string;
  unit: MoqUnit;
  unitLabel: string;
  baseUnitPrice: number;
  allowLooseQty: boolean;
  packs: WholesalePackOption[];
}

export interface ParsedOrderLine {
  id: string;
  rawText: string;
  queryText: string;
  qty: number;
  rawUnit: 'kg' | 'g' | 'l' | 'ml' | 'pcs' | 'sack' | 'jar' | 'packet' | 'unknown';
  normalizedQty: number;
  unitLabel: string;
  matchedProductId: string | null;
  matchedName: string | null;
  matchedPackId: string | null;
  matchedPackLabel: string | null;
  isLoose?: boolean;
  confidence: number;
  unitPrice: number;
  lineTotal: number;
}

export interface ParsedOrderResult {
  matched: ParsedOrderLine[];
  unmatched: ParsedOrderLine[];
}

/**
 * Safely detects if a product is a fixed bundle/package rather than a per-kg rate item,
 * and whether delivery is already included in the package price.
 * Never mutates or deletes any product data.
 */
export function getProductPackageInfo(
  p?: Pick<Product, 'name' | 'variants' | 'shortDescription'> | null
): ProductPackageInfo {
  if (!p) return { isPackage: false, includesDelivery: false, badgeText: '' };
  const text = `${p.name || ''} ${p.variants || ''} ${p.shortDescription || ''}`;
  const lower = text.toLowerCase();
  const includesDelivery =
    isProductFreeDelivery(p) ||
    /(ডেলিভারি\s*সহ|ডেলিভারিসহ|with\s*delivery|delivery\s*included|free\s*del)/i.test(lower);
  const keywordPackage =
    /(প্যাকেজ|কম্বো|বান্ডেল|bundle|combo|package|ফ্যামিলি\s*প্যাক|হোম\s*প্যাক)/i.test(lower);
  const isPackage = isProductPackageMode(p) || keywordPackage;
  let badgeText = '';
  if (isPackage && includesDelivery) badgeText = 'প্যাকেজ · ডেলিভারি সহ';
  else if (isPackage) badgeText = 'প্যাকেজ';
  else if (includesDelivery) badgeText = 'ডেলিভারি সহ';
  return { isPackage, includesDelivery, badgeText };
}

/**
 * Finds products linked by productId whose Wholesale name drifted from Catalog's canonical name.
 */
export function auditProductNameMismatches(
  products: Product[],
  wholesaleConfig?: WholesaleConfig | null
): ProductNameMismatch[] {
  if (!wholesaleConfig || !Array.isArray(wholesaleConfig.items)) return [];
  const byId = new Map<string, Product>();
  for (const p of products) byId.set(p.id, p);

  const out: ProductNameMismatch[] = [];
  for (const rule of wholesaleConfig.items) {
    if (!rule.productId) continue;
    const prod = byId.get(rule.productId);
    if (!prod) continue;
    const catName = prod.name.trim();
    const wsName = (rule.productName || '').trim();
    if (catName && wsName && catName !== wsName) {
      out.push({
        productId: prod.id,
        catalogName: catName,
        wholesaleName: wsName,
      });
    }
  }
  return out;
}

/**
 * Finds wholesale rules that are NOT linked to any Catalog productId (kept completely safe,
 * never deleted — surfaced purely so the merchant can review or link them when ready).
 */
export function findUnlinkedWholesaleItems(
  products: Product[],
  wholesaleConfig?: WholesaleConfig | null
): Array<{ productId: string; name: string }> {
  if (!wholesaleConfig || !Array.isArray(wholesaleConfig.items)) return [];
  const ids = new Set(products.map((p) => p.id));
  const out: Array<{ productId: string; name: string }> = [];
  for (const rule of wholesaleConfig.items) {
    if (!rule.productId) continue;
    if (!ids.has(rule.productId)) {
      out.push({
        productId: rule.productId,
        name: (rule.productName || rule.productId).trim(),
      });
    }
  }
  return out;
}

// Common Banglish -> Bengali hints so typed paragraphs like "ata 5 kg, chal 10 kg" match cleanly
const BANGLISH_SYNONYMS: Array<[RegExp, string]> = [
  [/\b(atta|ata|aata)\b/gi, 'আটা'],
  [/\b(chal|chaal|rice)\b/gi, 'চাল'],
  [/\b(muri|moori|murhi)\b/gi, 'মুড়ি'],
  [/\b(chira|cheera)\b/gi, 'চিড়া'],
  [/\b(khoi|khoy)\b/gi, 'খই'],
  [/\b(chhatu|chatu|sattu|satu)\b/gi, 'ছাতু'],
  [/\b(tel|oil)\b/gi, 'তেল'],
  [/\b(sorisha|shorisha|mustard)\b/gi, 'সরিষা'],
  [/\b(gur|goor|jaggery)\b/gi, 'গুড়'],
  [/\b(khejur|date)\b/gi, 'খেজুর'],
  [/\b(ghee|ghi)\b/gi, 'ঘি'],
  [/\b(modhu|madhu|honey)\b/gi, 'মধু'],
  [/\b(dal|daal)\b/gi, 'ডাল'],
  [/\b(beson|besan)\b/gi, 'বেসন'],
  [/\b(holud|halud|turmeric)\b/gi, 'হলুদ'],
  [/\b(morich|chili|chilli)\b/gi, 'মরিচ'],
  [/\b(jira|jeera|cumin)\b/gi, 'জিরা'],
  [/\b(kaun|kaon|kawn)\b/gi, 'কাউন'],
  [/\b(amon|aman)\b/gi, 'আমন'],
  [/\b(lal|red)\b/gi, 'লাল'],
  [/\b(shada|sada|white)\b/gi, 'সাদা'],
  [/\b(chikon|chicon)\b/gi, 'চিকন'],
  [/\b(mota)\b/gi, 'মোট'],
];

function normalizeSearchText(s: string): string {
  let out = digitsToEnglish(s || '')
    .toLowerCase()
    .replace(/[.,;:!?()[\]{}"'`~*•—–\-|/+_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (const [re, bn] of BANGLISH_SYNONYMS) {
    out = out.replace(re, bn);
  }
  return out.replace(/\s+/g, ' ').trim();
}

function splitParagraphIntoLines(text: string): string[] {
  const cleaned = digitsToEnglish(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[;।|]+/g, '\n')
    .replace(/\s+(?:এবং|আর|ও|and)\s+/gi, '\n')
    .replace(/\s*\+\s*/g, '\n')
    // Split on commas that are NOT inside numbers like 1,500
    .replace(/,(?!\d{3}\b)/g, '\n');

  const rawLines = cleaned
    .split('\n')
    .map((l) => l.replace(/^(?:[•\-*]+|\d+[.)]+)\s*/, '').trim())
    .filter((l) => l.length >= 2);

  // Guard against ultra-long pasted WhatsApp chat lines like "আটা ৫ কেজি চাল ১০ কেজি লাল মুড়ি ২ কেজি"
  const expanded: string[] = [];
  for (const line of rawLines) {
    const unitHits = line.match(
      /(কেজি|গ্রাম|লিটার|মিলি|পিস|বস্তা|জার|প্যাকেট|kg|kgs|gm|gram|grams|g|l|ltr|liter|litre|ml|pcs|pc|piece|sack|bag|jar|pack|packet)\b/gi
    );
    if (unitHits && unitHits.length >= 2 && line.length > 18) {
      // Split right after each unit if followed by more product words
      const parts = line
        .split(
          /(?<=(?:কেজি|গ্রাম|লিটার|মিলি|পিস|বস্তা|জার|প্যাকেট|\bkg|\bkgs|\bgm|\bgram|\bgrams|\bltr|\bliter|\blitre|\bml|\bpcs|\bpc|\bpiece|\bsack|\bbag|\bjar|\bpack|\bpacket))\s+(?=[^\d])/i
        )
        .map((p) => p.trim())
        .filter((p) => p.length >= 2);
      if (parts.length >= 2) {
        expanded.push(...parts);
        continue;
      }
    }
    expanded.push(line);
  }
  return expanded;
}

function parseQtyAndUnit(line: string): {
  qty: number;
  rawUnit: ParsedOrderLine['rawUnit'];
  queryText: string;
} {
  let work = digitsToEnglish(line).trim();
  // Replace common Bengali fraction words
  work = work
    .replace(/\bআড়াই\b/g, '2.5')
    .replace(/\bদেড়\b/g, '1.5')
    .replace(/\bআধা\b/g, '0.5')
    .replace(/হাফ\s*কেজি/gi, '0.5 কেজি')
    .replace(/হাফ\s*লিটার/gi, '0.5 লিটার')
    .replace(/আড়াই/g, '2.5')
    .replace(/দেড়/g, '1.5')
    .replace(/আধা/g, '0.5');

  const unitMap: Array<{ re: RegExp; unit: ParsedOrderLine['rawUnit'] }> = [
    { re: /(?:কেজি|kg|kgs|kilo)/i, unit: 'kg' },
    { re: /(?:গ্রাম|gm|gram|grams|\bg\b)/i, unit: 'g' },
    { re: /(?:লিটার|ltr|liter|litre|\bl\b)/i, unit: 'l' },
    { re: /(?:মিলি|ml)/i, unit: 'ml' },
    { re: /(?:বস্তা|sack|bag|bosta)/i, unit: 'sack' },
    { re: /(?:জার|jar)/i, unit: 'jar' },
    { re: /(?:প্যাকেট|প্যাক|packet|pack)/i, unit: 'packet' },
    { re: /(?:পিস|টি|টা|pcs|pc|piece|pieces)/i, unit: 'pcs' },
  ];

  // Pattern: number immediately followed by optional space and unit (e.g. "5 kg", "১০ কেজি", "2 বস্তা")
  const qtyUnitRegex =
    /(\d+(?:\.\d+)?)\s*(কেজি|গ্রাম|লিটার|মিলি|বস্তা|জার|প্যাকেট|প্যাক|পিস|টি|টা|kgs?|kilo|grams?|gm|g|ltr|liters?|litres?|l|ml|sacks?|bags?|bosta|jars?|packets?|packs?|pcs|pc|pieces?)(?=\s|$|,|।)/i;

  const m = work.match(qtyUnitRegex);
  if (m) {
    const qty = Math.max(0.05, Number(m[1]) || 1);
    const unitToken = m[2];
    let rawUnit: ParsedOrderLine['rawUnit'] = 'unknown';
    for (const u of unitMap) {
      if (u.re.test(unitToken)) {
        rawUnit = u.unit;
        break;
      }
    }
    const queryText = `${work.slice(0, m.index)} ${work.slice((m.index || 0) + m[0].length)}`
      .replace(/(?:লাগবে|দিবেন|দিন|চাই|অর্ডার|নিব|নেব|হবে|কত|দাম|নিয়ে|করে|দাও|দেবেন)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { qty, rawUnit, queryText };
  }

  // Fallback: standalone number with no explicit unit (e.g. "আটা ৫", "2 কাউনের চাল")
  const numOnly = work.match(/(?:^|\s)(\d+(?:\.\d+)?)(?=\s|$)/);
  if (numOnly) {
    const qty = Math.max(0.05, Number(numOnly[1]) || 1);
    const idx = numOnly.index ?? 0;
    const queryText = `${work.slice(0, idx)} ${work.slice(idx + numOnly[0].length)}`
      .replace(/(?:লাগবে|দিবেন|দিন|চাই|অর্ডার|নিব|নেব|হবে|কত|দাম|নিয়ে|করে|দাও|দেবেন)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { qty, rawUnit: 'unknown', queryText };
  }

  // No number at all -> assume qty 1
  return {
    qty: 1,
    rawUnit: 'unknown',
    queryText: work
      .replace(/(?:লাগবে|দিবেন|দিন|চাই|অর্ডার|নিব|নেব|হবে|কত|দাম|নিয়ে|করে|দাও|দেবেন)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  };
}

function scoreNameMatch(query: string, candidateName: string, extraText = ''): number {
  const q = normalizeSearchText(query);
  const c = normalizeSearchText(candidateName);
  const ext = normalizeSearchText(extraText);
  if (!q || !c) return 0;

  if (q === c) return 100;
  if (c.includes(q) && q.length >= 2) {
    return 80 + Math.min(18, Math.round((q.length / c.length) * 18));
  }
  if (q.includes(c) && c.length >= 2) {
    return 76 + Math.min(18, Math.round((c.length / q.length) * 18));
  }

  const qTokens = q.split(' ').filter((t) => t.length >= 2);
  const cTokens = c.split(' ').filter((t) => t.length >= 2);
  const extTokens = ext.split(' ').filter((t) => t.length >= 2);
  if (qTokens.length === 0 || cTokens.length === 0) return 0;

  let hit = 0;
  let extHit = 0;
  for (const qt of qTokens) {
    if (cTokens.some((ct) => ct === qt || ct.includes(qt) || qt.includes(ct))) {
      hit += 1;
    } else if (extTokens.some((et) => et === qt || et.includes(qt))) {
      extHit += 0.5;
    }
  }
  if (hit === 0) return 0;
  const qRatio = (hit + extHit) / qTokens.length;
  const cRatio = hit / cTokens.length;
  return Math.round(qRatio * 55 + cRatio * 25);
}

/**
 * Parses a pasted paragraph/order message into matched & unmatched line items
 * for either Retail/Reseller (Catalog) or Wholesale mode.
 */
export function parseOrderParagraph(params: {
  text: string;
  mode: 'retail' | 'wholesale';
  products: Product[];
  wholesaleEntries: WholesaleCalcEntryLike[];
  defaultMinKg?: number;
}): ParsedOrderResult {
  const { text, mode, products, wholesaleEntries, defaultMinKg = 0 } = params;
  const lines = splitParagraphIntoLines(text);
  const matched: ParsedOrderLine[] = [];
  const unmatched: ParsedOrderLine[] = [];

  lines.forEach((rawLine, idx) => {
    const { qty, rawUnit, queryText } = parseQtyAndUnit(rawLine);
    const id = `parsed-${idx}-${Date.now()}`;
    if (!queryText) return;

    if (mode === 'wholesale') {
      let best: WholesaleCalcEntryLike | null = null;
      let bestScore = 0;
      for (const entry of wholesaleEntries) {
        const s = scoreNameMatch(queryText, entry.name, `${entry.subtitle || ''} ${entry.category || ''}`);
        if (s > bestScore) {
          bestScore = s;
          best = entry;
        }
      }
      if (!best || bestScore < 38) {
        unmatched.push({
          id,
          rawText: rawLine,
          queryText,
          qty,
          rawUnit,
          normalizedQty: qty,
          unitLabel: rawUnit === 'unknown' ? 'কেজি' : rawUnit,
          matchedProductId: null,
          matchedName: null,
          matchedPackId: null,
          matchedPackLabel: null,
          confidence: bestScore,
          unitPrice: 0,
          lineTotal: 0,
        });
        return;
      }

      // Normalize grams/ml to kg/l
      let normQty = qty;
      if (rawUnit === 'g' && best.unit === 'kg') normQty = Math.round((qty / 1000) * 1000) / 1000;
      if (rawUnit === 'ml' && best.unit === 'l') normQty = Math.round((qty / 1000) * 1000) / 1000;

      // Pick fixed sack/jar/pack when explicitly requested or when loose is disabled
      const wantsPack = rawUnit === 'sack' || rawUnit === 'jar' || rawUnit === 'packet' || !best.allowLooseQty;
      let chosenPack: WholesalePackOption | null = null;
      if (wantsPack && best.packs.length > 0) {
        if (rawUnit === 'jar') {
          chosenPack = best.packs.find((p) => p.packType === 'jar_loose') || best.packs[0];
        } else if (rawUnit === 'sack') {
          chosenPack =
            best.packs.find((p) => p.packType === 'sack' || p.packType === 'loose_sack') || best.packs[0];
        } else if (rawUnit === 'packet') {
          chosenPack = best.packs.find((p) => p.packType === 'packet') || best.packs[0];
        } else {
          chosenPack = best.packs[0];
        }
      } else if (!wantsPack && best.packs.length > 0) {
        // Exact pack size match (e.g. "50 kg" matches 50kg sack!)
        const exactPack = best.packs.find(
          (p) => p.unit === best.unit && Math.abs(p.packQty - normQty) < 0.001
        );
        if (exactPack && !best.allowLooseQty) {
          chosenPack = exactPack;
        }
      }

      if (chosenPack) {
        const packCount =
          rawUnit === 'sack' || rawUnit === 'jar' || rawUnit === 'packet'
            ? Math.max(1, Math.round(qty))
            : Math.max(1, Math.round(normQty / Math.max(0.5, chosenPack.packQty)));
        matched.push({
          id,
          rawText: rawLine,
          queryText,
          qty: packCount,
          rawUnit,
          normalizedQty: packCount,
          unitLabel: chosenPack.label,
          matchedProductId: best.productId,
          matchedName: best.name,
          matchedPackId: chosenPack.id,
          matchedPackLabel: chosenPack.label,
          isLoose: false,
          confidence: bestScore,
          unitPrice: chosenPack.sellingPrice,
          lineTotal: Math.round(packCount * chosenPack.sellingPrice),
        });
      } else {
        const uPrice = best.baseUnitPrice > 0 ? best.baseUnitPrice : 0;
        const cleanQty = Math.max(0.25, Math.round(normQty * 100) / 100);
        matched.push({
          id,
          rawText: rawLine,
          queryText,
          qty: cleanQty,
          rawUnit,
          normalizedQty: cleanQty,
          unitLabel: unitLabelBn(best.unit),
          matchedProductId: best.productId,
          matchedName: best.name,
          matchedPackId: `loose-${best.productId}`,
          matchedPackLabel: `লুজ / প্রতি ${unitLabelBn(best.unit)}`,
          isLoose: true,
          confidence: bestScore,
          unitPrice: uPrice,
          lineTotal: Math.round(cleanQty * uPrice),
        });
      }
      return;
    }

    // Retail / Reseller mode
    let bestProd: Product | null = null;
    let bestScore = 0;
    for (const p of products) {
      const s = scoreNameMatch(queryText, p.name, `${p.category || ''} ${p.sku || ''}`);
      if (s > bestScore) {
        bestScore = s;
        bestProd = p;
      }
    }
    if (!bestProd || bestScore < 38) {
      unmatched.push({
        id,
        rawText: rawLine,
        queryText,
        qty,
        rawUnit,
        normalizedQty: qty,
        unitLabel: rawUnit === 'unknown' ? 'কেজি' : rawUnit,
        matchedProductId: null,
        matchedName: null,
        matchedPackId: null,
        matchedPackLabel: null,
        confidence: bestScore,
        unitPrice: 0,
        lineTotal: 0,
      });
      return;
    }

    const spec = parseProductMoqSpec(bestProd, defaultMinKg);
    const pkg = getProductPackageInfo(bestProd);
    let normQty = qty;
    if (rawUnit === 'g' && spec.unit === 'kg') normQty = Math.round((qty / 1000) * 1000) / 1000;
    if (rawUnit === 'ml' && spec.unit === 'l') normQty = Math.round((qty / 1000) * 1000) / 1000;
    const cleanQty = Math.max(0.05, Math.round(normQty * 1000) / 1000);
    const unitPrice = pkg.isPackage ? Math.round(bestProd.price) : spec.unitPrice;
    matched.push({
      id,
      rawText: rawLine,
      queryText,
      qty: cleanQty,
      rawUnit,
      normalizedQty: cleanQty,
      unitLabel: pkg.isPackage ? 'প্যাকেজ' : spec.unitLabelBn,
      matchedProductId: bestProd.id,
      matchedName: bestProd.name,
      matchedPackId: null,
      matchedPackLabel: pkg.badgeText || null,
      confidence: bestScore,
      unitPrice,
      lineTotal: Math.round(cleanQty * unitPrice),
    });
  });

  return { matched, unmatched };
}
