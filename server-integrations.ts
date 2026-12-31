import type {
  CourierProviderId,
  CourierProviderPublic,
  IntegrationsStatusPayload,
  Order,
  Product,
  TelegramConfigPublic,
} from './src/types';
import { buildCourierProductOnlyNote, normalizeBdPhoneLocal } from './src/utils/contact';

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
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : undefined,
  };
}

export function hasConfiguredExternalIntegrations(ext?: ExternalIntegrationsStore | null): boolean {
  if (!ext) return false;
  const sf = ext.couriers?.steadfast;
  const pt = ext.couriers?.pathao;
  const rx = ext.couriers?.redx;
  const tg = ext.telegram;
  return Boolean(
    (sf?.apiKey?.trim() && sf?.secretKey?.trim()) ||
    (pt?.clientId?.trim() && pt?.clientSecret?.trim()) ||
    rx?.apiToken?.trim() ||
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

export type CourierDeliveryMode = 'home' | 'point';

export interface CourierDispatchResult {
  courierName: string;
  trackingCode: string;
  courierStatus: string;
  consignmentId: string;
  deliveryType: CourierDeliveryMode;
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
    deliveryType: mode,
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
): Promise<{ statusText: string; provider: CourierProviderId; consignmentId?: string; trackingCode?: string }> {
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
    return {
      statusText: status || order.courierStatus || 'in_review',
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

export interface SteadfastFraudCheckResult {
  configured: boolean;
  available: boolean;
  phone: string;
  totalParcels: number;
  delivered: number;
  cancelled: number;
  successRate: number | null;
  cancelRate: number | null;
  message?: string;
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
  const base = cleanBaseUrl(sf.baseUrl, 'https://portal.packzy.com/api/v1');
  try {
    const res = await fetchJsonWithTimeout(`${base}/fraud_check/${encodeURIComponent(phone)}`, {
      method: 'GET',
      headers: {
        'Api-Key': sf.apiKey.trim(),
        'Secret-Key': sf.secretKey.trim(),
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      return {
        configured: true,
        available: false,
        phone,
        totalParcels: 0,
        delivered: 0,
        cancelled: 0,
        successRate: null,
        cancelRate: null,
        message: String(res.data?.message || `Steadfast সাড়া দেয়নি (HTTP ${res.status})`).slice(0, 140),
      };
    }
    const payload =
      res.data?.data && typeof res.data.data === 'object'
        ? (res.data.data as Record<string, unknown>)
        : (res.data as Record<string, unknown>);
    const delivered = Math.max(
      0,
      Math.round(Number(payload.total_delivered ?? payload.delivered ?? 0) || 0)
    );
    const cancelled = Math.max(
      0,
      Math.round(Number(payload.total_cancelled ?? payload.total_canceled ?? payload.cancelled ?? 0) || 0)
    );
    const rawTotal = Math.max(
      0,
      Math.round(Number(payload.total_parcels ?? payload.total_orders ?? payload.total ?? 0) || 0)
    );
    const totalParcels = Math.max(rawTotal, delivered + cancelled);
    const decided = delivered + cancelled;
    const rawRate = Number(payload.delivery_success_rate ?? payload.success_rate);
    const successRate =
      Number.isFinite(rawRate) && rawRate >= 0 && rawRate <= 100 && decided > 0
        ? Math.round(rawRate * 10) / 10
        : decided > 0
          ? Math.round((delivered / decided) * 1000) / 10
          : null;
    const cancelRate =
      successRate !== null ? Math.round(Math.max(0, 100 - successRate) * 10) / 10 : null;

    return {
      configured: true,
      available: true,
      phone,
      totalParcels,
      delivered,
      cancelled,
      successRate,
      cancelRate,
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
      message: err instanceof Error ? err.message.slice(0, 140) : 'Steadfast চেক করতে সমস্যা হয়েছে।',
    };
  }
}
