import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Unsubscribe,
  type WriteBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AiProviderId,
  CustomerProfile,
  Escalation,
  Order,
  PhoneBridgeConfig,
  Platform,
  Product,
  QuickReplyRule,
  ReplyLog,
  StoreSettings,
  TeamMember,
  UserRole,
  WorkspaceStatus,
  WorkspaceSummary,
} from '../types';
import {
  resolveOrderPaymentBreakdown,
  sanitizePaymentMethod,
  sanitizePaymentType,
} from '../utils/payment';

export interface ShopSnapshot {
  products: Product[];
  settings: StoreSettings;
  orders: Order[];
  escalations: Escalation[];
  customers: CustomerProfile[];
  logs: ReplyLog[];
  phoneBridge: PhoneBridgeConfig;
  orderCounter: number;
  workspaces?: WorkspaceSummary[];
  teamMembers?: TeamMember[];
}

export interface FirestoreSyncResult {
  exists: boolean;
  snapshot: ShopSnapshot | null;
}

const MAX_SYNC_LOGS = 150;
const MAX_SYNC_CUSTOMERS = 500;
const MAX_SYNC_ORDERS = 1000;
const MAX_SYNC_ESCALATIONS = 300;
const MAX_SYNC_PRODUCTS = 200;
const MAX_SYNC_AUDIT_LOGS = 200;

export interface CloudSaveResult {
  ok: boolean;
  error?: string;
}

export function formatCloudSaveError(err: unknown): string {
  if (!err) return 'অজানা ক্লাউড ত্রুটি';
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (code === 'permission-denied' || /permission/i.test(msg)) {
    return 'ক্লাউড অনুমতি নেই — অনুগ্রহ করে মালিকের Google অ্যাকাউন্ট দিয়ে লগইন করুন।';
  }
  if (code === 'unavailable' || /network|offline|fetch/i.test(msg)) {
    return 'ইন্টারনেট বা ক্লাউড সংযোগ পাওয়া যায়নি।';
  }
  if (code === 'resource-exhausted' || /quota|limit/i.test(msg)) {
    return 'ক্লাউড সীমা সাময়িকভাবে শেষ — একটু পরে আবার চেষ্টা করুন।';
  }
  if (code === 'invalid-argument' || /invalid/i.test(msg)) {
    return 'ডেটার ফরম্যাট ক্লাউডে গ্রহণ করা যায়নি।';
  }
  return msg.slice(0, 140) || 'ক্লাউডে সেভ করা যায়নি।';
}

function trimStr(val: unknown, maxLen: number): string {
  return String(val ?? '').slice(0, maxLen);
}

function nonNeg(val: unknown, max?: number): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return max !== undefined ? Math.min(max, n) : n;
}

export function safeDocId(raw: string): string {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (cleaned.length >= 1 && cleaned.length <= 128 && cleaned === raw) {
    return cleaned;
  }
  // Deterministic FNV-1a 64-bit style hex hash for keys containing Bengali / special chars
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const s = String(raw || 'item');
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `k-${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function safePlatform(val: unknown): Platform {
  if (val === 'whatsapp' || val === 'messenger' || val === 'notification') return val;
  return 'notification';
}

function safeReplyTone(val: unknown): StoreSettings['replyTone'] {
  if (val === 'friendly' || val === 'formal' || val === 'concise') return val;
  return 'friendly';
}

function safeOrderSource(val: unknown): Order['source'] {
  if (val === 'simulator' || val === 'phone_notification' || val === 'manual') return val;
  return 'phone_notification';
}

function safeOrderStatus(val: unknown): Order['status'] {
  if (
    val === 'pending' ||
    val === 'confirmed' ||
    val === 'shipped' ||
    val === 'delivered' ||
    val === 'cancelled'
  ) {
    return val;
  }
  return 'pending';
}

function safeEscalationSource(val: unknown): Escalation['source'] {
  if (val === 'simulator' || val === 'phone_notification' || val === 'meta_webhook') return val;
  return 'phone_notification';
}

function safeEscalationStatus(val: unknown): Escalation['status'] {
  if (val === 'open' || val === 'contacted' || val === 'resolved') return val;
  return 'open';
}

function safeEscalationCategory(val: unknown): Escalation['category'] {
  if (val === 'discount' || val === 'wholesale' || val === 'both' || val === 'cancel_request') {
    return val;
  }
  return 'discount';
}

const VALID_AI_PROVIDERS: AiProviderId[] = ['gemini', 'openrouter', 'groq', 'openai', 'deepseek'];

function safeLogStatus(val: unknown): ReplyLog['status'] {
  if (val === 'simulated' || val === 'sent' || val === 'logged' || val === 'failed') return val;
  return 'sent';
}

function sanitizePhoneBridge(pb: PhoneBridgeConfig): Record<string, unknown> {
  const out: Record<string, unknown> = {
    enabled: Boolean(pb.enabled),
    pairingToken: trimStr(pb.pairingToken, 128),
    ignoreGroups: Boolean(pb.ignoreGroups),
    cooldownSeconds: Math.round(nonNeg(pb.cooldownSeconds, 300)),
    allowWhatsapp: false,
    allowWhatsappBusiness: Boolean(pb.allowWhatsappBusiness),
    allowMessenger: false,
    allowMetaBusiness: pb.allowMetaBusiness !== false,
    allowedPages: trimStr(pb.allowedPages, 1000),
    ignoredContacts: trimStr(pb.ignoredContacts, 1000),
  };
  if (pb.lastPingAt) out.lastPingAt = trimStr(pb.lastPingAt, 60);
  if (pb.lastSender) out.lastSender = trimStr(pb.lastSender, 120);
  if (pb.lastApp) out.lastApp = trimStr(pb.lastApp, 120);
  if (pb.updatedAt) out.updatedAt = trimStr(pb.updatedAt, 60);
  return out;
}

function safeWorkspaceStatus(val: unknown, active: boolean): WorkspaceStatus {
  if (val === 'active' || val === 'paused' || val === 'suspended') return val;
  return active ? 'active' : 'paused';
}

function sanitizeWorkspaces(list: WorkspaceSummary[] | undefined): Record<string, unknown>[] {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 100).map((w) => {
    const active = Boolean(w.active);
    const out: Record<string, unknown> = {
      id: trimStr(w.id, 64),
      name: trimStr(w.name || 'নতুন শপ', 80),
      ownerEmail: trimStr(w.ownerEmail, 120),
      createdAt: trimStr(w.createdAt || new Date().toISOString(), 60),
      active,
      phone: trimStr(w.phone, 30),
      planName: trimStr(w.planName || 'মাসিক প্রো', 40),
      monthlyFee: Math.round(nonNeg(w.monthlyFee)),
      balanceDue: Math.round(nonNeg(w.balanceDue)),
      totalPaid: Math.round(nonNeg(w.totalPaid)),
      expiresAt: trimStr(w.expiresAt, 20),
      reminderDaysBefore: Math.min(60, Math.round(nonNeg(w.reminderDaysBefore ?? 7))),
      autoSuspendOnExpiry: w.autoSuspendOnExpiry !== false,
      status: safeWorkspaceStatus(w.status, active),
      notes: trimStr(w.notes, 400),
      updatedAt: trimStr(w.updatedAt || new Date().toISOString(), 60),
    };
    if (w.lastPaymentAt) out.lastPaymentAt = trimStr(w.lastPaymentAt, 60);
    if (w.lastPaymentNote) out.lastPaymentNote = trimStr(w.lastPaymentNote, 160);
    if (w.lastReminderSentAt) out.lastReminderSentAt = trimStr(w.lastReminderSentAt, 60);
    if (typeof w.accessToken === 'string' && /^shop_[a-fA-F0-9]{24,96}$/.test(w.accessToken)) {
      out.accessToken = w.accessToken;
    }
    return out;
  });
}

function safeTeamRole(val: unknown): UserRole {
  if (val === 'owner' || val === 'admin' || val === 'moderator' || val === 'staff') return val;
  return 'moderator';
}

function sanitizeTeamMembers(list: TeamMember[] | undefined): Record<string, unknown>[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((m) => m && typeof m.email === 'string' && m.email.trim())
    .slice(0, 100)
    .map((m) => ({
      email: trimStr(m.email.trim().toLowerCase(), 120),
      displayName: trimStr(m.displayName || m.email.split('@')[0], 80),
      role: safeTeamRole(m.role),
      active: m.active !== false,
      addedBy: trimStr(m.addedBy || '', 120),
      createdAt: trimStr(m.createdAt || '2025-01-01T00:00:00.000Z', 60),
    }));
}

function sanitizeShopDoc(
  ownerId: string,
  snap: ShopSnapshot,
  isCreate: boolean
): Record<string, unknown> {
  const s = snap.settings;
  const docData: Record<string, unknown> = {
    ownerId,
    shopName: trimStr(s.shopName || 'বার্তা অটো শপ', 120),
    deliveryInsideDhaka: nonNeg(s.deliveryInsideDhaka, 10000),
    deliveryOutsideDhaka: nonNeg(s.deliveryOutsideDhaka, 10000),
    deliveryTime: trimStr(s.deliveryTime, 200),
    paymentMethods: trimStr(s.paymentMethods, 300),
    orderPhone: trimStr(s.orderPhone, 40),
    replyTone: safeReplyTone(s.replyTone),
    fallbackInstruction: trimStr(s.fallbackInstruction, 1500),
    knowledgeParagraph: trimStr(s.knowledgeParagraph, 16000),
    autoReplyEnabled: Boolean(s.autoReplyEnabled),
    zeroTokenEnabled: s.zeroTokenEnabled !== false,
    quickReplies: Array.isArray(s.quickReplies)
      ? s.quickReplies.slice(0, 50).map((r) => ({
          id: trimStr(r.id || `qr-${Date.now()}`, 64),
          keywords: trimStr(r.keywords, 300),
          reply: trimStr(r.reply, 1200),
          enabled: r.enabled !== false,
        }))
      : [],
    preferredAiOrder: Array.isArray(s.preferredAiOrder)
      ? s.preferredAiOrder.filter((id): id is AiProviderId => VALID_AI_PROVIDERS.includes(id)).slice(0, 10)
      : [...VALID_AI_PROVIDERS],
    workspaces: sanitizeWorkspaces(snap.workspaces),
    teamMembers: sanitizeTeamMembers(snap.teamMembers),
    orderCounter: Math.max(1001, Math.round(nonNeg(snap.orderCounter || 1001))),
    phoneBridge: sanitizePhoneBridge(snap.phoneBridge),
    updatedAt: serverTimestamp(),
  };
  if (s.updatedAt) {
    docData.settingsUpdatedAt = trimStr(s.updatedAt, 60);
  }
  if (isCreate) {
    docData.createdAt = serverTimestamp();
  }
  return docData;
}

function sanitizeProduct(ownerId: string, p: Product): { id: string; data: Record<string, unknown> } {
  const id = safeDocId(p.id);
  const rawImages = Array.isArray(p.images)
    ? p.images.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).map((u) => trimStr(u.trim(), 150000))
    : [];
  const primaryImage = p.imageUrl ? trimStr(p.imageUrl.trim(), 150000) : rawImages[0] || '';
  const mergedImages = Array.from(
    new Set([primaryImage, ...rawImages].filter(Boolean))
  ).slice(0, 4);
  const data: Record<string, unknown> = {
    ownerId,
    id,
    name: trimStr(p.name || 'পণ্য', 120),
    sku: trimStr(p.sku, 40),
    category: trimStr(p.category, 60),
    price: Math.round(nonNeg(p.price)),
    stock: Math.round(nonNeg(p.stock)),
    inStock: Boolean(p.inStock),
    shortDescription: trimStr(p.shortDescription, 500),
    variants: trimStr(p.variants, 200),
    updatedAt: serverTimestamp(),
  };
  if (primaryImage) {
    data.imageUrl = primaryImage;
  }
  if (mergedImages.length > 0) {
    data.images = mergedImages;
  }
  return { id, data };
}

function sanitizeOrder(ownerId: string, o: Order): { id: string; data: Record<string, unknown> } {
  const id = safeDocId(o.id);
  const data: Record<string, unknown> = {
    ownerId,
    id,
    orderCode: trimStr(o.orderCode || id, 40),
    createdAt: trimStr(o.createdAt || new Date().toISOString(), 60),
    platform: safePlatform(o.platform),
    source: safeOrderSource(o.source),
    senderName: trimStr(o.senderName, 80),
    customerName: trimStr(o.customerName, 80),
    phone: trimStr(o.phone, 30),
    address: trimStr(o.address, 260),
    productName: trimStr(o.productName, 120),
    quantity: Math.round(nonNeg(o.quantity, 999)),
    unitPrice: Math.round(nonNeg(o.unitPrice)),
    deliveryCharge: Math.round(nonNeg(o.deliveryCharge)),
    discount: Math.round(nonNeg(o.discount)),
    ...(() => {
      const pmt = resolveOrderPaymentBreakdown({
        totalAmount: Math.round(nonNeg(o.totalAmount)),
        deliveryCharge: Math.round(nonNeg(o.deliveryCharge)),
        advanceAmount: o.advanceAmount,
        paymentType: o.paymentType,
        paymentMethod: o.paymentMethod,
        codAmount: o.codAmount,
      });
      return {
        advanceAmount: pmt.advanceAmount,
        paymentType: pmt.paymentType,
        paymentMethod: pmt.paymentMethod,
        codAmount: pmt.codAmount,
      };
    })(),
    totalAmount: Math.round(nonNeg(o.totalAmount)),
    status: safeOrderStatus(o.status),
    courierName: trimStr(o.courierName, 80),
    ...(o.courierDeliveryType === 'home' || o.courierDeliveryType === 'point'
      ? { courierDeliveryType: o.courierDeliveryType }
      : {}),
    trackingCode: trimStr(o.trackingCode, 80),
    courierStatus: trimStr(o.courierStatus, 120),
    courierHold: Boolean(o.courierHold),
    courierHoldReason: trimStr(o.courierHoldReason, 300),
    ...(o.courierSyncedAt ? { courierSyncedAt: trimStr(o.courierSyncedAt, 60) } : {}),
    ...(o.courierBookedAt ? { courierBookedAt: trimStr(o.courierBookedAt, 60) } : {}),
    customerProblem: trimStr(o.customerProblem, 500),
    cancelRequested: Boolean(o.cancelRequested),
    cancelReason: trimStr(o.cancelReason, 300),
    modificationNote: trimStr(o.modificationNote, 300),
    notes: trimStr(o.notes, 300),
    updatedAt: serverTimestamp(),
  };
  if (o.productId) {
    data.productId = trimStr(o.productId, 128);
  }
  data.consignmentId = trimStr(o.consignmentId, 80);
  if (o.deliveryArea === 'inside_dhaka' || o.deliveryArea === 'outside_dhaka') {
    data.deliveryArea = o.deliveryArea;
  }
  if (Array.isArray(o.items) && o.items.length > 0) {
    data.items = o.items.slice(0, 30).map((it) => ({
      productId: it.productId ? trimStr(it.productId, 128) : null,
      productName: trimStr(it.productName, 120),
      quantity: Math.max(1, Math.round(nonNeg(it.quantity, 99))),
      unitPrice: Math.round(nonNeg(it.unitPrice)),
    }));
  }
  return { id, data };
}

function sanitizeEscalation(
  ownerId: string,
  e: Escalation
): { id: string; data: Record<string, unknown> } {
  const id = safeDocId(e.id);
  const data: Record<string, unknown> = {
    ownerId,
    id,
    createdAt: trimStr(e.createdAt || new Date().toISOString(), 60),
    updatedAt: serverTimestamp(),
    platform: safePlatform(e.platform),
    source: safeEscalationSource(e.source),
    senderName: trimStr(e.senderName, 80),
    phone: trimStr(e.phone, 30),
    category: safeEscalationCategory(e.category),
    customerMessage: trimStr(e.customerMessage, 800),
    replyMessage: trimStr(e.replyMessage, 1500),
    status: safeEscalationStatus(e.status),
    teamNote: trimStr(e.teamNote, 500),
  };
  if (e.matchedProductName) {
    data.matchedProductName = trimStr(e.matchedProductName, 120);
  }
  return { id, data };
}

function sanitizeCustomer(
  ownerId: string,
  c: CustomerProfile
): { id: string; data: Record<string, unknown> } {
  const id = safeDocId(c.key);
  const data: Record<string, unknown> = {
    ownerId,
    key: trimStr(c.key || id, 128),
    displayName: trimStr(c.displayName, 80),
    platform: safePlatform(c.platform),
    phone: trimStr(c.phone, 30),
    address: trimStr(c.address, 260),
    firstSeenAt: trimStr(c.firstSeenAt, 60),
    lastSeenAt: trimStr(c.lastSeenAt, 60),
    totalMessages: Math.round(nonNeg(c.totalMessages)),
    messages: Array.isArray(c.messages)
      ? c.messages.slice(-40).map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'customer',
          text: trimStr(m.text, 500),
          timestamp: trimStr(m.timestamp, 60),
          mediaType: m.mediaType || 'text',
        }))
      : [],
    updatedAt: serverTimestamp(),
  };
  return { id, data };
}

function sanitizeLog(ownerId: string, l: ReplyLog): { id: string; data: Record<string, unknown> } {
  const id = safeDocId(l.id);
  const data: Record<string, unknown> = {
    ownerId,
    id,
    timestamp: trimStr(l.timestamp || new Date().toISOString(), 60),
    platform: safePlatform(l.platform),
    source: safeEscalationSource(l.source),
    senderName: trimStr(l.senderName, 80),
    customerMessage: trimStr(l.customerMessage, 1000),
    replyMessage: trimStr(l.replyMessage, 2500),
    intent: trimStr(l.intent, 80),
    latencyMs: Math.round(nonNeg(l.latencyMs)),
    status: safeLogStatus(l.status),
    updatedAt: serverTimestamp(),
  };
  if (l.matchedProductId) data.matchedProductId = trimStr(l.matchedProductId, 128);
  if (l.matchedProductName) data.matchedProductName = trimStr(l.matchedProductName, 120);
  if (l.errorMessage) data.errorMessage = trimStr(l.errorMessage, 500);
  return { id, data };
}

export async function loadShopFromFirestore(ownerId: string): Promise<FirestoreSyncResult> {
  const shopPath = `shops/${ownerId}`;
  try {
    const shopSnap = await getDoc(doc(db, 'shops', ownerId));
    if (!shopSnap.exists()) {
      return { exists: false, snapshot: null };
    }
    const shopData = shopSnap.data();

    const readSub = async <T>(sub: string, maxDocs: number): Promise<T[]> => {
      const colPath = `${shopPath}/${sub}`;
      try {
        const q = query(
          collection(db, 'shops', ownerId, sub),
          where('ownerId', '==', ownerId),
          limit(maxDocs)
        );
        const res = await getDocs(q);
        return res.docs.map((d) => d.data() as T);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, colPath);
      }
    };

    const [productsRaw, ordersRaw, escalationsRaw, customersRaw, logsRaw] = await Promise.all([
      readSub<Product>('products', MAX_SYNC_PRODUCTS),
      readSub<Order>('orders', MAX_SYNC_ORDERS),
      readSub<Escalation>('escalations', MAX_SYNC_ESCALATIONS),
      readSub<CustomerProfile>('customers', MAX_SYNC_CUSTOMERS),
      readSub<ReplyLog>('logs', MAX_SYNC_LOGS),
    ]);

    const products: Product[] = productsRaw
      .map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        category: p.category,
        price: Number(p.price) || 0,
        stock: Number(p.stock) || 0,
        inStock: Boolean(p.inStock),
        shortDescription: p.shortDescription || '',
        variants: p.variants || '',
        ...(p.imageUrl ? { imageUrl: p.imageUrl } : {}),
        ...(Array.isArray(p.images) && p.images.length > 0 ? { images: p.images.slice(0, 4) } : {}),
      }))
      .sort((a, b) => {
        const catCmp = String(a.category || '').localeCompare(String(b.category || ''), 'bn');
        if (catCmp !== 0) return catCmp;
        const nameCmp = String(a.name || '').localeCompare(String(b.name || ''), 'bn');
        if (nameCmp !== 0) return nameCmp;
        return String(a.id || '').localeCompare(String(b.id || ''));
      });

    const orders: Order[] = ordersRaw
      .map((o) => ({
        id: o.id,
        orderCode: o.orderCode,
        createdAt: o.createdAt,
        platform: safePlatform(o.platform),
        source: safeOrderSource(o.source),
        senderName: o.senderName || '',
        customerName: o.customerName || '',
        phone: o.phone || '',
        address: o.address || '',
        productId: o.productId ?? null,
        productName: o.productName || '',
        quantity: Number(o.quantity) || 1,
        unitPrice: Number(o.unitPrice) || 0,
        ...(Array.isArray(o.items) ? { items: o.items } : {}),
        ...(o.deliveryArea ? { deliveryArea: o.deliveryArea } : {}),
        deliveryCharge: Number(o.deliveryCharge) || 0,
        discount: (() => {
          if (typeof o.discount === 'number' && Number.isFinite(o.discount) && o.discount > 0) {
            return Math.round(o.discount);
          }
          const itemsArr =
            Array.isArray(o.items) && o.items.length > 0
              ? o.items
              : [{ quantity: Number(o.quantity) || 1, unitPrice: Number(o.unitPrice) || 0 }];
          const sub = Math.round(
            itemsArr.reduce(
              (s, it) => s + Math.max(0, Number(it.quantity) || 0) * Math.max(0, Number(it.unitPrice) || 0),
              0
            )
          );
          const del = Number(o.deliveryCharge) || 0;
          const tot = Number(o.totalAmount) || 0;
          const diff = Math.round(sub + del - tot);
          return sub > 0 && tot >= 0 && diff >= 1 ? diff : 0;
        })(),
        totalAmount: Number(o.totalAmount) || 0,
        ...(() => {
          const pmt = resolveOrderPaymentBreakdown({
            totalAmount: Number(o.totalAmount) || 0,
            deliveryCharge: Number(o.deliveryCharge) || 0,
            advanceAmount: typeof o.advanceAmount === 'number' ? o.advanceAmount : undefined,
            paymentType: sanitizePaymentType(o.paymentType),
            paymentMethod: sanitizePaymentMethod(o.paymentMethod),
            codAmount: typeof o.codAmount === 'number' ? o.codAmount : undefined,
          });
          return {
            advanceAmount: pmt.advanceAmount,
            paymentType: pmt.paymentType,
            paymentMethod: pmt.paymentMethod,
            codAmount: pmt.codAmount,
          };
        })(),
        status: safeOrderStatus(o.status),
        courierName: o.courierName || '',
        courierDeliveryType:
          o.courierDeliveryType === 'point' || o.courierDeliveryType === 'home'
            ? o.courierDeliveryType
            : /পয়েন্ট ডেলিভারি|পয়েন্ট ডেলিভারি|point delivery/i.test(String(o.courierStatus || ''))
              ? ('point' as const)
              : /হোম ডেলিভারি|home delivery/i.test(String(o.courierStatus || ''))
                ? ('home' as const)
                : undefined,
        trackingCode: o.trackingCode || '',
        consignmentId: o.consignmentId || '',
        courierStatus: o.courierStatus || '',
        ...(o.courierHold !== undefined ? { courierHold: Boolean(o.courierHold) } : {}),
        ...(o.courierHoldReason ? { courierHoldReason: o.courierHoldReason } : {}),
        ...(o.courierSyncedAt ? { courierSyncedAt: o.courierSyncedAt } : {}),
        ...(o.courierBookedAt ? { courierBookedAt: o.courierBookedAt } : {}),
        customerProblem: o.customerProblem || '',
        cancelRequested: Boolean(o.cancelRequested),
        cancelReason: o.cancelReason || '',
        modificationNote: o.modificationNote || '',
        notes: o.notes || '',
      }))
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    const escalations: Escalation[] = escalationsRaw
      .map((e) => ({
        id: e.id,
        createdAt: e.createdAt,
        platform: safePlatform(e.platform),
        source: safeEscalationSource(e.source),
        senderName: e.senderName || '',
        phone: e.phone || '',
        category: safeEscalationCategory(e.category),
        customerMessage: e.customerMessage || '',
        replyMessage: e.replyMessage || '',
        matchedProductName: e.matchedProductName ?? null,
        status: safeEscalationStatus(e.status),
        teamNote: e.teamNote || '',
      }))
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    const customers: CustomerProfile[] = customersRaw
      .map((c) => ({
        key: c.key,
        displayName: c.displayName || '',
        platform: safePlatform(c.platform),
        phone: c.phone || '',
        address: c.address || '',
        firstSeenAt: c.firstSeenAt || '',
        lastSeenAt: c.lastSeenAt || '',
        totalMessages: Number(c.totalMessages) || 0,
        messages: Array.isArray(c.messages) ? c.messages : [],
      }))
      .sort((a, b) => String(b.lastSeenAt || '').localeCompare(String(a.lastSeenAt || '')));

    const logs: ReplyLog[] = logsRaw
      .map((l) => ({
        id: l.id,
        timestamp: l.timestamp,
        platform: safePlatform(l.platform),
        source: safeEscalationSource(l.source),
        senderName: l.senderName || '',
        customerMessage: l.customerMessage || '',
        replyMessage: l.replyMessage || '',
        matchedProductId: l.matchedProductId ?? null,
        matchedProductName: l.matchedProductName ?? null,
        intent: l.intent || '',
        latencyMs: Number(l.latencyMs) || 0,
        status: safeLogStatus(l.status),
        ...(l.errorMessage ? { errorMessage: l.errorMessage } : {}),
      }))
      .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));

    const pbRaw = (shopData.phoneBridge ?? {}) as Partial<PhoneBridgeConfig>;
    const settings: StoreSettings = {
      shopName: String(shopData.shopName || 'বার্তা অটো শপ'),
      deliveryInsideDhaka: Number(shopData.deliveryInsideDhaka ?? 70),
      deliveryOutsideDhaka: Number(shopData.deliveryOutsideDhaka ?? 130),
      deliveryTime: String(shopData.deliveryTime || ''),
      paymentMethods: String(shopData.paymentMethods || ''),
      orderPhone: String(shopData.orderPhone || ''),
      replyTone: safeReplyTone(shopData.replyTone),
      fallbackInstruction: String(shopData.fallbackInstruction || ''),
      knowledgeParagraph: String(shopData.knowledgeParagraph || ''),
      autoReplyEnabled: Boolean(shopData.autoReplyEnabled ?? true),
      zeroTokenEnabled: shopData.zeroTokenEnabled !== false,
      quickReplies: Array.isArray(shopData.quickReplies)
        ? (shopData.quickReplies as QuickReplyRule[])
        : [],
      preferredAiOrder: Array.isArray(shopData.preferredAiOrder)
        ? (shopData.preferredAiOrder as AiProviderId[]).filter((id) =>
            VALID_AI_PROVIDERS.includes(id)
          )
        : [...VALID_AI_PROVIDERS],
      ...(typeof shopData.settingsUpdatedAt === 'string' && shopData.settingsUpdatedAt
        ? { updatedAt: shopData.settingsUpdatedAt }
        : {}),
    };
    const phoneBridge: PhoneBridgeConfig = {
      enabled: Boolean(pbRaw.enabled ?? true),
      pairingToken: String(pbRaw.pairingToken || ''),
      ignoreGroups: Boolean(pbRaw.ignoreGroups ?? true),
      cooldownSeconds: Number(pbRaw.cooldownSeconds ?? 0),
      allowWhatsapp: false,
      allowWhatsappBusiness: Boolean(pbRaw.allowWhatsappBusiness ?? true),
      allowMessenger: false,
      allowMetaBusiness: pbRaw.allowMetaBusiness !== false,
      allowedPages: String(pbRaw.allowedPages || ''),
      ignoredContacts: String(pbRaw.ignoredContacts || ''),
      lastPingAt: pbRaw.lastPingAt ?? null,
      lastSender: pbRaw.lastSender ?? null,
      lastApp: pbRaw.lastApp ?? null,
      ...(typeof pbRaw.updatedAt === 'string' && pbRaw.updatedAt
        ? { updatedAt: pbRaw.updatedAt }
        : {}),
    };

    const workspaces: WorkspaceSummary[] = Array.isArray(shopData.workspaces)
      ? (shopData.workspaces as WorkspaceSummary[]).slice(0, 100)
      : [];
    const teamMembers: TeamMember[] = Array.isArray(shopData.teamMembers)
      ? (shopData.teamMembers as TeamMember[]).slice(0, 100)
      : [];

    return {
      exists: true,
      snapshot: {
        products,
        settings,
        orders,
        escalations,
        customers,
        logs,
        phoneBridge,
        orderCounter: Math.max(1001, Number(shopData.orderCounter) || 1001),
        ...(workspaces.length > 0 ? { workspaces } : {}),
        ...(teamMembers.length > 0 ? { teamMembers } : {}),
      },
    };
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('{"error":')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.GET, shopPath);
  }
}

export interface SyncHashes {
  shopExists: boolean;
  shop: string;
  products: Map<string, string>;
  orders: Map<string, string>;
  escalations: Map<string, string>;
  customers: Map<string, string>;
  logs: Map<string, string>;
}

export function createEmptyHashes(): SyncHashes {
  return {
    shopExists: false,
    shop: '',
    products: new Map(),
    orders: new Map(),
    escalations: new Map(),
    customers: new Map(),
    logs: new Map(),
  };
}

function stableHash(obj: unknown): string {
  return JSON.stringify(obj);
}

export function computeHashesFromSnapshot(snap: ShopSnapshot): SyncHashes {
  const next: SyncHashes = {
    shopExists: true,
    shop: stableHash({
      settings: snap.settings,
      phoneBridge: snap.phoneBridge,
      orderCounter: snap.orderCounter,
      workspaces: snap.workspaces || [],
      teamMembers: snap.teamMembers || [],
    }),
    products: new Map(),
    orders: new Map(),
    escalations: new Map(),
    customers: new Map(),
    logs: new Map(),
  };
  for (const p of snap.products.slice(0, MAX_SYNC_PRODUCTS)) {
    next.products.set(safeDocId(p.id), stableHash(p));
  }
  for (const o of snap.orders.slice(0, MAX_SYNC_ORDERS)) {
    next.orders.set(safeDocId(o.id), stableHash(o));
  }
  for (const e of snap.escalations.slice(0, MAX_SYNC_ESCALATIONS)) {
    next.escalations.set(safeDocId(e.id), stableHash(e));
  }
  for (const c of snap.customers.slice(0, MAX_SYNC_CUSTOMERS)) {
    next.customers.set(safeDocId(c.key), stableHash(c));
  }
  for (const l of snap.logs.slice(0, MAX_SYNC_LOGS)) {
    next.logs.set(safeDocId(l.id), stableHash(l));
  }
  return next;
}

export const DEMO_PRODUCT_IDS = new Set([
  'prod-1',
  'prod-2',
  'prod-3',
  'fb-01',
  'fb-02',
  'fb-03',
  'fb-04',
  'fb-05',
  'fb-06',
  'fb-07',
  'fb-08',
  'fb-09',
  'fb-10',
  'fb-11',
  'fb-12',
  'fb-13',
  'fb-14',
]);

export function hasRealShopData(snap: ShopSnapshot | null | undefined): boolean {
  if (!snap) return false;
  const hasRealProduct = snap.products.some((p) => !DEMO_PRODUCT_IDS.has(p.id));
  const hasCustomizedSettings =
    Boolean(snap.settings?.updatedAt) ||
    Boolean(snap.settings?.knowledgeParagraph?.trim()) ||
    Boolean(snap.settings?.quickReplies?.length) ||
    Boolean(
      snap.settings?.shopName &&
        snap.settings.shopName !== 'টেকপয়েন্ট শপ বিডি' &&
        snap.settings.shopName !== 'বার্তা অটো'
    ) ||
    Boolean(snap.settings?.orderPhone && snap.settings.orderPhone !== '01700-000000');
  return (
    hasRealProduct ||
    snap.orders.length > 0 ||
    snap.escalations.length > 0 ||
    snap.customers.length > 0 ||
    snap.logs.length > 0 ||
    hasCustomizedSettings ||
    Boolean(snap.workspaces && snap.workspaces.some((w) => w.id !== 'main-shop')) ||
    Boolean(snap.teamMembers && snap.teamMembers.length > 1) ||
    Boolean(snap.phoneBridge?.updatedAt)
  );
}

export async function deleteFirestoreDoc(
  ownerId: string,
  sub: 'products' | 'orders' | 'escalations' | 'customers' | 'logs',
  rawId: string
): Promise<void> {
  const id = safeDocId(rawId);
  const path = `shops/${ownerId}/${sub}/${id}`;
  try {
    await deleteDoc(doc(db, 'shops', ownerId, sub, id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveFirestoreProduct(ownerId: string, product: Product): Promise<void> {
  const { id, data } = sanitizeProduct(ownerId, product);
  const path = `shops/${ownerId}/products/${id}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'shops', ownerId, 'products', id), data);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export interface ExcludedCloudIds {
  products?: Set<string>;
  orders?: Set<string>;
  escalations?: Set<string>;
}

export async function pushSnapshotDiffToFirestore(
  ownerId: string,
  snap: ShopSnapshot,
  prev: SyncHashes,
  excludedIds?: ExcludedCloudIds
): Promise<{ wroteCount: number; nextHashes: SyncHashes; failedSubs: string[] }> {
  const next: SyncHashes = {
    shopExists: prev.shopExists,
    shop: prev.shop,
    products: new Map(prev.products),
    orders: new Map(prev.orders),
    escalations: new Map(prev.escalations),
    customers: new Map(prev.customers),
    logs: new Map(prev.logs),
  };

  type BatchOp = { kind: 'set'; path: string[]; data: Record<string, unknown> };
  const commitOps = async (
    label: string,
    ops: BatchOp[],
    mergeShopRoot = false
  ): Promise<boolean> => {
    if (ops.length === 0) return true;
    const CHUNK = 350;
    try {
      for (let i = 0; i < ops.length; i += CHUNK) {
        const slice = ops.slice(i, i + CHUNK);
        const batch: WriteBatch = writeBatch(db);
        for (const op of slice) {
          const ref = doc(db, op.path[0], ...op.path.slice(1));
          if (op.path.length === 2 && mergeShopRoot) {
            batch.set(ref, op.data, { merge: true });
          } else {
            batch.set(ref, op.data);
          }
        }
        await batch.commit();
      }
      return true;
    } catch (err) {
      console.error(`Firestore batch failed for [${label}]:`, err);
      return false;
    }
  };

  let wroteCount = 0;
  const failedSubs: string[] = [];

  // 1. Ensure parent shop document exists BEFORE writing any subcollection docs (required by parentShopExists rule)
  const shopHash = stableHash({
    settings: snap.settings,
    phoneBridge: snap.phoneBridge,
    orderCounter: snap.orderCounter,
    workspaces: snap.workspaces || [],
    teamMembers: snap.teamMembers || [],
  });
  const isShopCreate = !prev.shopExists;
  if (isShopCreate || shopHash !== prev.shop) {
    const shopOk = await commitOps(
      'shop',
      [
        {
          kind: 'set',
          path: ['shops', ownerId],
          data: sanitizeShopDoc(ownerId, snap, isShopCreate),
        },
      ],
      !isShopCreate
    );
    if (shopOk) {
      next.shopExists = true;
      next.shop = shopHash;
      wroteCount += 1;
    } else {
      failedSubs.push('shop');
      // If the root shop doc doesn't even exist yet, subcollection creates would fail parentShopExists
      if (isShopCreate) {
        return { wroteCount, nextHashes: next, failedSubs };
      }
    }
  } else {
    next.shopExists = true;
  }

  // 2. Commit EACH subcollection in its OWN isolated batch (products FIRST!)
  // So a validation error in logs/customers/orders/shop NEVER blocks product edits or deletions!
  const syncSub = async <T>(
    sub: 'products' | 'orders' | 'escalations' | 'customers' | 'logs',
    items: T[],
    prevMap: Map<string, string>,
    nextMap: Map<string, string>,
    toEntry: (item: T) => { id: string; data: Record<string, unknown> },
    excluded?: Set<string>
  ): Promise<void> => {
    const ops: BatchOp[] = [];
    const staged = new Map<string, string>();
    for (const raw of items) {
      const { id, data } = toEntry(raw);
      if (excluded && excluded.has(id)) {
        nextMap.delete(id);
        continue;
      }
      const hash = stableHash(raw);
      staged.set(id, hash);
      if (prevMap.get(id) !== hash) {
        ops.push({ kind: 'set', path: ['shops', ownerId, sub, id], data });
      }
    }
    if (excluded) {
      for (const exId of excluded) {
        nextMap.delete(exId);
      }
    }
    if (ops.length === 0) return;
    const ok = await commitOps(sub, ops);
    if (ok) {
      for (const [id, hash] of staged.entries()) {
        nextMap.set(id, hash);
      }
      wroteCount += ops.length;
    } else {
      failedSubs.push(sub);
    }
  };

  await syncSub(
    'products',
    snap.products.slice(0, MAX_SYNC_PRODUCTS),
    prev.products,
    next.products,
    (p) => sanitizeProduct(ownerId, p),
    excludedIds?.products
  );
  await syncSub(
    'orders',
    snap.orders.slice(0, MAX_SYNC_ORDERS),
    prev.orders,
    next.orders,
    (o) => sanitizeOrder(ownerId, o),
    excludedIds?.orders
  );
  await syncSub(
    'escalations',
    snap.escalations.slice(0, MAX_SYNC_ESCALATIONS),
    prev.escalations,
    next.escalations,
    (e) => sanitizeEscalation(ownerId, e),
    excludedIds?.escalations
  );
  await syncSub(
    'customers',
    snap.customers.slice(0, MAX_SYNC_CUSTOMERS),
    prev.customers,
    next.customers,
    (c) => sanitizeCustomer(ownerId, c)
  );
  await syncSub(
    'logs',
    snap.logs.slice(0, MAX_SYNC_LOGS),
    prev.logs,
    next.logs,
    (l) => sanitizeLog(ownerId, l)
  );

  if (failedSubs.includes('products')) {
    throw new Error('ক্লাউডে প্রোডাক্ট সেভ করতে সমস্যা হয়েছে।');
  }

  return { wroteCount, nextHashes: next, failedSubs };
}

export async function loadWholesaleFromFirestore(
  ownerId: string
): Promise<import('../types').WholesaleConfig | null> {
  try {
    const ref = doc(db, 'shops', ownerId, 'wholesale', 'config');
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data();
    const { normalizeWholesaleConfig } = await import('../utils/wholesale');
    const normalized = normalizeWholesaleConfig(data);
    if (data.updatedAt && typeof data.updatedAt.toDate === 'function') {
      normalized.updatedAt = data.updatedAt.toDate().toISOString();
    }
    return normalized;
  } catch (err) {
    console.warn('Wholesale cloud load skipped:', err);
    return null;
  }
}

export async function saveWholesaleToFirestore(
  ownerId: string,
  config: import('../types').WholesaleConfig
): Promise<boolean> {
  try {
    const { normalizeWholesaleConfig } = await import('../utils/wholesale');
    const clean = normalizeWholesaleConfig(config);
    const ref = doc(db, 'shops', ownerId, 'wholesale', 'config');
    const batch = writeBatch(db);
    batch.set(ref, {
      ownerId,
      enabled: clean.enabled,
      headerNote: clean.headerNote,
      couriers: clean.couriers.map((c) => ({
        id: c.id,
        label: c.label,
        enabled: c.enabled,
        chargeType: c.chargeType,
        baseCharge: c.baseCharge,
        perKgCharge: c.perKgCharge,
        note: c.note,
      })),
      items: clean.items.map((it) => ({
        productId: it.productId,
        ...(it.productName ? { productName: it.productName } : {}),
        ...(it.category ? { category: it.category } : {}),
        ...(it.subtitle ? { subtitle: it.subtitle } : {}),
        enabled: it.enabled,
        wholesalePrice: it.wholesalePrice,
        minQty: it.minQty,
        unit: it.unit,
        deliveryNote: it.deliveryNote || '',
        ...(typeof it.costPrice === 'number' && it.costPrice > 0 ? { costPrice: it.costPrice } : {}),
        ...(typeof it.minProfitPrice === 'number' && it.minProfitPrice > 0
          ? { minProfitPrice: it.minProfitPrice }
          : {}),
        ...(typeof it.minProfitPercent === 'number' && it.minProfitPercent >= 0
          ? { minProfitPercent: it.minProfitPercent }
          : {}),
        ...(Array.isArray(it.packs) && it.packs.length > 0
          ? {
              packs: it.packs.map((pk) => ({
                id: pk.id,
                label: pk.label,
                packType: pk.packType,
                packQty: pk.packQty,
                unit: pk.unit,
                sellingPrice: pk.sellingPrice,
                enabled: pk.enabled !== false,
                ...(typeof pk.costPrice === 'number' && pk.costPrice > 0
                  ? { costPrice: pk.costPrice }
                  : {}),
                ...(typeof pk.minProfitPrice === 'number' && pk.minProfitPrice > 0
                  ? { minProfitPrice: pk.minProfitPrice }
                  : {}),
                ...(typeof pk.minProfitPercent === 'number' && pk.minProfitPercent >= 0
                  ? { minProfitPercent: pk.minProfitPercent }
                  : {}),
              })),
            }
          : {}),
      })),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return true;
  } catch (err) {
    console.error('Firestore wholesale save failed:', err);
    return false;
  }
}

export async function loadInventoryFromFirestore(
  ownerId: string
): Promise<import('../types').InventoryConfig | null> {
  try {
    const ref = doc(db, 'shops', ownerId, 'inventory', 'config');
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data();
    const { normalizeInventoryConfig } = await import('../utils/inventory');
    const normalized = normalizeInventoryConfig(data);
    if (data.updatedAt && typeof data.updatedAt.toDate === 'function') {
      normalized.updatedAt = data.updatedAt.toDate().toISOString();
    }
    return normalized;
  } catch (err) {
    console.warn('Inventory cloud load skipped:', err);
    return null;
  }
}

export async function saveInventoryToFirestore(
  ownerId: string,
  config: import('../types').InventoryConfig
): Promise<boolean> {
  try {
    const { normalizeInventoryConfig } = await import('../utils/inventory');
    const clean = normalizeInventoryConfig(config);
    const ref = doc(db, 'shops', ownerId, 'inventory', 'config');
    const batch = writeBatch(db);
    // Strip undefined fields so Firestore writeBatch never rejects them
    const stripUndef = <T extends Record<string, unknown>>(obj: T): Record<string, unknown> => {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj)) {
        if (v !== undefined) out[k] = v;
      }
      return out;
    };
    batch.set(ref, {
      ownerId,
      suppliers: clean.suppliers.map((s) => stripUndef({ ...s })),
      itemStates: clean.itemStates.map((it) => stripUndef({ ...it })),
      purchases: clean.purchases.map((p) => stripUndef({ ...p })),
      payments: clean.payments.map((p) => stripUndef({ ...p })),
      movements: clean.movements.map((m) => stripUndef({ ...m })),
      returns: clean.returns.map((r) => stripUndef({ ...r })),
      orderPurchases: (clean.orderPurchases || []).map((op) =>
        stripUndef({
          ...op,
          items: (op.items || []).map((item) => stripUndef({ ...item })),
        })
      ),
      deductedOrderIds: clean.deductedOrderIds,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return true;
  } catch (err) {
    console.error('Firestore inventory save failed:', err);
    return false;
  }
}

export interface IntegrationsVaultPayload {
  couriers: Record<string, unknown>;
  telegram: Record<string, unknown>;
  updatedAt?: string;
}

export async function loadIntegrationsFromFirestore(
  ownerId: string
): Promise<IntegrationsVaultPayload | null> {
  try {
    const ref = doc(db, 'shops', ownerId, 'private', 'integrations');
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data();
    const couriers = data.couriers && typeof data.couriers === 'object' ? (data.couriers as Record<string, unknown>) : {};
    const telegram = data.telegram && typeof data.telegram === 'object' ? (data.telegram as Record<string, unknown>) : {};
    const updatedAt =
      data.updatedAt && typeof data.updatedAt.toDate === 'function'
        ? data.updatedAt.toDate().toISOString()
        : typeof data.updatedAt === 'string'
          ? data.updatedAt
          : undefined;
    return { couriers, telegram, updatedAt };
  } catch (err) {
    console.warn('Private integrations cloud load skipped:', err);
    return null;
  }
}

function deepStripUndefined(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(deepStripUndefined);
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) out[k] = deepStripUndefined(v);
    }
    return out;
  }
  return val;
}

export async function saveIntegrationsToFirestore(
  ownerId: string,
  payload: IntegrationsVaultPayload
): Promise<boolean> {
  const res = await saveIntegrationsToFirestoreDetailed(ownerId, payload);
  return res.ok;
}

export async function saveIntegrationsToFirestoreDetailed(
  ownerId: string,
  payload: IntegrationsVaultPayload
): Promise<CloudSaveResult> {
  try {
    const ref = doc(db, 'shops', ownerId, 'private', 'integrations');
    const batch = writeBatch(db);
    batch.set(ref, {
      ownerId,
      couriers: deepStripUndefined(payload.couriers || {}) as Record<string, unknown>,
      telegram: deepStripUndefined(payload.telegram || {}) as Record<string, unknown>,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { ok: true };
  } catch (err) {
    console.error('Firestore private integrations save failed:', err);
    return { ok: false, error: formatCloudSaveError(err) };
  }
}

export async function saveWholesaleToFirestoreDetailed(
  ownerId: string,
  config: import('../types').WholesaleConfig
): Promise<CloudSaveResult> {
  try {
    const { normalizeWholesaleConfig } = await import('../utils/wholesale');
    const clean = normalizeWholesaleConfig(config);
    const ref = doc(db, 'shops', ownerId, 'wholesale', 'config');
    const batch = writeBatch(db);
    batch.set(ref, {
      ownerId,
      enabled: clean.enabled,
      headerNote: clean.headerNote,
      couriers: clean.couriers.map((c) => ({
        id: c.id,
        label: c.label,
        enabled: c.enabled,
        chargeType: c.chargeType,
        baseCharge: c.baseCharge,
        perKgCharge: c.perKgCharge,
        note: c.note,
      })),
      items: clean.items.map((it) => ({
        productId: it.productId,
        ...(it.productName ? { productName: it.productName } : {}),
        ...(it.category ? { category: it.category } : {}),
        ...(it.subtitle ? { subtitle: it.subtitle } : {}),
        enabled: it.enabled,
        wholesalePrice: it.wholesalePrice,
        minQty: it.minQty,
        unit: it.unit,
        deliveryNote: it.deliveryNote || '',
        ...(typeof it.costPrice === 'number' && it.costPrice > 0 ? { costPrice: it.costPrice } : {}),
        ...(typeof it.minProfitPrice === 'number' && it.minProfitPrice > 0
          ? { minProfitPrice: it.minProfitPrice }
          : {}),
        ...(typeof it.minProfitPercent === 'number' && it.minProfitPercent >= 0
          ? { minProfitPercent: it.minProfitPercent }
          : {}),
        ...(Array.isArray(it.packs) && it.packs.length > 0
          ? {
              packs: it.packs.map((pk) => ({
                id: pk.id,
                label: pk.label,
                packType: pk.packType,
                packQty: pk.packQty,
                unit: pk.unit,
                sellingPrice: pk.sellingPrice,
                enabled: pk.enabled !== false,
                ...(typeof pk.costPrice === 'number' && pk.costPrice > 0
                  ? { costPrice: pk.costPrice }
                  : {}),
                ...(typeof pk.minProfitPrice === 'number' && pk.minProfitPrice > 0
                  ? { minProfitPrice: pk.minProfitPrice }
                  : {}),
                ...(typeof pk.minProfitPercent === 'number' && pk.minProfitPercent >= 0
                  ? { minProfitPercent: pk.minProfitPercent }
                  : {}),
              })),
            }
          : {}),
      })),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { ok: true };
  } catch (err) {
    console.error('Firestore wholesale save failed:', err);
    return { ok: false, error: formatCloudSaveError(err) };
  }
}

export async function saveInventoryToFirestoreDetailed(
  ownerId: string,
  config: import('../types').InventoryConfig
): Promise<CloudSaveResult> {
  try {
    const { normalizeInventoryConfig } = await import('../utils/inventory');
    const clean = normalizeInventoryConfig(config);
    const ref = doc(db, 'shops', ownerId, 'inventory', 'config');
    const batch = writeBatch(db);
    const stripUndef = <T extends Record<string, unknown>>(obj: T): Record<string, unknown> => {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj)) {
        if (v !== undefined) out[k] = v;
      }
      return out;
    };
    batch.set(ref, {
      ownerId,
      suppliers: clean.suppliers.map((s) => stripUndef({ ...s })),
      itemStates: clean.itemStates.map((it) => stripUndef({ ...it })),
      purchases: clean.purchases.map((p) => stripUndef({ ...p })),
      payments: clean.payments.map((p) => stripUndef({ ...p })),
      movements: clean.movements.map((m) => stripUndef({ ...m })),
      returns: clean.returns.map((r) => stripUndef({ ...r })),
      orderPurchases: (clean.orderPurchases || []).map((op) =>
        stripUndef({
          ...op,
          items: (op.items || []).map((item) => stripUndef({ ...item })),
        })
      ),
      deductedOrderIds: clean.deductedOrderIds,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { ok: true };
  } catch (err) {
    console.error('Firestore inventory save failed:', err);
    return { ok: false, error: formatCloudSaveError(err) };
  }
}

export async function loadFinanceFromFirestore(
  ownerId: string
): Promise<import('../types').ProfitLossConfig | null> {
  try {
    const ref = doc(db, 'shops', ownerId, 'finance', 'config');
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data();
    const { normalizeProfitLossConfig } = await import('../utils/profitLoss');
    const normalized = normalizeProfitLossConfig(data);
    if (data.updatedAt && typeof data.updatedAt.toDate === 'function') {
      normalized.updatedAt = data.updatedAt.toDate().toISOString();
    }
    return normalized;
  } catch (err) {
    console.warn('Finance cloud load skipped:', err);
    return null;
  }
}

export async function saveFinanceToFirestoreDetailed(
  ownerId: string,
  config: import('../types').ProfitLossConfig
): Promise<CloudSaveResult> {
  try {
    const { normalizeProfitLossConfig } = await import('../utils/profitLoss');
    const clean = normalizeProfitLossConfig(config);
    const ref = doc(db, 'shops', ownerId, 'finance', 'config');
    const batch = writeBatch(db);
    batch.set(ref, {
      ownerId,
      courierRules: deepStripUndefined(clean.courierRules) as Record<string, unknown>,
      dailyEntries: deepStripUndefined(clean.dailyEntries || {}) as Record<string, unknown>,
      orderOverrides: deepStripUndefined(clean.orderOverrides || {}) as Record<string, unknown>,
      productCostOverrides: deepStripUndefined(clean.productCostOverrides || {}) as Record<
        string,
        unknown
      >,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { ok: true };
  } catch (err) {
    console.error('Firestore finance save failed:', err);
    return { ok: false, error: formatCloudSaveError(err) };
  }
}

export async function saveFinanceToFirestore(
  ownerId: string,
  config: import('../types').ProfitLossConfig
): Promise<boolean> {
  const res = await saveFinanceToFirestoreDetailed(ownerId, config);
  return res.ok;
}

const VALID_AUDIT_AREAS = new Set([
  'wholesale',
  'finance',
  'inventory',
  'products',
  'orders',
  'settings',
  'integrations',
]);

function safeAuditRole(val: unknown): UserRole {
  if (val === 'owner' || val === 'admin' || val === 'moderator' || val === 'staff') return val;
  return 'moderator';
}

export async function loadAuditLogsFromFirestore(
  ownerId: string
): Promise<import('../types').AuditLogEntry[]> {
  try {
    const q = query(
      collection(db, 'shops', ownerId, 'auditLogs'),
      where('ownerId', '==', ownerId),
      limit(MAX_SYNC_AUDIT_LOGS)
    );
    const res = await getDocs(q);
    return res.docs
      .map((d) => {
        const x = d.data();
        const areaRaw = String(x.area || 'settings');
        return {
          id: String(x.id || d.id),
          timestamp: String(x.timestamp || ''),
          area: (VALID_AUDIT_AREAS.has(areaRaw) ? areaRaw : 'settings') as import('../types').AuditLogArea,
          action: String(x.action || 'updated'),
          actorEmail: String(x.actorEmail || ''),
          actorRole: safeAuditRole(x.actorRole),
          summary: String(x.summary || ''),
          ...(typeof x.beforeSummary === 'string' && x.beforeSummary
            ? { beforeSummary: x.beforeSummary }
            : {}),
          ...(typeof x.afterSummary === 'string' && x.afterSummary
            ? { afterSummary: x.afterSummary }
            : {}),
        };
      })
      .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
  } catch (err) {
    console.warn('Audit logs cloud load skipped:', err);
    return [];
  }
}

export async function saveAuditLogsToFirestore(
  ownerId: string,
  entries: import('../types').AuditLogEntry[]
): Promise<CloudSaveResult> {
  if (!entries.length) return { ok: true };
  try {
    const slice = entries.slice(0, 50);
    const batch = writeBatch(db);
    for (const entry of slice) {
      const id = safeDocId(entry.id);
      const ref = doc(db, 'shops', ownerId, 'auditLogs', id);
      const payload: Record<string, unknown> = {
        ownerId,
        id,
        timestamp: trimStr(entry.timestamp || new Date().toISOString(), 60),
        area: VALID_AUDIT_AREAS.has(entry.area) ? entry.area : 'settings',
        action: trimStr(entry.action || 'updated', 80),
        actorEmail: trimStr(entry.actorEmail || '', 160),
        actorRole: safeAuditRole(entry.actorRole),
        summary: trimStr(entry.summary || 'পরিবর্তন করা হয়েছে', 500),
        updatedAt: serverTimestamp(),
      };
      if (entry.beforeSummary) {
        payload.beforeSummary = trimStr(entry.beforeSummary, 800);
      }
      if (entry.afterSummary) {
        payload.afterSummary = trimStr(entry.afterSummary, 800);
      }
      batch.set(ref, payload);
    }
    await batch.commit();
    return { ok: true };
  } catch (err) {
    console.error('Firestore audit logs save failed:', err);
    return { ok: false, error: formatCloudSaveError(err) };
  }
}

export async function syncTeamMembersToFirestore(
  ownerId: string,
  members: TeamMember[]
): Promise<CloudSaveResult> {
  try {
    const validMembers = members
      .filter((m) => m && typeof m.email === 'string' && /^[^/\s]+@[^/\s]+\.[^/\s]+$/.test(m.email.trim().toLowerCase()))
      .slice(0, 100);
    const existingSnap = await getDocs(
      query(collection(db, 'shops', ownerId, 'members'), where('ownerId', '==', ownerId), limit(120))
    );
    const desiredEmails = new Set(validMembers.map((m) => m.email.trim().toLowerCase()));
    const batch = writeBatch(db);
    for (const d of existingSnap.docs) {
      if (!desiredEmails.has(d.id.toLowerCase())) {
        batch.delete(d.ref);
      }
    }
    for (const m of validMembers) {
      const emailKey = m.email.trim().toLowerCase();
      batch.set(doc(db, 'shops', ownerId, 'members', emailKey), {
        ownerId,
        email: emailKey,
        displayName: trimStr(m.displayName || emailKey.split('@')[0], 80),
        role: safeTeamRole(m.role),
        active: m.active !== false,
        addedBy: trimStr(m.addedBy || '', 160),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return { ok: true };
  } catch (err) {
    console.error('Firestore team members sync failed:', err);
    return { ok: false, error: formatCloudSaveError(err) };
  }
}

export interface LiveShopCallbacks {
  onShopRoot?: (payload: {
    settings: StoreSettings;
    phoneBridge: PhoneBridgeConfig;
    orderCounter: number;
    workspaces: WorkspaceSummary[];
    teamMembers: TeamMember[];
  }) => void;
  onProducts?: (products: Product[]) => void;
  onOrders?: (orders: Order[]) => void;
  onEscalations?: (escalations: Escalation[]) => void;
  onCustomers?: (customers: CustomerProfile[]) => void;
  onWholesale?: (config: import('../types').WholesaleConfig) => void;
  onInventory?: (config: import('../types').InventoryConfig) => void;
  onFinance?: (config: import('../types').ProfitLossConfig) => void;
  onAuditLogs?: (entries: import('../types').AuditLogEntry[]) => void;
  onError?: (err: unknown) => void;
}

export function subscribeToLiveShopUpdates(
  ownerId: string,
  canReadFinance: boolean,
  callbacks: LiveShopCallbacks
): () => void {
  const unsubs: Unsubscribe[] = [];

  if (callbacks.onShopRoot) {
    const shopRef = doc(db, 'shops', ownerId);
    unsubs.push(
      onSnapshot(
        shopRef,
        (snap) => {
          if (!snap.exists() || snap.metadata.hasPendingWrites) return;
          const shopData = snap.data() as Record<string, unknown>;
          const pbRaw = (shopData.phoneBridge ?? {}) as Partial<PhoneBridgeConfig>;
          const settings: StoreSettings = {
            shopName: String(shopData.shopName || 'বার্তা অটো শপ'),
            deliveryInsideDhaka: Number(shopData.deliveryInsideDhaka ?? 70),
            deliveryOutsideDhaka: Number(shopData.deliveryOutsideDhaka ?? 130),
            deliveryTime: String(shopData.deliveryTime || ''),
            paymentMethods: String(shopData.paymentMethods || ''),
            orderPhone: String(shopData.orderPhone || ''),
            replyTone: safeReplyTone(shopData.replyTone),
            fallbackInstruction: String(shopData.fallbackInstruction || ''),
            knowledgeParagraph: String(shopData.knowledgeParagraph || ''),
            autoReplyEnabled: Boolean(shopData.autoReplyEnabled ?? true),
            zeroTokenEnabled: shopData.zeroTokenEnabled !== false,
            quickReplies: Array.isArray(shopData.quickReplies)
              ? (shopData.quickReplies as QuickReplyRule[])
              : [],
            preferredAiOrder: Array.isArray(shopData.preferredAiOrder)
              ? (shopData.preferredAiOrder as AiProviderId[]).filter((id) =>
                  VALID_AI_PROVIDERS.includes(id)
                )
              : [...VALID_AI_PROVIDERS],
            ...(typeof shopData.settingsUpdatedAt === 'string' && shopData.settingsUpdatedAt
              ? { updatedAt: shopData.settingsUpdatedAt }
              : {}),
          };
          const phoneBridge: PhoneBridgeConfig = {
            enabled: Boolean(pbRaw.enabled ?? true),
            pairingToken: String(pbRaw.pairingToken || ''),
            ignoreGroups: Boolean(pbRaw.ignoreGroups ?? true),
            cooldownSeconds: Number(pbRaw.cooldownSeconds ?? 0),
            allowWhatsapp: false,
            allowWhatsappBusiness: Boolean(pbRaw.allowWhatsappBusiness ?? true),
            allowMessenger: false,
            allowMetaBusiness: pbRaw.allowMetaBusiness !== false,
            allowedPages: String(pbRaw.allowedPages || ''),
            ignoredContacts: String(pbRaw.ignoredContacts || ''),
            lastPingAt: pbRaw.lastPingAt ?? null,
            lastSender: pbRaw.lastSender ?? null,
            lastApp: pbRaw.lastApp ?? null,
            ...(typeof pbRaw.updatedAt === 'string' && pbRaw.updatedAt
              ? { updatedAt: pbRaw.updatedAt }
              : {}),
          };
          callbacks.onShopRoot?.({
            settings,
            phoneBridge,
            orderCounter: Math.max(1001, Number(shopData.orderCounter) || 1001),
            workspaces: Array.isArray(shopData.workspaces)
              ? (shopData.workspaces as WorkspaceSummary[]).slice(0, 100)
              : [],
            teamMembers: Array.isArray(shopData.teamMembers)
              ? (shopData.teamMembers as TeamMember[]).slice(0, 100)
              : [],
          });
        },
        (err) => callbacks.onError?.(err)
      )
    );
  }

  if (callbacks.onProducts) {
    const prodQ = query(
      collection(db, 'shops', ownerId, 'products'),
      where('ownerId', '==', ownerId),
      limit(MAX_SYNC_PRODUCTS)
    );
    unsubs.push(
      onSnapshot(
        prodQ,
        (snap) => {
          if (snap.metadata.hasPendingWrites) return;
          const products: Product[] = snap.docs
            .map((d) => {
              const p = d.data() as Product;
              return {
                id: p.id || d.id,
                name: p.name || '',
                sku: p.sku || '',
                category: p.category || '',
                price: Number(p.price) || 0,
                stock: Number(p.stock) || 0,
                inStock: Boolean(p.inStock),
                shortDescription: p.shortDescription || '',
                variants: p.variants || '',
                ...(p.imageUrl ? { imageUrl: p.imageUrl } : {}),
                ...(Array.isArray(p.images) && p.images.length > 0
                  ? { images: p.images.slice(0, 4) }
                  : {}),
              };
            })
            .sort((a, b) => {
              const catCmp = String(a.category || '').localeCompare(String(b.category || ''), 'bn');
              if (catCmp !== 0) return catCmp;
              const nameCmp = String(a.name || '').localeCompare(String(b.name || ''), 'bn');
              if (nameCmp !== 0) return nameCmp;
              return String(a.id || '').localeCompare(String(b.id || ''));
            });
          callbacks.onProducts?.(products);
        },
        (err) => callbacks.onError?.(err)
      )
    );
  }

  if (callbacks.onOrders) {
    const ordQ = query(
      collection(db, 'shops', ownerId, 'orders'),
      where('ownerId', '==', ownerId),
      limit(MAX_SYNC_ORDERS)
    );
    unsubs.push(
      onSnapshot(
        ordQ,
        (snap) => {
          if (snap.metadata.hasPendingWrites) return;
          const orders: Order[] = snap.docs
            .map((d) => {
              const o = d.data() as Order;
              const pmt = resolveOrderPaymentBreakdown({
                totalAmount: Number(o.totalAmount) || 0,
                deliveryCharge: Number(o.deliveryCharge) || 0,
                advanceAmount: typeof o.advanceAmount === 'number' ? o.advanceAmount : undefined,
                paymentType: sanitizePaymentType(o.paymentType),
                paymentMethod: sanitizePaymentMethod(o.paymentMethod),
                codAmount: typeof o.codAmount === 'number' ? o.codAmount : undefined,
              });
              return {
                id: o.id || d.id,
                orderCode: o.orderCode || '',
                createdAt: o.createdAt || '',
                platform: safePlatform(o.platform),
                source: safeOrderSource(o.source),
                senderName: o.senderName || '',
                customerName: o.customerName || '',
                phone: o.phone || '',
                address: o.address || '',
                productId: o.productId ?? null,
                productName: o.productName || '',
                quantity: Number(o.quantity) || 1,
                unitPrice: Number(o.unitPrice) || 0,
                ...(Array.isArray(o.items) ? { items: o.items } : {}),
                ...(o.deliveryArea ? { deliveryArea: o.deliveryArea } : {}),
                deliveryCharge: Number(o.deliveryCharge) || 0,
                discount: typeof o.discount === 'number' && Number.isFinite(o.discount) && o.discount > 0 ? Math.round(o.discount) : 0,
                totalAmount: Number(o.totalAmount) || 0,
                advanceAmount: pmt.advanceAmount,
                paymentType: pmt.paymentType,
                paymentMethod: pmt.paymentMethod,
                codAmount: pmt.codAmount,
                status: safeOrderStatus(o.status),
                courierName: o.courierName || '',
                courierDeliveryType:
                  o.courierDeliveryType === 'point' || o.courierDeliveryType === 'home'
                    ? o.courierDeliveryType
                    : /পয়েন্ট ডেলিভারি|পয়েন্ট ডেলিভারি|point delivery/i.test(String(o.courierStatus || ''))
                      ? ('point' as const)
                      : /হোম ডেলিভারি|home delivery/i.test(String(o.courierStatus || ''))
                        ? ('home' as const)
                        : undefined,
                trackingCode: o.trackingCode || '',
                consignmentId: o.consignmentId || '',
                courierStatus: o.courierStatus || '',
                ...(o.courierHold !== undefined ? { courierHold: Boolean(o.courierHold) } : {}),
                ...(o.courierHoldReason ? { courierHoldReason: o.courierHoldReason } : {}),
                ...(o.courierSyncedAt ? { courierSyncedAt: o.courierSyncedAt } : {}),
                ...(o.courierBookedAt ? { courierBookedAt: o.courierBookedAt } : {}),
                customerProblem: o.customerProblem || '',
                cancelRequested: Boolean(o.cancelRequested),
                cancelReason: o.cancelReason || '',
                modificationNote: o.modificationNote || '',
                notes: o.notes || '',
              };
            })
            .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
          callbacks.onOrders?.(orders);
        },
        (err) => callbacks.onError?.(err)
      )
    );
  }

  if (callbacks.onEscalations) {
    const escQ = query(
      collection(db, 'shops', ownerId, 'escalations'),
      where('ownerId', '==', ownerId),
      limit(MAX_SYNC_ESCALATIONS)
    );
    unsubs.push(
      onSnapshot(
        escQ,
        (snap) => {
          if (snap.metadata.hasPendingWrites) return;
          const rows: Escalation[] = snap.docs
            .map((d) => {
              const e = d.data() as Escalation;
              return {
                id: e.id || d.id,
                createdAt: e.createdAt || '',
                platform: safePlatform(e.platform),
                source: safeEscalationSource(e.source),
                senderName: e.senderName || '',
                phone: e.phone || '',
                category: safeEscalationCategory(e.category),
                customerMessage: e.customerMessage || '',
                replyMessage: e.replyMessage || '',
                matchedProductName: e.matchedProductName ?? null,
                status: safeEscalationStatus(e.status),
                teamNote: e.teamNote || '',
              };
            })
            .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
          callbacks.onEscalations?.(rows);
        },
        (err) => callbacks.onError?.(err)
      )
    );
  }

  if (callbacks.onCustomers) {
    const custQ = query(
      collection(db, 'shops', ownerId, 'customers'),
      where('ownerId', '==', ownerId),
      limit(MAX_SYNC_CUSTOMERS)
    );
    unsubs.push(
      onSnapshot(
        custQ,
        (snap) => {
          if (snap.metadata.hasPendingWrites) return;
          const rows: CustomerProfile[] = snap.docs
            .map((d) => {
              const c = d.data() as CustomerProfile;
              return {
                key: c.key || d.id,
                displayName: c.displayName || '',
                platform: safePlatform(c.platform),
                phone: c.phone || '',
                address: c.address || '',
                firstSeenAt: c.firstSeenAt || '',
                lastSeenAt: c.lastSeenAt || '',
                totalMessages: Number(c.totalMessages) || 0,
                messages: Array.isArray(c.messages) ? c.messages : [],
              };
            })
            .sort((a, b) => String(b.lastSeenAt || '').localeCompare(String(a.lastSeenAt || '')));
          callbacks.onCustomers?.(rows);
        },
        (err) => callbacks.onError?.(err)
      )
    );
  }

  if (callbacks.onWholesale) {
    const wsRef = doc(db, 'shops', ownerId, 'wholesale', 'config');
    unsubs.push(
      onSnapshot(
        wsRef,
        async (snap) => {
          if (!snap.exists() || snap.metadata.hasPendingWrites) return;
          const data = snap.data();
          const { normalizeWholesaleConfig } = await import('../utils/wholesale');
          const norm = normalizeWholesaleConfig(data);
          if (data.updatedAt && typeof data.updatedAt.toDate === 'function') {
            norm.updatedAt = data.updatedAt.toDate().toISOString();
          }
          callbacks.onWholesale?.(norm);
        },
        (err) => callbacks.onError?.(err)
      )
    );
  }

  if (callbacks.onInventory) {
    const invRef = doc(db, 'shops', ownerId, 'inventory', 'config');
    unsubs.push(
      onSnapshot(
        invRef,
        async (snap) => {
          if (!snap.exists() || snap.metadata.hasPendingWrites) return;
          const data = snap.data();
          const { normalizeInventoryConfig } = await import('../utils/inventory');
          const norm = normalizeInventoryConfig(data);
          if (data.updatedAt && typeof data.updatedAt.toDate === 'function') {
            norm.updatedAt = data.updatedAt.toDate().toISOString();
          }
          callbacks.onInventory?.(norm);
        },
        (err) => callbacks.onError?.(err)
      )
    );
  }

  if (canReadFinance && callbacks.onFinance) {
    const finRef = doc(db, 'shops', ownerId, 'finance', 'config');
    unsubs.push(
      onSnapshot(
        finRef,
        async (snap) => {
          if (!snap.exists() || snap.metadata.hasPendingWrites) return;
          const data = snap.data();
          const { normalizeProfitLossConfig } = await import('../utils/profitLoss');
          const norm = normalizeProfitLossConfig(data);
          if (data.updatedAt && typeof data.updatedAt.toDate === 'function') {
            norm.updatedAt = data.updatedAt.toDate().toISOString();
          }
          callbacks.onFinance?.(norm);
        },
        (err) => callbacks.onError?.(err)
      )
    );
  }

  if (canReadFinance && callbacks.onAuditLogs) {
    const audQ = query(
      collection(db, 'shops', ownerId, 'auditLogs'),
      where('ownerId', '==', ownerId),
      limit(120)
    );
    unsubs.push(
      onSnapshot(
        audQ,
        (snap) => {
          const rows: import('../types').AuditLogEntry[] = snap.docs
            .map((d) => {
              const x = d.data();
              const areaRaw = String(x.area || 'settings');
              return {
                id: String(x.id || d.id),
                timestamp: String(x.timestamp || ''),
                area: (VALID_AUDIT_AREAS.has(areaRaw) ? areaRaw : 'settings') as import('../types').AuditLogArea,
                action: String(x.action || 'updated'),
                actorEmail: String(x.actorEmail || ''),
                actorRole: safeAuditRole(x.actorRole),
                summary: String(x.summary || ''),
                ...(typeof x.beforeSummary === 'string' && x.beforeSummary
                  ? { beforeSummary: x.beforeSummary }
                  : {}),
                ...(typeof x.afterSummary === 'string' && x.afterSummary
                  ? { afterSummary: x.afterSummary }
                  : {}),
              };
            })
            .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
          callbacks.onAuditLogs?.(rows);
        },
        (err) => callbacks.onError?.(err)
      )
    );
  }

  return () => {
    for (const u of unsubs) {
      try {
        u();
      } catch {
        // ignore unsubscribe errors
      }
    }
  };
}


