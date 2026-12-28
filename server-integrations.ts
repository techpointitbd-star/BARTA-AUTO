import type {
  CourierProviderId,
  CourierProviderPublic,
  IntegrationsStatusPayload,
  Order,
  TelegramConfigPublic,
} from './src/types';
import { normalizeBdPhoneLocal } from './src/utils/contact';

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
    },
    telegram: { ...def.telegram, ...t },
  };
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

  return {
    defaultCourier: ext.couriers.defaultCourier,
    autoTrackSync: ext.couriers.autoTrackSync,
    couriers,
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
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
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
    return { ok: res.ok, status: res.status, data };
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

export interface CourierDispatchResult {
  courierName: string;
  trackingCode: string;
  courierStatus: string;
  consignmentId: string;
}

export async function dispatchOrderViaCourierApi(
  ext: ExternalIntegrationsStore,
  provider: CourierProviderId,
  order: Order
): Promise<CourierDispatchResult> {
  const recipientPhone = safePhoneForCourier(order.phone);
  if (recipientPhone.length < 10) {
    throw new Error('কুরিয়ারে পাঠাতে সঠিক মোবাইল নম্বর প্রয়োজন।');
  }
  if (!order.address || order.address.trim().length < 4) {
    throw new Error('কুরিয়ারে পাঠাতে কাস্টমারের সম্পূর্ণ ঠিকানা প্রয়োজন।');
  }

  const itemSummary =
    Array.isArray(order.items) && order.items.length > 0
      ? order.items.map((it) => `${it.productName} x${it.quantity}`).join(', ')
      : `${order.productName} x${order.quantity}`;
  const codAmount = Math.max(0, Math.round(order.totalAmount || 0));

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
        note: (itemSummary + (order.notes ? ` | ${order.notes}` : '')).slice(0, 250),
      }),
    });
    const consignment = (res.data.consignment || {}) as Record<string, unknown>;
    const trackingCode = String(
      consignment.tracking_code || consignment.consignment_id || ''
    ).trim();
    const consignmentId = String(consignment.consignment_id || trackingCode).trim();
    if (!res.ok || !trackingCode) {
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
        special_instruction: (order.notes || itemSummary).slice(0, 250),
        item_quantity: Math.max(1, Math.round(order.quantity || 1)),
        item_weight: 1,
        item_description: itemSummary.slice(0, 250),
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
      instruction: itemSummary.slice(0, 250),
      value: codAmount,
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
  };
}

function inferCourierProvider(order: Order, fallback: CourierProviderId): CourierProviderId {
  const n = (order.courierName || '').toLowerCase();
  if (n.includes('steadfast')) return 'steadfast';
  if (n.includes('pathao')) return 'pathao';
  if (n.includes('redx')) return 'redx';
  return fallback;
}

export async function fetchCourierTrackingStatus(
  ext: ExternalIntegrationsStore,
  order: Order
): Promise<{ statusText: string; provider: CourierProviderId }> {
  const code = (order.trackingCode || '').trim();
  if (!code) {
    throw new Error('এই অর্ডারে কোনো CN / Tracking কোড নেই।');
  }
  const provider = inferCourierProvider(order, ext.couriers.defaultCourier);

  if (provider === 'steadfast') {
    const sf = ext.couriers.steadfast;
    if (!sf.apiKey.trim() || !sf.secretKey.trim()) {
      throw new Error('Steadfast API কী সেট করা নেই।');
    }
    const base = cleanBaseUrl(sf.baseUrl, 'https://portal.packzy.com/api/v1');
    const res = await fetchJsonWithTimeout(`${base}/status_by_trackingcode/${encodeURIComponent(code)}`, {
      method: 'GET',
      headers: {
        'Api-Key': sf.apiKey.trim(),
        'Secret-Key': sf.secretKey.trim(),
      },
    });
    const status = String(res.data.delivery_status || res.data.status || '').trim();
    if (!res.ok || !status) {
      const msg = String(res.data.message || `HTTP ${res.status}`);
      sf.lastError = msg.slice(0, 200);
      throw new Error(`Steadfast ট্র্যাকিং এরর: ${msg}`);
    }
    sf.lastError = null;
    sf.lastSyncAt = new Date().toISOString();
    return { statusText: status, provider };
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
    if (!res.ok || !status) {
      const msg = String(res.data.message || `HTTP ${res.status}`);
      pt.lastError = msg.slice(0, 200);
      throw new Error(`Pathao ট্র্যাকিং এরর: ${msg}`);
    }
    pt.lastError = null;
    pt.lastSyncAt = new Date().toISOString();
    return { statusText: status, provider };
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
  const status = String(latest?.message_bn || latest?.message_en || res.data.status || '').trim();
  if (!res.ok || !status) {
    const msg = String(res.data.message || `HTTP ${res.status}`);
    rx.lastError = msg.slice(0, 200);
    throw new Error(`RedX ট্র্যাকিং এরর: ${msg}`);
  }
  rx.lastError = null;
  rx.lastSyncAt = new Date().toISOString();
  return { statusText: status, provider };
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
