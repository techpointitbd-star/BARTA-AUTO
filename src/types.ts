export type Platform = 'whatsapp' | 'messenger' | 'notification';

export type ReplyDeliveryStatus = 'simulated' | 'sent' | 'logged' | 'failed';

export interface Product {
  id: string;
  name: string;
  sku: string;
  category: string;
  price: number;
  stock: number;
  inStock: boolean;
  shortDescription: string;
  variants: string;
  imageUrl?: string;
}

export interface StoreSettings {
  shopName: string;
  deliveryInsideDhaka: number;
  deliveryOutsideDhaka: number;
  deliveryTime: string;
  paymentMethods: string;
  orderPhone: string;
  replyTone: 'friendly' | 'formal' | 'concise';
  fallbackInstruction: string;
  autoReplyEnabled: boolean;
}

export interface ReplyLog {
  id: string;
  timestamp: string;
  platform: Platform;
  source: 'simulator' | 'meta_webhook' | 'phone_notification';
  senderName: string;
  customerMessage: string;
  replyMessage: string;
  matchedProductId: string | null;
  matchedProductName: string | null;
  intent: string;
  latencyMs: number;
  status: ReplyDeliveryStatus;
  errorMessage?: string;
}

export interface IntegrationReadiness {
  whatsappConfigured: boolean;
  messengerConfigured: boolean;
  verifyTokenConfigured: boolean;
  notificationSecretConfigured: boolean;
}

export interface PhoneBridgeConfig {
  enabled: boolean;
  pairingToken: string;
  ignoreGroups: boolean;
  cooldownSeconds: number;
  allowWhatsapp: boolean;
  allowWhatsappBusiness: boolean;
  allowMessenger: boolean;
  allowedPages: string;
  ignoredContacts: string;
  lastPingAt: string | null;
  lastSender: string | null;
  lastApp: string | null;
}

export type OrderStatus = 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';

export interface Order {
  id: string;
  orderCode: string;
  createdAt: string;
  platform: Platform;
  source: 'phone_notification' | 'simulator' | 'manual';
  senderName: string;
  customerName: string;
  phone: string;
  address: string;
  productId: string | null;
  productName: string;
  quantity: number;
  unitPrice: number;
  deliveryCharge: number;
  totalAmount: number;
  status: OrderStatus;
  notes: string;
}

export interface BootstrapPayload {
  products: Product[];
  settings: StoreSettings;
  logs: ReplyLog[];
  orders: Order[];
  readiness: IntegrationReadiness;
  phoneBridge: PhoneBridgeConfig;
}
