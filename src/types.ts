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
  images?: string[];
}

export type UserRole = 'owner' | 'admin' | 'moderator' | 'staff';

export type AiProviderId = 'gemini' | 'openrouter' | 'groq' | 'openai' | 'deepseek';

export interface AiProviderStatus {
  id: AiProviderId;
  label: string;
  configured: boolean;
  model: string;
  activeModel?: string;
  fallbackModels?: string[];
  status?: 'healthy' | 'cooldown' | 'unconfigured';
  cooldownSeconds?: number;
  lastLatencyMs?: number | null;
  lastError?: string | null;
  lastSuccessAt?: string | null;
}

export interface ReplyStats {
  localRepliesCount: number;
  aiRepliesCount: number;
  fallbackRepliesCount: number;
  lastProvider: string;
}

export interface QuickReplyRule {
  id: string;
  keywords: string;
  reply: string;
  enabled: boolean;
}

export interface TeamMember {
  email: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  addedBy: string;
  createdAt: string;
}

export type WorkspaceStatus = 'active' | 'paused' | 'suspended';

export interface WorkspaceSummary {
  id: string;
  name: string;
  ownerEmail: string;
  createdAt: string;
  active: boolean;
  phone?: string;
  planName?: string;
  monthlyFee?: number;
  balanceDue?: number;
  totalPaid?: number;
  lastPaymentAt?: string;
  lastPaymentNote?: string;
  expiresAt?: string;
  reminderDaysBefore?: number;
  autoSuspendOnExpiry?: boolean;
  status?: WorkspaceStatus;
  notes?: string;
  lastReminderSentAt?: string;
  updatedAt?: string;
  accessToken?: string;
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
  knowledgeParagraph?: string;
  autoReplyEnabled: boolean;
  zeroTokenEnabled?: boolean;
  quickReplies?: QuickReplyRule[];
  preferredAiOrder?: AiProviderId[];
  updatedAt?: string;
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
  allowMetaBusiness?: boolean;
  allowedPages: string;
  ignoredContacts: string;
  lastPingAt: string | null;
  lastSender: string | null;
  lastApp: string | null;
  updatedAt?: string;
  cloudMetaPageNames?: string[];
}

export interface ReplyImageItem {
  productId: string;
  productName: string;
  url: string;
}

export interface MetaConnectedPagePublic {
  id: string;
  name: string;
  enabled: boolean;
  subscribed: boolean;
  tokenLast4: string;
  connectedAt: string;
  lastEventAt: string | null;
  lastError: string | null;
}

export interface MetaCloudStatusPayload {
  verifyToken: string;
  verifyTokenFromEnv: boolean;
  webhookPath: string;
  whatsappConfigured: boolean;
  whatsappPhoneNumberId?: string | null;
  whatsappTokenLast4?: string | null;
  whatsappFromEnv?: boolean;
  envMessengerConfigured: boolean;
  lastVerifyAt: string | null;
  verifyCount: number;
  lastVerifyError: string | null;
  lastWebhookAt: string | null;
  webhookCount: number;
  lastWebhookObject: string | null;
  lastWebhookPageId: string | null;
  lastWebhookSummary: string | null;
  pages: MetaConnectedPagePublic[];
}

export type OrderStatus = 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';

export type OrderPaymentType =
  | 'cod'
  | 'delivery_prepaid'
  | 'product_prepaid'
  | 'full_prepaid'
  | 'partial';

export type OrderPaymentMethod =
  | 'cod'
  | 'bkash'
  | 'nagad'
  | 'rocket'
  | 'bank'
  | 'cash';

export interface OrderItem {
  productId: string | null;
  productName: string;
  quantity: number;
  unitPrice: number;
}

export interface Order {
  id: string;
  orderCode: string;
  createdAt: string;
  updatedAt?: string;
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
  items?: OrderItem[];
  deliveryArea?: 'inside_dhaka' | 'outside_dhaka';
  deliveryCharge: number;
  discount?: number;
  advanceAmount?: number;
  paymentType?: OrderPaymentType;
  paymentMethod?: OrderPaymentMethod;
  codAmount?: number;
  totalAmount: number;
  status: OrderStatus;
  courierName?: string;
  courierDeliveryType?: 'home' | 'point';
  trackingCode?: string;
  consignmentId?: string;
  courierStatus?: string;
  courierHold?: boolean;
  courierHoldReason?: string;
  courierSyncedAt?: string;
  courierBookedAt?: string;
  customerProblem?: string;
  cancelRequested?: boolean;
  cancelReason?: string;
  modificationNote?: string;
  notes: string;
}

export type EscalationCategory = 'discount' | 'wholesale' | 'both' | 'cancel_request' | 'other';
export type EscalationStatus = 'open' | 'contacted' | 'resolved';

export interface Escalation {
  id: string;
  createdAt: string;
  updatedAt?: string;
  platform: Platform;
  source: 'phone_notification' | 'simulator' | 'meta_webhook';
  senderName: string;
  phone: string;
  category: EscalationCategory;
  customerMessage: string;
  replyMessage: string;
  matchedProductName: string | null;
  status: EscalationStatus;
  teamNote: string;
}

export interface CustomerHistoryMessage {
  role: 'customer' | 'assistant';
  text: string;
  timestamp: string;
  mediaType?: 'text' | 'image' | 'voice' | 'video';
}

export interface CustomerInteractionLog {
  id: string;
  text: string;
  createdAt: string;
  channel: 'call' | 'whatsapp' | 'note' | 'order';
}

export interface CustomerProfile {
  key: string;
  displayName: string;
  platform: Platform;
  phone: string;
  address: string;
  firstSeenAt: string;
  lastSeenAt: string;
  totalMessages: number;
  messages: CustomerHistoryMessage[];
  notes?: string;
  tags?: string[];
  followUpDate?: string; // YYYY-MM-DD
  followUpNote?: string;
  lastContactedAt?: string;
  interactionLog?: CustomerInteractionLog[];
  aiPausedUntil?: string; // ISO timestamp or 'manual'
  whatsappProfileName?: string;
  nameConfirmedInChat?: boolean;
}

export interface BackupSnapshotInfo {
  filename: string;
  createdAt: string;
  sizeBytes: number;
}

export interface BackupStatusPayload {
  primaryExists: boolean;
  primarySizeBytes: number;
  primaryUpdatedAt: string | null;
  backupCopyExists: boolean;
  backupCopySizeBytes: number;
  backupCopyUpdatedAt: string | null;
  counts: {
    products: number;
    orders: number;
    customers: number;
    escalations: number;
  };
  snapshots: BackupSnapshotInfo[];
}

export interface BootstrapPayload {
  products: Product[];
  settings: StoreSettings;
  logs: ReplyLog[];
  orders: Order[];
  escalations?: Escalation[];
  customers?: CustomerProfile[];
  readiness: IntegrationReadiness;
  phoneBridge: PhoneBridgeConfig;
  orderCounter?: number;
  revision?: number;
  userRole?: UserRole;
  authViaShopLink?: boolean;
  authEmail?: string;
  authShopName?: string;
  workspaceId?: string;
  workspaces?: WorkspaceSummary[];
  teamMembers?: TeamMember[];
  aiProviders?: AiProviderStatus[];
  replyStats?: ReplyStats;
  wholesaleConfig?: WholesaleConfig;
  inventoryConfig?: InventoryConfig;
  financeConfig?: ProfitLossConfig;
  auditLogs?: AuditLogEntry[];
  ownerUid?: string;
}

export type WholesaleCourierId = 'sundarban' | 'steadfast' | 'point_pickup';

export interface WholesaleCourierOption {
  id: WholesaleCourierId;
  label: string;
  enabled: boolean;
  chargeType: 'flat' | 'per_kg';
  baseCharge: number;
  perKgCharge: number;
  note: string;
}

export type WholesalePackType =
  | 'loose_sack'
  | 'sack'
  | 'packet'
  | 'jar_loose'
  | 'kg'
  | 'liter'
  | 'pcs';

export interface WholesalePackOption {
  id: string;
  label: string;
  packType: WholesalePackType;
  packQty: number;
  unit: 'kg' | 'l' | 'pcs';
  sellingPrice: number;
  enabled?: boolean;
  /** Merchant-private only — never sent to AI or customers */
  costPrice?: number;
  /** Merchant-private optional manual floor price (৳) below which sale is not profitable */
  minProfitPrice?: number;
  /** Merchant-private optional target minimum profit margin (%) */
  minProfitPercent?: number;
}

export interface WholesaleProductRule {
  productId: string;
  productName?: string;
  category?: string;
  subtitle?: string;
  enabled: boolean;
  wholesalePrice: number;
  minQty: number;
  unit: 'kg' | 'l' | 'pcs';
  /** Base wholesale price per 1 kg / 1 L / 1 pcs for flexible loose quantity orders */
  baseUnitPrice?: number;
  /** Whether buyers can order arbitrary quantities (2/3/5/10/15/20 kg etc.) at baseUnitPrice (default true) */
  allowLooseQty?: boolean;
  deliveryNote?: string;
  packs?: WholesalePackOption[];
  /** Merchant-private fallback cost/profit fields when packs array is empty */
  costPrice?: number;
  minProfitPrice?: number;
  minProfitPercent?: number;
  updatedAt?: string;
}

export interface WholesaleConfig {
  enabled: boolean;
  headerNote: string;
  couriers: WholesaleCourierOption[];
  items: WholesaleProductRule[];
  updatedAt?: string;
}

export type CourierProviderId = 'steadfast' | 'pathao' | 'redx';

export interface CourierProviderPublic {
  id: CourierProviderId;
  label: string;
  enabled: boolean;
  configured: boolean;
  baseUrl: string;
  storeId: string;
  keyLast4: string;
  lastSyncAt: string | null;
  lastError: string | null;
}

export interface TelegramConfigPublic {
  enabled: boolean;
  configured: boolean;
  tokenLast4: string;
  chatId: string;
  notifyOnNewOrder: boolean;
  notifyOnCourierDispatch: boolean;
  notifyOnEscalation: boolean;
  lastSentAt: string | null;
  lastError: string | null;
}

export interface FraudCheckerConfigPublic {
  enabled: boolean;
  configured: boolean;
  baseUrl: string;
  keyLast4: string;
  lastCheckAt: string | null;
  lastError: string | null;
}

export interface IntegrationsStatusPayload {
  defaultCourier: CourierProviderId;
  autoTrackSync: boolean;
  couriers: CourierProviderPublic[];
  fraudChecker?: FraudCheckerConfigPublic;
  telegram: TelegramConfigPublic;
}

export type InventoryUnit = 'kg' | 'l' | 'pcs';

export interface InventorySupplier {
  id: string;
  name: string;
  phone: string;
  address: string;
  note: string;
  createdAt: string;
}

export type InventoryStockMode = 'own' | 'supplier';

export interface InventoryItemState {
  productId: string;
  currentStock: number;
  unit: InventoryUnit;
  lowStockThreshold: number;
  avgCostPrice: number;
  stockMode?: InventoryStockMode;
  defaultSupplierId?: string;
  markedOutOfStock?: boolean;
  updatedAt?: string;
}

export type PurchasePaymentStatus = 'paid' | 'due' | 'partial';

export interface InventoryPurchase {
  id: string;
  createdAt: string;
  date: string;
  supplierId: string;
  supplierName: string;
  productId: string;
  productName: string;
  quantity: number;
  unit: InventoryUnit;
  unitCost: number;
  totalCost: number;
  paidAmount: number;
  dueAmount: number;
  paymentStatus: PurchasePaymentStatus;
  note: string;
}

export interface SupplierPayment {
  id: string;
  createdAt: string;
  date: string;
  supplierId: string;
  supplierName: string;
  amount: number;
  method: 'cash' | 'bkash' | 'nagad' | 'bank';
  note: string;
}

export type InventoryMovementType =
  | 'purchase'
  | 'order_sale'
  | 'order_cancel'
  | 'return_good'
  | 'return_damaged'
  | 'manual_adjust';

export interface InventoryMovement {
  id: string;
  createdAt: string;
  date: string;
  type: InventoryMovementType;
  productId: string;
  productName: string;
  qtyDelta: number;
  qtyAbs: number;
  unit: InventoryUnit;
  unitPrice?: number;
  totalValue?: number;
  orderId?: string;
  orderCode?: string;
  note: string;
}

export interface InventoryReturnRecord {
  id: string;
  createdAt: string;
  date: string;
  orderId?: string;
  orderCode?: string;
  productId: string;
  productName: string;
  quantity: number;
  unit: InventoryUnit;
  condition: 'good' | 'damaged';
  restocked: boolean;
  note: string;
}

export type OrderSourcingSource = 'supplier' | 'own_stock';

export type OrderReturnDisposition =
  | 'none'
  | 'restock_good'
  | 'damaged'
  | 'returned_to_supplier';

export interface InventoryOrderPurchaseItem {
  productId: string;
  productName: string;
  quantity: number;
  unit: InventoryUnit;
  unitCost: number;
  lineCost: number;
  /** Item-level sourcing override so one order can mix supplier items and own-stock items */
  source?: OrderSourcingSource;
  /** Exact qty deducted from own warehouse stock by this sourcing record (prevents double-deducting) */
  ownStockDeductedQty?: number;
  restockedQty?: number;
}

export interface InventoryOrderPurchase {
  id: string;
  orderId: string;
  orderCode: string;
  orderDate: string;
  customerName: string;
  source: OrderSourcingSource;
  /** True when the order contains both supplier items and own-stock items */
  isMixedSource?: boolean;
  supplierItemCount?: number;
  ownStockItemCount?: number;
  supplierId: string;
  supplierName: string;
  items: InventoryOrderPurchaseItem[];
  totalCost: number;
  saleTotal: number;
  paidAmount: number;
  dueAmount: number;
  paymentStatus: PurchasePaymentStatus;
  paymentMethod: 'cash' | 'bkash' | 'nagad' | 'bank';
  returnDisposition: OrderReturnDisposition;
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryConfig {
  suppliers: InventorySupplier[];
  itemStates: InventoryItemState[];
  purchases: InventoryPurchase[];
  payments: SupplierPayment[];
  movements: InventoryMovement[];
  returns: InventoryReturnRecord[];
  orderPurchases?: InventoryOrderPurchase[];
  deductedOrderIds: string[];
  updatedAt?: string;
}

export type PointCourierCalcMode =
  | 'per_kg_category'
  | 'discount_flat'
  | 'discount_pct'
  | 'flat';

export interface ProfitLossDailyEntry {
  date: string;
  fbAdCost: number;
  extraCost: number;
  extraNote?: string;
  courierAdjustment?: number;
}

export interface ProfitLossOrderOverride {
  orderId: string;
  actualTotal?: number;
  courierCost?: number;
  returnCharge?: number;
  extraCost?: number;
  deliveryMode?: 'home' | 'point';
  channel?: 'retail' | 'wholesale';
  advanceAmount?: number;
  advanceRefunded?: boolean;
}

export interface ProfitLossCourierRules {
  homeInsideHalfKg: number;
  homeInsideDhaka: number;
  homeSubDhaka: number;
  homeOutsideHalfKg: number;
  homeOutsideDhaka: number;
  homeExtraPerKg: number;
  pointCalcMode: PointCourierCalcMode;
  pointGeneralPerKgRate: number;
  pointMuriPerKgRate: number;
  muriKeywords: string;
  pointDiscountFlat: number;
  pointDiscountPct: number;
  pointFlatInside: number;
  pointFlatOutside: number;
  pointPerKgExtra: number;
  packagingPerOrder: number;
  codChargePercent: number;
}

export interface ProductCostHistoryEntry {
  effectiveDate: string; // YYYY-MM-DD (Dhaka date, inclusive)
  unitCost: number; // > 0 per base unit
  note?: string;
  updatedAt: string; // ISO timestamp tie-breaker
}

export interface ProfitLossConfig {
  courierRules: ProfitLossCourierRules;
  dailyEntries: Record<string, ProfitLossDailyEntry>;
  orderOverrides: Record<string, ProfitLossOrderOverride>;
  productCostOverrides: Record<string, number>;
  costHistory?: Record<string, ProductCostHistoryEntry[]>;
  updatedAt?: string;
}

export type AuditLogArea =
  | 'wholesale'
  | 'finance'
  | 'inventory'
  | 'products'
  | 'orders'
  | 'settings'
  | 'integrations';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  area: AuditLogArea;
  action: string;
  actorEmail: string;
  actorRole: UserRole;
  summary: string;
  beforeSummary?: string;
  afterSummary?: string;
}
