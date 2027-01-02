import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import type { ReadableStream as NodeReadableStream } from 'stream/web';
import express, { type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { buildAndroidProjectZip } from './server-android-template';
import { verifyFirebaseIdToken, type VerifiedFirebaseUser } from './server-auth';
import {
  loadStoreFromPostgres,
  persistStoreToPostgres,
  upsertAuthUser,
  type PersistedStorePayload,
} from './src/db/storeRepo.ts';
import {
  DEFAULT_FULL_AI_BEHAVIOR_INSTRUCTIONS,
  GEMINI_TEXT_FALLBACK_MODELS,
  bnDigitsToAscii,
  callOpenAiCompatibleProvider,
  classifyNonReplyableSystemEvent,
  clearAiHealthCooldowns,
  detectCancelRequest,
  detectQuantityChange,
  enforceFonyBazarReplyPolicy,
  extractRequestedQuantity,
  filterRetailSafeProducts,
  findBestMatchingProduct,
  findRequestedProductInComplaint,
  formatSpacedCatalogReply,
  getAiProvidersStatus,
  isAckOrClosingMessage,
  isAiModelInCooldown,
  isExplicitAddToExistingOrder,
  isNewOrderActionPhrase,
  isQuestionOrChitchatMessage,
  isReuseSavedAddressIntent,
  isWrongProductComplaint,
  orderContainsProduct,
  recordAiAttemptFailure,
  recordAiAttemptSuccess,
  resolveContextProductFromHistory,
  tryLocalZeroTokenReply,
  withAiTimeout,
} from './server-ai-engine';
import {
  FONY_BAZAR_BRAND,
  FONY_BAZAR_KNOWLEDGE_PARAGRAPH,
  FONY_BAZAR_PRODUCTS,
  analyzeMoqInquiry,
  buildMixed10kgAcceptedMessage,
  buildVerifiedMoqContextForAi,
  extractOrderItemsFromText,
  formatMoqSummaryReply,
  formatNumberBn,
  formatQtyDisplay,
  parseProductMoqSpec,
  resolveVariantPriceForCartItem,
  validateMoqOrder,
} from './server-moq-engine';
import {
  type CourierBreakdownItem,
  type CourierTrackingSyncResult,
  type ExternalIntegrationsStore,
  createDefaultExternalIntegrations,
  dispatchOrderViaCourierApi,
  fetchCourierTrackingStatus,
  fetchMultiCourierFraudCheck,
  fetchSteadfastFraudCheck,
  formatTelegramOrderMessage,
  getPublicIntegrationsStatus,
  hasCourierTrackingCredentials,
  hasConfiguredExternalIntegrations,
  interpretCourierStatus,
  normalizeExternalIntegrations,
  sendTelegramAlert,
  testCourierConnection,
  testMultiCourierFraudChecker,
} from './server-integrations';
import {
  cleanCustomerNameAndPhone,
  cleanProfileNameText,
  extractBdPhoneFromText,
  extractCustomerNameFromText,
  getEffectiveOrderItems,
  isPhoneLikeName,
  isPlaceholderCustomerName,
  normalizeBdPhoneLocal,
  stripBdPhonesFromText,
} from './src/utils/contact';
import {
  DEFAULT_WHOLESALE_CONFIG,
  buildRetailWholesaleMentionNotice,
  buildWholesaleCatalogReply,
  buildWholesaleContextForAi,
  isExplicitWholesaleIntent,
  normalizeWholesaleConfig,
} from './src/utils/wholesale';
import {
  DEFAULT_PROFIT_LOSS_CONFIG,
  getDhakaDateKey,
  getUniversalCostAtDate,
  normalizeProfitLossConfig,
} from './src/utils/profitLoss';
import {
  resolveOrderPaymentBreakdown,
  sanitizePaymentMethod,
  sanitizePaymentType,
} from './src/utils/payment';
import {
  DEFAULT_INVENTORY_CONFIG,
  MAX_INVENTORY_MOVEMENTS,
  MAX_INVENTORY_PAYMENTS,
  MAX_INVENTORY_PURCHASES,
  MAX_INVENTORY_RETURNS,
  MAX_INVENTORY_SUPPLIERS,
  applyOrderDeduction,
  deleteOrderPurchaseAtomic,
  getDhakaDateStr,
  getOrCreateItemState,
  inferProductUnit,
  normalizeInventoryConfig,
  restoreCancelledOrder,
  roundMoney,
  roundQty,
  sanitizeInventoryUnit,
  sanitizeReturnDisposition,
  sanitizeSourcingSource,
  sanitizeStockMode,
  suggestProductBuyCost,
  upsertOrderPurchaseAtomic,
} from './src/utils/inventory';
import {
  computeDeliveryCharge,
  computeDeliveryChargePair,
  formatDeliveryPolicySummaryBn,
  parseFreeformDeliveryPolicy,
  upsertDeliveryPolicyInParagraph,
  upsertDeliveryPolicyParagraph,
  upsertDeliveryReplyTemplates,
} from './src/utils/delivery';
import {
  getAdvancedOptionsFromSettings,
  parseAdvancedAutomationOptions,
  upsertAdvancedAutomationOptions,
} from './src/utils/advancedSettings';
import type {
  AiProviderId,
  CourierProviderId,
  BackupSnapshotInfo,
  BackupStatusPayload,
  CustomerHistoryMessage,
  CustomerInteractionLog,
  CustomerProfile,
  Escalation,
  EscalationCategory,
  EscalationStatus,
  IntegrationReadiness,
  Order,
  OrderItem,
  OrderStatus,
  PhoneBridgeConfig,
  Platform,
  Product,
  QuickReplyRule,
  ReplyLog,
  ReplyStats,
  StoreSettings,
  TeamMember,
  UserRole,
  WorkspaceStatus,
  WorkspaceSummary,
} from './src/types';

const PRIMARY_OWNER_EMAIL = (
  process.env.ADMIN_OWNER_EMAIL?.trim() || 'techpointitbd@gmail.com'
).toLowerCase();
const DEFAULT_WORKSPACE_ID = 'main-shop';

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');
const STORE_BACKUP_FILE = path.join(DATA_DIR, 'store.backup.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const MAX_LOGS = 200;
const MAX_ORDERS = 2500;
const MAX_ESCALATIONS = 300;
const MAX_CUSTOMERS = 5000;
const MAX_AUDIT_LOGS = 300;
const MAX_CUSTOMER_MESSAGES = 60;
const CONVERSATION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days persistent memory
const MAX_CONVERSATION_TURNS = 30;

interface ConversationTurn {
  role: 'customer' | 'assistant';
  text: string;
}

interface MetaStoredPage {
  id: string;
  name: string;
  accessToken: string;
  enabled: boolean;
  subscribed: boolean;
  connectedAt: string;
  lastEventAt: string | null;
  lastError: string | null;
}

interface MetaCloudStore {
  verifyToken: string;
  pages: MetaStoredPage[];
  whatsappPhoneNumberId?: string;
  whatsappAccessToken?: string;
  lastVerifyAt: string | null;
  verifyCount: number;
  lastVerifyError: string | null;
  lastWebhookAt: string | null;
  webhookCount: number;
  lastWebhookObject: string | null;
  lastWebhookPageId: string | null;
  lastWebhookSummary: string | null;
}

function createDefaultMetaCloud(): MetaCloudStore {
  return {
    verifyToken: `barta_${crypto.randomBytes(12).toString('hex')}`,
    pages: [],
    whatsappPhoneNumberId: '',
    whatsappAccessToken: '',
    lastVerifyAt: null,
    verifyCount: 0,
    lastVerifyError: null,
    lastWebhookAt: null,
    webhookCount: 0,
    lastWebhookObject: null,
    lastWebhookPageId: null,
    lastWebhookSummary: null,
  };
}

interface StoreData {
  products: Product[];
  settings: StoreSettings;
  logs: ReplyLog[];
  orders: Order[];
  escalations: Escalation[];
  customers: Record<string, CustomerProfile>;
  orderCounter: number;
  phoneBridge: PhoneBridgeConfig;
  teamMembers: TeamMember[];
  workspaces: WorkspaceSummary[];
  replyStats: ReplyStats;
  metaCloud: MetaCloudStore;
  integrations: ExternalIntegrationsStore;
  deletedProductIds?: string[];
  deletedOrderIds?: string[];
  wholesaleConfig?: import('./src/types').WholesaleConfig;
  inventoryConfig?: import('./src/types').InventoryConfig;
  financeConfig?: import('./src/types').ProfitLossConfig;
  auditLogs?: import('./src/types').AuditLogEntry[];
  ownerUid?: string;
}

function createDefaultReplyStats(): ReplyStats {
  return {
    localRepliesCount: 0,
    aiRepliesCount: 0,
    fallbackRepliesCount: 0,
    lastProvider: 'gemini',
  };
}

function createDefaultTeamMembers(): TeamMember[] {
  return [
    {
      email: PRIMARY_OWNER_EMAIL,
      displayName: 'মূল অ্যাডমিন',
      role: 'owner',
      active: true,
      addedBy: PRIMARY_OWNER_EMAIL,
      createdAt: '2025-01-01T00:00:00.000Z',
    },
  ];
}

function todayIsoDate(): string {
  // Use Asia/Dhaka date so expiry reminders match Bangladesh shop calendar dates
  const nowDhaka = new Date(Date.now() + 6 * 60 * 60 * 1000);
  return nowDhaka.toISOString().slice(0, 10);
}

function addDaysToIsoDate(baseIso: string, days: number): string {
  const safeBase = /^\d{4}-\d{2}-\d{2}$/.test(baseIso) ? baseIso : todayIsoDate();
  const [y, m, d] = safeBase.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + Math.round(days));
  return dt.toISOString().slice(0, 10);
}

function normalizeIsoDate(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : '';
}

function normalizeWorkspaceStatus(raw: unknown, active: boolean): WorkspaceStatus {
  if (raw === 'active' || raw === 'paused' || raw === 'suspended') return raw;
  return active ? 'active' : 'paused';
}

function generateShopAccessToken(): string {
  return `shop_${crypto.randomBytes(24).toString('hex')}`;
}

function isValidShopAccessToken(raw: unknown): raw is string {
  return typeof raw === 'string' && /^shop_[a-fA-F0-9]{24,96}$/.test(raw.trim());
}

function normalizeWorkspace(raw: Partial<WorkspaceSummary>): WorkspaceSummary {
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `shop-${crypto.randomBytes(4).toString('hex')}`;
  const isPrimary = id === DEFAULT_WORKSPACE_ID;
  const active = raw.status ? raw.status === 'active' : raw.active !== false;
  const status = normalizeWorkspaceStatus(raw.status, active);
  const accessToken = isPrimary
    ? undefined
    : isValidShopAccessToken(raw.accessToken)
      ? raw.accessToken.trim()
      : generateShopAccessToken();
  return {
    id,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 80) : 'নতুন শপ',
    ownerEmail: typeof raw.ownerEmail === 'string' ? raw.ownerEmail.trim().toLowerCase() : '',
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : new Date().toISOString(),
    active: status === 'active',
    phone: typeof raw.phone === 'string' ? raw.phone.trim().slice(0, 30) : '',
    planName: typeof raw.planName === 'string' && raw.planName.trim() ? raw.planName.trim().slice(0, 40) : 'মাসিক প্রো',
    monthlyFee: Math.max(0, Math.round(Number(raw.monthlyFee) || 0)),
    balanceDue: Math.max(0, Math.round(Number(raw.balanceDue) || 0)),
    totalPaid: Math.max(0, Math.round(Number(raw.totalPaid) || 0)),
    ...(typeof raw.lastPaymentAt === 'string' && raw.lastPaymentAt ? { lastPaymentAt: raw.lastPaymentAt } : {}),
    ...(typeof raw.lastPaymentNote === 'string' && raw.lastPaymentNote ? { lastPaymentNote: raw.lastPaymentNote.slice(0, 160) } : {}),
    expiresAt: normalizeIsoDate(raw.expiresAt),
    reminderDaysBefore: Math.min(60, Math.max(0, Math.round(Number(raw.reminderDaysBefore ?? 7)))),
    autoSuspendOnExpiry: raw.autoSuspendOnExpiry !== false,
    status,
    notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 400) : '',
    ...(typeof raw.lastReminderSentAt === 'string' && raw.lastReminderSentAt ? { lastReminderSentAt: raw.lastReminderSentAt } : {}),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    ...(accessToken ? { accessToken } : {}),
  };
}

function createDefaultWorkspaces(): WorkspaceSummary[] {
  return [
    normalizeWorkspace({
      id: DEFAULT_WORKSPACE_ID,
      name: 'মূল শপ',
      ownerEmail: PRIMARY_OWNER_EMAIL,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '',
      active: true,
      planName: 'মূল মালিক (লাইফটাইম)',
      monthlyFee: 0,
      balanceDue: 0,
      totalPaid: 0,
      expiresAt: '',
      reminderDaysBefore: 7,
      autoSuspendOnExpiry: false,
      status: 'active',
    }),
  ];
}

function createDefaultPhoneBridge(): PhoneBridgeConfig {
  return {
    enabled: true,
    pairingToken: crypto.randomBytes(12).toString('hex'),
    ignoreGroups: true,
    cooldownSeconds: 0,
    allowWhatsapp: false,
    allowWhatsappBusiness: true,
    allowMessenger: false,
    allowMetaBusiness: true,
    allowedPages: '',
    ignoredContacts: '',
    lastPingAt: null,
    lastSender: null,
    lastApp: null,
    updatedAt: '',
  };
}

const DEFAULT_STORE: StoreData = {
  // Never ship hardcoded demo products — real catalog data always restores from permanent cloud storage
  products: [],
  settings: {
    shopName: 'বার্তা অটো',
    deliveryInsideDhaka: 70,
    deliveryOutsideDhaka: 130,
    deliveryTime: 'ঢাকার ভেতরে ২৪ ঘণ্টা এবং ঢাকার বাইরে ২–৩ কার্যদিবস',
    paymentMethods: 'ক্যাশ অন ডেলিভারি (পণ্য দেখে পেমেন্ট), বিকাশ এবং নগদ',
    orderPhone: '',
    replyTone: 'friendly',
    fallbackInstruction:
      'অর্ডার কনফার্ম করতে কাস্টমারের নাম, পূর্ণ ঠিকানা এবং মোবাইল নম্বর চাইতে হবে। কোনো প্রোডাক্ট স্টকে না থাকলে তা নম্রভাবে জানিয়ে প্রি-অর্ডার বা বিকল্প প্রোডাক্টের কথা বলবেন।',
    knowledgeParagraph: '',
    autoReplyEnabled: true,
    zeroTokenEnabled: true,
    quickReplies: [],
    preferredAiOrder: ['gemini', 'openrouter', 'groq', 'openai', 'deepseek'],
    updatedAt: '',
  },
  logs: [],
  orders: [],
  escalations: [],
  customers: {},
  orderCounter: 1001,
  phoneBridge: createDefaultPhoneBridge(),
  teamMembers: createDefaultTeamMembers(),
  workspaces: createDefaultWorkspaces(),
  replyStats: createDefaultReplyStats(),
  metaCloud: createDefaultMetaCloud(),
  integrations: createDefaultExternalIntegrations(),
  deletedProductIds: [],
  deletedOrderIds: [],
  wholesaleConfig: structuredClone(DEFAULT_WHOLESALE_CONFIG),
  inventoryConfig: structuredClone(DEFAULT_INVENTORY_CONFIG),
  financeConfig: structuredClone(DEFAULT_PROFIT_LOSS_CONFIG),
  auditLogs: [],
};

function ensureStoreFile(): StoreData {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(STORE_FILE)) {
      if (fs.existsSync(STORE_BACKUP_FILE)) {
        const backupRaw = fs.readFileSync(STORE_BACKUP_FILE, 'utf-8');
        JSON.parse(backupRaw); // validate JSON before restoring
        fs.writeFileSync(STORE_FILE, backupRaw, 'utf-8');
      } else {
        const fresh = structuredClone(DEFAULT_STORE);
        fresh.phoneBridge = createDefaultPhoneBridge();
        fs.writeFileSync(STORE_FILE, JSON.stringify(fresh, null, 2), 'utf-8');
        fs.writeFileSync(STORE_BACKUP_FILE, JSON.stringify(fresh, null, 2), 'utf-8');
        return fresh;
      }
    }
    let raw = fs.readFileSync(STORE_FILE, 'utf-8');
    let parsed: Partial<StoreData>;
    try {
      parsed = JSON.parse(raw) as Partial<StoreData>;
    } catch {
      if (fs.existsSync(STORE_BACKUP_FILE)) {
        console.error('Primary store.json corrupted; recovering automatically from store.backup.json');
        raw = fs.readFileSync(STORE_BACKUP_FILE, 'utf-8');
        parsed = JSON.parse(raw) as Partial<StoreData>;
        fs.writeFileSync(STORE_FILE, raw, 'utf-8');
      } else {
        throw new Error('store.json corrupted and no backup copy found');
      }
    }
    const bridge = parsed.phoneBridge
      ? {
          ...createDefaultPhoneBridge(),
          ...parsed.phoneBridge,
          allowWhatsapp: false,
          allowMessenger: false,
          allowMetaBusiness: parsed.phoneBridge.allowMetaBusiness !== false,
        }
      : createDefaultPhoneBridge();
    if (!bridge.pairingToken) {
      bridge.pairingToken = crypto.randomBytes(12).toString('hex');
    }
    const teamMembers =
      Array.isArray(parsed.teamMembers) && parsed.teamMembers.length > 0
        ? parsed.teamMembers
        : createDefaultTeamMembers();
    if (!teamMembers.some((m) => m.email.toLowerCase() === PRIMARY_OWNER_EMAIL)) {
      teamMembers.unshift(createDefaultTeamMembers()[0]);
    }
    return {
      products: Array.isArray(parsed.products) ? parsed.products : structuredClone(DEFAULT_STORE.products),
      settings: parsed.settings
        ? {
            ...DEFAULT_STORE.settings,
            ...parsed.settings,
            knowledgeParagraph: parsed.settings.knowledgeParagraph || '',
            zeroTokenEnabled: parsed.settings.zeroTokenEnabled !== false,
            quickReplies: Array.isArray(parsed.settings.quickReplies) ? parsed.settings.quickReplies : [],
            preferredAiOrder:
              Array.isArray(parsed.settings.preferredAiOrder) && parsed.settings.preferredAiOrder.length > 0
                ? parsed.settings.preferredAiOrder
                : ['gemini', 'openrouter', 'groq', 'openai', 'deepseek'],
          }
        : structuredClone(DEFAULT_STORE.settings),
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      escalations: Array.isArray(parsed.escalations) ? parsed.escalations : [],
      customers: parsed.customers && typeof parsed.customers === 'object' && !Array.isArray(parsed.customers) ? parsed.customers : {},
      orderCounter: typeof parsed.orderCounter === 'number' && parsed.orderCounter >= 1001 ? parsed.orderCounter : 1001,
      phoneBridge: bridge,
      teamMembers,
      workspaces:
        Array.isArray(parsed.workspaces) && parsed.workspaces.length > 0
          ? parsed.workspaces.map((w) => normalizeWorkspace(w))
          : createDefaultWorkspaces(),
      replyStats: parsed.replyStats
        ? { ...createDefaultReplyStats(), ...parsed.replyStats }
        : createDefaultReplyStats(),
      metaCloud: parsed.metaCloud && typeof parsed.metaCloud === 'object'
        ? {
            verifyToken:
              typeof parsed.metaCloud.verifyToken === 'string' && parsed.metaCloud.verifyToken.trim().length >= 8
                ? parsed.metaCloud.verifyToken.trim()
                : createDefaultMetaCloud().verifyToken,
            pages: Array.isArray(parsed.metaCloud.pages)
              ? parsed.metaCloud.pages.filter((p): p is MetaStoredPage => Boolean(p && p.id && p.accessToken))
              : [],
            whatsappPhoneNumberId:
              typeof parsed.metaCloud.whatsappPhoneNumberId === 'string'
                ? parsed.metaCloud.whatsappPhoneNumberId.trim()
                : '',
            whatsappAccessToken:
              typeof parsed.metaCloud.whatsappAccessToken === 'string'
                ? parsed.metaCloud.whatsappAccessToken.trim()
                : '',
            lastVerifyAt: typeof parsed.metaCloud.lastVerifyAt === 'string' ? parsed.metaCloud.lastVerifyAt : null,
            verifyCount: typeof parsed.metaCloud.verifyCount === 'number' ? parsed.metaCloud.verifyCount : 0,
            lastVerifyError: typeof parsed.metaCloud.lastVerifyError === 'string' ? parsed.metaCloud.lastVerifyError : null,
            lastWebhookAt: typeof parsed.metaCloud.lastWebhookAt === 'string' ? parsed.metaCloud.lastWebhookAt : null,
            webhookCount: typeof parsed.metaCloud.webhookCount === 'number' ? parsed.metaCloud.webhookCount : 0,
            lastWebhookObject: typeof parsed.metaCloud.lastWebhookObject === 'string' ? parsed.metaCloud.lastWebhookObject : null,
            lastWebhookPageId: typeof parsed.metaCloud.lastWebhookPageId === 'string' ? parsed.metaCloud.lastWebhookPageId : null,
            lastWebhookSummary: typeof parsed.metaCloud.lastWebhookSummary === 'string' ? parsed.metaCloud.lastWebhookSummary : null,
          }
        : createDefaultMetaCloud(),
      integrations: normalizeExternalIntegrations(parsed.integrations),
      deletedProductIds: Array.isArray(parsed.deletedProductIds)
        ? parsed.deletedProductIds.map((x) => String(x || '')).filter(Boolean).slice(-500)
        : [],
      deletedOrderIds: Array.isArray(parsed.deletedOrderIds)
        ? parsed.deletedOrderIds.map((x) => String(x || '')).filter(Boolean).slice(-500)
        : [],
      wholesaleConfig: normalizeWholesaleConfig(parsed.wholesaleConfig),
      inventoryConfig: normalizeInventoryConfig(parsed.inventoryConfig),
      financeConfig: normalizeProfitLossConfig(parsed.financeConfig),
      auditLogs: Array.isArray(parsed.auditLogs)
        ? parsed.auditLogs.slice(0, MAX_AUDIT_LOGS)
        : [],
      ownerUid: typeof parsed.ownerUid === 'string' ? parsed.ownerUid.trim() : '',
    };
  } catch (err) {
    console.error('Failed to read store.json, using defaults:', err);
    return structuredClone(DEFAULT_STORE);
  }
}

let store: StoreData = ensureStoreFile();

function cleanParsedCustomerName(raw?: string | null): string {
  let s = String(raw || '').trim();
  if (!s) return '';
  s = s.replace(/^[•\-*\s]+/, '');
  // Strip leading label (with or without colon)
  s = s.replace(/^(?:কাস্টমার(?:ের)?\s*নাম|নাম|name)\s*[:\-–=]?\s+/i, '');
  // Stop before any inline next field label (address, phone, note, discount, delivery, or BD phone)
  s = s.split(/\s+(?:ডেলিভারি\s*ঠিকানা|ঠিকানা|address|লোকেশন|location|মোবাইল(?:\s*নম্বর|\s*নাম্বার)?|ফোন(?:\s*নম্বর|\s*নাম্বার)?|phone|নম্বর|নাম্বার|বিশেষ\s*নোট|নোট|note|ডিসকাউন্ট|ছাড়|discount|ডেলিভারি\s*চার্জ)(?=\s|$|[:\-–=.,;|।])/i)[0];
  s = s.split(/(?:\+?88)?0?1[3-9]\d{8}|(?:০১)[৩-৯][০-৯]{8}/)[0];
  // Stop at trailing punctuation / separators
  s = s.replace(/[,;|।\-–:]+$/g, '').trim();
  // Reject if what's left is purely digits/phone or address keywords
  if (/^\d{6,}$/.test(bnDigitsToAscii(s).replace(/\D+/g, ''))) return '';
  return s.slice(0, 80);
}

function cleanParsedAddress(raw?: string | null): string {
  let s = String(raw || '').trim();
  if (!s) return '';
  s = s.replace(/^[•\-*\s]+/, '');
  // Strip leading label (repeatedly if duplicated like "ঠিকানা: ঠিকানা ...")
  s = s.replace(/^(?:(?:ডেলিভারি\s*ঠিকানা|ঠিকানা|address|লোকেশন|location)\s*[:\-–=]?\s+)+/i, '');
  // Stop before inline phone/note/discount/delivery labels
  s = s.split(/\s+(?:মোবাইল(?:\s*নম্বর|\s*নাম্বার)?|ফোন(?:\s*নম্বর|\s*নাম্বার)?|phone|নম্বর|নাম্বার|কাস্টমার(?:ের)?\s*নাম|বিশেষ\s*নোট|নোট|note|ডিসকাউন্ট|ছাড়|discount|ডেলিভারি\s*চার্জ)(?=\s|$|[:\-–=.,;|।])/i)[0];
  s = stripBdPhonesFromText(s);
  s = s.replace(/[,;|।\-–:\s]+$/g, '').replace(/\s{2,}/g, ' ').trim();
  return s.slice(0, 260);
}

function syncOrderCounterAndDeduplicateCodes(): boolean {
  let maxNum = 1000;
  for (const o of store.orders) {
    const m = String(o.orderCode || '').match(/(\d+)$/);
    if (m?.[1]) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  let changed = false;
  if (!Number.isFinite(store.orderCounter) || store.orderCounter <= maxNum) {
    store.orderCounter = maxNum + 1;
    changed = true;
  }

  // Repair duplicate orderCode entries: orders with courier consignment/tracking (or oldest) KEEP their code.
  const byCode = new Map<string, Order[]>();
  for (const o of store.orders) {
    const code = String(o.orderCode || '').trim().toUpperCase();
    if (!code) continue;
    const arr = byCode.get(code) || [];
    arr.push(o);
    byCode.set(code, arr);
  }
  for (const [, dupes] of byCode) {
    if (dupes.length <= 1) continue;
    dupes.sort((a, b) => {
      const aHasCourier = Boolean(a.consignmentId || a.trackingCode);
      const bHasCourier = Boolean(b.consignmentId || b.trackingCode);
      if (aHasCourier !== bHasCourier) return aHasCourier ? -1 : 1;
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });
    // Keep dupes[0] unchanged; assign unique sequential codes to dupes[1..]
    for (let i = 1; i < dupes.length; i++) {
      dupes[i].orderCode = `ORD-${store.orderCounter}`;
      store.orderCounter += 1;
      changed = true;
    }
  }

  // Gently clean any order where inline "ঠিকানা" leaked into customerName or duplicated at start of address
  for (const o of store.orders) {
    const rawName = String(o.customerName || '');
    if (/\s+ঠিকানা\s+/i.test(rawName)) {
      const splitIdx = rawName.search(/\s+ঠিকানা\s+/i);
      const extractedName = cleanParsedCustomerName(rawName.slice(0, splitIdx));
      const extractedAddr = cleanParsedAddress(rawName.slice(splitIdx));
      if (extractedName && extractedName !== o.customerName) {
        o.customerName = extractedName;
        changed = true;
      }
      if (!o.address && extractedAddr) {
        o.address = extractedAddr;
        changed = true;
      }
    }
    const cleanedAddr = cleanParsedAddress(o.address);
    if (cleanedAddr && cleanedAddr !== o.address && /^(?:ডেলিভারি\s*ঠিকানা|ঠিকানা|address)\s*[:\-–=]?\s+/i.test(o.address || '')) {
      o.address = cleanedAddr;
      changed = true;
    }
  }

  return changed;
}

function allocateUniqueOrderCode(): string {
  const existingCodes = new Set(
    store.orders.map((o) => String(o.orderCode || '').trim().toUpperCase())
  );
  let maxNum = Math.max(1000, (Number(store.orderCounter) || 1001) - 1);
  for (const code of existingCodes) {
    const m = code.match(/(\d+)$/);
    if (m?.[1]) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  let candidate = maxNum + 1;
  while (existingCodes.has(`ORD-${candidate}`)) {
    candidate += 1;
  }
  store.orderCounter = candidate + 1;
  return `ORD-${candidate}`;
}

if (syncOrderCounterAndDeduplicateCodes()) {
  saveStore();
}

function sanitizeCustomerProfile(c: CustomerProfile): { profile: CustomerProfile; changed: boolean } {
  const cleaned = cleanCustomerNameAndPhone(c.displayName, c.phone, c.whatsappProfileName);
  const nextDisplay = cleaned.displayName;
  const nextPhone = cleaned.phone;
  const nextWa = cleaned.whatsappProfileName;
  const nextConfirmed =
    Boolean(c.nameConfirmedInChat) &&
    !cleaned.nameIsPlaceholder &&
    !isPhoneLikeName(c.displayName);
  const changed =
    nextDisplay !== (c.displayName || '') ||
    nextPhone !== (c.phone || '') ||
    nextWa !== (c.whatsappProfileName || '') ||
    nextConfirmed !== Boolean(c.nameConfirmedInChat);
  if (!changed) return { profile: c, changed: false };
  return {
    profile: {
      ...c,
      displayName: nextDisplay,
      phone: nextPhone,
      whatsappProfileName: nextWa,
      nameConfirmedInChat: nextConfirmed,
    },
    changed: true,
  };
}

// Persist auto-generated shop access tokens and healed customer name/phone records once on startup
try {
  let needsCustomerHealSave = false;
  for (const [k, c] of Object.entries(store.customers)) {
    if (!c || typeof c !== 'object') continue;
    const res = sanitizeCustomerProfile(c);
    if (res.changed) {
      store.customers[k] = res.profile;
      needsCustomerHealSave = true;
    }
  }
  if (fs.existsSync(STORE_FILE)) {
    const rawOnDisk = JSON.parse(fs.readFileSync(STORE_FILE, 'utf-8')) as Partial<StoreData>;
    const rawWorkspaces = Array.isArray(rawOnDisk.workspaces) ? rawOnDisk.workspaces : [];
    const needsTokenSave = rawWorkspaces.some(
      (w) => w.id !== DEFAULT_WORKSPACE_ID && !isValidShopAccessToken(w.accessToken)
    );
    const needsMetaSave =
      !rawOnDisk.metaCloud ||
      typeof rawOnDisk.metaCloud.verifyToken !== 'string' ||
      rawOnDisk.metaCloud.verifyToken.trim().length < 8;
    if (needsTokenSave || needsMetaSave || needsCustomerHealSave) {
      store.workspaces = store.workspaces.map((w) => normalizeWorkspace(w));
      fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), 'utf-8');
    }
  }
} catch (err) {
  console.error('Failed to persist startup store normalization:', err);
}

// In-memory dedup, per-sender cooldown & multi-turn conversation memory
const recentNotificationHashes = new Map<string, number>();
const senderLastReplyAt = new Map<string, number>();
const recentSkipLogHashes = new Map<string, number>();
const NOTIFICATION_BURST_DEBOUNCE_MS = 3200;
const pendingNotificationBursts = new Map<
  string,
  {
    messages: string[];
    timer: ReturnType<typeof setTimeout>;
    resolveLatest: (result: { mergedMessage: string | null }) => void;
    seq: number;
  }
>();
const conversationMemory = new Map<string, { lastAt: number; turns: ConversationTurn[] }>();
const recentAutoOrderKeys = new Map<string, number>();
const recentBotReplyFingerprints = new Map<string, number>();
const inFlightSenderLocks = new Map<string, Promise<unknown>>();

function normalizeEchoFingerprint(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
}

function recordOutgoingBotReplyFingerprint(senderKey: string, replyText: string): void {
  const fp = normalizeEchoFingerprint(replyText);
  if (!fp || fp.length < 6) return;
  if (recentBotReplyFingerprints.size > 600) recentBotReplyFingerprints.clear();
  recentBotReplyFingerprints.set(`${senderKey}|${fp}`, Date.now());
}

function isRecentOutgoingBotEcho(senderKey: string, incomingText: string): boolean {
  const fp = normalizeEchoFingerprint(incomingText);
  if (!fp || fp.length < 6) return false;
  const ts = recentBotReplyFingerprints.get(`${senderKey}|${fp}`);
  return Boolean(ts && Date.now() - ts < 45_000);
}

function findRecentDuplicateOrder(params: {
  phone: string;
  senderName?: string;
  productId?: string | null;
  productName: string;
  quantity: number;
  windowMs?: number;
}): Order | null {
  const windowMs = params.windowMs ?? 30 * 60 * 1000;
  const now = Date.now();
  const phoneKey = normalizeOrderPhoneKey(params.phone);
  const senderLow = (params.senderName || '').trim().toLowerCase();
  const targetNameLow = (params.productName || '').trim().toLowerCase();

  for (const o of store.orders) {
    if (!o || o.status === 'cancelled') continue;
    const createdMs = Date.parse(o.createdAt || '') || 0;
    if (!createdMs || now - createdMs > windowMs) continue;

    const orderPhoneKey = normalizeOrderPhoneKey(o.phone);
    const samePhone = phoneKey.length >= 10 && orderPhoneKey.length >= 10 && phoneKey === orderPhoneKey;
    const sameSender =
      senderLow.length >= 2 &&
      senderLow !== 'কাস্টমার' &&
      (o.senderName || '').trim().toLowerCase() === senderLow;
    if (!samePhone && !sameSender) continue;

    const oNameLow = (o.productName || '').trim().toLowerCase();
    const sameProduct =
      (params.productId && o.productId && params.productId === o.productId) ||
      (targetNameLow && oNameLow === targetNameLow);
    const sameQty = Math.abs((Number(o.quantity) || 1) - (Number(params.quantity) || 1)) < 0.01;
    if (sameProduct && sameQty) return o;
  }
  return null;
}

function logSkippedNotification(params: {
  platform: Platform;
  senderName: string;
  customerMessage: string;
  intent: string;
  errorMessage?: string;
}): void {
  const dedupKey = `${params.platform}|${params.senderName}|${params.intent}|${params.customerMessage.slice(0, 60)}`;
  const now = Date.now();
  const prev = recentSkipLogHashes.get(dedupKey);
  if (prev && now - prev < 10_000) return;
  if (recentSkipLogHashes.size > 400) recentSkipLogHashes.clear();
  recentSkipLogHashes.set(dedupKey, now);
  appendLog({
    id: `log-${crypto.randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
    platform: params.platform,
    source: 'phone_notification',
    senderName: params.senderName,
    customerMessage: params.customerMessage,
    replyMessage: '',
    matchedProductId: null,
    matchedProductName: null,
    intent: params.intent,
    latencyMs: 0,
    status: 'logged',
    ...(params.errorMessage ? { errorMessage: params.errorMessage } : {}),
  });
}

const sseClients = new Set<Response>();
let storeRevision = 1;
let dbHydrated = false;
let dbHydratePromise: Promise<void> | null = null;
let dbDirtyPending = false;
let dbPersistChain: Promise<void> = Promise.resolve();
const syncedUserKeys = new Set<string>();

function buildPersistedPayload(): PersistedStorePayload {
  return {
    products: store.products,
    settings: store.settings,
    logs: store.logs,
    orders: store.orders,
    escalations: store.escalations,
    customers: store.customers,
    orderCounter: store.orderCounter,
    phoneBridge: store.phoneBridge,
    teamMembers: store.teamMembers,
    workspaces: store.workspaces,
    replyStats: store.replyStats,
    metaCloud: store.metaCloud as unknown as Record<string, unknown>,
    integrations: store.integrations as unknown as Record<string, unknown>,
    deletedProductIds: Array.isArray(store.deletedProductIds) ? store.deletedProductIds : [],
    deletedOrderIds: Array.isArray(store.deletedOrderIds) ? store.deletedOrderIds : [],
    wholesaleConfig: normalizeWholesaleConfig(store.wholesaleConfig),
    inventoryConfig: normalizeInventoryConfig(store.inventoryConfig),
    financeConfig: normalizeProfitLossConfig(store.financeConfig),
    auditLogs: Array.isArray(store.auditLogs) ? store.auditLogs.slice(0, MAX_AUDIT_LOGS) : [],
    ownerUid: store.ownerUid || '',
  };
}

function broadcastLiveRevision(revision: number): void {
  const payload = `data: ${JSON.stringify({ type: 'revision', revision })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

async function ensureDbLoaded(): Promise<void> {
  if (dbHydrated) return;
  if (dbHydratePromise) return dbHydratePromise;
  dbHydratePromise = (async () => {
    const dbRes = await loadStoreFromPostgres();
    if (dbRes.exists) {
      const p = dbRes.payload;
      if (Array.isArray(p.products)) store.products = p.products;
      if (p.settings) store.settings = { ...DEFAULT_STORE.settings, ...p.settings };
      if (Array.isArray(p.logs)) store.logs = p.logs;
      if (Array.isArray(p.orders)) store.orders = p.orders;
      if (Array.isArray(p.escalations)) store.escalations = p.escalations;
      if (p.customers && typeof p.customers === 'object') store.customers = p.customers;
      if (typeof p.orderCounter === 'number' && p.orderCounter >= 1001) {
        store.orderCounter = p.orderCounter;
      }
      if (p.phoneBridge) store.phoneBridge = { ...createDefaultPhoneBridge(), ...p.phoneBridge };
      if (Array.isArray(p.teamMembers) && p.teamMembers.length > 0) {
        store.teamMembers = p.teamMembers;
      }
      if (!store.teamMembers.some((m) => m.email.toLowerCase() === PRIMARY_OWNER_EMAIL)) {
        store.teamMembers.unshift(createDefaultTeamMembers()[0]);
      }
      if (Array.isArray(p.workspaces) && p.workspaces.length > 0) {
        store.workspaces = p.workspaces.map((w) => normalizeWorkspace(w));
      }
      if (p.replyStats) store.replyStats = { ...createDefaultReplyStats(), ...p.replyStats };
      if (p.metaCloud && typeof p.metaCloud === 'object') {
        store.metaCloud = {
          ...createDefaultMetaCloud(),
          ...(p.metaCloud as unknown as Partial<MetaCloudStore>),
        };
      }
      if (p.integrations) {
        store.integrations = normalizeExternalIntegrations(
          p.integrations as unknown as Partial<ExternalIntegrationsStore>
        );
      }
      if (Array.isArray(p.deletedProductIds)) store.deletedProductIds = p.deletedProductIds;
      if (Array.isArray(p.deletedOrderIds)) store.deletedOrderIds = p.deletedOrderIds;
      if (p.wholesaleConfig) store.wholesaleConfig = normalizeWholesaleConfig(p.wholesaleConfig);
      if (p.inventoryConfig) store.inventoryConfig = normalizeInventoryConfig(p.inventoryConfig);
      if (p.financeConfig) store.financeConfig = normalizeProfitLossConfig(p.financeConfig);
      if (Array.isArray(p.auditLogs)) store.auditLogs = p.auditLogs.slice(0, MAX_AUDIT_LOGS);
      if (typeof p.ownerUid === 'string' && p.ownerUid) store.ownerUid = p.ownerUid;
      storeRevision = Math.max(storeRevision, dbRes.revision);
      syncOrderCounterAndDeduplicateCodes();
    } else {
      await persistStoreToPostgres(buildPersistedPayload(), storeRevision);
    }
    dbHydrated = true;
  })().catch((err) => {
    dbHydratePromise = null;
    throw err;
  });
  return dbHydratePromise;
}

async function flushStoreToDb(): Promise<void> {
  if (!dbDirtyPending) return;
  await dbPersistChain;
}

let lastDailyBackupDate = '';

function writeDailySnapshot(serialized: string, forceNewName = false): string {
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  }
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const fileName = forceNewName ? `store-manual-${stamp}.json` : `store-${dateStr}.json`;
  const target = path.join(BACKUP_DIR, fileName);
  fs.writeFileSync(target, serialized, 'utf-8');
  lastDailyBackupDate = dateStr;

  // Retain last 30 backup snapshot files automatically
  const files = fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith('.json') && f.startsWith('store-'))
    .sort()
    .reverse();
  for (const old of files.slice(30)) {
    try {
      fs.unlinkSync(path.join(BACKUP_DIR, old));
    } catch {
      // ignore cleanup errors
    }
  }
  return fileName;
}

function saveStore(): void {
  storeRevision += 1;
  const targetRevision = storeRevision;
  broadcastLiveRevision(targetRevision);

  if (dbHydrated) {
    dbDirtyPending = true;
    const snapshot = buildPersistedPayload();
    dbPersistChain = dbPersistChain
      .catch(() => {})
      .then(async () => {
        await persistStoreToPostgres(snapshot, targetRevision);
        dbDirtyPending = false;
      });
  }

  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const serialized = JSON.stringify(store, null, 2);
    const tmpFile = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, serialized, 'utf-8');
    fs.renameSync(tmpFile, STORE_FILE);
    const tmpBackup = `${STORE_BACKUP_FILE}.tmp`;
    fs.writeFileSync(tmpBackup, serialized, 'utf-8');
    fs.renameSync(tmpBackup, STORE_BACKUP_FILE);
    const todayStr = new Date().toISOString().slice(0, 10);
    if (lastDailyBackupDate !== todayStr) {
      writeDailySnapshot(serialized, false);
    }
  } catch (err) {
    console.error('Failed to persist local store fallback:', err);
  }
}

let courierAutoSyncRunning = false;

function applyCourierSyncResultToOrder(
  idx: number,
  live: Partial<CourierTrackingSyncResult> & { statusText: string }
): {
  order: Order;
  statusChanged: boolean;
  holdEntered: boolean;
  changed: boolean;
} {
  const existing = store.orders[idx];
  const savedMode: 'home' | 'point' | undefined =
    existing.courierDeliveryType ||
    (/পয়েন্ট ডেলিভারি|পয়েন্ট ডেলিভারি|point delivery/i.test(String(existing.courierStatus || ''))
      ? 'point'
      : /হোম ডেলিভারি|home delivery/i.test(String(existing.courierStatus || ''))
        ? 'home'
        : undefined);
  const modeSuffix =
    savedMode === 'point'
      ? ' · পয়েন্ট ডেলিভারি'
      : savedMode === 'home'
        ? ' · হোম ডেলিভারি'
        : '';
  const baseStatusText = String(live.statusText || existing.courierStatus || '').trim();
  const mergedStatus =
    baseStatusText &&
    modeSuffix &&
    !/(পয়েন্ট ডেলিভারি|পয়েন্ট ডেলিভারি|হোম ডেলিভারি)/i.test(baseStatusText)
      ? `${baseStatusText}${modeSuffix}`.slice(0, 120)
      : (baseStatusText || existing.courierStatus || '').slice(0, 120);

  let nextStatus: OrderStatus = existing.status;
  if (live.mappedOrderStatus === 'delivered') {
    nextStatus = 'delivered';
  } else if (live.mappedOrderStatus === 'cancelled') {
    nextStatus = 'cancelled';
  } else if (
    live.mappedOrderStatus === 'shipped' &&
    (existing.status === 'pending' || existing.status === 'confirmed') &&
    Boolean(live.trackingCode || live.consignmentId || existing.trackingCode || existing.consignmentId)
  ) {
    nextStatus = 'shipped';
  }

  const nextHold = Boolean(live.isHold && nextStatus !== 'delivered' && nextStatus !== 'cancelled');
  let nextHoldReason = '';
  if (nextHold) {
    nextHoldReason = String(live.holdReason || '').trim().slice(0, 300);
  } else if (nextStatus === 'delivered' && live.holdReason && /আংশিক/.test(baseStatusText)) {
    nextHoldReason = String(live.holdReason).trim().slice(0, 300);
  } else if (nextStatus === 'cancelled') {
    nextHoldReason = String(live.holdReason || existing.courierHoldReason || '').trim().slice(0, 300);
  }

  const nowIso = new Date().toISOString();
  const statusChanged = nextStatus !== existing.status;
  const holdEntered = !existing.courierHold && nextHold;
  const textChanged =
    mergedStatus !== (existing.courierStatus || '') ||
    nextHold !== Boolean(existing.courierHold) ||
    nextHoldReason !== (existing.courierHoldReason || '') ||
    (Boolean(live.consignmentId) && live.consignmentId !== (existing.consignmentId || '')) ||
    (Boolean(live.trackingCode) && live.trackingCode !== (existing.trackingCode || ''));

  const updated: Order = {
    ...existing,
    status: nextStatus,
    courierDeliveryType: savedMode,
    courierStatus: mergedStatus,
    courierHold: nextHold,
    courierHoldReason: nextHoldReason,
    courierSyncedAt: nowIso,
    consignmentId: live.consignmentId || existing.consignmentId || '',
    trackingCode: live.trackingCode || existing.trackingCode || '',
    cancelRequested: nextStatus === 'cancelled' ? false : existing.cancelRequested,
    updatedAt: statusChanged || textChanged ? nowIso : existing.updatedAt,
  };
  store.orders[idx] = updated;

  if (existing.status !== 'cancelled' && updated.status === 'cancelled') {
    const restored = restoreCancelledOrder(store.inventoryConfig, updated, store.products);
    if (restored.changed) store.inventoryConfig = restored.config;
  } else if (existing.status === 'cancelled' && updated.status !== 'cancelled') {
    const deducted = applyOrderDeduction(store.inventoryConfig, updated, store.products);
    if (deducted.changed) store.inventoryConfig = deducted.config;
  }

  if (
    store.integrations?.telegram?.enabled &&
    store.integrations.telegram.botToken &&
    store.integrations.telegram.chatId &&
    ((statusChanged && (nextStatus === 'delivered' || nextStatus === 'cancelled')) || holdEntered)
  ) {
    const headline = holdEntered
      ? '⚠️ কুরিয়ার পার্সেল হোল্ড / সমস্যা'
      : nextStatus === 'delivered'
        ? '✅ অর্ডার ডেলিভার্ড হয়েছে'
        : '❌ কুরিয়ার অর্ডার ক্যানসেল / রিটার্ন হয়েছে';
    const tgMsg = [
      `${headline} — ${store.settings.shopName}`,
      `অর্ডার নং: ${updated.orderCode}`,
      `কাস্টমার: ${updated.customerName} (${updated.phone})`,
      `কুরিয়ার: ${updated.courierName || 'কুরিয়ার'} · ${mergedStatus}`,
      nextHoldReason ? `কারণ/নোট: ${nextHoldReason}` : '',
      `বিল: ৳${updated.totalAmount}`,
    ]
      .filter(Boolean)
      .join('\n');
    void sendTelegramAlert(store.integrations, tgMsg).then(() => saveStore());
  }

  return {
    order: updated,
    statusChanged,
    holdEntered,
    changed: statusChanged || textChanged,
  };
}

async function syncActiveCourierOrdersBatch(options?: {
  limit?: number;
  minStaleMs?: number;
  force?: boolean;
}): Promise<{
  totalChecked: number;
  updatedCount: number;
  statusChangedCount: number;
  holdCount: number;
  errors: string[];
  skippedBusy: boolean;
}> {
  if (courierAutoSyncRunning) {
    return {
      totalChecked: 0,
      updatedCount: 0,
      statusChangedCount: 0,
      holdCount: 0,
      errors: [],
      skippedBusy: true,
    };
  }
  courierAutoSyncRunning = true;
  try {
    const limit = Math.max(1, Math.min(80, Number(options?.limit) || 25));
    const minStaleMs = Math.max(0, Number(options?.minStaleMs ?? 90_000));
    const force = Boolean(options?.force);
    const nowMs = Date.now();

    const candidates = store.orders
      .filter((o) => {
        if (o.status === 'delivered' || o.status === 'cancelled') return false;
        const isCourierActive =
          o.status === 'shipped' ||
          Boolean(o.trackingCode?.trim() || o.consignmentId?.trim());
        if (!isCourierActive) return false;
        if (!hasCourierTrackingCredentials(store.integrations, o)) return false;
        if (!force && o.courierSyncedAt) {
          const lastMs = Date.parse(o.courierSyncedAt);
          if (Number.isFinite(lastMs) && nowMs - lastMs < minStaleMs) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aTime = a.courierSyncedAt ? Date.parse(a.courierSyncedAt) : 0;
        const bTime = b.courierSyncedAt ? Date.parse(b.courierSyncedAt) : 0;
        return (Number.isFinite(aTime) ? aTime : 0) - (Number.isFinite(bTime) ? bTime : 0);
      })
      .slice(0, limit);

    let updatedCount = 0;
    let statusChangedCount = 0;
    let holdCount = 0;
    const errors: string[] = [];

    let cursor = 0;
    const concurrency = Math.min(1, candidates.length);
    async function worker() {
      while (cursor < candidates.length) {
        const target = candidates[cursor++];
        try {
          const live = await fetchCourierTrackingStatus(store.integrations, target);
          const idx = store.orders.findIndex((o) => o.id === target.id);
          if (idx >= 0) {
            const res = applyCourierSyncResultToOrder(idx, live);
            if (res.changed) updatedCount += 1;
            if (res.statusChanged) statusChangedCount += 1;
            if (res.order.courierHold) holdCount += 1;
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'এরর';
          errors.push(`${target.orderCode}: ${msg}`);
          if (/429|too many/i.test(msg)) {
            break;
          }
        }
        if (cursor < candidates.length) {
          await new Promise((r) => setTimeout(r, 300));
        }
      }
    }

    if (concurrency > 0) {
      await Promise.all(Array.from({ length: concurrency }, () => worker()));
      saveStore();
    }

    return {
      totalChecked: candidates.length,
      updatedCount,
      statusChangedCount,
      holdCount,
      errors: errors.slice(0, 10),
      skippedBusy: false,
    };
  } finally {
    courierAutoSyncRunning = false;
  }
}

const recentMetaMessageIds = new Map<string, number>();
const recentBotEchoKeys = new Map<string, number>();
const recentBotMediaEchoIds = new Map<string, number>();

function getEffectiveWhatsappCredentials(): { token: string; phoneId: string; fromEnv: boolean } {
  const envToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const envPhoneId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  if (envToken && envPhoneId) {
    return { token: envToken, phoneId: envPhoneId, fromEnv: true };
  }
  return {
    token: (store.metaCloud.whatsappAccessToken || envToken || '').trim(),
    phoneId: (store.metaCloud.whatsappPhoneNumberId || envPhoneId || '').trim(),
    fromEnv: Boolean(envToken && envPhoneId),
  };
}

function getEffectiveMetaVerifyToken(): string {
  return (process.env.META_VERIFY_TOKEN || store.metaCloud.verifyToken || '').trim();
}

function getEnabledCloudMetaPageNames(): string[] {
  // Only suppress the phone's Meta Business Suite auto-open fallback when Cloud API
  // has VERIFIED live webhook traffic in the last 24h without errors.
  // In-review / unverified Meta apps must NOT block phone auto-reply!
  const now = Date.now();
  const maxAgeMs = 24 * 60 * 60 * 1000;
  return store.metaCloud.pages
    .filter((p) => {
      if (!p.enabled || !p.subscribed || p.lastError) return false;
      if (!p.lastEventAt) return false;
      const lastTs = Date.parse(p.lastEventAt);
      return Number.isFinite(lastTs) && now - lastTs <= maxAgeMs;
    })
    .map((p) => p.name.trim())
    .filter(Boolean);
}

function getPublicMetaCloudStatus() {
  const waCreds = getEffectiveWhatsappCredentials();
  return {
    verifyToken: getEffectiveMetaVerifyToken(),
    verifyTokenFromEnv: Boolean(process.env.META_VERIFY_TOKEN),
    webhookPath: '/api/webhooks/meta',
    whatsappConfigured: Boolean(waCreds.token && waCreds.phoneId),
    whatsappPhoneNumberId: waCreds.phoneId || null,
    whatsappTokenLast4: waCreds.token ? waCreds.token.slice(-4) : null,
    whatsappFromEnv: waCreds.fromEnv,
    envMessengerConfigured: Boolean(process.env.MESSENGER_PAGE_ACCESS_TOKEN),
    lastVerifyAt: store.metaCloud.lastVerifyAt,
    verifyCount: store.metaCloud.verifyCount,
    lastVerifyError: store.metaCloud.lastVerifyError,
    lastWebhookAt: store.metaCloud.lastWebhookAt,
    webhookCount: store.metaCloud.webhookCount,
    lastWebhookObject: store.metaCloud.lastWebhookObject,
    lastWebhookPageId: store.metaCloud.lastWebhookPageId,
    lastWebhookSummary: store.metaCloud.lastWebhookSummary,
    pages: store.metaCloud.pages.map((p) => ({
      id: p.id,
      name: p.name,
      enabled: p.enabled,
      subscribed: p.subscribed,
      tokenLast4: p.accessToken.slice(-4),
      connectedAt: p.connectedAt,
      lastEventAt: p.lastEventAt,
      lastError: p.lastError,
    })),
  };
}

function getReadiness(): IntegrationReadiness {
  const hasEnabledCloudPage = store.metaCloud.pages.some((p) => p.enabled);
  const waCreds = getEffectiveWhatsappCredentials();
  return {
    whatsappConfigured: Boolean(waCreds.token && waCreds.phoneId),
    messengerConfigured: Boolean(process.env.MESSENGER_PAGE_ACCESS_TOKEN) || hasEnabledCloudPage,
    verifyTokenConfigured: Boolean(getEffectiveMetaVerifyToken()),
    notificationSecretConfigured: Boolean(process.env.NOTIFICATION_WEBHOOK_SECRET),
  };
}

function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getEffectiveWebhookToken(): string {
  const raw = (process.env.NOTIFICATION_WEBHOOK_SECRET || '').trim();
  if (raw) {
    if (/^https?:\/\//i.test(raw)) {
      try {
        const parsed = new URL(raw);
        const extracted = parsed.searchParams.get('token')?.trim();
        if (extracted) return extracted;
      } catch {
        // Invalid URL format in env secret; fall back to stored pairing token
      }
      return store.phoneBridge.pairingToken;
    }
    return raw;
  }
  return store.phoneBridge.pairingToken;
}

function getPublicPhoneBridge() {
  return {
    ...store.phoneBridge,
    pairingToken: getEffectiveWebhookToken(),
    cloudMetaPageNames: getEnabledCloudMetaPageNames(),
  };
}

let aiClient: GoogleGenAI | null = null;
function getAiClient(): GoogleGenAI {
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
        retryOptions: { attempts: 1 },
      },
    } as ConstructorParameters<typeof GoogleGenAI>[0]);
  }
  return aiClient;
}

let audioAiClient: GoogleGenAI | null = null;
function getAudioAiClient(): GoogleGenAI {
  if (!audioAiClient) {
    audioAiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
        retryOptions: { attempts: 1 },
      },
    } as ConstructorParameters<typeof GoogleGenAI>[0]);
  }
  return audioAiClient;
}

function normalizeMediaMimeType(rawMime?: string, fallbackKind?: 'image' | 'audio'): string {
  const base = String(rawMime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (!base) {
    return fallbackKind === 'audio' ? 'audio/ogg' : 'image/jpeg';
  }
  if (base === 'audio/oga' || base === 'application/ogg') return 'audio/ogg';
  if (base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/x-m4a' || base === 'audio/m4a' || base === 'audio/aac') return 'audio/mp4';
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  if (base === 'video/webm') return 'audio/webm';
  if (base === 'image/jpg') return 'image/jpeg';
  return base;
}

async function transcribeAudioWithGemini(base64: string, mimeType: string): Promise<string> {
  if (!process.env.GEMINI_API_KEY?.trim() || !base64) return '';
  const cleanMime = normalizeMediaMimeType(mimeType, 'audio');
  try {
    const res = await getAudioAiClient().interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        { type: 'text', text: 'Transcribe this customer voice message accurately in Bengali/English script.' },
        { type: 'audio', data: base64, mime_type: cleanMime },
      ],
      store: false,
    });
    return (res.output_text || '').trim().slice(0, 900);
  } catch (err) {
    console.warn('gemini-3.5-transcribe fallback error:', err);
    return '';
  }
}

function isSafeProductImageUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (!s || s.length > 150_000) return false;
  if (s.startsWith('/') && !s.startsWith('//')) return true;
  if (/^https?:\/\/\S+$/i.test(s)) return true;
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s)) return true;
  return false;
}

function sanitizeProductImageFields(
  body: Record<string, unknown>,
  fallback?: { imageUrl?: string; images?: string[] }
): { imageUrl?: string; images?: string[] } {
  const hasExplicitImages = Array.isArray(body.images);
  const hasExplicitImageUrl = body.imageUrl !== undefined;
  if (!hasExplicitImages && !hasExplicitImageUrl && fallback) {
    const prevList = getProductImagesList({
      imageUrl: fallback.imageUrl,
      images: fallback.images,
    } as Product);
    return {
      imageUrl: prevList[0] || undefined,
      images: prevList.length > 0 ? prevList : undefined,
    };
  }
  const deduped: string[] = [];
  if (hasExplicitImages) {
    for (const item of body.images as unknown[]) {
      if (isSafeProductImageUrl(item)) {
        const trimmed = item.trim();
        if (!deduped.includes(trimmed)) deduped.push(trimmed);
      }
      if (deduped.length >= 4) break;
    }
  }
  if (hasExplicitImageUrl && isSafeProductImageUrl(body.imageUrl)) {
    const main = body.imageUrl.trim();
    if (!deduped.includes(main)) {
      deduped.unshift(main);
    }
  }
  const finalList = deduped.slice(0, 4);
  return {
    imageUrl: finalList[0] || undefined,
    images: finalList.length > 0 ? finalList : undefined,
  };
}

function getProductImagesList(product?: Pick<Product, 'imageUrl' | 'images'> | null): string[] {
  if (!product) return [];
  const out: string[] = [];
  if (typeof product.imageUrl === 'string' && isSafeProductImageUrl(product.imageUrl)) {
    out.push(product.imageUrl.trim());
  }
  if (Array.isArray(product.images)) {
    for (const u of product.images) {
      if (isSafeProductImageUrl(u)) {
        const s = u.trim();
        if (!out.includes(s)) out.push(s);
      }
      if (out.length >= 4) break;
    }
  }
  return out.slice(0, 4);
}

interface ReplyImageItem {
  productId: string;
  productName: string;
  url: string;
}

function resolveReplyImages(params: {
  productIds?: Array<string | null | undefined>;
  products: Product[];
  intent?: string;
  customerMessage?: string;
  mediaSummary?: string | null;
}): ReplyImageItem[] {
  const { productIds = [], products, intent = '', customerMessage = '', mediaSummary = '' } = params;
  const combinedQuery = `${customerMessage} ${mediaSummary || ''}`.trim();
  const explicitPhotoAsk =
    /(ছবি|পিক|পিকচার|ফটো|ইমেজ|pic|pics|picture|photo|photos|image|images|দেখান|দেখি|দেখতে\s*চাই)/i.test(
      combinedQuery
    );
  const nonProductIntents = [
    'অর্ডার ক্যানসেল অনুরোধ',
    'অর্ডার ট্র্যাকিং',
    'অভিবাদন',
    'পেমেন্ট তথ্য',
    'যোগাযোগ তথ্য',
    'MOQ নীতিমালা',
    'ডেলিভারি তথ্য',
  ];
  if (
    !explicitPhotoAsk &&
    nonProductIntents.some((prefix) => intent.startsWith(prefix))
  ) {
    return [];
  }

  const matchedProducts: Product[] = [];
  const seenProdIds = new Set<string>();
  for (const pid of productIds) {
    if (!pid || seenProdIds.has(pid)) continue;
    const found = products.find((p) => p.id === pid);
    if (found) {
      seenProdIds.add(found.id);
      matchedProducts.push(found);
    }
  }

  // If no explicit product IDs were passed yet on a product/photo query, check customer text
  if (matchedProducts.length === 0 && combinedQuery) {
    const direct = findBestMatchingProduct(combinedQuery, products, 6);
    if (direct && !seenProdIds.has(direct.product.id)) {
      seenProdIds.add(direct.product.id);
      matchedProducts.push(direct.product);
    }
  }

  const items: ReplyImageItem[] = [];
  const seenUrls = new Set<string>();
  for (const prod of matchedProducts.slice(0, 4)) {
    for (const url of getProductImagesList(prod)) {
      if (seenUrls.has(url)) continue;
      seenUrls.add(url);
      items.push({
        productId: prod.id,
        productName: prod.name,
        url,
      });
      if (items.length >= 4) return items;
    }
  }
  return items;
}

interface GeneratedOrderDraft {
  action?: 'none' | 'create' | 'modify' | 'add_item' | 'cancel_request' | null;
  shouldCreateOrder: boolean;
  targetOrderCode?: string | null;
  customerName?: string | null;
  phone?: string | null;
  address?: string | null;
  quantity?: number | null;
  deliveryArea?: 'inside_dhaka' | 'outside_dhaka' | 'unknown' | null;
  cancelReason?: string | null;
}

interface GeneratedReplyResult {
  reply: string;
  matchedProductId: string | null;
  matchedProductName: string | null;
  matchedProductIds?: string[];
  mediaSummary?: string | null;
  replyImages?: ReplyImageItem[];
  intent: string;
  escalationCategory?: 'none' | EscalationCategory | null;
  orderDraft?: GeneratedOrderDraft | null;
  createdOrder?: Order | null;
  updatedOrder?: Order | null;
  createdEscalation?: Escalation | null;
}

function detectEscalationCategory(message: string): EscalationCategory | null {
  const lower = (message || '').toLowerCase();
  const discountRe =
    /(দাম\s*কমা|কমানো|কমাতে|কমান|কমে\s*দেন|কমে\s*হবে|কমে\s*রাখ|কম\s*দাম|কম\s*রাখ|দরদাম|ডিসকাউন্ট|ছাড়|অফার\s*দাম|discount|bargain|negotiate|reduce\s*price|lower\s*price|best\s*price|last\s*price|kom\s*dam|koman|kome\s*den|kome\s*hobe|kom\s*rakh|char\s*den)/i;
  const wholesaleRe =
    /(হোলসেল|হোল\s*সেল|পাইকারি|পাইকারী|পাইকার|পাইকারি\s*রেট|পাইকারি\s*দাম|রিসেলার|রিসেলিং|ডিলার|ডিস্ট্রিবিউটর|বাল্ক|বস্তা|মণ|লট\s*দাম|লট\s*রেট|বেশি\s*পিস|অনেক\s*পিস|কার্টন|ডজন|wholesale|whole\s*sale|paikari|paikar|bulk\s*order|reseller|dealer|distributor|dozen|carton|b2b|corporate\s*order)/i;

  const isDiscount = discountRe.test(lower);
  const isWholesale = wholesaleRe.test(lower);
  if (isDiscount && isWholesale) return 'both';
  if (isWholesale) return 'wholesale';
  if (isDiscount) return 'discount';
  return null;
}

function mergeEscalationCategories(
  a?: 'none' | EscalationCategory | null,
  b?: EscalationCategory | null
): EscalationCategory | null {
  const validA = a && a !== 'none' ? a : null;
  const validB = b || null;
  if (!validA && !validB) return null;
  if (validA === 'cancel_request' || validB === 'cancel_request') return 'cancel_request';
  if (validA === 'both' || validB === 'both') return 'both';
  if (validA && validB && validA !== validB) return 'both';
  return validA || validB;
}

function extractPhoneFromText(text: string): string {
  return extractBdPhoneFromText(text || '');
}

function normalizePhoneField(raw: string): string {
  const clean = (raw || '').trim();
  if (!clean) return '';
  const extracted = extractBdPhoneFromText(clean);
  if (extracted) return extracted;
  const local = normalizeBdPhoneLocal(clean);
  return local ? local.slice(0, 20) : clean.slice(0, 30);
}

function recordEscalation(params: {
  platform: Platform;
  source: Escalation['source'];
  senderName: string;
  phone?: string;
  category: EscalationCategory;
  customerMessage: string;
  replyMessage: string;
  matchedProductName: string | null;
}): Escalation {
  const nowIso = new Date().toISOString();
  const normSender = params.senderName.trim().toLowerCase();
  const extractedPhone = (params.phone || extractPhoneFromText(params.customerMessage) || '').trim();

  // Merge into an existing open escalation from same sender within 30 minutes
  const existingIdx = store.escalations.findIndex(
    (e) =>
      e.status === 'open' &&
      e.senderName.trim().toLowerCase() === normSender &&
      Date.now() - new Date(e.updatedAt || e.createdAt).getTime() < 30 * 60 * 1000
  );

  if (existingIdx >= 0) {
    const prev = store.escalations[existingIdx];
    const mergedCat = mergeEscalationCategories(prev.category, params.category) || params.category;
    const updated: Escalation = {
      ...prev,
      updatedAt: nowIso,
      phone: extractedPhone || prev.phone,
      category: mergedCat,
      customerMessage: `${prev.customerMessage}\n${params.customerMessage}`.slice(-600),
      replyMessage: params.replyMessage.slice(0, 450),
      matchedProductName: params.matchedProductName || prev.matchedProductName,
    };
    store.escalations.splice(existingIdx, 1);
    store.escalations.unshift(updated);
    saveStore();
    return updated;
  }

  const created: Escalation = {
    id: `esc-${crypto.randomUUID().slice(0, 8)}`,
    createdAt: nowIso,
    updatedAt: nowIso,
    platform: params.platform,
    source: params.source,
    senderName: params.senderName.trim().slice(0, 80) || 'কাস্টমার',
    phone: normalizePhoneField(extractedPhone),
    category: params.category,
    customerMessage: params.customerMessage.slice(0, 600),
    replyMessage: params.replyMessage.slice(0, 450),
    matchedProductName: params.matchedProductName,
    status: 'open',
    teamNote: '',
  };
  store.escalations.unshift(created);
  if (store.escalations.length > MAX_ESCALATIONS) {
    store.escalations = store.escalations.slice(0, MAX_ESCALATIONS);
  }
  saveStore();
  if (
    store.integrations?.telegram?.enabled &&
    store.integrations.telegram.notifyOnEscalation &&
    store.integrations.telegram.botToken &&
    store.integrations.telegram.chatId
  ) {
    const catLabel =
      params.category === 'cancel_request'
        ? 'অর্ডার ক্যানসেল অনুরোধ'
        : params.category === 'wholesale'
          ? 'হোলসেল / পাইকারি অনুরোধ'
          : params.category === 'discount'
            ? 'ডিসকাউন্ট / দরদাম'
            : params.category === 'other'
              ? 'এডমিন রিভিউ / জরুরি সহায়তা'
              : 'বিশেষ অনুরোধ';
    const tgText = [
      `⚠️ ${catLabel} — ${store.settings.shopName}`,
      `কাস্টমার: ${created.senderName}`,
      created.phone ? `মোবাইল: ${created.phone}` : '',
      created.matchedProductName ? `পণ্য: ${created.matchedProductName}` : '',
      `মেসেজ: ${created.customerMessage.slice(0, 300)}`,
    ]
      .filter(Boolean)
      .join('\n');
    void sendTelegramAlert(store.integrations, tgText).then(() => saveStore());
  }
  return created;
}

const TONE_MAP: Record<StoreSettings['replyTone'], string> = {
  friendly: 'বন্ধুত্বপূর্ণ, সংক্ষিপ্ত ও স্বাভাবিক বাংলা (কথাবার্তার মতো সরাসরি উত্তর)।',
  formal: 'মার্জিত, সংক্ষিপ্ত ও সম্মানজনক বাংলা।',
  concise: 'অত্যন্ত সংক্ষিপ্ত (১–২ লাইন), সরাসরি টু-দ্য-পয়েন্ট উত্তর।',
};

function normalizeProductList(products: Product[]): string {
  if (!products.length) return 'বর্তমানে ক্যাটালগে কোনো প্রোডাক্ট যোগ করা হয়নি।';
  const header = '⚠️ কঠোর ক্যাটালগ নিয়ম: শুধুমাত্র নিচের পণ্য, ভেরিয়েন্ট এবং দামই আসল। এখানে নেই এমন কোনো পণ্য, ভেরিয়েন্ট/সাইজ বা দাম কখনোই বলবেন না বা বানাবেন না।';
  const body = products
    .map((p) => {
      const stockText = p.inStock && p.stock > 0 ? `স্টকে আছে (${p.stock} টি)` : 'স্টক আউট (সাময়িকভাবে শেষ)';
      const spec = parseProductMoqSpec(p);
      const priceLine =
        spec.pricingMode === 'package' && spec.isMoqManaged
          ? `  প্যাকেজ মূল্য: ${spec.packageLabel} = ৳${spec.packagePrice} | একক মূল্য: ৳${spec.unitPrice}/${spec.unitLabelBn} | MOQ: ${spec.moqLabel} | ১০ কেজি Mixed ওজন যোগ্য: ${spec.eligibleForMixedWeight ? 'হ্যাঁ' : 'না (লিটার — আলাদা হিসাব)'}`
          : `  একক মূল্য: ৳${spec.unitPrice}/${spec.unitLabelBn}${spec.moqQty > 0 ? ` | MOQ: ${spec.moqLabel}` : ' | MOQ: নেই'}`;
      const freeLine = spec.freeDelivery ? '  ডেলিভারি: ফ্রি ডেলিভারি (এই পণ্য অর্ডারে ডেলিভারি চার্জ ৳0)' : '';
      const varInfo =
        spec.variations.length > 0
          ? `  একমাত্র উপলব্ধ ভেরিয়েন্ট ও আসল দাম: ${spec.variations.map((v) => (v.price ? `${v.label} = ৳${v.price}` : v.label)).join(' | ')}`
          : '  ভেরিয়েন্ট: আলাদা ভেরিয়েন্ট নেই (শুধু মূল দাম প্রযোজ্য)';
      return [
        `- ID: ${p.id}`,
        `  নাম: ${p.name}`,
        `  SKU: ${p.sku}`,
        `  ক্যাটাগরি: ${p.category}`,
        priceLine,
        freeLine,
        varInfo,
        `  অবস্থা: ${stockText}`,
        `  তথ্য: ${p.variants || 'উল্লেখ নেই'}`,
        `  ছবি: ${getProductImagesList(p).length > 0 ? `${getProductImagesList(p).length}টি যুক্ত আছে` : 'নেই'}`,
        `  বিবরণ: ${p.shortDescription}`,
      ].filter(Boolean).join('\n');
    })
    .join('\n\n');
  return `${header}\n\n${body}`;
}

function normalizeCustomerKey(key: string): string {
  return key.trim().toLowerCase().slice(0, 140);
}

function getConversationTurns(key: string): ConversationTurn[] {
  const norm = normalizeCustomerKey(key);
  const profile = store.customers[norm];
  if (profile && Array.isArray(profile.messages) && profile.messages.length > 0) {
    return profile.messages.slice(-MAX_CONVERSATION_TURNS).map((m) => ({
      role: m.role,
      text: m.text,
    }));
  }
  const entry = conversationMemory.get(key) || conversationMemory.get(norm);
  if (!entry) return [];
  if (Date.now() - entry.lastAt > CONVERSATION_TTL_MS) {
    conversationMemory.delete(key);
    conversationMemory.delete(norm);
    return [];
  }
  return entry.turns.slice(-MAX_CONVERSATION_TURNS);
}

function appendConversationTurn(
  key: string,
  customerText: string,
  assistantText: string,
  meta?: {
    displayName?: string;
    profileName?: string;
    platform?: Platform;
    phone?: string;
    address?: string;
    mediaType?: 'text' | 'image' | 'voice' | 'video';
    confirmedName?: string;
  }
): void {
  const nowIso = new Date().toISOString();
  const norm = normalizeCustomerKey(key);
  const existing = store.customers[norm];
  const prevMsgs: CustomerHistoryMessage[] = existing?.messages ?? [];
  const nextMsgs: CustomerHistoryMessage[] = [
    ...prevMsgs,
    {
      role: 'customer' as const,
      text: customerText.slice(0, 900),
      timestamp: nowIso,
      mediaType: meta?.mediaType || 'text',
    },
    {
      role: 'assistant' as const,
      text: assistantText.slice(0, 1000),
      timestamp: nowIso,
      mediaType: 'text' as const,
    },
  ].slice(-MAX_CUSTOMER_MESSAGES);

  const existingClean = existing
    ? cleanCustomerNameAndPhone(existing.displayName, existing.phone, existing.whatsappProfileName)
    : null;
  const incomingClean = cleanCustomerNameAndPhone(
    meta?.displayName,
    meta?.phone || existingClean?.phone,
    meta?.profileName || (meta?.displayName && !isPhoneLikeName(meta.displayName) ? meta.displayName : '')
  );
  const confirmedCandidate = cleanProfileNameText(meta?.confirmedName || '').slice(0, 80);
  const confirmedIsReal =
    Boolean(confirmedCandidate) &&
    !isPhoneLikeName(confirmedCandidate) &&
    !isPlaceholderCustomerName(confirmedCandidate);
  const autoRenameEnabled = getAdvancedOptionsFromSettings(store.settings).autoUpdateCustomerNameFromChat;

  const whatsappProfileName = (
    incomingClean.whatsappProfileName ||
    existingClean?.whatsappProfileName ||
    ''
  ).slice(0, 80);
  const nextPhone = incomingClean.phone || existingClean?.phone || '';

  let nextDisplayName = existingClean?.displayName || incomingClean.displayName || 'কাস্টমার';
  let nextConfirmed = Boolean(existing?.nameConfirmedInChat) && !existingClean?.nameIsPlaceholder;
  if (autoRenameEnabled && confirmedIsReal) {
    nextDisplayName = confirmedCandidate;
    nextConfirmed = true;
  } else if (!nextConfirmed) {
    if (!incomingClean.nameIsPlaceholder) {
      nextDisplayName = incomingClean.displayName;
    } else if (whatsappProfileName) {
      nextDisplayName = whatsappProfileName;
    } else if (!existingClean || existingClean.nameIsPlaceholder) {
      nextDisplayName = incomingClean.displayName;
    }
  } else if (isPlaceholderCustomerName(nextDisplayName) || isPhoneLikeName(nextDisplayName)) {
    nextDisplayName = whatsappProfileName || incomingClean.displayName;
    nextConfirmed = false;
  }

  store.customers[norm] = {
    ...existing,
    key: norm,
    displayName: nextDisplayName.slice(0, 80),
    whatsappProfileName,
    nameConfirmedInChat: nextConfirmed,
    platform: meta?.platform || existing?.platform || 'whatsapp',
    phone: normalizePhoneField(nextPhone) || nextPhone.slice(0, 30),
    address: (meta?.address || existing?.address || '').slice(0, 260),
    firstSeenAt: existing?.firstSeenAt || nowIso,
    lastSeenAt: nowIso,
    totalMessages: (existing?.totalMessages || 0) + 1,
    messages: nextMsgs,
  };

  // Keep store size bounded
  const allKeys = Object.keys(store.customers);
  if (allKeys.length > MAX_CUSTOMERS) {
    allKeys.sort((a, b) =>
      String(store.customers[a]?.lastSeenAt || '').localeCompare(String(store.customers[b]?.lastSeenAt || ''))
    );
    const toRemove = allKeys.length - MAX_CUSTOMERS;
    for (let i = 0; i < toRemove; i++) {
      delete store.customers[allKeys[i]];
    }
  }

  conversationMemory.set(key, {
    lastAt: Date.now(),
    turns: nextMsgs.slice(-MAX_CONVERSATION_TURNS).map((m) => ({ role: m.role, text: m.text })),
  });
  saveStore();
}

function isPauseValueActive(val?: string | null): boolean {
  if (!val) return false;
  if (val === 'manual') return true;
  const ts = Date.parse(val);
  return Number.isFinite(ts) && ts > Date.now();
}

function isCustomerAiPaused(
  convKey: string,
  senderName?: string,
  phone?: string
): { paused: boolean; until: string | null; key: string | null } {
  const normKey = normalizeCustomerKey(convKey || '');
  const exact = normKey ? store.customers[normKey] : undefined;
  if (exact && isPauseValueActive(exact.aiPausedUntil)) {
    return { paused: true, until: exact.aiPausedUntil || null, key: exact.key };
  }

  const normName = (senderName || '').trim().toLowerCase();
  const normPhone = normalizeBdPhoneLocal(phone || '');

  for (const c of Object.values(store.customers)) {
    if (!isPauseValueActive(c.aiPausedUntil)) continue;
    if (normPhone && normalizeBdPhoneLocal(c.phone || '') === normPhone) {
      return { paused: true, until: c.aiPausedUntil || null, key: c.key };
    }
    if (normName && c.displayName.trim().toLowerCase() === normName) {
      return { paused: true, until: c.aiPausedUntil || null, key: c.key };
    }
    if (normName && c.whatsappProfileName && c.whatsappProfileName.trim().toLowerCase() === normName) {
      return { paused: true, until: c.aiPausedUntil || null, key: c.key };
    }
  }
  return { paused: false, until: null, key: null };
}

function appendCustomerOnlyMessage(
  key: string,
  customerText: string,
  meta?: {
    displayName?: string;
    profileName?: string;
    platform?: Platform;
    phone?: string;
    mediaType?: 'text' | 'image' | 'voice' | 'video';
  }
): void {
  const nowIso = new Date().toISOString();
  const norm = normalizeCustomerKey(key);
  const existing = store.customers[norm];
  const prevMsgs: CustomerHistoryMessage[] = existing?.messages ?? [];
  const nextMsgs: CustomerHistoryMessage[] = [
    ...prevMsgs,
    {
      role: 'customer' as const,
      text: customerText.slice(0, 400),
      timestamp: nowIso,
      mediaType: meta?.mediaType || 'text',
    },
  ].slice(-MAX_CUSTOMER_MESSAGES);

  const existingClean = existing
    ? cleanCustomerNameAndPhone(existing.displayName, existing.phone, existing.whatsappProfileName)
    : null;
  const incomingClean = cleanCustomerNameAndPhone(
    meta?.displayName,
    meta?.phone || existingClean?.phone,
    meta?.profileName || (meta?.displayName && !isPhoneLikeName(meta.displayName) ? meta.displayName : '')
  );
  const whatsappProfileName = (
    incomingClean.whatsappProfileName ||
    existingClean?.whatsappProfileName ||
    ''
  ).slice(0, 80);
  const nextPhone = incomingClean.phone || existingClean?.phone || '';
  const hasConfirmedReal = Boolean(existing?.nameConfirmedInChat) && !existingClean?.nameIsPlaceholder;
  const nextDisplayName = hasConfirmedReal
    ? existingClean!.displayName
    : !incomingClean.nameIsPlaceholder
      ? incomingClean.displayName
      : whatsappProfileName || existingClean?.displayName || incomingClean.displayName;

  store.customers[norm] = {
    ...existing,
    key: norm,
    displayName: nextDisplayName.slice(0, 80),
    whatsappProfileName,
    nameConfirmedInChat: hasConfirmedReal,
    platform: meta?.platform || existing?.platform || 'whatsapp',
    phone: normalizePhoneField(nextPhone) || nextPhone.slice(0, 30),
    address: existing?.address || '',
    firstSeenAt: existing?.firstSeenAt || nowIso,
    lastSeenAt: nowIso,
    totalMessages: (existing?.totalMessages || 0) + 1,
    messages: nextMsgs,
  };
  saveStore();
}

type AiPauseMode = '15m' | '30m' | '60m' | '2h' | '24h' | 'manual' | 'resume';

function pauseDurationMinutesToUntil(minutes: number): string {
  return new Date(Date.now() + minutes * 60 * 1000).toISOString();
}

function setCustomerAiPause(params: {
  key?: string;
  senderName?: string;
  platform?: Platform;
  phone?: string;
  mode: AiPauseMode;
}): CustomerProfile {
  const nowIso = new Date().toISOString();
  const cleanPhone = normalizeBdPhoneLocal(params.phone || '') || (params.phone || '').trim().slice(0, 30);
  const cleanName = (params.senderName || '').trim().slice(0, 80);
  const platform: Platform = params.platform || 'whatsapp';

  let rawKey = (params.key || '').trim();
  if (!rawKey) {
    if (cleanName) {
      rawKey = normalizeCustomerKey(`${platform}|${cleanName}`);
    } else if (cleanPhone) {
      rawKey = `phone:${cleanPhone}`;
    } else {
      rawKey = `manual:${crypto.randomUUID().slice(0, 8)}`;
    }
  }
  const normKey = normalizeCustomerKey(rawKey);
  const existing = store.customers[normKey];

  let aiPausedUntil = '';
  if (params.mode === 'resume') {
    aiPausedUntil = '';
  } else if (params.mode === 'manual') {
    aiPausedUntil = 'manual';
  } else if (params.mode === '15m') {
    aiPausedUntil = pauseDurationMinutesToUntil(15);
  } else if (params.mode === '30m') {
    aiPausedUntil = pauseDurationMinutesToUntil(30);
  } else if (params.mode === '60m') {
    aiPausedUntil = pauseDurationMinutesToUntil(60);
  } else if (params.mode === '2h') {
    aiPausedUntil = pauseDurationMinutesToUntil(120);
  } else if (params.mode === '24h') {
    aiPausedUntil = pauseDurationMinutesToUntil(1440);
  }

  const existingClean = existing
    ? cleanCustomerNameAndPhone(existing.displayName, existing.phone, existing.whatsappProfileName)
    : null;
  const incomingClean = cleanCustomerNameAndPhone(
    cleanName,
    cleanPhone || existingClean?.phone,
    existingClean?.whatsappProfileName
  );
  const updated: CustomerProfile = {
    ...existing,
    key: normKey,
    displayName:
      existingClean && !existingClean.nameIsPlaceholder
        ? existingClean.displayName
        : incomingClean.displayName,
    whatsappProfileName: incomingClean.whatsappProfileName || existingClean?.whatsappProfileName || '',
    platform: existing?.platform || platform,
    phone: incomingClean.phone || existingClean?.phone || '',
    address: existing?.address || '',
    firstSeenAt: existing?.firstSeenAt || nowIso,
    lastSeenAt: existing?.lastSeenAt || nowIso,
    totalMessages: existing?.totalMessages || 0,
    messages: existing?.messages || [],
    aiPausedUntil,
  };
  store.customers[normKey] = updated;
  saveStore();
  return updated;
}

function getCustomerOrdersContext(senderName?: string, convKey?: string): string {
  const normSender = (senderName || '').trim().toLowerCase();
  const profile = convKey ? store.customers[normalizeCustomerKey(convKey)] : undefined;
  const knownPhone = (profile?.phone || '').replace(/\D+/g, '');

  const matchedOrders = store.orders.filter((o) => {
    const orderSender = (o.senderName || '').trim().toLowerCase();
    const orderName = (o.customerName || '').trim().toLowerCase();
    const orderPhone = (o.phone || '').replace(/\D+/g, '');
    if (knownPhone && orderPhone && orderPhone === knownPhone) return true;
    if (normSender && normSender.length >= 2) {
      if (orderSender === normSender || orderName === normSender) return true;
    }
    return false;
  });

  if (matchedOrders.length === 0) return '';

  const statusLabel: Record<OrderStatus, string> = {
    pending: 'পেন্ডিং (কনফার্মের অপেক্ষায়)',
    confirmed: 'কনফার্মড',
    shipped: 'কুরিয়ারে পাঠানো হয়েছে / পথে আছে',
    delivered: 'ডেলিভারি সম্পন্ন',
    cancelled: 'বাতিল',
  };

  return `\n\nএই কাস্টমারের পূর্ববর্তী ও বর্তমান অর্ডারের ইতিহাস (প্রশ্ন করলে সঠিক স্ট্যাটাস ও কুরিয়ার তথ্য দিন):\n${matchedOrders
    .slice(0, 8)
    .map((o) => {
      const courierParts = [
        o.courierName ? `কুরিয়ার: ${o.courierName}` : '',
        o.trackingCode ? `ট্র্যাকিং: ${o.trackingCode}` : '',
        o.courierStatus ? `কুরিয়ার স্ট্যাটাস: ${o.courierStatus}` : '',
      ].filter(Boolean);
      const itemsSummary =
        Array.isArray(o.items) && o.items.length > 0
          ? o.items.map((it) => `${it.productName} × ${it.quantity}`).join(', ')
          : `${o.productName} × ${o.quantity}`;
      return `- ${o.orderCode} | ${itemsSummary} | মোট ${o.totalAmount} টাকা | স্ট্যাটাস: ${statusLabel[o.status]}${
        courierParts.length ? ` | ${courierParts.join(', ')}` : ''
      }${o.phone ? ` | ফোন: ${o.phone}` : ''}${o.address ? ` | ঠিকানা: ${o.address}` : ''}${
        o.customerProblem ? ` | নোট/সমস্যা: ${o.customerProblem}` : ''
      }`;
    })
    .join('\n')}`;
}

function getSortedCustomersList(): CustomerProfile[] {
  return Object.values(store.customers)
    .map((c) => sanitizeCustomerProfile(c).profile)
    .sort((a, b) => String(b.lastSeenAt || '').localeCompare(String(a.lastSeenAt || '')));
}

function stripRepeatedGreeting(rawReply: string, alreadyGreeted: boolean): string {
  let text = rawReply.replace(/\*\*/g, '').trim();
  if (!alreadyGreeted) return text;

  const patterns = [
    /^(আসসালামু\s*আলাইকুম|ওয়ালাইকুম\s*আসসালাম|হ্যালো|হাই|নমস্কার|Assalamu\s*Alaikum|Wa\s*Alaikum\s*Assalam|Hello|Hi)[!,.\s।]*/i,
    /^[^\n।!?]{0,45}(স্বাগতম|welcome|যোগাযোগ করার জন্য ধন্যবাদ)[!,.\s।]*/i,
  ];

  for (let pass = 0; pass < 2; pass++) {
    for (const pat of patterns) {
      const candidate = text.replace(pat, '').trim();
      if (candidate.length >= 6) {
        text = candidate;
      }
    }
  }
  return text.trim();
}

function computeOrderSummary(orders: Order[]) {
  return {
    total: orders.length,
    pending: orders.filter((o) => o.status === 'pending').length,
    confirmed: orders.filter((o) => o.status === 'confirmed').length,
    shipped: orders.filter((o) => o.status === 'shipped').length,
    delivered: orders.filter((o) => o.status === 'delivered').length,
    cancelled: orders.filter((o) => o.status === 'cancelled').length,
    revenue: orders
      .filter((o) => o.status !== 'cancelled')
      .reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0),
  };
}

function inferDeliveryArea(address: string, explicit?: 'inside_dhaka' | 'outside_dhaka' | 'unknown'): 'inside_dhaka' | 'outside_dhaka' {
  if (explicit === 'inside_dhaka') return 'inside_dhaka';
  if (explicit === 'outside_dhaka') return 'outside_dhaka';
  const addrLower = `${address || ''}`.toLowerCase();
  const inside =
    addrLower.includes('ঢাকা') ||
    addrLower.includes('dhaka') ||
    addrLower.includes('mirpur') ||
    addrLower.includes('dhanmondi') ||
    addrLower.includes('uttara') ||
    addrLower.includes('banani') ||
    addrLower.includes('gulshan') ||
    addrLower.includes('mohammadpur') ||
    addrLower.includes('মিরপুর') ||
    addrLower.includes('ধানমন্ডি') ||
    addrLower.includes('উত্তরা');
  return inside ? 'inside_dhaka' : 'outside_dhaka';
}

function summarizeOrderItems(items: OrderItem[]): { productId: string | null; productName: string; quantity: number; unitPrice: number; subtotal: number } {
  const safe = items.length > 0 ? items : [{ productId: null, productName: 'পণ্য', quantity: 1, unitPrice: 0 }];
  const subtotal = Math.round(
    safe.reduce((sum, it) => sum + Math.max(0, Number(it.unitPrice) || 0) * Math.max(0.05, Number(it.quantity) || 1), 0)
  );
  const totalQty =
    Math.round(safe.reduce((sum, it) => sum + Math.max(0.05, Number(it.quantity) || 1), 0) * 1000) / 1000;
  const first = safe[0];
  const combinedName =
    safe.length === 1
      ? first.productName
      : `${first.productName} + আরও ${safe.length - 1}টি`;
  return {
    productId: first.productId,
    productName: combinedName.slice(0, 120),
    quantity: safe.length === 1 ? first.quantity : totalQty,
    unitPrice: safe.length === 1 ? first.unitPrice : Math.round(subtotal / Math.max(0.05, totalQty)),
    subtotal,
  };
}

function formatOrderInvoice(order: Order): string {
  const items =
    Array.isArray(order.items) && order.items.length > 0
      ? order.items
      : [
          {
            productId: order.productId,
            productName: order.productName || 'পণ্য',
            quantity: Math.max(0.05, Number(order.quantity) || 1),
            unitPrice: Math.max(0, Number(order.unitPrice) || 0),
          },
        ];

  const productSummary = items
    .map((it) => {
      const qty = Math.round(Math.max(0.05, Number(it.quantity) || 1) * 1000) / 1000;
      const prod = it.productId ? store.products.find((p) => p.id === it.productId) : null;
      const spec = prod ? parseProductMoqSpec(prod) : null;
      const qtyLabel = spec ? formatQtyDisplay(qty, spec.unit) : `${formatNumberBn(qty)}টি`;
      return `${it.productName} (${qtyLabel})`;
    })
    .join(', ');

  const deliveryChargeText =
    order.deliveryCharge > 0 ? `৳${formatNumberBn(order.deliveryCharge)}` : 'ফ্রি';
  const discountAmt = Math.max(0, Math.round(Number(order.discount) || 0));

  const lines = [
    `অর্ডার আইডি: ${order.orderCode}`,
    `নাম: ${order.customerName}`,
    order.phone ? `ফোন: ${order.phone}` : '',
    order.address ? `ঠিকানা: ${order.address}` : '',
    `অর্ডারকৃত পণ্য: ${productSummary}`,
    `ডেলিভারি চার্জ: ${deliveryChargeText}`,
    discountAmt > 0 ? `ডিসকাউন্ট: -৳${formatNumberBn(discountAmt)}` : '',
    order.totalAmount > 0 ? `টোটাল বিল: ৳${formatNumberBn(order.totalAmount)}` : '',
    store.settings.deliveryTime ? `ডেলিভারি সময়: ${store.settings.deliveryTime}` : '',
  ];

  return lines.filter(Boolean).join('\n').trim();
}

function createOrderRecord(params: {
  platform: Platform;
  source: Order['source'];
  senderName: string;
  customerName: string;
  phone: string;
  address: string;
  product: Product | null;
  productName: string;
  quantity: number;
  items?: OrderItem[];
  deliveryArea?: 'inside_dhaka' | 'outside_dhaka' | 'unknown';
  deliveryChargeOverride?: number;
  courierDeliveryType?: 'home' | 'point';
  discount?: number;
  advanceAmount?: number;
  paymentType?: import('./src/types').OrderPaymentType;
  paymentMethod?: import('./src/types').OrderPaymentMethod;
  customerProblem?: string;
  notes?: string;
}): Order {
  const qty = Math.round(Math.max(0.05, Math.min(500, Number(params.quantity) || 1)) * 1000) / 1000;
  const spec = params.product ? parseProductMoqSpec(params.product) : null;
  const unitPrice = spec
    ? resolveVariantPriceForCartItem(spec, qty, `${params.notes || ''} ${params.productName || ''}`).unitPrice
    : params.product
      ? params.product.price
      : 0;
  const items: OrderItem[] =
    Array.isArray(params.items) && params.items.length > 0
      ? params.items.map((it) => ({
          productId: it.productId || null,
          productName: String(it.productName || 'পণ্য').trim().slice(0, 120),
          quantity: Math.round(Math.max(0.05, Math.min(500, Number(it.quantity) || 1)) * 1000) / 1000,
          unitPrice: Math.max(0, Math.round((Number(it.unitPrice) || 0) * 100) / 100),
        }))
      : [
          {
            productId: params.product ? params.product.id : null,
            productName: (params.product ? params.product.name : params.productName || 'পণ্য').trim().slice(0, 120),
            quantity: qty,
            unitPrice,
          },
        ];

  const summary = summarizeOrderItems(items);
  const deliveryArea = inferDeliveryArea(params.address, params.deliveryArea);
  const deliveryCalc = computeDeliveryCharge({
    items,
    products: store.products,
    deliveryArea,
    settings: store.settings,
  });
  const deliveryCharge =
    typeof params.deliveryChargeOverride === 'number' &&
    Number.isFinite(params.deliveryChargeOverride) &&
    params.deliveryChargeOverride >= 0
      ? Math.round(params.deliveryChargeOverride)
      : deliveryCalc.charge;
  const discount =
    typeof params.discount === 'number' && Number.isFinite(params.discount) && params.discount > 0
      ? Math.min(summary.subtotal + deliveryCharge, Math.round(params.discount))
      : 0;
  const totalAmount = Math.max(0, summary.subtotal + deliveryCharge - discount);
  const payment = resolveOrderPaymentBreakdown({
    totalAmount,
    deliveryCharge,
    advanceAmount: params.advanceAmount,
    paymentType: params.paymentType,
    paymentMethod: params.paymentMethod,
  });

  const orderCode = allocateUniqueOrderCode();
  const cleanName = cleanParsedCustomerName(params.customerName || params.senderName) || (params.customerName || params.senderName).trim().slice(0, 80);
  const cleanAddr = cleanParsedAddress(params.address);

  const order: Order = {
    id: `ord-${crypto.randomUUID().slice(0, 8)}`,
    orderCode,
    createdAt: new Date().toISOString(),
    platform: params.platform,
    source: params.source,
    senderName: params.senderName.slice(0, 80),
    customerName: cleanName || 'কাস্টমার',
    phone: normalizePhoneField(params.phone),
    address: cleanAddr || params.address.trim().slice(0, 260),
    productId: summary.productId,
    productName: summary.productName,
    quantity: summary.quantity,
    unitPrice: summary.unitPrice,
    items,
    deliveryArea,
    deliveryCharge,
    courierDeliveryType: params.courierDeliveryType,
    discount,
    advanceAmount: payment.advanceAmount,
    paymentType: payment.paymentType,
    paymentMethod: payment.paymentMethod,
    codAmount: payment.codAmount,
    totalAmount,
    status: 'pending',
    courierName: '',
    trackingCode: '',
    courierStatus: '',
    customerProblem: (params.customerProblem || '').trim().slice(0, 500),
    notes: (params.notes || '').trim().slice(0, 300),
  };

  store.orders.unshift(order);
  if (store.orders.length > MAX_ORDERS) {
    store.orders = store.orders.slice(0, MAX_ORDERS);
  }
  const invDeduct = applyOrderDeduction(store.inventoryConfig, order, store.products);
  if (invDeduct.changed) {
    store.inventoryConfig = invDeduct.config;
  }
  autoTagCustomerOnOrder(order);
  saveStore();
  if (
    store.integrations?.telegram?.enabled &&
    store.integrations.telegram.notifyOnNewOrder &&
    store.integrations.telegram.botToken &&
    store.integrations.telegram.chatId
  ) {
    const msg = formatTelegramOrderMessage(store.settings.shopName, order);
    void sendTelegramAlert(store.integrations, msg).then(() => saveStore());
  }
  return order;
}

function autoTagCustomerOnOrder(order: Order): void {
  const cleanPhone = normalizeBdPhoneLocal(order.phone || '');
  const normSender = (order.senderName || order.customerName || '').trim().toLowerCase();

  let targetKey: string | null = null;
  if (cleanPhone) {
    for (const [k, c] of Object.entries(store.customers)) {
      if (normalizeBdPhoneLocal(c.phone || '') === cleanPhone) {
        targetKey = k;
        break;
      }
    }
  }
  if (!targetKey && normSender) {
    for (const [k, c] of Object.entries(store.customers)) {
      if ((c.displayName || '').trim().toLowerCase() === normSender) {
        targetKey = k;
        break;
      }
    }
  }
  if (!targetKey) {
    targetKey = cleanPhone
      ? `phone:${cleanPhone}`
      : normalizeCustomerKey(order.customerName || order.senderName || order.orderCode);
  }

  const existing = store.customers[targetKey];
  const nowIso = new Date().toISOString();

  // Count ALL active (non-cancelled) orders for this customer including the newly created one
  const matchedOrders = store.orders.filter((o) => {
    if (o.status === 'cancelled') return false;
    const op = normalizeBdPhoneLocal(o.phone || '');
    if (cleanPhone && op && op === cleanPhone) return true;
    const on = (o.customerName || '').trim().toLowerCase();
    const os = (o.senderName || '').trim().toLowerCase();
    return Boolean(normSender && (on === normSender || os === normSender));
  });
  const activeCount = Math.max(1, matchedOrders.length);
  const totalSpent = matchedOrders.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);

  const nextTags = new Set<string>(Array.isArray(existing?.tags) ? existing!.tags : []);
  // Remove generic "নতুন" / stale status label before applying accurate tier
  nextTags.delete('নতুন');
  if (activeCount >= 2) {
    nextTags.delete('নতুন কাস্টমার');
    nextTags.add('রিপিট কাস্টমার');
  } else {
    nextTags.delete('রিপিট কাস্টমার');
    nextTags.add('নতুন কাস্টমার');
  }
  if (activeCount >= 4 || totalSpent >= 5000) {
    nextTags.add('VIP');
  }

  const prevLogs = Array.isArray(existing?.interactionLog) ? existing!.interactionLog : [];
  const logEntry: CustomerInteractionLog = {
    id: `ordlog-${crypto.randomUUID().slice(0, 8)}`,
    text: `অর্ডার ${order.orderCode} (${order.productName}) — ৳${order.totalAmount}`,
    createdAt: nowIso,
    channel: 'order',
  };

  const autoRename = getAdvancedOptionsFromSettings(store.settings).autoUpdateCustomerNameFromChat;
  const existingClean = existing
    ? cleanCustomerNameAndPhone(existing.displayName, existing.phone, existing.whatsappProfileName)
    : null;
  const orderNameClean = cleanCustomerNameAndPhone(order.customerName, cleanPhone || order.phone, order.senderName);
  const hasRealNameFromOrder = Boolean(
    autoRename &&
      !orderNameClean.nameIsPlaceholder &&
      orderNameClean.displayName.toLowerCase() !== (orderNameClean.whatsappProfileName || '').toLowerCase()
  );
  const whatsappProfileName = (
    orderNameClean.whatsappProfileName ||
    existingClean?.whatsappProfileName ||
    ''
  ).slice(0, 80);
  const nextDisplayName = hasRealNameFromOrder
    ? orderNameClean.displayName
    : existingClean && !existingClean.nameIsPlaceholder
      ? existingClean.displayName
      : !orderNameClean.nameIsPlaceholder
        ? orderNameClean.displayName
        : whatsappProfileName || orderNameClean.displayName;
  const nextPhone = cleanPhone || existingClean?.phone || orderNameClean.phone || '';

  store.customers[targetKey] = {
    ...existing,
    key: targetKey,
    displayName: nextDisplayName.slice(0, 80),
    whatsappProfileName,
    nameConfirmedInChat: hasRealNameFromOrder
      ? true
      : Boolean(existing?.nameConfirmedInChat) && !existingClean?.nameIsPlaceholder,
    platform: existing?.platform || order.platform || 'whatsapp',
    phone: normalizePhoneField(nextPhone) || nextPhone.slice(0, 30),
    address: order.address || existing?.address || '',
    firstSeenAt: existing?.firstSeenAt || nowIso,
    lastSeenAt: nowIso,
    totalMessages: existing?.totalMessages || 0,
    messages: existing?.messages || [],
    notes: existing?.notes || '',
    tags: Array.from(nextTags).slice(0, 10),
    followUpDate: existing?.followUpDate || '',
    followUpNote: existing?.followUpNote || '',
    lastContactedAt: nowIso,
    interactionLog: [logEntry, ...prevLogs].slice(0, 100),
  };
}

function getCustomerOrdersList(senderName?: string, convKey?: string): Order[] {
  const normSender = (senderName || '').trim().toLowerCase();
  const profile = convKey ? store.customers[normalizeCustomerKey(convKey)] : undefined;
  const knownPhone = (profile?.phone || '').replace(/\D+/g, '');
  const knownWa = (profile?.whatsappProfileName || '').trim().toLowerCase();
  const knownDisplay = (profile?.displayName || '').trim().toLowerCase();

  return store.orders.filter((o) => {
    const orderSender = (o.senderName || '').trim().toLowerCase();
    const orderName = (o.customerName || '').trim().toLowerCase();
    const orderPhone = (o.phone || '').replace(/\D+/g, '');
    if (knownPhone && orderPhone && orderPhone === knownPhone) return true;
    for (const alias of [normSender, knownWa, knownDisplay]) {
      if (alias && alias.length >= 2 && (orderSender === alias || orderName === alias)) {
        return true;
      }
    }
    return false;
  });
}

function getCustomerSavedContact(
  senderName?: string,
  convKey?: string,
  customerOrders?: Order[]
): { customerName: string; phone: string; address: string; deliveryArea: 'inside_dhaka' | 'outside_dhaka' | 'unknown' } {
  const profile = convKey ? store.customers[normalizeCustomerKey(convKey)] : undefined;
  const orderWithContact = (customerOrders || []).find((o) => (o.phone || '').trim().length >= 8 || (o.address || '').trim().length >= 6);
  const profileClean = profile
    ? cleanCustomerNameAndPhone(profile.displayName, profile.phone, profile.whatsappProfileName)
    : null;
  const phone = (profileClean?.phone || orderWithContact?.phone || '').trim();
  const address = (profile?.address || orderWithContact?.address || '').trim();
  const senderClean = cleanCustomerNameAndPhone(senderName, phone);
  const orderNameClean = orderWithContact?.customerName
    ? cleanCustomerNameAndPhone(orderWithContact.customerName, phone)
    : null;
  const customerName = (
    (profile?.nameConfirmedInChat && profileClean && !profileClean.nameIsPlaceholder
      ? profileClean.displayName
      : '') ||
    (orderNameClean && !orderNameClean.nameIsPlaceholder ? orderNameClean.displayName : '') ||
    (profileClean && !profileClean.nameIsPlaceholder ? profileClean.displayName : '') ||
    (profileClean?.whatsappProfileName || '') ||
    (!senderClean.nameIsPlaceholder ? senderClean.displayName : '') ||
    'কাস্টমার'
  ).trim();
  const deliveryArea: 'inside_dhaka' | 'outside_dhaka' | 'unknown' = address
    ? inferDeliveryArea(address, orderWithContact?.deliveryArea)
    : 'unknown';
  return { customerName, phone, address, deliveryArea };
}

function isUsableOrderCustomerName(name?: string | null): boolean {
  const n = String(name || '').trim();
  if (!n || n.length < 2 || n.length > 48) return false;
  if (isPlaceholderCustomerName(n) || isPhoneLikeName(n)) return false;
  if (classifyNonReplyableSystemEvent(n)) return false;
  if (isAckOrClosingMessage(n)) return false;
  if (/[0-9০-৯?؟!৳"“”'`]/.test(n)) return false;
  if (/(?:ord-\d+|missed|voice\s*call|video\s*call|reacted|deleted|tap\s*to\s*call|কি\s*আছে|কী\s*আছে|কোথায়|কোথায়|কেমন|জানো|জানেন|সম্পর্কে|বন্ধ|খোলা|বাসা|ঠিকানা|কোয়ালিটি|দাম|চার্জ|অর্ডার|এটা\s*না|এটা\s*নয়|এটা\s*নয়)/i.test(n)) {
    return false;
  }
  const low = n.toLowerCase();
  if (
    /^(কাস্টমার|গ্রাহক|ক্রেতা|customer|user|guest|unknown|ভাই|ভাইয়া|ভাইয়া|আপা|আপু|স্যার|ম্যাম|ok|okay|yes|no|জি|জ্বি|হ্যাঁ|হ্যা|না|ওকে|ওঁকে|ধন্যবাদ|আচ্ছা|কি|কী|কত|কেন|কবে)$/i.test(
      low
    )
  ) {
    return false;
  }
  return true;
}

function looksLikeAddressText(text?: string | null): boolean {
  const s = String(text || '').trim();
  if (s.length < 6) return false;
  // NEVER treat reactions, missed calls, questions, complaints, or quoted order invoices as a customer address!
  if (classifyNonReplyableSystemEvent(s)) return false;
  if (isQuestionOrChitchatMessage(s)) return false;
  if (/(?:ord-\d+|থেকে\s*অর্ডার|সর্বমোট\s*:|ডেলিভারি\s*চার্জ\s*:|আপনার\s*ঠিকানা|ঠিকানা\s*কোথায়|ঠিকানা\s*কোথায়|বাসা\s*কোথায়|বাসা\s*কোথায়|শোরুম\s*কোথায়|শোরুম\s*কোথায়|এটা\s*নয়|এটা\s*নয়|এটা\s*না|কোথা\s*থেকে\s*কাজ)/i.test(s)) {
    return false;
  }
  return /(?:গ্রাম|বাড়ি|বাড়ি|হোল্ডিং|রোড|রাস্তা|ব্লক|সেক্টর|পাড়া|পাড়া|মহল্লা|থানা|উপজেলা|জেলা|পোস্ট|ডাকঘর|মার্কেট|বাজার|মসজিদ|মোড়|মোড়|মিরপুর|উত্তরা|ধানমন্ডি|মোহাম্মদপুর|বনানী|গুলশান|বাড্ডা|রামপুরা|খিলগাঁও|যাত্রাবাড়ী|যাত্রাবাড়ি|ডেমরা|কেরানীগঞ্জ|সাভার|আশুলিয়া|গাজীপুর|টঙ্গী|নারায়ণগঞ্জ|নারায়ণগঞ্জ|চট্টগ্রাম|সিলেট|রাজশাহী|খুলনা|বরিশাল|রংপুর|ময়মনসিংহ|ময়মনসিংহ|কুমিল্লা|বগুড়া|বগুড়া|ফরিদপুর|টাঙ্গাইল|নরসিংদী|house|road|village|thana|district|sector|block|mirpur|uttara|dhanmondi|mohammadpur|banani|gulshan|dhaka|chattogram|chittagong|sylhet|rajshahi|khulna|barishal|rangpur|mymensingh)/i.test(
    s
  );
}

function looksLikeShortStandaloneName(text?: string | null): boolean {
  const s = String(text || '').trim();
  if (s.length < 2 || s.length > 45) return false;
  if (/[0-9০-৯?؟!৳]/.test(s)) return false;
  if (classifyNonReplyableSystemEvent(s) || isQuestionOrChitchatMessage(s) || isAckOrClosingMessage(s)) {
    return false;
  }
  const words = s.split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 4) return false;
  if (looksLikeAddressText(s)) return false;
  if (/(দাম|কত|টাকা|কেজি|গ্রাম|লিটার|পিস|অর্ডার|order|price|koto|delivery|ডেলিভারি|চার্জ|ফ্রি|চাই|দাও|দেন|দিন|নিব|নেব|কনফার্ম|বাতিল|হ্যাঁ|হ্যা|জ্বি|জি|ওকে|ঠিক|ধন্যবাদ|আসসালামু|সালাম|hello|hi|কি\s*আছে|বন্ধ|জানো|সম্পর্কে)/i.test(s)) {
    return false;
  }
  return isUsableOrderCustomerName(s);
}

function extractLatestProductAndQtyFromHistory(
  currentMessage: string,
  history: Array<{ role: 'customer' | 'assistant'; text: string }>,
  products: Product[],
  aiDraftQty?: number | null
): { product: Product | null; quantity: number | null } {
  const direct = findBestMatchingProduct(currentMessage, products, 4);
  if (direct) {
    return {
      product: direct.product,
      quantity: extractRequestedQuantity(currentMessage) || (aiDraftQty && aiDraftQty > 0 ? aiDraftQty : null),
    };
  }
  // Scan customer messages newest -> oldest to get the latest product they discussed + its qty
  const recentCustomer = history.slice(-10).reverse().filter((t) => t.role === 'customer');
  for (const turn of recentCustomer) {
    const hit = findBestMatchingProduct(turn.text, products, 4);
    if (hit) {
      return {
        product: hit.product,
        quantity:
          extractRequestedQuantity(currentMessage) ||
          extractRequestedQuantity(turn.text) ||
          (aiDraftQty && aiDraftQty > 0 ? aiDraftQty : null),
      };
    }
  }
  // Fallback to shared context resolver (can also inspect clear single-product assistant replies)
  const ctxProd = resolveContextProductFromHistory(currentMessage, history, products);
  return {
    product: ctxProd,
    quantity: extractRequestedQuantity(currentMessage) || (aiDraftQty && aiDraftQty > 0 ? aiDraftQty : null),
  };
}

function collectVerifiedOrderDetailsFromChat(params: {
  customerMessage: string;
  history: Array<{ role: 'customer' | 'assistant'; text: string }>;
  explicitChatName?: string;
  draftName?: string | null;
  draftPhone?: string | null;
  draftAddress?: string | null;
  savedContact: {
    customerName: string;
    phone: string;
    address: string;
    deliveryArea: 'inside_dhaka' | 'outside_dhaka' | 'unknown';
  };
  profile?: CustomerProfile;
  reuseSavedAddr: boolean;
  products: Product[];
}): {
  name: string;
  phone: string;
  address: string;
  hasName: boolean;
  hasPhone: boolean;
  hasAddress: boolean;
  justGotName: boolean;
  justGotPhone: boolean;
  justGotAddress: boolean;
} {
  const {
    customerMessage,
    history,
    explicitChatName,
    draftName,
    draftPhone,
    draftAddress,
    savedContact,
    profile,
    reuseSavedAddr,
    products,
  } = params;

  const recentCustomerTurns = history.slice(-12).reverse().filter((t) => t.role === 'customer');
  const lastAssistantTurn = [...history].reverse().find((t) => t.role === 'assistant');
  const allCustomerText = [customerMessage, ...recentCustomerTurns.map((t) => t.text)].join(' ');
  const allCustomerDigits = bnDigitsToAscii(allCustomerText).replace(/\D+/g, '');

  // 1. PHONE: Must come from chat message(s) (NEVER silently use WhatsApp sender/profile phone!)
  const phoneInCurrentMsg = extractPhoneFromText(customerMessage);
  let realPhone = phoneInCurrentMsg;
  if (!realPhone) {
    for (const t of recentCustomerTurns) {
      const p = extractPhoneFromText(t.text);
      if (p) {
        realPhone = p;
        break;
      }
    }
  }
  if (!realPhone && draftPhone) {
    const draftKey = normalizeOrderPhoneKey(draftPhone);
    if (draftKey.length >= 10 && allCustomerDigits.includes(draftKey)) {
      realPhone = normalizePhoneField(draftPhone);
    }
  }
  if (!realPhone && reuseSavedAddr && savedContact.phone) {
    realPhone = normalizePhoneField(savedContact.phone);
  }

  // 2. NAME: Must come from chat message(s) or previously confirmed name in chat (NEVER 'কাস্টমার' or raw profile!)
  let realName = '';
  let justGotName = false;
  if (explicitChatName && isUsableOrderCustomerName(explicitChatName)) {
    realName = cleanParsedCustomerName(explicitChatName) || explicitChatName.trim();
    justGotName = true;
  }
  if (!realName && draftName && isUsableOrderCustomerName(draftName)) {
    const cleanedDraftName = cleanParsedCustomerName(draftName);
    const mentionedInCurrent = cleanedDraftName && customerMessage.includes(cleanedDraftName);
    const mentionedInHistory = cleanedDraftName && allCustomerText.includes(cleanedDraftName);
    const alreadyConfirmed = Boolean(profile?.nameConfirmedInChat);
    if (cleanedDraftName && isUsableOrderCustomerName(cleanedDraftName) && (mentionedInCurrent || mentionedInHistory || alreadyConfirmed)) {
      realName = cleanedDraftName;
      if (mentionedInCurrent) justGotName = true;
    }
  }
  if (!realName) {
    for (const t of recentCustomerTurns) {
      const extracted = extractCustomerNameFromText(t.text);
      if (extracted && isUsableOrderCustomerName(extracted)) {
        realName = cleanParsedCustomerName(extracted) || extracted.trim();
        break;
      }
    }
  }
  // Handle short standalone name reply right after assistant asked for name
  if (
    !realName &&
    lastAssistantTurn &&
    /(নাম|name)/i.test(lastAssistantTurn.text) &&
    looksLikeShortStandaloneName(customerMessage) &&
    !findBestMatchingProduct(customerMessage, products, 5)
  ) {
    realName = cleanParsedCustomerName(customerMessage) || customerMessage.trim();
    justGotName = true;
  }
  if (!realName && profile?.nameConfirmedInChat && isUsableOrderCustomerName(savedContact.customerName)) {
    realName = savedContact.customerName.trim();
  }

  // 3. ADDRESS: Strictly require real address patterns (NEVER treat questions, complaints, or reactions as address!)
  let realAddress = '';
  let justGotAddress = false;
  const cleanedDraftAddr = cleanParsedAddress(draftAddress || '');
  if (cleanedDraftAddr.length >= 6 && looksLikeAddressText(cleanedDraftAddr)) {
    realAddress = cleanedDraftAddr;
    if (looksLikeAddressText(customerMessage)) justGotAddress = true;
  }
  if (!realAddress && looksLikeAddressText(customerMessage)) {
    const stripped = cleanParsedAddress(stripBdPhonesFromText(customerMessage))
      .replace(/(?:নাম|name|কাস্টমার(?:ের)?\s*নাম)\s*[:\-–=]?\s*[^\n,;]+/gi, '')
      .trim();
    if (stripped.length >= 6 && looksLikeAddressText(stripped)) {
      realAddress = stripped;
      justGotAddress = true;
    }
  }
  if (!realAddress) {
    for (const t of recentCustomerTurns) {
      if (looksLikeAddressText(t.text)) {
        const stripped = cleanParsedAddress(stripBdPhonesFromText(t.text));
        if (stripped.length >= 6 && looksLikeAddressText(stripped)) {
          realAddress = stripped;
          break;
        }
      }
    }
  }
  if (!realAddress && profile?.address && looksLikeAddressText(profile.address)) {
    realAddress = profile.address.trim();
  }
  if (!realAddress && reuseSavedAddr && savedContact.address && looksLikeAddressText(savedContact.address)) {
    realAddress = savedContact.address.trim();
  }

  return {
    name: realName.slice(0, 80),
    phone: normalizePhoneField(realPhone),
    address: realAddress.slice(0, 260),
    hasName: isUsableOrderCustomerName(realName),
    hasPhone: realPhone.replace(/\D+/g, '').length >= 10,
    hasAddress: realAddress.length >= 6,
    justGotName,
    justGotPhone: Boolean(phoneInCurrentMsg),
    justGotAddress,
  };
}

function savePartialCustomerDetails(
  convKey: string,
  platform: Platform,
  senderName: string | undefined,
  effectiveProfileName: string | undefined,
  details: { name: string; phone: string; address: string; hasName: boolean; hasAddress: boolean; justGotName: boolean; justGotAddress: boolean }
): void {
  if (!convKey) return;
  const norm = normalizeCustomerKey(convKey);
  const prev = store.customers[norm];
  const nowIso = new Date().toISOString();
  const nextAddress = details.hasAddress ? details.address.slice(0, 260) : prev?.address || '';
  const nextDisplayName = details.hasName
    ? details.name.slice(0, 80)
    : prev?.displayName || senderName || 'কাস্টমার';
  const nextNameConfirmed = Boolean(prev?.nameConfirmedInChat) || (details.hasName && details.justGotName);
  if (
    nextAddress === (prev?.address || '') &&
    nextDisplayName === (prev?.displayName || '') &&
    nextNameConfirmed === Boolean(prev?.nameConfirmedInChat)
  ) {
    return;
  }
  store.customers[norm] = {
    ...prev,
    key: norm,
    displayName: nextDisplayName,
    whatsappProfileName: effectiveProfileName || prev?.whatsappProfileName || '',
    nameConfirmedInChat: nextNameConfirmed,
    platform: prev?.platform || platform,
    phone: prev?.phone || '',
    address: nextAddress,
    firstSeenAt: prev?.firstSeenAt || nowIso,
    lastSeenAt: nowIso,
    totalMessages: prev?.totalMessages || 0,
    messages: prev?.messages || [],
  };
  saveStore();
}

function buildMissingOrderInfoReply(params: {
  hasName: boolean;
  hasPhone: boolean;
  hasAddress: boolean;
  hasProduct: boolean;
  knownName?: string;
  productName?: string;
}): string {
  const gotParts: string[] = [];
  if (params.hasName) gotParts.push('নাম');
  if (params.hasPhone) gotParts.push('মোবাইল নম্বর');
  if (params.hasAddress) gotParts.push('ঠিকানা');

  const missingParts: string[] = [];
  if (!params.hasName) missingParts.push('নাম');
  if (!params.hasPhone) missingParts.push('মোবাইল নম্বর');
  if (!params.hasAddress) missingParts.push('পূর্ণ ঠিকানা');

  const greet = params.hasName && params.knownName ? `ধন্যবাদ ${params.knownName}!` : 'ধন্যবাদ!';
  const gotText = gotParts.length > 0 ? ` আপনার ${gotParts.join(', ')} পেয়েছি।` : '';

  if (!params.hasProduct) {
    if (missingParts.length > 0) {
      return `${greet}${gotText} অর্ডারটি কনফার্ম করার জন্য কোন প্রোডাক্টটি কত কেজি/পরিমাণ নেবেন এবং আপনার ${missingParts.join(' ও ')} দিন।`;
    }
    return `${greet}${gotText} কোন প্রোডাক্টটি কত কেজি/পরিমাণ নেবেন জানালেই অর্ডারটি কনফার্ম করে দিচ্ছি।`;
  }

  const prodPrefix = params.productName ? ` "${params.productName}"-এর` : '';
  return `${greet}${gotText}${prodPrefix} অর্ডারটি কনফার্ম করতে অনুগ্রহ করে আপনার ${missingParts.join(' ও ')} দিন।`;
}

function addOrderItemRecord(
  order: Order,
  product: Product | null,
  productName: string,
  quantity: number,
  customerMessage: string
): Order {
  const qty = Math.round(Math.max(0.05, Math.min(500, Number(quantity) || 1)) * 1000) / 1000;
  const resolvedName = (product ? product.name : productName || 'পণ্য').trim().slice(0, 120);
  const resolvedPrice = product ? parseProductMoqSpec(product).unitPrice : 0;
  const prevItems: OrderItem[] =
    Array.isArray(order.items) && order.items.length > 0
      ? order.items.map((it) => ({ ...it }))
      : [
          {
            productId: order.productId,
            productName: order.productName,
            quantity: Math.max(0.05, Number(order.quantity) || 1),
            unitPrice: Math.max(0, Number(order.unitPrice) || 0),
          },
        ];

  const existingIdx = prevItems.findIndex(
    (it) =>
      (product && it.productId && it.productId === product.id) ||
      it.productName.trim().toLowerCase() === resolvedName.toLowerCase()
  );

  if (existingIdx >= 0) {
    prevItems[existingIdx] = {
      ...prevItems[existingIdx],
      quantity: Math.round(Math.min(500, prevItems[existingIdx].quantity + qty) * 1000) / 1000,
      unitPrice: prevItems[existingIdx].unitPrice || resolvedPrice,
    };
  } else {
    prevItems.push({
      productId: product ? product.id : null,
      productName: resolvedName,
      quantity: qty,
      unitPrice: resolvedPrice,
    });
  }

  const summary = summarizeOrderItems(prevItems);
  const deliveryArea = inferDeliveryArea(order.address, order.deliveryArea);
  const deliveryCalc = computeDeliveryCharge({
    items: prevItems,
    products: store.products,
    deliveryArea,
    settings: store.settings,
  });
  const deliveryCharge = deliveryCalc.charge;
  const totalAmount = summary.subtotal + deliveryCharge;
  const noteText = `আগের অর্ডারের সাথে যুক্ত: ${resolvedName} × ${qty} (${customerMessage.slice(0, 80)})`;

  const updated: Order = {
    ...order,
    items: prevItems,
    productId: summary.productId,
    productName: summary.productName,
    quantity: summary.quantity,
    unitPrice: summary.unitPrice,
    deliveryArea,
    deliveryCharge,
    totalAmount,
    modificationNote: noteText.slice(0, 260),
    notes: order.notes ? `${order.notes} | ${noteText}`.slice(-300) : noteText.slice(0, 300),
    updatedAt: new Date().toISOString(),
  };

  const idx = store.orders.findIndex((o) => o.id === order.id);
  if (idx >= 0) {
    store.orders[idx] = updated;
    saveStore();
  }
  return updated;
}

function isGenericPlaceholderProductName(name?: string | null): boolean {
  const n = (name || '').trim().toLowerCase();
  if (!n) return true;
  return (
    n === 'পণ্য' ||
    n === 'অর্ডারকৃত পণ্য' ||
    n === 'product' ||
    n === 'item' ||
    n === 'unknown'
  );
}

function normalizeOrderPhoneKey(phone?: string | null): string {
  const digits = bnDigitsToAscii(String(phone || '')).replace(/\D+/g, '');
  if (!digits) return '';
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function findRecentPendingOrderForConsolidation(
  openOrders: Order[],
  params: {
    customerMessage?: string;
    phone?: string;
    senderName?: string;
    incomingProduct?: Product | null;
    incomingProductName?: string | null;
    matchByNameWhenNoPhone?: boolean;
  }
): Order | null {
  const cleanPhoneKey = normalizeOrderPhoneKey(params.phone);
  const cleanSender = (params.senderName || '').trim().toLowerCase();

  // Check scoped customer open orders first, then fall back to all store orders by phone
  // so phone-matched pending orders are NEVER duplicated even if senderName differs.
  const candidates: Order[] = [];
  const seenIds = new Set<string>();
  for (const o of [...(Array.isArray(openOrders) ? openOrders : []), ...store.orders]) {
    if (!o || o.status !== 'pending' || seenIds.has(o.id)) continue;
    seenIds.add(o.id);
    candidates.push(o);
  }
  if (candidates.length === 0) return null;

  // Prefer the most recently updated/created pending order
  candidates.sort((a, b) => {
    const ta = Date.parse(a.updatedAt || a.createdAt || '') || 0;
    const tb = Date.parse(b.updatedAt || b.createdAt || '') || 0;
    return tb - ta;
  });

  // Rule: Until the previous order is confirmed/shipped/delivered/cancelled,
  // ANY new order from the same customer merges into their existing pending order.
  for (const o of candidates) {
    const orderPhoneKey = normalizeOrderPhoneKey(o.phone);
    if (cleanPhoneKey.length >= 8 && orderPhoneKey.length >= 8 && orderPhoneKey === cleanPhoneKey) {
      return o;
    }
  }

  // Fallback by senderName / customerName when phone doesn't match or isn't provided
  const canMatchByName =
    cleanSender.length >= 2 &&
    cleanSender !== 'কাস্টমার' &&
    cleanSender !== 'customer' &&
    (params.matchByNameWhenNoPhone !== false || cleanPhoneKey.length < 8);
  if (canMatchByName) {
    for (const o of candidates) {
      const orderSender = (o.senderName || '').trim().toLowerCase();
      const orderCustomer = (o.customerName || '').trim().toLowerCase();
      if (orderSender === cleanSender || orderCustomer === cleanSender) {
        // Avoid merging two different people who happen to share a name but have DIFFERENT phones
        const orderPhoneKey = normalizeOrderPhoneKey(o.phone);
        if (cleanPhoneKey.length >= 8 && orderPhoneKey.length >= 8 && orderPhoneKey !== cleanPhoneKey) {
          continue;
        }
        return o;
      }
    }
  }

  return null;
}

function consolidateIntoRecentPendingOrder(
  existingOrder: Order,
  params: {
    customerName?: string;
    phone?: string;
    address?: string;
    deliveryArea?: 'inside_dhaka' | 'outside_dhaka' | 'unknown';
    deliveryChargeOverride?: number;
    courierDeliveryType?: 'home' | 'point';
    discountOverride?: number;
    items: OrderItem[];
    customerMessage: string;
    notes?: string;
    mergeMode?: 'append' | 'smart';
  }
): Order {
  const nextName =
    params.customerName && params.customerName.trim() && params.customerName.trim() !== 'কাস্টমার'
      ? params.customerName.trim().slice(0, 80)
      : existingOrder.customerName;
  const nextPhone = normalizePhoneField(params.phone || '') || existingOrder.phone;
  const nextAddress =
    params.address && params.address.trim().length >= 5
      ? params.address.trim().slice(0, 260)
      : existingOrder.address;

  const existingIsPlaceholder =
    !existingOrder.productId && isGenericPlaceholderProductName(existingOrder.productName);
  const incomingValidItems = params.items.filter(
    (it) => it && (it.productId || !isGenericPlaceholderProductName(it.productName))
  );

  const prevItems: OrderItem[] =
    Array.isArray(existingOrder.items) && existingOrder.items.length > 0
      ? existingOrder.items.map((it) => ({ ...it }))
      : [
          {
            productId: existingOrder.productId,
            productName: existingOrder.productName,
            quantity: Math.max(0.05, Number(existingOrder.quantity) || 1),
            unitPrice: Math.max(0, Number(existingOrder.unitPrice) || 0),
          },
        ];

  const isExplicitAddMsg =
    params.mergeMode === 'append' ||
    /(আরও|আরো|সাথে|আরেক|আরও\s*একটা|যোগ\s*কর|এড\s*কর|add|extra|more|plus)/i.test(
      params.customerMessage || ''
    );

  let nextItems: OrderItem[];
  if (incomingValidItems.length === 0) {
    nextItems = prevItems;
  } else if (existingIsPlaceholder) {
    nextItems = incomingValidItems.map((it) => ({ ...it }));
  } else {
    // Preserve ALL existing products inside the pending order and merge incoming items!
    const merged: OrderItem[] = prevItems.map((it) => ({ ...it }));
    for (const incoming of incomingValidItems) {
      const incomingNameLow = String(incoming.productName || '').trim().toLowerCase();
      const matchIdx = merged.findIndex(
        (ex) =>
          (incoming.productId && ex.productId && ex.productId === incoming.productId) ||
          ex.productName.trim().toLowerCase() === incomingNameLow
      );
      if (matchIdx >= 0) {
        const cur = merged[matchIdx];
        const incomingQty = Math.round(Math.max(0.05, Math.min(500, Number(incoming.quantity) || 1)) * 1000) / 1000;
        const nextQty = isExplicitAddMsg
          ? Math.round(Math.min(500, (Number(cur.quantity) || 0) + incomingQty) * 1000) / 1000
          : incomingQty;
        const nextUnitPrice =
          Number(incoming.unitPrice) > 0 ? Number(incoming.unitPrice) : Number(cur.unitPrice) || 0;
        merged[matchIdx] = {
          ...cur,
          productId: cur.productId || incoming.productId || null,
          quantity: nextQty,
          unitPrice: nextUnitPrice,
        };
      } else {
        merged.push({
          productId: incoming.productId || null,
          productName: String(incoming.productName || '').trim().slice(0, 120) || 'পণ্য',
          quantity: Math.round(Math.max(0.05, Math.min(500, Number(incoming.quantity) || 1)) * 1000) / 1000,
          unitPrice: Math.max(0, Number(incoming.unitPrice) || 0),
        });
      }
    }
    nextItems = merged;
  }

  const summary = summarizeOrderItems(nextItems);
  const nextArea = inferDeliveryArea(
    nextAddress,
    params.deliveryArea && params.deliveryArea !== 'unknown'
      ? params.deliveryArea
      : existingOrder.deliveryArea
  );
  const deliveryCalc = computeDeliveryCharge({
    items: nextItems,
    products: store.products,
    deliveryArea: nextArea,
    settings: store.settings,
  });
  const deliveryCharge =
    typeof params.deliveryChargeOverride === 'number' &&
    Number.isFinite(params.deliveryChargeOverride) &&
    params.deliveryChargeOverride >= 0
      ? Math.round(params.deliveryChargeOverride)
      : deliveryCalc.charge;
  const baseDiscount =
    typeof params.discountOverride === 'number' &&
    Number.isFinite(params.discountOverride) &&
    params.discountOverride >= 0
      ? Math.round(params.discountOverride)
      : Math.max(0, Math.round(Number(existingOrder.discount) || 0));
  const discount = Math.min(summary.subtotal + deliveryCharge, baseDiscount);
  const totalAmount = Math.max(0, summary.subtotal + deliveryCharge - discount);
  const noteSource = (params.notes || params.customerMessage || '').trim();
  const updateNote = `পেন্ডিং অর্ডারে যুক্ত/আপডেট: ${noteSource.slice(0, 90)}`;

  const updated: Order = {
    ...existingOrder,
    customerName: nextName,
    phone: nextPhone,
    address: nextAddress,
    items: nextItems,
    productId: summary.productId,
    productName: summary.productName,
    quantity: summary.quantity,
    unitPrice: summary.unitPrice,
    deliveryArea: nextArea,
    deliveryCharge,
    courierDeliveryType: params.courierDeliveryType ?? existingOrder.courierDeliveryType,
    discount,
    totalAmount,
    modificationNote: updateNote.slice(0, 260),
    notes: existingOrder.notes
      ? `${existingOrder.notes} | ${updateNote}`.slice(-300)
      : updateNote.slice(0, 300),
    updatedAt: new Date().toISOString(),
  };

  const idx = store.orders.findIndex((o) => o.id === existingOrder.id);
  if (idx >= 0) {
    store.orders[idx] = updated;
    autoTagCustomerOnOrder(updated);
    saveStore();
  }
  return updated;
}

function updateOrderQuantityRecord(
  order: Order,
  newQty: number,
  customerMessage: string,
  targetProduct?: Product | null
): Order {
  const qty = Math.round(Math.max(0.05, Math.min(500, Number(newQty) || 1)) * 1000) / 1000;
  const prevItems =
    Array.isArray(order.items) && order.items.length > 0
      ? order.items
      : [
          {
            productId: order.productId,
            productName: order.productName,
            quantity: Math.max(0.05, Number(order.quantity) || 1),
            unitPrice: Math.max(0, Number(order.unitPrice) || 0),
          },
        ];

  let targetIdx = 0;
  if (targetProduct) {
    const foundIdx = prevItems.findIndex(
      (it) =>
        (it.productId && it.productId === targetProduct.id) ||
        it.productName.trim().toLowerCase() === targetProduct.name.trim().toLowerCase()
    );
    if (foundIdx >= 0) targetIdx = foundIdx;
  }

  const oldQty = prevItems[targetIdx].quantity;
  const nextItems: OrderItem[] = prevItems.map((it, idx) => {
    if (idx !== targetIdx) return it;
    const rescuedPrice = it.unitPrice > 0 ? it.unitPrice : targetProduct ? parseProductMoqSpec(targetProduct).unitPrice : 0;
    return { ...it, quantity: qty, unitPrice: rescuedPrice };
  });
  const summary = summarizeOrderItems(nextItems);
  const deliveryArea = inferDeliveryArea(order.address, order.deliveryArea);
  const deliveryCalc = computeDeliveryCharge({
    items: nextItems,
    products: store.products,
    deliveryArea,
    settings: store.settings,
  });
  const deliveryCharge = deliveryCalc.charge;
  const totalAmount = summary.subtotal + deliveryCharge;
  const noteText = `কাস্টমারের অনুরোধে পরিমাণ আপডেট (${prevItems[targetIdx].productName}): আগে ${oldQty} → এখন ${qty} (${customerMessage.slice(0, 70)})`;

  const updated: Order = {
    ...order,
    items: nextItems,
    productId: summary.productId,
    productName: summary.productName,
    quantity: summary.quantity,
    unitPrice: summary.unitPrice,
    deliveryArea,
    deliveryCharge,
    totalAmount,
    modificationNote: noteText.slice(0, 260),
    notes: order.notes ? `${order.notes} | ${noteText}`.slice(-300) : noteText.slice(0, 300),
    updatedAt: new Date().toISOString(),
  };

  const idx = store.orders.findIndex((o) => o.id === order.id);
  if (idx >= 0) {
    store.orders[idx] = updated;
    saveStore();
  }
  return updated;
}

function flagOrderCancelRequest(params: {
  order: Order | null;
  platform: Platform;
  source: Escalation['source'];
  senderName: string;
  phone: string;
  customerMessage: string;
  replyMessage: string;
}): Escalation {
  const { order, platform, source, senderName, phone, customerMessage, replyMessage } = params;
  if (order) {
    const idx = store.orders.findIndex((o) => o.id === order.id);
    if (idx >= 0) {
      const prev = store.orders[idx];
      const reason = customerMessage.slice(0, 200);
      store.orders[idx] = {
        ...prev,
        cancelRequested: true,
        cancelReason: reason,
        customerProblem: `ক্যানসেল অনুরোধ: ${reason}`.slice(0, 500),
        updatedAt: new Date().toISOString(),
      };
      saveStore();
    }
  }
  return recordEscalation({
    platform,
    source,
    senderName,
    phone: phone || order?.phone || extractPhoneFromText(customerMessage),
    category: 'cancel_request',
    customerMessage: order ? `[অর্ডার ${order.orderCode}] ${customerMessage}` : customerMessage,
    replyMessage,
    matchedProductName: order?.productName || null,
  });
}

async function generateProductReply(
  customerMessage: string,
  platform: Platform,
  senderName?: string,
  options?: {
    conversationKey?: string;
    source?: Order['source'];
    recordMemory?: boolean;
    autoCreateOrder?: boolean;
    mediaBase64?: string;
    mediaMimeType?: string;
    mediaType?: 'text' | 'image' | 'voice' | 'video';
    phone?: string;
    profileName?: string;
  }
): Promise<GeneratedReplyResult> {
  const { settings } = store;
  const isWholesaleTurnInit = isExplicitWholesaleIntent(customerMessage);
  const products = isWholesaleTurnInit ? store.products : filterRetailSafeProducts(store.products);
  const convKey = options?.conversationKey || '';
  const history = convKey ? getConversationTurns(convKey) : [];

  // Defense-in-depth: NEVER reply to, memorize, or create orders from WhatsApp reactions / missed calls / deleted banners
  const sysEvent = !options?.mediaBase64 ? classifyNonReplyableSystemEvent(customerMessage) : null;
  if (sysEvent) {
    return {
      reply: '',
      matchedProductId: null,
      matchedProductName: null,
      matchedProductIds: [],
      replyImages: [],
      intent: `স্কিপড: ${sysEvent.reason}`,
    };
  }
  const alreadyGreeted = history.some(
    (t) =>
      t.role === 'assistant' &&
      /(আসসালামু|ওয়ালাইকুম|স্বাগতম|welcome|hello|hi\b)/i.test(t.text)
  );
  const customerOrders = getCustomerOrdersList(senderName, convKey);
  const openOrders = customerOrders.filter((o) => o.status === 'pending' || o.status === 'confirmed');
  const latestOpenOrder = openOrders[0] || null;
  const mediaMimeNorm = options?.mediaMimeType
    ? normalizeMediaMimeType(
        options.mediaMimeType,
        options.mediaType === 'voice' ? 'audio' : 'image'
      )
    : undefined;
  const hasMediaData = Boolean(options?.mediaBase64 && mediaMimeNorm);
  const escSource: Escalation['source'] =
    options?.source === 'simulator'
      ? 'simulator'
      : options?.source === 'phone_notification'
        ? 'phone_notification'
        : 'meta_webhook';
  const storedCustomerPhone = convKey ? store.customers[normalizeCustomerKey(convKey)]?.phone || '' : '';
  const senderCleanInfo = cleanCustomerNameAndPhone(senderName, options?.phone || storedCustomerPhone, options?.profileName);
  const profilePhone = senderCleanInfo.phone || storedCustomerPhone;
  const effectiveSenderDisplay = senderCleanInfo.displayName || 'কাস্টমার';
  const effectiveProfileName = senderCleanInfo.whatsappProfileName || options?.profileName || undefined;

  // Step A: Cancel Request -> NEVER auto-cancel; keep order pending & alert Admin/Moderator!
  if (!hasMediaData && detectCancelRequest(customerMessage) && (latestOpenOrder || options?.recordMemory !== false)) {
    const codePart = latestOpenOrder ? ` (${latestOpenOrder.orderCode})` : '';
    const reply = `আপনার অর্ডার${codePart} বাতিলের অনুরোধটি আমরা পেয়েছি। আপাতত অর্ডারটি পেন্ডিং অবস্থায় রাখা হয়েছে—আমাদের অ্যাডমিন/মডারেটর টিম দ্রুত আপনার সাথে যোগাযোগ করে চূড়ান্ত সিদ্ধান্ত নেবে।`;
    const esc =
      options?.recordMemory !== false
        ? flagOrderCancelRequest({
            order: latestOpenOrder,
            platform,
            source: escSource,
            senderName: senderName || 'কাস্টমার',
            phone: profilePhone || extractPhoneFromText(customerMessage),
            customerMessage,
            replyMessage: reply,
          })
        : null;
    if (convKey && options?.recordMemory !== false) {
      appendConversationTurn(convKey, customerMessage, reply, {
        displayName: senderName || 'কাস্টমার',
        profileName: effectiveProfileName,
        phone: profilePhone || undefined,
        platform,
      });
    }
    store.replyStats.localRepliesCount += 1;
    store.replyStats.lastProvider = 'local-cancel-guard';
    saveStore();
    return {
      reply,
      matchedProductId: latestOpenOrder?.productId ?? null,
      matchedProductName: latestOpenOrder?.productName ?? null,
      intent: 'অর্ডার ক্যানসেল অনুরোধ',
      escalationCategory: 'cancel_request',
      updatedOrder: latestOpenOrder,
      createdEscalation: esc,
    };
  }

  // Step A1: Deterministic Wholesale Catalog Reply + Discount / Bargaining Escalation Auto-Reply
  const advOpts = getAdvancedOptionsFromSettings(settings);
  if (!hasMediaData) {
    const quickEscCat = detectEscalationCategory(customerMessage);
    if (quickEscCat === 'wholesale' || quickEscCat === 'both') {
      const liveWholesaleReply = buildWholesaleCatalogReply(store.wholesaleConfig, products, {
        message: customerMessage,
        shopName: settings.shopName,
        orderPhone: settings.orderPhone,
      });
      if (liveWholesaleReply) {
        const reply =
          quickEscCat === 'both'
            ? `${liveWholesaleReply}\n\n${advOpts.discountReplyText}`
            : liveWholesaleReply;
        const esc =
          options?.recordMemory !== false
            ? recordEscalation({
                platform,
                source: escSource,
                senderName: senderName || 'কাস্টমার',
                phone: profilePhone || extractPhoneFromText(customerMessage),
                category: quickEscCat,
                customerMessage,
                replyMessage: reply,
                matchedProductName: null,
              })
            : null;
        if (convKey && options?.recordMemory !== false) {
          appendConversationTurn(convKey, customerMessage, reply, {
            displayName: senderName || 'কাস্টমার',
            profileName: effectiveProfileName,
            phone: profilePhone || undefined,
            platform,
          });
        }
        store.replyStats.localRepliesCount += 1;
        store.replyStats.lastProvider = 'local-wholesale-tab';
        saveStore();
        return {
          reply,
          matchedProductId: null,
          matchedProductName: null,
          intent:
            quickEscCat === 'both'
              ? 'পাইকারি তথ্য ও ডিসকাউন্ট অনুরোধ'
              : 'পাইকারি / হোলসেল তথ্য (ট্যাব থেকে)',
          escalationCategory: quickEscCat,
          createdEscalation: esc,
        };
      }
    }

    if (
      advOpts.discountEscalationEnabled &&
      (quickEscCat === 'discount' || quickEscCat === 'wholesale' || quickEscCat === 'both')
    ) {
      const reply = quickEscCat === 'wholesale' ? advOpts.wholesaleReplyText : advOpts.discountReplyText;
      const esc =
        options?.recordMemory !== false
          ? recordEscalation({
              platform,
              source: escSource,
              senderName: senderName || 'কাস্টমার',
              phone: profilePhone || extractPhoneFromText(customerMessage),
              category: quickEscCat,
              customerMessage,
              replyMessage: reply,
              matchedProductName: null,
            })
          : null;
      if (convKey && options?.recordMemory !== false) {
        appendConversationTurn(convKey, customerMessage, reply, {
          displayName: senderName || 'কাস্টমার',
          profileName: effectiveProfileName,
          phone: profilePhone || undefined,
          platform,
        });
      }
      store.replyStats.localRepliesCount += 1;
      store.replyStats.lastProvider = 'local-discount-escalation';
      saveStore();
      return {
        reply,
        matchedProductId: null,
        matchedProductName: null,
        intent:
          quickEscCat === 'wholesale'
            ? 'পাইকারি অনুরোধ (এডমিনকে জানানো হয়েছে)'
            : 'দাম কমানোর অনুরোধ (এডমিনকে জানানো হয়েছে)',
        escalationCategory: quickEscCat,
        createdEscalation: esc,
      };
    }
  }

  const explicitChatName =
    !hasMediaData && advOpts.autoUpdateCustomerNameFromChat
      ? extractCustomerNameFromText(customerMessage)
      : '';
  if (explicitChatName && convKey && options?.recordMemory !== false) {
    const norm = normalizeCustomerKey(convKey);
    const prev = store.customers[norm];
    const nowIso = new Date().toISOString();
    const prevClean = cleanCustomerNameAndPhone(
      prev?.displayName || senderName,
      profilePhone || prev?.phone,
      effectiveProfileName || prev?.whatsappProfileName
    );
    store.customers[norm] = {
      ...prev,
      key: norm,
      displayName: explicitChatName.slice(0, 80),
      whatsappProfileName: prevClean.whatsappProfileName,
      nameConfirmedInChat: true,
      platform: prev?.platform || platform,
      phone: prevClean.phone || '',
      address: prev?.address || '',
      firstSeenAt: prev?.firstSeenAt || nowIso,
      lastSeenAt: nowIso,
      totalMessages: prev?.totalMessages || 0,
      messages: prev?.messages || [],
    };
    saveStore();
  }

  const savedContact = getCustomerSavedContact(senderName, convKey, customerOrders);
  const explicitAddToOrder = !hasMediaData && isExplicitAddToExistingOrder(customerMessage);
  const wrongProductComplaint = !hasMediaData && isWrongProductComplaint(customerMessage);
  const reuseSavedAddr = !hasMediaData && isReuseSavedAddressIntent(customerMessage);
  const localProductMatch = !hasMediaData ? findBestMatchingProduct(customerMessage, products, 4) : null;
  const localMsgQty = !hasMediaData ? extractRequestedQuantity(customerMessage) : null;

  // Step A2: Wrong-product complaint guard -> NEVER overwrite existing order quantity!
  if (wrongProductComplaint && latestOpenOrder) {
    const wantedProd =
      findRequestedProductInComplaint(customerMessage, products) ||
      (localProductMatch && !orderContainsProduct(latestOpenOrder, localProductMatch.product)
        ? localProductMatch.product
        : null);
    const wantedText = wantedProd
      ? `আপনি "${wantedProd.name}" (৳${wantedProd.price}) নিতে চাচ্ছেন—আমরা সেটি বুঝতে পেরেছি। আপনি চাইলে লিখুন: "নতুন অর্ডার হিসেবে ${wantedProd.name} ১ কেজি দিন", অথবা আগের অর্ডার (${latestOpenOrder.orderCode}) বাতিল করতে চাইলে বলুন, আমাদের টিম ঠিক করে দেবে।`
      : `আপনার পছন্দের সঠিক পণ্যটির নাম ও পরিমাণ লিখে দিন (যেমন: "নতুন অর্ডার হিসেবে ১ কেজি ঘি দিন")—আমরা আগের অর্ডার (${latestOpenOrder.orderCode}) অপরিবর্তিত রেখে নতুন করে ঠিক করে দেব।`;
    const reply = `দুঃখিত ভুল বোঝাবুঝির জন্য! আপনার আগের অর্ডারটি (${latestOpenOrder.orderCode}: ${latestOpenOrder.productName} × ${latestOpenOrder.quantity}) কোনো পরিবর্তন করা হয়নি।\n\n${wantedText}`;
    if (convKey && options?.recordMemory !== false) {
      appendConversationTurn(convKey, customerMessage, reply, {
        displayName: senderName || 'কাস্টমার',
          profileName: effectiveProfileName,
        platform,
      });
    }
    store.replyStats.localRepliesCount += 1;
    store.replyStats.lastProvider = 'local-wrong-product-guard';
    saveStore();
    return {
      reply,
      matchedProductId: wantedProd?.id ?? null,
      matchedProductName: wantedProd?.name ?? null,
      matchedProductIds: wantedProd ? [wantedProd.id] : [],
      replyImages: wantedProd
        ? resolveReplyImages({ productIds: [wantedProd.id], products, intent: 'ভুল পণ্য সংশোধন', customerMessage })
        : [],
      intent: 'ভুল পণ্য সংশোধন (সুরক্ষিত)',
    };
  }

  const moqAnalysis = !hasMediaData
    ? analyzeMoqInquiry(customerMessage, products, settings)
    : null;

  // Step A2.5: Instant MOQ Policy FAQ (e.g., "সরিষার তেল কি ১০ কেজিতে ধরা হবে?")
  if (moqAnalysis?.verdictCode === 'faq' && moqAnalysis.policyFaqReply) {
    const reply = moqAnalysis.policyFaqReply;
    if (convKey && options?.recordMemory !== false) {
      appendConversationTurn(convKey, customerMessage, reply, {
        displayName: senderName || 'কাস্টমার',
          profileName: effectiveProfileName,
        platform,
      });
    }
    store.replyStats.localRepliesCount += 1;
    store.replyStats.lastProvider = 'local-moq-faq';
    saveStore();
    return {
      reply,
      matchedProductId: null,
      matchedProductName: null,
      intent: 'MOQ নীতিমালা (০ টোকেন)',
    };
  }

  // Step A2.6: Ambiguous product variant guard (e.g., "আমন চাল ৩ কেজি" without ফুল/হাফ)
  if (
    moqAnalysis?.verdictCode === 'ambiguity' &&
    moqAnalysis.suggestedReply &&
    !explicitAddToOrder
  ) {
    const reply = moqAnalysis.suggestedReply;
    if (convKey && options?.recordMemory !== false) {
      appendConversationTurn(convKey, customerMessage, reply, {
        displayName: senderName || 'কাস্টমার',
          profileName: effectiveProfileName,
        platform,
      });
    }
    store.replyStats.localRepliesCount += 1;
    store.replyStats.lastProvider = 'local-ambiguity-guard';
    saveStore();
    return {
      reply,
      matchedProductId: null,
      matchedProductName: null,
      intent: 'পণ্য ভ্যারিয়েশন যাচাই',
    };
  }

  // Step A3: Explicit "add to my existing order" ("এই অর্ডারের সাথে ঘিও দেন")
  if (
    explicitAddToOrder &&
    latestOpenOrder &&
    localProductMatch &&
    options?.autoCreateOrder !== false
  ) {
    const qtyToAdd = localMsgQty || 1;
    const updatedOrder = addOrderItemRecord(
      latestOpenOrder,
      localProductMatch.product,
      localProductMatch.product.name,
      qtyToAdd,
      customerMessage
    );
    const reply = `আপনার আগের অর্ডারের (${updatedOrder.orderCode}) সাথে "${localProductMatch.product.name}" (${qtyToAdd}) যুক্ত করা হয়েছে!\n\n${formatOrderInvoice(updatedOrder)}`;
    if (convKey && options?.recordMemory !== false) {
      appendConversationTurn(convKey, customerMessage, reply, {
        displayName: senderName || 'কাস্টমার',
          profileName: effectiveProfileName,
        platform,
      });
    }
    store.replyStats.localRepliesCount += 1;
    store.replyStats.lastProvider = 'local-order-add-item';
    saveStore();
    return {
      reply,
      matchedProductId: localProductMatch.product.id,
      matchedProductName: localProductMatch.product.name,
      matchedProductIds: [localProductMatch.product.id],
      replyImages: resolveReplyImages({
        productIds: [localProductMatch.product.id],
        products,
        intent: 'আগের অর্ডারে পণ্য যুক্ত',
        customerMessage,
      }),
      intent: 'আগের অর্ডারে পণ্য যুক্ত',
      updatedOrder,
    };
  }

  // Step A4: New separate order using saved address ("ghi daw 1 kg amar thikanay")
  // Never merges into previous order unless customer explicitly said "এই অর্ডারের সাথে"!
  // Also enforces MOQ rules before creating any order!
  if (
    !explicitAddToOrder &&
    reuseSavedAddr &&
    isNewOrderActionPhrase(customerMessage) &&
    localProductMatch &&
    (savedContact.phone.length >= 8 || savedContact.address.length >= 6) &&
    options?.autoCreateOrder !== false &&
    !(moqAnalysis?.enabled && moqAnalysis.items.length > 0)
  ) {
    const orderQty = localMsgQty || 1;
    const targetSpec = parseProductMoqSpec(localProductMatch.product);
    if (moqAnalysis?.enabled && targetSpec.isMoqManaged && orderQty + 1e-9 < targetSpec.moqQty) {
      const rejectedValidation = validateMoqOrder(
        [
          {
            product: localProductMatch.product,
            spec: targetSpec,
            quantity: orderQty,
            rawQtyText: formatQtyDisplay(orderQty, targetSpec.unit),
            unitPrice: targetSpec.unitPrice,
            lineTotal: Math.round(orderQty * targetSpec.unitPrice),
            meetsOwnMoq: false,
          },
        ],
        {
          enabled: moqAnalysis.enabled,
          defaultMinKg: moqAnalysis.defaultMinKg,
          mixedThresholdKg: moqAnalysis.thresholdKg,
          mixedFreeAfterItemCount: moqAnalysis.mixedFreeAfterItemCount,
        }
      );
      const reply = formatMoqSummaryReply(rejectedValidation, settings);
      if (convKey && options?.recordMemory !== false) {
        appendConversationTurn(convKey, customerMessage, reply, {
          displayName: senderName || 'কাস্টমার',
          profileName: effectiveProfileName,
          platform,
        });
      }
      store.replyStats.localRepliesCount += 1;
      store.replyStats.lastProvider = 'local-moq-guard';
      saveStore();
      return {
        reply,
        matchedProductId: localProductMatch.product.id,
        matchedProductName: localProductMatch.product.name,
        intent: 'MOQ যাচাই (রিজেক্টেড)',
      };
    }

    const orderKey = `${senderName || 'cust'}|${savedContact.phone || savedContact.address}|${localProductMatch.product.id}|${orderQty}`;
    const lastOrderAt = recentAutoOrderKeys.get(orderKey);
    if (!lastOrderAt || Date.now() - lastOrderAt > 90 * 1000) {
      recentAutoOrderKeys.set(orderKey, Date.now());
      const pendingMergeTarget = findRecentPendingOrderForConsolidation(openOrders, {
        customerMessage,
        phone: savedContact.phone,
        senderName,
        incomingProduct: localProductMatch.product,
        incomingProductName: localProductMatch.product.name,
      });
      if (pendingMergeTarget) {
        const specPrice = parseProductMoqSpec(localProductMatch.product);
        const unitPrice = resolveVariantPriceForCartItem(
          specPrice,
          orderQty,
          `${customerMessage} ${localProductMatch.product.name}`
        ).unitPrice;
        const mergedOrder = consolidateIntoRecentPendingOrder(pendingMergeTarget, {
          customerName: savedContact.customerName,
          phone: savedContact.phone,
          address: savedContact.address,
          deliveryArea: savedContact.deliveryArea,
          items: [
            {
              productId: localProductMatch.product.id,
              productName: localProductMatch.product.name,
              quantity: orderQty,
              unitPrice,
            },
          ],
          customerMessage,
          mergeMode: 'append',
        });
        const reply = `আপনার আগের পেন্ডিং অর্ডারের (${mergedOrder.orderCode}) সাথে "${localProductMatch.product.name}" যুক্ত করে আপডেট করা হয়েছে!\n\n${formatOrderInvoice(mergedOrder)}`;
        if (convKey && options?.recordMemory !== false) {
          appendConversationTurn(convKey, customerMessage, reply, {
            displayName: senderName || 'কাস্টমার',
            profileName: effectiveProfileName,
            platform,
            phone: savedContact.phone || undefined,
            address: savedContact.address || undefined,
          });
        }
        store.replyStats.localRepliesCount += 1;
        store.replyStats.lastProvider = 'local-pending-order-merge';
        saveStore();
        return {
          reply,
          matchedProductId: mergedOrder.productId,
          matchedProductName: mergedOrder.productName,
          intent: 'পেন্ডিং অর্ডারে পণ্য যুক্ত',
          updatedOrder: mergedOrder,
        };
      }
      const newOrder = createOrderRecord({
        platform,
        source: options?.source || 'phone_notification',
        senderName: senderName || 'কাস্টমার',
        customerName: savedContact.customerName,
        phone: savedContact.phone,
        address: savedContact.address,
        product: localProductMatch.product,
        productName: localProductMatch.product.name,
        quantity: orderQty,
        deliveryArea: savedContact.deliveryArea,
        customerProblem: '',
        notes: `আগের ঠিকানায় নতুন অর্ডার: ${customerMessage.slice(0, 120)}`,
      });
      const prevNote = latestOpenOrder
        ? ` (আগের অর্ডার ${latestOpenOrder.orderCode} কনফার্মড/অপরিবর্তিত রয়েছে)`
        : '';
      const reply = `আপনার নতুন অর্ডারটি (${newOrder.orderCode}) আলাদাভাবে তৈরি করা হয়েছে${prevNote}!\n\n${formatOrderInvoice(newOrder)}`;
      if (convKey && options?.recordMemory !== false) {
        appendConversationTurn(convKey, customerMessage, reply, {
          displayName: senderName || 'কাস্টমার',
          profileName: effectiveProfileName,
          platform,
          phone: savedContact.phone || undefined,
          address: savedContact.address || undefined,
        });
      }
      store.replyStats.localRepliesCount += 1;
      store.replyStats.lastProvider = 'local-new-order-saved-address';
      saveStore();
      return {
        reply,
        matchedProductId: localProductMatch.product.id,
        matchedProductName: localProductMatch.product.name,
        intent: 'নতুন অর্ডার (আগের ঠিকানা)',
        createdOrder: newOrder,
      };
    }
  }

  // Step B: Smart Quantity Modification on Customer's Main Open Order ONLY when same product or no different product named
  // Also enforces MOQ rules so customers can't modify an order below MOQ!
  const requestedQty = !hasMediaData ? detectQuantityChange(customerMessage) : null;
  const mentionsDifferentProduct = Boolean(
    latestOpenOrder &&
      localProductMatch &&
      !orderContainsProduct(latestOpenOrder, localProductMatch.product)
  );
  if (
    requestedQty !== null &&
    latestOpenOrder &&
    !mentionsDifferentProduct &&
    !explicitAddToOrder &&
    !wrongProductComplaint &&
    options?.autoCreateOrder !== false
  ) {
    if (moqAnalysis?.enabled) {
      const baseItems: OrderItem[] =
        Array.isArray(latestOpenOrder.items) && latestOpenOrder.items.length > 0
          ? latestOpenOrder.items
          : [
              {
                productId: latestOpenOrder.productId,
                productName: latestOpenOrder.productName,
                quantity: latestOpenOrder.quantity,
                unitPrice: latestOpenOrder.unitPrice,
              },
            ];
      const targetProdId = localProductMatch?.product.id || latestOpenOrder.productId;
      const simulatedCart = baseItems
        .map((it) => {
          const prod = products.find((p) => p.id === it.productId || p.name === it.productName);
          if (!prod) return null;
          const spec = parseProductMoqSpec(prod);
          if (!spec.isMoqManaged) return null;
          const nextQty = prod.id === targetProdId ? requestedQty : it.quantity;
          return {
            product: prod,
            spec,
            quantity: nextQty,
            rawQtyText: formatQtyDisplay(nextQty, spec.unit),
            unitPrice: spec.unitPrice,
            lineTotal: Math.round(nextQty * spec.unitPrice),
            meetsOwnMoq: nextQty + 1e-9 >= spec.moqQty,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      if (simulatedCart.length > 0) {
        const modCheck = validateMoqOrder(simulatedCart, {
          enabled: moqAnalysis.enabled,
          defaultMinKg: moqAnalysis.defaultMinKg,
          mixedThresholdKg: moqAnalysis.thresholdKg,
          mixedFreeAfterItemCount: moqAnalysis.mixedFreeAfterItemCount,
        });
        if (!modCheck.accepted) {
          const reply = formatMoqSummaryReply(modCheck, settings);
          if (convKey && options?.recordMemory !== false) {
            appendConversationTurn(convKey, customerMessage, reply, {
              displayName: senderName || 'কাস্টমার',
          profileName: effectiveProfileName,
              platform,
            });
          }
          store.replyStats.localRepliesCount += 1;
          store.replyStats.lastProvider = 'local-moq-guard';
          saveStore();
          return {
            reply,
            matchedProductId: targetProdId || null,
            matchedProductName: localProductMatch?.product.name || latestOpenOrder.productName,
            intent: 'MOQ যাচাই (রিজেক্টেড)',
          };
        }
      }
    }

    const updatedOrder = updateOrderQuantityRecord(
      latestOpenOrder,
      requestedQty,
      customerMessage,
      localProductMatch?.product || null
    );
    const reply = `আপনার অর্ডারটি (${updatedOrder.orderCode}) আপডেট করা হয়েছে!\n\n${formatOrderInvoice(updatedOrder)}`;
    if (convKey && options?.recordMemory !== false) {
      appendConversationTurn(convKey, customerMessage, reply, {
        displayName: senderName || 'কাস্টমার',
          profileName: effectiveProfileName,
        platform,
      });
    }
    store.replyStats.localRepliesCount += 1;
    store.replyStats.lastProvider = 'local-order-update';
    saveStore();
    return {
      reply,
      matchedProductId: updatedOrder.productId,
      matchedProductName: updatedOrder.productName,
      intent: 'অর্ডার আপডেট',
      updatedOrder,
    };
  }

  const isInfoOnlyQuestion =
    /(মেয়াদ|এক্সপায়ার|কোয়ালিটি|উপকারিতা|কিভাবে|কীভাবে|কোথায়\s*থেকে|তৈরি|উপাদান|expiry|quality|benefit|how\s*to|ingredients?)/i.test(
      customerMessage
    ) &&
    extractPhoneFromText(customerMessage).length < 10 &&
    !reuseSavedAddr &&
    !/(অর্ডার|order|দাও|দেন|দিন|নিব|নেব|চাই|দাম\s*কত|কত\s*টাকা|মোট\s*কত|বিল\s*কত|price|koto|total|bill)/i.test(
      customerMessage
    );

  // Step A5: Smart MOQ & Unit-Price Validation Engine (single-source-of-truth analysis)
  // Dynamically respects the latest saved settings.knowledgeParagraph (threshold edits or MOQ off)!
  if (
    moqAnalysis?.enabled &&
    moqAnalysis.validation &&
    moqAnalysis.items.length > 0 &&
    !explicitAddToOrder &&
    !wrongProductComplaint &&
    !isInfoOnlyQuestion
  ) {
    const parsedItems = moqAnalysis.items;
    const validation = moqAnalysis.validation;
    const customerProfile = convKey ? store.customers[normalizeCustomerKey(convKey)] : undefined;
    const verifiedDetails = collectVerifiedOrderDetailsFromChat({
      customerMessage,
      history,
      explicitChatName,
      savedContact,
      profile: customerProfile,
      reuseSavedAddr,
      products,
    });
    const hasAllRequiredForOrder =
      verifiedDetails.hasName && verifiedDetails.hasPhone && verifiedDetails.hasAddress;
    const hasAnyContactHintInMsg =
      verifiedDetails.justGotPhone || verifiedDetails.justGotAddress || verifiedDetails.justGotName || reuseSavedAddr;
    const canConfirmNow =
      options?.autoCreateOrder !== false && hasAllRequiredForOrder && hasAnyContactHintInMsg;

    // If customer requested below MOQ -> REJECT cleanly, NEVER create order!
    if (!validation.accepted) {
      const reply = moqAnalysis.suggestedReply || formatMoqSummaryReply(validation, settings);
      if (convKey && options?.recordMemory !== false) {
        appendConversationTurn(convKey, customerMessage, reply, {
          displayName: senderName || 'কাস্টমার',
          profileName: effectiveProfileName,
          platform,
        });
      }
      store.replyStats.localRepliesCount += 1;
      store.replyStats.lastProvider = 'local-moq-guard';
      saveStore();
      const rejIds = parsedItems.map((it) => it.product.id);
      return {
        reply,
        matchedProductId: parsedItems.length === 1 ? parsedItems[0].product.id : parsedItems[0]?.product.id || null,
        matchedProductName: parsedItems.length === 1 ? parsedItems[0].product.name : parsedItems[0]?.product.name || null,
        matchedProductIds: rejIds,
        replyImages: resolveReplyImages({
          productIds: rejIds,
          products,
          intent: 'MOQ যাচাই (রিজেক্টেড)',
          customerMessage,
        }),
        intent: 'MOQ যাচাই (রিজেক্টেড)',
      };
    }

    // If valid MOQ product AND customer tried to give contact info, but name/phone/address is still incomplete ->
    // save what we got and ask ONLY for the missing fields! NEVER auto-fill 'কাস্টমার' or profile phone!
    if (options?.autoCreateOrder !== false && hasAnyContactHintInMsg && !hasAllRequiredForOrder) {
      if (convKey && options?.recordMemory !== false) {
        savePartialCustomerDetails(convKey, platform, senderName, effectiveProfileName, verifiedDetails);
      }
      const reply = buildMissingOrderInfoReply({
        hasName: verifiedDetails.hasName,
        hasPhone: verifiedDetails.hasPhone,
        hasAddress: verifiedDetails.hasAddress,
        hasProduct: true,
        knownName: verifiedDetails.name,
        productName: parsedItems.map((it) => it.product.name).join(', '),
      });
      if (convKey && options?.recordMemory !== false) {
        appendConversationTurn(convKey, customerMessage, reply, {
          displayName: verifiedDetails.hasName ? verifiedDetails.name : senderName || 'কাস্টমার',
          profileName: effectiveProfileName,
          platform,
          phone: verifiedDetails.hasPhone ? verifiedDetails.phone : undefined,
        });
      }
      store.replyStats.localRepliesCount += 1;
      store.replyStats.lastProvider = 'local-order-collect-info';
      saveStore();
      return {
        reply,
        matchedProductId: parsedItems.length === 1 ? parsedItems[0].product.id : null,
        matchedProductName: parsedItems.length === 1 ? parsedItems[0].product.name : null,
        intent: 'অর্ডারের তথ্য সংগ্রহ',
      };
    }

    // If valid AND customer supplied REAL name + phone + address -> CREATE/MERGE order!
    if (canConfirmNow) {
      const phoneToUse = verifiedDetails.phone;
      const addrToUse = verifiedDetails.address;
      const nameToUse = verifiedDetails.name;
      const orderKey = `${senderName || 'cust'}|${phoneToUse}|${parsedItems.map((i) => `${i.product.id}:${i.quantity}`).join(',')}`;
      const lastOrderAt = recentAutoOrderKeys.get(orderKey);
      if (!lastOrderAt || Date.now() - lastOrderAt > 90 * 1000) {
        recentAutoOrderKeys.set(orderKey, Date.now());
        const orderItems: OrderItem[] = parsedItems.map((it) => ({
          productId: it.product.id,
          productName: it.product.name,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
        }));
        const pendingMergeTarget = findRecentPendingOrderForConsolidation(openOrders, {
          customerMessage,
          phone: phoneToUse,
          senderName,
          incomingProduct: parsedItems.length === 1 ? parsedItems[0].product : null,
          incomingProductName: parsedItems.length === 1 ? parsedItems[0].product.name : null,
        });
        if (pendingMergeTarget) {
          const mergedOrder = consolidateIntoRecentPendingOrder(pendingMergeTarget, {
            customerName: nameToUse,
            phone: phoneToUse,
            address: addrToUse,
            deliveryArea: addrToUse ? inferDeliveryArea(addrToUse, savedContact.deliveryArea) : savedContact.deliveryArea,
            items: orderItems,
            customerMessage,
            mergeMode: 'smart',
          });
          const reply = `আপনার পেন্ডিং অর্ডারে (${mergedOrder.orderCode}) পণ্য ও তথ্য যুক্ত করে আপডেট করা হয়েছে!\n\n${formatOrderInvoice(mergedOrder)}`;
          if (convKey && options?.recordMemory !== false) {
            appendConversationTurn(convKey, customerMessage, reply, {
              displayName: nameToUse,
              profileName: effectiveProfileName,
              platform,
              phone: phoneToUse || undefined,
              address: addrToUse || undefined,
            });
          }
          store.replyStats.localRepliesCount += 1;
          store.replyStats.lastProvider = 'local-moq-order-merge';
          saveStore();
          return {
            reply,
            matchedProductId: mergedOrder.productId,
            matchedProductName: mergedOrder.productName,
            intent: 'অর্ডার আপডেট (ডুপ্লিকেট রোধ)',
            updatedOrder: mergedOrder,
          };
        }
        const newOrder = createOrderRecord({
          platform,
          source: options?.source || 'phone_notification',
          senderName: senderName || nameToUse,
          customerName: nameToUse,
          phone: phoneToUse,
          address: addrToUse,
          product: parsedItems[0].product,
          productName: parsedItems[0].product.name,
          quantity: parsedItems[0].quantity,
          items: orderItems,
          deliveryArea: addrToUse ? inferDeliveryArea(addrToUse, savedContact.deliveryArea) : savedContact.deliveryArea,
          notes: `স্মার্ট MOQ অর্ডার (${validation.reason}): ${customerMessage.slice(0, 120)}`,
        });
        const reply = formatOrderInvoice(newOrder);
        if (convKey && options?.recordMemory !== false) {
          appendConversationTurn(convKey, customerMessage, reply, {
            displayName: nameToUse,
            profileName: effectiveProfileName,
            platform,
            phone: phoneToUse || undefined,
            address: addrToUse || undefined,
          });
        }
        store.replyStats.localRepliesCount += 1;
        store.replyStats.lastProvider = 'local-moq-order';
        saveStore();
        return {
          reply,
          matchedProductId: newOrder.productId,
          matchedProductName: newOrder.productName,
          intent: 'স্মার্ট MOQ অর্ডার কনফার্ম',
          createdOrder: newOrder,
        };
      }
    }

    // Otherwise show full itemized summary + MOQ status & ask for name/phone/address/confirmation
    const reply = moqAnalysis.suggestedReply || formatMoqSummaryReply(validation, settings);
    if (convKey && options?.recordMemory !== false) {
      appendConversationTurn(convKey, customerMessage, reply, {
        displayName: senderName || 'কাস্টমার',
          profileName: effectiveProfileName,
        platform,
      });
    }
    store.replyStats.localRepliesCount += 1;
    store.replyStats.lastProvider = 'local-moq-summary';
    saveStore();
    const matchedIds = parsedItems.map((it) => it.product.id);
    const moqIntent =
      validation.reason === 'mixed_10kg_rule_ok' ? '১০ কেজি Mixed Order গ্রহণযোগ্য' : 'MOQ ও মূল্য সামারি';
    return {
      reply,
      matchedProductId: parsedItems.length === 1 ? parsedItems[0].product.id : parsedItems[0]?.product.id || null,
      matchedProductName: parsedItems.length === 1 ? parsedItems[0].product.name : parsedItems[0]?.product.name || null,
      matchedProductIds: matchedIds,
      replyImages: resolveReplyImages({
        productIds: matchedIds,
        products,
        intent: moqIntent,
        customerMessage,
      }),
      intent: moqIntent,
    };
  }

  // Step B.5: Auto-refresh live courier tracking when customer asks about order status / tracking
  if (
    store.integrations?.couriers?.autoTrackSync &&
    customerOrders.length > 0 &&
    /(ORD-\d+|আমার\s*অর্ডার|অর্ডারের?\s*(অবস্থা|স্ট্যাটাস|আপডেট)|কোথায়\s*আছে|কুরিয়ার|ট্র্যাকিং|tracking|cn\b|kobe\s*pabo|amar\s*order)/i.test(
      customerMessage
    )
  ) {
    const codeMatch = customerMessage.match(/ORD-\d+/i);
    const targetOrder = codeMatch
      ? customerOrders.find((o) => o.orderCode.toUpperCase() === codeMatch[0].toUpperCase())
      : customerOrders.find((o) => Boolean(o.trackingCode || o.consignmentId)) || customerOrders[0];
    if (targetOrder && hasCourierTrackingCredentials(store.integrations, targetOrder)) {
      try {
        const live = await fetchCourierTrackingStatus(store.integrations, targetOrder);
        const ordIdx = store.orders.findIndex((o) => o.id === targetOrder.id);
        if (ordIdx >= 0) {
          const applied = applyCourierSyncResultToOrder(ordIdx, live);
          Object.assign(targetOrder, applied.order);
          saveStore();
        }
      } catch {
        // Keep last saved courier status gracefully if remote courier API is temporarily unavailable
      }
    }
  }

  // Step C: Zero-Token Local Auto-Reply Engine (saves AI quota on FAQs, product list, prices, delivery, tracking!)
  if (!hasMediaData) {
    const localHit = tryLocalZeroTokenReply({
      message: customerMessage,
      products,
      settings,
      customerOrders,
      alreadyGreeted,
      history,
    });
    if (localHit) {
      if (convKey && options?.recordMemory !== false) {
        appendConversationTurn(convKey, customerMessage, localHit.reply, {
          displayName: senderName || 'কাস্টমার',
          profileName: effectiveProfileName,
          platform,
        });
      }
      store.replyStats.localRepliesCount += 1;
      store.replyStats.lastProvider = 'zero-token-local';
      saveStore();
      const localIds = localHit.matchedProductIds?.length
        ? localHit.matchedProductIds
        : localHit.matchedProductId
          ? [localHit.matchedProductId]
          : [];
      let sanitizedLocalReply = enforceFonyBazarReplyPolicy(localHit.reply, {
        alreadyGreeted: history.length > 0 || alreadyGreeted,
      });
      const localLooksLikeProductInfo =
        Boolean(localHit.matchedProductId || localIds.length > 0) ||
        /(?:৳|\d+\s*টাকা|দাম|রেট)/.test(sanitizedLocalReply);
      if (
        localLooksLikeProductInfo &&
        !isExplicitWholesaleIntent(customerMessage) &&
        !sanitizedLocalReply.includes('পাইকারি রেট জানতে চাই')
      ) {
        sanitizedLocalReply = `${sanitizedLocalReply}\n\n${buildRetailWholesaleMentionNotice(settings.orderPhone)}`;
      }
      return {
        reply: sanitizedLocalReply,
        matchedProductId: localHit.matchedProductId,
        matchedProductName: localHit.matchedProductName,
        matchedProductIds: localIds,
        replyImages: resolveReplyImages({
          productIds: localIds,
          products,
          intent: localHit.intent,
          customerMessage,
        }),
        intent: localHit.intent,
      };
    }
  }

  const historyText =
    history.length > 0
      ? `\n\nসম্পূর্ণ আগের কথোপকথন (${history.length}টি মেসেজ, শুরু থেকে সর্বশেষ — পুনরাবৃত্তি করবেন না ও সব তথ্য মনে রাখুন):\n${history
          .map((t) => `${t.role === 'customer' ? 'কাস্টমার' : 'আপনি'}: ${t.text}`)
          .join('\n')}`
      : '';

  const customerOrdersText = getCustomerOrdersContext(senderName, convKey);
  const rawSavedKnowledge = (settings.knowledgeParagraph || '').trim().slice(0, 16000);
  const strippedMarkersCheck = rawSavedKnowledge
    .replace(/\[(?:অ্যাডভান্সড অটোমেশন অপশন|ওজনভিত্তিক ডেলিভারি নিয়ম|ডেলিভারি পলিসি প্যারাগ্রাফ|ডেলিভারি চার্জ রিপ্লাই|ফ্রি ডেলিভারি রিপ্লাই)\][\s\S]*?\[\/(?:অ্যাডভান্সড অটোমেশন অপশন|ওজনভিত্তিক ডেলিভারি নিয়ম|ডেলিভারি পলিসি প্যারাগ্রাফ|ডেলিভারি চার্জ রিপ্লাই|ফ্রি ডেলিভারি রিপ্লাই)\]/g, '')
    .trim();
  const hasUserEditableInstructions = strippedMarkersCheck.length >= 20;

  const effectiveInstructionsBlock = hasUserEditableInstructions
    ? `\n\nদোকানদারের সর্বশেষ সেভ করা সম্পূর্ণ AI নির্দেশনা (সর্বোচ্চ অগ্রাধিকার — আপডেট সময়: ${settings.updatedAt || 'সর্বশেষ'} — হুবহু এই নির্দেশনাই মেনে চলুন):\n${rawSavedKnowledge}`
    : `\n\nডিফল্ট AI নির্দেশনা (দোকানদার নির্দেশনা বক্সে এখনো কাস্টম নিয়ম সেভ করেননি):\n${DEFAULT_FULL_AI_BEHAVIOR_INSTRUCTIONS}${rawSavedKnowledge ? `\n\n${rawSavedKnowledge}` : ''}`;

  const platformLabel =
    platform === 'whatsapp'
      ? 'WhatsApp'
      : platform === 'messenger'
        ? 'Facebook Messenger'
        : 'ফোন নোটিফিকেশন (WhatsApp/Messenger)';

  const greetingStateHint =
    history.length > 0 || alreadyGreeted
      ? 'চ্যাট অবস্থা: এই কাস্টমারকে আগে সালাম/স্বাগতম দেওয়া হয়ে গেছে — পুনরায় সালাম/স্বাগতম দেবেন না।'
      : 'চ্যাট অবস্থা: এটি কাস্টমারের প্রথম মেসেজ।';

  const mediaHint =
    options?.mediaType === 'image' && !options?.mediaBase64
      ? '\nবিশেষ নোট: কাস্টমার একটি ছবি পাঠিয়েছেন, কিন্তু নোটিফিকেশন থেকে ছবিটির পূর্ণ ফাইল দেখা যায়নি। নম্রভাবে জানান যে ছবিটি পেয়েছেন, দ্রুত দেখে উত্তর দেবেন অথবা পণ্যের নাম/প্রশ্ন লিখে দিলে এখনই দাম ও তথ্য জানাতে পারবেন।'
      : options?.mediaType === 'voice' && !options?.mediaBase64
        ? '\nবিশেষ নোট: কাস্টমার একটি ভয়েস মেসেজ পাঠিয়েছেন, কিন্তু নোটিফিকেশন থেকে অডিওটি শোনা যায়নি। নম্রভাবে জানান যে ভয়েসটি পেয়েছেন, শুনে উত্তর দেবেন অথবা সংক্ষেপে লিখে জানালে এখনই তথ্য ও অর্ডার সম্পন্ন করতে পারবেন।'
        : hasMediaData && mediaMimeNorm?.startsWith('image/')
          ? '\nবিশেষ নোট: কাস্টমার একটি ছবি পাঠিয়েছেন। ছবিটি খুব মনোযোগ দিয়ে দেখুন — যদি এটি কোনো পণ্যের ছবি হয় তবে ক্যাটালগের সাথে মিলিয়ে পণ্যের সঠিক ID matchedProductId ও matchedProductIds-এ দিন এবং দাম/বিবরণ বলুন; পেমেন্ট স্ক্রিনশট বা হাতে লেখা ঠিকানা হলে সব তথ্য mediaSummary-তে সংক্ষেপে লিখে দিন এবং orderDraft-এ নাম/ফোন/ঠিকানা বসান।'
          : hasMediaData && mediaMimeNorm?.startsWith('audio/')
            ? '\nবিশেষ নোট: কাস্টমার একটি ভয়েস মেসেজ পাঠিয়েছেন। অডিওটি মনোযোগ দিয়ে শুনে কাস্টমার কী বলেছেন তা সংক্ষেপে mediaSummary-তে লিখুন (পণ্যের নাম, পরিমাণ, নাম, ফোন বা ঠিকানা থাকলে অবশ্যই উল্লেখ করুন) এবং তার প্রশ্নের সঠিক ও সংক্ষিপ্ত বাংলা উত্তর দিন।'
            : '';

  const isWholesaleTurn = isExplicitWholesaleIntent(customerMessage);
  const channelCatalogContext = isWholesaleTurn
    ? `${buildWholesaleContextForAi(store.wholesaleConfig, store.products) || normalizeProductList(store.products)}`
    : `${normalizeProductList(products)}${moqAnalysis ? buildVerifiedMoqContextForAi(moqAnalysis, settings) : ''}`;
  const channelIsolationRule = isWholesaleTurn
    ? '- চ্যানেল নিরাপত্তা (কঠোর): এই কাস্টমার পাইকারি ক্রেতা — শুধুমাত্র পাইকারি লুজ, লট/বস্তা ও প্যাকেট রেট আলাদা আলাদা করে বলুন। কোনো সাধারণ/খুচরা/রিটেল দাম কখনোই উল্লেখ করবেন না।'
    : '- চ্যানেল নিরাপত্তা (কঠোর): এই কাস্টমার সাধারণ/খুচরা ক্রেতা — কখনোই কোনো পাইকারি, হোলসেল, বস্তা বা লট দাম বলবেন না বা অনুমান করবেন না। শুধু খুচরা দামই বলুন এবং প্রয়োজনে জানান যে আমরা খুচরা ও পাইকারি দুইভাবেই বিক্রি করি।';

  const systemInstruction = `আপনি "${settings.shopName}" এর একজন বাস্তব মানুষ সেলস এক্সিকিউটিভ (প্ল্যাটফর্ম: ${platformLabel}${senderName ? ` | প্রেরক: ${senderName}` : ''})।
${greetingStateHint}

দোকানের লাইভ তথ্য (আপডেট: ${settings.updatedAt || 'সর্বশেষ'}):
- ডেলিভারি: ${formatDeliveryPolicySummaryBn(settings)} (সময়: ${settings.deliveryTime})
- পেমেন্ট: ${settings.paymentMethods}
- ফোন: ${settings.orderPhone}
- ধরণ: ${TONE_MAP[settings.replyTone]}${settings.fallbackInstruction?.trim() ? `\n- অতিরিক্ত নির্দেশনা: ${settings.fallbackInstruction.trim()}` : ''}${effectiveInstructionsBlock}

${channelCatalogContext}${customerOrdersText}${historyText}${mediaHint}

টেকনিক্যাল আউটপুট অঙ্কর (কঠোর):
${channelIsolationRule}
- ক্যাটালগে নেই এমন কোনো প্রোডাক্ট, ভেরিয়েন্ট বা দাম কখনোই বানাবেন না।
- আগের সম্পূর্ণ চ্যাট পড়ে প্রাসঙ্গিক ও মানুষের মতো স্বাভাবিক উত্তর দিন — একই উত্তর কখনোই হুবহু পুনরাবৃত্তি করবেন না।
- কাস্টমার একই মেসেজে একাধিক প্রশ্ন করলে (যেমন: প্রাইস লিস্ট + ক্যাশ অন ডেলিভারি + ঢাকা ডেলিভারি চার্জ) প্রতিটি প্রশ্নেরই সংক্ষিপ্ত ও পরিষ্কার উত্তর দিন; একটিও বাদ দেবেন না।
- কাস্টমার "শুধু নাম দিন" চাইলে শুধু পণ্যের নামের তালিকা দিন (দাম ছাড়া)।
- কাস্টমার অর্ডার কনফার্মের পরে "ok" / "ওকে" / "ঠিক আছে" / "ধন্যবাদ" বললে আন্তরিকভাবে ১ লাইনে উত্তর দিন — কখনোই পুনরায় নাম/ফোন/ঠিকানা চাইবেন না।
- সাধারণ প্রশ্ন, আড্ডা, "তোমার বাসা কোথায়", "আমার সম্পর্কে কি জানো", "কোয়ালিটি কেমন" বা "আমার নাম তো এটা না" ধরনের মেসেজকে কখনোই নাম বা ঠিকানা ভাববেন না এবং shouldCreateOrder = false রাখুন।
- অর্ডার তৈরির ক্ষেত্রে চারটি তথ্য (পণ্য+পরিমাণ, কাস্টমারের আসল নাম, কাস্টমারের নিজের দেওয়া ফোন, পূর্ণ ঠিকানা) নিশ্চিত না হওয়া পর্যন্ত shouldCreateOrder = false রাখুন।
- কাস্টমার চ্যাটে নিজের আসল নাম বললে (অর্ডার না করলেও) orderDraft.customerName ফিল্ডে তা বসান।
- ডিসকাউন্ট চাইলে escalationCategory = "discount", পাইকারি চাইলে "wholesale", দুটোই হলে "both", অর্ডার বাতিলের অনুরোধ হলে "cancel_request" ও orderDraft.action = "cancel_request" দিন।
- পেন্ডিং অর্ডারে পরিবর্তন/নতুন পণ্য হলে orderDraft.action = "modify" বা "add_item" এবং targetOrderCode = আগের পেন্ডিং অর্ডার কোড দিন।
- যে পণ্যের সাথে ছবি যুক্ত আছে তার সঠিক ID matchedProductId ও matchedProductIds-এ দিন।`;

  const interactionInput = hasMediaData
    ? mediaMimeNorm!.startsWith('image/')
      ? [
          {
            type: 'image' as const,
            mime_type: mediaMimeNorm!,
            data: options!.mediaBase64!,
          },
          {
            type: 'text' as const,
            text:
              customerMessage && customerMessage !== '[ছবি পাঠানো হয়েছে]'
                ? `কাস্টমার এই ছবিটি ও মেসেজটি পাঠিয়েছেন: ${customerMessage}`
                : 'কাস্টমার এই ছবিটি পাঠিয়েছেন। ছবিটি দেখে ক্যাটালগের সাথে মিলিয়ে সঠিক উত্তর দিন এবং ছবিতে যা আছে তা mediaSummary-তে লিখুন।',
          },
        ]
      : mediaMimeNorm!.startsWith('audio/')
        ? [
            {
              type: 'audio' as const,
              mime_type: mediaMimeNorm!,
              data: options!.mediaBase64!,
            },
            {
              type: 'text' as const,
              text:
                customerMessage && customerMessage !== '[ভয়েস মেসেজ পাঠানো হয়েছে]'
                  ? `কাস্টমার এই ভয়েস মেসেজটি ও লেখা পাঠিয়েছেন: ${customerMessage}`
                  : 'কাস্টমারের এই বাংলা/ইংরেজি ভয়েস মেসেজটি শুনে কাস্টমার কী বলেছেন তা mediaSummary-তে লিখুন এবং সঠিক উত্তর দিন।',
            },
          ]
        : customerMessage
    : customerMessage;

  const preferredOrder: AiProviderId[] =
    Array.isArray(settings.preferredAiOrder) && settings.preferredAiOrder.length > 0
      ? settings.preferredAiOrder
      : ['gemini', 'openrouter', 'groq', 'openai', 'deepseek'];

  // When incoming message contains image or voice, always prioritize Gemini multimodal first!
  const effectiveProviderOrder: AiProviderId[] = hasMediaData
    ? ['gemini', ...preferredOrder.filter((p) => p !== 'gemini')]
    : preferredOrder;

  let rawText: string | undefined;
  let usedProvider: string = 'gemini';
  let usedFallback = false;
  let lastErr: unknown;

  const geminiResponseFormat = {
    type: 'text' as const,
    mime_type: 'application/json',
    schema: {
      type: 'object',
      properties: {
        reply: {
          type: 'string',
          description:
            'Natural, clean, well-spaced customer reply. Short 1-2 lines for simple queries; numbered list with blank lines between items for product/price lists; clean line-by-line invoice layout for orders. No repeated greeting and no markdown asterisks (**).',
        },
        matchedProductId: { type: ['string', 'null'] },
        matchedProductName: { type: ['string', 'null'] },
        matchedProductIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'All catalog product IDs relevant to this customer query so their photos can be auto-attached.',
        },
        mediaSummary: {
          type: ['string', 'null'],
          description:
            'Concise Bengali summary/transcript of what the customer said in the voice note or showed in the image (product, qty, TrxID, name, phone, address). Null if text-only.',
        },
        intent: { type: 'string' },
        escalationCategory: {
          type: ['string', 'null'],
          enum: ['none', 'discount', 'wholesale', 'both', 'cancel_request', null],
        },
        orderDraft: {
          type: ['object', 'null'],
          properties: {
            action: {
              type: ['string', 'null'],
              enum: ['none', 'create', 'modify', 'add_item', 'cancel_request', null],
            },
            shouldCreateOrder: { type: 'boolean' },
            targetOrderCode: { type: ['string', 'null'] },
            customerName: { type: ['string', 'null'] },
            phone: { type: ['string', 'null'] },
            address: { type: ['string', 'null'] },
            quantity: { type: ['number', 'null'] },
            deliveryArea: {
              type: ['string', 'null'],
              enum: ['inside_dhaka', 'outside_dhaka', 'unknown', null],
            },
            cancelReason: { type: ['string', 'null'] },
          },
          required: ['shouldCreateOrder'],
        },
      },
      required: ['reply', 'matchedProductId', 'matchedProductName', 'intent'],
    },
  };

  const geminiTimeoutPrimary = hasMediaData ? 20000 : 10000;
  const geminiTimeoutFallback = hasMediaData ? 18000 : 8000;

  for (const provider of effectiveProviderOrder) {
    if (provider === 'gemini') {
      if (!process.env.GEMINI_API_KEY?.trim()) continue;
      const healthyAttempts = GEMINI_TEXT_FALLBACK_MODELS.filter((a) => !isAiModelInCooldown(a.model));
      const candidates =
        healthyAttempts.length > 0
          ? healthyAttempts
          : [GEMINI_TEXT_FALLBACK_MODELS[GEMINI_TEXT_FALLBACK_MODELS.length - 1]];
      for (let i = 0; i < candidates.length; i += 1) {
        const attempt = candidates[i];
        const startedAt = Date.now();
        try {
          const interaction = await withAiTimeout(
            getAiClient().interactions.create({
              model: attempt.model,
              input: interactionInput,
              system_instruction: systemInstruction,
              generation_config: { thinking_level: attempt.thinking },
              store: false,
              response_format: geminiResponseFormat,
            }),
            i === 0 ? geminiTimeoutPrimary : geminiTimeoutFallback,
            attempt.model
          );
          rawText = interaction.output_text?.trim();
          if (rawText) {
            recordAiAttemptSuccess(attempt.model, Date.now() - startedAt);
            usedProvider = attempt.model;
            if (attempt.model !== GEMINI_TEXT_FALLBACK_MODELS[0].model) {
              usedFallback = true;
            }
            break;
          }
          recordAiAttemptFailure(attempt.model, new Error('Empty response text'));
        } catch (err) {
          lastErr = err;
          recordAiAttemptFailure(attempt.model, err);
          console.warn(`AI model ${attempt.model} failed, switching immediately:`, err instanceof Error ? err.message : err);
        }
      }
      if (rawText) break;
    } else if (!hasMediaData) {
      if (isAiModelInCooldown(provider)) continue;
      try {
        const extRes = await callOpenAiCompatibleProvider({
          provider,
          systemInstruction,
          userMessage: customerMessage,
          history,
          timeoutMs: 10000,
        });
        if (extRes.content) {
          rawText = extRes.content;
          usedProvider = extRes.modelUsed;
          usedFallback = true;
          break;
        }
      } catch (err) {
        lastErr = err;
        console.warn(`AI provider ${provider} failed, switching immediately:`, err instanceof Error ? err.message : err);
      }
    }
  }

  // Last-resort fast rescue: if all primary attempts were skipped by cooldown or failed, try gemini-helium once briefly
  if (!rawText && process.env.GEMINI_API_KEY?.trim() && !hasMediaData) {
    const rescueModel = 'gemini-3.5-flash-lite';
    const startedAt = Date.now();
    try {
      const interaction = await withAiTimeout(
        getAiClient().interactions.create({
          model: rescueModel,
          input: interactionInput,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: 'minimal' },
          store: false,
          response_format: geminiResponseFormat,
        }),
        7000,
        rescueModel
      );
      const rescued = interaction.output_text?.trim();
      if (rescued) {
        recordAiAttemptSuccess(rescueModel, Date.now() - startedAt);
        rawText = rescued;
        usedProvider = `${rescueModel} (auto-rescue)`;
        usedFallback = true;
      }
    } catch (err) {
      lastErr = err;
      recordAiAttemptFailure(rescueModel, err);
    }
  }

  // Voice Note Fail-Safe: If multimodal Gemini failed OR couldn't hear the voice clip,
  // run dedicated gemini-3.5-transcribe to extract exact speech and route cleanly through our full catalog/MOQ/order pipeline!
  if (hasMediaData && mediaMimeNorm?.startsWith('audio/')) {
    let needsTranscribeFallback = !rawText;
    if (rawText) {
      try {
        const quickParsed = JSON.parse(rawText) as { reply?: string; mediaSummary?: string | null };
        const qReply = String(quickParsed.reply || '').toLowerCase();
        if (
          !quickParsed.mediaSummary &&
          /(শুনতে\s*পাচ্ছি\s*না|অডিও.*(বোঝা\s*যাচ্ছে\s*না|শোনা\s*যাচ্ছে\s*না|পাঠা|অস্পষ্ট)|voice.*(unclear|not\s*clear|can't\s*hear))/i.test(
            qReply
          )
        ) {
          needsTranscribeFallback = true;
        }
      } catch {
        // leave needsTranscribeFallback as is
      }
    }
    if (needsTranscribeFallback && options?.mediaBase64) {
      const transcript = await transcribeAudioWithGemini(options.mediaBase64, mediaMimeNorm);
      if (transcript) {
        const textWithNote =
          customerMessage && !/^\[ভয়েস মেসেজ/i.test(customerMessage)
            ? `${transcript}\n${customerMessage}`
            : transcript;
        const transcribedResult = await generateProductReply(textWithNote, platform, senderName, {
          ...options,
          mediaBase64: undefined,
          mediaMimeType: undefined,
          mediaType: 'voice',
        });
        return {
          ...transcribedResult,
          mediaSummary: transcribedResult.mediaSummary || transcript,
        };
      }
    }
  }

  // Final safety net: if ALL AI providers are out of quota/failed, pause guessing and alert admin cleanly!
  if (!rawText) {
    console.warn('All AI providers failed, serving policy-compliant backup & alerting admin:', lastErr);
    const wantsFullList = /(লিস্ট|তালিকা|কী কী|কি কি|সব প্রোডাক্ট|সব পণ্য|menu|list|catalog)/i.test(customerMessage);
    const isPhoneCallEvent = /(missed call|voice call|video call|মিসড কল|ফোন কল|কল করেছেন)/i.test(customerMessage);
    const rawFallbackReply = isPhoneCallEvent
      ? 'আপনার কলটি আমরা পেয়েছি। এই মুহূর্তে আমাদের প্রতিনিধিরা অন্য কাস্টমারদের সেবায় ব্যস্ত আছেন। খুব দ্রুত আমাদের একজন প্রতিনিধি আপনার সঙ্গে যোগাযোগ করবেন। এর মধ্যে কোনো প্রশ্ন থাকলে এখানে মেসেজ করতে পারেন।'
      : (hasMediaData && mediaMimeNorm?.startsWith('audio/')) || options?.mediaType === 'voice'
        ? 'আপনার পাঠানো ভয়েস মেসেজটি পেয়েছি। এটি শুনে আপনাকে বিস্তারিত জানাচ্ছি। আপনার অন্য কোনো প্রশ্ন বা মতামত থাকলে জানাতে পারেন।'
        : (hasMediaData && mediaMimeNorm?.startsWith('image/')) || options?.mediaType === 'image'
          ? 'আপনার পাঠানো ছবিটি পেয়েছি। ছবিটি দেখে আপনাকে বিস্তারিত জানাচ্ছি। এ বিষয়ে আপনার অন্য কোনো প্রশ্ন বা মতামত থাকলে জানাতে পারেন।'
          : wantsFullList
            ? formatSpacedCatalogReply(products, settings)
            : `${history.length === 0 && !alreadyGreeted && /(সালাম|salam|assalam)/i.test(customerMessage) ? 'ওয়ালাইকুম আসসালাম! ' : ''}আপনার মেসেজটি পেয়েছি। বিষয়টি নিশ্চিত করে আমাদের একজন প্রতিনিধি দ্রুত আপনার সঙ্গে যোগাযোগ করে জানিয়ে দেবেন।`;
    const fallbackReply = enforceFonyBazarReplyPolicy(rawFallbackReply, {
      alreadyGreeted: history.length > 0 || alreadyGreeted,
    });
    // Alert admin immediately on AI outage/failure so customer isn't left waiting!
    if (options?.recordMemory !== false && !wantsFullList) {
      recordEscalation({
        platform,
        source: escSource,
        senderName: senderName || 'কাস্টমার',
        phone: profilePhone || extractPhoneFromText(customerMessage),
        category: 'other',
        customerMessage: `[AI ব্যর্থ — এডমিন উত্তর প্রয়োজন]\n${customerMessage}`,
        replyMessage: fallbackReply,
        matchedProductName: null,
      });
    }
    if (convKey && options?.recordMemory !== false) {
      appendConversationTurn(convKey, customerMessage, fallbackReply, {
        displayName: senderName || 'কাস্টমার',
        profileName: effectiveProfileName,
        platform,
        mediaType: options?.mediaType || 'text',
      });
    }
    store.replyStats.fallbackRepliesCount += 1;
    store.replyStats.lastProvider = 'local-emergency-fallback';
    saveStore();
    return {
      reply: fallbackReply,
      matchedProductId: null,
      matchedProductName: null,
      matchedProductIds: [],
      replyImages: [],
      intent: 'জরুরি ব্যাকআপ ও এডমিন অ্যালার্ট',
    };
  }

  if (usedFallback) {
    store.replyStats.fallbackRepliesCount += 1;
  } else {
    store.replyStats.aiRepliesCount += 1;
  }
  store.replyStats.lastProvider = usedProvider;
  saveStore();

  let parsed: GeneratedReplyResult;
  try {
    parsed = JSON.parse(rawText) as GeneratedReplyResult;
  } catch {
    parsed = {
      reply: rawText,
      matchedProductId: null,
      matchedProductName: null,
      intent: 'সাধারণ প্রশ্ন',
      orderDraft: null,
    };
  }

  const mediaSummaryText =
    typeof parsed.mediaSummary === 'string' && parsed.mediaSummary.trim()
      ? parsed.mediaSummary.trim().slice(0, 500)
      : '';
  const effectiveCustomerText = [customerMessage, mediaSummaryText].filter(Boolean).join(' ').trim();

  const matched = parsed.matchedProductId
    ? products.find((p) => p.id === parsed.matchedProductId) ?? null
    : null;

  let cleanReply = stripRepeatedGreeting(
    String(parsed.reply || ''),
    history.length > 0 || alreadyGreeted
  );
  let createdOrder: Order | null = null;
  let updatedOrder: Order | null = null;
  let createdEscalation: Escalation | null = null;

  const draft = parsed.orderDraft;
  const phoneVal = (draft?.phone || '').trim();
  const addressVal = (draft?.address || '').trim();
  const customerProfileForAi = convKey ? store.customers[normalizeCustomerKey(convKey)] : undefined;

  const historyProdQty = extractLatestProductAndQtyFromHistory(
    effectiveCustomerText,
    history,
    products,
    draft?.quantity || localMsgQty
  );
  const resolvedMatched =
    matched ||
    (parsed.matchedProductName
      ? findBestMatchingProduct(parsed.matchedProductName, products, 4)?.product ?? null
      : null) ||
    localProductMatch?.product ||
    (mediaSummaryText ? findBestMatchingProduct(mediaSummaryText, products, 4)?.product ?? null : null) ||
    historyProdQty.product ||
    null;

  const verifiedChat = collectVerifiedOrderDetailsFromChat({
    customerMessage: effectiveCustomerText,
    history,
    explicitChatName,
    draftName: draft?.customerName,
    draftPhone: phoneVal,
    draftAddress: addressVal,
    savedContact,
    profile: customerProfileForAi,
    reuseSavedAddr,
    products,
  });

  // Persist any newly learned name/address immediately so multi-turn collection never forgets earlier pieces!
  if (convKey && options?.recordMemory !== false && (verifiedChat.justGotName || verifiedChat.justGotAddress)) {
    savePartialCustomerDetails(convKey, platform, senderName, effectiveProfileName, verifiedChat);
  }

  const effectivePhone = verifiedChat.phone;
  const effectiveAddress = verifiedChat.address;
  const effectiveCustomerName = verifiedChat.name;

  // Handle AI-detected order cancel request (keep pending + alert admin/moderator!)
  if (
    (draft?.action === 'cancel_request' || parsed.escalationCategory === 'cancel_request') &&
    options?.recordMemory !== false
  ) {
    const targetOrder =
      (draft?.targetOrderCode
        ? openOrders.find(
            (o) => o.orderCode.toUpperCase() === String(draft.targetOrderCode).toUpperCase()
          )
        : null) || latestOpenOrder;
    cleanReply = `আপনার অর্ডার${targetOrder ? ` (${targetOrder.orderCode})` : ''} বাতিলের অনুরোধটি আমরা পেয়েছি। আপাতত এটি পেন্ডিং অবস্থায় রাখা হয়েছে—আমাদের অ্যাডমিন/মডারেটর টিম দ্রুত আপনার সাথে যোগাযোগ করবে।`;
    createdEscalation = flagOrderCancelRequest({
      order: targetOrder,
      platform,
      source: escSource,
      senderName: senderName || 'কাস্টমার',
      phone: phoneVal || profilePhone || extractPhoneFromText(customerMessage),
      customerMessage,
      replyMessage: cleanReply,
    });
    updatedOrder = targetOrder;
  } else if (
    (draft?.action === 'add_item' || explicitAddToOrder) &&
    latestOpenOrder &&
    resolvedMatched &&
    options?.autoCreateOrder !== false &&
    (latestOpenOrder.status === 'pending' || explicitAddToOrder)
  ) {
    const requestedTarget = draft?.targetOrderCode
      ? openOrders.find(
          (o) => o.orderCode.toUpperCase() === String(draft.targetOrderCode).toUpperCase()
        )
      : null;
    const targetOrder =
      (requestedTarget && (requestedTarget.status === 'pending' || explicitAddToOrder)
        ? requestedTarget
        : null) ||
      openOrders.find((o) => o.status === 'pending') ||
      latestOpenOrder;
    const addQty = Math.max(0.05, Number(draft?.quantity || localMsgQty || 1));
    updatedOrder = addOrderItemRecord(
      targetOrder,
      resolvedMatched,
      resolvedMatched.name,
      addQty,
      customerMessage
    );
    cleanReply = `আপনার আগের অর্ডারের (${updatedOrder.orderCode}) সাথে "${resolvedMatched.name}" (${addQty}) যুক্ত করা হয়েছে!\n\n${formatOrderInvoice(updatedOrder)}`;
  } else if (
    draft?.action === 'modify' &&
    latestOpenOrder &&
    Number(draft?.quantity || 0) > 0 &&
    !wrongProductComplaint &&
    options?.autoCreateOrder !== false
  ) {
    const targetOrder =
      (draft.targetOrderCode
        ? openOrders.find(
            (o) => o.orderCode.toUpperCase() === String(draft.targetOrderCode).toUpperCase()
          )
        : null) || latestOpenOrder;
    const aiTargetsDifferentProduct = Boolean(
      (resolvedMatched || parsed.matchedProductName) &&
        !orderContainsProduct(targetOrder, resolvedMatched, parsed.matchedProductName)
    );

    // STRICT SAFETY: Never overwrite an existing order's product quantity when customer requested a DIFFERENT product!
    if (aiTargetsDifferentProduct && !explicitAddToOrder) {
      const orderQty = Math.max(0.05, Number(draft.quantity || localMsgQty || 1));
      const candidateProductName = (resolvedMatched?.name || parsed.matchedProductName || 'অর্ডারকৃত পণ্য').trim();
      const specForPrice = resolvedMatched ? parseProductMoqSpec(resolvedMatched) : null;
      const computedUnitPrice = specForPrice
        ? resolveVariantPriceForCartItem(specForPrice, orderQty, `${customerMessage} ${candidateProductName}`).unitPrice
        : resolvedMatched
          ? resolvedMatched.price
          : 0;
      const pendingMergeTarget = findRecentPendingOrderForConsolidation(openOrders, {
        customerMessage,
        phone: effectivePhone,
        senderName,
        incomingProduct: resolvedMatched,
        incomingProductName: candidateProductName,
      });
      if (pendingMergeTarget) {
        updatedOrder = consolidateIntoRecentPendingOrder(pendingMergeTarget, {
          customerName: effectiveCustomerName,
          phone: effectivePhone,
          address: effectiveAddress,
          deliveryArea: draft.deliveryArea || savedContact.deliveryArea || 'unknown',
          items: [
            {
              productId: resolvedMatched ? resolvedMatched.id : null,
              productName: candidateProductName,
              quantity: orderQty,
              unitPrice: computedUnitPrice,
            },
          ],
          customerMessage,
          mergeMode: 'append',
        });
        cleanReply = `আপনার পেন্ডিং অর্ডারের (${updatedOrder.orderCode}) সাথে "${candidateProductName}" যুক্ত করে আপডেট করা হয়েছে!\n\n${formatOrderInvoice(updatedOrder)}`;
      } else if (verifiedChat.hasName && verifiedChat.hasPhone && verifiedChat.hasAddress) {
        const orderKey = `${senderName || 'cust'}|${effectivePhone}|${resolvedMatched?.id || candidateProductName}|${orderQty}`;
        const lastOrderAt = recentAutoOrderKeys.get(orderKey);
        if (!lastOrderAt || Date.now() - lastOrderAt > 90 * 1000) {
          recentAutoOrderKeys.set(orderKey, Date.now());
          createdOrder = createOrderRecord({
            platform,
            source: options?.source || 'phone_notification',
            senderName: senderName || effectiveCustomerName,
            customerName: effectiveCustomerName,
            phone: effectivePhone,
            address: effectiveAddress,
            product: resolvedMatched,
            productName: candidateProductName,
            quantity: orderQty,
            deliveryArea: draft.deliveryArea || savedContact.deliveryArea || 'unknown',
            customerProblem: '',
            notes: `নতুন পণ্যের আলাদা অর্ডার: ${customerMessage.slice(0, 120)}`,
          });
          cleanReply = `আপনার নতুন অর্ডারটি (${createdOrder.orderCode}) আলাদাভাবে তৈরি করা হয়েছে (আগের অর্ডার ${targetOrder.orderCode} কনফার্মড/অপরিবর্তিত রয়েছে)!\n\n${formatOrderInvoice(createdOrder)}`;
        }
      } else {
        cleanReply = buildMissingOrderInfoReply({
          hasName: verifiedChat.hasName,
          hasPhone: verifiedChat.hasPhone,
          hasAddress: verifiedChat.hasAddress,
          hasProduct: true,
          knownName: effectiveCustomerName,
          productName: candidateProductName,
        });
      }
    } else {
      updatedOrder = updateOrderQuantityRecord(
        targetOrder,
        Number(draft.quantity),
        customerMessage,
        resolvedMatched
      );
      cleanReply = `আপনার অর্ডারটি (${updatedOrder.orderCode}) আপডেট করা হয়েছে!\n\n${formatOrderInvoice(updatedOrder)}`;
    }
  } else if (
    options?.autoCreateOrder &&
    !wrongProductComplaint &&
    !isQuestionOrChitchatMessage(customerMessage) &&
    !isAckOrClosingMessage(customerMessage) &&
    !classifyNonReplyableSystemEvent(customerMessage) &&
    (draft?.shouldCreateOrder === true || draft?.action === 'create')
  ) {
    const hasRealName = verifiedChat.hasName;
    const hasRealPhone = verifiedChat.hasPhone;
    const hasRealAddress = verifiedChat.hasAddress;
    const candidateProductName = (resolvedMatched?.name || parsed.matchedProductName || '').trim();
    const hasRealProduct = Boolean(
      resolvedMatched || !isGenericPlaceholderProductName(candidateProductName)
    );

    if (!hasRealProduct || !hasRealName || !hasRealPhone || !hasRealAddress) {
      // Only replace AI's reply if the AI fabricated an order ID (ORD-XXXX) without having all 4 verified fields
      if (/ORD-\d{3,}/i.test(cleanReply) || /অর্ডারটি?\s*কনফার্ম\s*(?:হয়েছে|হয়েছে|করা\s*হয়েছে|করা\s*হয়েছে)/i.test(cleanReply)) {
        cleanReply = buildMissingOrderInfoReply({
          hasName: hasRealName,
          hasPhone: hasRealPhone,
          hasAddress: hasRealAddress,
          hasProduct: hasRealProduct,
          knownName: effectiveCustomerName,
          productName: hasRealProduct ? candidateProductName : '',
        });
      }
    } else {
      const orderQty = Math.max(
        0.05,
        Number(draft?.quantity || localMsgQty || historyProdQty.quantity || 1)
      );
      const specForPrice = resolvedMatched ? parseProductMoqSpec(resolvedMatched) : null;
      const computedUnitPrice = specForPrice
        ? resolveVariantPriceForCartItem(specForPrice, orderQty, `${customerMessage} ${candidateProductName}`).unitPrice
        : resolvedMatched
          ? resolvedMatched.price
          : 0;
      const incomingItems: OrderItem[] = [
        {
          productId: resolvedMatched ? resolvedMatched.id : null,
          productName: candidateProductName,
          quantity: orderQty,
          unitPrice: computedUnitPrice,
        },
      ];

      // 30-minute hard duplicate-order shield (prevents ORD-1037 -> ORD-1038 duplicates!)
      const existingRecentDup = findRecentDuplicateOrder({
        phone: effectivePhone,
        senderName,
        productId: resolvedMatched?.id ?? null,
        productName: candidateProductName,
        quantity: orderQty,
      });

      // Check for a pending order from this same customer -> UPDATE instead of creating a duplicate!
      const pendingMergeTarget = existingRecentDup
        ? null
        : findRecentPendingOrderForConsolidation(openOrders, {
            customerMessage,
            phone: effectivePhone,
            senderName,
            incomingProduct: resolvedMatched,
            incomingProductName: candidateProductName,
          });

      if (existingRecentDup) {
        cleanReply = `আপনার অর্ডারটি (${existingRecentDup.orderCode}) ইতিমধ্যেই রেকর্ড করা হয়েছে!\n\n${formatOrderInvoice(existingRecentDup)}`;
      } else if (pendingMergeTarget) {
        updatedOrder = consolidateIntoRecentPendingOrder(pendingMergeTarget, {
          customerName: effectiveCustomerName,
          phone: effectivePhone,
          address: effectiveAddress,
          deliveryArea: draft?.deliveryArea || savedContact.deliveryArea || 'unknown',
          items: incomingItems,
          customerMessage,
          mergeMode: 'smart',
        });
        cleanReply = `আপনার পেন্ডিং অর্ডারে (${updatedOrder.orderCode}) পণ্য ও তথ্য যুক্ত করে আপডেট করা হয়েছে!\n\n${formatOrderInvoice(updatedOrder)}`;
      } else {
        const orderKey = `${senderName || 'cust'}|${effectivePhone}|${resolvedMatched?.id || candidateProductName}|${orderQty}`;
        const lastOrderAt = recentAutoOrderKeys.get(orderKey);
        if (!lastOrderAt || Date.now() - lastOrderAt > 90 * 1000) {
          recentAutoOrderKeys.set(orderKey, Date.now());
          createdOrder = createOrderRecord({
            platform,
            source: options.source || 'phone_notification',
            senderName: senderName || effectiveCustomerName,
            customerName: effectiveCustomerName,
            phone: effectivePhone,
            address: effectiveAddress,
            product: resolvedMatched,
            productName: candidateProductName,
            quantity: orderQty,
            items: incomingItems,
            deliveryArea: draft?.deliveryArea || savedContact.deliveryArea || 'unknown',
            customerProblem: '',
            notes: `চ্যাট থেকে অটো-অর্ডার: ${customerMessage.slice(0, 120)}`,
          });
          cleanReply = formatOrderInvoice(createdOrder);
        }
      }
    }
  }

  // Flag bargaining / discount / wholesale requests
  const detectedCategory = mergeEscalationCategories(
    parsed.escalationCategory,
    detectEscalationCategory(effectiveCustomerText)
  );
  if (!createdEscalation && detectedCategory && options?.recordMemory !== false) {
    createdEscalation = recordEscalation({
      platform,
      source: escSource,
      senderName: senderName || 'কাস্টমার',
      phone: phoneVal || profilePhone || extractPhoneFromText(effectiveCustomerText),
      category: detectedCategory,
      customerMessage: mediaSummaryText ? `${customerMessage}\n[মিডিয়া: ${mediaSummaryText}]` : customerMessage,
      replyMessage: cleanReply,
      matchedProductName: resolvedMatched ? resolvedMatched.name : parsed.matchedProductName || null,
    });
  }

  const candidateProductIds = Array.from(
    new Set(
      [
        matched?.id,
        resolvedMatched?.id,
        ...(Array.isArray(parsed.matchedProductIds) ? parsed.matchedProductIds : []),
      ].filter((id): id is string => Boolean(id))
    )
  );
  const intentStr = String(parsed.intent || 'সাধারণ প্রশ্ন').trim();
  const replyImages = resolveReplyImages({
    productIds: candidateProductIds,
    products,
    intent: intentStr,
    customerMessage,
    mediaSummary: mediaSummaryText,
  });

  if (convKey && options?.recordMemory !== false) {
    const aiDraftName = cleanProfileNameText(draft?.customerName || '').slice(0, 80);
    const confirmedNameForTurn =
      (explicitChatName && isUsableOrderCustomerName(explicitChatName) ? explicitChatName : '') ||
      (advOpts.autoUpdateCustomerNameFromChat &&
      aiDraftName &&
      isUsableOrderCustomerName(aiDraftName) &&
      aiDraftName.toLowerCase() !== effectiveSenderDisplay.trim().toLowerCase() &&
      effectiveCustomerText.includes(aiDraftName)
        ? aiDraftName
        : '');
    const turnTextForMemory = mediaSummaryText
      ? `${customerMessage}\n[মিডিয়া থেকে প্রাপ্ত: ${mediaSummaryText}]`
      : customerMessage;
    appendConversationTurn(convKey, turnTextForMemory, cleanReply, {
      displayName: senderName || 'কাস্টমার',
      profileName: effectiveProfileName,
      confirmedName: confirmedNameForTurn || undefined,
      platform,
      phone: phoneVal || profilePhone || undefined,
      address: addressVal || undefined,
      mediaType: options?.mediaType || 'text',
    });
  }

  // Mandatory universal policy pass: strictly remove forbidden salutations, markdown (**), and repeat greetings
  let finalPolicyReply = enforceFonyBazarReplyPolicy(cleanReply, {
    alreadyGreeted: history.length > 0 || alreadyGreeted,
  });
  const aiLooksLikeProductInfo =
    Boolean(matched || resolvedMatched) ||
    /(?:৳|\d+\s*টাকা|দাম|রেট)/.test(finalPolicyReply);
  if (
    !isWholesaleTurn &&
    aiLooksLikeProductInfo &&
    !finalPolicyReply.includes('পাইকারি রেট জানতে চাই') &&
    !/(ক্যানসেল|বাতিল|অর্ডার কনফার্ম)/i.test(finalPolicyReply)
  ) {
    finalPolicyReply = `${finalPolicyReply}\n\n${buildRetailWholesaleMentionNotice(settings.orderPhone)}`;
  }

  // Safety escalation guard: auto-notify admin if 3-4kg unconfigured delivery, >19kg home delivery, or wrong-product complaint
  const needsAdminPolicyReview =
    wrongProductComplaint ||
    (/(?:^|\D)(?:3|4|৩|৪)\s*(?:কেজি|kg)/i.test(effectiveCustomerText) &&
      /(ডেলিভারি|delivery|চার্জ|charge|খরচ)/i.test(effectiveCustomerText) &&
      !/(আমন|গাঞ্জিয়া|ganjia)/i.test(effectiveCustomerText));
  if (!createdEscalation && needsAdminPolicyReview && options?.recordMemory !== false) {
    createdEscalation = recordEscalation({
      platform,
      source: escSource,
      senderName: senderName || 'কাস্টমার',
      phone: phoneVal || profilePhone || extractPhoneFromText(effectiveCustomerText),
      category: 'other',
      customerMessage: `[এডমিন নিশ্চিতকরণ প্রয়োজন]\n${effectiveCustomerText}`,
      replyMessage: finalPolicyReply,
      matchedProductName: resolvedMatched ? resolvedMatched.name : parsed.matchedProductName || null,
    });
  }

  const primaryMatched = matched || resolvedMatched;
  return {
    reply: finalPolicyReply,
    matchedProductId: primaryMatched ? primaryMatched.id : null,
    matchedProductName: primaryMatched ? primaryMatched.name : null,
    matchedProductIds: candidateProductIds,
    mediaSummary: mediaSummaryText || null,
    replyImages,
    intent: intentStr,
    escalationCategory: detectedCategory || 'none',
    orderDraft: draft || null,
    createdOrder,
    updatedOrder,
    createdEscalation,
  };
}

function appendLog(log: ReplyLog): void {
  store.logs.unshift(log);
  if (store.logs.length > MAX_LOGS) {
    store.logs = store.logs.slice(0, MAX_LOGS);
  }
  saveStore();
}

const MAX_INCOMING_MEDIA_BYTES = 12 * 1024 * 1024;

function extFromImageMime(mime: string): string {
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('gif')) return 'gif';
  return 'jpg';
}

function parseDataUriOrLocalImage(
  rawUrl: string
): { kind: 'buffer'; buffer: Buffer; mimeType: string; filename: string } | { kind: 'remote'; remoteUrl: string } | null {
  const s = (rawUrl || '').trim();
  if (!s) return null;
  const dataMatch = s.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i);
  if (dataMatch) {
    const mimeType = normalizeMediaMimeType(dataMatch[1], 'image');
    const buffer = Buffer.from(dataMatch[2], 'base64');
    return {
      kind: 'buffer',
      buffer,
      mimeType,
      filename: `product.${extFromImageMime(mimeType)}`,
    };
  }
  if (/^https?:\/\/\S+$/i.test(s)) {
    return { kind: 'remote', remoteUrl: s };
  }
  if (s.startsWith('/') && !s.startsWith('//')) {
    const rel = s.replace(/^\/+/, '');
    const candidates = [
      path.resolve(process.cwd(), 'public', rel),
      path.resolve(DATA_DIR, rel),
      path.resolve(process.cwd(), rel),
    ];
    for (const filePath of candidates) {
      if (
        (filePath.startsWith(path.resolve(process.cwd(), 'public')) ||
          filePath.startsWith(DATA_DIR) ||
          filePath.startsWith(path.resolve(process.cwd(), 'uploads'))) &&
        fs.existsSync(filePath)
      ) {
        const buf = fs.readFileSync(filePath);
        const lower = filePath.toLowerCase();
        const mimeType = lower.endsWith('.png')
          ? 'image/png'
          : lower.endsWith('.webp')
            ? 'image/webp'
            : lower.endsWith('.gif')
              ? 'image/gif'
              : 'image/jpeg';
        return {
          kind: 'buffer',
          buffer: buf,
          mimeType,
          filename: path.basename(filePath),
        };
      }
    }
  }
  return null;
}

async function downloadRemoteMediaToBase64(
  url: string,
  bearerToken?: string,
  fallbackKind: 'image' | 'audio' = 'image'
): Promise<{ base64: string; mimeType: string } | null> {
  if (!/^https:\/\/\S+$/i.test(url || '')) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const headers: Record<string, string> = {};
    if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
    const resp = await fetch(url, { headers, signal: controller.signal });
    if (!resp.ok) return null;
    const lenHeader = Number(resp.headers.get('content-length') || 0);
    if (lenHeader > MAX_INCOMING_MEDIA_BYTES) return null;
    const arr = await resp.arrayBuffer();
    if (arr.byteLength === 0 || arr.byteLength > MAX_INCOMING_MEDIA_BYTES) return null;
    const rawMime = resp.headers.get('content-type') || '';
    const mimeType = normalizeMediaMimeType(rawMime, fallbackKind);
    return {
      base64: Buffer.from(arr).toString('base64'),
      mimeType,
    };
  } catch (err) {
    console.warn('Media download failed:', err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function downloadWhatsAppMedia(
  mediaId: string,
  token: string,
  fallbackKind: 'image' | 'audio' = 'image'
): Promise<{ base64: string; mimeType: string } | null> {
  if (!mediaId || !token) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const metaResp = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(mediaId)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      }
    );
    if (!metaResp.ok) return null;
    const meta = (await metaResp.json().catch(() => ({}))) as {
      url?: string;
      mime_type?: string;
    };
    if (!meta.url) return null;
    const downloaded = await downloadRemoteMediaToBase64(meta.url, token, fallbackKind);
    if (!downloaded) return null;
    return {
      base64: downloaded.base64,
      mimeType: meta.mime_type
        ? normalizeMediaMimeType(meta.mime_type, fallbackKind)
        : downloaded.mimeType,
    };
  } catch (err) {
    console.warn('WhatsApp media metadata fetch failed:', err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function uploadWhatsappMediaBuffer(
  phoneId: string,
  token: string,
  buffer: Buffer,
  mimeType: string,
  filename: string
): Promise<string | null> {
  try {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', mimeType);
    form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), filename);
    const resp = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    if (!resp.ok) return null;
    const data = (await resp.json().catch(() => ({}))) as { id?: string };
    return data.id ? String(data.id) : null;
  } catch {
    return null;
  }
}

async function sendWhatsAppReply(
  toPhone: string,
  text: string,
  images?: ReplyImageItem[]
): Promise<{ ok: boolean; error?: string }> {
  const { token, phoneId } = getEffectiveWhatsappCredentials();
  if (!token || !phoneId) {
    return { ok: false, error: 'WHATSAPP_ACCESS_TOKEN বা WHATSAPP_PHONE_NUMBER_ID সেট করা নেই।' };
  }
  const resp = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: toPhone,
      type: 'text',
      text: { body: text },
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    return { ok: false, error: `WhatsApp Graph API error (${resp.status}): ${errText.slice(0, 180)}` };
  }

  // Send matched product photos automatically
  for (const img of (images || []).slice(0, 4)) {
    try {
      const parsed = parseDataUriOrLocalImage(img.url);
      if (!parsed) continue;
      if (parsed.kind === 'remote') {
        const imgResp = await fetch(
          `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: toPhone,
              type: 'image',
              image: { link: parsed.remoteUrl, caption: img.productName },
            }),
          }
        );
        if (imgResp.ok) continue;
        // Fallback: download and upload as media ID if remote URL wasn't directly fetchable by Meta
        const dl = await downloadRemoteMediaToBase64(parsed.remoteUrl, undefined, 'image');
        if (!dl) continue;
        const uploadedId = await uploadWhatsappMediaBuffer(
          phoneId,
          token,
          Buffer.from(dl.base64, 'base64'),
          dl.mimeType,
          `product.${extFromImageMime(dl.mimeType)}`
        );
        if (!uploadedId) continue;
        await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: toPhone,
            type: 'image',
            image: { id: uploadedId, caption: img.productName },
          }),
        });
      } else {
        const uploadedId = await uploadWhatsappMediaBuffer(
          phoneId,
          token,
          parsed.buffer,
          parsed.mimeType,
          parsed.filename
        );
        if (!uploadedId) continue;
        await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: toPhone,
            type: 'image',
            image: { id: uploadedId, caption: img.productName },
          }),
        });
      }
    } catch (err) {
      console.warn('WhatsApp product photo send failed:', err);
    }
  }
  return { ok: true };
}

async function subscribeMetaPageWebhook(
  pageId: string,
  pageAccessToken: string
): Promise<{ ok: boolean; fields?: string[]; error?: string }> {
  const attempts = ['messages,messaging_postbacks', 'messages'];
  let lastError = 'Subscribe failed';
  for (const fields of attempts) {
    try {
      const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/subscribed_apps?subscribed_fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(pageAccessToken)}`;
      const resp = await fetch(url, { method: 'POST' });
      const data = (await resp.json().catch(() => ({}))) as {
        success?: boolean;
        error?: { message?: string };
      };
      if (resp.ok && !data.error) {
        return { ok: true, fields: fields.split(',') };
      }
      lastError = data.error?.message || `Subscribe HTTP ${resp.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Network error';
    }
  }
  return { ok: false, error: lastError };
}

async function inspectMetaPageSubscription(
  pageId: string,
  pageAccessToken: string
): Promise<{ ok: boolean; subscribedFields: string[]; appCount: number; error?: string }> {
  try {
    const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/subscribed_apps?access_token=${encodeURIComponent(pageAccessToken)}`;
    const resp = await fetch(url);
    const data = (await resp.json().catch(() => ({}))) as {
      data?: Array<{ id?: string; name?: string; subscribed_fields?: string[] }>;
      error?: { message?: string };
    };
    if (!resp.ok || data.error) {
      return {
        ok: false,
        subscribedFields: [],
        appCount: 0,
        error: data.error?.message || `Check HTTP ${resp.status}`,
      };
    }
    const apps = Array.isArray(data.data) ? data.data : [];
    const fields = Array.from(
      new Set(
        apps.flatMap((a) => (Array.isArray(a.subscribed_fields) ? a.subscribed_fields : []))
      )
    );
    return {
      ok: fields.includes('messages'),
      subscribedFields: fields,
      appCount: apps.length,
    };
  } catch (err) {
    return {
      ok: false,
      subscribedFields: [],
      appCount: 0,
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}

async function fetchMetaSenderName(senderId: string, pageAccessToken: string): Promise<string> {
  try {
    const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(senderId)}?fields=name,first_name,last_name&access_token=${encodeURIComponent(pageAccessToken)}`;
    const resp = await fetch(url);
    if (!resp.ok) return `কাস্টমার ${senderId.slice(-4)}`;
    const data = (await resp.json()) as { name?: string; first_name?: string; last_name?: string };
    const full = (data.name || `${data.first_name || ''} ${data.last_name || ''}`).trim();
    return full || `কাস্টমার ${senderId.slice(-4)}`;
  } catch {
    return `কাস্টমার ${senderId.slice(-4)}`;
  }
}

async function sendMessengerReply(
  recipientId: string,
  text: string,
  overrideToken?: string,
  pageId?: string,
  images?: ReplyImageItem[]
): Promise<{ ok: boolean; error?: string }> {
  const token = (overrideToken || process.env.MESSENGER_PAGE_ACCESS_TOKEN || '').trim();
  if (!token) {
    return { ok: false, error: 'Page Access Token সেট করা নেই।' };
  }
  const endpoints = pageId
    ? [
        `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/messages`,
        'https://graph.facebook.com/v21.0/me/messages',
      ]
    : ['https://graph.facebook.com/v21.0/me/messages'];

  let lastErr = '';
  let activeEndpoint = '';
  for (const targetEndpoint of endpoints) {
    const resp = await fetch(targetEndpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        recipient: { id: recipientId },
        messaging_type: 'RESPONSE',
        message: { text },
      }),
    });
    if (resp.ok) {
      activeEndpoint = targetEndpoint;
      break;
    }
    const errText = await resp.text();
    lastErr = `Meta Graph API error (${resp.status}): ${errText.slice(0, 220)}`;
    if (resp.status !== 400 && resp.status !== 404) break;
  }

  if (!activeEndpoint) {
    return { ok: false, error: lastErr || 'Meta Graph API থেকে রিপ্লাই পাঠানো যায়নি।' };
  }

  // Auto-send matched product images on Messenger (recording media echo guard so AI doesn't pause!)
  for (const img of (images || []).slice(0, 4)) {
    try {
      const parsed = parseDataUriOrLocalImage(img.url);
      if (!parsed) continue;
      recentBotMediaEchoIds.set(recipientId, Date.now());
      if (parsed.kind === 'remote') {
        const imgResp = await fetch(activeEndpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            recipient: { id: recipientId },
            messaging_type: 'RESPONSE',
            message: {
              attachment: {
                type: 'image',
                payload: { url: parsed.remoteUrl, is_reusable: true },
              },
            },
          }),
        });
        if (imgResp.ok) continue;
        // Fallback: fetch bytes and send multipart filedata
        const dl = await downloadRemoteMediaToBase64(parsed.remoteUrl, undefined, 'image');
        if (!dl) continue;
        const form = new FormData();
        form.append('recipient', JSON.stringify({ id: recipientId }));
        form.append('messaging_type', 'RESPONSE');
        form.append(
          'message',
          JSON.stringify({ attachment: { type: 'image', payload: { is_reusable: true } } })
        );
        form.append(
          'filedata',
          new Blob([new Uint8Array(Buffer.from(dl.base64, 'base64'))], { type: dl.mimeType }),
          `product.${extFromImageMime(dl.mimeType)}`
        );
        await fetch(activeEndpoint, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: form,
        });
      } else {
        const form = new FormData();
        form.append('recipient', JSON.stringify({ id: recipientId }));
        form.append('messaging_type', 'RESPONSE');
        form.append(
          'message',
          JSON.stringify({ attachment: { type: 'image', payload: { is_reusable: true } } })
        );
        form.append(
          'filedata',
          new Blob([new Uint8Array(parsed.buffer)], { type: parsed.mimeType }),
          parsed.filename
        );
        await fetch(activeEndpoint, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: form,
        });
      }
    } catch (err) {
      console.warn('Messenger product photo send failed:', err);
    }
  }

  return { ok: true };
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message: 'API Key সঠিক নয় বা অনুমতি নেই। Settings > Secrets প্যানেল থেকে কী যাচাই করুন।',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'দৈনিক কোটা বা রেট লিমিট শেষ হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
    };
  }
  return {
    status: 500,
    message: `উত্তর তৈরি করতে সমস্যা হয়েছে: ${raw.slice(0, 220)}`,
  };
}

const ROLE_RANK: Record<UserRole, number> = {
  staff: 1,
  moderator: 2,
  admin: 3,
  owner: 4,
};

function checkWorkspaceStanding(wsOwner: WorkspaceSummary): { allowed: boolean; reason?: string } {
  const status = normalizeWorkspaceStatus(wsOwner.status, wsOwner.active);
  if (!wsOwner.active || status === 'paused' || status === 'suspended') {
    const label = status === 'suspended' ? 'সাসপেন্ড' : 'সাময়িকভাবে বন্ধ';
    return {
      allowed: false,
      reason: `"${wsOwner.name}" শপের অ্যাক্সেস বর্তমানে ${label} আছে। পুনরায় চালু করতে অ্যাডমিনের সাথে যোগাযোগ করুন।`,
    };
  }
  if (
    wsOwner.autoSuspendOnExpiry !== false &&
    wsOwner.expiresAt &&
    /^\d{4}-\d{2}-\d{2}$/.test(wsOwner.expiresAt) &&
    wsOwner.expiresAt < todayIsoDate()
  ) {
    return {
      allowed: false,
      reason: `"${wsOwner.name}" শপের মেয়াদ শেষ হয়ে গেছে (${wsOwner.expiresAt})। অ্যাক্সেস চালু রাখতে অনুগ্রহ করে রিনিউ করুন।`,
    };
  }
  return { allowed: true };
}

function findWorkspaceByAccessToken(candidate: string): WorkspaceSummary | null {
  if (!isValidShopAccessToken(candidate)) return null;
  const candidateBuf = Buffer.from(candidate.trim(), 'utf-8');
  let matched: WorkspaceSummary | null = null;
  for (const ws of store.workspaces) {
    if (ws.id === DEFAULT_WORKSPACE_ID || !isValidShopAccessToken(ws.accessToken)) continue;
    const storedBuf = Buffer.from(ws.accessToken.trim(), 'utf-8');
    if (storedBuf.length === candidateBuf.length && crypto.timingSafeEqual(storedBuf, candidateBuf)) {
      matched = ws;
    }
  }
  return matched;
}

function resolveUserAccess(user: VerifiedFirebaseUser): { role: UserRole | null; reason?: string } {
  if (!user.emailVerified) {
    return { role: null, reason: 'অনুগ্রহ করে ভেরিফাইড Google ইমেইল দিয়ে সাইন ইন করুন।' };
  }
  const emailLower = user.email.toLowerCase();
  if (emailLower === PRIMARY_OWNER_EMAIL) return { role: 'owner' };

  // Enforce SaaS shop expiry & manual pause/suspend BEFORE falling back to teamMembers
  const wsOwner = store.workspaces.find(
    (w) => w.id !== DEFAULT_WORKSPACE_ID && w.ownerEmail.toLowerCase() === emailLower
  );
  if (wsOwner) {
    const standing = checkWorkspaceStanding(wsOwner);
    if (!standing.allowed) return { role: null, reason: standing.reason };
    return { role: 'admin' };
  }

  const member = store.teamMembers.find(
    (m) => m.active && m.email.toLowerCase() === emailLower
  );
  if (member) return { role: member.role };
  return {
    role: null,
    reason: `আপনার অ্যাকাউন্ট (${user.email}) এই দোকানে অনুমোদিত নয়। অ্যাডমিনের কাছে পারমিশন চান।`,
  };
}

interface AuthedRequest extends Request {
  authUser?: VerifiedFirebaseUser;
  authRole?: UserRole;
  authViaShopLink?: boolean;
  authWorkspace?: WorkspaceSummary;
}

function requireDashboardAuth(minRole: UserRole = 'staff', blockShopLink = false) {
  return async (req: AuthedRequest, res: Response, next: () => void) => {
    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'অনুমোদিত নয় — অনুগ্রহ করে লগইন করুন।' });
      return;
    }

    // Direct Magic Login Link authentication (zero Google verification barrier for client shops)
    if (token.startsWith('shop_')) {
      const ws = findWorkspaceByAccessToken(token);
      if (!ws) {
        res.status(401).json({ error: 'লগইন লিংকটি অবৈধ বা রিসেট করা হয়েছে। অ্যাডমিনের কাছ থেকে নতুন লিংক নিন।' });
        return;
      }
      const standing = checkWorkspaceStanding(ws);
      if (!standing.allowed) {
        res.status(403).json({ error: standing.reason || 'এই শপের অ্যাক্সেস বর্তমানে বন্ধ আছে।' });
        return;
      }
      if (blockShopLink || ROLE_RANK.admin < ROLE_RANK[minRole]) {
        res.status(403).json({ error: 'এই কাজটি শুধুমাত্র মূল অ্যাডমিনের জন্য সংরক্ষিত।' });
        return;
      }
      req.authUser = {
        uid: `shop-link:${ws.id}`,
        email: ws.ownerEmail,
        emailVerified: true,
        name: ws.name,
      };
      req.authRole = 'admin';
      req.authViaShopLink = true;
      req.authWorkspace = ws;
      next();
      return;
    }

    const verified = await verifyFirebaseIdToken(token);
    if (!verified || !verified.emailVerified) {
      res.status(401).json({ error: 'সেশন বৈধ নয় — পুনরায় সাইন ইন করুন।' });
      return;
    }
    const access = resolveUserAccess(verified);
    if (!access.role) {
      res.status(403).json({
        error:
          access.reason ||
          `আপনার অ্যাকাউন্ট (${verified.email}) এই দোকানে অনুমোদিত নয়। অ্যাডমিনের কাছে পারমিশন চান।`,
      });
      return;
    }
    const role = access.role;
    if (ROLE_RANK[role] < ROLE_RANK[minRole]) {
      res.status(403).json({ error: 'এই কাজটি করার অনুমতি আপনার রোলে নেই।' });
      return;
    }
    if (role === 'owner' && verified.email === PRIMARY_OWNER_EMAIL && store.ownerUid !== verified.uid) {
      store.ownerUid = verified.uid;
      saveStore();
    }
    const userSyncKey = `${verified.uid}:${verified.email}:${role}:${verified.name}`;
    if (!syncedUserKeys.has(userSyncKey)) {
      syncedUserKeys.add(userSyncKey);
      void upsertAuthUser(verified.uid, verified.email, verified.name, role).catch(() => {
        syncedUserKeys.delete(userSyncKey);
      });
    }
    req.authUser = verified;
    req.authRole = role;
    req.authViaShopLink = false;
    next();
  };
}

function stripWorkspaceSecret(ws: WorkspaceSummary): WorkspaceSummary {
  const { accessToken: _omit, ...rest } = ws;
  return rest;
}

function buildBootstrapResponse(
  role?: UserRole,
  viaShopLink = false,
  authWorkspace?: WorkspaceSummary
) {
  const effectiveRole = role || 'owner';
  const safeWorkspaces = viaShopLink && authWorkspace
    ? [stripWorkspaceSecret(authWorkspace)]
    : effectiveRole === 'owner'
      ? store.workspaces
      : store.workspaces.map(stripWorkspaceSecret);
  return {
    products: store.products,
    settings: store.settings,
    logs: store.logs,
    orders: store.orders,
    escalations: store.escalations,
    customers: getSortedCustomersList(),
    readiness: getReadiness(),
    phoneBridge: getPublicPhoneBridge(),
    orderCounter: store.orderCounter,
    revision: storeRevision,
    userRole: effectiveRole,
    authViaShopLink: viaShopLink,
    authEmail: viaShopLink && authWorkspace ? authWorkspace.ownerEmail : undefined,
    authShopName: viaShopLink && authWorkspace ? authWorkspace.name : undefined,
    workspaceId: viaShopLink && authWorkspace ? authWorkspace.id : DEFAULT_WORKSPACE_ID,
    workspaces: safeWorkspaces,
    teamMembers: viaShopLink ? [] : store.teamMembers,
    aiProviders: getAiProvidersStatus(),
    replyStats: store.replyStats,
    wholesaleConfig: normalizeWholesaleConfig(store.wholesaleConfig),
    inventoryConfig: normalizeInventoryConfig(store.inventoryConfig),
    ...(!viaShopLink && store.ownerUid ? { ownerUid: store.ownerUid } : {}),
    ...(ROLE_RANK[effectiveRole] >= ROLE_RANK.admin
      ? {
          financeConfig: normalizeProfitLossConfig(store.financeConfig),
          auditLogs: Array.isArray(store.auditLogs) ? store.auditLogs.slice(0, MAX_AUDIT_LOGS) : [],
        }
      : {}),
  };
}

function appendAuditLog(params: {
  area: import('./src/types').AuditLogArea;
  action: string;
  req?: Request;
  summary: string;
  beforeSummary?: string;
  afterSummary?: string;
}): import('./src/types').AuditLogEntry {
  const authed = params.req as AuthedRequest | undefined;
  const actorEmail =
    authed?.authUser?.email ||
    authed?.authWorkspace?.ownerEmail ||
    PRIMARY_OWNER_EMAIL;
  const actorRole: UserRole = authed?.authRole || 'owner';
  const entry: import('./src/types').AuditLogEntry = {
    id: `aud-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
    area: params.area,
    action: String(params.action || 'updated').slice(0, 80),
    actorEmail: String(actorEmail || '').slice(0, 160),
    actorRole,
    summary: String(params.summary || 'পরিবর্তন করা হয়েছে').slice(0, 500),
    ...(params.beforeSummary ? { beforeSummary: String(params.beforeSummary).slice(0, 800) } : {}),
    ...(params.afterSummary ? { afterSummary: String(params.afterSummary).slice(0, 800) } : {}),
  };
  if (!Array.isArray(store.auditLogs)) {
    store.auditLogs = [];
  }
  store.auditLogs.unshift(entry);
  if (store.auditLogs.length > MAX_AUDIT_LOGS) {
    store.auditLogs = store.auditLogs.slice(0, MAX_AUDIT_LOGS);
  }
  return entry;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  // Ensure PostgreSQL is hydrated before any API route runs, and flush pending DB writes on mutations before responding
  app.use('/api', async (req: AuthedRequest, res: Response, next) => {
    try {
      await ensureDbLoaded();
    } catch (err) {
      console.error('Initial PostgreSQL load failed:', err);
      res.status(503).json({ error: 'ডাটাবেস সংযোগ প্রস্তুত নয় — একটু পরে আবার চেষ্টা করুন।' });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD' && req.path !== '/events') {
      const origJson = res.json.bind(res);
      res.json = ((body: unknown) => {
        if (!dbDirtyPending) {
          return origJson(body);
        }
        void flushStoreToDb()
          .then(() => {
            if (!res.headersSent) origJson(body);
          })
          .catch((err) => {
            console.error('PostgreSQL commit failed before HTTP response:', err);
            if (!res.headersSent) {
              res.status(500).json({ error: 'ডাটাবেসে সেভ করতে সমস্যা হয়েছে — আবার চেষ্টা করুন।' });
            }
          });
        return res;
      }) as typeof res.json;
    }

    const p = req.path;
    const isPublicOrTokenAuth =
      p.startsWith('/webhooks/') ||
      p.startsWith('/mobile/') ||
      p.startsWith('/app-update/') ||
      p.startsWith('/phone-bridge/download/');
    if (isPublicOrTokenAuth) {
      next();
      return;
    }
    let minRole: UserRole = 'staff';
    let blockShopLink = false;
    if (p.startsWith('/workspaces')) {
      minRole = 'owner';
      blockShopLink = true;
    } else if (p.startsWith('/team')) {
      minRole = 'admin';
      blockShopLink = true;
    } else if (
      p === '/sync/hydrate' ||
      p === '/integrations/export-for-cloud' ||
      p.startsWith('/backup')
    ) {
      minRole = 'admin';
      blockShopLink = true;
    } else if (
      p === '/settings' ||
      p === '/phone-bridge' ||
      p === '/phone-bridge/rotate-token' ||
      (p.startsWith('/meta-cloud/') && req.method !== 'GET') ||
      p === '/ai/parse-knowledge' ||
      p === '/ai/apply-delivery-policy' ||
      p === '/ai/apply-advanced-options' ||
      p === '/ai/reset-memory' ||
      p === '/ai/debug-moq' ||
      (p === '/wholesale' && req.method !== 'GET') ||
      (p.startsWith('/inventory') && req.method !== 'GET') ||
      p.startsWith('/finance') ||
      p.startsWith('/integrations') ||
      (p.startsWith('/products') && req.method !== 'GET')
    ) {
      minRole = 'admin';
    } else if (
      p === '/simulate' ||
      p === '/logs' ||
      p === '/orders/bulk-delete' ||
      (p.startsWith('/orders') && req.method === 'DELETE') ||
      (p.startsWith('/escalations') && req.method === 'DELETE')
    ) {
      minRole = 'moderator';
    }
    void requireDashboardAuth(minRole, blockShopLink)(req, res, next);
  });

  // Live SSE revision stream so all logged-in devices stay synced without polling
  app.get('/api/events', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    sseClients.add(res);
    res.write(`data: ${JSON.stringify({ type: 'hello', revision: storeRevision })}\n\n`);
    const keepalive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepalive);
        sseClients.delete(res);
      }
    }, 25000);
    res.on('close', () => {
      clearInterval(keepalive);
      sseClients.delete(res);
    });
  });

  // Team & Role Management (Owner / Admin only)
  app.get('/api/team', (_req: Request, res: Response) => {
    res.json({ teamMembers: store.teamMembers });
  });

  app.post('/api/team', (req: AuthedRequest, res: Response) => {
    const b = req.body ?? {};
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    const displayName = typeof b.displayName === 'string' ? b.displayName.trim().slice(0, 80) : '';
    const allowedRoles: UserRole[] = ['admin', 'moderator', 'staff'];
    const role: UserRole = allowedRoles.includes(b.role) ? b.role : 'moderator';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'সঠিক ইমেইল ঠিকানা দিন।' });
      return;
    }
    if (email === PRIMARY_OWNER_EMAIL) {
      res.status(400).json({ error: 'মূল অ্যাডমিন ইমেইল ইতিমধ্যেই যুক্ত আছে।' });
      return;
    }
    const existingIdx = store.teamMembers.findIndex((m) => m.email.toLowerCase() === email);
    const prevMember = existingIdx >= 0 ? store.teamMembers[existingIdx] : null;
    const member: TeamMember = {
      email,
      displayName: displayName || prevMember?.displayName || email.split('@')[0],
      role,
      active: b.active !== false,
      addedBy: req.authUser?.email || PRIMARY_OWNER_EMAIL,
      createdAt: prevMember?.createdAt || new Date().toISOString(),
    };
    if (existingIdx >= 0) {
      store.teamMembers[existingIdx] = member;
    } else {
      store.teamMembers.push(member);
    }
    appendAuditLog({
      area: 'settings',
      action: prevMember ? 'team_update' : 'team_add',
      req,
      summary: prevMember
        ? `টিম মেম্বার আপডেট: ${member.displayName} (${member.role})`
        : `নতুন টিম মেম্বার যুক্ত: ${member.displayName} (${member.role})`,
      beforeSummary: prevMember ? `${prevMember.displayName} · ${prevMember.role}` : undefined,
      afterSummary: `${member.displayName} · ${member.role} (${email})`,
    });
    saveStore();
    res.status(201).json({ teamMembers: store.teamMembers });
  });

  app.delete('/api/team/:email', (req: Request, res: Response) => {
    const email = decodeURIComponent(String(req.params.email || '')).trim().toLowerCase();
    if (email === PRIMARY_OWNER_EMAIL) {
      res.status(400).json({ error: 'মূল অ্যাডমিনকে মুছে ফেলা যাবে না।' });
      return;
    }
    const removed = store.teamMembers.find((m) => m.email.toLowerCase() === email);
    store.teamMembers = store.teamMembers.filter((m) => m.email.toLowerCase() !== email);
    if (removed) {
      appendAuditLog({
        area: 'settings',
        action: 'team_remove',
        req,
        summary: `টিম মেম্বার অপসারণ: ${removed.displayName}`,
        beforeSummary: `${removed.displayName} · ${removed.role} (${email})`,
      });
    }
    saveStore();
    res.json({ teamMembers: store.teamMembers });
  });

  // SaaS Multi-Tenant Workspace Registry (Owner / Admin)
  app.get('/api/workspaces', (_req: Request, res: Response) => {
    res.json({ workspaces: store.workspaces, activeWorkspaceId: DEFAULT_WORKSPACE_ID });
  });

  app.post('/api/workspaces', (req: AuthedRequest, res: Response) => {
    const b = req.body ?? {};
    const name = typeof b.name === 'string' ? b.name.trim().slice(0, 80) : '';
    const ownerEmail = typeof b.ownerEmail === 'string' ? b.ownerEmail.trim().toLowerCase() : '';
    if (!name || !ownerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
      res.status(400).json({ error: 'দোকানের নাম ও কাস্টমারের সঠিক Google ইমেইল দিন।' });
      return;
    }
    const existingWs = store.workspaces.find((w) => w.ownerEmail.toLowerCase() === ownerEmail);
    if (existingWs) {
      res.status(400).json({ error: 'এই Google ইমেইলে ইতিমধ্যেই একটি শপ নিবন্ধিত আছে।' });
      return;
    }
    const nowIso = new Date().toISOString();
    const ws = normalizeWorkspace({
      id: `shop-${crypto.randomBytes(4).toString('hex')}`,
      name,
      ownerEmail,
      createdAt: nowIso,
      updatedAt: nowIso,
      active: true,
      status: 'active',
      phone: typeof b.phone === 'string' ? b.phone : '',
      planName: typeof b.planName === 'string' && b.planName.trim() ? b.planName : 'মাসিক প্রো',
      monthlyFee: Number(b.monthlyFee) || 0,
      balanceDue: Number(b.balanceDue) || 0,
      totalPaid: Number(b.totalPaid) || 0,
      expiresAt: normalizeIsoDate(b.expiresAt) || addDaysToIsoDate(todayIsoDate(), 30),
      reminderDaysBefore: b.reminderDaysBefore !== undefined ? Number(b.reminderDaysBefore) : 7,
      autoSuspendOnExpiry: b.autoSuspendOnExpiry !== false,
      notes: typeof b.notes === 'string' ? b.notes : '',
    });
    store.workspaces.push(ws);
    if (ownerEmail !== PRIMARY_OWNER_EMAIL) {
      const mIdx = store.teamMembers.findIndex((m) => m.email.toLowerCase() === ownerEmail);
      if (mIdx >= 0) {
        store.teamMembers[mIdx] = { ...store.teamMembers[mIdx], active: true, displayName: name };
      } else {
        store.teamMembers.push({
          email: ownerEmail,
          displayName: name,
          role: 'admin',
          active: true,
          addedBy: req.authUser?.email || PRIMARY_OWNER_EMAIL,
          createdAt: nowIso,
        });
      }
    }
    saveStore();
    res.status(201).json({
      workspace: ws,
      workspaces: store.workspaces,
      teamMembers: store.teamMembers,
    });
  });

  app.put('/api/workspaces/:id', (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    const idx = store.workspaces.findIndex((w) => w.id === id);
    if (idx < 0) {
      res.status(404).json({ error: 'শপটি খুঁজে পাওয়া যায়নি।' });
      return;
    }
    const current = store.workspaces[idx];
    const b = req.body ?? {};
    const isPrimary = current.id === DEFAULT_WORKSPACE_ID;

    const nextName =
      typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 80) : current.name;
    const rawEmail =
      typeof b.ownerEmail === 'string' ? b.ownerEmail.trim().toLowerCase() : current.ownerEmail;
    const nextEmail = isPrimary ? PRIMARY_OWNER_EMAIL : rawEmail;
    if (!nextEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      res.status(400).json({ error: 'সঠিক Google ইমেইল দিন।' });
      return;
    }
    const duplicate = store.workspaces.find(
      (w) => w.id !== id && w.ownerEmail.toLowerCase() === nextEmail
    );
    if (duplicate) {
      res.status(400).json({ error: 'এই ইমেইলটি অন্য একটি শপে ইতিমধ্যেই ব্যবহৃত হচ্ছে।' });
      return;
    }

    const nextStatus: WorkspaceStatus = isPrimary
      ? 'active'
      : b.status === 'active' || b.status === 'paused' || b.status === 'suspended'
        ? b.status
        : b.active === false
          ? 'paused'
          : b.active === true
            ? 'active'
            : current.status || (current.active ? 'active' : 'paused');

    const updated = normalizeWorkspace({
      ...current,
      name: nextName,
      ownerEmail: nextEmail,
      phone: b.phone !== undefined ? String(b.phone || '') : current.phone,
      planName: b.planName !== undefined ? String(b.planName || 'মাসিক প্রো') : current.planName,
      monthlyFee: b.monthlyFee !== undefined ? Math.max(0, Math.round(Number(b.monthlyFee) || 0)) : current.monthlyFee,
      balanceDue: b.balanceDue !== undefined ? Math.max(0, Math.round(Number(b.balanceDue) || 0)) : current.balanceDue,
      totalPaid: b.totalPaid !== undefined ? Math.max(0, Math.round(Number(b.totalPaid) || 0)) : current.totalPaid,
      expiresAt: b.expiresAt !== undefined ? normalizeIsoDate(b.expiresAt) : current.expiresAt,
      reminderDaysBefore:
        b.reminderDaysBefore !== undefined
          ? Math.min(60, Math.max(0, Math.round(Number(b.reminderDaysBefore) || 0)))
          : current.reminderDaysBefore,
      autoSuspendOnExpiry: isPrimary
        ? false
        : b.autoSuspendOnExpiry !== undefined
          ? Boolean(b.autoSuspendOnExpiry)
          : current.autoSuspendOnExpiry,
      status: nextStatus,
      active: nextStatus === 'active',
      notes: b.notes !== undefined ? String(b.notes || '') : current.notes,
      updatedAt: new Date().toISOString(),
    });
    store.workspaces[idx] = updated;

    // Sync teamMembers entry for non-primary workspace owner
    if (!isPrimary) {
      const oldEmail = current.ownerEmail.toLowerCase();
      if (oldEmail !== nextEmail) {
        store.teamMembers = store.teamMembers.filter((m) => m.email.toLowerCase() !== oldEmail);
      }
      if (nextEmail !== PRIMARY_OWNER_EMAIL) {
        const mIdx = store.teamMembers.findIndex((m) => m.email.toLowerCase() === nextEmail);
        if (mIdx >= 0) {
          store.teamMembers[mIdx] = {
            ...store.teamMembers[mIdx],
            displayName: updated.name,
            active: updated.active,
          };
        } else {
          store.teamMembers.push({
            email: nextEmail,
            displayName: updated.name,
            role: 'admin',
            active: updated.active,
            addedBy: req.authUser?.email || PRIMARY_OWNER_EMAIL,
            createdAt: new Date().toISOString(),
          });
        }
      }
    }

    saveStore();
    res.json({
      workspace: updated,
      workspaces: store.workspaces,
      teamMembers: store.teamMembers,
    });
  });

  app.post('/api/workspaces/:id/action', (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    const idx = store.workspaces.findIndex((w) => w.id === id);
    if (idx < 0) {
      res.status(404).json({ error: 'শপটি খুঁজে পাওয়া যায়নি।' });
      return;
    }
    const current = store.workspaces[idx];
    const isPrimary = current.id === DEFAULT_WORKSPACE_ID;
    const b = req.body ?? {};
    const action = String(b.action || '');
    const nowIso = new Date().toISOString();
    const next: WorkspaceSummary = { ...current, updatedAt: nowIso };

    if (action === 'extend') {
      const days = Math.min(3650, Math.max(1, Math.round(Number(b.days) || 30)));
      const today = todayIsoDate();
      const base =
        current.expiresAt && current.expiresAt > today ? current.expiresAt : today;
      next.expiresAt = addDaysToIsoDate(base, days);
      next.status = 'active';
      next.active = true;
      if (b.chargeFee && (current.monthlyFee || 0) > 0) {
        next.balanceDue = (current.balanceDue || 0) + (current.monthlyFee || 0);
      }
    } else if (action === 'toggle_status') {
      if (isPrimary) {
        res.status(400).json({ error: 'মূল মালিকের শপটি বন্ধ করা যাবে না।' });
        return;
      }
      const requestedStatus: WorkspaceStatus =
        b.status === 'active' || b.status === 'paused' || b.status === 'suspended'
          ? b.status
          : current.active
            ? 'paused'
            : 'active';
      next.status = requestedStatus;
      next.active = requestedStatus === 'active';
    } else if (action === 'record_payment') {
      const amount = Math.round(Number(b.amount) || 0);
      if (amount <= 0) {
        res.status(400).json({ error: 'সঠিক টাকার পরিমাণ লিখুন।' });
        return;
      }
      next.totalPaid = (current.totalPaid || 0) + amount;
      next.balanceDue = Math.max(0, (current.balanceDue || 0) - amount);
      next.lastPaymentAt = nowIso;
      next.lastPaymentNote =
        typeof b.note === 'string' && b.note.trim()
          ? b.note.trim().slice(0, 160)
          : `৳${amount} পেমেন্ট গৃহীত`;
      if (b.extendDays && Number(b.extendDays) > 0) {
        const today = todayIsoDate();
        const base =
          current.expiresAt && current.expiresAt > today ? current.expiresAt : today;
        next.expiresAt = addDaysToIsoDate(base, Math.round(Number(b.extendDays)));
        next.status = 'active';
        next.active = true;
      }
    } else if (action === 'adjust_balance') {
      const due = Math.max(0, Math.round(Number(b.balanceDue) || 0));
      next.balanceDue = due;
      if (typeof b.note === 'string' && b.note.trim()) {
        next.lastPaymentNote = b.note.trim().slice(0, 160);
      }
    } else if (action === 'mark_reminded') {
      next.lastReminderSentAt = nowIso;
    } else if (action === 'rotate_access_link') {
      if (isPrimary) {
        res.status(400).json({ error: 'মূল মালিকের শপ Google দিয়েই লগইন হয়।' });
        return;
      }
      next.accessToken = generateShopAccessToken();
    } else {
      res.status(400).json({ error: 'অবৈধ অ্যাকশন।' });
      return;
    }

    const normalized = normalizeWorkspace(next);
    store.workspaces[idx] = normalized;
    if (!isPrimary) {
      const mIdx = store.teamMembers.findIndex(
        (m) => m.email.toLowerCase() === normalized.ownerEmail.toLowerCase()
      );
      if (mIdx >= 0) {
        store.teamMembers[mIdx] = { ...store.teamMembers[mIdx], active: normalized.active };
      }
    }
    saveStore();
    res.json({
      workspace: normalized,
      workspaces: store.workspaces,
      teamMembers: store.teamMembers,
    });
  });

  app.delete('/api/workspaces/:id', (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (id === DEFAULT_WORKSPACE_ID) {
      res.status(400).json({ error: 'মূল মালিকের শপটি মুছে ফেলা যাবে না।' });
      return;
    }
    const target = store.workspaces.find((w) => w.id === id);
    if (!target) {
      res.status(404).json({ error: 'শপটি খুঁজে পাওয়া যায়নি।' });
      return;
    }
    store.workspaces = store.workspaces.filter((w) => w.id !== id);
    if (target.ownerEmail.toLowerCase() !== PRIMARY_OWNER_EMAIL) {
      store.teamMembers = store.teamMembers.filter(
        (m) => m.email.toLowerCase() !== target.ownerEmail.toLowerCase()
      );
    }
    saveStore();
    res.json({ workspaces: store.workspaces, teamMembers: store.teamMembers });
  });

  // Bootstrap endpoint for dashboard state
  app.get('/api/bootstrap', (req: AuthedRequest, res: Response) => {
    res.json(buildBootstrapResponse(req.authRole, Boolean(req.authViaShopLink), req.authWorkspace));
  });

  // Hydrate server store from verified Firebase Firestore backup (supports non-destructive merge & explicit restore)
  app.post('/api/sync/hydrate', (req: AuthedRequest, res: Response) => {
    const b = req.body ?? {};
    if (!b || typeof b !== 'object') {
      res.status(400).json({ error: 'Invalid sync payload.' });
      return;
    }
    const mode: 'restore' | 'merge' = b.mode === 'restore' ? 'restore' : 'merge';
    const replaceProducts = mode === 'restore' || b.replaceProducts === true;
    const incomingDeletedProds =
      mode !== 'restore' && Array.isArray(b.deletedProductIds)
        ? b.deletedProductIds.map((x: unknown) => String(x || '').trim()).filter(Boolean)
        : [];
    const incomingDeletedOrders =
      mode !== 'restore' && Array.isArray(b.deletedOrderIds)
        ? b.deletedOrderIds.map((x: unknown) => String(x || '').trim()).filter(Boolean)
        : [];
    const deletedProdSet = new Set([
      ...(mode === 'restore' ? [] : Array.isArray(store.deletedProductIds) ? store.deletedProductIds : []),
      ...incomingDeletedProds,
    ]);
    const deletedOrderSet = new Set([
      ...(mode === 'restore' ? [] : Array.isArray(store.deletedOrderIds) ? store.deletedOrderIds : []),
      ...incomingDeletedOrders,
    ]);
    if (mode !== 'restore' && (incomingDeletedProds.length > 0 || incomingDeletedOrders.length > 0)) {
      store.deletedProductIds = Array.from(deletedProdSet).slice(-500);
      store.deletedOrderIds = Array.from(deletedOrderSet).slice(-500);
    }
    const DEFAULT_PRODUCT_IDS = new Set([
      'prod-1',
      'prod-2',
      'prod-3',
      ...FONY_BAZAR_PRODUCTS.map((p) => p.id),
    ]);
    const localOnlyDefaultProducts =
      store.products.length === 0 ||
      store.products.every((p) => DEFAULT_PRODUCT_IDS.has(p.id));

    if (Array.isArray(b.products)) {
      const incomingProducts = (b.products as Product[])
        .filter((p) => p && typeof p.id === 'string' && !deletedProdSet.has(p.id))
        .slice(0, 200);
      if (replaceProducts || localOnlyDefaultProducts) {
        // Firebase Firestore is the authoritative master catalog — NEVER let stale container store.json products resurrect after Republish!
        store.products = incomingProducts;
        if (mode === 'restore') {
          store.deletedProductIds = [];
        }
      } else {
        const mergedMap = new Map<string, Product>();
        for (const p of incomingProducts) {
          mergedMap.set(p.id, p);
        }
        for (const p of store.products) {
          if (!mergedMap.has(p.id) && !DEFAULT_PRODUCT_IDS.has(p.id) && !deletedProdSet.has(p.id)) {
            mergedMap.set(p.id, p);
          }
        }
        store.products = Array.from(mergedMap.values()).slice(0, 200);
      }
    }

    if (b.wholesaleConfig && typeof b.wholesaleConfig === 'object') {
      const incomingWs = normalizeWholesaleConfig(b.wholesaleConfig);
      const localWsTime = store.wholesaleConfig?.updatedAt
        ? Date.parse(store.wholesaleConfig.updatedAt) || 0
        : 0;
      const cloudWsTime = incomingWs.updatedAt ? Date.parse(incomingWs.updatedAt) || 0 : 0;
      const hasLocalItems =
        Array.isArray(store.wholesaleConfig?.items) && store.wholesaleConfig!.items.length > 0;
      if (!hasLocalItems || !localWsTime || cloudWsTime > localWsTime || mode === 'restore') {
        store.wholesaleConfig = incomingWs;
      }
    }

    if (b.inventoryConfig && typeof b.inventoryConfig === 'object') {
      const incomingInv = normalizeInventoryConfig(b.inventoryConfig);
      const localInvTime = store.inventoryConfig?.updatedAt
        ? Date.parse(store.inventoryConfig.updatedAt) || 0
        : 0;
      const cloudInvTime = incomingInv.updatedAt ? Date.parse(incomingInv.updatedAt) || 0 : 0;
      const localInv = normalizeInventoryConfig(store.inventoryConfig);
      const hasLocalInv =
        localInv.suppliers.length > 0 ||
        localInv.purchases.length > 0 ||
        localInv.itemStates.length > 0 ||
        localInv.movements.length > 0 ||
        localInv.returns.length > 0 ||
        (localInv.orderPurchases?.length || 0) > 0;
      if (!hasLocalInv || !localInvTime || cloudInvTime > localInvTime || mode === 'restore') {
        store.inventoryConfig = incomingInv;
      }
    }

    if (b.financeConfig && typeof b.financeConfig === 'object') {
      const incomingFin = normalizeProfitLossConfig(b.financeConfig);
      const localFinTime = store.financeConfig?.updatedAt
        ? Date.parse(store.financeConfig.updatedAt) || 0
        : 0;
      const cloudFinTime = incomingFin.updatedAt ? Date.parse(incomingFin.updatedAt) || 0 : 0;
      const localFin = normalizeProfitLossConfig(store.financeConfig);
      const hasLocalFin =
        Object.keys(localFin.dailyEntries || {}).length > 0 ||
        Object.keys(localFin.orderOverrides || {}).length > 0 ||
        Object.keys(localFin.productCostOverrides || {}).length > 0 ||
        Boolean(localFinTime);
      if (!hasLocalFin || !localFinTime || cloudFinTime > localFinTime || mode === 'restore') {
        store.financeConfig = incomingFin;
      }
    }

    if (Array.isArray(b.auditLogs) && b.auditLogs.length > 0) {
      const map = new Map<string, import('./src/types').AuditLogEntry>();
      for (const entry of b.auditLogs as import('./src/types').AuditLogEntry[]) {
        if (entry && typeof entry.id === 'string' && entry.id.trim()) {
          map.set(entry.id, entry);
        }
      }
      if (mode !== 'restore') {
        for (const entry of Array.isArray(store.auditLogs) ? store.auditLogs : []) {
          if (entry && typeof entry.id === 'string' && !map.has(entry.id)) {
            map.set(entry.id, entry);
          }
        }
      }
      store.auditLogs = Array.from(map.values())
        .sort((a, z) => String(z.timestamp || '').localeCompare(String(a.timestamp || '')))
        .slice(0, MAX_AUDIT_LOGS);
    }

    if (b.integrations && typeof b.integrations === 'object') {
      const incomingInt = normalizeExternalIntegrations(b.integrations);
      const localHasInt = hasConfiguredExternalIntegrations(store.integrations);
      const cloudHasInt = hasConfiguredExternalIntegrations(incomingInt);
      const localIntTime = store.integrations?.updatedAt
        ? Date.parse(store.integrations.updatedAt) || 0
        : 0;
      const cloudIntTime = incomingInt.updatedAt ? Date.parse(incomingInt.updatedAt) || 0 : 0;
      if (cloudHasInt && (!localHasInt || cloudIntTime >= localIntTime || mode === 'restore')) {
        store.integrations = incomingInt;
      } else if (
        !localHasInt &&
        !cloudHasInt &&
        (cloudIntTime > localIntTime || mode === 'restore')
      ) {
        store.integrations = incomingInt;
      }
    }

    if (b.settings && typeof b.settings === 'object') {
      const incomingSettings = b.settings as Partial<StoreSettings>;
      const localKnowledge = (store.settings.knowledgeParagraph || '').trim();
      const cloudKnowledge =
        typeof incomingSettings.knowledgeParagraph === 'string'
          ? incomingSettings.knowledgeParagraph.trim()
          : '';
      const localQuickCount = Array.isArray(store.settings.quickReplies)
        ? store.settings.quickReplies.length
        : 0;
      const cloudQuickCount = Array.isArray(incomingSettings.quickReplies)
        ? incomingSettings.quickReplies.length
        : 0;
      const localUpdatedAt = String(store.settings.updatedAt || '');
      const cloudUpdatedAt = String(incomingSettings.updatedAt || '');

      const isDefaultShopName = (v: unknown) => {
        const s = String(v || '').trim();
        return !s || s === 'টেকপয়েন্ট শপ বিডি' || s === 'বার্তা অটো' || s === 'বার্তা অটো শপ';
      };
      const isDefaultPhone = (v: unknown) => {
        const s = String(v || '').trim();
        return !s || s === '01700-000000';
      };
      const localNameIsDefault = isDefaultShopName(store.settings.shopName);
      const cloudNameIsReal = !isDefaultShopName(incomingSettings.shopName);
      const localPhoneIsDefault = isDefaultPhone(store.settings.orderPhone);
      const cloudPhoneIsReal = !isDefaultPhone(incomingSettings.orderPhone);

      const localUpdatedMs = localUpdatedAt ? Date.parse(localUpdatedAt) || 0 : 0;
      const cloudUpdatedMs = cloudUpdatedAt ? Date.parse(cloudUpdatedAt) || 0 : 0;

      // Never overwrite strictly newer (or equal-timestamp) local user-edited settings!
      // Only take cloud settings on explicit restore, missing local timestamp, default-placeholder rescue, or STRICTLY newer cloud timestamp.
      const useCloudSettings =
        mode === 'restore' ||
        !localUpdatedMs ||
        (localNameIsDefault && cloudNameIsReal && cloudUpdatedMs >= localUpdatedMs) ||
        cloudUpdatedMs > localUpdatedMs;

      if (useCloudSettings) {
        store.settings = {
          ...store.settings,
          ...incomingSettings,
          shopName: cloudNameIsReal
            ? String(incomingSettings.shopName).trim()
            : store.settings.shopName,
          orderPhone: cloudPhoneIsReal
            ? String(incomingSettings.orderPhone).trim()
            : localPhoneIsDefault
              ? String(incomingSettings.orderPhone || '').trim()
              : store.settings.orderPhone,
          knowledgeParagraph:
            typeof incomingSettings.knowledgeParagraph === 'string' && cloudUpdatedMs > localUpdatedMs
              ? cloudKnowledge || localKnowledge
              : cloudKnowledge || localKnowledge,
          quickReplies:
            cloudQuickCount > 0
              ? (incomingSettings.quickReplies as QuickReplyRule[])
              : store.settings.quickReplies || [],
          preferredAiOrder:
            Array.isArray(incomingSettings.preferredAiOrder) &&
            incomingSettings.preferredAiOrder.length > 0
              ? (incomingSettings.preferredAiOrder as AiProviderId[])
              : store.settings.preferredAiOrder || [
                  'gemini',
                  'openrouter',
                  'groq',
                  'openai',
                  'deepseek',
                ],
          updatedAt: cloudUpdatedAt || localUpdatedAt || new Date().toISOString(),
        };
      } else {
        // Keep newer/equal local user-edited values intact; only rescue default/missing fields from cloud
        store.settings = {
          ...store.settings,
          shopName: localNameIsDefault && cloudNameIsReal
            ? String(incomingSettings.shopName).trim()
            : store.settings.shopName,
          orderPhone: localPhoneIsDefault && cloudPhoneIsReal
            ? String(incomingSettings.orderPhone).trim()
            : store.settings.orderPhone,
          knowledgeParagraph: localKnowledge || cloudKnowledge,
          quickReplies:
            localQuickCount > 0
              ? store.settings.quickReplies
              : Array.isArray(incomingSettings.quickReplies)
                ? (incomingSettings.quickReplies as QuickReplyRule[])
                : [],
        };
      }
    }

    if (Array.isArray(b.orders)) {
      if (mode === 'restore') {
        store.orders = b.orders.slice(0, MAX_ORDERS);
        store.deletedOrderIds = [];
      } else {
        const map = new Map<string, Order>();
        for (const o of b.orders as Order[]) {
          if (o && typeof o.id === 'string' && !deletedOrderSet.has(o.id)) map.set(o.id, o);
        }
        for (const o of store.orders) {
          if (deletedOrderSet.has(o.id)) continue;
          const prev = map.get(o.id);
          if (!prev) {
            map.set(o.id, o);
          } else {
            const localTs = String(o.updatedAt || o.createdAt || '');
            const cloudTs = String(prev.updatedAt || prev.createdAt || '');
            const winner = localTs > cloudTs ? o : prev;
            const loser = localTs > cloudTs ? prev : o;
            // Never let a stripped/older snapshot wipe an existing courier Parcel ID / tracking code
            map.set(o.id, {
              ...winner,
              courierName: winner.courierName || loser.courierName || '',
              trackingCode: winner.trackingCode || loser.trackingCode || '',
              consignmentId: winner.consignmentId || loser.consignmentId || '',
              courierStatus: winner.courierStatus || loser.courierStatus || '',
              courierBookedAt: winner.courierBookedAt || loser.courierBookedAt || '',
              advanceAmount:
                typeof winner.advanceAmount === 'number' && winner.advanceAmount > 0
                  ? winner.advanceAmount
                  : loser.advanceAmount ?? 0,
              paymentType: winner.paymentType || loser.paymentType || 'cod',
              paymentMethod: winner.paymentMethod || loser.paymentMethod || 'cod',
              codAmount:
                typeof winner.codAmount === 'number'
                  ? winner.codAmount
                  : loser.codAmount,
            });
          }
        }
        store.orders = Array.from(map.values())
          .sort((a, z) => String(z.createdAt || '').localeCompare(String(a.createdAt || '')))
          .slice(0, MAX_ORDERS);
      }
    }

    if (Array.isArray(b.escalations)) {
      if (mode === 'restore') {
        store.escalations = b.escalations.slice(0, MAX_ESCALATIONS);
      } else {
        const map = new Map<string, Escalation>();
        for (const e of b.escalations as Escalation[]) {
          if (e && typeof e.id === 'string') map.set(e.id, e);
        }
        for (const e of store.escalations) {
          const prev = map.get(e.id);
          if (!prev) {
            map.set(e.id, e);
          } else {
            const localTs = String(e.updatedAt || e.createdAt || '');
            const cloudTs = String(prev.updatedAt || prev.createdAt || '');
            if (localTs > cloudTs) map.set(e.id, e);
          }
        }
        store.escalations = Array.from(map.values())
          .sort((a, z) => String(z.createdAt || '').localeCompare(String(a.createdAt || '')))
          .slice(0, MAX_ESCALATIONS);
      }
    }

    if (Array.isArray(b.logs)) {
      if (mode === 'restore') {
        store.logs = b.logs.slice(0, MAX_LOGS);
      } else {
        const map = new Map<string, ReplyLog>();
        for (const l of b.logs as ReplyLog[]) {
          if (l && typeof l.id === 'string') map.set(l.id, l);
        }
        for (const l of store.logs) {
          if (l && typeof l.id === 'string' && !map.has(l.id)) {
            map.set(l.id, l);
          }
        }
        store.logs = Array.from(map.values())
          .sort((a, z) => String(z.timestamp || '').localeCompare(String(a.timestamp || '')))
          .slice(0, MAX_LOGS);
      }
    }

    if (Array.isArray(b.customers)) {
      const nextCustomers: Record<string, CustomerProfile> =
        mode === 'restore' ? {} : { ...store.customers };
      for (const c of b.customers.slice(0, MAX_CUSTOMERS)) {
        if (!c || typeof c !== 'object' || typeof c.key !== 'string' || !c.key.trim()) continue;
        const normKey = normalizeCustomerKey(c.key);
        const cloudProfile = sanitizeCustomerProfile(c as CustomerProfile).profile;
        const existingLocal = nextCustomers[normKey]
          ? sanitizeCustomerProfile(nextCustomers[normKey]).profile
          : undefined;
        if (!existingLocal || mode === 'restore') {
          nextCustomers[normKey] = cloudProfile;
          continue;
        }
        // Merge conversation messages without dropping any history
        const msgMap = new Map<string, CustomerHistoryMessage>();
        for (const m of Array.isArray(cloudProfile.messages) ? cloudProfile.messages : []) {
          msgMap.set(`${m.role}|${m.timestamp}|${m.text}`, m);
        }
        for (const m of Array.isArray(existingLocal.messages) ? existingLocal.messages : []) {
          msgMap.set(`${m.role}|${m.timestamp}|${m.text}`, m);
        }
        const mergedMessages = Array.from(msgMap.values())
          .sort((a, z) => String(a.timestamp || '').localeCompare(String(z.timestamp || '')))
          .slice(-40);
        const cloudNewer =
          String(cloudProfile.lastSeenAt || '') >= String(existingLocal.lastSeenAt || '');
        const mergedClean = cleanCustomerNameAndPhone(
          cloudNewer
            ? cloudProfile.displayName || existingLocal.displayName
            : existingLocal.displayName || cloudProfile.displayName,
          cloudProfile.phone || existingLocal.phone || '',
          cloudProfile.whatsappProfileName || existingLocal.whatsappProfileName || ''
        );
        nextCustomers[normKey] = {
          ...existingLocal,
          ...cloudProfile,
          phone: mergedClean.phone,
          address: cloudProfile.address || existingLocal.address || '',
          displayName: mergedClean.displayName,
          whatsappProfileName: mergedClean.whatsappProfileName,
          nameConfirmedInChat:
            Boolean(cloudNewer ? cloudProfile.nameConfirmedInChat : existingLocal.nameConfirmedInChat) &&
            !mergedClean.nameIsPlaceholder,
          firstSeenAt:
            existingLocal.firstSeenAt && existingLocal.firstSeenAt < cloudProfile.firstSeenAt
              ? existingLocal.firstSeenAt
              : cloudProfile.firstSeenAt || existingLocal.firstSeenAt,
          lastSeenAt: cloudNewer
            ? cloudProfile.lastSeenAt || existingLocal.lastSeenAt
            : existingLocal.lastSeenAt || cloudProfile.lastSeenAt,
          totalMessages: Math.max(
            Number(existingLocal.totalMessages) || 0,
            Number(cloudProfile.totalMessages) || 0,
            mergedMessages.length
          ),
          messages: mergedMessages,
        };
      }
      store.customers = nextCustomers;
    }

    if (
      typeof b.orderCounter === 'number' &&
      Number.isFinite(b.orderCounter) &&
      b.orderCounter >= 1001
    ) {
      store.orderCounter = Math.max(store.orderCounter, Math.round(b.orderCounter));
    }
    syncOrderCounterAndDeduplicateCodes();
    if (Array.isArray(b.teamMembers) && b.teamMembers.length > 0) {
      if (mode === 'restore') {
        store.teamMembers = b.teamMembers
          .filter((m: TeamMember) => m && typeof m.email === 'string' && m.email.trim())
          .slice(0, 100);
      } else {
        // Union cloud + local teamMembers so saved teammates and SaaS admins NEVER vanish on Publish
        const tmMap = new Map<string, TeamMember>();
        for (const m of b.teamMembers as TeamMember[]) {
          if (m && typeof m.email === 'string' && m.email.trim()) {
            tmMap.set(m.email.trim().toLowerCase(), {
              ...m,
              email: m.email.trim().toLowerCase(),
            });
          }
        }
        for (const m of store.teamMembers) {
          const key = m.email.trim().toLowerCase();
          if (!tmMap.has(key)) {
            tmMap.set(key, m);
          }
        }
        store.teamMembers = Array.from(tmMap.values()).slice(0, 100);
      }
      if (!store.teamMembers.some((m) => m.email.toLowerCase() === PRIMARY_OWNER_EMAIL)) {
        store.teamMembers.unshift(createDefaultTeamMembers()[0]);
      }
    }
    if (Array.isArray(b.workspaces) && b.workspaces.length > 0) {
      if (mode === 'restore') {
        store.workspaces = b.workspaces.slice(0, 100).map((w: Partial<WorkspaceSummary>) => normalizeWorkspace(w));
      } else {
        const wsMap = new Map<string, WorkspaceSummary>();
        for (const w of store.workspaces) wsMap.set(w.id, normalizeWorkspace(w));
        for (const rawW of b.workspaces.slice(0, 100) as Partial<WorkspaceSummary>[]) {
          const localW = typeof rawW.id === 'string' ? wsMap.get(rawW.id) : undefined;
          // Preserve existing local accessToken if cloud backup entry didn't have one yet
          const mergedRaw: Partial<WorkspaceSummary> =
            localW?.accessToken && !isValidShopAccessToken(rawW.accessToken)
              ? { ...rawW, accessToken: localW.accessToken }
              : rawW;
          const cloudW = normalizeWorkspace(mergedRaw);
          const localTs = String(localW?.updatedAt || '');
          const cloudTs = String(cloudW.updatedAt || '');
          if (!localW || !localTs || cloudTs >= localTs) {
            wsMap.set(cloudW.id, cloudW);
          }
        }
        store.workspaces = Array.from(wsMap.values());
      }
      if (!store.workspaces.some((w) => w.id === DEFAULT_WORKSPACE_ID)) {
        store.workspaces.unshift(createDefaultWorkspaces()[0]);
      }
    }
    if (b.phoneBridge && typeof b.phoneBridge === 'object') {
      const localPbUpdated = String(store.phoneBridge.updatedAt || '');
      const cloudPbUpdated = String(b.phoneBridge.updatedAt || '');
      const localPing = String(store.phoneBridge.lastPingAt || '');
      const cloudPing = String(b.phoneBridge.lastPingAt || '');
      const preferCloudBridge =
        mode === 'restore' ||
        !localPbUpdated ||
        cloudPbUpdated >= localPbUpdated ||
        (!localPbUpdated && cloudPing >= localPing);
      if (preferCloudBridge) {
        store.phoneBridge = {
          ...store.phoneBridge,
          ...b.phoneBridge,
          allowWhatsapp: false,
          allowMessenger: false,
          allowMetaBusiness: b.phoneBridge.allowMetaBusiness !== false,
          pairingToken:
            typeof b.phoneBridge.pairingToken === 'string' && b.phoneBridge.pairingToken.trim()
              ? b.phoneBridge.pairingToken.trim()
              : store.phoneBridge.pairingToken,
          updatedAt: cloudPbUpdated || localPbUpdated,
        };
      } else {
        store.phoneBridge = {
          ...store.phoneBridge,
          allowedPages: store.phoneBridge.allowedPages || b.phoneBridge.allowedPages || '',
          ignoredContacts: store.phoneBridge.ignoredContacts || b.phoneBridge.ignoredContacts || '',
          pairingToken:
            store.phoneBridge.pairingToken ||
            (typeof b.phoneBridge.pairingToken === 'string'
              ? b.phoneBridge.pairingToken.trim()
              : ''),
        };
      }
    }

    saveStore();
    res.json({
      ok: true,
      mode,
      ...buildBootstrapResponse(req.authRole, Boolean(req.authViaShopLink), req.authWorkspace),
    });
  });

  // Phone bridge live status & polling endpoint (includes answered + skipped/paused reasons)
  app.get('/api/phone-bridge/status', (_req: Request, res: Response) => {
    const phoneLogs = store.logs.filter((l) => l.source === 'phone_notification').slice(0, 30);
    res.json({
      phoneBridge: getPublicPhoneBridge(),
      recentPhoneLogs: phoneLogs,
    });
  });

  // Update phone bridge rules & filters
  app.put('/api/phone-bridge', (req: Request, res: Response) => {
    const b = req.body ?? {};
    const cooldownRaw = Number(b.cooldownSeconds ?? store.phoneBridge.cooldownSeconds);
    const cooldownSeconds = Number.isNaN(cooldownRaw)
      ? store.phoneBridge.cooldownSeconds
      : Math.min(300, Math.max(0, Math.round(cooldownRaw)));

    store.phoneBridge = {
      ...store.phoneBridge,
      enabled: b.enabled !== undefined ? Boolean(b.enabled) : store.phoneBridge.enabled,
      ignoreGroups:
        b.ignoreGroups !== undefined ? Boolean(b.ignoreGroups) : store.phoneBridge.ignoreGroups,
      cooldownSeconds,
      allowWhatsapp: false,
      allowWhatsappBusiness:
        b.allowWhatsappBusiness !== undefined
          ? Boolean(b.allowWhatsappBusiness)
          : store.phoneBridge.allowWhatsappBusiness,
      allowMessenger: false,
      allowMetaBusiness:
        b.allowMetaBusiness !== undefined
          ? Boolean(b.allowMetaBusiness)
          : store.phoneBridge.allowMetaBusiness !== false,
      allowedPages:
        typeof b.allowedPages === 'string'
          ? b.allowedPages.trim().slice(0, 400)
          : store.phoneBridge.allowedPages,
      ignoredContacts:
        typeof b.ignoredContacts === 'string'
          ? b.ignoredContacts.trim().slice(0, 400)
          : store.phoneBridge.ignoredContacts,
      updatedAt: new Date().toISOString(),
    };
    saveStore();
    res.json(getPublicPhoneBridge());
  });

  // Rotate pairing token
  app.post('/api/phone-bridge/rotate-token', (_req: Request, res: Response) => {
    store.phoneBridge = {
      ...store.phoneBridge,
      pairingToken: crypto.randomBytes(12).toString('hex'),
      updatedAt: new Date().toISOString(),
    };
    saveStore();
    res.json(getPublicPhoneBridge());
  });

  // One-click download: Ready MacroDroid setup guide with prefilled live URL
  app.get('/api/phone-bridge/download/macrodroid-guide', (req: Request, res: Response) => {
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
    const host = req.headers.host || `localhost:${PORT}`;
    const baseUrl = process.env.APP_URL?.startsWith('http')
      ? process.env.APP_URL.replace(/\/$/, '')
      : `${proto}://${host}`;
    const url = `${baseUrl}/api/webhooks/notification?token=${encodeURIComponent(getEffectiveWebhookToken())}&format=text`;
    const content = [
      'বার্তা অটো — MacroDroid রেডি সেটআপ নির্দেশিকা (Android)',
      '======================================================',
      '',
      '১. Play Store থেকে "MacroDroid" ইনস্টল করুন এবং Notification Access অনুমতি দিন।',
      '২. "Add Macro" এ চাপুন:',
      '   - Trigger: Device Events → Notification → Notification Received',
      '     Select Application: WhatsApp Business, Meta Business Suite',
      '     Text Content: Any',
      '',
      '   - Action 1: Web Interactions → HTTP Request',
      '     Request Method: POST',
      `     URL: ${url}`,
      '     Content Type: application/json',
      '     Request Body:',
      '       {"app":"{not_app_package}","sender":"{not_title}","message":"{not_text}"}',
      '     Save HTTP Response in String Variable: barta_reply',
      '',
      '   - Action 2: Applications → Reply to Notification',
      '     Text: {lv=barta_reply}',
      '',
      '৩. Macro টি Save ও Enable করুন। ব্যস — ফোন অনলাইন থাকলে প্রতিটি নোটিফিকেশনে সাথে সাথে অটো রিপ্লাই যাবে।',
      '',
    ].join('\n');

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="barta-auto-macrodroid-setup.txt"');
    res.send(content);
  });

  // One-click download: Complete ready-to-build Android Studio + GitHub Actions APK project ZIP
  app.get('/api/phone-bridge/download/android-project', async (req: Request, res: Response) => {
    try {
      const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
      const host = req.headers.host || `localhost:${PORT}`;
      const requestedOrigin = typeof req.query.origin === 'string' ? req.query.origin.trim() : '';
      const validRequestedOrigin = /^https:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(requestedOrigin)
        ? requestedOrigin
        : '';
      const envAppUrl =
        process.env.APP_URL && /^https?:\/\//.test(process.env.APP_URL)
          ? process.env.APP_URL.replace(/\/$/, '')
          : '';
      const baseUrl = validRequestedOrigin || envAppUrl || `${proto}://${host}`;
      const webhookUrl = `${baseUrl}/api/webhooks/notification?token=${encodeURIComponent(getEffectiveWebhookToken())}`;

      const zipBuffer = await buildAndroidProjectZip({
        shopName: store.settings.shopName,
        webhookUrl,
        allowWhatsapp: false,
        allowWhatsappBusiness: store.phoneBridge.allowWhatsappBusiness,
        allowMessenger: false,
        allowMetaBusiness: store.phoneBridge.allowMetaBusiness !== false,
        ignoreGroups: store.phoneBridge.ignoreGroups,
        allowedPages: store.phoneBridge.allowedPages,
        ignoredContacts: store.phoneBridge.ignoredContacts,
        cooldownSeconds: store.phoneBridge.cooldownSeconds,
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="barta-auto-android-apk.zip"');
      res.send(zipBuffer);
    } catch (err) {
      console.error('Failed to build Android project ZIP:', err);
      res.status(500).json({ error: 'Android প্রজেক্ট ZIP তৈরি করা যায়নি।' });
    }
  });

  // One-click download: Ready Android Kotlin NotificationListenerService source
  app.get('/api/phone-bridge/download/android-service', (req: Request, res: Response) => {
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
    const host = req.headers.host || `localhost:${PORT}`;
    const baseUrl = process.env.APP_URL?.startsWith('http')
      ? process.env.APP_URL.replace(/\/$/, '')
      : `${proto}://${host}`;
    const endpoint = `${baseUrl}/api/webhooks/notification?token=${encodeURIComponent(getEffectiveWebhookToken())}`;

    const kotlinCode = `package com.bartaauto.bridge

import android.app.Notification
import android.app.RemoteInput
import android.content.Intent
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Barta Auto — Standalone Android Notification Auto-Reply Service
 * Endpoint pre-configured for your store.
 * Enable Notification Access in Android Settings after installing.
 */
class BartaNotificationService : NotificationListenerService() {

    private val executor = Executors.newSingleThreadExecutor()
    private val webhookUrl = "${endpoint}"
    private val allowedPackages = setOf(
        "com.whatsapp.w4b",
        "com.facebook.pages.app"
    )

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val pkg = sbn.packageName ?: return
        if (!allowedPackages.contains(pkg)) return

        val extras = sbn.notification.extras ?: return
        val sender = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim() ?: return
        val message = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim() ?: return
        val isGroup = extras.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION, false)
        if (message.isEmpty()) return

        val replyAction = findReplyAction(sbn.notification) ?: return

        executor.execute {
            try {
                val payload = JSONObject().apply {
                    put("app", pkg)
                    put("sender", sender)
                    put("message", message)
                    put("isGroup", isGroup)
                }

                val conn = (URL(webhookUrl).openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 8000
                    readTimeout = 15000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                }

                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                    writer.write(payload.toString())
                    writer.flush()
                }

                if (conn.responseCode in 200..299) {
                    val body = conn.inputStream.bufferedReader(Charsets.UTF_8).readText()
                    val json = JSONObject(body)
                    val replyText = json.optString("reply", "").trim()
                    if (replyText.isNotEmpty() && !json.optBoolean("skipped", false)) {
                        sendDirectReply(replyAction, replyText)
                    }
                }
                conn.disconnect()
            } catch (e: Exception) {
                e.printStackTrace()
            }
        }
    }

    private fun findReplyAction(notification: Notification): Notification.Action? {
        val actions = notification.actions ?: return null
        return actions.firstOrNull { action ->
            val inputs = action.remoteInputs
            inputs != null && inputs.any { it.allowFreeFormInput }
        }
    }

    private fun sendDirectReply(action: Notification.Action, replyText: String) {
        val remoteInputs = action.remoteInputs ?: return
        val intent = Intent()
        val bundle = Bundle()
        for (input in remoteInputs) {
            bundle.putCharSequence(input.resultKey, replyText)
        }
        RemoteInput.addResultsToIntent(remoteInputs, intent, bundle)
        action.actionIntent.send(this, 0, intent)
    }

    override fun onDestroy() {
        executor.shutdown()
        super.onDestroy()
    }
}
`;

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="BartaNotificationService.kt"');
    res.send(kotlinCode);
  });

  // Live simulator endpoint using Gemini Interactions API
  app.post('/api/simulate', async (req: Request, res: Response) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const platformRaw = req.body?.platform;
    const platform: Platform =
      platformRaw === 'messenger'
        ? 'messenger'
        : platformRaw === 'notification'
          ? 'notification'
          : 'whatsapp';
    const senderName =
      typeof req.body?.senderName === 'string' && req.body.senderName.trim()
        ? req.body.senderName.trim().slice(0, 60)
        : 'কাস্টমার (টেস্ট)';

    const rawMediaBase64 = typeof req.body?.mediaBase64 === 'string' ? req.body.mediaBase64.trim() : '';
    const rawMediaMimeType = typeof req.body?.mediaMimeType === 'string' ? req.body.mediaMimeType.trim() : '';
    const mediaType: 'text' | 'image' | 'voice' | 'video' =
      rawMediaMimeType.startsWith('image/')
        ? 'image'
        : rawMediaMimeType.startsWith('audio/')
          ? 'voice'
          : req.body?.mediaType === 'image' || req.body?.mediaType === 'voice' || req.body?.mediaType === 'video'
            ? req.body.mediaType
            : 'text';
    const effectiveMessage =
      message ||
      (mediaType === 'image'
        ? '[ছবি পাঠানো হয়েছে]'
        : mediaType === 'voice'
          ? '[ভয়েস মেসেজ পাঠানো হয়েছে]'
          : '');

    if (!effectiveMessage || effectiveMessage.length > 1000) {
      res.status(400).json({ error: 'অনুগ্রহ করে ১–১০০০ অক্ষরের মধ্যে একটি মেসেজ লিখুন অথবা ছবি/ভয়েস যোগ করুন।' });
      return;
    }

    const startedAt = Date.now();
    try {
      const result = await generateProductReply(effectiveMessage, platform, senderName, {
        conversationKey: `sim|${platform}|${senderName}`,
        source: 'simulator',
        recordMemory: true,
        autoCreateOrder: true,
        mediaBase64: rawMediaBase64 || undefined,
        mediaMimeType: rawMediaMimeType || undefined,
        mediaType,
      });
      const latencyMs = Date.now() - startedAt;
      const logEntry: ReplyLog = {
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        timestamp: new Date().toISOString(),
        platform,
        source: 'simulator',
        senderName,
        customerMessage: effectiveMessage,
        replyMessage: result.reply,
        matchedProductId: result.matchedProductId,
        matchedProductName: result.matchedProductName,
        intent: result.intent,
        latencyMs,
        status: 'simulated',
      };
      appendLog(logEntry);

      const sampleWebhookPayload =
        platform === 'whatsapp'
          ? {
              object: 'whatsapp_business_account',
              entry: [
                {
                  changes: [
                    {
                      field: 'messages',
                      value: {
                        messages: [
                          {
                            from: '8801700000000',
                            type: 'text',
                            text: { body: message },
                          },
                        ],
                      },
                    },
                  ],
                },
              ],
            }
          : platform === 'messenger'
            ? {
                object: 'page',
                entry: [
                  {
                    messaging: [
                      {
                        sender: { id: 'PSID_DEMO_12345' },
                        message: { text: message },
                      },
                    ],
                  },
                ],
              }
            : {
                app: 'whatsapp',
                sender: senderName,
                message,
              };

      res.json({
        log: logEntry,
        replyImages: result.replyImages || [],
        mediaSummary: result.mediaSummary || null,
        webhookPayload: sampleWebhookPayload,
      });
    } catch (err) {
      console.error('Simulation error:', err);
      const { status, message: errMsg } = formatGeminiError(err);
      res.status(status).json({ error: errMsg });
    }
  });

  // Automated 1-click Meta Cloud API (Multi-Page Facebook / Meta Business Suite — zero phone unlock needed)
  app.get('/api/meta-cloud/status', (_req: Request, res: Response) => {
    res.json(getPublicMetaCloudStatus());
  });

  app.post('/api/meta-cloud/rotate-verify-token', (_req: Request, res: Response) => {
    store.metaCloud.verifyToken = `barta_${crypto.randomBytes(12).toString('hex')}`;
    saveStore();
    res.json(getPublicMetaCloudStatus());
  });

  app.post('/api/meta-cloud/whatsapp-connect', (req: Request, res: Response) => {
    if (req.body?.clear) {
      store.metaCloud.whatsappPhoneNumberId = '';
      store.metaCloud.whatsappAccessToken = '';
      saveStore();
      res.json({ ok: true, status: getPublicMetaCloudStatus() });
      return;
    }
    const phoneNumberId =
      typeof req.body?.phoneNumberId === 'string'
        ? req.body.phoneNumberId.replace(/\D/g, '').trim()
        : '';
    const accessToken =
      typeof req.body?.accessToken === 'string' ? req.body.accessToken.trim() : '';
    if (phoneNumberId.length < 6 || accessToken.length < 20) {
      res.status(400).json({ error: 'সঠিক WhatsApp Phone Number ID ও Permanent Access Token দিন।' });
      return;
    }
    store.metaCloud.whatsappPhoneNumberId = phoneNumberId;
    store.metaCloud.whatsappAccessToken = accessToken;
    saveStore();
    res.json({ ok: true, status: getPublicMetaCloudStatus() });
  });

  app.post('/api/meta-cloud/connect-token', async (req: Request, res: Response) => {
    const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const manualPageId = typeof req.body?.pageId === 'string' ? req.body.pageId.replace(/\D/g, '').trim() : '';
    const manualPageName = typeof req.body?.pageName === 'string' ? req.body.pageName.trim().slice(0, 80) : '';
    if (rawToken.length < 20) {
      res.status(400).json({ error: 'সঠিক Meta Page Access Token অথবা User Access Token পেস্ট করুন।' });
      return;
    }

    try {
      const discovered: Array<{ id: string; name: string; accessToken: string }> = [];

      // 1. Try User Token -> /me/accounts to auto-import ALL pages in one click
      const accountsResp = await fetch(
        `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token&limit=100&access_token=${encodeURIComponent(rawToken)}`
      );
      if (accountsResp.ok) {
        const accountsData = (await accountsResp.json().catch(() => ({}))) as {
          data?: Array<{ id?: string; name?: string; access_token?: string }>;
        };
        if (Array.isArray(accountsData.data) && accountsData.data.length > 0) {
          for (const p of accountsData.data) {
            if (p.id && p.name && p.access_token) {
              discovered.push({
                id: String(p.id).trim(),
                name: String(p.name).trim(),
                accessToken: String(p.access_token).trim(),
              });
            }
          }
        }
      }

      // 2. Fallback: Single Page Access Token -> /me?fields=id,name
      if (discovered.length === 0) {
        const meResp = await fetch(
          `https://graph.facebook.com/v21.0/me?fields=id,name&access_token=${encodeURIComponent(rawToken)}`
        );
        const meData = (await meResp.json().catch(() => ({}))) as {
          id?: string;
          name?: string;
          error?: { code?: number; message?: string };
        };
        if (meResp.ok && meData.id) {
          discovered.push({
            id: String(meData.id).trim(),
            name: (meData.name || manualPageName || `Facebook Page ${String(meData.id).slice(-4)}`).trim(),
            accessToken: rawToken,
          });
        } else {
          // 3. Fallback for pages_messaging-only tokens (missing pages_read_engagement causes Error #100)
          const idOnlyResp = await fetch(
            `https://graph.facebook.com/v21.0/me?fields=id&access_token=${encodeURIComponent(rawToken)}`
          );
          const idOnlyData = (await idOnlyResp.json().catch(() => ({}))) as {
            id?: string;
            error?: { code?: number; message?: string };
          };
          if (idOnlyResp.ok && idOnlyData.id) {
            discovered.push({
              id: String(idOnlyData.id).trim(),
              name: manualPageName || store.settings.shopName || `Facebook Page ${String(idOnlyData.id).slice(-4)}`,
              accessToken: rawToken,
            });
          } else if (manualPageId.length >= 5) {
            // 4. Direct save when user provided Page ID + pages_messaging-only token
            discovered.push({
              id: manualPageId,
              name: manualPageName || store.settings.shopName || `Facebook Page ${manualPageId.slice(-4)}`,
              accessToken: rawToken,
            });
          } else {
            const rawErr = meData.error?.message || idOnlyData.error?.message || '';
            const isMissingReadPerm =
              meData.error?.code === 100 ||
              idOnlyData.error?.code === 100 ||
              rawErr.includes('pages_read_engagement');
            res.status(400).json({
              needsManualPageId: isMissingReadPerm,
              error: isMissingReadPerm
                ? 'এই টোকেনটিতে pages_read_engagement পারমিশন না থাকায় পেইজের নাম ও ID অটো পড়া যায়নি। নিচে আপনার পেইজের Page ID ও নাম বসিয়ে আবার চাপুন (অথবা Token নেওয়ার সময় pages_read_engagement টিক দিন)।'
                : rawErr || 'টোকেনটি যাচাই করা যায়নি। দয়া করে মেয়াদযুক্ত সঠিক Meta Access Token দিন।',
            });
            return;
          }
        }
      }

      let subscribedCount = 0;
      const nowIso = new Date().toISOString();
      for (const page of discovered) {
        const sub = await subscribeMetaPageWebhook(page.id, page.accessToken);
        if (sub.ok) subscribedCount += 1;
        const existingIdx = store.metaCloud.pages.findIndex((x) => x.id === page.id);
        const record: MetaStoredPage = {
          id: page.id,
          name: page.name,
          accessToken: page.accessToken,
          enabled: true,
          subscribed: sub.ok,
          connectedAt: existingIdx >= 0 ? store.metaCloud.pages[existingIdx].connectedAt : nowIso,
          lastEventAt: existingIdx >= 0 ? store.metaCloud.pages[existingIdx].lastEventAt : null,
          lastError: sub.ok ? null : sub.error || 'অটো-সাবস্ক্রাইব সম্পন্ন হয়নি',
        };
        if (existingIdx >= 0) {
          store.metaCloud.pages[existingIdx] = record;
        } else {
          store.metaCloud.pages.push(record);
        }
      }

      saveStore();
      res.json({
        connectedCount: discovered.length,
        subscribedCount,
        status: getPublicMetaCloudStatus(),
      });
    } catch (err) {
      res.status(502).json({
        error: `Meta সার্ভারের সাথে যোগাযোগ করা যায়নি: ${err instanceof Error ? err.message : 'নেটওয়ার্ক ত্রুটি'}`,
      });
    }
  });

  app.patch('/api/meta-cloud/pages/:pageId', async (req: Request, res: Response) => {
    const page = store.metaCloud.pages.find((p) => p.id === req.params.pageId);
    if (!page) {
      res.status(404).json({ error: 'পেইজটি পাওয়া যায়নি।' });
      return;
    }
    if (typeof req.body?.enabled === 'boolean') {
      page.enabled = req.body.enabled;
    }
    let syncNote: string | undefined;
    if (req.body?.resubscribe) {
      const sub = await subscribeMetaPageWebhook(page.id, page.accessToken);
      const check = await inspectMetaPageSubscription(page.id, page.accessToken);
      page.subscribed = sub.ok || check.ok;
      if (sub.ok && check.ok) {
        page.lastError = null;
        syncNote = `সাবস্ক্রাইব সক্রিয় (${check.subscribedFields.join(', ')})।`;
      } else if (sub.ok) {
        page.lastError = null;
        syncNote = `পেইজ সাবস্ক্রাইব হয়েছে (${(sub.fields || ['messages']).join(', ')})। এখন Meta Webhooks-এ Callback URL ও Verify Token ভেরিফাই করা আছে কিনা নিশ্চিত করুন।`;
      } else {
        page.lastError = sub.error || check.error || 'সাবস্ক্রাইব করা যায়নি';
        syncNote = page.lastError;
      }
    }
    saveStore();
    res.json({ ...getPublicMetaCloudStatus(), syncNote });
  });

  app.delete('/api/meta-cloud/pages/:pageId', (req: Request, res: Response) => {
    const before = store.metaCloud.pages.length;
    store.metaCloud.pages = store.metaCloud.pages.filter((p) => p.id !== req.params.pageId);
    if (store.metaCloud.pages.length === before) {
      res.status(404).json({ error: 'পেইজটি পাওয়া যায়নি।' });
      return;
    }
    saveStore();
    res.json(getPublicMetaCloudStatus());
  });

  // Real Meta Webhook Verification (WhatsApp Cloud API + Multi-Page Meta Business Suite)
  app.get('/api/webhooks/meta', (req: Request, res: Response) => {
    const mode = req.query['hub.mode'];
    const token = String(req.query['hub.verify_token'] ?? '');
    const challenge = String(req.query['hub.challenge'] ?? '');
    const expectedToken = getEffectiveMetaVerifyToken();

    if (!expectedToken) {
      res.status(503).send('Meta verify token is not configured.');
      return;
    }

    if (mode === 'subscribe' && safeCompare(token, expectedToken)) {
      store.metaCloud.lastVerifyAt = new Date().toISOString();
      store.metaCloud.verifyCount = (store.metaCloud.verifyCount || 0) + 1;
      store.metaCloud.lastVerifyError = null;
      saveStore();
      res.status(200).send(challenge);
      return;
    }

    store.metaCloud.lastVerifyError =
      'Meta থেকে Verify request এসেছে, কিন্তু Verify Token মেলেনি। ড্যাশবোর্ডের Verify Token কপি করে আবার Verify and Save করুন।';
    saveStore();
    res.sendStatus(403);
  });

  // Real Meta Webhook Event Receiver (24/7 Cloud Auto-Reply — works even when phone is locked/off!)
  app.post('/api/webhooks/meta', async (req: Request, res: Response) => {
    const body = req.body;
    if (!body || typeof body !== 'object') {
      res.sendStatus(400);
      return;
    }

    // Acknowledge Meta immediately so webhook delivery never times out or retries unnecessarily
    res.sendStatus(200);

    const firstEntryId =
      Array.isArray(body.entry) && body.entry[0]?.id ? String(body.entry[0].id) : null;
    store.metaCloud.lastWebhookAt = new Date().toISOString();
    store.metaCloud.webhookCount = (store.metaCloud.webhookCount || 0) + 1;
    store.metaCloud.lastWebhookObject = body.object ? String(body.object) : 'unknown';
    store.metaCloud.lastWebhookPageId = firstEntryId;

    if (!store.settings.autoReplyEnabled) {
      store.metaCloud.lastWebhookSummary =
        'Meta থেকে ইভেন্ট এসেছে, কিন্তু ড্যাশবোর্ডে অটো-রিপ্লাই সুইচ বন্ধ আছে।';
      saveStore();
      return;
    }

    store.metaCloud.lastWebhookSummary = `ইভেন্ট রিসিভ হয়েছে (${store.metaCloud.lastWebhookObject}${firstEntryId ? ` · ID ${firstEntryId}` : ''})`;
    saveStore();

    const nowMs = Date.now();
    for (const [mid, seenAt] of recentMetaMessageIds) {
      if (nowMs - seenAt > 10 * 60 * 1000) recentMetaMessageIds.delete(mid);
    }

    // Handle WhatsApp Business Cloud API payload (supports text, interactive, image, voice/audio, document)
    if (body.object === 'whatsapp_business_account' && Array.isArray(body.entry)) {
      const waCreds = getEffectiveWhatsappCredentials();
      for (const entry of body.entry) {
        const changes = Array.isArray(entry?.changes) ? entry.changes : [];
        for (const change of changes) {
          const messages = Array.isArray(change?.value?.messages) ? change.value.messages : [];
          const contacts = Array.isArray(change?.value?.contacts) ? change.value.contacts : [];
          for (const msg of messages) {
            if (!msg?.from) continue;
            const mid = msg?.id ? String(msg.id) : '';
            if (mid && recentMetaMessageIds.has(mid)) continue;

            const msgType = String(msg?.type || '');
            let textBody = '';
            let mediaType: 'text' | 'image' | 'voice' = 'text';
            let mediaIdToDownload = '';
            let mediaMimeHint = '';

            if (msgType === 'text' && msg?.text?.body) {
              textBody = String(msg.text.body).slice(0, 1000);
            } else if (msgType === 'interactive') {
              textBody = String(
                msg?.interactive?.button_reply?.title ||
                  msg?.interactive?.list_reply?.title ||
                  ''
              ).slice(0, 1000);
            } else if (msgType === 'button') {
              textBody = String(msg?.button?.text || msg?.button?.payload || '').slice(0, 1000);
            } else if (msgType === 'image' && msg?.image?.id) {
              mediaType = 'image';
              mediaIdToDownload = String(msg.image.id);
              mediaMimeHint = String(msg.image.mime_type || 'image/jpeg');
              textBody = String(msg.image.caption || '').trim().slice(0, 1000) || '[ছবি পাঠানো হয়েছে]';
            } else if (msgType === 'audio' && msg?.audio?.id) {
              mediaType = 'voice';
              mediaIdToDownload = String(msg.audio.id);
              mediaMimeHint = String(msg.audio.mime_type || 'audio/ogg');
              textBody = '[ভয়েস মেসেজ পাঠানো হয়েছে]';
            } else if (msgType === 'document' && msg?.document?.id) {
              const docMime = String(msg.document.mime_type || '').toLowerCase();
              if (docMime.startsWith('image/') || docMime.startsWith('audio/')) {
                mediaType = docMime.startsWith('audio/') ? 'voice' : 'image';
                mediaIdToDownload = String(msg.document.id);
                mediaMimeHint = docMime;
                textBody =
                  String(msg.document.caption || '').trim().slice(0, 1000) ||
                  (mediaType === 'voice' ? '[ভয়েস মেসেজ পাঠানো হয়েছে]' : '[ছবি পাঠানো হয়েছে]');
              } else {
                continue;
              }
            } else {
              continue;
            }

            if (!textBody) continue;
            if (mid) recentMetaMessageIds.set(mid, Date.now());

            const senderPhone = normalizeBdPhoneLocal(String(msg.from)) || String(msg.from);
            const rawWaProfileName = cleanProfileNameText(String(contacts[0]?.profile?.name || ''));
            const waProfileName =
              rawWaProfileName && !isPhoneLikeName(rawWaProfileName) ? rawWaProfileName : '';
            const senderClean = cleanCustomerNameAndPhone(waProfileName || senderPhone, senderPhone, waProfileName);
            const senderName = senderClean.displayName;
            const waConvKey = `wa-cloud:${senderPhone}`;
            const waSysEvent = !mediaIdToDownload ? classifyNonReplyableSystemEvent(textBody) : null;
            if (waSysEvent) {
              logSkippedNotification({
                platform: 'whatsapp',
                senderName,
                customerMessage: textBody,
                intent: `স্কিপড: ${waSysEvent.reason}`,
              });
              continue;
            }
            const pauseState = isCustomerAiPaused(waConvKey, senderName, senderPhone);
            if (pauseState.paused) {
              appendCustomerOnlyMessage(waConvKey, textBody, {
                displayName: senderName,
                profileName: waProfileName || undefined,
                platform: 'whatsapp',
                phone: senderPhone,
                mediaType,
              });
              appendLog({
                id: `log-${crypto.randomUUID().slice(0, 8)}`,
                timestamp: new Date().toISOString(),
                platform: 'whatsapp',
                source: 'meta_webhook',
                senderName,
                customerMessage: textBody,
                replyMessage: '',
                matchedProductId: null,
                matchedProductName: null,
                intent: 'হিউম্যান চ্যাট চালু (AI বিরতি)',
                latencyMs: 0,
                status: 'logged',
              });
              continue;
            }

            const startedAt = Date.now();
            try {
              let mediaBase64: string | undefined;
              let mediaMimeType: string | undefined;
              if (mediaIdToDownload && waCreds.token) {
                const dl = await downloadWhatsAppMedia(
                  mediaIdToDownload,
                  waCreds.token,
                  mediaType === 'voice' ? 'audio' : 'image'
                );
                if (dl) {
                  mediaBase64 = dl.base64;
                  mediaMimeType = dl.mimeType || mediaMimeHint;
                }
              }

              const generated = await generateProductReply(textBody, 'whatsapp', senderName, {
                conversationKey: waConvKey,
                source: 'phone_notification',
                recordMemory: true,
                autoCreateOrder: true,
                phone: senderPhone,
                profileName: waProfileName || undefined,
                mediaBase64,
                mediaMimeType,
                mediaType,
              });
              if (!generated.reply || !generated.reply.trim()) {
                logSkippedNotification({
                  platform: 'whatsapp',
                  senderName,
                  customerMessage: textBody,
                  intent: generated.intent || 'স্কিপড',
                });
                continue;
              }
              const sendRes = await sendWhatsAppReply(
                senderPhone,
                generated.reply,
                generated.replyImages
              );
              const loggedMessage = generated.mediaSummary
                ? `${mediaType === 'voice' ? '[ভয়েস]' : '[ছবি]'} ${generated.mediaSummary}`
                : textBody;
              appendLog({
                id: `log-${crypto.randomUUID().slice(0, 8)}`,
                timestamp: new Date().toISOString(),
                platform: 'whatsapp',
                source: 'meta_webhook',
                senderName,
                customerMessage: loggedMessage,
                replyMessage: generated.reply,
                matchedProductId: generated.matchedProductId,
                matchedProductName: generated.matchedProductName,
                intent: generated.intent,
                latencyMs: Date.now() - startedAt,
                status: sendRes.ok ? 'sent' : 'logged',
                errorMessage: sendRes.ok ? undefined : sendRes.error,
              });
            } catch (err) {
              console.error('WhatsApp webhook processing error:', err);
              const { message: errMsg } = formatGeminiError(err);
              appendLog({
                id: `log-${crypto.randomUUID().slice(0, 8)}`,
                timestamp: new Date().toISOString(),
                platform: 'whatsapp',
                source: 'meta_webhook',
                senderName,
                customerMessage: textBody,
                replyMessage: '',
                matchedProductId: null,
                matchedProductName: null,
                intent: 'ত্রুটি',
                latencyMs: Date.now() - startedAt,
                status: 'failed',
                errorMessage: errMsg,
              });
            }
          }
        }
      }
    }

    // Handle Multi-Page Facebook / Meta Business Suite Platform payload (text + image + voice attachments!)
    if (body.object === 'page' && Array.isArray(body.entry)) {
      for (const entry of body.entry) {
        const entryPageId = entry?.id ? String(entry.id) : '';
        const connectedPage = entryPageId
          ? store.metaCloud.pages.find((p) => p.id === entryPageId)
          : undefined;
        if (!connectedPage && !process.env.MESSENGER_PAGE_ACCESS_TOKEN) {
          store.metaCloud.lastWebhookSummary = `পেইজ ID (${entryPageId || 'অজানা'}) ড্যাশবোর্ডের কোনো সংযুক্ত পেইজের সাথে মেলেনি।`;
          saveStore();
          continue;
        }
        if (connectedPage && !connectedPage.enabled) {
          store.metaCloud.lastWebhookSummary = `${connectedPage.name} পেইজটি ড্যাশবোর্ডে বন্ধ রাখা আছে।`;
          saveStore();
          continue;
        }
        const effectivePageToken = connectedPage?.accessToken || process.env.MESSENGER_PAGE_ACCESS_TOKEN || '';

        const messagingEvents = Array.isArray(entry?.messaging)
          ? entry.messaging.map((ev: unknown) => ({ ev, viaStandby: false }))
          : [];
        const standbyEvents = Array.isArray(entry?.standby)
          ? entry.standby.map((ev: unknown) => ({ ev, viaStandby: true }))
          : [];
        const events = [...messagingEvents, ...standbyEvents];

        for (const item of events) {
          const event = item.ev as {
            message?: {
              is_echo?: boolean;
              mid?: string;
              text?: string;
              sticker_id?: number;
              quick_reply?: { payload?: string };
              attachments?: Array<{
                type?: string;
                payload?: { url?: string; sticker_id?: number };
              }>;
            };
            sender?: { id?: string };
            recipient?: { id?: string };
          };
          if (event?.message?.is_echo) {
            const echoRecipientId = event?.recipient?.id ? String(event.recipient.id) : '';
            const echoText = event?.message?.text ? String(event.message.text).trim().slice(0, 60) : '';
            const echoSig = `${echoRecipientId}|${echoText}`;
            const nowEcho = Date.now();
            for (const [k, t] of recentBotEchoKeys) {
              if (nowEcho - t > 60_000) recentBotEchoKeys.delete(k);
            }
            for (const [k, t] of recentBotMediaEchoIds) {
              if (nowEcho - t > 45_000) recentBotMediaEchoIds.delete(k);
            }
            const isBotTextEcho = Boolean(echoText && recentBotEchoKeys.has(echoSig));
            const isBotMediaEcho = Boolean(!echoText && echoRecipientId && recentBotMediaEchoIds.has(echoRecipientId));
            if (isBotTextEcho || isBotMediaEcho) {
              if (isBotTextEcho) recentBotEchoKeys.delete(echoSig);
              store.metaCloud.lastWebhookSummary = 'পেইজের ইকো ইভেন্ট এসেছে (বটের নিজের রিপ্লাই)।';
              saveStore();
              continue;
            }
            const pauseMins = getAdvancedOptionsFromSettings(store.settings).humanTakeoverPauseMinutes;
            if (echoRecipientId && pauseMins > 0) {
              const pageConvKey = normalizeCustomerKey(`meta-page:${entryPageId || 'default'}:${echoRecipientId}`);
              const prevProfile = store.customers[pageConvKey];
              store.customers[pageConvKey] = {
                ...prevProfile,
                key: pageConvKey,
                displayName: prevProfile?.displayName || `কাস্টমার ${echoRecipientId.slice(-4)}`,
                platform: 'messenger',
                phone: prevProfile?.phone || '',
                address: prevProfile?.address || '',
                firstSeenAt: prevProfile?.firstSeenAt || new Date().toISOString(),
                lastSeenAt: new Date().toISOString(),
                totalMessages: prevProfile?.totalMessages || 0,
                messages: prevProfile?.messages || [],
                aiPausedUntil: pauseDurationMinutesToUntil(pauseMins),
              };
              store.metaCloud.lastWebhookSummary = `আপনি ম্যানুয়ালি রিপ্লাই দিয়েছেন — ${prevProfile?.displayName || echoRecipientId.slice(-4)}-এর জন্য AI ${pauseMins} মিনিট বিরতিতে রাখা হয়েছে।`;
              saveStore();
            } else {
              store.metaCloud.lastWebhookSummary = 'পেইজের ইকো ইভেন্ট এসেছে (Webhook সংযোগ সচল আছে)।';
              saveStore();
            }
            continue;
          }
          const mid = event?.message?.mid ? String(event.message.mid) : '';
          if (mid && recentMetaMessageIds.has(mid)) continue;

          const senderId = event?.sender?.id ? String(event.sender.id) : '';
          const rawAttachments = Array.isArray(event?.message?.attachments)
            ? event.message.attachments
            : [];
          const isThumbsUpSticker =
            !event?.message?.text &&
            (event?.message?.sticker_id === 369239263222822 ||
              rawAttachments.every(
                (a) => a?.payload?.sticker_id === 369239263222822 || a?.type === 'fallback'
              ));

          const mediaAttachment = rawAttachments.find(
            (a) =>
              a?.payload?.url &&
              (a.type === 'image' || a.type === 'audio' || a.type === 'file') &&
              a.payload?.sticker_id !== 369239263222822
          );
          const detectedMediaType: 'text' | 'image' | 'voice' =
            mediaAttachment?.type === 'audio'
              ? 'voice'
              : mediaAttachment?.type === 'image'
                ? 'image'
                : 'text';

          let textBody = String(
            event?.message?.text || event?.message?.quick_reply?.payload || ''
          )
            .trim()
            .slice(0, 1000);
          if (!textBody && mediaAttachment && !isThumbsUpSticker) {
            textBody =
              detectedMediaType === 'voice'
                ? '[ভয়েস মেসেজ পাঠানো হয়েছে]'
                : '[ছবি পাঠানো হয়েছে]';
          }

          if (!senderId || !textBody) {
            if (item.viaStandby) {
              store.metaCloud.lastWebhookSummary = 'Standby ইভেন্ট এসেছে (Meta Business Suite Handover Protocol)।';
              saveStore();
            }
            continue;
          }
          if (mid) recentMetaMessageIds.set(mid, Date.now());
          if (connectedPage && senderId === connectedPage.id) continue;

          if (connectedPage) {
            connectedPage.lastEventAt = new Date().toISOString();
            saveStore();
          }

          const startedAt = Date.now();
          const customerName = effectivePageToken
            ? await fetchMetaSenderName(senderId, effectivePageToken)
            : `কাস্টমার ${senderId.slice(-4)}`;
          const displaySender = connectedPage ? `${customerName} (${connectedPage.name})` : customerName;
          const pageConvKey = `meta-page:${entryPageId || 'default'}:${senderId}`;

          const msgSysEvent = !mediaAttachment?.payload?.url ? classifyNonReplyableSystemEvent(textBody) : null;
          if (msgSysEvent) {
            logSkippedNotification({
              platform: 'messenger',
              senderName: displaySender,
              customerMessage: textBody,
              intent: `স্কিপড: ${msgSysEvent.reason}`,
            });
            continue;
          }

          const pauseState = isCustomerAiPaused(pageConvKey, customerName);
          if (pauseState.paused) {
            appendCustomerOnlyMessage(pageConvKey, textBody, {
              displayName: customerName,
              platform: 'messenger',
              mediaType: detectedMediaType,
            });
            appendLog({
              id: `log-${crypto.randomUUID().slice(0, 8)}`,
              timestamp: new Date().toISOString(),
              platform: 'messenger',
              source: 'meta_webhook',
              senderName: displaySender,
              customerMessage: textBody,
              replyMessage: '',
              matchedProductId: null,
              matchedProductName: null,
              intent: 'হিউম্যান চ্যাট চালু (AI বিরতি)',
              latencyMs: 0,
              status: 'logged',
            });
            continue;
          }

          try {
            let mediaBase64: string | undefined;
            let mediaMimeType: string | undefined;
            if (mediaAttachment?.payload?.url) {
              const dl = await downloadRemoteMediaToBase64(
                mediaAttachment.payload.url,
                undefined,
                detectedMediaType === 'voice' ? 'audio' : 'image'
              );
              if (dl) {
                mediaBase64 = dl.base64;
                mediaMimeType = dl.mimeType;
              }
            }

            const generated = await generateProductReply(textBody, 'messenger', customerName, {
              conversationKey: pageConvKey,
              source: 'phone_notification',
              recordMemory: true,
              autoCreateOrder: true,
              mediaBase64,
              mediaMimeType,
              mediaType: detectedMediaType,
            });
            if (!generated.reply || !generated.reply.trim()) {
              logSkippedNotification({
                platform: 'messenger',
                senderName: displaySender,
                customerMessage: textBody,
                intent: generated.intent || 'স্কিপড',
              });
              continue;
            }
            recentBotEchoKeys.set(`${senderId}|${generated.reply.trim().slice(0, 60)}`, Date.now());
            const sendRes = await sendMessengerReply(
              senderId,
              generated.reply,
              effectivePageToken,
              connectedPage?.id,
              generated.replyImages
            );
            store.metaCloud.lastWebhookSummary = sendRes.ok
              ? `সর্বশেষ রিপ্লাই পাঠানো হয়েছে: ${customerName}${item.viaStandby ? ' (standby)' : ''}`
              : `রিপ্লাই ব্যর্থ (${customerName}${item.viaStandby ? ', standby' : ''}): ${sendRes.error || 'অজানা ত্রুটি'}`;
            if (connectedPage) {
              connectedPage.lastEventAt = new Date().toISOString();
              connectedPage.lastError = sendRes.ok ? null : sendRes.error || null;
            }
            saveStore();
            const loggedMessage = generated.mediaSummary
              ? `${detectedMediaType === 'voice' ? '[ভয়েস]' : '[ছবি]'} ${generated.mediaSummary}`
              : textBody;
            appendLog({
              id: `log-${crypto.randomUUID().slice(0, 8)}`,
              timestamp: new Date().toISOString(),
              platform: 'messenger',
              source: 'meta_webhook',
              senderName: displaySender,
              customerMessage: loggedMessage,
              replyMessage: generated.reply,
              matchedProductId: generated.matchedProductId,
              matchedProductName: generated.matchedProductName,
              intent: generated.intent,
              latencyMs: Date.now() - startedAt,
              status: sendRes.ok ? 'sent' : 'logged',
              errorMessage: sendRes.ok ? undefined : sendRes.error,
            });
          } catch (err) {
            console.error('Meta Page webhook processing error:', err);
            const { message: errMsg } = formatGeminiError(err);
            store.metaCloud.lastWebhookSummary = `উত্তর তৈরিতে ত্রুটি: ${errMsg}`;
            if (connectedPage) {
              connectedPage.lastError = errMsg;
            }
            saveStore();
            appendLog({
              id: `log-${crypto.randomUUID().slice(0, 8)}`,
              timestamp: new Date().toISOString(),
              platform: 'messenger',
              source: 'meta_webhook',
              senderName: displaySender,
              customerMessage: textBody,
              replyMessage: '',
              matchedProductId: null,
              matchedProductName: null,
              intent: 'ত্রুটি',
              latencyMs: Date.now() - startedAt,
              status: 'failed',
              errorMessage: errMsg,
            });
          }
        }
      }
    }
  });

  // Real Android Notification Listener / AutoResponder WA / MacroDroid / Tasker webhook
  app.post('/api/webhooks/notification', async (req: Request, res: Response) => {
    const body = req.body ?? {};
    const format = String(req.query.format ?? '').toLowerCase();

    // Authenticate via env secret (if set) OR dashboard pairing token
    const providedToken = String(
      req.query.token ??
        req.headers['x-webhook-secret'] ??
        body?.secret ??
        body?.token ??
        ''
    ).trim();

    const expectedToken = getEffectiveWebhookToken();
    if (expectedToken && (!providedToken || !safeCompare(providedToken, expectedToken))) {
      res.status(401).json({ error: 'টোকেনটি সঠিক নয়। ড্যাশবোর্ড থেকে নতুন URL কপি করুন।' });
      return;
    }

    // Parse AutoResponder WA/Messenger format ({ query: { sender, message, isGroup }, appPackageName })
    // as well as MacroDroid/Tasker/Custom format ({ app, sender, title, message, text })
    const queryObj = body?.query && typeof body.query === 'object' ? body.query : null;
    const rawMessage = queryObj?.message ?? body?.message ?? body?.text ?? '';
    const rawSender = queryObj?.sender ?? body?.sender ?? body?.title ?? '';
    const rawApp = String(
      body?.appPackageName ?? body?.messengerPackageName ?? body?.app ?? ''
    ).toLowerCase();
    const isGroup = Boolean(queryObj?.isGroup ?? body?.isGroup ?? false);

    const message = typeof rawMessage === 'string' ? rawMessage.trim() : '';
    const senderName =
      typeof rawSender === 'string' && rawSender.trim()
        ? rawSender.trim().slice(0, 80)
        : 'ফোন নোটিফিকেশন';
    const rawProfileName =
      queryObj?.profileName ??
      queryObj?.pushName ??
      body?.profileName ??
      body?.pushName ??
      body?.senderProfileName ??
      body?.contactName ??
      body?.subText ??
      '';
    const explicitProfileName =
      typeof rawProfileName === 'string' ? cleanProfileNameText(rawProfileName).slice(0, 80) : '';
    const rawPayloadPhone = queryObj?.phone ?? body?.phone ?? body?.senderPhone ?? '';
    const notificationClean = cleanCustomerNameAndPhone(
      senderName,
      typeof rawPayloadPhone === 'string' ? rawPayloadPhone : '',
      explicitProfileName
    );
    const notificationPhone = notificationClean.phone;
    const notificationProfileName = notificationClean.whatsappProfileName || undefined;
    const notificationDisplayName = notificationClean.displayName;

    const isWhatsappBusiness = rawApp.includes('w4b');
    const isMetaBusiness =
      rawApp.includes('pages.app') ||
      rawApp.includes('pages') ||
      rawApp.includes('biz.suite') ||
      rawApp.includes('business_suite') ||
      rawApp.includes('business suite') ||
      rawApp.includes('meta business');
    const isMessengerApp =
      !isMetaBusiness &&
      (rawApp.includes('orca') || rawApp.includes('mlite') || rawApp.includes('messenger'));

    const platform: Platform =
      isMetaBusiness || isMessengerApp || rawApp.includes('facebook')
        ? 'messenger'
        : rawApp.includes('whatsapp') || isWhatsappBusiness
          ? 'whatsapp'
          : 'notification';

    if (!message || message.length > 1000) {
      res.status(400).json({ error: 'Valid "message" text (1-1000 chars) is required.' });
      return;
    }

    // Update live connection timestamp
    store.phoneBridge.lastPingAt = new Date().toISOString();
    store.phoneBridge.lastSender = senderName;
    store.phoneBridge.lastApp = isWhatsappBusiness
      ? 'WhatsApp Business'
      : isMetaBusiness
        ? 'Meta Business Suite'
        : platform === 'messenger'
          ? 'Messenger'
          : platform === 'whatsapp'
            ? 'WhatsApp'
            : 'Notification';
    saveStore();

    // Respect global & bridge pause switches (log transparently so admin sees WHY messages weren't answered)
    if (!store.settings.autoReplyEnabled || !store.phoneBridge.enabled) {
      logSkippedNotification({
        platform,
        senderName: notificationDisplayName,
        customerMessage: message,
        intent: !store.settings.autoReplyEnabled
          ? 'স্কিপড: গ্লোবাল অটো-রিপ্লাই বন্ধ'
          : 'স্কিপড: ফোন ব্রিজ বন্ধ',
      });
      if (format === 'text') {
        res.type('text/plain').send('');
        return;
      }
      res.status(200).json({
        skipped: true,
        reason: 'Phone auto-reply is paused.',
        reply: '',
        replies: [],
      });
      return;
    }

    // Bypass app/page/dedup/cooldown filters when running explicit test ping
    const isTestPing = Boolean(body?.isTest);

    if (!isTestPing) {
      // Personal WhatsApp automation is disabled — only WhatsApp Business, Messenger & Meta Business Suite are active
      if (platform === 'whatsapp' && !isWhatsappBusiness) {
        logSkippedNotification({
          platform,
          senderName: notificationDisplayName,
          customerMessage: message,
          intent: 'স্কিপড: পার্সোনাল WhatsApp বন্ধ',
        });
        res.status(200).json({
          skipped: true,
          reason: 'পার্সোনাল WhatsApp অটো-রিপ্লাই বন্ধ করা আছে (শুধু WhatsApp Business চালু থাকে)।',
          reply: '',
          replies: [],
        });
        return;
      }
      if (isWhatsappBusiness && !store.phoneBridge.allowWhatsappBusiness) {
        logSkippedNotification({
          platform,
          senderName: notificationDisplayName,
          customerMessage: message,
          intent: 'স্কিপড: WhatsApp Business বন্ধ',
        });
        res.status(200).json({ skipped: true, reason: 'WhatsApp Business replies disabled.', reply: '', replies: [] });
        return;
      }
      if (isMetaBusiness && store.phoneBridge.allowMetaBusiness === false) {
        logSkippedNotification({
          platform,
          senderName: notificationDisplayName,
          customerMessage: message,
          intent: 'স্কিপড: Meta Business Suite বন্ধ',
        });
        res.status(200).json({ skipped: true, reason: 'Meta Business Suite replies disabled.', reply: '', replies: [] });
        return;
      }
      if (platform === 'messenger' && !isMetaBusiness) {
        logSkippedNotification({
          platform,
          senderName: notificationDisplayName,
          customerMessage: message,
          intent: 'স্কিপড: Messenger বন্ধ (শুধু Business Suite)',
        });
        res.status(200).json({
          skipped: true,
          reason: 'Facebook Messenger অটো-রিপ্লাই বন্ধ করা আছে (শুধু Meta Business Suite ও WhatsApp Business চালু থাকে)।',
          reply: '',
          replies: [],
        });
        return;
      }

      // Respect group ignore filter (never drop Meta Business Suite page inbox threads)
      if (!isMetaBusiness && isGroup && store.phoneBridge.ignoreGroups) {
        logSkippedNotification({
          platform,
          senderName: notificationDisplayName,
          customerMessage: message,
          intent: 'স্কিপড: গ্রুপ মেসেজ',
        });
        res.status(200).json({ skipped: true, reason: 'Group notifications ignored.', reply: '', replies: [] });
        return;
      }

      // Respect specific Facebook Page allowlist ONLY for Messenger; WhatsApp/WA Business allow all except blocklist
      const contextText = `${senderName} ${String(body?.context ?? body?.title ?? '')}`.toLowerCase();
      const allowList = (store.phoneBridge.allowedPages || '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (platform === 'messenger' && allowList.length > 0 && !allowList.some((token) => contextText.includes(token))) {
        logSkippedNotification({
          platform,
          senderName: notificationDisplayName,
          customerMessage: message,
          intent: 'স্কিপড: পেইজ তালিকার বাইরে',
        });
        res.status(200).json({
          skipped: true,
          reason: `নির্দিষ্ট Facebook পেইজ তালিকার বাইরে (${senderName}).`,
          reply: '',
          replies: [],
        });
        return;
      }

      const blockList = (store.phoneBridge.ignoredContacts || '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (blockList.length > 0 && blockList.some((token) => contextText.includes(token))) {
        logSkippedNotification({
          platform,
          senderName: notificationDisplayName,
          customerMessage: message,
          intent: 'স্কিপড: ব্লক করা চ্যাট',
        });
        res.status(200).json({
          skipped: true,
          reason: `ব্লক করা তালিকাভুক্ত চ্যাট (${senderName}).`,
          reply: '',
          replies: [],
        });
        return;
      }
    }

    const now = Date.now();
    const senderKey = `${platform}|${senderName}`;
    const dedupKey = `${platform}|${senderName}|${message}`;

    if (!isTestPing && (body?.isFromMe === true || body?.direction === 'outgoing')) {
      const pauseMins = getAdvancedOptionsFromSettings(store.settings).humanTakeoverPauseMinutes;
      if (pauseMins > 0) {
        const normKey = normalizeCustomerKey(senderKey);
        const existing = store.customers[normKey];
        const existingClean = existing
          ? cleanCustomerNameAndPhone(existing.displayName, existing.phone, existing.whatsappProfileName)
          : null;
        store.customers[normKey] = {
          ...existing,
          key: normKey,
          displayName:
            existingClean && !existingClean.nameIsPlaceholder
              ? existingClean.displayName
              : notificationDisplayName.slice(0, 80),
          whatsappProfileName: notificationProfileName || existingClean?.whatsappProfileName || '',
          platform: existing?.platform || platform,
          phone: notificationPhone || existingClean?.phone || '',
          address: existing?.address || '',
          firstSeenAt: existing?.firstSeenAt || new Date().toISOString(),
          lastSeenAt: new Date().toISOString(),
          totalMessages: existing?.totalMessages || 0,
          messages: existing?.messages || [],
          aiPausedUntil: pauseDurationMinutesToUntil(pauseMins),
        };
        saveStore();
      }
      res.status(200).json({
        skipped: true,
        reason: 'Human takeover pause activated.',
        reply: '',
        replies: [],
      });
      return;
    }

    // Hard system-event, emoji-reaction, missed-call, and self-echo shield (BEFORE memory, AI, or order creation!)
    if (!isTestPing) {
      const sysEvent = classifyNonReplyableSystemEvent(message);
      if (sysEvent) {
        logSkippedNotification({
          platform,
          senderName: notificationDisplayName,
          customerMessage: message,
          intent: `স্কিপড: ${sysEvent.reason}`,
        });
        if (format === 'text') {
          res.type('text/plain').send('');
          return;
        }
        res.status(200).json({
          skipped: true,
          reason: sysEvent.reason,
          reply: '',
          replies: [],
        });
        return;
      }
      if (isRecentOutgoingBotEcho(senderKey, message)) {
        logSkippedNotification({
          platform,
          senderName: notificationDisplayName,
          customerMessage: message,
          intent: 'স্কিপড: নিজস্ব রিপ্লাই ইকো',
        });
        if (format === 'text') {
          res.type('text/plain').send('');
          return;
        }
        res.status(200).json({
          skipped: true,
          reason: 'Outgoing bot reply echo ignored.',
          reply: '',
          replies: [],
        });
        return;
      }
    }

    if (!isTestPing) {
      const pauseState = isCustomerAiPaused(senderKey, notificationDisplayName, notificationPhone);
      if (pauseState.paused) {
        appendCustomerOnlyMessage(senderKey, message, {
          displayName: senderName,
          profileName: notificationProfileName,
          phone: notificationPhone || undefined,
          platform,
        });
        appendLog({
          id: `log-${crypto.randomUUID().slice(0, 8)}`,
          timestamp: new Date().toISOString(),
          platform,
          source: 'phone_notification',
          senderName: notificationDisplayName,
          customerMessage: message,
          replyMessage: '',
          matchedProductId: null,
          matchedProductName: null,
          intent: 'হিউম্যান চ্যাট চালু (AI বিরতি)',
          latencyMs: 0,
          status: 'logged',
        });
        res.status(200).json({
          skipped: true,
          reason: 'AI paused for this customer (human takeover active).',
          reply: '',
          replies: [],
        });
        return;
      }

      const lastSameMsg = recentNotificationHashes.get(dedupKey);
      if (lastSameMsg && now - lastSameMsg < 3_000) {
        logSkippedNotification({
          platform,
          senderName: notificationDisplayName,
          customerMessage: message,
          intent: 'স্কিপড: একই মেসেজ (ডুপ্লিকেট)',
        });
        res.status(200).json({ skipped: true, reason: 'Duplicate notification ignored.', reply: '', replies: [] });
        return;
      }

      if (recentNotificationHashes.size > 500) recentNotificationHashes.clear();
      if (senderLastReplyAt.size > 500) senderLastReplyAt.clear();
    }

    const mediaBase64 = typeof body?.mediaBase64 === 'string' ? body.mediaBase64.trim() : '';
    const mediaMimeType = typeof body?.mediaMimeType === 'string' ? body.mediaMimeType.trim() : '';

    // Smart Burst Coalescing (3.2s): merge rapid consecutive text messages from the same sender into ONE coherent AI turn!
    let effectiveMessage = message;
    if (!isTestPing && !mediaBase64) {
      const mergedResult = await new Promise<{ mergedMessage: string | null }>((resolve) => {
        const existingBurst = pendingNotificationBursts.get(senderKey);
        if (existingBurst) {
          clearTimeout(existingBurst.timer);
          // Supersede previous waiting HTTP request cleanly so only the final burst request sends ONE reply
          existingBurst.resolveLatest({ mergedMessage: null });
          const nextSeq = existingBurst.seq + 1;
          const nextMessages = existingBurst.messages[existingBurst.messages.length - 1] === message
            ? existingBurst.messages
            : [...existingBurst.messages, message].slice(-6);
          const timer = setTimeout(() => {
            const cur = pendingNotificationBursts.get(senderKey);
            if (cur && cur.seq === nextSeq) {
              pendingNotificationBursts.delete(senderKey);
              resolve({ mergedMessage: cur.messages.join('\n') });
            }
          }, NOTIFICATION_BURST_DEBOUNCE_MS);
          pendingNotificationBursts.set(senderKey, {
            messages: nextMessages,
            timer,
            resolveLatest: resolve,
            seq: nextSeq,
          });
        } else {
          const seq = 1;
          const timer = setTimeout(() => {
            const cur = pendingNotificationBursts.get(senderKey);
            if (cur && cur.seq === seq) {
              pendingNotificationBursts.delete(senderKey);
              resolve({ mergedMessage: cur.messages.join('\n') });
            }
          }, NOTIFICATION_BURST_DEBOUNCE_MS);
          pendingNotificationBursts.set(senderKey, {
            messages: [message],
            timer,
            resolveLatest: resolve,
            seq,
          });
        }
      });

      if (mergedResult.mergedMessage === null) {
        logSkippedNotification({
          platform,
          senderName: notificationDisplayName,
          customerMessage: message,
          intent: 'একত্রে মার্জ করা হয়েছে',
        });
        if (format === 'text') {
          res.type('text/plain').send('');
          return;
        }
        res.status(200).json({
          skipped: true,
          reason: 'Burst message merged into the next combined reply.',
          reply: '',
          replies: [],
        });
        return;
      }

      effectiveMessage = mergedResult.mergedMessage;

      // Apply sender cooldown AFTER coalescing so rapid bursts get ONE complete answer instead of getting dropped
      const cooldownMs = Math.max(0, store.phoneBridge.cooldownSeconds) * 1000;
      const lastReplyTime = senderLastReplyAt.get(senderKey);
      if (cooldownMs > 0 && lastReplyTime && Date.now() - lastReplyTime < cooldownMs) {
        logSkippedNotification({
          platform,
          senderName: notificationDisplayName,
          customerMessage: effectiveMessage,
          intent: `স্কিপড: কুলডাউন চালু (${store.phoneBridge.cooldownSeconds}s)`,
        });
        if (format === 'text') {
          res.type('text/plain').send('');
          return;
        }
        res.status(200).json({
          skipped: true,
          reason: `Sender cooldown active (${store.phoneBridge.cooldownSeconds}s).`,
          reply: '',
          replies: [],
        });
        return;
      }
    }

    const lowerMsg = effectiveMessage.toLowerCase();
    const detectedMediaType: 'text' | 'image' | 'voice' | 'video' =
      mediaMimeType.startsWith('image/') ||
      body?.mediaType === 'image' ||
      /📷|photo|image|sent a photo|একটি ছবি|ছবি পাঠিয়েছেন/.test(lowerMsg)
        ? 'image'
        : mediaMimeType.startsWith('audio/') ||
            body?.mediaType === 'voice' ||
            /🎤|voice message|audio message|ভয়েস মেসেজ|sent a voice/.test(lowerMsg)
          ? 'voice'
          : body?.mediaType === 'video' || /🎥|sent a video|ভিডিও/.test(lowerMsg)
            ? 'video'
            : 'text';

    const startedAt = Date.now();
    try {
      // Serialize concurrent replies per sender so 2 quick messages NEVER race and send contradicting double replies
      const prevLock = inFlightSenderLocks.get(senderKey) || Promise.resolve();
      const workPromise = prevLock
        .catch(() => undefined)
        .then(() =>
          generateProductReply(effectiveMessage, platform, senderName, {
            conversationKey: senderKey,
            source: 'phone_notification',
            recordMemory: !isTestPing,
            autoCreateOrder: !isTestPing,
            mediaBase64: mediaBase64 || undefined,
            mediaMimeType: mediaMimeType || undefined,
            mediaType: detectedMediaType,
            phone: notificationPhone || undefined,
            profileName: notificationProfileName,
          })
        );
      inFlightSenderLocks.set(senderKey, workPromise.finally(() => {
        if (inFlightSenderLocks.get(senderKey) === workPromise) {
          inFlightSenderLocks.delete(senderKey);
        }
      }));
      const generated = await workPromise;
      if (!generated.reply || !generated.reply.trim()) {
        logSkippedNotification({
          platform,
          senderName: notificationDisplayName,
          customerMessage: effectiveMessage,
          intent: generated.intent || 'স্কিপড',
        });
        if (format === 'text') {
          res.type('text/plain').send('');
          return;
        }
        res.status(200).json({
          skipped: true,
          reason: generated.intent || 'Skipped non-replyable event.',
          reply: '',
          replies: [],
        });
        return;
      }
      if (!isTestPing) {
        const doneAt = Date.now();
        recentNotificationHashes.set(dedupKey, doneAt);
        senderLastReplyAt.set(senderKey, doneAt);
        recordOutgoingBotReplyFingerprint(senderKey, generated.reply);
      }
      appendLog({
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        timestamp: new Date().toISOString(),
        platform,
        source: 'phone_notification',
        senderName,
        customerMessage: effectiveMessage,
        replyMessage: generated.reply,
        matchedProductId: generated.matchedProductId,
        matchedProductName: generated.matchedProductName,
        intent: generated.intent,
        latencyMs: Date.now() - startedAt,
        status: 'sent',
      });

      if (format === 'text') {
        res.type('text/plain; charset=utf-8').send(generated.reply);
        return;
      }

      res.json({
        reply: generated.reply,
        matchedProductName: generated.matchedProductName,
        replyImages: generated.replyImages || [],
        intent: generated.intent,
        createdOrderCode: generated.createdOrder?.orderCode ?? null,
        escalationCategory: generated.escalationCategory ?? 'none',
        replies: [{ message: generated.reply }],
      });
    } catch (err) {
      console.error('Notification webhook error:', err);
      const { status, message: errMsg } = formatGeminiError(err);
      res.status(status).json({ error: errMsg });
    }
  });

  // Product Catalog CRUD
  app.post('/api/products', (req: Request, res: Response) => {
    const b = req.body ?? {};
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    const price = Number(b.price);
    const stock = Number(b.stock ?? 0);

    if (!name || Number.isNaN(price) || price < 0) {
      res.status(400).json({ error: 'প্রোডাক্টের নাম এবং সঠিক মূল্য প্রদান করুন।' });
      return;
    }

    const imgFields = sanitizeProductImageFields(b as Record<string, unknown>);
    const newProduct: Product = {
      id: `prod-${crypto.randomUUID().slice(0, 8)}`,
      name: name.slice(0, 120),
      sku: String(b.sku || `SKU-${Math.floor(1000 + Math.random() * 9000)}`).trim().slice(0, 40),
      category: String(b.category || 'সাধারণ').trim().slice(0, 60),
      price: Math.round(price),
      stock: Math.max(0, Math.round(Number.isNaN(stock) ? 0 : stock)),
      inStock: b.inStock !== undefined ? Boolean(b.inStock) : stock > 0,
      shortDescription: String(b.shortDescription || '').trim().slice(0, 500),
      variants: String(b.variants || '').trim().slice(0, 200),
      ...imgFields,
    };

    store.products.unshift(newProduct);
    appendAuditLog({
      area: 'products',
      action: 'create',
      req,
      summary: `নতুন পণ্য যোগ: ${newProduct.name}`,
      afterSummary: `দাম ৳${newProduct.price}, স্টক ${newProduct.stock}`,
    });
    saveStore();
    res.status(201).json(newProduct);
  });

  app.put('/api/products/:id', (req: Request, res: Response) => {
    const idx = store.products.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'প্রোডাক্ট পাওয়া যায়নি।' });
      return;
    }

    const existing = store.products[idx];
    const b = req.body ?? {};
    const price = b.price !== undefined ? Number(b.price) : existing.price;
    const stock = b.stock !== undefined ? Number(b.stock) : existing.stock;

    if (Number.isNaN(price) || price < 0) {
      res.status(400).json({ error: 'সঠিক মূল্য প্রদান করুন।' });
      return;
    }

    const imgFields = sanitizeProductImageFields(b as Record<string, unknown>, existing);
    const updated: Product = {
      ...existing,
      name: typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 120) : existing.name,
      sku: typeof b.sku === 'string' ? b.sku.trim().slice(0, 40) : existing.sku,
      category: typeof b.category === 'string' ? b.category.trim().slice(0, 60) : existing.category,
      price: Math.round(price),
      stock: Math.max(0, Math.round(Number.isNaN(stock) ? existing.stock : stock)),
      inStock: b.inStock !== undefined ? Boolean(b.inStock) : existing.inStock,
      shortDescription:
        typeof b.shortDescription === 'string'
          ? b.shortDescription.trim().slice(0, 500)
          : existing.shortDescription,
      variants: typeof b.variants === 'string' ? b.variants.trim().slice(0, 200) : existing.variants,
      ...imgFields,
    };

    store.products[idx] = updated;
    if (
      existing.name !== updated.name &&
      store.wholesaleConfig &&
      Array.isArray(store.wholesaleConfig.items)
    ) {
      let wsSynced = 0;
      const nextItems = store.wholesaleConfig.items.map((item) => {
        if (item.productId === updated.id && item.productName !== updated.name) {
          wsSynced++;
          return { ...item, productName: updated.name };
        }
        return item;
      });
      if (wsSynced > 0) {
        store.wholesaleConfig = {
          ...store.wholesaleConfig,
          items: nextItems,
          updatedAt: new Date().toISOString(),
        };
      }
    }
    if (
      existing.price !== updated.price ||
      existing.stock !== updated.stock ||
      existing.inStock !== updated.inStock ||
      existing.name !== updated.name
    ) {
      appendAuditLog({
        area: 'products',
        action: 'update',
        req,
        summary: `পণ্য আপডেট: ${updated.name}`,
        beforeSummary: `নাম: ${existing.name}, দাম ৳${existing.price}, স্টক ${existing.stock}${existing.inStock ? ' (ইন স্টক)' : ' (আউট)'}`,
        afterSummary: `নাম: ${updated.name}, দাম ৳${updated.price}, স্টক ${updated.stock}${updated.inStock ? ' (ইন স্টক)' : ' (আউট)'}`,
      });
    }
    saveStore();
    res.json(updated);
  });

  app.delete('/api/products/:id', (req: Request, res: Response) => {
    const targetId = String(req.params.id || '').trim();
    const targetProd = store.products.find((p) => p.id === targetId);
    const before = store.products.length;
    store.products = store.products.filter((p) => p.id !== targetId);
    if (store.products.length === before) {
      res.status(404).json({ error: 'প্রোডাক্ট পাওয়া যায়নি।' });
      return;
    }
    store.deletedProductIds = Array.from(
      new Set([...(store.deletedProductIds || []), targetId])
    ).slice(-500);
    appendAuditLog({
      area: 'products',
      action: 'delete',
      req,
      summary: `পণ্য মুছে ফেলা: ${targetProd?.name || targetId}`,
      beforeSummary: targetProd ? `দাম ৳${targetProd.price}, স্টক ${targetProd.stock}` : undefined,
    });
    saveStore();
    res.json({ ok: true });
  });

  // Bulk delete products
  app.post('/api/products/bulk-delete', (req: Request, res: Response) => {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const idSet = new Set(rawIds.map((id: unknown) => String(id || '').trim()).filter(Boolean));
    if (idSet.size === 0) {
      res.status(400).json({ error: 'মুছতে অন্তত একটি প্রোডাক্ট সিলেক্ট করুন।' });
      return;
    }
    const deletedProds = store.products.filter((p) => idSet.has(p.id));
    const deletedIds = deletedProds.map((p) => p.id);
    store.products = store.products.filter((p) => !idSet.has(p.id));
    store.deletedProductIds = Array.from(
      new Set([...(store.deletedProductIds || []), ...deletedIds])
    ).slice(-500);
    appendAuditLog({
      area: 'products',
      action: 'bulk_delete',
      req,
      summary: `একসাথে ${deletedIds.length}টি পণ্য মুছে ফেলা হয়েছে`,
      beforeSummary: deletedProds.slice(0, 8).map((p) => p.name).join(', '),
    });
    saveStore();
    res.json({ ok: true, deletedIds, deletedCount: deletedIds.length, products: store.products });
  });

  // Bulk update products (category, stock status, free delivery, price & stock adjustments)
  app.post('/api/products/bulk-update', (req: Request, res: Response) => {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const idSet = new Set(rawIds.map((id: unknown) => String(id || '').trim()).filter(Boolean));
    if (idSet.size === 0) {
      res.status(400).json({ error: 'আপডেট করতে অন্তত একটি প্রোডাক্ট সিলেক্ট করুন।' });
      return;
    }
    const nextCategory =
      typeof req.body?.category === 'string' && req.body.category.trim()
        ? req.body.category.trim().slice(0, 60)
        : null;
    const nextInStock = typeof req.body?.inStock === 'boolean' ? req.body.inStock : null;
    const nextFreeDelivery = typeof req.body?.freeDelivery === 'boolean' ? req.body.freeDelivery : null;

    const priceAdjustMode =
      req.body?.priceAdjustMode === 'percent' ||
      req.body?.priceAdjustMode === 'fixed' ||
      req.body?.priceAdjustMode === 'set'
        ? (req.body.priceAdjustMode as 'percent' | 'fixed' | 'set')
        : null;
    const priceAdjustValue =
      priceAdjustMode !== null && Number.isFinite(Number(req.body?.priceAdjustValue))
        ? Number(req.body.priceAdjustValue)
        : null;

    const stockAdjustMode =
      req.body?.stockAdjustMode === 'add' ||
      req.body?.stockAdjustMode === 'subtract' ||
      req.body?.stockAdjustMode === 'set'
        ? (req.body.stockAdjustMode as 'add' | 'subtract' | 'set')
        : null;
    const stockAdjustValue =
      stockAdjustMode !== null && Number.isFinite(Number(req.body?.stockAdjustValue))
        ? Number(req.body.stockAdjustValue)
        : null;

    if (
      nextCategory === null &&
      nextInStock === null &&
      nextFreeDelivery === null &&
      (priceAdjustMode === null || priceAdjustValue === null) &&
      (stockAdjustMode === null || stockAdjustValue === null)
    ) {
      res.status(400).json({ error: 'পরিবর্তনের জন্য কোনো অপশন নির্বাচন করা হয়নি।' });
      return;
    }

    let updatedCount = 0;
    store.products = store.products.map((p) => {
      if (!idSet.has(p.id)) return p;
      updatedCount += 1;
      let nextVariants = p.variants || '';
      if (nextFreeDelivery !== null) {
        const parts = nextVariants
          .split('|')
          .map((s) => s.trim())
          .filter((s) => s && !/^(ফ্রি\s*ডেলিভারি|ডেলিভারি\s*ফ্রি|free\s*delivery)$/i.test(s));
        if (nextFreeDelivery) {
          parts.unshift('ফ্রি ডেলিভারি');
        }
        nextVariants = parts.join(' | ').slice(0, 200);
      }

      let nextPrice = p.price;
      if (priceAdjustMode !== null && priceAdjustValue !== null) {
        if (priceAdjustMode === 'set') {
          nextPrice = Math.max(0, Math.round(priceAdjustValue));
        } else if (priceAdjustMode === 'fixed') {
          nextPrice = Math.max(0, Math.round(p.price + priceAdjustValue));
        } else if (priceAdjustMode === 'percent') {
          nextPrice = Math.max(0, Math.round(p.price * (1 + priceAdjustValue / 100)));
        }
      }

      let nextStock = p.stock;
      let resolvedInStock = nextInStock !== null ? nextInStock : p.inStock;
      if (stockAdjustMode !== null && stockAdjustValue !== null) {
        if (stockAdjustMode === 'set') {
          nextStock = Math.max(0, Math.round(stockAdjustValue));
        } else if (stockAdjustMode === 'add') {
          nextStock = Math.max(0, Math.round(p.stock + Math.abs(stockAdjustValue)));
        } else if (stockAdjustMode === 'subtract') {
          nextStock = Math.max(0, Math.round(p.stock - Math.abs(stockAdjustValue)));
        }
        if (nextInStock === null) {
          resolvedInStock = nextStock > 0;
        }
      } else if (nextInStock === true && p.stock <= 0) {
        nextStock = 5;
      }

      return {
        ...p,
        category: nextCategory !== null ? nextCategory : p.category,
        inStock: resolvedInStock,
        stock: nextStock,
        price: nextPrice,
        variants: nextVariants,
      };
    });
    appendAuditLog({
      area: 'products',
      action: 'bulk_update',
      req,
      summary: `বাল্ক আপডেট: ${updatedCount}টি পণ্য`,
    });
    saveStore();
    res.json({ ok: true, updatedCount, products: store.products });
  });

  // Settings update
  app.put('/api/settings', (req: Request, res: Response) => {
    const b = req.body ?? {};
    const prevPolicySnapshot = {
      knowledgeParagraph: store.settings.knowledgeParagraph || '',
      fallbackInstruction: store.settings.fallbackInstruction,
      replyTone: store.settings.replyTone,
      deliveryInsideDhaka: store.settings.deliveryInsideDhaka,
      deliveryOutsideDhaka: store.settings.deliveryOutsideDhaka,
      deliveryTime: store.settings.deliveryTime,
      paymentMethods: store.settings.paymentMethods,
    };
    const validTones: StoreSettings['replyTone'][] = ['friendly', 'formal', 'concise'];
    const tone: StoreSettings['replyTone'] = validTones.includes(b.replyTone)
      ? b.replyTone
      : store.settings.replyTone;

    store.settings = {
      shopName:
        typeof b.shopName === 'string' && b.shopName.trim()
          ? b.shopName.trim().slice(0, 80)
          : store.settings.shopName,
      deliveryInsideDhaka: Math.max(
        0,
        Math.round(Number(b.deliveryInsideDhaka ?? store.settings.deliveryInsideDhaka))
      ),
      deliveryOutsideDhaka: Math.max(
        0,
        Math.round(Number(b.deliveryOutsideDhaka ?? store.settings.deliveryOutsideDhaka))
      ),
      deliveryTime:
        typeof b.deliveryTime === 'string'
          ? b.deliveryTime.trim().slice(0, 140)
          : store.settings.deliveryTime,
      paymentMethods:
        typeof b.paymentMethods === 'string'
          ? b.paymentMethods.trim().slice(0, 160)
          : store.settings.paymentMethods,
      orderPhone:
        typeof b.orderPhone === 'string'
          ? normalizePhoneField(b.orderPhone)
          : store.settings.orderPhone,
      replyTone: tone,
      fallbackInstruction:
        typeof b.fallbackInstruction === 'string'
          ? b.fallbackInstruction.trim().slice(0, 1200)
          : store.settings.fallbackInstruction,
      knowledgeParagraph:
        typeof b.knowledgeParagraph === 'string'
          ? b.knowledgeParagraph.trim().slice(0, 16000)
          : store.settings.knowledgeParagraph || '',
      autoReplyEnabled:
        b.autoReplyEnabled !== undefined
          ? Boolean(b.autoReplyEnabled)
          : store.settings.autoReplyEnabled,
      zeroTokenEnabled:
        b.zeroTokenEnabled !== undefined
          ? Boolean(b.zeroTokenEnabled)
          : store.settings.zeroTokenEnabled !== false,
      quickReplies: Array.isArray(b.quickReplies)
        ? (b.quickReplies as QuickReplyRule[])
            .slice(0, 80)
            .map((r) => ({
              id: typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 40) : `qr-${crypto.randomUUID().slice(0, 6)}`,
              keywords: String(r.keywords || '').trim().slice(0, 200),
              reply: String(r.reply || '').trim().slice(0, 800),
              enabled: r.enabled !== false,
            }))
            .filter((r) => r.keywords && r.reply)
        : store.settings.quickReplies || [],
      preferredAiOrder: Array.isArray(b.preferredAiOrder)
        ? (b.preferredAiOrder as AiProviderId[]).filter((p) =>
            ['gemini', 'openrouter', 'groq', 'openai', 'deepseek'].includes(p)
          )
        : store.settings.preferredAiOrder || ['gemini', 'openrouter', 'groq', 'openai', 'deepseek'],
      updatedAt: new Date().toISOString(),
    };

    // Policy/instructions are ALWAYS read fresh on every reply — NEVER wipe active customer chat memory on save!
    const policyChanged =
      prevPolicySnapshot.knowledgeParagraph !== (store.settings.knowledgeParagraph || '') ||
      prevPolicySnapshot.fallbackInstruction !== store.settings.fallbackInstruction ||
      prevPolicySnapshot.replyTone !== store.settings.replyTone ||
      prevPolicySnapshot.deliveryInsideDhaka !== store.settings.deliveryInsideDhaka ||
      prevPolicySnapshot.deliveryOutsideDhaka !== store.settings.deliveryOutsideDhaka ||
      prevPolicySnapshot.deliveryTime !== store.settings.deliveryTime ||
      prevPolicySnapshot.paymentMethods !== store.settings.paymentMethods;

    if (policyChanged) {
      const changedParts: string[] = [];
      if (prevPolicySnapshot.deliveryInsideDhaka !== store.settings.deliveryInsideDhaka) {
        changedParts.push(`ঢাকা চার্জ ৳${prevPolicySnapshot.deliveryInsideDhaka}→৳${store.settings.deliveryInsideDhaka}`);
      }
      if (prevPolicySnapshot.deliveryOutsideDhaka !== store.settings.deliveryOutsideDhaka) {
        changedParts.push(`বাইরে চার্জ ৳${prevPolicySnapshot.deliveryOutsideDhaka}→৳${store.settings.deliveryOutsideDhaka}`);
      }
      if (prevPolicySnapshot.knowledgeParagraph !== (store.settings.knowledgeParagraph || '')) {
        changedParts.push(
          `AI নির্দেশনা আপডেট (${prevPolicySnapshot.knowledgeParagraph.length}→${(store.settings.knowledgeParagraph || '').length} অক্ষর)`
        );
      }
      if (prevPolicySnapshot.fallbackInstruction !== store.settings.fallbackInstruction) {
        changedParts.push('ফলব্যাক নির্দেশনা আপডেট');
      }
      if (prevPolicySnapshot.replyTone !== store.settings.replyTone) {
        changedParts.push(`টোন ${prevPolicySnapshot.replyTone}→${store.settings.replyTone}`);
      }
      appendAuditLog({
        area: 'settings',
        action: 'update',
        req,
        summary: changedParts.length ? `সেটিংস আপডেট: ${changedParts.join(', ')}` : 'দোকান সেটিংস ও নীতিমালা আপডেট',
      });
    }

    saveStore();
    res.json({ ...store.settings, policyUpdated: policyChanged, memoryReset: false });
  });

  // Explicit AI conversation memory reset (only runs when user explicitly clicks reset button)
  app.post('/api/ai/reset-memory', (_req: Request, res: Response) => {
    conversationMemory.clear();
    res.json({ ok: true, clearedAt: new Date().toISOString() });
  });

  // Live AI model health & auto-failover status
  app.get('/api/ai/health', (_req: Request, res: Response) => {
    res.json({
      aiProviders: getAiProvidersStatus(),
      replyStats: store.replyStats,
      checkedAt: new Date().toISOString(),
    });
  });

  // Clear temporary cooldowns so primary model can be tested immediately
  app.post('/api/ai/clear-cooldowns', (_req: Request, res: Response) => {
    clearAiHealthCooldowns();
    res.json({
      ok: true,
      aiProviders: getAiProvidersStatus(),
      clearedAt: new Date().toISOString(),
    });
  });

  // Return complete editable Bengali AI instructions template (does NOT overwrite saved settings!)
  app.get('/api/settings/default-instructions', (_req: Request, res: Response) => {
    res.json({
      instructions: DEFAULT_FULL_AI_BEHAVIOR_INSTRUCTIONS,
      shopName: store.settings.shopName,
    });
  });

  // Save/apply free-form delivery policy paragraph (parses rates/tiers/thresholds + saves raw paragraph verbatim for AI & zero-token replies)
  app.post('/api/ai/apply-delivery-policy', (req: Request, res: Response) => {
    if (typeof req.body?.text !== 'string') {
      res.status(400).json({ error: 'ডেলিভারি পলিসি টেক্সট পাঠাতে হবে।' });
      return;
    }
    const cleanText = req.body.text.trim().slice(0, 4000);
    const parsed = parseFreeformDeliveryPolicy(cleanText);

    if (parsed.insideDhaka !== null) {
      store.settings.deliveryInsideDhaka = parsed.insideDhaka;
    }
    if (parsed.outsideDhaka !== null) {
      store.settings.deliveryOutsideDhaka = parsed.outsideDhaka;
    }
    if (parsed.deliveryTime) {
      store.settings.deliveryTime = parsed.deliveryTime.slice(0, 140);
    }

    let nextParagraph = upsertDeliveryPolicyParagraph(
      store.settings.knowledgeParagraph || '',
      cleanText
    );
    if (
      parsed.tiers.length > 0 ||
      parsed.freeMinWeightKg !== null ||
      parsed.freeMinAmount !== null
    ) {
      nextParagraph = upsertDeliveryPolicyInParagraph(nextParagraph, {
        tiers: parsed.tiers,
        freeMinWeightKg: parsed.freeMinWeightKg,
        freeMinAmount: parsed.freeMinAmount,
      });
    } else if (!cleanText) {
      nextParagraph = upsertDeliveryPolicyInParagraph(nextParagraph, {
        tiers: [],
        freeMinWeightKg: null,
        freeMinAmount: null,
      });
    }

    store.settings.knowledgeParagraph = nextParagraph.slice(0, 16000);
    store.settings.updatedAt = new Date().toISOString();
    saveStore();

    res.json({ ok: true, settings: store.settings, parsed });
  });

  // Save custom delivery charge & free-delivery product reply templates
  app.post('/api/ai/apply-delivery-reply-templates', (req: Request, res: Response) => {
    const standardReply =
      typeof req.body?.standardReply === 'string' ? req.body.standardReply.trim().slice(0, 700) : '';
    const freeProductReply =
      typeof req.body?.freeProductReply === 'string'
        ? req.body.freeProductReply.trim().slice(0, 700)
        : '';

    const nextParagraph = upsertDeliveryReplyTemplates(store.settings.knowledgeParagraph || '', {
      standardReply,
      freeProductReply,
    });
    store.settings.knowledgeParagraph = nextParagraph.slice(0, 16000);
    store.settings.updatedAt = new Date().toISOString();
    saveStore();

    res.json({ ok: true, settings: store.settings });
  });

  // Save/apply advanced automation options (discount/wholesale escalation replies + human takeover pause duration)
  app.post('/api/ai/apply-advanced-options', (req: Request, res: Response) => {
    const b = req.body ?? {};
    const nextParagraph = upsertAdvancedAutomationOptions(store.settings.knowledgeParagraph || '', {
      discountEscalationEnabled:
        b.discountEscalationEnabled !== undefined ? Boolean(b.discountEscalationEnabled) : undefined,
      discountReplyText: typeof b.discountReplyText === 'string' ? b.discountReplyText : undefined,
      wholesaleReplyText: typeof b.wholesaleReplyText === 'string' ? b.wholesaleReplyText : undefined,
      humanTakeoverPauseMinutes:
        b.humanTakeoverPauseMinutes !== undefined ? b.humanTakeoverPauseMinutes : undefined,
      autoUpdateCustomerNameFromChat:
        b.autoUpdateCustomerNameFromChat !== undefined
          ? Boolean(b.autoUpdateCustomerNameFromChat)
          : undefined,
      moqRuleEnabled: b.moqRuleEnabled !== undefined ? Boolean(b.moqRuleEnabled) : undefined,
      moqDefaultMinKg: b.moqDefaultMinKg !== undefined ? Number(b.moqDefaultMinKg) : undefined,
      moqMixedThresholdKg:
        b.moqMixedThresholdKg !== undefined ? Number(b.moqMixedThresholdKg) : undefined,
      moqFreeAfterItemCount:
        b.moqFreeAfterItemCount !== undefined ? Number(b.moqFreeAfterItemCount) : undefined,
    });
    store.settings.knowledgeParagraph = nextParagraph.slice(0, 16000);
    store.settings.updatedAt = new Date().toISOString();
    saveStore();
    const options = parseAdvancedAutomationOptions(store.settings.knowledgeParagraph);
    res.json({ ok: true, settings: store.settings, options });
  });

  // Wholesale / Paikari Catalog & Point-Delivery Courier Config
  app.get('/api/wholesale', (_req: Request, res: Response) => {
    res.json(normalizeWholesaleConfig(store.wholesaleConfig));
  });

  app.put('/api/wholesale', (req: Request, res: Response) => {
    const prevWs = normalizeWholesaleConfig(store.wholesaleConfig);
    const normalized = normalizeWholesaleConfig(req.body);
    normalized.updatedAt = new Date().toISOString();
    const prevMap = new Map(prevWs.items.map((it) => [it.productId, it]));
    const changedItems: string[] = [];
    for (const nextIt of normalized.items) {
      const oldIt = prevMap.get(nextIt.productId);
      const name = nextIt.productName || nextIt.productId;
      if (!oldIt) {
        changedItems.push(`${name}: নতুন যোগ (৳${nextIt.wholesalePrice})`);
      } else if (
        oldIt.wholesalePrice !== nextIt.wholesalePrice ||
        oldIt.enabled !== nextIt.enabled ||
        oldIt.costPrice !== nextIt.costPrice ||
        (oldIt.packs || []).length !== (nextIt.packs || []).length
      ) {
        changedItems.push(`${name}: ৳${oldIt.wholesalePrice}→৳${nextIt.wholesalePrice}`);
      }
    }
    store.wholesaleConfig = normalized;
    const auditEntry = appendAuditLog({
      area: 'wholesale',
      action: 'update',
      req,
      summary:
        changedItems.length > 0
          ? `পাইকারি দাম/তালিকা আপডেট (${changedItems.length}টি পরিবর্তন)`
          : 'পাইকারি সেটিংস সংরক্ষণ',
      beforeSummary: `মোট পণ্য: ${prevWs.items.length}টি`,
      afterSummary: changedItems.length > 0 ? changedItems.slice(0, 8).join(', ') : `মোট পণ্য: ${normalized.items.length}টি`,
    });
    saveStore();
    res.json({ ok: true, wholesaleConfig: store.wholesaleConfig, auditEntry });
  });

  // Private Profit & Loss (Owner / Admin only)
  app.get('/api/finance', (_req: Request, res: Response) => {
    res.json(normalizeProfitLossConfig(store.financeConfig));
  });

  app.put('/api/finance', (req: Request, res: Response) => {
    const prevFin = normalizeProfitLossConfig(store.financeConfig);
    const normalized = normalizeProfitLossConfig(req.body);
    normalized.updatedAt = new Date().toISOString();
    store.financeConfig = normalized;
    const prevDaily = Object.keys(prevFin.dailyEntries || {}).length;
    const nextDaily = Object.keys(normalized.dailyEntries || {}).length;
    const prevOv = Object.keys(prevFin.orderOverrides || {}).length;
    const nextOv = Object.keys(normalized.orderOverrides || {}).length;
    const prevCost = Object.keys(prevFin.productCostOverrides || {}).length;
    const nextCost = Object.keys(normalized.productCostOverrides || {}).length;
    const auditEntry = appendAuditLog({
      area: 'finance',
      action: 'update',
      req,
      summary: 'লাভ-ক্ষতি হিসাব ও কুরিয়ার নিয়ম আপডেট',
      beforeSummary: `দৈনিক এন্ট্রি ${prevDaily}, অর্ডার ওভাররাইড ${prevOv}, খরচ রেট ${prevCost}`,
      afterSummary: `দৈনিক এন্ট্রি ${nextDaily}, অর্ডার ওভাররাইড ${nextOv}, খরচ রেট ${nextCost}`,
    });
    saveStore();
    res.json({ ok: true, financeConfig: store.financeConfig, auditEntry });
  });

  app.get('/api/audit-logs', (req: Request, res: Response) => {
    const authed = req as AuthedRequest;
    const role: UserRole = authed.authRole || 'owner';
    if (ROLE_RANK[role] < ROLE_RANK.admin) {
      res.status(403).json({ error: 'পরিবর্তন লগ দেখার অনুমতি নেই।' });
      return;
    }
    res.json({
      auditLogs: Array.isArray(store.auditLogs) ? store.auditLogs.slice(0, MAX_AUDIT_LOGS) : [],
    });
  });

  // Simple Inventory, Suppliers, Purchases, Payments & Return Inspection API
  app.get('/api/inventory', (_req: Request, res: Response) => {
    res.json(normalizeInventoryConfig(store.inventoryConfig));
  });

  app.post('/api/inventory/suppliers', (req: Request, res: Response) => {
    const b = req.body ?? {};
    const name = String(b.name || '').trim().slice(0, 100);
    if (!name) {
      res.status(400).json({ error: 'সাপ্লায়ারের নাম দিন।' });
      return;
    }
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    const nowIso = new Date().toISOString();
    const existingId = String(b.id || '').trim();
    const existingIdx = existingId ? inv.suppliers.findIndex((s) => s.id === existingId) : -1;
    const phone = String(b.phone || '').trim().slice(0, 30);
    const address = String(b.address || '').trim().slice(0, 200);
    const note = String(b.note || '').trim().slice(0, 250);
    if (existingIdx >= 0) {
      inv.suppliers[existingIdx] = {
        ...inv.suppliers[existingIdx],
        name,
        phone,
        address,
        note,
      };
    } else {
      inv.suppliers.unshift({
        id: `sup-${crypto.randomUUID().slice(0, 8)}`,
        name,
        phone,
        address,
        note,
        createdAt: nowIso,
      });
      inv.suppliers = inv.suppliers.slice(0, MAX_INVENTORY_SUPPLIERS);
    }
    inv.updatedAt = nowIso;
    store.inventoryConfig = inv;
    appendAuditLog({
      area: 'inventory',
      action: existingIdx >= 0 ? 'supplier_update' : 'supplier_add',
      req,
      summary: existingIdx >= 0 ? `সাপ্লায়ার আপডেট: ${name}` : `নতুন সাপ্লায়ার যুক্ত: ${name}`,
      afterSummary: `${name}${phone ? ` (${phone})` : ''}`,
    });
    saveStore();
    res.json({ ok: true, inventoryConfig: inv });
  });

  app.delete('/api/inventory/suppliers/:id', (req: Request, res: Response) => {
    const targetId = String(req.params.id || '').trim();
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    const target = inv.suppliers.find((s) => s.id === targetId);
    inv.suppliers = inv.suppliers.filter((s) => s.id !== targetId);
    inv.updatedAt = new Date().toISOString();
    store.inventoryConfig = inv;
    if (target) {
      appendAuditLog({
        area: 'inventory',
        action: 'supplier_delete',
        req,
        summary: `সাপ্লায়ার মুছে ফেলা হয়েছে: ${target.name}`,
      });
    }
    saveStore();
    res.json({ ok: true, inventoryConfig: inv });
  });

  app.post('/api/inventory/purchases', (req: Request, res: Response) => {
    const b = req.body ?? {};
    const productId = String(b.productId || '').trim();
    const product = store.products.find((p) => p.id === productId);
    if (!product) {
      res.status(400).json({ error: 'সঠিক পণ্য নির্বাচন করুন।' });
      return;
    }
    const quantity = Math.max(0, roundQty(b.quantity, 0));
    const unitCost = roundMoney(b.unitCost, 0);
    if (quantity <= 0) {
      res.status(400).json({ error: 'সঠিক পরিমাণ (কেজি/লিটার/পিস) দিন।' });
      return;
    }
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    const nowIso = new Date().toISOString();
    const dateStr =
      typeof b.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date.trim())
        ? b.date.trim()
        : getDhakaDateStr(nowIso);
    const supplierId = String(b.supplierId || '').trim();
    const supplier = supplierId ? inv.suppliers.find((s) => s.id === supplierId) : undefined;
    const unit = sanitizeInventoryUnit(b.unit);
    const totalCost = roundMoney(quantity * unitCost, 0);
    const rawMode = String(b.paymentStatus || 'paid');
    let paidAmount = totalCost;
    if (rawMode === 'due') paidAmount = 0;
    else if (rawMode === 'partial') paidAmount = Math.min(totalCost, roundMoney(b.paidAmount, 0));
    const dueAmount = Math.max(0, roundMoney(totalCost - paidAmount, 0));
    const paymentStatus: 'paid' | 'due' | 'partial' =
      totalCost <= 0 || paidAmount >= totalCost ? 'paid' : paidAmount <= 0 ? 'due' : 'partial';

    const state = getOrCreateItemState(inv, product);
    const oldStock = state.currentStock;
    const oldCost = state.avgCostPrice;
    const newStock = roundQty(oldStock + quantity, 0);
    if (unitCost > 0) {
      state.avgCostPrice =
        oldStock > 0 && oldCost > 0
          ? roundMoney((oldStock * oldCost + quantity * unitCost) / newStock, 0)
          : unitCost;
    }
    state.currentStock = newStock;
    state.unit = unit;
    state.updatedAt = nowIso;

    const purchaseId = `pur-${crypto.randomUUID().slice(0, 8)}`;
    inv.purchases.unshift({
      id: purchaseId,
      createdAt: nowIso,
      date: dateStr,
      supplierId: supplier ? supplier.id : '',
      supplierName: supplier ? supplier.name : String(b.supplierName || 'সরাসরি কেনা').trim().slice(0, 100),
      productId: product.id,
      productName: product.name,
      quantity,
      unit,
      unitCost,
      totalCost,
      paidAmount,
      dueAmount,
      paymentStatus,
      note: String(b.note || '').trim().slice(0, 250),
    });
    inv.purchases = inv.purchases.slice(0, MAX_INVENTORY_PURCHASES);

    inv.movements.unshift({
      id: `mv-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: nowIso,
      date: dateStr,
      type: 'purchase',
      productId: product.id,
      productName: product.name,
      qtyDelta: quantity,
      qtyAbs: quantity,
      unit,
      unitPrice: unitCost,
      totalValue: totalCost,
      note: supplier ? `সাপ্লায়ার: ${supplier.name}` : 'স্টক কেনা',
    });
    inv.movements = inv.movements.slice(0, MAX_INVENTORY_MOVEMENTS);
    inv.updatedAt = nowIso;

    store.inventoryConfig = inv;
    appendAuditLog({
      area: 'inventory',
      action: 'purchase_add',
      req,
      summary: `স্টক ক্রয়: ${product.name} (${quantity} ${unit}, ৳${totalCost})`,
      afterSummary: `মোট ৳${totalCost}, পরিশোধ ৳${paidAmount}, বাকি ৳${dueAmount}`,
    });
    saveStore();
    res.status(201).json({ ok: true, inventoryConfig: inv });
  });

  app.delete('/api/inventory/purchases/:id', (req: Request, res: Response) => {
    const targetId = String(req.params.id || '').trim();
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    const found = inv.purchases.find((p) => p.id === targetId);
    if (!found) {
      res.status(404).json({ error: 'ক্রয় এন্ট্রি পাওয়া যায়নি।' });
      return;
    }
    const nowIso = new Date().toISOString();
    const state = inv.itemStates.find((it) => it.productId === found.productId);
    if (state) {
      state.currentStock = Math.max(0, roundQty(state.currentStock - found.quantity, 0));
      state.updatedAt = nowIso;
    }
    inv.purchases = inv.purchases.filter((p) => p.id !== targetId);
    inv.movements.unshift({
      id: `adj-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: nowIso,
      date: getDhakaDateStr(nowIso),
      type: 'manual_adjust',
      productId: found.productId,
      productName: found.productName,
      qtyDelta: -found.quantity,
      qtyAbs: found.quantity,
      unit: found.unit,
      note: 'ক্রয় এন্ট্রি বাতিল করে স্টক সমন্বয়',
    });
    inv.movements = inv.movements.slice(0, MAX_INVENTORY_MOVEMENTS);
    inv.updatedAt = nowIso;
    store.inventoryConfig = inv;
    appendAuditLog({
      area: 'inventory',
      action: 'purchase_delete',
      req,
      summary: `ক্রয় এন্ট্রি বাতিল: ${found.productName} (${found.quantity} ${found.unit})`,
    });
    saveStore();
    res.json({ ok: true, inventoryConfig: inv });
  });

  app.post('/api/inventory/payments', (req: Request, res: Response) => {
    const b = req.body ?? {};
    const supplierId = String(b.supplierId || '').trim();
    const amount = roundMoney(b.amount, 0);
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    const supplier = inv.suppliers.find((s) => s.id === supplierId);
    if (!supplier || amount <= 0) {
      res.status(400).json({ error: 'সাপ্লায়ার এবং সঠিক টাকার পরিমাণ দিন।' });
      return;
    }
    const nowIso = new Date().toISOString();
    const dateStr =
      typeof b.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date.trim())
        ? b.date.trim()
        : getDhakaDateStr(nowIso);
    const method: 'cash' | 'bkash' | 'nagad' | 'bank' =
      b.method === 'bkash' || b.method === 'nagad' || b.method === 'bank' ? b.method : 'cash';
    inv.payments.unshift({
      id: `pay-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: nowIso,
      date: dateStr,
      supplierId: supplier.id,
      supplierName: supplier.name,
      amount,
      method,
      note: String(b.note || '').trim().slice(0, 250),
    });
    inv.payments = inv.payments.slice(0, MAX_INVENTORY_PAYMENTS);
    inv.updatedAt = nowIso;
    store.inventoryConfig = inv;
    appendAuditLog({
      area: 'inventory',
      action: 'supplier_payment',
      req,
      summary: `সাপ্লায়ার পেমেন্ট: ${supplier.name} — ৳${amount}`,
    });
    saveStore();
    res.status(201).json({ ok: true, inventoryConfig: inv });
  });

  app.delete('/api/inventory/payments/:id', (req: Request, res: Response) => {
    const targetId = String(req.params.id || '').trim();
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    const removed = inv.payments.find((p) => p.id === targetId);
    inv.payments = inv.payments.filter((p) => p.id !== targetId);
    inv.updatedAt = new Date().toISOString();
    store.inventoryConfig = inv;
    if (removed) {
      appendAuditLog({
        area: 'inventory',
        action: 'payment_delete',
        req,
        summary: `সাপ্লায়ার পেমেন্ট বাতিল: ${removed.supplierName} — ৳${removed.amount}`,
      });
    }
    saveStore();
    res.json({ ok: true, inventoryConfig: inv });
  });

  app.post('/api/inventory/returns', (req: Request, res: Response) => {
    const b = req.body ?? {};
    const productId = String(b.productId || '').trim();
    const product = store.products.find((p) => p.id === productId);
    if (!product) {
      res.status(400).json({ error: 'সঠিক পণ্য নির্বাচন করুন।' });
      return;
    }
    const quantity = Math.max(0, roundQty(b.quantity, 0));
    if (quantity <= 0) {
      res.status(400).json({ error: 'রিটার্নের সঠিক পরিমাণ দিন।' });
      return;
    }
    const condition: 'good' | 'damaged' = b.condition === 'damaged' ? 'damaged' : 'good';
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    const nowIso = new Date().toISOString();
    const dateStr =
      typeof b.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date.trim())
        ? b.date.trim()
        : getDhakaDateStr(nowIso);
    const state = getOrCreateItemState(inv, product);
    const unit = b.unit ? sanitizeInventoryUnit(b.unit) : state.unit;
    const orderId = String(b.orderId || '').trim();
    const order = orderId ? store.orders.find((o) => o.id === orderId) : undefined;
    const orderCode = order?.orderCode || String(b.orderCode || '').trim().slice(0, 40);

    if (condition === 'good') {
      state.currentStock = roundQty(state.currentStock + quantity, 0);
      state.updatedAt = nowIso;
    }

    inv.returns.unshift({
      id: `ret-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: nowIso,
      date: dateStr,
      orderId: order?.id || orderId || undefined,
      orderCode: orderCode || undefined,
      productId: product.id,
      productName: product.name,
      quantity,
      unit,
      condition,
      restocked: condition === 'good',
      note: String(b.note || '').trim().slice(0, 250),
    });
    inv.returns = inv.returns.slice(0, MAX_INVENTORY_RETURNS);

    inv.movements.unshift({
      id: `rmv-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: nowIso,
      date: dateStr,
      type: condition === 'good' ? 'return_good' : 'return_damaged',
      productId: product.id,
      productName: product.name,
      qtyDelta: condition === 'good' ? quantity : 0,
      qtyAbs: quantity,
      unit,
      orderId: order?.id || orderId || undefined,
      orderCode: orderCode || undefined,
      note:
        condition === 'good'
          ? `রিটার্ন যাচাই: ঠিক আছে (স্টকে যুক্ত)${orderCode ? ` — ${orderCode}` : ''}`
          : `রিটার্ন যাচাই: নষ্ট (স্টকে যায়নি)${orderCode ? ` — ${orderCode}` : ''}`,
    });
    inv.movements = inv.movements.slice(0, MAX_INVENTORY_MOVEMENTS);
    inv.updatedAt = nowIso;
    store.inventoryConfig = inv;
    appendAuditLog({
      area: 'inventory',
      action: 'return_record',
      req,
      summary: `রিটার্ন রেকর্ড: ${product.name} (${quantity} ${unit}, ${condition === 'good' ? 'ভালো' : 'নষ্ট'})`,
    });
    saveStore();
    res.status(201).json({ ok: true, inventoryConfig: inv });
  });

  app.put('/api/inventory/items/:productId', (req: Request, res: Response) => {
    const productId = String(req.params.productId || '').trim();
    const product = store.products.find((p) => p.id === productId);
    if (!product) {
      res.status(404).json({ error: 'পণ্য পাওয়া যায়নি।' });
      return;
    }
    const b = req.body ?? {};
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    const nowIso = new Date().toISOString();
    const state = getOrCreateItemState(inv, product);
    const prevStock = state.currentStock;
    const prevCost = state.avgCostPrice;

    if (b.unit !== undefined) {
      state.unit = sanitizeInventoryUnit(b.unit);
    }
    if (b.lowStockThreshold !== undefined) {
      state.lowStockThreshold = Math.max(0, roundQty(b.lowStockThreshold, 0));
    }
    if (b.avgCostPrice !== undefined) {
      state.avgCostPrice = roundMoney(b.avgCostPrice, 0);
    }
    if (b.stockMode !== undefined) {
      state.stockMode = sanitizeStockMode(b.stockMode);
    }
    if (b.defaultSupplierId !== undefined) {
      const nextSupId = String(b.defaultSupplierId || '').trim().slice(0, 80);
      if (nextSupId && inv.suppliers.some((s) => s.id === nextSupId)) {
        state.defaultSupplierId = nextSupId;
      } else {
        delete state.defaultSupplierId;
      }
    }
    if (b.markedOutOfStock !== undefined) {
      state.markedOutOfStock = Boolean(b.markedOutOfStock);
    }
    if (b.currentStock !== undefined) {
      const nextStock = Math.max(0, roundQty(b.currentStock, state.currentStock));
      const diff = roundQty(nextStock - state.currentStock, 0);
      if (diff !== 0) {
        state.currentStock = nextStock;
        inv.movements.unshift({
          id: `adj-${crypto.randomUUID().slice(0, 8)}`,
          createdAt: nowIso,
          date: getDhakaDateStr(nowIso),
          type: 'manual_adjust',
          productId: product.id,
          productName: product.name,
          qtyDelta: diff,
          qtyAbs: Math.abs(diff),
          unit: state.unit,
          note: String(b.note || 'হাতে স্টক সমন্বয়').trim().slice(0, 200),
        });
        inv.movements = inv.movements.slice(0, MAX_INVENTORY_MOVEMENTS);
      }
    }
    state.updatedAt = nowIso;
    inv.updatedAt = nowIso;
    store.inventoryConfig = inv;
    appendAuditLog({
      area: 'inventory',
      action: 'item_update',
      req,
      summary: `স্টক/খরচ আপডেট: ${product.name}`,
      beforeSummary: `স্টক: ${prevStock}, গড় খরচ: ৳${prevCost}`,
      afterSummary: `স্টক: ${state.currentStock}, গড় খরচ: ৳${state.avgCostPrice}`,
    });
    saveStore();
    res.json({ ok: true, inventoryConfig: inv });
  });

  app.post('/api/inventory/bulk-stock-mode', (req: Request, res: Response) => {
    const b = req.body ?? {};
    const rawIds = Array.isArray(b.productIds) ? b.productIds : [];
    const targetIdSet = new Set(
      rawIds.map((id: unknown) => String(id || '').trim()).filter(Boolean)
    );
    const hasStockMode = b.stockMode === 'supplier' || b.stockMode === 'own';
    const mode = hasStockMode ? sanitizeStockMode(b.stockMode) : null;
    const hasDefaultSupplier = b.defaultSupplierId !== undefined;
    const requestedSupId = hasDefaultSupplier
      ? String(b.defaultSupplierId || '').trim().slice(0, 80)
      : '';
    const hasMarkedOutOfStock = typeof b.markedOutOfStock === 'boolean';
    const hasThreshold =
      b.lowStockThreshold !== undefined && Number.isFinite(Number(b.lowStockThreshold));
    const stockAdjustMode =
      b.stockAdjustMode === 'add' ||
      b.stockAdjustMode === 'subtract' ||
      b.stockAdjustMode === 'set'
        ? (b.stockAdjustMode as 'add' | 'subtract' | 'set')
        : null;
    const stockAdjustValue =
      stockAdjustMode !== null && Number.isFinite(Number(b.stockAdjustValue))
        ? Math.max(0, roundQty(b.stockAdjustValue, 0))
        : null;

    if (
      !mode &&
      !hasDefaultSupplier &&
      !hasMarkedOutOfStock &&
      !hasThreshold &&
      (stockAdjustMode === null || stockAdjustValue === null)
    ) {
      res.status(400).json({ error: 'পরিবর্তনের জন্য কোনো অপশন নির্বাচন করা হয়নি।' });
      return;
    }

    const inv = normalizeInventoryConfig(store.inventoryConfig);
    const validSupplier = requestedSupId
      ? inv.suppliers.some((s) => s.id === requestedSupId)
      : false;
    const nowIso = new Date().toISOString();
    const todayStr = getDhakaDateStr(nowIso);
    let updatedCount = 0;

    for (const product of store.products) {
      if (targetIdSet.size > 0 && !targetIdSet.has(product.id)) continue;
      const state = getOrCreateItemState(inv, product);
      if (mode) {
        state.stockMode = mode;
        if (mode === 'supplier' && b.resetOutOfStock === true) {
          state.markedOutOfStock = false;
        }
      }
      if (hasDefaultSupplier) {
        if (requestedSupId && validSupplier) {
          state.defaultSupplierId = requestedSupId;
        } else if (!requestedSupId) {
          delete state.defaultSupplierId;
        }
      }
      if (hasMarkedOutOfStock) {
        state.markedOutOfStock = Boolean(b.markedOutOfStock);
      }
      if (hasThreshold) {
        state.lowStockThreshold = Math.max(0, roundQty(b.lowStockThreshold, 0));
      }
      if (stockAdjustMode !== null && stockAdjustValue !== null) {
        const nextStock =
          stockAdjustMode === 'set'
            ? stockAdjustValue
            : stockAdjustMode === 'add'
              ? roundQty(state.currentStock + stockAdjustValue, 0)
              : Math.max(0, roundQty(state.currentStock - stockAdjustValue, 0));
        const diff = roundQty(nextStock - state.currentStock, 0);
        if (diff !== 0) {
          state.currentStock = nextStock;
          inv.movements.unshift({
            id: `adj-${crypto.randomUUID().slice(0, 8)}`,
            createdAt: nowIso,
            date: todayStr,
            type: 'manual_adjust',
            productId: product.id,
            productName: product.name,
            qtyDelta: diff,
            qtyAbs: Math.abs(diff),
            unit: state.unit,
            note: String(b.note || 'বাল্ক স্টক সমন্বয়').trim().slice(0, 200),
          });
        }
      }
      state.updatedAt = nowIso;
      updatedCount += 1;
    }
    inv.movements = inv.movements.slice(0, MAX_INVENTORY_MOVEMENTS);
    inv.updatedAt = nowIso;
    store.inventoryConfig = inv;

    const scopeLabel =
      targetIdSet.size > 0 ? `${updatedCount}টি সিলেক্টেড পণ্য` : `সব (${updatedCount}টি) পণ্য`;
    const parts: string[] = [];
    if (mode) parts.push(mode === 'supplier' ? 'সাপ্লায়ার স্টক' : 'নিজস্ব স্টক');
    if (hasDefaultSupplier) {
      parts.push(
        requestedSupId && validSupplier
          ? `সাপ্লায়ার: ${inv.suppliers.find((s) => s.id === requestedSupId)?.name || ''}`
          : 'সাপ্লায়ার সরানো'
      );
    }
    if (hasMarkedOutOfStock) parts.push(b.markedOutOfStock ? 'শেষ মার্ক' : 'পুনরায় চালু');
    if (hasThreshold) parts.push(`লো-স্টক সীমা ${roundQty(b.lowStockThreshold, 0)}`);
    if (stockAdjustMode !== null && stockAdjustValue !== null) {
      parts.push(`স্টক ${stockAdjustMode === 'add' ? '+' : stockAdjustMode === 'subtract' ? '-' : '='}${stockAdjustValue}`);
    }

    appendAuditLog({
      area: 'inventory',
      action: 'bulk_stock_mode',
      req,
      summary: `বাল্ক ইনভেন্টরি আপডেট (${scopeLabel}): ${parts.join(', ')}`,
    });
    saveStore();
    res.json({ ok: true, updatedCount, inventoryConfig: inv });
  });

  app.put('/api/inventory/order-purchases/:orderId', (req: Request, res: Response) => {
    const orderId = String(req.params.orderId || '').trim();
    const order = store.orders.find((o) => o.id === orderId);
    if (!order) {
      res.status(404).json({ error: 'অর্ডার পাওয়া যায়নি।' });
      return;
    }
    const b = req.body ?? {};
    const items = Array.isArray(b.items) ? b.items : [];
    if (items.length === 0) {
      res.status(400).json({ error: 'অন্তত একটি প্রোডাক্টের পরিমাণ দিন।' });
      return;
    }
    const paymentStatus: 'paid' | 'due' | 'partial' =
      b.paymentStatus === 'paid' || b.paymentStatus === 'partial' ? b.paymentStatus : 'due';
    const paymentMethod: 'cash' | 'bkash' | 'nagad' | 'bank' =
      b.paymentMethod === 'bkash' || b.paymentMethod === 'nagad' || b.paymentMethod === 'bank'
        ? b.paymentMethod
        : 'cash';

    const nextInv = upsertOrderPurchaseAtomic(
      store.inventoryConfig,
      {
        orderId,
        source: sanitizeSourcingSource(b.source),
        supplierId: typeof b.supplierId === 'string' ? b.supplierId : '',
        supplierName: typeof b.supplierName === 'string' ? b.supplierName : '',
        items: items.map((it: Record<string, unknown>) => ({
          productId: typeof it?.productId === 'string' ? it.productId : null,
          productName: String(it?.productName || 'পণ্য'),
          quantity: Math.max(0, roundQty(it?.quantity, 0)),
          unit: sanitizeInventoryUnit(it?.unit),
          unitCost: roundMoney(it?.unitCost, 0),
          source:
            it?.source === 'own_stock' || it?.source === 'supplier'
              ? it.source
              : undefined,
        })),
        paymentStatus,
        paidAmount: b.paidAmount !== undefined ? roundMoney(b.paidAmount, 0) : undefined,
        paymentMethod,
        returnDisposition: sanitizeReturnDisposition(b.returnDisposition),
        note: typeof b.note === 'string' ? b.note : '',
      },
      order,
      store.products
    );
    store.inventoryConfig = nextInv;
    appendAuditLog({
      area: 'inventory',
      action: 'order_purchase_save',
      req,
      summary: `অর্ডার সাপ্লায়ার হিসাব (${order.orderCode || orderId}): ৳${nextInv.orderPurchases?.find((op) => op.orderId === orderId)?.totalCost ?? 0}`,
    });
    saveStore();
    res.json({ ok: true, inventoryConfig: nextInv });
  });

  app.post('/api/inventory/order-purchases/:orderId/mark-paid', (req: Request, res: Response) => {
    const orderId = String(req.params.orderId || '').trim();
    const order = store.orders.find((o) => o.id === orderId);
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    const existing = (inv.orderPurchases || []).find((op) => op.orderId === orderId);
    if (!order || !existing) {
      res.status(404).json({ error: 'অর্ডারের সাপ্লায়ার হিসাব পাওয়া যায়নি।' });
      return;
    }
    const b = req.body ?? {};
    const status: 'paid' | 'due' | 'partial' =
      b.paymentStatus === 'due' || b.paymentStatus === 'partial' ? b.paymentStatus : 'paid';
    const paymentMethod: 'cash' | 'bkash' | 'nagad' | 'bank' =
      b.paymentMethod === 'bkash' || b.paymentMethod === 'nagad' || b.paymentMethod === 'bank'
        ? b.paymentMethod
        : existing.paymentMethod || 'cash';

    const nextInv = upsertOrderPurchaseAtomic(
      inv,
      {
        orderId,
        source: existing.source,
        supplierId: existing.supplierId,
        supplierName: existing.supplierName,
        items: existing.items.map((it) => ({
          productId: it.productId || null,
          productName: it.productName,
          quantity: it.quantity,
          unit: it.unit,
          unitCost: it.unitCost,
          source: it.source,
        })),
        paymentStatus: status,
        paidAmount:
          status === 'partial' ? roundMoney(b.paidAmount, existing.paidAmount) : undefined,
        paymentMethod,
        returnDisposition: existing.returnDisposition,
        note: typeof b.note === 'string' ? b.note : existing.note,
      },
      order,
      store.products
    );
    store.inventoryConfig = nextInv;
    appendAuditLog({
      area: 'inventory',
      action: 'order_purchase_pay',
      req,
      summary: `অর্ডার সাপ্লায়ার পেমেন্ট (${order.orderCode || orderId}): ${status}`,
    });
    saveStore();
    res.json({ ok: true, inventoryConfig: nextInv });
  });

  app.post('/api/inventory/order-purchases/bulk-mark-paid', (req: Request, res: Response) => {
    const b = req.body ?? {};
    const rawIds = Array.isArray(b.orderIds) ? b.orderIds : [];
    const idSet = new Set<string>(rawIds.map((id: unknown) => String(id || '').trim()).filter(Boolean));
    if (idSet.size === 0) {
      res.status(400).json({ error: 'অন্তত একটি অর্ডার সিলেক্ট করুন।' });
      return;
    }
    const paymentMethod: 'cash' | 'bkash' | 'nagad' | 'bank' =
      b.paymentMethod === 'bkash' || b.paymentMethod === 'nagad' || b.paymentMethod === 'bank'
        ? b.paymentMethod
        : 'cash';

    let nextInv = normalizeInventoryConfig(store.inventoryConfig);
    let updatedCount = 0;
    for (const orderId of idSet) {
      const order = store.orders.find((o) => o.id === orderId);
      const existing = (nextInv.orderPurchases || []).find((op) => op.orderId === orderId);
      if (
        !order ||
        !existing ||
        existing.source !== 'supplier' ||
        existing.dueAmount <= 0 ||
        existing.returnDisposition === 'returned_to_supplier'
      ) {
        continue;
      }
      nextInv = upsertOrderPurchaseAtomic(
        nextInv,
        {
          orderId,
          source: existing.source,
          supplierId: existing.supplierId,
          supplierName: existing.supplierName,
          items: existing.items.map((it) => ({
            productId: it.productId || null,
            productName: it.productName,
            quantity: it.quantity,
            unit: it.unit,
            unitCost: it.unitCost,
            source: it.source,
          })),
          paymentStatus: 'paid',
          paymentMethod,
          returnDisposition: existing.returnDisposition,
          note: existing.note,
        },
        order,
        store.products
      );
      updatedCount += 1;
    }
    if (updatedCount === 0) {
      res.status(400).json({ error: 'সিলেক্ট করা অর্ডারগুলোর মধ্যে বাকি সাপ্লায়ার বিল নেই।' });
      return;
    }
    store.inventoryConfig = nextInv;
    appendAuditLog({
      area: 'inventory',
      action: 'order_purchase_bulk_pay',
      req,
      summary: `একসাথে ${updatedCount}টি সাপ্লায়ার অর্ডার পেইড করা হয়েছে`,
    });
    saveStore();
    res.json({ ok: true, updatedCount, inventoryConfig: nextInv });
  });

  app.post('/api/inventory/order-purchases/bulk-source', (req: Request, res: Response) => {
    const b = req.body ?? {};
    const rawIds = Array.isArray(b.orderIds) ? b.orderIds : [];
    const idSet = new Set<string>(rawIds.map((id: unknown) => String(id || '').trim()).filter(Boolean));
    if (idSet.size === 0) {
      res.status(400).json({ error: 'অন্তত একটি অর্ডার সিলেক্ট করুন।' });
      return;
    }
    const source = sanitizeSourcingSource(b.source);
    let nextInv = normalizeInventoryConfig(store.inventoryConfig);
    const chosenSupplierId =
      typeof b.supplierId === 'string' ? b.supplierId.trim().slice(0, 80) : '';
    const chosenSupplier = chosenSupplierId
      ? nextInv.suppliers.find((s) => s.id === chosenSupplierId)
      : nextInv.suppliers[0];

    if (source === 'supplier' && !chosenSupplier) {
      res.status(400).json({ error: 'প্রথমে একজন সাপ্লায়ার যোগ বা নির্বাচন করুন।' });
      return;
    }

    let updatedCount = 0;
    for (const orderId of idSet) {
      const order = store.orders.find((o) => o.id === orderId);
      if (!order) continue;
      const existing = (nextInv.orderPurchases || []).find((op) => op.orderId === orderId);
      const effectiveSupId =
        source === 'supplier'
          ? chosenSupplier?.id || existing?.supplierId || ''
          : existing?.supplierId || '';
      const effectiveSupName =
        source === 'supplier'
          ? chosenSupplier?.name || existing?.supplierName || ''
          : existing?.supplierName || '';

      const baseItems = existing
        ? existing.items.map((it) => ({
            productId: it.productId || null,
            productName: it.productName,
            quantity: it.quantity,
            unit: it.unit,
            unitCost:
              source === 'supplier' && (!it.unitCost || it.unitCost <= 0)
                ? (() => {
                    const dk = getDhakaDateKey(order.createdAt);
                    const uni = getUniversalCostAtDate(
                      store.financeConfig,
                      it.productId || '',
                      it.productName,
                      dk
                    );
                    if (uni && uni.unitCost > 0) return uni.unitCost;
                    return it.productId
                      ? suggestProductBuyCost(nextInv, it.productId, effectiveSupId)
                      : 0;
                  })()
                : it.unitCost,
            source,
          }))
        : getEffectiveOrderItems(order).map((it) => {
            const matched =
              (it.productId && store.products.find((p) => p.id === it.productId)) ||
              store.products.find(
                (p) =>
                  p.name.trim().toLowerCase() ===
                    (it.productName || '').trim().toLowerCase() ||
                  (it.productName || '').toLowerCase().includes(p.name.trim().toLowerCase())
              );
            const pid = matched ? matched.id : it.productId || '';
            const dk = getDhakaDateKey(order.createdAt);
            const uni = getUniversalCostAtDate(
              store.financeConfig,
              pid,
              matched ? matched.name : it.productName,
              dk
            );
            const supCost =
              pid && effectiveSupId
                ? suggestProductBuyCost(nextInv, pid, effectiveSupId)
                : 0;
            const unitCost =
              source === 'supplier'
                ? uni?.matchedHistory && uni.unitCost > 0
                  ? uni.unitCost
                  : supCost > 0
                    ? supCost
                    : uni?.unitCost || 0
                : 0;
            return {
              productId: pid || null,
              productName: matched ? matched.name : it.productName,
              quantity: Math.max(0, roundQty(it.quantity || 1, 1)),
              unit: matched ? inferProductUnit(matched) : 'kg',
              unitCost,
              source,
            };
          });

      if (baseItems.length === 0) continue;

      nextInv = upsertOrderPurchaseAtomic(
        nextInv,
        {
          orderId,
          source,
          supplierId: effectiveSupId,
          supplierName: effectiveSupName,
          items: baseItems,
          paymentStatus: existing?.paymentStatus || 'due',
          paidAmount: existing?.paidAmount,
          paymentMethod: existing?.paymentMethod || 'cash',
          returnDisposition: existing?.returnDisposition || 'none',
          note: existing?.note || '',
        },
        order,
        store.products
      );
      updatedCount += 1;
    }

    if (updatedCount === 0) {
      res.status(400).json({ error: 'আপডেট করার মতো কোনো অর্ডার পাওয়া যায়নি।' });
      return;
    }
    store.inventoryConfig = nextInv;
    appendAuditLog({
      area: 'inventory',
      action: 'order_purchase_bulk_source',
      req,
      summary: `বাল্ক অর্ডার সোর্স (${updatedCount}টি): ${
        source === 'supplier' ? `সাপ্লায়ার (${chosenSupplier?.name || ''})` : 'নিজের স্টক'
      }`,
    });
    saveStore();
    res.json({ ok: true, updatedCount, inventoryConfig: nextInv });
  });

  app.delete('/api/inventory/order-purchases/:orderId', (req: Request, res: Response) => {
    const orderId = String(req.params.orderId || '').trim();
    const nextInv = deleteOrderPurchaseAtomic(store.inventoryConfig, orderId, store.products);
    store.inventoryConfig = nextInv;
    appendAuditLog({
      area: 'inventory',
      action: 'order_purchase_delete',
      req,
      summary: `অর্ডার সাপ্লায়ার হিসাব বাতিল (${orderId})`,
    });
    saveStore();
    res.json({ ok: true, inventoryConfig: nextInv });
  });

  // Live Smart Product & MOQ Debugger (admin only — zero AI token usage)
  app.post('/api/ai/debug-moq', (req: Request, res: Response) => {
    const rawMsg = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 600) : '';
    if (!rawMsg) {
      res.status(400).json({ error: 'যাচাই করার জন্য একটি কাস্টমার মেসেজ লিখুন।' });
      return;
    }
    const analysis = analyzeMoqInquiry(rawMsg, store.products, store.settings);
    const v = analysis.validation;
    const normalizedPhone = extractPhoneFromText(rawMsg);
    const deliveryPair =
      analysis.items.length > 0
        ? computeDeliveryChargePair({
            items: analysis.items.map((it) => ({
              productId: it.product.id,
              productName: it.product.name,
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              unit: it.spec.unit,
              freeDelivery: it.spec.freeDelivery,
            })),
            products: store.products,
            settings: store.settings,
          })
        : null;
    res.json({
      enabled: analysis.enabled,
      verdictCode: analysis.verdictCode,
      thresholdKg: analysis.thresholdKg,
      defaultMinKg: analysis.defaultMinKg,
      mixedFreeAfterItemCount: analysis.mixedFreeAfterItemCount,
      normalizedPhone,
      cleanedAddressPreview: normalizedPhone ? stripBdPhonesFromText(rawMsg).slice(0, 220) : '',
      items: analysis.items.map((it) => ({
        productId: it.product.id,
        productName: it.product.name,
        rawQtyText: it.rawQtyText,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        unitLabelBn: it.spec.unitLabelBn,
        lineTotal: it.lineTotal,
        meetsOwnMoq: it.meetsOwnMoq,
        moqLabel: it.spec.moqLabel,
        eligibleForMixedWeight: it.spec.eligibleForMixedWeight,
        pricingMode: it.spec.pricingMode,
        freeDelivery: it.spec.freeDelivery,
      })),
      eligibleWeightKg: v?.eligibleWeightKg ?? 0,
      oilLiters: v?.oilLiters ?? 0,
      subtotal: v?.subtotal ?? 0,
      deliveryChargeInside: deliveryPair?.inside.charge ?? null,
      deliveryChargeOutside: deliveryPair?.outside.charge ?? null,
      deliveryIsFree: deliveryPair?.isFree ?? false,
      deliveryReasonLabel: deliveryPair?.reasonLabel ?? '',
      remainingKgForMixedRule: v?.remainingKgForMixedRule ?? analysis.thresholdKg,
      remainingItemsForFreeRule: v?.remainingItemsForFreeRule ?? 0,
      accepted: v?.accepted ?? null,
      reason: v?.reason ?? null,
      ambiguities: analysis.ambiguities.map((a) => ({
        groupLabel: a.groupLabel,
        options: a.options.map((o) => o.name),
      })),
      suggestedReply: analysis.suggestedReply,
    });
  });

  // 1-click load/reset Fony Bazar complete 14-product catalog & latest Smart MOQ instructions
  app.post('/api/catalog/apply-fony-bazar', (_req: Request, res: Response) => {
    const nowIso = new Date().toISOString();
    const prevByKey = new Map<string, Product>();
    for (const old of store.products) {
      prevByKey.set(old.id, old);
      prevByKey.set(old.name.trim().toLowerCase(), old);
    }
    const presetIds = new Set(FONY_BAZAR_PRODUCTS.map((p) => p.id));
    store.products = FONY_BAZAR_PRODUCTS.map((p) => {
      const prev = prevByKey.get(p.id) || prevByKey.get(p.name.trim().toLowerCase());
      const preservedImgs = prev ? getProductImagesList(prev) : [];
      return {
        ...p,
        ...(preservedImgs.length > 0
          ? { imageUrl: preservedImgs[0], images: preservedImgs }
          : {}),
      };
    });
    store.deletedProductIds = (store.deletedProductIds || []).filter((id) => !presetIds.has(id));
    store.settings = {
      ...store.settings,
      shopName: FONY_BAZAR_BRAND.shopName,
      orderPhone: FONY_BAZAR_BRAND.orderPhone,
      knowledgeParagraph: FONY_BAZAR_KNOWLEDGE_PARAGRAPH,
      updatedAt: nowIso,
    };
    saveStore();
    res.json({
      ok: true,
      products: store.products,
      settings: store.settings,
      count: store.products.length,
    });
  });

  // Smart AI paragraph parser: extracts products, pricing, delivery rules & behavior from plain Bengali/English text
  async function handleParseKnowledge(req: Request, res: Response) {
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!rawText || rawText.length < 10) {
      res.status(400).json({ error: 'কমপক্ষে ১০ অক্ষরের একটি প্যারাগ্রাফ লিখুন।' });
      return;
    }

    try {
      const interaction = await getAiClient().interactions.create({
        model: 'gemini-4-hydrogen',
        input: rawText.slice(0, 6000),
        system_instruction: `আপনি একটি বাংলা ই-কমার্স সেটআপ অ্যাসিস্ট্যান্ট। দোকানদার তার দোকানের পণ্য, দাম, স্টক, সাইজ/কালার, ডেলিভারি চার্জ, পেমেন্ট এবং কাস্টমারের সাথে আচরণের নিয়ম সাধারণ প্যারাগ্রাফ আকারে লিখে দিয়েছেন। এগুলো থেকে নিখুঁত JSON ডাটা বের করুন। যেসব তথ্য প্যারাগ্রাফে নেই সেগুলো null রাখুন; নিজে থেকে দাম বানাবেন না।`,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              products: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    price: { type: 'number' },
                    stock: { type: ['number', 'null'] },
                    category: { type: ['string', 'null'] },
                    variants: { type: ['string', 'null'] },
                    shortDescription: { type: ['string', 'null'] },
                  },
                  required: ['name', 'price'],
                },
              },
              shopName: { type: ['string', 'null'] },
              deliveryInsideDhaka: { type: ['number', 'null'] },
              deliveryOutsideDhaka: { type: ['number', 'null'] },
              deliveryTime: { type: ['string', 'null'] },
              paymentMethods: { type: ['string', 'null'] },
              orderPhone: { type: ['string', 'null'] },
              behaviorInstruction: { type: ['string', 'null'] },
            },
            required: ['products'],
          },
        },
      });

      const parsedText = interaction.output_text?.trim();
      if (!parsedText) {
        res.status(502).json({ error: 'AI প্যারাগ্রাফটি বিশ্লেষণ করতে পারেনি।' });
        return;
      }

      const parsed = JSON.parse(parsedText) as {
        products?: Array<{
          name: string;
          price: number;
          stock?: number | null;
          category?: string | null;
          variants?: string | null;
          shortDescription?: string | null;
        }>;
        shopName?: string | null;
        deliveryInsideDhaka?: number | null;
        deliveryOutsideDhaka?: number | null;
        deliveryTime?: string | null;
        paymentMethods?: string | null;
        orderPhone?: string | null;
        behaviorInstruction?: string | null;
      };

      // Upsert extracted products
      let addedCount = 0;
      let updatedCount = 0;
      for (const item of parsed.products || []) {
        const name = String(item.name || '').trim();
        const price = Math.max(0, Math.round(Number(item.price) || 0));
        if (!name || price <= 0) continue;
        const stockVal =
          item.stock !== null && item.stock !== undefined && !Number.isNaN(Number(item.stock))
            ? Math.max(0, Math.round(Number(item.stock)))
            : 20;
        const existingIdx = store.products.findIndex(
          (p) => p.name.trim().toLowerCase() === name.toLowerCase()
        );
        if (existingIdx >= 0) {
          const prev = store.products[existingIdx];
          store.products[existingIdx] = {
            ...prev,
            price,
            stock: item.stock !== null && item.stock !== undefined ? stockVal : prev.stock,
            inStock: stockVal > 0,
            category: item.category ? item.category.trim().slice(0, 60) : prev.category,
            variants: item.variants ? item.variants.trim().slice(0, 200) : prev.variants,
            shortDescription: item.shortDescription
              ? item.shortDescription.trim().slice(0, 500)
              : prev.shortDescription,
          };
          updatedCount++;
        } else {
          store.products.unshift({
            id: `prod-${crypto.randomUUID().slice(0, 8)}`,
            name: name.slice(0, 120),
            sku: `SKU-${Math.floor(1000 + Math.random() * 9000)}`,
            category: (item.category || 'সাধারণ').trim().slice(0, 60),
            price,
            stock: stockVal,
            inStock: stockVal > 0,
            variants: (item.variants || '').trim().slice(0, 200),
            shortDescription: (item.shortDescription || '').trim().slice(0, 500),
          });
          addedCount++;
        }
      }

      // Always keep raw paragraph + merge extracted store settings
      store.settings = {
        ...store.settings,
        updatedAt: new Date().toISOString(),
        shopName:
          typeof parsed.shopName === 'string' && parsed.shopName.trim()
            ? parsed.shopName.trim().slice(0, 80)
            : store.settings.shopName,
        deliveryInsideDhaka:
          typeof parsed.deliveryInsideDhaka === 'number' && !Number.isNaN(parsed.deliveryInsideDhaka)
            ? Math.max(0, Math.round(parsed.deliveryInsideDhaka))
            : store.settings.deliveryInsideDhaka,
        deliveryOutsideDhaka:
          typeof parsed.deliveryOutsideDhaka === 'number' && !Number.isNaN(parsed.deliveryOutsideDhaka)
            ? Math.max(0, Math.round(parsed.deliveryOutsideDhaka))
            : store.settings.deliveryOutsideDhaka,
        deliveryTime:
          typeof parsed.deliveryTime === 'string' && parsed.deliveryTime.trim()
            ? parsed.deliveryTime.trim().slice(0, 140)
            : store.settings.deliveryTime,
        paymentMethods:
          typeof parsed.paymentMethods === 'string' && parsed.paymentMethods.trim()
            ? parsed.paymentMethods.trim().slice(0, 160)
            : store.settings.paymentMethods,
        orderPhone:
          typeof parsed.orderPhone === 'string' && parsed.orderPhone.trim()
            ? parsed.orderPhone.trim().slice(0, 40)
            : store.settings.orderPhone,
        fallbackInstruction:
          typeof parsed.behaviorInstruction === 'string' && parsed.behaviorInstruction.trim()
            ? parsed.behaviorInstruction.trim().slice(0, 600)
            : store.settings.fallbackInstruction,
        knowledgeParagraph: rawText.slice(0, 16000),
      };

      saveStore();
      res.json({
        addedCount,
        updatedCount,
        products: store.products,
        settings: store.settings,
      });
    } catch (err) {
      console.error('Parse knowledge error:', err);
      const { status, message: errMsg } = formatGeminiError(err);
      res.status(status).json({ error: errMsg });
    }
  }

  app.post('/api/ai/parse-knowledge', handleParseKnowledge);

  // Order Management CRUD
  const VALID_ORDER_STATUSES: OrderStatus[] = ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'];

  function handleListOrders(_req: Request, res: Response) {
    res.json({
      orders: store.orders,
      summary: computeOrderSummary(store.orders),
      deliveryInsideDhaka: store.settings.deliveryInsideDhaka,
      deliveryOutsideDhaka: store.settings.deliveryOutsideDhaka,
    });
  }

  function sanitizeOrderItems(raw: unknown): OrderItem[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const cleaned: OrderItem[] = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const productId = typeof obj.productId === 'string' && obj.productId.trim() ? obj.productId.trim() : null;
      const catalogMatch = productId ? store.products.find((p) => p.id === productId) : undefined;
      const productName = String(obj.productName || catalogMatch?.name || '').trim().slice(0, 120);
      if (!productName) continue;
      const rawQty = Number(obj.quantity);
      const quantity = Math.max(0.05, Math.min(999, Number(((Number.isFinite(rawQty) && rawQty > 0 ? rawQty : 1)).toFixed(2))));
      const unitPriceRaw = obj.unitPrice !== undefined ? Number(obj.unitPrice) : catalogMatch?.price ?? 0;
      const unitPrice = Math.max(0, Math.round(Number.isNaN(unitPriceRaw) ? catalogMatch?.price ?? 0 : unitPriceRaw));
      cleaned.push({ productId, productName, quantity, unitPrice });
    }
    return cleaned.length > 0 ? cleaned : undefined;
  }

  function handleCreateOrder(req: Request, res: Response) {
    const b = req.body ?? {};
    const customerName = String(b.customerName || '').trim();
    const phone = String(b.phone || '').trim();
    const address = String(b.address || '').trim();
    const productName = String(b.productName || '').trim();
    if (!customerName && !phone) {
      res.status(400).json({ error: 'কাস্টমারের নাম বা মোবাইল নম্বর দিন।' });
      return;
    }
    const items = sanitizeOrderItems(b.items);
    const product = b.productId
      ? store.products.find((p) => p.id === b.productId) ?? null
      : productName
        ? store.products.find((p) => p.name.toLowerCase().includes(productName.toLowerCase())) ?? null
        : null;

    const deliveryChargeOverride =
      b.deliveryCharge !== undefined &&
      b.deliveryCharge !== null &&
      b.deliveryCharge !== '' &&
      Number.isFinite(Number(b.deliveryCharge)) &&
      Number(b.deliveryCharge) >= 0
        ? Math.round(Number(b.deliveryCharge))
        : undefined;
    const discountValue =
      b.discount !== undefined &&
      b.discount !== null &&
      b.discount !== '' &&
      Number.isFinite(Number(b.discount)) &&
      Number(b.discount) >= 0
        ? Math.round(Number(b.discount))
        : undefined;

    const deliveryArea: 'inside_dhaka' | 'outside_dhaka' =
      b.deliveryArea === 'inside_dhaka' ? 'inside_dhaka' : 'outside_dhaka';
    const courierDeliveryType: 'home' | 'point' | undefined =
      b.courierDeliveryType === 'point' || b.courierDeliveryType === 'home'
        ? b.courierDeliveryType
        : undefined;
    const resolvedItems: OrderItem[] =
      items && items.length > 0
        ? items
        : [
            {
              productId: product ? product.id : null,
              productName: productName || product?.name || 'পণ্য',
              quantity: Math.max(0.05, Number(b.quantity || 1)),
              unitPrice: product ? product.price : 0,
            },
          ];

    // If this customer already has a pending (unconfirmed) order, merge into it!
    // Once confirmed/shipped/delivered/cancelled, create a fresh new order.
    const existingPending = findRecentPendingOrderForConsolidation(store.orders, {
      phone,
      senderName: customerName || phone,
      customerMessage: String(b.notes || ''),
      matchByNameWhenNoPhone: true,
    });
    if (existingPending) {
      const merged = consolidateIntoRecentPendingOrder(existingPending, {
        customerName: customerName || existingPending.customerName,
        phone: phone || existingPending.phone,
        address: address || existingPending.address,
        deliveryArea,
        deliveryChargeOverride,
        courierDeliveryType,
        discountOverride: discountValue,
        items: resolvedItems,
        customerMessage: String(b.notes || `${resolvedItems.map((i) => i.productName).join(', ')}`),
        notes: String(b.notes || ''),
        mergeMode: 'append',
      });
      res.status(200).json({ ...merged, mergedIntoExisting: true });
      return;
    }

    const order = createOrderRecord({
      platform: b.platform === 'messenger' ? 'messenger' : 'whatsapp',
      source: 'manual',
      senderName: customerName || phone,
      customerName: customerName || 'কাস্টমার',
      phone,
      address,
      product,
      productName: productName || product?.name || 'পণ্য',
      quantity: Number(b.quantity || 1),
      items,
      deliveryArea,
      deliveryChargeOverride,
      courierDeliveryType,
      discount: discountValue ?? 0,
      advanceAmount:
        b.advanceAmount !== undefined &&
        b.advanceAmount !== null &&
        b.advanceAmount !== '' &&
        Number.isFinite(Number(b.advanceAmount)) &&
        Number(b.advanceAmount) >= 0
          ? Math.round(Number(b.advanceAmount))
          : undefined,
      paymentType: sanitizePaymentType(b.paymentType),
      paymentMethod: sanitizePaymentMethod(b.paymentMethod),
      customerProblem: String(b.customerProblem || ''),
      notes: String(b.notes || ''),
    });
    res.status(201).json(order);
  }

  function handleUpdateOrder(req: Request, res: Response) {
    const idx = store.orders.findIndex((o) => o.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'অর্ডার পাওয়া যায়নি।' });
      return;
    }
    const existing = store.orders[idx];
    const b = req.body ?? {};
    const status: OrderStatus = VALID_ORDER_STATUSES.includes(b.status) ? b.status : existing.status;

    const nextAddress = typeof b.address === 'string' ? b.address.trim().slice(0, 260) : existing.address;
    const nextArea: 'inside_dhaka' | 'outside_dhaka' =
      b.deliveryArea === 'inside_dhaka' || b.deliveryArea === 'outside_dhaka'
        ? b.deliveryArea
        : existing.deliveryArea || inferDeliveryArea(nextAddress);

    const nextItems = sanitizeOrderItems(b.items);
    let productId = existing.productId;
    let productName =
      typeof b.productName === 'string' && b.productName.trim() ? b.productName.trim().slice(0, 120) : existing.productName;
    let qty =
      b.quantity !== undefined
        ? Math.max(0.05, Math.min(999, Number((Number(b.quantity) || existing.quantity).toFixed(2))))
        : existing.quantity;
    let unitPrice =
      b.unitPrice !== undefined ? Math.max(0, Math.round(Number(b.unitPrice) || 0)) : existing.unitPrice;
    let itemsToSave: OrderItem[] | undefined = existing.items;
    let deliveryCharge =
      b.deliveryCharge !== undefined
        ? Math.max(0, Math.round(Number(b.deliveryCharge) || 0))
        : existing.deliveryCharge;
    let discount =
      b.discount !== undefined && b.discount !== null && b.discount !== ''
        ? Math.max(0, Math.round(Number(b.discount) || 0))
        : Math.max(0, Math.round(Number(existing.discount) || 0));
    let totalAmount = existing.totalAmount;

    if (nextItems) {
      itemsToSave = nextItems;
      const summary = summarizeOrderItems(nextItems);
      productId = summary.productId;
      productName = summary.productName;
      qty = summary.quantity;
      unitPrice = summary.unitPrice;
      if (b.deliveryCharge === undefined && (b.deliveryArea !== undefined || summary.subtotal > 0)) {
        deliveryCharge = computeDeliveryCharge({
          items: nextItems,
          products: store.products,
          deliveryArea: nextArea,
          settings: store.settings,
        }).charge;
      }
      discount = Math.min(summary.subtotal + deliveryCharge, discount);
      totalAmount = Math.max(0, summary.subtotal + deliveryCharge - discount);
    } else if (
      b.quantity !== undefined ||
      b.unitPrice !== undefined ||
      b.deliveryCharge !== undefined ||
      b.deliveryArea !== undefined ||
      b.discount !== undefined
    ) {
      const singleItems: OrderItem[] = [
        {
          productId,
          productName,
          quantity: qty,
          unitPrice,
        },
      ];
      if (b.deliveryCharge === undefined && b.deliveryArea !== undefined && unitPrice > 0) {
        deliveryCharge = computeDeliveryCharge({
          items: singleItems,
          products: store.products,
          deliveryArea: nextArea,
          settings: store.settings,
        }).charge;
      }
      const sub = unitPrice > 0 ? unitPrice * qty : 0;
      discount = Math.min(sub + deliveryCharge, discount);
      totalAmount = Math.max(0, sub + deliveryCharge - discount);
      itemsToSave = singleItems;
    }

    const updated: Order = {
      ...existing,
      updatedAt: new Date().toISOString(),
      status,
      customerName:
        typeof b.customerName === 'string' && b.customerName.trim()
          ? b.customerName.trim().slice(0, 80)
          : existing.customerName,
      phone: typeof b.phone === 'string' ? normalizePhoneField(b.phone) : existing.phone,
      address: nextAddress,
      productId,
      productName,
      quantity: qty,
      unitPrice,
      items: itemsToSave,
      deliveryArea: nextArea,
      deliveryCharge,
      discount,
      ...(() => {
        const hasAdvInput =
          b.advanceAmount !== undefined &&
          b.advanceAmount !== null &&
          b.advanceAmount !== '' &&
          Number.isFinite(Number(b.advanceAmount)) &&
          Number(b.advanceAmount) >= 0;
        const explicitType = sanitizePaymentType(b.paymentType);
        const isPresetSwitch =
          !hasAdvInput &&
          explicitType !== undefined &&
          explicitType !== 'partial';
        const pmt = resolveOrderPaymentBreakdown({
          totalAmount,
          deliveryCharge,
          advanceAmount: hasAdvInput
            ? Math.round(Number(b.advanceAmount))
            : isPresetSwitch
              ? undefined
              : existing.advanceAmount,
          paymentType: explicitType || existing.paymentType,
          paymentMethod: sanitizePaymentMethod(b.paymentMethod) || existing.paymentMethod,
        });
        return {
          advanceAmount: pmt.advanceAmount,
          paymentType: pmt.paymentType,
          paymentMethod: pmt.paymentMethod,
          codAmount: pmt.codAmount,
        };
      })(),
      totalAmount,
      courierName:
        typeof b.courierName === 'string' ? b.courierName.trim().slice(0, 80) : existing.courierName || '',
      courierDeliveryType:
        b.courierDeliveryType === '' || b.courierDeliveryType === null
          ? undefined
          : b.courierDeliveryType === 'home' || b.courierDeliveryType === 'point'
            ? b.courierDeliveryType
            : existing.courierDeliveryType,
      trackingCode:
        typeof b.trackingCode === 'string' ? b.trackingCode.trim().slice(0, 80) : existing.trackingCode || '',
      consignmentId:
        typeof b.consignmentId === 'string' ? b.consignmentId.trim().slice(0, 80) : existing.consignmentId || '',
      courierStatus:
        typeof b.courierStatus === 'string' ? b.courierStatus.trim().slice(0, 140) : existing.courierStatus || '',
      courierHold:
        b.courierHold !== undefined
          ? Boolean(b.courierHold)
          : status === 'delivered' || status === 'cancelled'
            ? false
            : Boolean(existing.courierHold),
      courierHoldReason:
        typeof b.courierHoldReason === 'string'
          ? b.courierHoldReason.trim().slice(0, 300)
          : b.courierHold === false
            ? ''
            : existing.courierHoldReason || '',
      courierSyncedAt:
        typeof b.courierSyncedAt === 'string'
          ? b.courierSyncedAt.trim().slice(0, 60)
          : existing.courierSyncedAt || '',
      courierBookedAt: (() => {
        if (b.courierBookedAt === '' || b.courierBookedAt === null) return '';
        if (typeof b.courierBookedAt === 'string' && b.courierBookedAt.trim()) {
          return b.courierBookedAt.trim().slice(0, 60);
        }
        const nextTracking =
          typeof b.trackingCode === 'string' ? b.trackingCode.trim() : existing.trackingCode || '';
        const nextConsignment =
          typeof b.consignmentId === 'string' ? b.consignmentId.trim() : existing.consignmentId || '';
        const hadCourier =
          existing.status === 'shipped' ||
          Boolean(existing.trackingCode?.trim() || existing.consignmentId?.trim());
        const nowBooked = status === 'shipped' || Boolean(nextTracking || nextConsignment);
        if (!hadCourier && nowBooked) {
          return new Date().toISOString();
        }
        return existing.courierBookedAt || '';
      })(),
      customerProblem:
        typeof b.customerProblem === 'string'
          ? b.customerProblem.trim().slice(0, 500)
          : existing.customerProblem || '',
      cancelRequested:
        b.cancelRequested !== undefined
          ? Boolean(b.cancelRequested)
          : status === 'cancelled'
            ? false
            : Boolean(existing.cancelRequested),
      cancelReason:
        typeof b.cancelReason === 'string'
          ? b.cancelReason.trim().slice(0, 300)
          : b.cancelRequested === false || status === 'cancelled'
            ? ''
            : existing.cancelReason || '',
      modificationNote:
        typeof b.modificationNote === 'string'
          ? b.modificationNote.trim().slice(0, 300)
          : existing.modificationNote || '',
      notes: typeof b.notes === 'string' ? b.notes.trim().slice(0, 300) : existing.notes,
    };
    store.orders[idx] = updated;
    if (existing.status !== 'cancelled' && updated.status === 'cancelled') {
      const restored = restoreCancelledOrder(store.inventoryConfig, updated, store.products);
      if (restored.changed) store.inventoryConfig = restored.config;
    } else if (existing.status === 'cancelled' && updated.status !== 'cancelled') {
      const deducted = applyOrderDeduction(store.inventoryConfig, updated, store.products);
      if (deducted.changed) store.inventoryConfig = deducted.config;
    }
    const orderChanges: string[] = [];
    if (existing.status !== updated.status) {
      orderChanges.push(`স্ট্যাটাস ${existing.status}→${updated.status}`);
    }
    if ((existing.totalAmount || 0) !== (updated.totalAmount || 0)) {
      orderChanges.push(`বিল ৳${existing.totalAmount}→৳${updated.totalAmount}`);
    }
    if ((existing.advanceAmount || 0) !== (updated.advanceAmount || 0)) {
      orderChanges.push(`অ্যাডভান্স ৳${existing.advanceAmount || 0}→৳${updated.advanceAmount || 0}`);
    }
    if ((existing.discount || 0) !== (updated.discount || 0)) {
      orderChanges.push(`ছাড় ৳${existing.discount || 0}→৳${updated.discount || 0}`);
    }
    if ((existing.consignmentId || '') !== (updated.consignmentId || '') && updated.consignmentId) {
      orderChanges.push(`কুরিয়ার CN: ${updated.consignmentId}`);
    }
    if (orderChanges.length > 0) {
      appendAuditLog({
        area: 'orders',
        action: 'update',
        req,
        summary: `অর্ডার ${updated.orderCode} আপডেট: ${orderChanges.join(', ')}`,
      });
    }
    saveStore();
    res.json(updated);
  }

  function handleDeleteOrder(req: Request, res: Response) {
    const targetId = String(req.params.id || '').trim();
    const targetOrder = store.orders.find((o) => o.id === targetId);
    const before = store.orders.length;
    store.orders = store.orders.filter((o) => o.id !== targetId);
    if (store.orders.length === before) {
      res.status(404).json({ error: 'অর্ডার পাওয়া যায়নি।' });
      return;
    }
    store.deletedOrderIds = Array.from(
      new Set([...(store.deletedOrderIds || []), targetId])
    ).slice(-500);
    appendAuditLog({
      area: 'orders',
      action: 'delete',
      req,
      summary: `অর্ডার মুছে ফেলা: ${targetOrder?.orderCode || targetId}`,
      beforeSummary: targetOrder
        ? `${targetOrder.customerName} (${targetOrder.phone}) — ৳${targetOrder.totalAmount}`
        : undefined,
    });
    saveStore();
    res.json({ ok: true });
  }

  app.get('/api/orders', handleListOrders);
  app.post('/api/orders', handleCreateOrder);
  app.post('/api/orders/parse-paragraph', async (req: Request, res: Response) => {
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 3000) : '';
    if (rawText.length < 4) {
      res.status(400).json({ error: 'কাস্টমারের তথ্যসহ প্যারাগ্রাফ লিখুন বা পেস্ট করুন।' });
      return;
    }

    const extractLabeled = (patterns: RegExp[]): string => {
      for (const re of patterns) {
        const m = rawText.match(re);
        if (m?.[1]?.trim()) return m[1].trim();
      }
      return '';
    };

    const asciiText = bnDigitsToAscii(rawText);
    let customerName = cleanParsedCustomerName(
      extractLabeled([
        /(?:^|[\n,;])[\s•\-*]*?(?:কাস্টমার(?:ের)?\s*নাম|নাম|name)\s*[:\-–=]?\s+([^\n,;|।]+)/i,
        /(?:নাম|name|কাস্টমার)\s*[:\-–=]\s*([^\n,;|।]+)/i,
      ])
    );
    let phone = extractPhoneFromText(rawText) || '';
    let address = cleanParsedAddress(
      extractLabeled([
        /(?:^|[\n,;\s])[\s•\-*]*?(?:ডেলিভারি\s*ঠিকানা|ঠিকানা|address|লোকেশন|location)\s*[:\-–=]?\s+([^\n।]+)/i,
        /(?:ঠিকানা|address|ডেলিভারি\s*ঠিকানা|লোকেশন|location)\s*[:\-–=]\s*([^\n।]+)/i,
      ])
    );
    let notes = extractLabeled([
      /(?:^|[\n,;])[\s•\-*]*?(?:বিশেষ\s*নোট|নোট|note|সমস্যা|মন্তব্য)\s*[:\-–=]\s*([^\n]+)/i,
    ]);
    let customDeliveryCharge: number | null = null;
    const deliveryMatch = asciiText.match(
      /(?:ডেলিভারি(?:\s*চার্জ)?|delivery(?:\s*charge)?)\s*[:\-–=]?\s*(?:৳|tk\.?\s*)?(\d{1,4})/i
    );
    if (deliveryMatch?.[1]) {
      const dc = Number(deliveryMatch[1]);
      if (Number.isFinite(dc) && dc >= 0 && dc <= 5000) customDeliveryCharge = Math.round(dc);
    }
    let discountAmount = 0;
    const discountMatch = asciiText.match(
      /(?:ডিসকাউন্ট|ছাড়|ছার|discount|ডিসকাউন্ড)\s*[:\-–=]?\s*(?:৳|tk\.?\s*)?(\d{1,5})/i
    );
    if (discountMatch?.[1]) {
      const d = Number(discountMatch[1]);
      if (Number.isFinite(d) && d > 0 && d <= 100000) discountAmount = Math.round(d);
    }

    // Deterministic product extraction using real catalog & MOQ pricing
    const advMoq = getAdvancedOptionsFromSettings(store.settings);
    const parsedLocalItems = extractOrderItemsFromText(rawText, store.products, advMoq.moqDefaultMinKg);
    let items: OrderItem[] = parsedLocalItems.map((it) => ({
      productId: it.product.id,
      productName: it.product.name,
      quantity: it.quantity,
      unitPrice: it.unitPrice,
    }));

    let usedAi = false;
    const needsAi =
      Boolean(process.env.GEMINI_API_KEY?.trim()) &&
      (!customerName || !address || items.length === 0 || !phone);

    if (needsAi) {
      try {
        const catalogShort = store.products
          .slice(0, 60)
          .map((p) => {
            const spec = parseProductMoqSpec(p);
            const varStr =
              spec.variations.length > 0
                ? ` | ভেরিয়েন্ট: ${spec.variations.map((v) => `${v.label}=৳${v.price || spec.unitPrice}`).join(', ')}`
                : '';
            return `- id:${p.id} | ${p.name} | ৳${spec.unitPrice}/${spec.unitLabelBn}${varStr}`;
          })
          .join('\n');
        const aiRes = await getAiClient().interactions.create({
          model: 'gemini-4-hydrogen',
          input: `নিচের প্যারাগ্রাফ থেকে অর্ডারের তথ্য নির্ভুলভাবে বের করুন:\n\n${rawText}`,
          system_instruction: `আপনি একজন নির্ভুল অর্ডার ডেটা এক্সট্রাক্টর। ক্যাটালগ থেকে প্রোডাক্ট ম্যাচ করুন এবং বাংলায় JSON দিন:\n${catalogShort}\n\nনিয়ম:\n- ফোন নম্বর অবশ্যই ইংরেজি 11 ডিজিট (01XXXXXXXXX) দিন।\n- ক্যাটালগের সাথে মিললে সঠিক productId এবং প্রতি ইউনিটের (কেজি/লিটার/পিস) দাম unitPrice দিন (কোনো পণ্যের ভেরিয়েন্ট প্যাক দাম থাকলে প্যাকেজ দাম ÷ পরিমাণ দিন)।\n- প্যারাগ্রাফে কোনো ডেলিভারি চার্জ লেখা থাকলে customDeliveryCharge দিন, নাহলে null দিন।`,
          generation_config: { thinking_level: 'low' },
          store: false,
          response_format: {
            type: 'object',
            schema: {
              type: 'object',
              properties: {
                customerName: { type: ['string', 'null'] },
                phone: { type: ['string', 'null'] },
                address: { type: ['string', 'null'] },
                deliveryArea: {
                  type: ['string', 'null'],
                  enum: ['inside_dhaka', 'outside_dhaka', 'unknown', null],
                },
                customDeliveryCharge: { type: ['number', 'null'] },
                notes: { type: ['string', 'null'] },
                items: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      productId: { type: ['string', 'null'] },
                      productName: { type: 'string' },
                      quantity: { type: 'number' },
                      unitPrice: { type: 'number' },
                    },
                    required: ['productName', 'quantity'],
                  },
                },
              },
              required: ['items'],
            },
          },
        });
        const rawOut = aiRes.output_text?.trim();
        if (rawOut) {
          const parsedAi = JSON.parse(rawOut) as {
            customerName?: string | null;
            phone?: string | null;
            address?: string | null;
            deliveryArea?: 'inside_dhaka' | 'outside_dhaka' | 'unknown' | null;
            customDeliveryCharge?: number | null;
            notes?: string | null;
            items?: Array<{
              productId?: string | null;
              productName: string;
              quantity: number;
              unitPrice?: number;
            }>;
          };
          usedAi = true;
          if (!customerName && parsedAi.customerName?.trim()) {
            customerName = parsedAi.customerName.trim().slice(0, 80);
          }
          if (!phone && parsedAi.phone?.trim()) {
            phone = normalizePhoneField(parsedAi.phone.trim());
          }
          if (!address && parsedAi.address?.trim()) {
            address = parsedAi.address.trim().slice(0, 260);
          }
          if (!notes && parsedAi.notes?.trim()) {
            notes = parsedAi.notes.trim().slice(0, 260);
          }
          if (
            customDeliveryCharge === null &&
            typeof parsedAi.customDeliveryCharge === 'number' &&
            Number.isFinite(parsedAi.customDeliveryCharge) &&
            parsedAi.customDeliveryCharge >= 0
          ) {
            customDeliveryCharge = Math.round(parsedAi.customDeliveryCharge);
          }
          if (items.length === 0 && Array.isArray(parsedAi.items) && parsedAi.items.length > 0) {
            items = parsedAi.items
              .filter((it) => it && String(it.productName || '').trim())
              .map((it) => {
                const matchedProd =
                  (it.productId ? store.products.find((p) => p.id === it.productId) : null) ||
                  findBestMatchingProduct(it.productName, store.products, 4)?.product ||
                  null;
                const qty = Math.round(Math.max(0.05, Math.min(500, Number(it.quantity) || 1)) * 1000) / 1000;
                const spec = matchedProd ? parseProductMoqSpec(matchedProd) : null;
                const catalogPrice = spec
                  ? resolveVariantPriceForCartItem(spec, qty, `${rawText} ${it.productName}`).unitPrice
                  : matchedProd
                    ? matchedProd.price
                    : Math.max(0, Number(it.unitPrice) || 0);
                return {
                  productId: matchedProd ? matchedProd.id : null,
                  productName: matchedProd ? matchedProd.name : String(it.productName).trim().slice(0, 120),
                  quantity: qty,
                  unitPrice:
                    catalogPrice > 0
                      ? catalogPrice
                      : Math.max(0, Math.round((Number(it.unitPrice) || 0) * 100) / 100),
                };
              });
          }
        }
      } catch {
        // Fallback smoothly to deterministic result
      }
    }

    // Also try line-based fallback for missing name/address if still blank
    if (!address && rawText.length >= 6) {
      const cleanedAddr = stripBdPhonesFromText(rawText)
        .replace(/(?:নাম|name|ফোন|মোবাইল|phone)\s*[:\-–=]\s*[^\n,]+/gi, '')
        .replace(/\n+/g, ', ')
        .trim();
      if (cleanedAddr.length >= 6 && cleanedAddr.length <= 200) {
        address = cleanedAddr;
      }
    }

    // Final safety cleanup on parsed name/address (handles both regex and AI outputs)
    customerName = cleanParsedCustomerName(customerName);
    address = cleanParsedAddress(address);

    const deliveryArea = inferDeliveryArea(address || rawText);
    const subtotal = Math.round(
      items.reduce((sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0), 0)
    );
    const deliveryCalc = computeDeliveryCharge({
      items,
      products: store.products,
      deliveryArea,
      settings: store.settings,
    });
    const deliveryCharge = customDeliveryCharge !== null ? customDeliveryCharge : deliveryCalc.charge;
    const cappedDiscount = Math.min(subtotal + deliveryCharge, Math.max(0, discountAmount));
    const totalAmount = Math.max(0, subtotal + deliveryCharge - cappedDiscount);

    const warnings: string[] = [];
    if (!customerName) warnings.push('কাস্টমারের নাম পাওয়া যায়নি — নিচে লিখে দিন।');
    if (!phone || phone.replace(/\D+/g, '').length < 10) warnings.push('সঠিক মোবাইল নম্বর পাওয়া যায়নি।');
    if (!address || address.length < 5) warnings.push('ঠিকানা অসম্পূর্ণ — যাচাই করে নিন।');
    if (items.length === 0) warnings.push('প্যারাগ্রাফে কোনো ক্যাটালগ প্রোডাক্ট মেলেনি — নিচে থেকে সিলেক্ট বা যোগ করুন।');

    const detectedPointDelivery =
      /(পয়েন্ট\s*ডেলিভারি|পয়েন্ট\s*ডেলিভারি|পয়েন্ট\s*বুকিং|পাইকারি|হোলসেল|point\s*delivery|wholesale|অফলাইন\s*বুকিং)/i.test(
        rawText
      );

    res.json({
      customerName: customerName.slice(0, 80),
      phone: normalizePhoneField(phone),
      address: address.slice(0, 260),
      deliveryArea,
      courierDeliveryType: detectedPointDelivery ? 'point' : 'home',
      deliveryCharge,
      discount: cappedDiscount,
      customDeliveryCharge: customDeliveryCharge !== null,
      deliveryReasonLabel:
        customDeliveryCharge !== null
          ? 'প্যারাগ্রাফ থেকে নির্ধারিত চার্জ'
          : detectedPointDelivery
            ? 'পয়েন্ট / পাইকারি ডেলিভারি শনাক্ত হয়েছে'
            : deliveryCalc.reasonLabel,
      items,
      subtotal,
      totalAmount,
      notes: notes.slice(0, 260),
      usedAi,
      warnings,
    });
  });
  app.put('/api/orders/:id', handleUpdateOrder);
  app.delete('/api/orders/:id', handleDeleteOrder);

  // Bulk order status update
  app.post('/api/orders/bulk-status', (req: Request, res: Response) => {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const idSet = new Set(rawIds.map((id: unknown) => String(id || '').trim()).filter(Boolean));
    const status = String(req.body?.status || '') as OrderStatus;
    if (idSet.size === 0 || !VALID_ORDER_STATUSES.includes(status)) {
      res.status(400).json({ error: 'সঠিক অর্ডার এবং স্ট্যাটাস নির্বাচন করুন।' });
      return;
    }
    const rawNowMs = Date.now();
    const prevMaxMs = store.orders.reduce((max, item) => {
      const t = item.courierBookedAt ? Date.parse(item.courierBookedAt) : 0;
      return Number.isFinite(t) && t > max ? t : max;
    }, 0);
    const baseNowMs = Math.max(rawNowMs, prevMaxMs + 1);
    const nowIso = new Date(rawNowMs).toISOString();
    let shipOffset = 0;
    let updatedCount = 0;
    store.orders = store.orders.map((o) => {
      if (!idSet.has(o.id)) return o;
      updatedCount += 1;
      const transitioningToShipped = o.status !== 'shipped' && status === 'shipped';
      const bookedAt = transitioningToShipped
        ? new Date(baseNowMs + shipOffset++).toISOString()
        : o.courierBookedAt || '';
      const updatedOrder: Order = {
        ...o,
        status,
        ...(bookedAt ? { courierBookedAt: bookedAt } : {}),
        cancelRequested: status === 'cancelled' ? false : o.cancelRequested,
        updatedAt: nowIso,
      };
      if (o.status !== 'cancelled' && status === 'cancelled') {
        const restored = restoreCancelledOrder(store.inventoryConfig, updatedOrder, store.products);
        if (restored.changed) store.inventoryConfig = restored.config;
      } else if (o.status === 'cancelled' && status !== 'cancelled') {
        const deducted = applyOrderDeduction(store.inventoryConfig, updatedOrder, store.products);
        if (deducted.changed) store.inventoryConfig = deducted.config;
      }
      return updatedOrder;
    });
    saveStore();
    res.json({ ok: true, updatedCount, orders: store.orders });
  });

  // Bulk delete orders
  app.post('/api/orders/bulk-delete', (req: Request, res: Response) => {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const idSet = new Set(rawIds.map((id: unknown) => String(id || '').trim()).filter(Boolean));
    if (idSet.size === 0) {
      res.status(400).json({ error: 'মুছতে অন্তত একটি অর্ডার সিলেক্ট করুন।' });
      return;
    }
    const deletedIds = store.orders.filter((o) => idSet.has(o.id)).map((o) => o.id);
    store.orders = store.orders.filter((o) => !idSet.has(o.id));
    store.deletedOrderIds = Array.from(
      new Set([...(store.deletedOrderIds || []), ...deletedIds])
    ).slice(-500);
    saveStore();
    res.json({ ok: true, deletedIds, deletedCount: deletedIds.length, orders: store.orders });
  });

  // Bulk dispatch selected orders to Steadfast / Pathao / RedX courier API
  app.post('/api/orders/bulk-dispatch-courier', async (req: Request, res: Response) => {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const uniqueIds = Array.from(
      new Set(rawIds.map((id: unknown) => String(id || '').trim()).filter(Boolean))
    ) as string[];
    if (uniqueIds.length === 0) {
      res.status(400).json({ error: 'কুরিয়ারে পাঠাতে অন্তত একটি অর্ডার সিলেক্ট করুন।' });
      return;
    }
    const requested = String(req.body?.provider || '').trim().toLowerCase();
    const validProviders: CourierProviderId[] = ['steadfast', 'pathao', 'redx'];
    const provider: CourierProviderId = validProviders.includes(requested as CourierProviderId)
      ? (requested as CourierProviderId)
      : store.integrations.couriers.defaultCourier;
    const rawDeliveryType = String(req.body?.deliveryType || '').trim().toLowerCase();
    const deliveryType: 'home' | 'point' = rawDeliveryType === 'point' ? 'point' : 'home';
    const deliveryTypeLabel = deliveryType === 'point' ? 'পয়েন্ট ডেলিভারি' : 'হোম ডেলিভারি';

    const succeeded: Array<{
      orderCode: string;
      trackingCode: string;
      consignmentId: string;
      courierName: string;
      deliveryType: 'home' | 'point';
      codAmountSent: number;
      advanceAmount: number;
    }> = [];
    const skipped: Array<{ orderCode: string; reason: string }> = [];
    const failed: Array<{ orderCode: string; error: string }> = [];

    for (const id of uniqueIds.slice(0, 50)) {
      const idx = store.orders.findIndex((o) => o.id === id);
      if (idx === -1) continue;
      const order = store.orders[idx];
      if (order.status === 'cancelled') {
        skipped.push({ orderCode: order.orderCode, reason: 'বাতিল অর্ডার' });
        continue;
      }
      if (order.trackingCode?.trim()) {
        skipped.push({ orderCode: order.orderCode, reason: `ইতিমধ্যে পাঠানো (${order.trackingCode})` });
        continue;
      }
      try {
        const result = await dispatchOrderViaCourierApi(
          store.integrations,
          provider,
          order,
          store.products,
          deliveryType
        );
        const statusWithMode = `${result.courierStatus} · ${deliveryTypeLabel}`.slice(0, 120);
        const rawNowMs = Date.now();
        const prevMaxMs = store.orders.reduce((max, item) => {
          const t = item.courierBookedAt ? Date.parse(item.courierBookedAt) : 0;
          return Number.isFinite(t) && t > max ? t : max;
        }, 0);
        const nowIso = new Date(Math.max(rawNowMs, prevMaxMs + 1)).toISOString();
        const updated: Order = {
          ...order,
          codAmount: result.codAmountSent,
          advanceAmount: result.advanceAmount,
          paymentType: result.paymentType,
          courierName: result.courierName,
          courierDeliveryType: deliveryType,
          trackingCode: result.trackingCode,
          consignmentId: result.consignmentId || '',
          courierStatus: statusWithMode,
          courierHold: false,
          courierHoldReason: '',
          courierSyncedAt: nowIso,
          courierBookedAt: nowIso,
          status: order.status === 'pending' || order.status === 'confirmed' ? 'shipped' : order.status,
          updatedAt: nowIso,
        };
        store.orders[idx] = updated;
        succeeded.push({
          orderCode: updated.orderCode,
          trackingCode: result.trackingCode,
          consignmentId: result.consignmentId || '',
          courierName: result.courierName,
          deliveryType,
          codAmountSent: result.codAmountSent,
          advanceAmount: result.advanceAmount,
        });
      } catch (err) {
        failed.push({
          orderCode: order.orderCode,
          error: err instanceof Error ? err.message : 'কুরিয়ার ত্রুটি',
        });
      }
    }

    saveStore();
    if (
      succeeded.length > 0 &&
      store.integrations.telegram.enabled &&
      store.integrations.telegram.notifyOnCourierDispatch &&
      store.integrations.telegram.botToken &&
      store.integrations.telegram.chatId
    ) {
      const summaryMsg = [
        `🚚 বাল্ক কুরিয়ার ডিসপ্যাচ (${deliveryTypeLabel}) — ${store.settings.shopName}`,
        `সফল: ${succeeded.length}টি | স্কিপ: ${skipped.length}টি | ব্যর্থ: ${failed.length}টি`,
        ...succeeded.slice(0, 12).map((s) => {
          const codTag =
            s.codAmountSent === 0 && s.advanceAmount > 0
              ? 'COD ৳0 (ফুল পেইড)'
              : `COD ৳${s.codAmountSent}`;
          return s.consignmentId
            ? `• ${s.orderCode} → #${s.consignmentId} (${s.courierName} · ${codTag})`
            : `• ${s.orderCode} (${s.courierName} · ${codTag})`;
        }),
      ].join('\n');
      void sendTelegramAlert(store.integrations, summaryMsg).then(() => saveStore());
    }

    res.json({
      ok: true,
      succeeded,
      skipped,
      failed,
      orders: store.orders,
    });
  });

  // Dispatch an order directly to Steadfast / Pathao / RedX API and store real CN/tracking code
  app.post('/api/orders/:id/dispatch-courier', async (req: Request, res: Response) => {
    const idx = store.orders.findIndex((o) => o.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'অর্ডার পাওয়া যায়নি।' });
      return;
    }
    const order = store.orders[idx];
    const requested = String(req.body?.provider || '').trim().toLowerCase();
    const validProviders: CourierProviderId[] = ['steadfast', 'pathao', 'redx'];
    const provider: CourierProviderId = validProviders.includes(requested as CourierProviderId)
      ? (requested as CourierProviderId)
      : store.integrations.couriers.defaultCourier;
    const rawDeliveryType = String(req.body?.deliveryType || '').trim().toLowerCase();
    const deliveryType: 'home' | 'point' = rawDeliveryType === 'point' ? 'point' : 'home';
    const deliveryTypeLabel = deliveryType === 'point' ? 'পয়েন্ট ডেলিভারি' : 'হোম ডেলিভারি';

    const rawBody = (req.body || {}) as Record<string, unknown>;
    const hasAdvInput =
      rawBody.advanceAmount !== undefined &&
      rawBody.advanceAmount !== null &&
      rawBody.advanceAmount !== '' &&
      Number.isFinite(Number(rawBody.advanceAmount)) &&
      Number(rawBody.advanceAmount) >= 0;
    const explicitType = sanitizePaymentType(rawBody.paymentType);
    const explicitMethod = sanitizePaymentMethod(rawBody.paymentMethod);
    const isPresetSwitch =
      !hasAdvInput &&
      explicitType !== undefined &&
      explicitType !== 'partial';
    const paymentForDispatch = resolveOrderPaymentBreakdown({
      totalAmount: order.totalAmount || 0,
      deliveryCharge: order.deliveryCharge || 0,
      advanceAmount: hasAdvInput
        ? Math.round(Number(rawBody.advanceAmount))
        : isPresetSwitch
          ? undefined
          : order.advanceAmount,
      paymentType: explicitType || order.paymentType,
      paymentMethod: explicitMethod || order.paymentMethod,
      codAmount: hasAdvInput || explicitType ? undefined : order.codAmount,
    });
    const orderForDispatch: Order = {
      ...order,
      advanceAmount: paymentForDispatch.advanceAmount,
      paymentType: paymentForDispatch.paymentType,
      paymentMethod: paymentForDispatch.paymentMethod,
      codAmount: paymentForDispatch.codAmount,
    };

    try {
      const result = await dispatchOrderViaCourierApi(
        store.integrations,
        provider,
        orderForDispatch,
        store.products,
        deliveryType
      );
      const statusWithMode = `${result.courierStatus} · ${deliveryTypeLabel}`.slice(0, 120);
      const rawNowMs = Date.now();
      const prevMaxMs = store.orders.reduce((max, item) => {
        const t = item.courierBookedAt ? Date.parse(item.courierBookedAt) : 0;
        return Number.isFinite(t) && t > max ? t : max;
      }, 0);
      const nowIso = new Date(Math.max(rawNowMs, prevMaxMs + 1)).toISOString();
      const updated: Order = {
        ...orderForDispatch,
        courierName: result.courierName,
        courierDeliveryType: deliveryType,
        trackingCode: result.trackingCode,
        consignmentId: result.consignmentId || '',
        courierStatus: statusWithMode,
        courierHold: false,
        courierHoldReason: '',
        courierSyncedAt: nowIso,
        courierBookedAt: nowIso,
        status: order.status === 'pending' || order.status === 'confirmed' ? 'shipped' : order.status,
        updatedAt: nowIso,
      };
      store.orders[idx] = updated;
      saveStore();
      if (
        store.integrations.telegram.enabled &&
        store.integrations.telegram.notifyOnCourierDispatch &&
        store.integrations.telegram.botToken &&
        store.integrations.telegram.chatId
      ) {
        const codLine =
          result.codAmountSent === 0 && result.advanceAmount > 0
            ? `COD বিল: ৳0 (ফুল প্রিপেইড · অগ্রিম ৳${result.advanceAmount})`
            : result.advanceAmount > 0
              ? `COD বিল: ৳${result.codAmountSent} (মোট ৳${updated.totalAmount} · অগ্রিম ৳${result.advanceAmount})`
              : `COD বিল: ৳${result.codAmountSent}`;
        const tgMsg = [
          `🚚 কুরিয়ারে পাঠানো হয়েছে — ${store.settings.shopName}`,
          `অর্ডার নং: ${updated.orderCode}`,
          `কাস্টমার: ${updated.customerName} (${updated.phone})`,
          `কুরিয়ার: ${result.courierName} (${deliveryTypeLabel})`,
          updated.consignmentId ? `পার্সেল / কনসাইনমেন্ট ID: #${updated.consignmentId}` : '',
          `স্ট্যাটাস: ${result.courierStatus}`,
          codLine,
        ]
          .filter(Boolean)
          .join('\n');
        void sendTelegramAlert(store.integrations, tgMsg).then(() => saveStore());
      }
      res.json({ ok: true, order: updated, dispatch: result });
    } catch (err) {
      saveStore();
      const msg = err instanceof Error ? err.message : 'কুরিয়ারে পাঠাতে সমস্যা হয়েছে।';
      res.status(400).json({ error: msg });
    }
  });

  // Pre-courier customer risk & delivery ratio checker (own shop + Steadfast + optional Multi-Courier aggregator)
  const fraudCheckCache = new Map<
    string,
    {
      expiresAt: number;
      steadfast: Awaited<ReturnType<typeof fetchSteadfastFraudCheck>>;
      multi: Awaited<ReturnType<typeof fetchMultiCourierFraudCheck>>;
    }
  >();

  function normalizeCheckPhone11(raw: string): string {
    const digits = String(raw || '')
      .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
      .replace(/\D+/g, '');
    if (!digits) return '';
    return digits.length >= 11
      ? digits.startsWith('880')
        ? `0${digits.slice(3)}`
        : digits.slice(-11)
      : digits;
  }

  async function buildCustomerCourierCheck(phone11: string, forceFresh = false) {
    const matching = store.orders.filter((o) => {
      const op11 = normalizeCheckPhone11(o.phone || '');
      return op11 && op11 === phone11;
    });

    let delivered = 0;
    let inTransit = 0;
    let cancelled = 0;
    let pending = 0;
    let totalSpent = 0;
    for (const o of matching) {
      if (o.status === 'delivered') {
        delivered++;
        totalSpent += Math.max(0, Math.round(Number(o.totalAmount) || 0));
      } else if (o.status === 'shipped') {
        inTransit++;
      } else if (o.status === 'cancelled') {
        cancelled++;
      } else {
        pending++;
      }
    }
    const shopDecided = delivered + cancelled;
    const shopSuccessRate = shopDecided > 0 ? Math.round((delivered / shopDecided) * 1000) / 10 : null;
    const shopCancelRate =
      shopSuccessRate !== null ? Math.round(Math.max(0, 100 - shopSuccessRate) * 10) / 10 : null;
    const latest = [...matching].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];

    const shopHistory = {
      totalOrders: matching.length,
      delivered,
      inTransit,
      cancelled,
      pending,
      totalSpent,
      successRate: shopSuccessRate,
      cancelRate: shopCancelRate,
      lastOrderCode: latest?.orderCode || null,
      lastOrderDate: latest?.createdAt || null,
    };

    const prevCached = fraudCheckCache.get(phone11);
    const cached = !forceFresh ? prevCached : undefined;
    let steadfast: Awaited<ReturnType<typeof fetchSteadfastFraudCheck>>;
    let multi: Awaited<ReturnType<typeof fetchMultiCourierFraudCheck>>;
    if (cached && cached.expiresAt > Date.now()) {
      steadfast = cached.steadfast;
      multi = cached.multi;
    } else {
      const [sfRes, mcRes] = await Promise.all([
        fetchSteadfastFraudCheck(store.integrations, phone11),
        fetchMultiCourierFraudCheck(store.integrations, phone11),
      ]);
      // If Steadfast is temporarily rate-limited, keep any previously fetched valid result instead of showing an error
      steadfast =
        sfRes.rateLimited && prevCached?.steadfast?.available
          ? prevCached.steadfast
          : sfRes;
      multi = mcRes;
      const sfCacheable = steadfast.available || !steadfast.configured;
      const mcCacheable = multi.available || !multi.configured;
      if (sfCacheable && mcCacheable) {
        fraudCheckCache.set(phone11, {
          expiresAt: Date.now() + 6 * 60 * 60 * 1000,
          steadfast,
          multi,
        });
      } else if (steadfast.available || (multi.available && !sfRes.rateLimited)) {
        fraudCheckCache.set(phone11, {
          expiresAt: Date.now() + 15 * 60 * 1000,
          steadfast,
          multi,
        });
      }
    }

    // Build deduplicated external courier breakdown (never double-count Steadfast)
    const breakdownMap = new Map<string, CourierBreakdownItem>();
    if (multi.available) {
      for (const item of multi.couriers) {
        breakdownMap.set(item.key, { ...item });
      }
    }
    const sfHasCounts =
      steadfast.available && (steadfast.delivered > 0 || steadfast.cancelled > 0 || steadfast.totalParcels > 0);
    const sfHasScoreOnly =
      steadfast.available && !sfHasCounts && steadfast.successRate !== null;

    if (sfHasCounts) {
      const existingSf = breakdownMap.get('steadfast');
      if (!existingSf || steadfast.totalParcels >= existingSf.totalParcels) {
        breakdownMap.set('steadfast', {
          key: 'steadfast',
          name: 'Steadfast',
          totalParcels: steadfast.totalParcels,
          delivered: steadfast.delivered,
          cancelled: steadfast.cancelled,
          successRate: steadfast.successRate,
          cancelRate: steadfast.cancelRate,
        });
      }
    }

    const couriers = Array.from(breakdownMap.values()).sort(
      (a, b) => b.totalParcels - a.totalParcels
    );

    const extDelivered =
      couriers.length > 0
        ? couriers.reduce((s, c) => s + c.delivered, 0)
        : multi.available
          ? multi.delivered
          : steadfast.available
            ? steadfast.delivered
            : 0;
    const extCancelled =
      couriers.length > 0
        ? couriers.reduce((s, c) => s + c.cancelled, 0)
        : multi.available
          ? multi.cancelled
          : steadfast.available
            ? steadfast.cancelled
            : 0;
    const extTotalParcels =
      couriers.length > 0
        ? couriers.reduce((s, c) => s + c.totalParcels, 0)
        : Math.max(extDelivered + extCancelled, multi.available ? multi.totalParcels : steadfast.available ? steadfast.totalParcels : 0);
    const extDecided = extDelivered + extCancelled;
    const extSuccessRate =
      extDecided > 0
        ? Math.round((extDelivered / extDecided) * 1000) / 10
        : sfHasScoreOnly
          ? steadfast.successRate
          : null;
    const extCancelRate =
      extSuccessRate !== null ? Math.round(Math.max(0, 100 - extSuccessRate) * 10) / 10 : null;

    const totalDeliveredAll = extDelivered + delivered;
    const totalCancelledAll = extCancelled + cancelled;
    const totalDecidedAll = totalDeliveredAll + totalCancelledAll;
    const combinedSuccessRate =
      totalDecidedAll > 0
        ? Math.round((totalDeliveredAll / totalDecidedAll) * 1000) / 10
        : sfHasScoreOnly
          ? steadfast.successRate
          : null;
    const combinedCancelRate =
      combinedSuccessRate !== null ? Math.round(Math.max(0, 100 - combinedSuccessRate) * 10) / 10 : null;

    let riskLevel: 'new' | 'safe' | 'caution' | 'high_risk' = 'new';
    let advice = 'নতুন কাস্টমার — পাঠানোর আগে ফোনে কনফার্ম করে নিন।';
    if (combinedSuccessRate === null) {
      riskLevel = 'new';
      advice = 'নতুন কাস্টমার — পূর্বের কুরিয়ার রেকর্ড নেই, কনফার্ম কল করে পাঠাতে পারেন।';
    } else if (
      combinedSuccessRate >= 80 &&
      !(totalCancelledAll >= 3 && combinedCancelRate !== null && combinedCancelRate >= 20)
    ) {
      riskLevel = 'safe';
      advice = 'বিশ্বস্ত কাস্টমার — নিরাপদে ক্যাশ অন ডেলিভারিতে পাঠানো যাবে।';
    } else if (combinedSuccessRate >= 55) {
      riskLevel = 'caution';
      advice = 'ক্যানসেল ইতিহাস আছে — পাঠানোর আগে কল কনফার্ম বা ডেলিভারি চার্জ অগ্রিম নেওয়ার পরামর্শ।';
    } else {
      riskLevel = 'high_risk';
      advice = 'উচ্চ ঝুঁকিপূর্ণ! ডেলিভারি চার্জ অগ্রিম না নিয়ে ক্যাশ অন ডেলিভারিতে না পাঠানোর পরামর্শ।';
    }

    return {
      phone: phone11,
      checkedAt: new Date().toISOString(),
      riskLevel,
      advice,
      combined: {
        totalParcels: extTotalParcels + matching.length,
        totalDelivered: totalDeliveredAll,
        totalCancelled: totalCancelledAll,
        totalDecided: totalDecidedAll,
        successRate: combinedSuccessRate,
        cancelRate: combinedCancelRate,
      },
      allCouriers: {
        totalParcels: extTotalParcels,
        delivered: extDelivered,
        cancelled: extCancelled,
        successRate: extSuccessRate,
        cancelRate: extCancelRate,
        couriersCount: couriers.length,
      },
      couriers,
      shopHistory,
      steadfast,
      sources: {
        multiCourierConfigured: multi.configured,
        multiCourierAvailable: multi.available,
        multiCourierMessage: multi.message || '',
        steadfastConfigured: steadfast.configured,
        steadfastAvailable: steadfast.available,
        steadfastMessage: steadfast.message || '',
      },
    };
  }

  app.get('/api/courier/customer-check', async (req: Request, res: Response) => {
    const phone11 = normalizeCheckPhone11(String(req.query.phone || '').trim());
    if (!phone11 || phone11.length < 10) {
      res.status(400).json({ error: 'সঠিক মোবাইল নম্বর দিন।' });
      return;
    }
    const forceFresh = String(req.query.refresh || '') === '1';
    const data = await buildCustomerCourierCheck(phone11, forceFresh);
    res.json(data);
  });

  app.post('/api/courier/customer-check-batch', async (req: Request, res: Response) => {
    const rawPhones = Array.isArray(req.body?.phones) ? req.body.phones : [];
    const forceFresh = Boolean(req.body?.refresh);
    const uniquePhones: string[] = [];
    const seen = new Set<string>();
    for (const p of rawPhones) {
      const p11 = normalizeCheckPhone11(String(p || ''));
      if (p11.length >= 10 && !seen.has(p11)) {
        seen.add(p11);
        uniquePhones.push(p11);
      }
      if (uniquePhones.length >= 12) break;
    }
    if (uniquePhones.length === 0) {
      res.json({ results: {}, rateLimited: false, retryAfterSec: 0 });
      return;
    }

    const results: Record<string, Awaited<ReturnType<typeof buildCustomerCourierCheck>>> = {};
    let rateLimited = false;
    let retryAfterSec = 0;

    // Sequential check avoids triggering HTTP 429 bursts on Steadfast API
    for (const phone11 of uniquePhones) {
      const data = await buildCustomerCourierCheck(phone11, forceFresh);
      results[phone11] = data;
      if (data.steadfast?.rateLimited) {
        rateLimited = true;
        retryAfterSec = Math.max(retryAfterSec, data.steadfast.retryAfterSec || 45);
        break;
      }
    }
    res.json({ results, rateLimited, retryAfterSec });
  });

  // Sync live courier tracking status for a single order (auto-updates Delivered / Cancelled / Hold)
  app.post('/api/orders/:id/sync-tracking', async (req: Request, res: Response) => {
    const idx = store.orders.findIndex((o) => o.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'অর্ডার পাওয়া যায়নি।' });
      return;
    }
    const order = store.orders[idx];
    try {
      const live = await fetchCourierTrackingStatus(store.integrations, order);
      const applied = applyCourierSyncResultToOrder(idx, live);
      saveStore();
      res.json({
        ok: true,
        order: applied.order,
        statusText: applied.order.courierStatus || live.statusText,
        statusChanged: applied.statusChanged,
        holdEntered: applied.holdEntered,
      });
    } catch (err) {
      saveStore();
      const msg = err instanceof Error ? err.message : 'ট্র্যাকিং আপডেট আনা যায়নি।';
      res.status(400).json({ error: msg });
    }
  });

  // Sync all active courier orders on demand (available to all dashboard order staff)
  app.post('/api/orders/sync-all', async (_req: Request, res: Response) => {
    const summary = await syncActiveCourierOrdersBatch({
      limit: 60,
      minStaleMs: 0,
      force: true,
    });
    res.json({
      ok: true,
      ...summary,
      orders: store.orders,
    });
  });

  // Real-time authenticated webhook for Steadfast / Pathao / RedX parcel status push updates
  const handleCourierWebhook = (req: Request, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const authHeader = String(req.headers.authorization || '').trim();
    const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const providedToken = String(
      req.query.token ??
        req.headers['x-webhook-secret'] ??
        bearerToken ??
        ''
    ).trim();
    const expectedToken = getEffectiveWebhookToken();
    if (!expectedToken || !providedToken || !safeCompare(providedToken, expectedToken)) {
      res.status(401).json({ error: 'টোকেনটি সঠিক নয়।' });
      return;
    }

    const eventName = String(body.event || '').trim();
    if (eventName.toLowerCase() === 'webhook_integration') {
      res.json({ ok: true, verified: true });
      return;
    }

    const consignmentRaw = String(
      body.consignment_id ?? body.consignmentId ?? ''
    ).trim();
    const trackingRaw = String(
      body.tracking_code ?? body.tracking_id ?? body.trackingCode ?? ''
    ).trim();
    const invoiceRaw = String(
      body.invoice ?? body.merchant_order_id ?? body.merchant_invoice_id ?? body.orderCode ?? ''
    ).trim();

    let matchIdx = -1;
    if (consignmentRaw) {
      matchIdx = store.orders.findIndex((o) => String(o.consignmentId || '').trim() === consignmentRaw);
    }
    if (matchIdx === -1 && trackingRaw) {
      matchIdx = store.orders.findIndex(
        (o) =>
          String(o.trackingCode || '').trim() === trackingRaw ||
          String(o.consignmentId || '').trim() === trackingRaw
      );
    }
    if (matchIdx === -1 && invoiceRaw) {
      const upperInv = invoiceRaw.toUpperCase();
      matchIdx = store.orders.findIndex((o) => String(o.orderCode || '').trim().toUpperCase() === upperInv);
    }

    if (matchIdx === -1) {
      res.json({ ok: true, matched: false });
      return;
    }

    const normalizedEventStatus = eventName.replace(/^order\./i, '').trim();
    const rawStatus = String(
      body.delivery_status ??
        body.order_status ??
        body.status ??
        normalizedEventStatus ??
        ''
    ).trim();
    const rawReason = String(
      body.hold_reason ??
        body.tracking_message ??
        body.delivery_note ??
        body.reason ??
        body.message_bn ??
        body.message_en ??
        body.remarks ??
        ''
    ).trim();

    const interpreted = interpretCourierStatus(rawStatus, rawReason);
    if (!interpreted.statusText && !interpreted.mappedOrderStatus && !interpreted.isHold) {
      res.json({ ok: true, matched: true, updated: false });
      return;
    }

    const applied = applyCourierSyncResultToOrder(matchIdx, {
      statusText: interpreted.statusText || rawStatus,
      rawStatus: interpreted.rawStatus,
      mappedOrderStatus: interpreted.mappedOrderStatus,
      isHold: interpreted.isHold,
      holdReason: interpreted.holdReason,
      consignmentId: consignmentRaw || undefined,
      trackingCode: trackingRaw || undefined,
    });
    saveStore();
    res.json({
      ok: true,
      matched: true,
      updated: applied.changed,
      orderCode: applied.order.orderCode,
      status: applied.order.status,
      courierHold: Boolean(applied.order.courierHold),
    });
  };
  app.post('/api/webhooks/courier', handleCourierWebhook);
  app.post('/api/webhooks/steadfast', handleCourierWebhook);

  // External Integrations: Courier APIs (Steadfast, Pathao, RedX) & Telegram Bot (Admin only; secrets masked on GET)
  app.get('/api/integrations', (_req: Request, res: Response) => {
    res.json(getPublicIntegrationsStatus(store.integrations));
  });

  // Owner/admin-only full export strictly used to mirror credentials into the owner's private Firestore vault.
  app.get('/api/integrations/export-for-cloud', (_req: Request, res: Response) => {
    const ext = normalizeExternalIntegrations(store.integrations);
    res.json({
      couriers: ext.couriers,
      telegram: ext.telegram,
      updatedAt: ext.updatedAt || new Date().toISOString(),
      hasConfigured: hasConfiguredExternalIntegrations(ext),
    });
  });

  app.put('/api/integrations/couriers', (req: Request, res: Response) => {
    const b = req.body ?? {};
    const validProviders: CourierProviderId[] = ['steadfast', 'pathao', 'redx'];
    if (validProviders.includes(b.defaultCourier)) {
      store.integrations.couriers.defaultCourier = b.defaultCourier;
    }
    if (b.autoTrackSync !== undefined) {
      store.integrations.couriers.autoTrackSync = Boolean(b.autoTrackSync);
    }

    if (b.steadfast && typeof b.steadfast === 'object') {
      const sf = store.integrations.couriers.steadfast;
      if (b.steadfast.enabled !== undefined) sf.enabled = Boolean(b.steadfast.enabled);
      if (typeof b.steadfast.baseUrl === 'string' && b.steadfast.baseUrl.trim()) {
        sf.baseUrl = b.steadfast.baseUrl.trim().slice(0, 200);
      }
      if (typeof b.steadfast.apiKey === 'string' && b.steadfast.apiKey.trim()) {
        sf.apiKey = b.steadfast.apiKey.trim().slice(0, 240);
      }
      if (typeof b.steadfast.secretKey === 'string' && b.steadfast.secretKey.trim()) {
        sf.secretKey = b.steadfast.secretKey.trim().slice(0, 240);
      }
    }

    if (b.pathao && typeof b.pathao === 'object') {
      const pt = store.integrations.couriers.pathao;
      if (b.pathao.enabled !== undefined) pt.enabled = Boolean(b.pathao.enabled);
      if (typeof b.pathao.baseUrl === 'string' && b.pathao.baseUrl.trim()) {
        pt.baseUrl = b.pathao.baseUrl.trim().slice(0, 200);
      }
      if (typeof b.pathao.storeId === 'string') pt.storeId = b.pathao.storeId.trim().slice(0, 60);
      if (typeof b.pathao.clientId === 'string' && b.pathao.clientId.trim()) {
        pt.clientId = b.pathao.clientId.trim().slice(0, 240);
        pt.cachedToken = undefined;
      }
      if (typeof b.pathao.clientSecret === 'string' && b.pathao.clientSecret.trim()) {
        pt.clientSecret = b.pathao.clientSecret.trim().slice(0, 240);
        pt.cachedToken = undefined;
      }
      if (typeof b.pathao.username === 'string' && b.pathao.username.trim()) {
        pt.username = b.pathao.username.trim().slice(0, 180);
        pt.cachedToken = undefined;
      }
      if (typeof b.pathao.password === 'string' && b.pathao.password.trim()) {
        pt.password = b.pathao.password.trim().slice(0, 240);
        pt.cachedToken = undefined;
      }
    }

    if (b.redx && typeof b.redx === 'object') {
      const rx = store.integrations.couriers.redx;
      if (b.redx.enabled !== undefined) rx.enabled = Boolean(b.redx.enabled);
      if (typeof b.redx.baseUrl === 'string' && b.redx.baseUrl.trim()) {
        rx.baseUrl = b.redx.baseUrl.trim().slice(0, 200);
      }
      if (typeof b.redx.storeId === 'string') rx.storeId = b.redx.storeId.trim().slice(0, 60);
      if (typeof b.redx.apiToken === 'string' && b.redx.apiToken.trim()) {
        rx.apiToken = b.redx.apiToken.trim().slice(0, 600);
      }
    }

    if (b.fraudChecker && typeof b.fraudChecker === 'object') {
      if (!store.integrations.couriers.fraudChecker) {
        store.integrations.couriers.fraudChecker = {
          enabled: false,
          baseUrl: 'https://api.bdcourier.com/courier-check',
          apiKey: '',
          lastCheckAt: null,
          lastError: null,
        };
      }
      const fc = store.integrations.couriers.fraudChecker;
      if (b.fraudChecker.enabled !== undefined) fc.enabled = Boolean(b.fraudChecker.enabled);
      if (typeof b.fraudChecker.baseUrl === 'string' && b.fraudChecker.baseUrl.trim()) {
        fc.baseUrl = b.fraudChecker.baseUrl.trim().slice(0, 240);
      }
      if (typeof b.fraudChecker.apiKey === 'string' && b.fraudChecker.apiKey.trim()) {
        fc.apiKey = b.fraudChecker.apiKey.trim().slice(0, 400);
      }
      fraudCheckCache.clear();
    }

    store.integrations.updatedAt = new Date().toISOString();
    saveStore();
    res.json(getPublicIntegrationsStatus(store.integrations));
  });

  app.post('/api/integrations/fraud-checker/test', async (_req: Request, res: Response) => {
    try {
      const message = await testMultiCourierFraudChecker(store.integrations);
      fraudCheckCache.clear();
      saveStore();
      res.json({ ok: true, message, status: getPublicIntegrationsStatus(store.integrations) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Multi-Courier API পরীক্ষা ব্যর্থ হয়েছে।';
      if (store.integrations.couriers.fraudChecker) {
        store.integrations.couriers.fraudChecker.lastError = msg.slice(0, 200);
      }
      saveStore();
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/integrations/couriers/test', async (req: Request, res: Response) => {
    const validProviders: CourierProviderId[] = ['steadfast', 'pathao', 'redx'];
    const provider = String(req.body?.provider || '').trim().toLowerCase() as CourierProviderId;
    if (!validProviders.includes(provider)) {
      res.status(400).json({ error: 'সঠিক কুরিয়ার নির্বাচন করুন।' });
      return;
    }
    try {
      const message = await testCourierConnection(store.integrations, provider);
      saveStore();
      res.json({ ok: true, message, status: getPublicIntegrationsStatus(store.integrations) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'কুরিয়ার সংযোগ ব্যর্থ হয়েছে।';
      store.integrations.couriers[provider].lastError = msg.slice(0, 200);
      saveStore();
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/integrations/couriers/sync-all', async (_req: Request, res: Response) => {
    const summary = await syncActiveCourierOrdersBatch({
      limit: 60,
      minStaleMs: 0,
      force: true,
    });
    res.json({
      ok: true,
      totalChecked: summary.totalChecked,
      updatedCount: summary.updatedCount,
      statusChangedCount: summary.statusChangedCount,
      holdCount: summary.holdCount,
      errors: summary.errors,
      orders: store.orders,
      status: getPublicIntegrationsStatus(store.integrations),
    });
  });

  app.put('/api/integrations/telegram', (req: Request, res: Response) => {
    const b = req.body ?? {};
    const tg = store.integrations.telegram;
    if (b.enabled !== undefined) tg.enabled = Boolean(b.enabled);
    if (typeof b.botToken === 'string' && b.botToken.trim()) {
      tg.botToken = b.botToken.trim().slice(0, 240);
    }
    if (typeof b.chatId === 'string') {
      tg.chatId = b.chatId.trim().slice(0, 80);
    }
    if (b.notifyOnNewOrder !== undefined) tg.notifyOnNewOrder = Boolean(b.notifyOnNewOrder);
    if (b.notifyOnCourierDispatch !== undefined) {
      tg.notifyOnCourierDispatch = Boolean(b.notifyOnCourierDispatch);
    }
    if (b.notifyOnEscalation !== undefined) tg.notifyOnEscalation = Boolean(b.notifyOnEscalation);
    store.integrations.updatedAt = new Date().toISOString();
    saveStore();
    res.json(getPublicIntegrationsStatus(store.integrations));
  });

  app.post('/api/integrations/telegram/test', async (_req: Request, res: Response) => {
    const result = await sendTelegramAlert(
      store.integrations,
      `✅ টেস্ট নোটিফিকেশন — ${store.settings.shopName}\nটেলিগ্রাম অর্ডার অ্যালার্ট সঠিকভাবে সংযুক্ত হয়েছে!`,
      { force: true }
    );
    saveStore();
    if (!result.ok) {
      res.status(400).json({ error: result.error || 'টেলিগ্রাম মেসেজ পাঠানো যায়নি।' });
      return;
    }
    res.json({
      ok: true,
      message: 'টেলিগ্রামে টেস্ট মেসেজ সফলভাবে পাঠানো হয়েছে!',
      status: getPublicIntegrationsStatus(store.integrations),
    });
  });

  // Clear logs
  app.delete('/api/logs', (_req: Request, res: Response) => {
    store.logs = [];
    saveStore();
    res.json({ ok: true });
  });

  // Token-authenticated mobile control API (uses the exact same pairing token as webhookUrl)
  function requireMobileToken(req: Request, res: Response, next: express.NextFunction) {
    const provided = String(req.query.token ?? req.headers['x-webhook-secret'] ?? '').trim();
    const expected = getEffectiveWebhookToken();
    if (expected && (!provided || !safeCompare(provided, expected))) {
      res.status(401).json({ error: 'টোকেনটি সঠিক নয়। ড্যাশবোর্ড থেকে লিংকটি আবার কপি করুন।' });
      return;
    }
    next();
  }

  app.get('/api/mobile/orders', requireMobileToken, handleListOrders);
  app.post('/api/mobile/orders', requireMobileToken, handleCreateOrder);
  app.put('/api/mobile/orders/:id', requireMobileToken, handleUpdateOrder);
  app.delete('/api/mobile/orders/:id', requireMobileToken, handleDeleteOrder);

  app.get('/api/mobile/products', requireMobileToken, (_req: Request, res: Response) => {
    res.json({ products: store.products });
  });
  app.post('/api/mobile/products', requireMobileToken, (req: Request, res: Response) => {
    const b = req.body ?? {};
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    const price = Number(b.price);
    const stock = Number(b.stock ?? 0);
    if (!name || Number.isNaN(price) || price < 0) {
      res.status(400).json({ error: 'পণ্যের নাম ও সঠিক মূল্য দিন।' });
      return;
    }
    const imgFields = sanitizeProductImageFields(b as Record<string, unknown>);
    const created: Product = {
      id: `prod-${crypto.randomUUID().slice(0, 8)}`,
      name: name.slice(0, 120),
      sku: String(b.sku || `SKU-${Math.floor(1000 + Math.random() * 9000)}`).trim().slice(0, 40),
      category: String(b.category || 'সাধারণ').trim().slice(0, 60),
      price: Math.round(price),
      stock: Math.max(0, Math.round(Number.isNaN(stock) ? 0 : stock)),
      inStock: b.inStock !== undefined ? Boolean(b.inStock) : stock > 0,
      shortDescription: String(b.shortDescription || '').trim().slice(0, 500),
      variants: String(b.variants || '').trim().slice(0, 200),
      ...imgFields,
    };
    store.products.unshift(created);
    saveStore();
    res.status(201).json(created);
  });
  app.put('/api/mobile/products/:id', requireMobileToken, (req: Request, res: Response) => {
    const idx = store.products.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'পণ্য পাওয়া যায়নি।' });
      return;
    }
    const existing = store.products[idx];
    const b = req.body ?? {};
    const price = b.price !== undefined ? Number(b.price) : existing.price;
    const stock = b.stock !== undefined ? Number(b.stock) : existing.stock;
    const imgFields = sanitizeProductImageFields(b as Record<string, unknown>, existing);
    const updated: Product = {
      ...existing,
      name: typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 120) : existing.name,
      price: Math.max(0, Math.round(Number.isNaN(price) ? existing.price : price)),
      stock: Math.max(0, Math.round(Number.isNaN(stock) ? existing.stock : stock)),
      inStock: b.inStock !== undefined ? Boolean(b.inStock) : existing.inStock,
      shortDescription: typeof b.shortDescription === 'string' ? b.shortDescription.trim().slice(0, 500) : existing.shortDescription,
      ...imgFields,
    };
    store.products[idx] = updated;
    saveStore();
    res.json(updated);
  });
  app.delete('/api/mobile/products/:id', requireMobileToken, (req: Request, res: Response) => {
    const targetId = String(req.params.id || '').trim();
    store.products = store.products.filter((p) => p.id !== targetId);
    if (targetId) {
      store.deletedProductIds = Array.from(
        new Set([...(store.deletedProductIds || []), targetId])
      ).slice(-500);
    }
    saveStore();
    res.json({ ok: true });
  });

  app.get('/api/mobile/settings', requireMobileToken, (_req: Request, res: Response) => {
    res.json(store.settings);
  });
  app.put('/api/mobile/settings', requireMobileToken, (req: Request, res: Response) => {
    const b = req.body ?? {};
    const validTones: StoreSettings['replyTone'][] = ['friendly', 'formal', 'concise'];
    store.settings = {
      ...store.settings,
      shopName: typeof b.shopName === 'string' && b.shopName.trim() ? b.shopName.trim().slice(0, 80) : store.settings.shopName,
      deliveryInsideDhaka: b.deliveryInsideDhaka !== undefined ? Math.max(0, Math.round(Number(b.deliveryInsideDhaka) || 0)) : store.settings.deliveryInsideDhaka,
      deliveryOutsideDhaka: b.deliveryOutsideDhaka !== undefined ? Math.max(0, Math.round(Number(b.deliveryOutsideDhaka) || 0)) : store.settings.deliveryOutsideDhaka,
      deliveryTime: typeof b.deliveryTime === 'string' ? b.deliveryTime.trim().slice(0, 140) : store.settings.deliveryTime,
      paymentMethods: typeof b.paymentMethods === 'string' ? b.paymentMethods.trim().slice(0, 160) : store.settings.paymentMethods,
      orderPhone: typeof b.orderPhone === 'string' ? b.orderPhone.trim().slice(0, 40) : store.settings.orderPhone,
      replyTone: validTones.includes(b.replyTone) ? b.replyTone : store.settings.replyTone,
      fallbackInstruction: typeof b.fallbackInstruction === 'string' ? b.fallbackInstruction.trim().slice(0, 600) : store.settings.fallbackInstruction,
      knowledgeParagraph: typeof b.knowledgeParagraph === 'string' ? b.knowledgeParagraph.trim().slice(0, 16000) : store.settings.knowledgeParagraph || '',
      autoReplyEnabled: b.autoReplyEnabled !== undefined ? Boolean(b.autoReplyEnabled) : store.settings.autoReplyEnabled,
      updatedAt: new Date().toISOString(),
    };
    saveStore();
    res.json(store.settings);
  });

  // Two-way phone bridge sync & customer history & AI paragraph import for Android app
  app.get('/api/mobile/bridge', requireMobileToken, (_req: Request, res: Response) => {
    res.json(getPublicPhoneBridge());
  });
  app.put('/api/mobile/bridge', requireMobileToken, (req: Request, res: Response) => {
    const b = req.body ?? {};
    const cooldownRaw = Number(b.cooldownSeconds ?? store.phoneBridge.cooldownSeconds);
    store.phoneBridge = {
      ...store.phoneBridge,
      enabled: b.enabled !== undefined ? Boolean(b.enabled) : store.phoneBridge.enabled,
      ignoreGroups: b.ignoreGroups !== undefined ? Boolean(b.ignoreGroups) : store.phoneBridge.ignoreGroups,
      cooldownSeconds: Number.isNaN(cooldownRaw) ? store.phoneBridge.cooldownSeconds : Math.min(300, Math.max(0, Math.round(cooldownRaw))),
      allowWhatsapp: false,
      allowWhatsappBusiness: b.allowWhatsappBusiness !== undefined ? Boolean(b.allowWhatsappBusiness) : store.phoneBridge.allowWhatsappBusiness,
      allowMessenger: false,
      allowMetaBusiness: b.allowMetaBusiness !== undefined ? Boolean(b.allowMetaBusiness) : store.phoneBridge.allowMetaBusiness !== false,
      allowedPages: typeof b.allowedPages === 'string' ? b.allowedPages.trim().slice(0, 400) : store.phoneBridge.allowedPages,
      ignoredContacts: typeof b.ignoredContacts === 'string' ? b.ignoredContacts.trim().slice(0, 400) : store.phoneBridge.ignoredContacts,
      updatedAt: new Date().toISOString(),
    };
    saveStore();
    res.json(getPublicPhoneBridge());
  });

  app.post('/api/mobile/parse-knowledge', requireMobileToken, handleParseKnowledge);

  // Unified 1-tap automation state for Android app (fully synced with web dashboard)
  function getMobileAutomationState() {
    const adv = parseAdvancedAutomationOptions(store.settings.knowledgeParagraph);
    return {
      autoReplyEnabled: store.settings.autoReplyEnabled !== false,
      zeroTokenEnabled: store.settings.zeroTokenEnabled !== false,
      bridgeEnabled: store.phoneBridge.enabled,
      allowWhatsappBusiness: store.phoneBridge.allowWhatsappBusiness,
      allowMetaBusiness: store.phoneBridge.allowMetaBusiness !== false,
      ignoreGroups: store.phoneBridge.ignoreGroups,
      discountEscalationEnabled: adv.discountEscalationEnabled,
      moqRuleEnabled: adv.moqRuleEnabled,
      defaultCourier: store.integrations.couriers.defaultCourier,
      updatedAt: new Date().toISOString(),
    };
  }

  app.get('/api/mobile/automation', requireMobileToken, (_req: Request, res: Response) => {
    res.json(getMobileAutomationState());
  });

  app.put('/api/mobile/automation', requireMobileToken, (req: Request, res: Response) => {
    const b = req.body ?? {};
    const nextSettings = { ...store.settings };
    let settingsChanged = false;

    if (b.autoReplyEnabled !== undefined) {
      nextSettings.autoReplyEnabled = Boolean(b.autoReplyEnabled);
      settingsChanged = true;
    }
    if (b.zeroTokenEnabled !== undefined) {
      nextSettings.zeroTokenEnabled = Boolean(b.zeroTokenEnabled);
      settingsChanged = true;
    }
    if (b.discountEscalationEnabled !== undefined || b.moqRuleEnabled !== undefined) {
      const currentAdv = parseAdvancedAutomationOptions(nextSettings.knowledgeParagraph);
      nextSettings.knowledgeParagraph = upsertAdvancedAutomationOptions(
        nextSettings.knowledgeParagraph || '',
        {
          ...currentAdv,
          discountEscalationEnabled:
            b.discountEscalationEnabled !== undefined
              ? Boolean(b.discountEscalationEnabled)
              : currentAdv.discountEscalationEnabled,
          moqRuleEnabled:
            b.moqRuleEnabled !== undefined
              ? Boolean(b.moqRuleEnabled)
              : currentAdv.moqRuleEnabled,
        }
      );
      settingsChanged = true;
    }
    if (settingsChanged) {
      nextSettings.updatedAt = new Date().toISOString();
      store.settings = nextSettings;
    }

    const nextBridge = { ...store.phoneBridge };
    let bridgeChanged = false;
    if (b.bridgeEnabled !== undefined) {
      nextBridge.enabled = Boolean(b.bridgeEnabled);
      bridgeChanged = true;
    }
    if (b.allowWhatsappBusiness !== undefined) {
      nextBridge.allowWhatsappBusiness = Boolean(b.allowWhatsappBusiness);
      bridgeChanged = true;
    }
    if (b.allowMetaBusiness !== undefined) {
      nextBridge.allowMetaBusiness = Boolean(b.allowMetaBusiness);
      bridgeChanged = true;
    }
    if (b.ignoreGroups !== undefined) {
      nextBridge.ignoreGroups = Boolean(b.ignoreGroups);
      bridgeChanged = true;
    }
    if (bridgeChanged) {
      nextBridge.updatedAt = new Date().toISOString();
      store.phoneBridge = nextBridge;
    }

    if (typeof b.defaultCourier === 'string') {
      const p = b.defaultCourier.trim().toLowerCase() as CourierProviderId;
      if (['steadfast', 'pathao', 'redx'].includes(p)) {
        store.integrations.couriers.defaultCourier = p;
      }
    }

    saveStore();
    res.json(getMobileAutomationState());
  });

  // Mobile 1-tap courier booking with Home Delivery / Point Delivery selection
  app.post(
    '/api/mobile/orders/:id/dispatch-courier',
    requireMobileToken,
    async (req: Request, res: Response) => {
      const idx = store.orders.findIndex((o) => o.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'অর্ডার পাওয়া যায়নি।' });
        return;
      }
      const order = store.orders[idx];
      const requested = String(req.body?.provider || '').trim().toLowerCase();
      const validProviders: CourierProviderId[] = ['steadfast', 'pathao', 'redx'];
      const provider: CourierProviderId = validProviders.includes(requested as CourierProviderId)
        ? (requested as CourierProviderId)
        : store.integrations.couriers.defaultCourier;
      const rawDeliveryType = String(req.body?.deliveryType || '').trim().toLowerCase();
      const deliveryType: 'home' | 'point' = rawDeliveryType === 'point' ? 'point' : 'home';
      const deliveryTypeLabel = deliveryType === 'point' ? 'পয়েন্ট ডেলিভারি' : 'হোম ডেলিভারি';

      const rawBody = (req.body || {}) as Record<string, unknown>;
      const hasAdvInput =
        rawBody.advanceAmount !== undefined &&
        rawBody.advanceAmount !== null &&
        rawBody.advanceAmount !== '' &&
        Number.isFinite(Number(rawBody.advanceAmount)) &&
        Number(rawBody.advanceAmount) >= 0;
      const explicitType = sanitizePaymentType(rawBody.paymentType);
      const explicitMethod = sanitizePaymentMethod(rawBody.paymentMethod);
      const isPresetSwitch =
        !hasAdvInput &&
        explicitType !== undefined &&
        explicitType !== 'partial';
      const paymentForDispatch = resolveOrderPaymentBreakdown({
        totalAmount: order.totalAmount || 0,
        deliveryCharge: order.deliveryCharge || 0,
        advanceAmount: hasAdvInput
          ? Math.round(Number(rawBody.advanceAmount))
          : isPresetSwitch
            ? undefined
            : order.advanceAmount,
        paymentType: explicitType || order.paymentType,
        paymentMethod: explicitMethod || order.paymentMethod,
        codAmount: hasAdvInput || explicitType ? undefined : order.codAmount,
      });
      const orderForDispatch: Order = {
        ...order,
        advanceAmount: paymentForDispatch.advanceAmount,
        paymentType: paymentForDispatch.paymentType,
        paymentMethod: paymentForDispatch.paymentMethod,
        codAmount: paymentForDispatch.codAmount,
      };

      try {
        const result = await dispatchOrderViaCourierApi(
          store.integrations,
          provider,
          orderForDispatch,
          store.products,
          deliveryType
        );
        const statusWithMode = `${result.courierStatus} · ${deliveryTypeLabel}`.slice(0, 120);
        const rawNowMs = Date.now();
        const prevMaxMs = store.orders.reduce((max, item) => {
          const t = item.courierBookedAt ? Date.parse(item.courierBookedAt) : 0;
          return Number.isFinite(t) && t > max ? t : max;
        }, 0);
        const nowIso = new Date(Math.max(rawNowMs, prevMaxMs + 1)).toISOString();
        const updated: Order = {
          ...orderForDispatch,
          courierName: result.courierName,
          courierDeliveryType: deliveryType,
          trackingCode: result.trackingCode,
          consignmentId: result.consignmentId || '',
          courierStatus: statusWithMode,
          courierSyncedAt: nowIso,
          courierBookedAt: nowIso,
          status:
            order.status === 'pending' || order.status === 'confirmed' ? 'shipped' : order.status,
          updatedAt: nowIso,
        };
        store.orders[idx] = updated;
        saveStore();
        if (
          store.integrations.telegram.enabled &&
          store.integrations.telegram.notifyOnCourierDispatch &&
          store.integrations.telegram.botToken &&
          store.integrations.telegram.chatId
        ) {
          const codLine =
            result.codAmountSent === 0 && result.advanceAmount > 0
              ? `COD বিল: ৳0 (ফুল প্রিপেইড · অগ্রিম ৳${result.advanceAmount})`
              : result.advanceAmount > 0
                ? `COD বিল: ৳${result.codAmountSent} (মোট ৳${updated.totalAmount} · অগ্রিম ৳${result.advanceAmount})`
                : `COD বিল: ৳${result.codAmountSent}`;
          const tgMsg = [
            `🚚 কুরিয়ারে পাঠানো হয়েছে — ${store.settings.shopName}`,
            `অর্ডার নং: ${updated.orderCode}`,
            `কাস্টমার: ${updated.customerName} (${updated.phone})`,
            `কুরিয়ার: ${result.courierName} (${deliveryTypeLabel})`,
            updated.consignmentId ? `পার্সেল / কনসাইনমেন্ট ID: #${updated.consignmentId}` : '',
            `স্ট্যাটাস: ${result.courierStatus}`,
            codLine,
          ]
            .filter(Boolean)
            .join('\n');
          void sendTelegramAlert(store.integrations, tgMsg).then(() => saveStore());
        }
        res.json({ ok: true, order: updated, dispatch: result });
      } catch (err) {
        saveStore();
        const msg = err instanceof Error ? err.message : 'কুরিয়ারে পাঠাতে সমস্যা হয়েছে।';
        res.status(400).json({ error: msg });
      }
    }
  );

  function buildMergedCrmCustomers(): Array<
    CustomerProfile & {
      orderCount: number;
      deliveredCount: number;
      undeliveredCount: number;
      pointOrderCount: number;
      customerSegment: 'retail' | 'wholesale';
      totalSpent: number;
      lastOrderAt: string | null;
    }
  > {
    const map = new Map<
      string,
      CustomerProfile & {
        orderCount: number;
        deliveredCount: number;
        undeliveredCount: number;
        pointOrderCount: number;
        customerSegment: 'retail' | 'wholesale';
        totalSpent: number;
        lastOrderAt: string | null;
      }
    >();

    const isWholesaleTag = (tags?: string[]) =>
      Array.isArray(tags) &&
      tags.some((t) => /হোলসেল|পাইকার|পয়েন্ট|পয়েন্ট|wholesale|point/i.test(String(t || '')));

    let healedAny = false;
    for (const c of Object.values(store.customers)) {
      const sanitized = sanitizeCustomerProfile(c);
      if (sanitized.changed) {
        store.customers[c.key] = sanitized.profile;
        healedAny = true;
      }
      const p = sanitized.profile;
      const cleanPhone = normalizeBdPhoneLocal(p.phone || '') || (p.phone || '').trim();
      const tags = Array.isArray(p.tags) ? p.tags : [];
      map.set(p.key, {
        ...p,
        phone: cleanPhone,
        tags,
        notes: p.notes || '',
        followUpDate: p.followUpDate || '',
        followUpNote: p.followUpNote || '',
        lastContactedAt: p.lastContactedAt || '',
        interactionLog: Array.isArray(p.interactionLog) ? p.interactionLog : [],
        orderCount: 0,
        deliveredCount: 0,
        undeliveredCount: 0,
        pointOrderCount: 0,
        customerSegment: isWholesaleTag(tags) ? 'wholesale' : 'retail',
        totalSpent: 0,
        lastOrderAt: null,
      });
    }
    if (healedAny) saveStore();

    const findKeyForOrder = (o: Order): string => {
      const orderPhone = normalizeBdPhoneLocal(o.phone || '');
      if (orderPhone) {
        for (const [k, v] of map.entries()) {
          if (normalizeBdPhoneLocal(v.phone || '') === orderPhone) return k;
        }
      }
      const byName = normalizeCustomerKey(o.senderName || o.customerName || '');
      if (byName && map.has(byName)) return byName;
      return orderPhone ? `phone:${orderPhone}` : byName || `ord:${o.id}`;
    };

    for (const o of store.orders) {
      const k = findKeyForOrder(o);
      const orderClean = cleanCustomerNameAndPhone(o.customerName, o.phone, o.senderName);
      const cleanPhone = orderClean.phone;
      if (!map.has(k)) {
        map.set(k, {
          key: k,
          displayName: orderClean.displayName,
          whatsappProfileName: orderClean.whatsappProfileName,
          nameConfirmedInChat: !orderClean.nameIsPlaceholder,
          platform: o.platform,
          phone: cleanPhone,
          address: o.address || '',
          firstSeenAt: o.createdAt,
          lastSeenAt: o.updatedAt || o.createdAt,
          totalMessages: 0,
          messages: [],
          tags: [],
          notes: '',
          followUpDate: '',
          followUpNote: '',
          lastContactedAt: '',
          interactionLog: [],
          orderCount: 0,
          deliveredCount: 0,
          undeliveredCount: 0,
          pointOrderCount: 0,
          customerSegment: 'retail',
          totalSpent: 0,
          lastOrderAt: null,
        });
      }
      const entry = map.get(k)!;
      if (!entry.phone && cleanPhone) entry.phone = cleanPhone;
      if (!entry.address && o.address) entry.address = o.address;
      if (!entry.whatsappProfileName && orderClean.whatsappProfileName) {
        entry.whatsappProfileName = orderClean.whatsappProfileName;
      }
      const entryClean = cleanCustomerNameAndPhone(entry.displayName, entry.phone, entry.whatsappProfileName);
      if (entryClean.nameIsPlaceholder && !orderClean.nameIsPlaceholder) {
        entry.displayName = orderClean.displayName;
      } else if (entryClean.displayName !== entry.displayName) {
        entry.displayName = entryClean.displayName;
      }
      entry.orderCount += 1;
      const isPointOrder =
        o.courierDeliveryType === 'point' ||
        /পয়েন্ট|পয়েন্ট|point delivery|পাইকার|হোলসেল|wholesale/i.test(
          `${o.courierStatus || ''} ${o.notes || ''}`
        );
      if (isPointOrder) {
        entry.pointOrderCount += 1;
        entry.customerSegment = 'wholesale';
      }
      if (o.status === 'delivered') entry.deliveredCount += 1;
      if (o.status === 'pending' || o.status === 'confirmed' || o.status === 'shipped') {
        entry.undeliveredCount += 1;
      }
      if (o.status !== 'cancelled') {
        entry.totalSpent += Math.max(0, Number(o.totalAmount) || 0);
      }
      if (!entry.lastOrderAt || o.createdAt > entry.lastOrderAt) {
        entry.lastOrderAt = o.createdAt;
      }
      if (o.createdAt > entry.lastSeenAt) {
        entry.lastSeenAt = o.createdAt;
      }
    }

    return Array.from(map.values()).sort((a, b) =>
      String(b.lastSeenAt || '').localeCompare(String(a.lastSeenAt || ''))
    );
  }

  function csvCell(val: unknown): string {
    const s = String(val ?? '').replace(/\r?\n/g, ' ');
    return `"${s.replace(/"/g, '""')}"`;
  }

  app.get('/api/customers', (_req: Request, res: Response) => {
    res.json({ customers: getSortedCustomersList() });
  });
  app.get('/api/mobile/customers', requireMobileToken, (_req: Request, res: Response) => {
    res.json({ customers: getSortedCustomersList() });
  });

  app.get('/api/customers/ai-paused', (_req: Request, res: Response) => {
    const paused = Object.values(store.customers)
      .filter((c) => isPauseValueActive(c.aiPausedUntil))
      .map((c) => ({
        key: c.key,
        displayName: c.displayName,
        phone: c.phone || '',
        platform: c.platform,
        aiPausedUntil: c.aiPausedUntil || '',
      }));
    res.json({ paused });
  });

  app.post('/api/customers/ai-pause', (req: Request, res: Response) => {
    const b = req.body ?? {};
    const rawMode = String(b.mode || 'manual').trim();
    const allowedModes: AiPauseMode[] = ['15m', '30m', '60m', '2h', '24h', 'manual', 'resume'];
    const mode: AiPauseMode = allowedModes.includes(rawMode as AiPauseMode)
      ? (rawMode as AiPauseMode)
      : '30m';
    const rawPlatform = String(b.platform || 'whatsapp');
    const platform: Platform =
      rawPlatform === 'messenger' || rawPlatform === 'notification' ? rawPlatform : 'whatsapp';
    const customer = setCustomerAiPause({
      key: typeof b.key === 'string' ? b.key : undefined,
      senderName: typeof b.senderName === 'string' ? b.senderName : undefined,
      platform,
      phone: typeof b.phone === 'string' ? b.phone : undefined,
      mode,
    });
    res.json({
      ok: true,
      customer,
      aiPaused: isPauseValueActive(customer.aiPausedUntil),
    });
  });

  app.get('/api/crm/customers', (_req: Request, res: Response) => {
    const list = buildMergedCrmCustomers();
    const today = new Date().toISOString().slice(0, 10);
    const overdue = list.filter((c) => c.followUpDate && c.followUpDate < today).length;
    const dueToday = list.filter((c) => c.followUpDate && c.followUpDate === today).length;
    const upcoming = list.filter((c) => c.followUpDate && c.followUpDate > today).length;
    const paused = list.filter((c) => isPauseValueActive(c.aiPausedUntil)).length;
    res.json({
      customers: list,
      summary: { total: list.length, overdue, dueToday, upcoming, paused },
    });
  });

  app.post('/api/crm/customers', (req: Request, res: Response) => {
    const b = req.body ?? {};
    const rawDisplayName = String(b.displayName || '').trim().slice(0, 80);
    const rawPhone = String(b.phone || '').trim();
    const cleaned = cleanCustomerNameAndPhone(rawDisplayName, rawPhone);
    const displayName = cleaned.displayName;
    const phone = cleaned.phone;
    if (!rawDisplayName && !phone) {
      res.status(400).json({ error: 'কাস্টমারের নাম অবশ্যই দিন।' });
      return;
    }
    const key = phone ? `phone:${phone}` : normalizeCustomerKey(displayName);
    const nowIso = new Date().toISOString();
    const existing = store.customers[key];
    const tags = Array.isArray(b.tags)
      ? b.tags.map((t: unknown) => String(t || '').trim().slice(0, 30)).filter(Boolean).slice(0, 10)
      : existing?.tags || [];
    store.customers[key] = {
      ...existing,
      key,
      displayName,
      platform: existing?.platform || 'whatsapp',
      phone,
      address: typeof b.address === 'string' ? b.address.trim().slice(0, 260) : existing?.address || '',
      firstSeenAt: existing?.firstSeenAt || nowIso,
      lastSeenAt: nowIso,
      totalMessages: existing?.totalMessages || 0,
      messages: existing?.messages || [],
      notes: typeof b.notes === 'string' ? b.notes.trim().slice(0, 800) : existing?.notes || '',
      tags,
      followUpDate:
        typeof b.followUpDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.followUpDate.trim())
          ? b.followUpDate.trim()
          : existing?.followUpDate || '',
      followUpNote:
        typeof b.followUpNote === 'string' ? b.followUpNote.trim().slice(0, 300) : existing?.followUpNote || '',
      lastContactedAt: existing?.lastContactedAt || '',
      interactionLog: existing?.interactionLog || [],
      aiPausedUntil: existing?.aiPausedUntil || '',
      whatsappProfileName: existing?.whatsappProfileName || '',
      nameConfirmedInChat: !cleaned.nameIsPlaceholder,
    };
    saveStore();
    res.status(201).json({ ok: true, customer: store.customers[key] });
  });

  app.put('/api/crm/customers/:key', (req: Request, res: Response) => {
    const rawKey = decodeURIComponent(req.params.key || '').trim();
    if (!rawKey) {
      res.status(400).json({ error: 'সঠিক কাস্টমার কী পাওয়া যায়নি।' });
      return;
    }
    const b = req.body ?? {};
    const existing = store.customers[rawKey];
    const nowIso = new Date().toISOString();
    const rawPhone = typeof b.phone === 'string' ? b.phone.trim() : existing?.phone || '';
    const requestedName =
      typeof b.displayName === 'string' ? b.displayName.trim() : existing?.displayName || '';
    const existingClean = existing
      ? cleanCustomerNameAndPhone(existing.displayName, existing.phone, existing.whatsappProfileName)
      : null;
    const cleaned = cleanCustomerNameAndPhone(
      requestedName || existing?.displayName || '',
      rawPhone,
      existingClean?.whatsappProfileName || ''
    );
    const updated: CustomerProfile = {
      key: rawKey,
      displayName: cleaned.displayName,
      platform: existing?.platform || 'whatsapp',
      phone: cleaned.phone,
      address: typeof b.address === 'string' ? b.address.trim().slice(0, 260) : existing?.address || '',
      firstSeenAt: existing?.firstSeenAt || nowIso,
      lastSeenAt: existing?.lastSeenAt || nowIso,
      totalMessages: existing?.totalMessages || 0,
      messages: existing?.messages || [],
      notes: typeof b.notes === 'string' ? b.notes.trim().slice(0, 800) : existing?.notes || '',
      tags: Array.isArray(b.tags)
        ? b.tags.map((t: unknown) => String(t || '').trim().slice(0, 30)).filter(Boolean).slice(0, 10)
        : existing?.tags || [],
      followUpDate:
        b.followUpDate === ''
          ? ''
          : typeof b.followUpDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.followUpDate.trim())
            ? b.followUpDate.trim()
            : existing?.followUpDate || '',
      followUpNote:
        typeof b.followUpNote === 'string' ? b.followUpNote.trim().slice(0, 300) : existing?.followUpNote || '',
      lastContactedAt:
        typeof b.lastContactedAt === 'string' ? b.lastContactedAt.trim().slice(0, 40) : existing?.lastContactedAt || '',
      interactionLog: Array.isArray(existing?.interactionLog) ? existing!.interactionLog : [],
      aiPausedUntil: existing?.aiPausedUntil || '',
      whatsappProfileName: cleaned.whatsappProfileName,
      nameConfirmedInChat:
        typeof b.displayName === 'string' && b.displayName.trim()
          ? !cleaned.nameIsPlaceholder
          : Boolean(existing?.nameConfirmedInChat) && !cleaned.nameIsPlaceholder,
    };
    store.customers[rawKey] = updated;
    saveStore();
    res.json({ ok: true, customer: updated });
  });

  app.post('/api/crm/customers/:key/log', (req: Request, res: Response) => {
    const rawKey = decodeURIComponent(req.params.key || '').trim();
    const text = String(req.body?.text || '').trim().slice(0, 400);
    const channelRaw = String(req.body?.channel || 'note').toLowerCase();
    const channel: CustomerInteractionLog['channel'] =
      channelRaw === 'call' || channelRaw === 'whatsapp' || channelRaw === 'order' ? channelRaw : 'note';
    if (!rawKey || !text) {
      res.status(400).json({ error: 'কথা বলার বিবরণ বা নোট লিখুন।' });
      return;
    }
    const existing = store.customers[rawKey];
    const nowIso = new Date().toISOString();
    const entry: CustomerInteractionLog = {
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      text,
      createdAt: nowIso,
      channel,
    };
    const prevLogs = Array.isArray(existing?.interactionLog) ? existing!.interactionLog : [];
    store.customers[rawKey] = {
      key: rawKey,
      displayName: existing?.displayName || String(req.body?.displayName || 'কাস্টমার').slice(0, 80),
      platform: existing?.platform || 'whatsapp',
      phone: existing?.phone || normalizeBdPhoneLocal(String(req.body?.phone || '')) || '',
      address: existing?.address || String(req.body?.address || '').slice(0, 260),
      firstSeenAt: existing?.firstSeenAt || nowIso,
      lastSeenAt: nowIso,
      totalMessages: existing?.totalMessages || 0,
      messages: existing?.messages || [],
      notes: existing?.notes || '',
      tags: existing?.tags || [],
      followUpDate:
        typeof req.body?.followUpDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.followUpDate.trim())
          ? req.body.followUpDate.trim()
          : existing?.followUpDate || '',
      followUpNote: existing?.followUpNote || '',
      lastContactedAt: nowIso,
      interactionLog: [entry, ...prevLogs].slice(0, 100),
      aiPausedUntil: existing?.aiPausedUntil || '',
      whatsappProfileName: existing?.whatsappProfileName || '',
      nameConfirmedInChat: Boolean(existing?.nameConfirmedInChat),
    };
    saveStore();
    res.status(201).json({ ok: true, customer: store.customers[rawKey], entry });
  });

  app.get('/api/crm/export', (_req: Request, res: Response) => {
    const list = buildMergedCrmCustomers();
    const header = [
      'নাম',
      'ফোন',
      'ঠিকানা',
      'মোট অর্ডার',
      'ডেলিভার্ড',
      'চলমান/পেন্ডিং',
      'মোট খরচ (৳)',
      'ট্যাগ',
      'ফলোআপ তারিখ',
      'ফলোআপ নোট',
      'শেষ যোগাযোগ',
      'নোট',
    ].map(csvCell).join(',');
    const rows = list.map((c) =>
      [
        c.displayName,
        c.phone,
        c.address,
        c.orderCount,
        c.deliveredCount,
        c.undeliveredCount,
        c.totalSpent,
        (c.tags || []).join(' | '),
        c.followUpDate || '',
        c.followUpNote || '',
        c.lastContactedAt || c.lastSeenAt || '',
        c.notes || '',
      ].map(csvCell).join(',')
    );
    const csv = '\uFEFF' + [header, ...rows].join('\n');
    const dateStr = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="crm-customers-${dateStr}.csv"`);
    res.send(csv);
  });

  // Server Backup & Snapshot Recovery Endpoints (Admin only)
  function getBackupStatus(): BackupStatusPayload {
    const primaryStat = fs.existsSync(STORE_FILE) ? fs.statSync(STORE_FILE) : null;
    const backupStat = fs.existsSync(STORE_BACKUP_FILE) ? fs.statSync(STORE_BACKUP_FILE) : null;
    let snapshots: BackupSnapshotInfo[] = [];
    if (fs.existsSync(BACKUP_DIR)) {
      snapshots = fs
        .readdirSync(BACKUP_DIR)
        .filter((f) => f.endsWith('.json') && f.startsWith('store-'))
        .map((filename) => {
          const st = fs.statSync(path.join(BACKUP_DIR, filename));
          return {
            filename,
            createdAt: st.mtime.toISOString(),
            sizeBytes: st.size,
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 30);
    }
    return {
      primaryExists: Boolean(primaryStat),
      primarySizeBytes: primaryStat?.size || 0,
      primaryUpdatedAt: primaryStat?.mtime.toISOString() || null,
      backupCopyExists: Boolean(backupStat),
      backupCopySizeBytes: backupStat?.size || 0,
      backupCopyUpdatedAt: backupStat?.mtime.toISOString() || null,
      counts: {
        products: store.products.length,
        orders: store.orders.length,
        customers: buildMergedCrmCustomers().length,
        escalations: store.escalations.length,
      },
      snapshots,
    };
  }

  app.get('/api/backup/status', (_req: Request, res: Response) => {
    res.json(getBackupStatus());
  });

  app.post('/api/backup/create-snapshot', (_req: Request, res: Response) => {
    try {
      const serialized = JSON.stringify(store, null, 2);
      fs.writeFileSync(STORE_BACKUP_FILE, serialized, 'utf-8');
      const fileName = writeDailySnapshot(serialized, true);
      res.json({ ok: true, filename: fileName, status: getBackupStatus() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'ব্যাকআপ তৈরি করা যায়নি।' });
    }
  });

  app.get('/api/backup/download', (_req: Request, res: Response) => {
    const safeBackup = {
      exportedAt: new Date().toISOString(),
      app: 'বার্তা অটো',
      products: store.products,
      settings: store.settings,
      orders: store.orders,
      escalations: store.escalations,
      customers: store.customers,
      orderCounter: store.orderCounter,
    };
    const dateStr = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="barta-auto-backup-${dateStr}.json"`);
    res.send(JSON.stringify(safeBackup, null, 2));
  });

  app.post('/api/backup/restore', (req: Request, res: Response) => {
    try {
      let incoming: Partial<StoreData> | null = null;
      if (typeof req.body?.snapshotFile === 'string' && req.body.snapshotFile.trim()) {
        const cleanName = path.basename(req.body.snapshotFile.trim());
        if (!/^store-[a-zA-Z0-9._-]+\.json$/.test(cleanName)) {
          res.status(400).json({ error: 'সঠিক ব্যাকআপ ফাইলের নাম নয়।' });
          return;
        }
        const targetPath = path.join(BACKUP_DIR, cleanName);
        if (!fs.existsSync(targetPath)) {
          res.status(404).json({ error: 'ব্যাকআপ ফাইলটি পাওয়া যায়নি।' });
          return;
        }
        incoming = JSON.parse(fs.readFileSync(targetPath, 'utf-8')) as Partial<StoreData>;
      } else if (req.body?.data && typeof req.body.data === 'object') {
        incoming = req.body.data as Partial<StoreData>;
      } else {
        res.status(400).json({ error: 'রিস্টোর করার জন্য ব্যাকআপ ফাইল বা JSON দিন।' });
        return;
      }

      if (!incoming || (!Array.isArray(incoming.products) && !Array.isArray(incoming.orders) && typeof incoming.customers !== 'object')) {
        res.status(400).json({ error: 'ব্যাকআপ ফাইলের গঠন সঠিক নয়।' });
        return;
      }

      // Safety snapshot before restoring
      writeDailySnapshot(JSON.stringify(store, null, 2), true);

      if (Array.isArray(incoming.products)) store.products = incoming.products;
      if (incoming.settings && typeof incoming.settings === 'object') {
        store.settings = { ...store.settings, ...incoming.settings };
      }
      if (Array.isArray(incoming.orders)) store.orders = incoming.orders;
      if (Array.isArray(incoming.escalations)) store.escalations = incoming.escalations;
      if (incoming.customers && typeof incoming.customers === 'object' && !Array.isArray(incoming.customers)) {
        store.customers = incoming.customers;
      }
      if (typeof incoming.orderCounter === 'number' && incoming.orderCounter >= 1001) {
        store.orderCounter = incoming.orderCounter;
      }
      syncOrderCounterAndDeduplicateCodes();
      saveStore();
      res.json({
        ok: true,
        status: getBackupStatus(),
        products: store.products,
        settings: store.settings,
        orders: store.orders,
        escalations: store.escalations,
        customers: getSortedCustomersList(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'রিস্টোর করতে সমস্যা হয়েছে।' });
    }
  });

  // Bargaining / Discount / Wholesale Team Escalations CRUD
  const VALID_ESCALATION_STATUSES: EscalationStatus[] = ['open', 'contacted', 'resolved'];

  function handleListEscalations(_req: Request, res: Response) {
    res.json({
      escalations: store.escalations,
      openCount: store.escalations.filter((e) => e.status === 'open').length,
    });
  }

  function handleUpdateEscalation(req: Request, res: Response) {
    const idx = store.escalations.findIndex((e) => e.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'রেকর্ড পাওয়া যায়নি।' });
      return;
    }
    const existing = store.escalations[idx];
    const b = req.body ?? {};
    const status: EscalationStatus = VALID_ESCALATION_STATUSES.includes(b.status) ? b.status : existing.status;
    const updated: Escalation = {
      ...existing,
      updatedAt: new Date().toISOString(),
      status,
      phone: typeof b.phone === 'string' ? normalizePhoneField(b.phone) : existing.phone,
      teamNote: typeof b.teamNote === 'string' ? b.teamNote.trim().slice(0, 400) : existing.teamNote,
    };
    store.escalations[idx] = updated;
    saveStore();
    res.json(updated);
  }

  function handleDeleteEscalation(req: Request, res: Response) {
    const before = store.escalations.length;
    store.escalations = store.escalations.filter((e) => e.id !== req.params.id);
    if (store.escalations.length === before) {
      res.status(404).json({ error: 'রেকর্ড পাওয়া যায়নি।' });
      return;
    }
    saveStore();
    res.json({ ok: true });
  }

  app.get('/api/escalations', handleListEscalations);
  app.put('/api/escalations/:id', handleUpdateEscalation);
  app.delete('/api/escalations/:id', handleDeleteEscalation);
  app.get('/api/mobile/escalations', requireMobileToken, handleListEscalations);
  app.put('/api/mobile/escalations/:id', requireMobileToken, handleUpdateEscalation);
  app.delete('/api/mobile/escalations/:id', requireMobileToken, handleDeleteEscalation);

  // In-app Android APK update checker & direct downloader (GitHub Releases + optional private GITHUB_TOKEN)
  interface CachedUpdateMeta {
    fetchedAt: number;
    versionCode: number;
    versionName: string;
    tagName: string;
    releaseNotes: string;
    githubReleaseUrl: string;
    assetApiUrl: string | null;
    browserDownloadUrl: string | null;
    sizeBytes: number;
    publishedAt: string | null;
    canDirectDownload: boolean;
  }

  let cachedUpdateMeta: CachedUpdateMeta | null = null;
  const UPDATE_CACHE_MS = 120_000;

  function getLocalGradleVersion(): { versionCode: number; versionName: string } {
    try {
      const gradlePath = path.resolve(process.cwd(), 'android-apk/app/build.gradle.kts');
      const raw = fs.readFileSync(gradlePath, 'utf8');
      const codeMatch = raw.match(/versionCode\s*=\s*(\d+)/);
      const nameMatch = raw.match(/versionName\s*=\s*"([^"]+)"/);
      return {
        versionCode: codeMatch ? Number(codeMatch[1]) : 1,
        versionName: nameMatch ? nameMatch[1] : '1.0.0',
      };
    } catch {
      return { versionCode: 1, versionName: '1.0.0' };
    }
  }

  async function fetchLatestReleaseMeta(forceRefresh = false): Promise<CachedUpdateMeta> {
    if (!forceRefresh && cachedUpdateMeta && Date.now() - cachedUpdateMeta.fetchedAt < UPDATE_CACHE_MS) {
      return cachedUpdateMeta;
    }

    const repo = (process.env.GITHUB_REPO || 'techpointitbd-star/BARTA-AUTO').trim();
    const ghToken = (process.env.GITHUB_TOKEN || '').trim();
    const directOverrideUrl = (process.env.APP_UPDATE_APK_URL || '').trim();
    const validDirectOverride = directOverrideUrl.startsWith('https://') ? directOverrideUrl : '';

    const localVer = getLocalGradleVersion();
    const envCode = Number(process.env.APP_LATEST_VERSION_CODE || 0);
    const envName = (process.env.APP_LATEST_VERSION_NAME || '').trim();
    const fallbackReleaseUrl = `https://github.com/${repo}/releases/latest`;

    let meta: CachedUpdateMeta = {
      fetchedAt: Date.now(),
      versionCode: envCode > 0 ? envCode : localVer.versionCode,
      versionName: envName || localVer.versionName,
      tagName: `v${envName || localVer.versionName}`,
      releaseNotes: 'v2.0.0: Obsidian ডার্ক UI, ফুল অটোমেশন কন্ট্রোল ও হোম/পয়েন্ট কুরিয়ার বুকিং।',
      githubReleaseUrl: fallbackReleaseUrl,
      assetApiUrl: null,
      browserDownloadUrl: validDirectOverride || null,
      sizeBytes: 0,
      publishedAt: null,
      canDirectDownload: Boolean(validDirectOverride),
    };

    try {
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'barta-auto-server',
      };
      if (ghToken) {
        headers.Authorization = `Bearer ${ghToken}`;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const ghRes = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (ghRes.ok) {
        const rel = (await ghRes.json()) as {
          tag_name?: string;
          name?: string;
          body?: string;
          html_url?: string;
          published_at?: string;
          assets?: Array<{
            name?: string;
            size?: number;
            url?: string;
            browser_download_url?: string;
          }>;
        };

        const bodyText = rel.body || '';
        const codeInBody = bodyText.match(/VERSION_CODE\s*[:=]\s*(\d+)/i);
        const codeInTag = (rel.tag_name || '').match(/[-_]b(\d+)$/i);
        const parsedCode = codeInBody
          ? Number(codeInBody[1])
          : codeInTag
            ? Number(codeInTag[1])
            : envCode > 0
              ? envCode
              : localVer.versionCode;

        const cleanTagName = (rel.tag_name || '')
          .replace(/^v/i, '')
          .replace(/[-_]b\d+$/i, '')
          .trim();

        const apkAsset = (rel.assets || []).find((a) => (a.name || '').toLowerCase().endsWith('.apk'));
        const cleanNotes = bodyText
          .replace(/VERSION_CODE\s*[:=]\s*\d+/gi, '')
          .trim()
          .slice(0, 500);

        meta = {
          fetchedAt: Date.now(),
          versionCode: parsedCode > 0 ? parsedCode : localVer.versionCode,
          versionName: cleanTagName || envName || localVer.versionName,
          tagName: rel.tag_name || `v${localVer.versionName}`,
          releaseNotes: cleanNotes || meta.releaseNotes,
          githubReleaseUrl: rel.html_url || fallbackReleaseUrl,
          assetApiUrl: apkAsset?.url || null,
          browserDownloadUrl: validDirectOverride || apkAsset?.browser_download_url || null,
          sizeBytes: apkAsset?.size || 0,
          publishedAt: rel.published_at || null,
          canDirectDownload: Boolean(validDirectOverride || (apkAsset && (ghToken || apkAsset.browser_download_url))),
        };
      }
    } catch {
      // Keep fallback metadata silently when GitHub API is unreachable or repo is private without token
    }

    cachedUpdateMeta = meta;
    return meta;
  }

  app.get('/api/app-update/latest', async (req: Request, res: Response) => {
    const force = req.query.refresh === '1';
    const meta = await fetchLatestReleaseMeta(force);

    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
    const host = req.headers.host || `localhost:${PORT}`;
    const envAppUrl =
      process.env.APP_URL && /^https?:\/\//.test(process.env.APP_URL)
        ? process.env.APP_URL.replace(/\/$/, '')
        : '';
    const baseUrl = envAppUrl || `${proto}://${host}`;

    res.json({
      versionCode: meta.versionCode,
      versionName: meta.versionName,
      tagName: meta.tagName,
      releaseNotes: meta.releaseNotes,
      downloadUrl: `${baseUrl}/api/app-update/apk`,
      githubReleaseUrl: meta.githubReleaseUrl,
      canDirectDownload: meta.canDirectDownload,
      sizeBytes: meta.sizeBytes,
      publishedAt: meta.publishedAt,
    });
  });

  app.get('/api/app-update/apk', async (_req: Request, res: Response) => {
    const meta = await fetchLatestReleaseMeta(false);
    const ghToken = (process.env.GITHUB_TOKEN || '').trim();
    const directOverrideUrl = (process.env.APP_UPDATE_APK_URL || '').trim();

    try {
      const targetUrl = directOverrideUrl.startsWith('https://')
        ? directOverrideUrl
        : ghToken && meta.assetApiUrl
          ? meta.assetApiUrl
          : meta.browserDownloadUrl;

      if (!targetUrl) {
        res.status(404).json({
          error:
            'এখনো সরাসরি ডাউনলোডের APK রিলিজ পাওয়া যায়নি। GitHub রিপোজিটরিটি Private হলে সার্ভারে GITHUB_TOKEN দিন অথবা Releases থেকে একবার ডাউনলোড করুন।',
          githubReleaseUrl: meta.githubReleaseUrl,
        });
        return;
      }

      const headers: Record<string, string> = {
        'User-Agent': 'barta-auto-server',
      };
      if (ghToken && targetUrl === meta.assetApiUrl) {
        headers.Authorization = `Bearer ${ghToken}`;
        headers.Accept = 'application/octet-stream';
      } else {
        headers.Accept = 'application/vnd.android.package-archive, application/octet-stream, */*';
      }

      const upstream = await fetch(targetUrl, {
        headers,
        redirect: 'follow',
      });

      if (!upstream.ok || !upstream.body) {
        res.status(upstream.status === 404 ? 404 : 502).json({
          error:
            'GitHub থেকে APK ডাউনলোড করা যায়নি। রিপোজিটরি Private হলে GitHub Token সেট করুন অথবা নিচের লিংক থেকে রিলিজ পেজ খুলুন।',
          githubReleaseUrl: meta.githubReleaseUrl,
        });
        return;
      }

      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="barta-auto-v${meta.versionName}.apk"`
      );
      const contentLen = upstream.headers.get('content-length');
      if (contentLen) {
        res.setHeader('Content-Length', contentLen);
      }

      const nodeStream = Readable.fromWeb(upstream.body as unknown as NodeReadableStream<Uint8Array>);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      console.error('APK update proxy error:', err);
      res.status(502).json({
        error: 'APK আপডেট সার্ভারের সাথে সংযোগ করা যায়নি।',
        githubReleaseUrl: meta.githubReleaseUrl,
      });
    }
  });

  // Fast health check route for Cloud Run
  app.get('/healthz', (_req: Request, res: Response) => {
    res.status(200).send('ok');
  });

  // Vite middlewares in dev / static files in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (base === 'index.html' || base === 'sw.js' || base === 'manifest.webmanifest' || base.startsWith('workbox-')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Barta Auto server running on http://0.0.0.0:${PORT}`);

    // Background automatic courier tracking sync (every 10 minutes when enabled; only after DB is hydrated or on timer)
    const runBackgroundCourierSync = async () => {
      try {
        await ensureDbLoaded();
        if (store.integrations?.couriers?.autoTrackSync === false) return;
        await syncActiveCourierOrdersBatch({
          limit: 20,
          minStaleMs: 540_000,
          force: false,
        });
      } catch (err) {
        console.error('Background courier sync failed:', err);
      }
    };
    setTimeout(() => void runBackgroundCourierSync(), 45_000).unref();
    setInterval(() => void runBackgroundCourierSync(), 600_000).unref();
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
