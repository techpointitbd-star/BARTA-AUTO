import type {
  CourierProviderId,
  CourierProviderPublic,
  FraudCheckerConfigPublic,
  IntegrationsStatusPayload,
  Order,
  OrderPaymentType,
  Product,
  TelegramConfigPublic,
} from './src/types';
import { buildCourierProductOnlyNote, normalizeBdPhoneLocal } from './src/utils/contact';
import { resolveOrderPaymentBreakdown } from './src/utils/payment';

export interface CourierStoreConfig {
  steadfast: {
    enabled: boolean;
    baseUrl: string;
    apiKey: string;
    secretKey: string;
    lastSyncAt: string | null;
    lastError: string | null;
  };
  pathao: {
    enabled: boolean;
    baseUrl: string;
    clientId: string;
    clientSecret: string;
    username: string;
    password: string;
    storeId: string;
    cachedToken?: string;
    tokenExpiresAt?: number;
    lastSyncAt: string | null;
    lastError: string | null;
  };
  redx: {
    enabled: boolean;
    baseUrl: string;
    apiToken: string;
    storeId: string;
    lastSyncAt: string | null;
    lastError: string | null;
  };
  fraudChecker?: {
    enabled: boolean;
    baseUrl: string;
    apiKey: string;
    lastCheckAt: string | null;
    lastError: string | null;
  };
  defaultCourier: CourierProviderId;
  autoTrackSync: boolean;
}

export interface TelegramStoreConfig {
  enabled: boolean;
  botToken: string;
  chatId: string;
  notifyOnNewOrder: boolean;
  notifyOnCourierDispatch: boolean;
  notifyOnEscalation: boolean;
  lastSentAt: string | null;
  lastError: string | null;
}

export interface ExternalIntegrationsStore {
  couriers: CourierStoreConfig;
  telegram: TelegramStoreConfig;
  updatedAt?: string;
}

export function createDefaultExternalIntegrations(): ExternalIntegrationsStore {
  return {
    couriers: {
      defaultCourier: 'steadfast',
      autoTrackSync: true,
      steadfast: {
        enabled: false,
        baseUrl: 'https://portal.packzy.com/api/v1',
        apiKey: '',
        secretKey: '',
        lastSyncAt: null,
        lastError: null,
      },
      pathao: {
        enabled: false,
        baseUrl: 'https://api-hermes.pathao.com',
        clientId: '',
        clientSecret: '',
        username: '',
        password: '',
        storeId: '',
        lastSyncAt: null,
        lastError: null,
      },
      redx: {
        enabled: false,
        baseUrl: 'https://openapi.redx.com.bd/v1.0.0-beta',
        apiToken: '',
        storeId: '',
        lastSyncAt: null,
        lastError: null,
      },
      fraudChecker: {
        enabled: false,
        baseUrl: 'https://api.bdcourier.com/courier-check',
        apiKey: '',
        lastCheckAt: null,
        lastError: null,
      },
    },
    telegram: {
      enabled: false,
      botToken: '',
      chatId: '',
      notifyOnNewOrder: true,
      notifyOnCourierDispatch: true,
      notifyOnEscalation: true,
      lastSentAt: null,
      lastError: null,
    },
  };
}

export function normalizeExternalIntegrations(raw: unknown): ExternalIntegrationsStore {
  const def = createDefaultExternalIntegrations();
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Partial<ExternalIntegrationsStore>;
  const c = (r.couriers || {}) as Partial<CourierStoreConfig>;
  const t = (r.telegram || {}) as Partial<TelegramStoreConfig>;
  const validDefault: CourierProviderId[] = ['steadfast', 'pathao', 'redx'];
  return {
    couriers: {
      defaultCourier: validDefault.includes(c.defaultCourier as CourierProviderId)
        ? (c.defaultCourier as CourierProviderId)
        : 'steadfast',
      autoTrackSync: c.autoTrackSync !== false,
      steadfast: { ...def.couriers.steadfast, ...(c.steadfast || {}) },
      pathao: { ...def.couriers.pathao, ...(c.pathao || {}) },
      redx: { ...def.couriers.redx, ...(c.redx || {}) },
      fraudChecker: {
        ...def.couriers.fraudChecker!,
        ...(c.fraudChecker || {}),
      },
    },
    telegram: { ...def.telegram, ...t },
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : undefined,
  };
}

export function hasConfiguredExternalIntegrations(ext?: ExternalIntegrationsStore | null): boolean {
  if (!ext) return false;
  const sf = ext.couriers?.steadfast;
  const pt = ext.couriers?.pathao;
  const rx = ext.couriers?.redx;
  const fc = ext.couriers?.fraudChecker;
  const tg = ext.telegram;
  return Boolean(
    (sf?.apiKey?.trim() && sf?.secretKey?.trim()) ||
    (pt?.clientId?.trim() && pt?.clientSecret?.trim()) ||
    rx?.apiToken?.trim() ||
    fc?.apiKey?.trim() ||
    (tg?.botToken?.trim() && tg?.chatId?.trim())
  );
}

function last4(val: string | undefined): string {
  const s = (val || '').trim();
  return s.length >= 4 ? s.slice(-4) : '';
}

export function getPublicIntegrationsStatus(ext: ExternalIntegrationsStore): IntegrationsStatusPayload {
  const sf = ext.couriers.steadfast;
  const pt = ext.couriers.pathao;
  const rx = ext.couriers.redx;
  const tg = ext.telegram;

  const couriers: CourierProviderPublic[] = [
    {
      id: 'steadfast',
      label: 'Steadfast Courier',
      enabled: sf.enabled,
      configured: Boolean(sf.apiKey.trim() && sf.secretKey.trim()),
      baseUrl: sf.baseUrl,
      storeId: '',
      keyLast4: last4(sf.apiKey),
      lastSyncAt: sf.lastSyncAt,
      lastError: sf.lastError,
    },
    {
      id: 'pathao',
      label: 'Pathao Courier',
      enabled: pt.enabled,
      configured: Boolean(pt.clientId.trim() && pt.clientSecret.trim() && pt.username.trim() && pt.password.trim()),
      baseUrl: pt.baseUrl,
      storeId: pt.storeId,
      keyLast4: last4(pt.clientId),
      lastSyncAt: pt.lastSyncAt,
      lastError: pt.lastError,
    },
    {
      id: 'redx',
      label: 'RedX Courier',
      enabled: rx.enabled,
      configured: Boolean(rx.apiToken.trim()),
      baseUrl: rx.baseUrl,
      storeId: rx.storeId,
      keyLast4: last4(rx.apiToken),
      lastSyncAt: rx.lastSyncAt,
      lastError: rx.lastError,
    },
  ];

  const telegram: TelegramConfigPublic = {
    enabled: tg.enabled,
    configured: Boolean(tg.botToken.trim() && tg.chatId.trim()),
    tokenLast4: last4(tg.botToken),
    chatId: tg.chatId,
    notifyOnNewOrder: tg.notifyOnNewOrder !== false,
    notifyOnCourierDispatch: tg.notifyOnCourierDispatch !== false,
    notifyOnEscalation: tg.notifyOnEscalation !== false,
    lastSentAt: tg.lastSentAt,
    lastError: tg.lastError,
  };

  const fc = ext.couriers.fraudChecker;
  const fraudChecker: FraudCheckerConfigPublic = {
    enabled: Boolean(fc?.enabled),
    configured: Boolean(fc?.apiKey?.trim()),
    baseUrl: fc?.baseUrl || 'https://api.bdcourier.com/courier-check',
    keyLast4: last4(fc?.apiKey),
    lastCheckAt: fc?.lastCheckAt || null,
    lastError: fc?.lastError || null,
  };

  return {
    defaultCourier: ext.couriers.defaultCourier,
    autoTrackSync: ext.couriers.autoTrackSync,
    couriers,
    fraudChecker,
    telegram,
  };
}

function cleanBaseUrl(url: string, fallback: string): string {
  const s = (url || '').trim().replace(/\/+$/, '');
  if (!s) return fallback;
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== 'https:') return fallback;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return fallback;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return fallback;
  }
}

function safePhoneForCourier(phone: string): string {
  const normalized = normalizeBdPhoneLocal(phone);
  if (/^01[3-9]\d{8}$/.test(normalized)) return normalized;
  return normalized.slice(-11);
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 15000
): Promise<{ ok: boolean; status: number; data: Record<string, unknown>; retryAfterMs?: number }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await res.text();
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { raw: text.slice(0, 400) };
    }
    const retryAfterHeader = res.headers.get('retry-after');
    let retryAfterMs: number | undefined;
    if (retryAfterHeader) {
      const sec = Number(retryAfterHeader);
      if (Number.isFinite(sec) && sec > 0) {
        retryAfterMs = Math.min(120_000, Math.round(sec * 1000));
      } else {
        const dt = Date.parse(retryAfterHeader);
        if (Number.isFinite(dt) && dt > Date.now()) {
          retryAfterMs = Math.min(120_000, dt - Date.now());
        }
      }
    }
    return { ok: res.ok, status: res.status, data, retryAfterMs };
  } finally {
    clearTimeout(timer);
  }
}

async function getPathaoAccessToken(
  cfg: CourierStoreConfig['pathao']
): Promise<string> {
  if (cfg.cachedToken && cfg.tokenExpiresAt && Date.now() < cfg.tokenExpiresAt) {
    return cfg.cachedToken;
  }
  const base = cleanBaseUrl(cfg.baseUrl, 'https://api-hermes.pathao.com');
  const res = await fetchJsonWithTimeout(`${base}/aladdin/api/v1/issue-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_id: cfg.clientId.trim(),
      client_secret: cfg.clientSecret.trim(),
      username: cfg.username.trim(),
      password: cfg.password.trim(),
      grant_type: 'password',
    }),
  });
  const token = String(res.data.access_token || '').trim();
  if (!res.ok || !token) {
    const msg = String(res.data.message || res.data.error || `HTTP ${res.status}`);
    throw new Error(`Pathao টোকেন পাওয়া যায়নি: ${msg}`);
  }
  const expiresInSec = Number(res.data.expires_in) || 3600;
  cfg.cachedToken = token;
  cfg.tokenExpiresAt = Date.now() + Math.max(300, expiresInSec - 120) * 1000;
  return token;
}

export type CourierDeliveryMode = 'home' | 'point';

export interface CourierDispatchResult {
  courierName: string;
  trackingCode: string;
  courierStatus: string;
  consignmentId: string;
  deliveryType: CourierDeliveryMode;
  codAmountSent: number;
  advanceAmount: number;
  paymentType: OrderPaymentType;
}

export async function dispatchOrderViaCourierApi(
  ext: ExternalIntegrationsStore,
  provider: CourierProviderId,
  order: Order,
  products: Product[] = [],
  deliveryType: CourierDeliveryMode = 'home'
): Promise<CourierDispatchResult> {
  const mode: CourierDeliveryMode = deliveryType === 'point' ? 'point' : 'home';
  const recipientPhone = safePhoneForCourier(order.phone);
  if (recipientPhone.length < 10) {
    throw new Error('কুরিয়ারে পাঠাতে সঠিক মোবাইল নম্বর প্রয়োজন।');
  }
  if (!order.address || order.address.trim().length < 4) {
    throw new Error('কুরিয়ারে পাঠাতে কাস্টমারের সম্পূর্ণ ঠিকানা প্রয়োজন।');
  }

  // Strictly ONLY product name + quantity/weight (NO customer name, phone, address, or internal order notes)
  const baseProductNote = buildCourierProductOnlyNote(order, products) || `${order.productName} ${order.quantity} kg`;
  const productOnlyNote =
    mode === 'point' ? `${baseProductNote} | Point Delivery` : baseProductNote;
  const payment = resolveOrderPaymentBreakdown({
    totalAmount: order.totalAmount || 0,
    deliveryCharge: order.deliveryCharge || 0,
    advanceAmount: order.advanceAmount,
    paymentType: order.paymentType,
    paymentMethod: order.paymentMethod,
    codAmount: order.codAmount,
  });
  const codAmount = payment.codAmount;

  if (provider === 'steadfast') {
    const sf = ext.couriers.steadfast;
    if (!sf.apiKey.trim() || !sf.secretKey.trim()) {
      throw new Error('Steadfast Api-Key এবং Secret-Key সেট করা নেই।');
    }
    const base = cleanBaseUrl(sf.baseUrl, 'https://portal.packzy.com/api/v1');
    const res = await fetchJsonWithTimeout(`${base}/create_order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Api-Key': sf.apiKey.trim(),
        'Secret-Key': sf.secretKey.trim(),
      },
      body: JSON.stringify({
        invoice: order.orderCode,
        recipient_name: order.customerName || order.senderName || 'Customer',
        recipient_phone: recipientPhone,
        recipient_address: order.address.trim(),
        cod_amount: codAmount,
        note: productOnlyNote.slice(0, 250),
        delivery_type: mode === 'point' ? 1 : 0,
      }),
    });
    const consignment = (res.data.consignment || {}) as Record<string, unknown>;
    const rawConsignmentId =
      consignment.consignment_id ?? res.data.consignment_id ?? consignment.parcel_id ?? consignment.id ?? '';
    const consignmentId = String(rawConsignmentId || '').trim();
    const trackingCode = String(
      consignment.tracking_code || res.data.tracking_code || ''
    ).trim();
    if (!res.ok || (!consignmentId && !trackingCode)) {
      const errMsg = String(res.data.message || res.data.errors || `HTTP ${res.status}`);
      sf.lastError = errMsg.slice(0, 200);
      throw new Error(`Steadfast এরর: ${errMsg}`);
    }
    sf.lastError = null;
    sf.lastSyncAt = new Date().toISOString();
    return {
      courierName: 'Steadfast',
      trackingCode,
      consignmentId,
      courierStatus: String(consignment.status || 'in_review'),
      deliveryType: mode,
      codAmountSent: codAmount,
      advanceAmount: payment.advanceAmount,
      paymentType: payment.paymentType,
    };
  }

  if (provider === 'pathao') {
    const pt = ext.couriers.pathao;
    if (!pt.clientId.trim() || !pt.clientSecret.trim() || !pt.username.trim() || !pt.password.trim()) {
      throw new Error('Pathao API credentials সম্পূর্ণ সেট করা নেই।');
    }
    const token = await getPathaoAccessToken(pt);
    const base = cleanBaseUrl(pt.baseUrl, 'https://api-hermes.pathao.com');
    const storeIdNum = Number(pt.storeId) || 0;
    const res = await fetchJsonWithTimeout(`${base}/aladdin/api/v1/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        store_id: storeIdNum || undefined,
        merchant_order_id: order.orderCode,
        recipient_name: order.customerName || order.senderName || 'Customer',
        recipient_phone: recipientPhone,
        recipient_address: order.address.trim(),
        delivery_type: 48,
        item_type: 2,
        special_instruction:
          mode === 'point'
            ? `Point Delivery / Hub Pickup - ${baseProductNote}`.slice(0, 250)
            : baseProductNote.slice(0, 250),
        item_quantity: Math.max(1, Math.round(order.quantity || 1)),
        item_weight: 1,
        item_description: baseProductNote.slice(0, 250),
        amount_to_collect: codAmount,
      }),
    });
    const inner = (res.data.data || {}) as Record<string, unknown>;
    const consignmentId = String(inner.consignment_id || '').trim();
    if (!res.ok || !consignmentId) {
      const errMsg = String(res.data.message || `HTTP ${res.status}`);
      pt.lastError = errMsg.slice(0, 200);
      throw new Error(`Pathao এরর: ${errMsg}`);
    }
    pt.lastError = null;
    pt.lastSyncAt = new Date().toISOString();
    return {
      courierName: 'Pathao',
      trackingCode: consignmentId,
      consignmentId,
      courierStatus: String(inner.order_status || 'Pending'),
      deliveryType: mode,
      codAmountSent: codAmount,
      advanceAmount: payment.advanceAmount,
      paymentType: payment.paymentType,
    };
  }

  // RedX
  const rx = ext.couriers.redx;
  if (!rx.apiToken.trim()) {
    throw new Error('RedX API Access Token সেট করা নেই।');
  }
  const base = cleanBaseUrl(rx.baseUrl, 'https://openapi.redx.com.bd/v1.0.0-beta');
  const res = await fetchJsonWithTimeout(`${base}/parcel`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'API-ACCESS-TOKEN': `Bearer ${rx.apiToken.trim()}`,
    },
    body: JSON.stringify({
      customer_name: order.customerName || order.senderName || 'Customer',
      customer_phone: recipientPhone,
      delivery_area: order.deliveryArea === 'inside_dhaka' ? 'Dhaka' : 'Outside Dhaka',
      delivery_area_id: 1,
      customer_address: order.address.trim(),
      merchant_invoice_id: order.orderCode,
      cash_collection_amount: codAmount,
      parcel_weight: 1000,
      instruction:
        mode === 'point'
          ? `Point Delivery / Hub Pickup - ${baseProductNote}`.slice(0, 250)
          : baseProductNote.slice(0, 250),
      // Keep declared parcel value at total bill when full prepaid so insurance/API validation stays accurate
      value: Math.max(0, Math.round(order.totalAmount || codAmount)),
      pickup_store_id: rx.storeId ? Number(rx.storeId) || undefined : undefined,
    }),
  });
  const trackingId = String(res.data.tracking_id || '').trim();
  if (!res.ok || !trackingId) {
    const errMsg = String(res.data.message || `HTTP ${res.status}`);
    rx.lastError = errMsg.slice(0, 200);
    throw new Error(`RedX এরর: ${errMsg}`);
  }
  rx.lastError = null;
  rx.lastSyncAt = new Date().toISOString();
  return {
    courierName: 'RedX',
    trackingCode: trackingId,
    consignmentId: trackingId,
    courierStatus: 'pickup-pending',
    deliveryType: mode,
    codAmountSent: codAmount,
    advanceAmount: payment.advanceAmount,
    paymentType: payment.paymentType,
  };
}

function inferCourierProvider(order: Order, fallback: CourierProviderId): CourierProviderId {
  const n = (order.courierName || '').toLowerCase();
  if (n.includes('steadfast')) return 'steadfast';
  if (n.includes('pathao')) return 'pathao';
  if (n.includes('redx')) return 'redx';
  return fallback;
}

function cleanCourierNoteText(raw: unknown): string {
  const s = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!s) return '';
  if (
    /^(ok|success|successful|done|fetched|status\s+fetched\s+successfully|order\s+fetched|null|undefined|n\/a|none)$/i.test(
      s
    )
  ) {
    return '';
  }
  return s.slice(0, 240);
}

function pickFirstCourierReason(sources: Array<Record<string, unknown> | null | undefined>): string {
  const keys = [
    'hold_reason',
    'tracking_message',
    'delivery_note',
    'cancel_reason',
    'reason',
    'remarks',
    'order_status_slug',
    'message_bn',
    'message_en',
    'error_message',
  ];
  for (const src of sources) {
    if (!src || typeof src !== 'object') continue;
    for (const k of keys) {
      const cleaned = cleanCourierNoteText(src[k]);
      if (cleaned) return cleaned;
    }
  }
  return '';
}

export interface CourierStatusInterpretation {
  rawStatus: string;
  statusText: string;
  mappedOrderStatus: 'delivered' | 'cancelled' | 'shipped' | null;
  isHold: boolean;
  holdReason: string;
}

export function interpretCourierStatus(
  rawStatusInput: string,
  explicitReasonInput = ''
): CourierStatusInterpretation {
  const raw = String(rawStatusInput || '').trim();
  const explicitReason = cleanCourierNoteText(explicitReasonInput);
  if (!raw) {
    return {
      rawStatus: '',
      statusText: '',
      mappedOrderStatus: null,
      isHold: false,
      holdReason: explicitReason,
    };
  }
  const low = raw.toLowerCase().replace(/[\s-]+/g, '_');

  // 1. Delivered / Partial Delivered / Payment settled
  if (
    /^(partial_delivered|partial_delivered_approval_pending|partial_delivery)$/i.test(low) ||
    /আংশিক\s*ডেলিভারি/.test(raw)
  ) {
    return {
      rawStatus: raw,
      statusText: 'আংশিক ডেলিভারি (Partial Delivered)',
      mappedOrderStatus: 'delivered',
      isHold: false,
      holdReason: explicitReason || 'আংশিক ডেলিভারি হয়েছে — কুরিয়ার প্যানেলে কালেকশন অ্যামাউন্ট যাচাই করুন।',
    };
  }
  if (
    /^(delivered|delivered_approval_pending|payment_invoice|completed)$/i.test(low) ||
    /ডেলিভারি\s*সম্পন্ন|ডেলিভার্ড/.test(raw)
  ) {
    return {
      rawStatus: raw,
      statusText: 'ডেলিভারি সম্পন্ন (Delivered)',
      mappedOrderStatus: 'delivered',
      isHold: false,
      holdReason: '',
    };
  }

  // 2. Cancelled / Returned / Pickup Cancelled
  if (
    /^(cancelled|canceled|cancelled_approval_pending|canceled_approval_pending|returned|return|return_ongoing|returned_to_merchant|merchant_returned|pickup_cancelled|pickup_canceled|exchange)$/i.test(
      low
    ) ||
    /বাতিল|ক্যানসেল|ক্যান্সেল|রিটার্ন/.test(raw)
  ) {
    const isReturn = /return|রিটার্ন/i.test(raw);
    return {
      rawStatus: raw,
      statusText: isReturn ? 'রিটার্ন / ক্যানসেল (Returned)' : 'ক্যানসেলড (Cancelled)',
      mappedOrderStatus: 'cancelled',
      isHold: false,
      holdReason: explicitReason,
    };
  }

  // 3. Hold / Stuck / Delivery Failed / Pickup Issue
  if (
    /^(hold|on_hold|delivery_hold|hold_at_hub|agent_hold|delivery_failed|pickup_failed|pickup_problem|area_change|return_pending)$/i.test(
      low
    ) ||
    /\b(hold|on_hold|delivery_hold|delivery_failed|pickup_failed)\b/i.test(low) ||
    /হোল্ড|ব্যর্থ|আটকে|সমস্যা/.test(raw)
  ) {
    const isFailed = /failed|ব্যর্থ/i.test(raw);
    return {
      rawStatus: raw,
      statusText: isFailed ? 'ডেলিভারি ব্যর্থ / হোল্ড (Failed/Hold)' : 'হোল্ডে আছে (Hold)',
      mappedOrderStatus: 'shipped',
      isHold: true,
      holdReason:
        explicitReason ||
        (isFailed
          ? 'ডেলিভারি চেষ্টা ব্যর্থ হয়েছে — কাস্টমারের নম্বর খোলা আছে কিনা ও ঠিকানা যাচাই করুন।'
          : 'কুরিয়ারে পার্সেলটি হোল্ডে আছে — কাস্টমার বা কুরিয়ার হাবে যোগাযোগ করে সমস্যা সমাধান করুন।'),
    };
  }

  // 4. Active transit / review / pending pickup
  if (/^in_review$/i.test(low)) {
    return {
      rawStatus: raw,
      statusText: 'রিভিউতে (In Review)',
      mappedOrderStatus: 'shipped',
      isHold: false,
      holdReason: '',
    };
  }
  if (/^(pending|pickup_pending|ready_for_pickup|pickup_requested)$/i.test(low)) {
    return {
      rawStatus: raw,
      statusText: 'পিকআপ অপেক্ষায় (Pending Pickup)',
      mappedOrderStatus: 'shipped',
      isHold: false,
      holdReason: '',
    };
  }
  if (
    /^(picked_up|in_transit|transit|at_sorting_hub|at_delivery_hub|out_for_delivery|assigned_for_delivery|sorting|received_at_hub)$/i.test(
      low
    ) ||
    /transit|picked|delivery|Sorting|Hub/i.test(raw)
  ) {
    return {
      rawStatus: raw,
      statusText: raw,
      mappedOrderStatus: 'shipped',
      isHold: false,
      holdReason: '',
    };
  }

  return {
    rawStatus: raw,
    statusText: raw,
    mappedOrderStatus: null,
    isHold: false,
    holdReason: explicitReason,
  };
}

export interface CourierTrackingSyncResult {
  statusText: string;
  rawStatus: string;
  mappedOrderStatus: 'delivered' | 'cancelled' | 'shipped' | null;
  isHold: boolean;
  holdReason: string;
  provider: CourierProviderId;
  consignmentId?: string;
  trackingCode?: string;
}

export function hasCourierTrackingCredentials(
  ext: ExternalIntegrationsStore,
  order: Order
): boolean {
  const provider = inferCourierProvider(order, ext.couriers.defaultCourier);
  if (provider === 'steadfast') {
    const sf = ext.couriers.steadfast;
    return Boolean(
      sf.apiKey.trim() &&
        sf.secretKey.trim() &&
        (order.trackingCode?.trim() || order.consignmentId?.trim() || order.orderCode?.trim())
    );
  }
  const hasCode = Boolean((order.trackingCode || order.consignmentId || '').trim());
  if (!hasCode) return false;
  if (provider === 'pathao') {
    const pt = ext.couriers.pathao;
    return Boolean(pt.clientId.trim() && pt.clientSecret.trim() && pt.username.trim() && pt.password.trim());
  }
  if (provider === 'redx') {
    const rx = ext.couriers.redx;
    return Boolean(rx.apiToken.trim());
  }
  return false;
}

export async function fetchCourierTrackingStatus(
  ext: ExternalIntegrationsStore,
  order: Order
): Promise<CourierTrackingSyncResult> {
  const code = (order.trackingCode || order.consignmentId || '').trim();
  const provider = inferCourierProvider(order, ext.couriers.defaultCourier);

  if (provider === 'steadfast') {
    const sf = ext.couriers.steadfast;
    if (!sf.apiKey.trim() || !sf.secretKey.trim()) {
      throw new Error('Steadfast API কী সেট করা নেই।');
    }
    const base = cleanBaseUrl(sf.baseUrl, 'https://portal.packzy.com/api/v1');
    const headers = {
      'Api-Key': sf.apiKey.trim(),
      'Secret-Key': sf.secretKey.trim(),
    };
    let status = '';
    let reason = '';
    let foundCid = '';
    let foundTrk = '';

    const pickCid = (root: Record<string, unknown>, cons: Record<string, unknown>): string => {
      const candidates = [
        root.consignment_id,
        cons.consignment_id,
        root.parcel_id,
        cons.parcel_id,
        typeof cons.id === 'number' ? cons.id : '',
      ];
      for (const c of candidates) {
        const s = String(c ?? '').trim();
        if (s && s !== '0') return s;
      }
      return '';
    };

    // 1. Try invoice lookup first when we have orderCode (Steadfast often includes consignment_id here)
    if (order.orderCode?.trim()) {
      try {
        const invRes = await fetchJsonWithTimeout(
          `${base}/status_by_invoice/${encodeURIComponent(order.orderCode.trim())}`,
          { method: 'GET', headers }
        );
        if (invRes.ok) {
          const cons = (invRes.data.consignment || invRes.data) as Record<string, unknown>;
          status = String(invRes.data.delivery_status || cons.delivery_status || cons.status || '').trim();
          reason = pickFirstCourierReason([cons, invRes.data]);
          foundCid = pickCid(invRes.data, cons);
          foundTrk = String(invRes.data.tracking_code ?? cons.tracking_code ?? '').trim();
        }
      } catch {
        // Fallback below
      }
    }

    // 2. Try numeric consignment ID lookup if present
    if ((!status || !foundCid) && order.consignmentId?.trim()) {
      try {
        const cidRes = await fetchJsonWithTimeout(
          `${base}/status_by_cid/${encodeURIComponent(order.consignmentId.trim())}`,
          { method: 'GET', headers }
        );
        if (cidRes.ok) {
          const cons = (cidRes.data.consignment || cidRes.data) as Record<string, unknown>;
          status = status || String(cidRes.data.delivery_status || cons.delivery_status || cons.status || '').trim();
          reason = reason || pickFirstCourierReason([cons, cidRes.data]);
          foundCid = foundCid || pickCid(cidRes.data, cons) || String(order.consignmentId).trim();
          foundTrk = foundTrk || String(cidRes.data.tracking_code ?? cons.tracking_code ?? '').trim();
        }
      } catch {
        // Fallback below
      }
    }

    // 3. Fallback to tracking code lookup
    if ((!status || !foundCid) && code) {
      const res = await fetchJsonWithTimeout(`${base}/status_by_trackingcode/${encodeURIComponent(code)}`, {
        method: 'GET',
        headers,
      });
      const cons = (res.data.consignment || res.data) as Record<string, unknown>;
      if (res.ok) {
        status = status || String(res.data.delivery_status || cons.delivery_status || res.data.status || '').trim();
        reason = reason || pickFirstCourierReason([cons, res.data]);
        foundCid = foundCid || pickCid(res.data, cons);
        foundTrk = foundTrk || String(res.data.tracking_code ?? cons.tracking_code ?? '').trim();
      } else if (!status) {
        const msg = String(res.data.message || `HTTP ${res.status}`);
        sf.lastError = msg.slice(0, 200);
        throw new Error(`Steadfast ট্র্যাকিং এরর: ${msg}`);
      }
    }

    if (!status && !foundCid) {
      throw new Error('এই অর্ডারের Steadfast স্ট্যাটাস বা পার্সেল ID পাওয়া যায়নি।');
    }
    sf.lastError = null;
    sf.lastSyncAt = new Date().toISOString();
    const interpreted = interpretCourierStatus(status || order.courierStatus || 'in_review', reason);
    return {
      statusText: interpreted.statusText || status || order.courierStatus || 'in_review',
      rawStatus: interpreted.rawStatus,
      mappedOrderStatus: interpreted.mappedOrderStatus,
      isHold: interpreted.isHold,
      holdReason: interpreted.holdReason,
      provider,
      consignmentId: foundCid || undefined,
      trackingCode: foundTrk || undefined,
    };
  }

  if (!code) {
    throw new Error('এই অর্ডারে কোনো পার্সেল / Tracking কোড নেই।');
  }

  if (provider === 'pathao') {
    const pt = ext.couriers.pathao;
    const token = await getPathaoAccessToken(pt);
    const base = cleanBaseUrl(pt.baseUrl, 'https://api-hermes.pathao.com');
    const res = await fetchJsonWithTimeout(`${base}/aladdin/api/v1/orders/${encodeURIComponent(code)}/info`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
    const inner = (res.data.data || {}) as Record<string, unknown>;
    const status = String(inner.order_status || '').trim();
    const reason = pickFirstCourierReason([inner, res.data]);
    if (!res.ok || !status) {
      const msg = String(res.data.message || `HTTP ${res.status}`);
      pt.lastError = msg.slice(0, 200);
      throw new Error(`Pathao ট্র্যাকিং এরর: ${msg}`);
    }
    pt.lastError = null;
    pt.lastSyncAt = new Date().toISOString();
    const interpreted = interpretCourierStatus(status, reason);
    return {
      statusText: interpreted.statusText || status,
      rawStatus: interpreted.rawStatus,
      mappedOrderStatus: interpreted.mappedOrderStatus,
      isHold: interpreted.isHold,
      holdReason: interpreted.holdReason,
      provider,
    };
  }

  const rx = ext.couriers.redx;
  if (!rx.apiToken.trim()) {
    throw new Error('RedX API Access Token সেট করা নেই।');
  }
  const base = cleanBaseUrl(rx.baseUrl, 'https://openapi.redx.com.bd/v1.0.0-beta');
  const res = await fetchJsonWithTimeout(`${base}/parcel/track/${encodeURIComponent(code)}`, {
    method: 'GET',
    headers: { 'API-ACCESS-TOKEN': `Bearer ${rx.apiToken.trim()}` },
  });
  const trackingList = Array.isArray(res.data.tracking) ? (res.data.tracking as Array<Record<string, unknown>>) : [];
  const latest = trackingList.length > 0 ? trackingList[trackingList.length - 1] : null;
  const rawAction = String(latest?.status || res.data.status || '').trim();
  const noteMsg = cleanCourierNoteText(latest?.message_bn || latest?.message_en || res.data.reason || '');
  const status = rawAction || noteMsg;
  if (!res.ok || !status) {
    const msg = String(res.data.message || `HTTP ${res.status}`);
    rx.lastError = msg.slice(0, 200);
    throw new Error(`RedX ট্র্যাকিং এরর: ${msg}`);
  }
  rx.lastError = null;
  rx.lastSyncAt = new Date().toISOString();
  const interpreted = interpretCourierStatus(status, noteMsg !== status ? noteMsg : '');
  return {
    statusText: interpreted.statusText || status,
    rawStatus: interpreted.rawStatus,
    mappedOrderStatus: interpreted.mappedOrderStatus,
    isHold: interpreted.isHold,
    holdReason: interpreted.holdReason,
    provider,
  };
}

export async function testCourierConnection(
  ext: ExternalIntegrationsStore,
  provider: CourierProviderId
): Promise<string> {
  if (provider === 'steadfast') {
    const sf = ext.couriers.steadfast;
    if (!sf.apiKey.trim() || !sf.secretKey.trim()) throw new Error('Steadfast Api-Key ও Secret-Key দিন।');
    const base = cleanBaseUrl(sf.baseUrl, 'https://portal.packzy.com/api/v1');
    const res = await fetchJsonWithTimeout(`${base}/get_balance`, {
      method: 'GET',
      headers: {
        'Api-Key': sf.apiKey.trim(),
        'Secret-Key': sf.secretKey.trim(),
      },
    });
    if (!res.ok) throw new Error(String(res.data.message || `HTTP ${res.status}`));
    sf.lastError = null;
    sf.lastSyncAt = new Date().toISOString();
    const bal = res.data.current_balance;
    return bal !== undefined ? `সংযোগ সফল! বর্তমান ব্যালেন্স: ৳${bal}` : 'Steadfast API সংযোগ সফল!';
  }

  if (provider === 'pathao') {
    const pt = ext.couriers.pathao;
    pt.cachedToken = undefined;
    await getPathaoAccessToken(pt);
    pt.lastError = null;
    pt.lastSyncAt = new Date().toISOString();
    return 'Pathao API টোকেন ও সংযোগ সফল!';
  }

  const rx = ext.couriers.redx;
  if (!rx.apiToken.trim()) throw new Error('RedX API Access Token দিন।');
  const base = cleanBaseUrl(rx.baseUrl, 'https://openapi.redx.com.bd/v1.0.0-beta');
  const res = await fetchJsonWithTimeout(`${base}/pickup/stores`, {
    method: 'GET',
    headers: { 'API-ACCESS-TOKEN': `Bearer ${rx.apiToken.trim()}` },
  });
  if (!res.ok) throw new Error(String(res.data.message || `HTTP ${res.status}`));
  rx.lastError = null;
  rx.lastSyncAt = new Date().toISOString();
  return 'RedX API সংযোগ সফল!';
}

export async function sendTelegramAlert(
  ext: ExternalIntegrationsStore,
  text: string,
  opts?: { force?: boolean }
): Promise<{ ok: boolean; error?: string }> {
  const tg = ext.telegram;
  if (!opts?.force && !tg.enabled) return { ok: false };
  if (!tg.botToken.trim() || !tg.chatId.trim()) {
    const err = 'Telegram Bot Token বা Chat ID সেট করা নেই।';
    tg.lastError = err;
    return { ok: false, error: err };
  }
  try {
    const url = `https://api.telegram.org/bot${tg.botToken.trim()}/sendMessage`;
    const res = await fetchJsonWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: tg.chatId.trim(),
        text: text.slice(0, 3900),
      }),
    });
    if (!res.ok || res.data.ok === false) {
      const err = String(res.data.description || `HTTP ${res.status}`);
      tg.lastError = err.slice(0, 200);
      return { ok: false, error: err };
    }
    tg.lastError = null;
    tg.lastSentAt = new Date().toISOString();
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Telegram নেটওয়ার্ক এরর';
    tg.lastError = msg.slice(0, 200);
    return { ok: false, error: msg };
  }
}

export function formatTelegramOrderMessage(shopName: string, order: Order): string {
  const itemsText =
    Array.isArray(order.items) && order.items.length > 0
      ? order.items
          .map((it, i) => `${i + 1}. ${it.productName} × ${it.quantity} = ৳${Math.round(it.unitPrice * it.quantity)}`)
          .join('\n')
      : `${order.productName} × ${order.quantity}`;
  return [
    `🛒 নতুন অর্ডার — ${shopName}`,
    `অর্ডার নং: ${order.orderCode}`,
    `নাম: ${order.customerName}`,
    order.phone ? `মোবাইল: ${normalizeBdPhoneLocal(order.phone) || order.phone}` : '',
    order.address ? `ঠিকানা: ${order.address}` : '',
    '',
    'পণ্যসমূহ:',
    itemsText,
    '',
    `ডেলিভারি চার্জ: ৳${order.deliveryCharge}`,
    `মোট বিল: ৳${order.totalAmount}`,
    order.trackingCode ? `কুরিয়ার CN: ${order.courierName} (${order.trackingCode})` : '',
  ]
    .filter((l, idx, arr) => (l === '' ? idx > 0 && arr[idx - 1] !== '' : true))
    .join('\n')
    .trim();
}

export interface SteadfastFraudCheckResult {
  configured: boolean;
  available: boolean;
  phone: string;
  totalParcels: number;
  delivered: number;
  cancelled: number;
  successRate: number | null;
  cancelRate: number | null;
  returnRatio?: number | null;
  mode?: 'counts' | 'score';
  volumeBand?: string;
  volumeRange?: string;
  fraudCategories?: string[];
  rateLimited?: boolean;
  retryAfterSec?: number;
  message?: string;
}

const STEADFAST_MIN_GAP_MS = 750;
let steadfastFraudCooldownUntil = 0;
let steadfastLastFraudCallAt = 0;

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parsePercentNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const cleaned = String(raw).replace(/%/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.min(100, Math.round(num * 10) / 10);
}

export function getSteadfastFraudCooldownSec(): number {
  const rem = steadfastFraudCooldownUntil - Date.now();
  return rem > 0 ? Math.ceil(rem / 1000) : 0;
}

export async function fetchSteadfastFraudCheck(
  ext: ExternalIntegrationsStore,
  rawPhone: string
): Promise<SteadfastFraudCheckResult> {
  const phone = normalizeBdPhoneLocal(rawPhone) || safePhoneForCourier(rawPhone);
  const sf = ext.couriers.steadfast;
  if (!sf?.apiKey?.trim() || !sf?.secretKey?.trim()) {
    return {
      configured: false,
      available: false,
      phone,
      totalParcels: 0,
      delivered: 0,
      cancelled: 0,
      successRate: null,
      cancelRate: null,
      message: 'Steadfast API কী সেট করা নেই — শুধু আপনার শপের হিস্ট্রি দেখানো হচ্ছে।',
    };
  }
  if (!phone || phone.length < 10) {
    return {
      configured: true,
      available: false,
      phone,
      totalParcels: 0,
      delivered: 0,
      cancelled: 0,
      successRate: null,
      cancelRate: null,
      message: 'সঠিক ১১ ডিজিটের মোবাইল নম্বর নেই।',
    };
  }

  const cooldownSec = getSteadfastFraudCooldownSec();
  if (cooldownSec > 0) {
    return {
      configured: true,
      available: false,
      phone,
      totalParcels: 0,
      delivered: 0,
      cancelled: 0,
      successRate: null,
      cancelRate: null,
      rateLimited: true,
      retryAfterSec: cooldownSec,
      message: `Steadfast সাময়িক রেট লিমিটে আছে — ${cooldownSec} সেকেন্ড পর আবার চেষ্টা করুন।`,
    };
  }

  // Enforce gentle spacing between requests so Steadfast doesn't return HTTP 429
  const elapsed = Date.now() - steadfastLastFraudCallAt;
  if (elapsed < STEADFAST_MIN_GAP_MS) {
    await sleepMs(STEADFAST_MIN_GAP_MS - elapsed);
  }
  steadfastLastFraudCallAt = Date.now();

  const base = cleanBaseUrl(sf.baseUrl, 'https://portal.packzy.com/api/v1');
  const headers = {
    'Api-Key': sf.apiKey.trim(),
    'Secret-Key': sf.secretKey.trim(),
    Accept: 'application/json',
  };

  const makeRateLimitedResult = (retryAfterMs?: number): SteadfastFraudCheckResult => {
    const waitMs = Math.max(15_000, Math.min(90_000, retryAfterMs ?? 45_000));
    steadfastFraudCooldownUntil = Date.now() + waitMs;
    const waitSec = Math.ceil(waitMs / 1000);
    return {
      configured: true,
      available: false,
      phone,
      totalParcels: 0,
      delivered: 0,
      cancelled: 0,
      successRate: null,
      cancelRate: null,
      rateLimited: true,
      retryAfterSec: waitSec,
      message: `Steadfast সাময়িক রেট লিমিট (HTTP 429) — ${waitSec} সেকেন্ড পর রিফ্রেশ করুন।`,
    };
  };

  const parseSteadfastPayload = (
    rawData: Record<string, unknown>,
    preferScoreMode: boolean
  ): SteadfastFraudCheckResult => {
    const payload =
      rawData?.data && typeof rawData.data === 'object'
        ? (rawData.data as Record<string, unknown>)
        : rawData;

    const delivered = Math.max(
      0,
      Math.round(Number(payload.total_delivered ?? payload.delivered ?? 0) || 0)
    );
    const cancelled = Math.max(
      0,
      Math.round(
        Number(payload.total_cancelled ?? payload.total_canceled ?? payload.cancelled ?? 0) || 0
      )
    );
    const rawTotal = Math.max(
      0,
      Math.round(Number(payload.total_parcels ?? payload.total_orders ?? payload.total ?? 0) || 0)
    );
    const totalParcels = Math.max(rawTotal, delivered + cancelled);
    const decided = delivered + cancelled;

    const deliveryRatio = parsePercentNumber(
      payload.delivery_ratio ?? payload.delivery_success_rate ?? payload.success_rate
    );
    const cancelRatio = parsePercentNumber(
      payload.cancellation_ratio ?? payload.cancel_ratio ?? payload.cancel_rate
    );
    const returnRatio = parsePercentNumber(payload.return_ratio);
    const volumeBand = String(payload.volume_band ?? '').trim().slice(0, 40);
    const volumeRange = String(payload.volume_range ?? '').trim().slice(0, 60);
    const fraudCategories = Array.isArray(payload.fraud_categories)
      ? payload.fraud_categories.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 6)
      : [];

    const hasScoreFields =
      deliveryRatio !== null ||
      cancelRatio !== null ||
      returnRatio !== null ||
      Boolean(volumeBand) ||
      Boolean(volumeRange);

    let successRate: number | null = null;
    let cancelRate: number | null = null;
    let mode: 'counts' | 'score' = 'counts';

    if (decided > 0) {
      successRate =
        deliveryRatio !== null ? deliveryRatio : Math.round((delivered / decided) * 1000) / 10;
      cancelRate =
        cancelRatio !== null ? cancelRatio : Math.round(Math.max(0, 100 - successRate) * 10) / 10;
      mode = 'counts';
    } else if (hasScoreFields || preferScoreMode) {
      const noVolume = /^(none|zero|no_data|unknown|n\/a)$/i.test(volumeBand);
      if (!noVolume || (deliveryRatio !== null && deliveryRatio > 0) || (cancelRatio !== null && cancelRatio > 0)) {
        if (deliveryRatio !== null) {
          successRate = deliveryRatio;
          cancelRate =
            cancelRatio !== null
              ? cancelRatio
              : returnRatio !== null
                ? returnRatio
                : Math.round(Math.max(0, 100 - deliveryRatio) * 10) / 10;
        } else if (cancelRatio !== null) {
          cancelRate = cancelRatio;
          successRate = Math.round(Math.max(0, 100 - cancelRatio) * 10) / 10;
        }
      }
      mode = 'score';
    }

    return {
      configured: true,
      available: true,
      phone,
      totalParcels,
      delivered,
      cancelled,
      successRate,
      cancelRate,
      returnRatio,
      mode,
      volumeBand: volumeBand || undefined,
      volumeRange: volumeRange || undefined,
      fraudCategories: fraudCategories.length > 0 ? fraudCategories : undefined,
    };
  };

  try {
    // 1. Prefer Steadfast's new score endpoint (/fraud_check/score/{phone})
    const scoreRes = await fetchJsonWithTimeout(
      `${base}/fraud_check/score/${encodeURIComponent(phone)}`,
      { method: 'GET', headers }
    );
    if (scoreRes.status === 429) {
      return makeRateLimitedResult(scoreRes.retryAfterMs);
    }
    if (scoreRes.ok) {
      return parseSteadfastPayload(scoreRes.data, true);
    }
    if (scoreRes.status === 401 || scoreRes.status === 403) {
      return {
        configured: true,
        available: false,
        phone,
        totalParcels: 0,
        delivered: 0,
        cancelled: 0,
        successRate: null,
        cancelRate: null,
        message: `Steadfast API কী সঠিক নয় (HTTP ${scoreRes.status})।`,
      };
    }

    // 2. Fall back to legacy /fraud_check/{phone} only if /score/ endpoint isn't found
    if (scoreRes.status === 404 || scoreRes.status === 405) {
      await sleepMs(400);
      steadfastLastFraudCallAt = Date.now();
      const legacyRes = await fetchJsonWithTimeout(
        `${base}/fraud_check/${encodeURIComponent(phone)}`,
        { method: 'GET', headers }
      );
      if (legacyRes.status === 429) {
        return makeRateLimitedResult(legacyRes.retryAfterMs);
      }
      if (!legacyRes.ok) {
        return {
          configured: true,
          available: false,
          phone,
          totalParcels: 0,
          delivered: 0,
          cancelled: 0,
          successRate: null,
          cancelRate: null,
          message: String(
            legacyRes.data?.message || `Steadfast সাড়া দেয়নি (HTTP ${legacyRes.status})`
          ).slice(0, 140),
        };
      }
      return parseSteadfastPayload(legacyRes.data, false);
    }

    return {
      configured: true,
      available: false,
      phone,
      totalParcels: 0,
      delivered: 0,
      cancelled: 0,
      successRate: null,
      cancelRate: null,
      message: String(
        scoreRes.data?.message || `Steadfast সাড়া দেয়নি (HTTP ${scoreRes.status})`
      ).slice(0, 140),
    };
  } catch (err) {
    return {
      configured: true,
      available: false,
      phone,
      totalParcels: 0,
      delivered: 0,
      cancelled: 0,
      successRate: null,
      cancelRate: null,
      message:
        err instanceof Error ? err.message.slice(0, 140) : 'Steadfast চেক করতে সমস্যা হয়েছে।',
    };
  }
}

export interface CourierBreakdownItem {
  key: string;
  name: string;
  totalParcels: number;
  delivered: number;
  cancelled: number;
  successRate: number | null;
  cancelRate: number | null;
}

export interface MultiCourierFraudCheckResult {
  configured: boolean;
  available: boolean;
  phone: string;
  totalParcels: number;
  delivered: number;
  cancelled: number;
  successRate: number | null;
  cancelRate: number | null;
  couriers: CourierBreakdownItem[];
  message?: string;
}

const KNOWN_COURIER_LABELS: Record<string, string> = {
  pathao: 'Pathao',
  steadfast: 'Steadfast',
  redx: 'RedX',
  paperfly: 'Paperfly',
  carrybee: 'Carrybee',
  parceldex: 'Parceldex',
  ecourier: 'eCourier',
  sundarban: 'Sundarban',
};

function parseCourierBreakdownEntry(key: string, raw: unknown): CourierBreakdownItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const lk = key.trim().toLowerCase();
  if (!lk || lk === 'summary' || lk === 'total' || lk === 'overall' || lk === 'meta' || lk === 'status') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const delivered = Math.max(
    0,
    Math.round(
      Number(obj.success_parcel ?? obj.total_delivered ?? obj.delivered ?? obj.success ?? 0) || 0
    )
  );
  const cancelled = Math.max(
    0,
    Math.round(
      Number(
        obj.cancelled_parcel ??
          obj.canceled_parcel ??
          obj.total_cancelled ??
          obj.total_canceled ??
          obj.cancelled ??
          obj.returned ??
          obj.cancel ??
          0
      ) || 0
    )
  );
  const rawTotal = Math.max(
    0,
    Math.round(
      Number(obj.total_parcel ?? obj.total_parcels ?? obj.orders ?? obj.total_orders ?? obj.total ?? 0) || 0
    )
  );
  const totalParcels = Math.max(rawTotal, delivered + cancelled);
  const decided = delivered + cancelled;
  const rawRate = Number(obj.success_ratio ?? obj.delivery_success_rate ?? obj.success_rate);
  const successRate =
    Number.isFinite(rawRate) && rawRate >= 0 && rawRate <= 100 && decided > 0
      ? Math.round(rawRate * 10) / 10
      : decided > 0
        ? Math.round((delivered / decided) * 1000) / 10
        : null;
  const cancelRate =
    successRate !== null ? Math.round(Math.max(0, 100 - successRate) * 10) / 10 : null;
  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim()
      : KNOWN_COURIER_LABELS[lk] || key.charAt(0).toUpperCase() + key.slice(1);
  return {
    key: lk,
    name,
    totalParcels,
    delivered,
    cancelled,
    successRate,
    cancelRate,
  };
}

export async function fetchMultiCourierFraudCheck(
  ext: ExternalIntegrationsStore,
  rawPhone: string
): Promise<MultiCourierFraudCheckResult> {
  const phone = normalizeBdPhoneLocal(rawPhone) || safePhoneForCourier(rawPhone);
  const fc = ext.couriers.fraudChecker;
  if (!fc?.apiKey?.trim()) {
    return {
      configured: false,
      available: false,
      phone,
      totalParcels: 0,
      delivered: 0,
      cancelled: 0,
      successRate: null,
      cancelRate: null,
      couriers: [],
      message: 'Multi-Courier API কী সেট করা নেই।',
    };
  }
  if (!fc.enabled) {
    return {
      configured: true,
      available: false,
      phone,
      totalParcels: 0,
      delivered: 0,
      cancelled: 0,
      successRate: null,
      cancelRate: null,
      couriers: [],
      message: 'Multi-Courier ফ্রড চেকার বন্ধ আছে — কুরিয়ার API পেজে চালু করুন।',
    };
  }
  if (!phone || phone.length < 10) {
    return {
      configured: true,
      available: false,
      phone,
      totalParcels: 0,
      delivered: 0,
      cancelled: 0,
      successRate: null,
      cancelRate: null,
      couriers: [],
      message: 'সঠিক ১১ ডিজিটের মোবাইল নম্বর নেই।',
    };
  }

  const endpoint = cleanBaseUrl(fc.baseUrl, 'https://api.bdcourier.com/courier-check');
  try {
    const res = await fetchJsonWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${fc.apiKey.trim()}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ phone }),
      },
      12000
    );

    if (!res.ok) {
      const errMsg = String(
        res.data?.message || res.data?.error || `Multi-Courier API সাড়া দেয়নি (HTTP ${res.status})`
      ).slice(0, 140);
      fc.lastError = errMsg;
      return {
        configured: true,
        available: false,
        phone,
        totalParcels: 0,
        delivered: 0,
        cancelled: 0,
        successRate: null,
        cancelRate: null,
        couriers: [],
        message: errMsg,
      };
    }

    const root =
      res.data?.data && typeof res.data.data === 'object'
        ? (res.data.data as Record<string, unknown>)
        : res.data?.courierData && typeof res.data.courierData === 'object'
          ? (res.data.courierData as Record<string, unknown>)
          : (res.data as Record<string, unknown>);

    // Support both flat map ({ pathao: {...}, steadfast: {...} }) and nested courier_breakdown
    const breakdownSource =
      root.courier_breakdown && typeof root.courier_breakdown === 'object'
        ? (root.courier_breakdown as Record<string, unknown>)
        : root;

    const couriers: CourierBreakdownItem[] = [];
    for (const [k, v] of Object.entries(breakdownSource)) {
      const parsed = parseCourierBreakdownEntry(k, v);
      if (parsed) couriers.push(parsed);
    }

    let delivered = couriers.reduce((s, c) => s + c.delivered, 0);
    let cancelled = couriers.reduce((s, c) => s + c.cancelled, 0);
    let totalParcels = couriers.reduce((s, c) => s + c.totalParcels, 0);

    // Fallback to top-level totals if breakdown map was empty
    if (couriers.length === 0) {
      delivered = Math.max(0, Math.round(Number(root.total_delivered ?? root.success_parcel ?? 0) || 0));
      cancelled = Math.max(0, Math.round(Number(root.total_returned ?? root.total_cancelled ?? root.cancelled_parcel ?? 0) || 0));
      totalParcels = Math.max(
        Math.round(Number(root.total_parcels ?? root.total_parcel ?? 0) || 0),
        delivered + cancelled
      );
    }

    const decided = delivered + cancelled;
    const successRate = decided > 0 ? Math.round((delivered / decided) * 1000) / 10 : null;
    const cancelRate =
      successRate !== null ? Math.round(Math.max(0, 100 - successRate) * 10) / 10 : null;

    fc.lastCheckAt = new Date().toISOString();
    fc.lastError = null;

    return {
      configured: true,
      available: true,
      phone,
      totalParcels,
      delivered,
      cancelled,
      successRate,
      cancelRate,
      couriers,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 140) : 'Multi-Courier চেক ব্যর্থ হয়েছে।';
    fc.lastError = msg;
    return {
      configured: true,
      available: false,
      phone,
      totalParcels: 0,
      delivered: 0,
      cancelled: 0,
      successRate: null,
      cancelRate: null,
      couriers: [],
      message: msg,
    };
  }
}

export async function testMultiCourierFraudChecker(ext: ExternalIntegrationsStore): Promise<string> {
  const fc = ext.couriers.fraudChecker;
  if (!fc?.apiKey?.trim()) {
    throw new Error('প্রথমে Multi-Courier API কী বসিয়ে সেভ করুন।');
  }
  const prevEnabled = fc.enabled;
  fc.enabled = true;
  try {
    const res = await fetchMultiCourierFraudCheck(ext, '01700000000');
    if (!res.available) {
      throw new Error(res.message || 'Multi-Courier API সংযোগ ব্যর্থ হয়েছে।');
    }
    return `Multi-Courier API সংযোগ সফল! (${res.couriers.length > 0 ? res.couriers.map((c) => c.name).join(', ') : 'সকল কুরিয়ার সক্রিয়'})`;
  } finally {
    fc.enabled = prevEnabled;
  }
}
