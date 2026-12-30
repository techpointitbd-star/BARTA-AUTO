import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Smartphone,
  ShoppingBag,
  Handshake,
  MessageSquareText,
  Package,
  History,
  BookOpen,
  Menu,
  X,
  AlertCircle,
  Users,
  ShieldCheck,
  LogOut,
  Lock,
  Link2,
  Truck,
  Sparkles,
  BarChart3,
  ContactRound,
  Boxes,
  Warehouse,
} from 'lucide-react';
import {
  auth,
  clearDriveAccessToken,
  connectGoogleDrive,
  getDriveAccessToken,
  logOutFirebase,
  signInWithGoogle,
} from './firebase';
import {
  apiFetch,
  clearShopAccessToken,
  extractShopTokenFromInput,
  getShopAccessToken,
  setShopAccessToken,
} from './utils/api';
import {
  DEMO_PRODUCT_IDS,
  computeHashesFromSnapshot,
  createEmptyHashes,
  deleteFirestoreDoc,
  hasRealShopData,
  loadShopFromFirestore,
  loadWholesaleFromFirestore,
  loadInventoryFromFirestore,
  loadIntegrationsFromFirestore,
  pushSnapshotDiffToFirestore,
  saveWholesaleToFirestore,
  saveInventoryToFirestore,
  saveIntegrationsToFirestore,
  safeDocId,
  type ShopSnapshot,
  type SyncHashes,
} from './services/firestoreSync';
import {
  DriveAuthError,
  loadShopFromGoogleDrive,
  saveShopToGoogleDrive,
} from './services/googleDriveSync';
import type {
  AiProviderStatus,
  BootstrapPayload,
  CustomerProfile,
  Escalation,
  IntegrationReadiness,
  Order,
  PhoneBridgeConfig,
  Product,
  ReplyLog,
  ReplyStats,
  StoreSettings,
  TeamMember,
  UserRole,
  WholesaleConfig,
  InventoryConfig,
  WorkspaceSummary,
} from './types';
import { DEFAULT_WHOLESALE_CONFIG, normalizeWholesaleConfig } from './utils/wholesale';
import { DEFAULT_INVENTORY_CONFIG, normalizeInventoryConfig } from './utils/inventory';
import { PhoneBridgeView } from './components/PhoneBridgeView';
import { OrdersView } from './components/OrdersView';
import { EscalationsView } from './components/EscalationsView';
import { SimulatorView } from './components/SimulatorView';
import { CatalogView } from './components/CatalogView';
import { AiPolicyView } from './components/AiPolicyView';
import { LogsView } from './components/LogsView';
import { SetupGuideView } from './components/SetupGuideView';
import { TeamSaasView } from './components/TeamSaasView';
import { IntegrationsView } from './components/IntegrationsView';
import { ReportsView } from './components/ReportsView';
import { CrmView } from './components/CrmView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ProductCalculator } from './components/ProductCalculator';
import { CloudSyncCard } from './components/CloudSyncCard';
import { WholesaleView } from './components/WholesaleView';
import { InventoryView } from './components/InventoryView';

type TabKey =
  | 'phone'
  | 'orders'
  | 'reports'
  | 'crm'
  | 'escalations'
  | 'simulator'
  | 'catalog'
  | 'wholesale'
  | 'inventory'
  | 'ai-policy'
  | 'integrations'
  | 'logs'
  | 'setup'
  | 'team';

const ROLE_SHORT_LABELS: Record<UserRole, string> = {
  owner: 'মালিক (Owner)',
  admin: 'অ্যাডমিন',
  moderator: 'মডারেটর',
  staff: 'স্টাফ',
};

const NAV_ITEMS: {
  key: TabKey;
  label: string;
  title: string;
  icon: typeof MessageSquareText;
  minRole: UserRole;
}[] = [
  {
    key: 'phone',
    label: 'ফোন কানেক্ট',
    title: 'ফোন নোটিফিকেশন অটো-রিপ্লাই ব্রিজ',
    icon: Smartphone,
    minRole: 'admin',
  },
  {
    key: 'orders',
    label: 'অর্ডার ও হিস্ট্রি',
    title: 'অর্ডার, কুরিয়ার ও কাস্টমার হিস্ট্রি',
    icon: ShoppingBag,
    minRole: 'staff',
  },
  {
    key: 'reports',
    label: 'রিপোর্ট ও বাকি',
    title: 'দৈনিক/মাসিক রিপোর্ট, বাকি ডেলিভারি ও কল তালিকা',
    icon: BarChart3,
    minRole: 'staff',
  },
  {
    key: 'crm',
    label: 'কাস্টমার CRM',
    title: 'কাস্টমার CRM, ফলোআপ ও সার্ভার ব্যাকআপ',
    icon: ContactRound,
    minRole: 'staff',
  },
  {
    key: 'escalations',
    label: 'দামাদামি ও ক্যানসেল',
    title: 'ক্যানসেল অনুরোধ, দামাদামি ও হোলসেল ফলো-আপ',
    icon: Handshake,
    minRole: 'staff',
  },
  {
    key: 'simulator',
    label: 'রিপ্লাই টেস্টার',
    title: 'WhatsApp Business ও Meta Business Suite রিপ্লাই টেস্টার',
    icon: MessageSquareText,
    minRole: 'moderator',
  },
  {
    key: 'catalog',
    label: 'প্রোডাক্ট ক্যাটালগ',
    title: 'প্রোডাক্ট ক্যাটালগ, প্যাকেজ, MOQ ও ভ্যারিয়েশন',
    icon: Package,
    minRole: 'admin',
  },
  {
    key: 'wholesale',
    label: 'পাইকার / হোলসেল',
    title: 'পাইকারি দাম, মিনিমাম কেজি ও পয়েন্ট ডেলিভারি কুরিয়ার চার্জ',
    icon: Boxes,
    minRole: 'staff',
  },
  {
    key: 'inventory',
    label: 'ইনভেন্টরি ও সাপ্লায়ার',
    title: 'সহজ স্টক, সাপ্লায়ার বাকি হিসাব, রিটার্ন যাচাই ও লো-স্টক রিমাইন্ডার',
    icon: Warehouse,
    minRole: 'staff',
  },
  {
    key: 'ai-policy',
    label: 'AI নির্দেশনা ও পলিসি',
    title: 'AI নির্দেশনা, ডেলিভারি চার্জ ও স্মার্ট টেস্টার',
    icon: Sparkles,
    minRole: 'admin',
  },
  {
    key: 'integrations',
    label: 'কুরিয়ার ও টেলিগ্রাম',
    title: 'Steadfast, Pathao, RedX API ও টেলিগ্রাম অ্যালার্ট',
    icon: Truck,
    minRole: 'admin',
  },
  {
    key: 'team',
    label: 'টিম ও SaaS',
    title: 'টিম, SaaS শপ, জিরো-টোকেন FAQ ও AI ব্যাকআপ',
    icon: Users,
    minRole: 'admin',
  },
  {
    key: 'logs',
    label: 'রিপ্লাই লগ',
    title: 'অটো-রিপ্লাই ইতিহাস',
    icon: History,
    minRole: 'staff',
  },
  {
    key: 'setup',
    label: 'দোকানের তথ্য',
    title: 'দোকানের তথ্য ও রিপ্লাই নীতিমালা',
    icon: BookOpen,
    minRole: 'admin',
  },
];

const ROLE_RANK: Record<UserRole, number> = {
  staff: 1,
  moderator: 2,
  admin: 3,
  owner: 4,
};

const LOCAL_SETTINGS_BACKUP_KEY = 'barta_auto_saved_settings_v1';

function isDefaultShopName(name: string | undefined): boolean {
  const s = (name || '').trim();
  return !s || s === 'টেকপয়েন্ট শপ বিডি' || s === 'বার্তা অটো' || s === 'বার্তা অটো শপ';
}

function isCustomizedSettings(s: StoreSettings | null | undefined): boolean {
  if (!s) return false;
  return Boolean(
    !isDefaultShopName(s.shopName) ||
      (s.orderPhone && s.orderPhone.trim() && s.orderPhone.trim() !== '01700-000000') ||
      (s.knowledgeParagraph && s.knowledgeParagraph.trim()) ||
      (Array.isArray(s.quickReplies) && s.quickReplies.length > 0)
  );
}

function readLocalSettingsBackup(): StoreSettings | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(LOCAL_SETTINGS_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoreSettings;
    return isCustomizedSettings(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeLocalSettingsBackup(s: StoreSettings): void {
  try {
    if (typeof window === 'undefined' || !isCustomizedSettings(s)) return;
    window.localStorage.setItem(LOCAL_SETTINGS_BACKUP_KEY, JSON.stringify(s));
  } catch {
    // ignore storage quota errors
  }
}

type TombstoneBucket = 'products' | 'orders' | 'escalations';
interface DeletedTombstones {
  products: Set<string>;
  orders: Set<string>;
  escalations: Set<string>;
}

function createEmptyTombstones(): DeletedTombstones {
  return {
    products: new Set(),
    orders: new Set(),
    escalations: new Set(),
  };
}

function tombstoneStorageKey(uid: string): string {
  return `barta_deleted_ids_v1_${uid}`;
}

function readDeletedTombstones(uid: string): DeletedTombstones {
  const out = createEmptyTombstones();
  try {
    if (typeof window === 'undefined' || !uid) return out;
    const raw = window.localStorage.getItem(tombstoneStorageKey(uid));
    if (!raw) return out;
    const parsed = JSON.parse(raw) as Partial<Record<TombstoneBucket, unknown>>;
    for (const bucket of ['products', 'orders', 'escalations'] as const) {
      if (Array.isArray(parsed[bucket])) {
        for (const id of parsed[bucket] as unknown[]) {
          if (typeof id === 'string' && id.trim()) out[bucket].add(id.trim());
        }
      }
    }
  } catch {
    // ignore corrupt localStorage
  }
  return out;
}

function writeDeletedTombstones(uid: string, t: DeletedTombstones): void {
  try {
    if (typeof window === 'undefined' || !uid) return;
    window.localStorage.setItem(
      tombstoneStorageKey(uid),
      JSON.stringify({
        products: Array.from(t.products).slice(-500),
        orders: Array.from(t.orders).slice(-500),
        escalations: Array.from(t.escalations).slice(-500),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('phone');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [products, setProducts] = useState<Product[]>([]);
  const [settings, setSettings] = useState<StoreSettings>({
    shopName: 'বার্তা অটো',
    deliveryInsideDhaka: 70,
    deliveryOutsideDhaka: 130,
    deliveryTime: 'ঢাকার ভেতরে ২৪ ঘণ্টা এবং ঢাকার বাইরে ২–৩ কার্যদিবস',
    paymentMethods: 'ক্যাশ অন ডেলিভারি, বিকাশ এবং নগদ',
    orderPhone: '',
    replyTone: 'friendly',
    fallbackInstruction: '',
    knowledgeParagraph: '',
    autoReplyEnabled: true,
  });
  const [logs, setLogs] = useState<ReplyLog[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [escalations, setEscalations] = useState<Escalation[]>([]);
  const [customers, setCustomers] = useState<CustomerProfile[]>([]);
  const [wholesaleConfig, setWholesaleConfig] = useState<WholesaleConfig>(() => ({
    ...DEFAULT_WHOLESALE_CONFIG,
  }));
  const latestWholesaleRef = useRef<WholesaleConfig>(wholesaleConfig);
  useEffect(() => {
    latestWholesaleRef.current = wholesaleConfig;
  }, [wholesaleConfig]);
  const [inventoryConfig, setInventoryConfig] = useState<InventoryConfig>(() => ({
    ...DEFAULT_INVENTORY_CONFIG,
  }));
  const latestInventoryRef = useRef<InventoryConfig>(inventoryConfig);
  useEffect(() => {
    latestInventoryRef.current = inventoryConfig;
  }, [inventoryConfig]);
  const [integrationsReloadKey, setIntegrationsReloadKey] = useState(0);
  const [readiness, setReadiness] = useState<IntegrationReadiness>({
    whatsappConfigured: false,
    messengerConfigured: false,
    verifyTokenConfigured: false,
    notificationSecretConfigured: false,
  });
  const [phoneBridge, setPhoneBridge] = useState<PhoneBridgeConfig>({
    enabled: true,
    pairingToken: '',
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
  });
  const [orderCounter, setOrderCounter] = useState<number>(1001);
  const [serverRevision, setServerRevision] = useState<number>(0);
  const [userRole, setUserRole] = useState<UserRole>('staff');
  const [userRoleLoaded, setUserRoleLoaded] = useState<boolean>(false);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [aiProviders, setAiProviders] = useState<AiProviderStatus[]>([]);
  const [replyStats, setReplyStats] = useState<ReplyStats>({
    localRepliesCount: 0,
    aiRepliesCount: 0,
    fallbackRepliesCount: 0,
    lastProvider: '',
  });
  const [accessDeniedMessage, setAccessDeniedMessage] = useState<string | null>(null);

  // Firebase persistent cloud backup state
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [shopSession, setShopSession] = useState<{
    workspaceId: string;
    shopName: string;
    ownerEmail: string;
  } | null>(null);
  const [shopLinkInput, setShopLinkInput] = useState('');
  const [shopLinkBusy, setShopLinkBusy] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudNotice, setCloudNotice] = useState<string | null>(null);
  const [lastSyncedLabel, setLastSyncedLabel] = useState<string | null>(null);
  const [driveConnected, setDriveConnected] = useState<boolean>(false);
  const driveFileIdRef = useRef<string | null>(null);
  const hydratedForUidRef = useRef<string | null>(null);
  const cloudVerifiedRef = useRef<boolean>(false);
  const syncHashesRef = useRef<SyncHashes>(createEmptyHashes());
  const latestSnapshotRef = useRef<ShopSnapshot | null>(null);
  const lastPushedRevRef = useRef<number>(-1);
  const lastPushedDigestRef = useRef<string>('');
  const hydrateRetryCountRef = useRef<number>(0);
  const pushInFlightRef = useRef<boolean>(false);
  const pendingPushRef = useRef<boolean>(false);
  const hydratingRef = useRef<boolean>(false);
  const pendingDeletesRef = useRef<DeletedTombstones>(createEmptyTombstones());

  const cloudMode: 'drive' | 'firebase' = userRole === 'owner' ? 'firebase' : 'drive';
  const isAuthenticated = Boolean(authUser || shopSession);
  const isShopLinkSession = Boolean(!authUser && shopSession);
  const activeEmailLabel = authUser?.email || shopSession?.ownerEmail || '';

  // Auto-detect ?access=shop_... Magic Login Link once on mount & strip it from the URL bar
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const rawAccess = params.get('access');
    if (!rawAccess) return;
    const token = extractShopTokenFromInput(rawAccess);
    params.delete('access');
    const cleanSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);
    if (!token) {
      setCloudError('লগইন লিংকটি সঠিক নয়। অনুগ্রহ করে অ্যাডমিনের কাছ থেকে সঠিক লিংক নিন।');
      return;
    }
    setShopAccessToken(token);
    setShopSession({ workspaceId: 'pending', shopName: 'লোড হচ্ছে...', ownerEmail: '' });
  }, []);

  // Track Firebase Auth readiness first
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (user) {
        clearShopAccessToken();
        setShopSession(null);
        setAccessDeniedMessage(null);
        setDriveConnected(Boolean(getDriveAccessToken()));
        setUserRoleLoaded(false);
        setLoading(true);
      } else {
        clearDriveAccessToken();
        setDriveConnected(false);
        setUserRoleLoaded(false);
        driveFileIdRef.current = null;
        hydratedForUidRef.current = null;
        cloudVerifiedRef.current = false;
        syncHashesRef.current = createEmptyHashes();
        lastPushedRevRef.current = -1;
        lastPushedDigestRef.current = '';
        hydrateRetryCountRef.current = 0;
        pendingDeletesRef.current = createEmptyTombstones();
        setLastSyncedLabel(null);
        setCloudNotice(null);
        if (!getShopAccessToken()) {
          setLoading(false);
        }
      }
    });
    return unsub;
  }, []);

  // Load dashboard data ONLY after Firebase Sign-In OR verified Magic Shop Link
  useEffect(() => {
    if (!authReady || (!authUser && !shopSession)) return;
    let active = true;
    async function load(isBackground = false) {
      if (isBackground && (hydratingRef.current || pushInFlightRef.current)) return;
      if (isBackground && typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await apiFetch('/api/bootstrap');
        if (res.status === 403) {
          const errJson = await res.json().catch(() => ({}));
          if (!active) return;
          setAccessDeniedMessage(
            errJson?.error ||
              'আপনার এই Google ইমেইলটি এখনো এই দোকানে অনুমোদিত নয়। অ্যাডমিনের সাথে যোগাযোগ করুন।'
          );
          if (!isBackground) setLoading(false);
          return;
        }
        if (res.status === 401) {
          const errJson = await res.json().catch(() => ({}));
          if (!active) return;
          if (!authUser && getShopAccessToken()) {
            clearShopAccessToken();
            setShopSession(null);
            setCloudError(
              errJson?.error || 'লগইন লিংকটি অবৈধ বা রিসেট করা হয়েছে। অ্যাডমিনের কাছ থেকে নতুন লিংক নিন।'
            );
          } else {
            setError('লগইন সেশন মেয়াদোত্তীর্ণ হয়েছে — অনুগ্রহ করে পুনরায় লগইন করুন।');
          }
          if (!isBackground) setLoading(false);
          return;
        }
        if (!res.ok) {
          throw new Error('সার্ভার থেকে তথ্য লোড করা যায়নি।');
        }
        const data = (await res.json()) as BootstrapPayload;
        if (!active) return;
        // CRITICAL SAFETY: Never let an in-flight bootstrap poll overwrite freshly hydrated/saved settings!
        if (isBackground && (hydratingRef.current || pushInFlightRef.current)) return;
        setAccessDeniedMessage(null);
        setCloudError(null);
        if (data.authViaShopLink && data.workspaceId) {
          setShopSession({
            workspaceId: data.workspaceId,
            shopName: data.authShopName || data.settings.shopName || 'শপ ড্যাশবোর্ড',
            ownerEmail: data.authEmail || '',
          });
        }
        const localBackup = readLocalSettingsBackup();
        const serverIsDefault = !isCustomizedSettings(data.settings);
        const effectiveSettings =
          serverIsDefault && localBackup ? localBackup : data.settings;
        if (isCustomizedSettings(data.settings)) {
          writeLocalSettingsBackup(data.settings);
        }
        const tombstones = pendingDeletesRef.current;
        const safeProducts = data.products.filter(
          (p) => !tombstones.products.has(p.id) && !tombstones.products.has(safeDocId(p.id))
        );
        const serverIsDemoOnly =
          safeProducts.length === 0 || safeProducts.every((p) => DEMO_PRODUCT_IDS.has(p.id));
        const existingHasRealProducts = Boolean(
          latestSnapshotRef.current?.products.some((p) => !DEMO_PRODUCT_IDS.has(p.id))
        );
        const shouldSkipServerProducts =
          isBackground && cloudVerifiedRef.current && serverIsDemoOnly && existingHasRealProducts;
        if (!shouldSkipServerProducts) {
          setProducts(safeProducts);
        }
        setSettings((prev) => {
          const prevCustom = isCustomizedSettings(prev);
          const nextCustom = isCustomizedSettings(effectiveSettings);
          if (prevCustom && !nextCustom) return prev;
          if (
            prev.updatedAt &&
            effectiveSettings.updatedAt &&
            prev.updatedAt > effectiveSettings.updatedAt
          ) {
            return prev;
          }
          return effectiveSettings;
        });
        setLogs(data.logs);
        const safeOrders = Array.isArray(data.orders)
          ? data.orders.filter(
              (o) => !tombstones.orders.has(o.id) && !tombstones.orders.has(safeDocId(o.id))
            )
          : [];
        if (Array.isArray(data.orders)) {
          setOrders(safeOrders);
        }
        const safeEscalations = Array.isArray(data.escalations)
          ? data.escalations.filter(
              (e) =>
                !tombstones.escalations.has(e.id) && !tombstones.escalations.has(safeDocId(e.id))
            )
          : [];
        if (Array.isArray(data.escalations)) {
          setEscalations(safeEscalations);
        }
        if (Array.isArray(data.customers)) {
          setCustomers(data.customers);
        }
        setReadiness(data.readiness);
        if (data.phoneBridge) {
          setPhoneBridge(data.phoneBridge);
        }
        if (data.userRole) {
          setUserRole(data.userRole);
          setUserRoleLoaded(true);
        }
        if (Array.isArray(data.teamMembers)) {
          setTeamMembers(data.teamMembers);
        }
        if (Array.isArray(data.workspaces)) {
          setWorkspaces(data.workspaces);
        }
        if (Array.isArray(data.aiProviders)) {
          setAiProviders(data.aiProviders);
        }
        if (data.replyStats) {
          setReplyStats(data.replyStats);
        }
        if (data.wholesaleConfig) {
          const incomingWs = normalizeWholesaleConfig(data.wholesaleConfig);
          setWholesaleConfig((prev) => {
            if (
              isBackground &&
              prev.updatedAt &&
              incomingWs.updatedAt &&
              prev.updatedAt > incomingWs.updatedAt
            ) {
              return prev;
            }
            if (
              isBackground &&
              prev.items.length > 0 &&
              incomingWs.items.length === 0 &&
              !incomingWs.updatedAt
            ) {
              return prev;
            }
            return incomingWs;
          });
        }
        if (data.inventoryConfig) {
          const incomingInv = normalizeInventoryConfig(data.inventoryConfig);
          setInventoryConfig((prev) => {
            if (
              isBackground &&
              prev.updatedAt &&
              incomingInv.updatedAt &&
              prev.updatedAt > incomingInv.updatedAt
            ) {
              return prev;
            }
            const prevHasData =
              prev.suppliers.length > 0 ||
              prev.purchases.length > 0 ||
              prev.movements.length > 0 ||
              prev.returns.length > 0 ||
              prev.itemStates.length > 0 ||
              (prev.orderPurchases?.length || 0) > 0;
            const nextHasData =
              incomingInv.suppliers.length > 0 ||
              incomingInv.purchases.length > 0 ||
              incomingInv.movements.length > 0 ||
              incomingInv.returns.length > 0 ||
              incomingInv.itemStates.length > 0 ||
              (incomingInv.orderPurchases?.length || 0) > 0;
            if (isBackground && prevHasData && !nextHasData && !incomingInv.updatedAt) {
              return prev;
            }
            return incomingInv;
          });
        }
        const nextCounter = typeof data.orderCounter === 'number' ? data.orderCounter : 1001;
        setOrderCounter(nextCounter);
        const nextRev = typeof data.revision === 'number' ? data.revision : 0;
        setServerRevision(nextRev);
        latestSnapshotRef.current = {
          products:
            shouldSkipServerProducts && latestSnapshotRef.current
              ? latestSnapshotRef.current.products
              : safeProducts,
          settings: effectiveSettings,
          orders: safeOrders,
          escalations: safeEscalations,
          customers: Array.isArray(data.customers) ? data.customers : [],
          logs: data.logs,
          phoneBridge: data.phoneBridge,
          orderCounter: nextCounter,
          workspaces: Array.isArray(data.workspaces) ? data.workspaces : [],
          teamMembers: Array.isArray(data.teamMembers) ? data.teamMembers : [],
        };
        if (!isBackground) setError(null);
      } catch (err) {
        if (!active || isBackground) return;
        setError(err instanceof Error ? err.message : 'সংযোগে সমস্যা হয়েছে।');
      } finally {
        if (active && !isBackground) setLoading(false);
      }
    }
    load(false);
    // Real-time two-way sync: pull updates made from the Android app or teammates every 6s
    const timer = setInterval(() => load(true), 6000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [authReady, authUser, shopSession?.workspaceId]);

  const runCloudPush = useCallback(async (uid: string, force = false) => {
    const snap = latestSnapshotRef.current;
    if (!snap) return;
    if (pushInFlightRef.current) {
      pendingPushRef.current = true;
      return;
    }
    if (!cloudVerifiedRef.current) return;

    // Client shops automatically save to their OWN personal Google Drive (zero load on owner's Firebase!)
    if (cloudMode === 'drive') {
      const token = getDriveAccessToken();
      if (!token) {
        setDriveConnected(false);
        return;
      }
      if (!force && lastPushedRevRef.current === serverRevision && driveFileIdRef.current) {
        return;
      }
      pushInFlightRef.current = true;
      setCloudSyncing(true);
      setCloudError(null);
      try {
        const res = await saveShopToGoogleDrive(token, snap, driveFileIdRef.current);
        driveFileIdRef.current = res.fileId;
        lastPushedRevRef.current = serverRevision;
        setLastSyncedLabel(
          new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })
        );
      } catch (err) {
        if (err instanceof DriveAuthError) {
          clearDriveAccessToken();
          setDriveConnected(false);
          setCloudError(err.message);
        } else {
          setCloudError('Google Drive-এ সেভ করতে সমস্যা হয়েছে।');
        }
      } finally {
        pushInFlightRef.current = false;
        setCloudSyncing(false);
      }
      return;
    }

    // Never push an empty/demo snapshot to create/overwrite permanent cloud storage!
    if (!hasRealShopData(snap) && !syncHashesRef.current.shopExists) {
      return;
    }

    const digest = JSON.stringify({
      products: snap.products,
      settings: snap.settings,
      orders: snap.orders,
      escalations: snap.escalations,
      customers: snap.customers,
      phoneBridge: snap.phoneBridge,
      orderCounter: snap.orderCounter,
      workspaces: snap.workspaces || [],
      teamMembers: snap.teamMembers || [],
    });
    if (!force && digest === lastPushedDigestRef.current && syncHashesRef.current.shopExists) {
      return;
    }
    pushInFlightRef.current = true;
    setCloudSyncing(true);
    setCloudError(null);
    try {
      const { wroteCount, nextHashes } = await pushSnapshotDiffToFirestore(
        uid,
        snap,
        syncHashesRef.current,
        {
          products: pendingDeletesRef.current.products,
          orders: pendingDeletesRef.current.orders,
          escalations: pendingDeletesRef.current.escalations,
        }
      );
      syncHashesRef.current = nextHashes;
      lastPushedRevRef.current = serverRevision;
      lastPushedDigestRef.current = digest;
      if (wroteCount > 0 || !lastSyncedLabel) {
        setLastSyncedLabel(
          new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })
        );
      }
    } catch (err) {
      setCloudError(
        err instanceof Error && err.message.includes('permission')
          ? 'ক্লাউড অনুমতি পাওয়া যায়নি — ইমেইল ভেরিফাইড অ্যাকাউন্ট ব্যবহার করুন।'
          : 'ক্লাউডে সেভ করতে সমস্যা হয়েছে।'
      );
    } finally {
      pushInFlightRef.current = false;
      setCloudSyncing(false);
      if (pendingPushRef.current) {
        pendingPushRef.current = false;
        void runCloudPush(uid, true);
      }
    }
  }, [cloudMode, serverRevision, lastSyncedLabel]);

  const backupIntegrationsToCloud = useCallback(
    async (uid: string, onlyIfConfigured = false): Promise<boolean> => {
      try {
        const res = await apiFetch('/api/integrations/export-for-cloud');
        if (!res.ok) return false;
        const data = (await res.json()) as {
          couriers?: Record<string, unknown>;
          telegram?: Record<string, unknown>;
          updatedAt?: string;
          hasConfigured?: boolean;
        };
        if (!data?.couriers || !data?.telegram) return false;
        if (onlyIfConfigured && !data.hasConfigured) return false;
        return await saveIntegrationsToFirestore(uid, {
          couriers: data.couriers,
          telegram: data.telegram,
          updatedAt: data.updatedAt,
        });
      } catch {
        return false;
      }
    },
    []
  );

  const hydrateFromCloud = useCallback(
    async (uid: string, mode: 'merge' | 'restore', showSuccessNotice = false) => {
      hydratingRef.current = true;
      setCloudSyncing(true);
      setCloudError(null);
      if (showSuccessNotice) setCloudNotice(null);

      // Client shops restore/merge directly from their OWN personal Google Drive
      if (cloudMode === 'drive') {
        const token = getDriveAccessToken();
        if (!token) {
          setDriveConnected(false);
          setCloudSyncing(false);
          return;
        }
        try {
          const res = await loadShopFromGoogleDrive(token);
          driveFileIdRef.current = res.fileId;
          if (res.exists && res.snapshot) {
            const hydrateRes = await apiFetch('/api/sync/hydrate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...res.snapshot, mode }),
            });
            if (!hydrateRes.ok) {
              throw new Error('Google Drive ডাটা সার্ভারে রিস্টোর করা যায়নি।');
            }
            const hydrated = (await hydrateRes.json()) as BootstrapPayload;
            setProducts(hydrated.products);
            setSettings(hydrated.settings);
            setLogs(hydrated.logs);
            if (Array.isArray(hydrated.orders)) setOrders(hydrated.orders);
            if (Array.isArray(hydrated.escalations)) setEscalations(hydrated.escalations);
            if (Array.isArray(hydrated.customers)) setCustomers(hydrated.customers);
            if (hydrated.phoneBridge) setPhoneBridge(hydrated.phoneBridge);
            const nextC = typeof hydrated.orderCounter === 'number' ? hydrated.orderCounter : 1001;
            setOrderCounter(nextC);
            const nextR = typeof hydrated.revision === 'number' ? hydrated.revision : 0;
            setServerRevision(nextR);
            latestSnapshotRef.current = {
              products: hydrated.products,
              settings: hydrated.settings,
              orders: Array.isArray(hydrated.orders) ? hydrated.orders : [],
              escalations: Array.isArray(hydrated.escalations) ? hydrated.escalations : [],
              customers: Array.isArray(hydrated.customers) ? hydrated.customers : [],
              logs: hydrated.logs,
              phoneBridge: hydrated.phoneBridge,
              orderCounter: nextC,
            };
            cloudVerifiedRef.current = true;
            lastPushedRevRef.current = nextR;
            hydrateRetryCountRef.current = 0;
            setDriveConnected(true);
            setLastSyncedLabel(
              new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })
            );
            if (showSuccessNotice) {
              setCloudNotice('আপনার Google Drive থেকে সব ডাটা ফিরিয়ে আনা হয়েছে!');
            }
          } else {
            cloudVerifiedRef.current = true;
            hydrateRetryCountRef.current = 0;
            setDriveConnected(true);
            if (latestSnapshotRef.current && hasRealShopData(latestSnapshotRef.current)) {
              await runCloudPush(uid, true);
            }
            if (showSuccessNotice) {
              setCloudNotice('আপনার Google Drive-এ প্রথম ব্যাকআপ প্রস্তুত হয়েছে!');
            }
          }
        } catch (err) {
          if (err instanceof DriveAuthError) {
            clearDriveAccessToken();
            setDriveConnected(false);
            setCloudError(err.message);
          } else {
            setCloudError('Google Drive থেকে ডাটা লোড করা যায়নি — আবার চেষ্টা করুন।');
          }
        } finally {
          hydratingRef.current = false;
          setCloudSyncing(false);
        }
        return;
      }

      try {
        if (mode === 'restore') {
          pendingDeletesRef.current = createEmptyTombstones();
          writeDeletedTombstones(uid, pendingDeletesRef.current);
        } else {
          pendingDeletesRef.current = readDeletedTombstones(uid);
        }
        const activeTombstones = pendingDeletesRef.current;

        const [res, cloudWs, cloudInv, cloudInt] = await Promise.all([
          loadShopFromFirestore(uid),
          loadWholesaleFromFirestore(uid),
          loadInventoryFromFirestore(uid),
          loadIntegrationsFromFirestore(uid),
        ]);
        const cloudHasData = res.exists && hasRealShopData(res.snapshot);

        if (cloudHasData && res.snapshot) {
          // Clean any tombstoned items that may still linger in Firestore from an interrupted delete before Publish
          const filteredCloudProducts = res.snapshot.products.filter((p) => {
            const isDeleted =
              activeTombstones.products.has(p.id) ||
              activeTombstones.products.has(safeDocId(p.id));
            if (isDeleted) void deleteFirestoreDoc(uid, 'products', p.id).catch(() => {});
            return !isDeleted;
          });
          const filteredCloudOrders = res.snapshot.orders.filter((o) => {
            const isDeleted =
              activeTombstones.orders.has(o.id) || activeTombstones.orders.has(safeDocId(o.id));
            if (isDeleted) void deleteFirestoreDoc(uid, 'orders', o.id).catch(() => {});
            return !isDeleted;
          });
          const filteredCloudEscalations = res.snapshot.escalations.filter((e) => {
            const isDeleted =
              activeTombstones.escalations.has(e.id) ||
              activeTombstones.escalations.has(safeDocId(e.id));
            if (isDeleted) void deleteFirestoreDoc(uid, 'escalations', e.id).catch(() => {});
            return !isDeleted;
          });
          const cleanedCloudSnap: ShopSnapshot = {
            ...res.snapshot,
            products: filteredCloudProducts,
            orders: filteredCloudOrders,
            escalations: filteredCloudEscalations,
          };

          // ALWAYS restore cloud products authoritatively & send tombstones — guarantees deleted products NEVER come back after Publish!
          const hydrateRes = await apiFetch('/api/sync/hydrate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...cleanedCloudSnap,
              mode,
              replaceProducts: true,
              deletedProductIds: Array.from(activeTombstones.products),
              deletedOrderIds: Array.from(activeTombstones.orders),
              ...(cloudWs ? { wholesaleConfig: cloudWs } : {}),
              ...(cloudInv ? { inventoryConfig: cloudInv } : {}),
              ...(cloudInt ? { integrations: cloudInt } : {}),
            }),
          });
          if (!hydrateRes.ok) {
            throw new Error('ক্লাউড ডাটা সার্ভারে রিস্টোর করা যায়নি।');
          }
          setIntegrationsReloadKey((k) => k + 1);
          if (!cloudInt) {
            void backupIntegrationsToCloud(uid, true);
          }
          const hydrated = (await hydrateRes.json()) as BootstrapPayload;
          if (isCustomizedSettings(hydrated.settings)) {
            writeLocalSettingsBackup(hydrated.settings);
          }
          setProducts(hydrated.products);
          setSettings(hydrated.settings);
          setLogs(hydrated.logs);
          if (Array.isArray(hydrated.orders)) setOrders(hydrated.orders);
          if (Array.isArray(hydrated.escalations)) setEscalations(hydrated.escalations);
          if (Array.isArray(hydrated.customers)) setCustomers(hydrated.customers);
          if (Array.isArray(hydrated.workspaces)) setWorkspaces(hydrated.workspaces);
          if (Array.isArray(hydrated.teamMembers)) setTeamMembers(hydrated.teamMembers);
          if (hydrated.phoneBridge) setPhoneBridge(hydrated.phoneBridge);
          if (hydrated.wholesaleConfig) {
            const normWs = normalizeWholesaleConfig(hydrated.wholesaleConfig);
            setWholesaleConfig(normWs);
            if (!cloudWs && (normWs.items.length > 0 || normWs.updatedAt)) {
              void saveWholesaleToFirestore(uid, normWs);
            }
          } else if (cloudWs) {
            setWholesaleConfig(cloudWs);
          }
          if (hydrated.inventoryConfig) {
            const normInv = normalizeInventoryConfig(hydrated.inventoryConfig);
            setInventoryConfig(normInv);
            const hasInvData =
              normInv.suppliers.length > 0 ||
              normInv.purchases.length > 0 ||
              normInv.movements.length > 0 ||
              normInv.returns.length > 0 ||
              normInv.itemStates.length > 0 ||
              (normInv.orderPurchases?.length || 0) > 0 ||
              Boolean(normInv.updatedAt);
            if (!cloudInv && hasInvData) {
              void saveInventoryToFirestore(uid, normInv);
            }
          } else if (cloudInv) {
            setInventoryConfig(cloudInv);
          }
          const nextC = typeof hydrated.orderCounter === 'number' ? hydrated.orderCounter : 1001;
          setOrderCounter(nextC);
          const nextR = typeof hydrated.revision === 'number' ? hydrated.revision : 0;
          setServerRevision(nextR);
          const mergedSnap: ShopSnapshot = {
            products: hydrated.products,
            settings: hydrated.settings,
            orders: Array.isArray(hydrated.orders) ? hydrated.orders : [],
            escalations: Array.isArray(hydrated.escalations) ? hydrated.escalations : [],
            customers: Array.isArray(hydrated.customers) ? hydrated.customers : [],
            logs: hydrated.logs,
            phoneBridge: hydrated.phoneBridge,
            orderCounter: nextC,
            workspaces: Array.isArray(hydrated.workspaces) ? hydrated.workspaces : [],
            teamMembers: Array.isArray(hydrated.teamMembers) ? hydrated.teamMembers : [],
          };
          latestSnapshotRef.current = mergedSnap;
          // Seed additive diff hashes from verified cloud snapshot — never let defaults overwrite saved cloud settings!
          syncHashesRef.current = computeHashesFromSnapshot(cleanedCloudSnap);
          const cloudDigest = JSON.stringify({
            products: cleanedCloudSnap.products,
            settings: cleanedCloudSnap.settings,
            orders: cleanedCloudSnap.orders,
            escalations: cleanedCloudSnap.escalations,
            customers: cleanedCloudSnap.customers,
            phoneBridge: cleanedCloudSnap.phoneBridge,
            orderCounter: cleanedCloudSnap.orderCounter,
            workspaces: cleanedCloudSnap.workspaces || [],
            teamMembers: cleanedCloudSnap.teamMembers || [],
          });
          const mergedDigest = JSON.stringify({
            products: mergedSnap.products,
            settings: mergedSnap.settings,
            orders: mergedSnap.orders,
            escalations: mergedSnap.escalations,
            customers: mergedSnap.customers,
            phoneBridge: mergedSnap.phoneBridge,
            orderCounter: mergedSnap.orderCounter,
            workspaces: mergedSnap.workspaces || [],
            teamMembers: mergedSnap.teamMembers || [],
          });
          lastPushedDigestRef.current = mergedDigest;
          cloudVerifiedRef.current = true;
          hydrateRetryCountRef.current = 0;
          lastPushedRevRef.current = nextR;
          // If server had strictly newer items OR user edited something while hydrating, save cleanly once
          if (pendingPushRef.current || (mode === 'merge' && mergedDigest !== cloudDigest)) {
            pendingPushRef.current = false;
            void runCloudPush(uid, true);
          }
          setLastSyncedLabel(
            new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })
          );
          if (showSuccessNotice) {
            setCloudNotice(
              `ফিরিয়ে আনা হয়েছে: ${hydrated.products.length} টি পণ্য, ${(hydrated.orders || []).length} টি অর্ডার, ${(hydrated.customers || []).length} টি চ্যাট`
            );
          }
        } else {
          // Brand-new empty Firestore account — only push when real shop data exists!
          cloudVerifiedRef.current = true;
          hydrateRetryCountRef.current = 0;
          syncHashesRef.current.shopExists = res.exists;
          if (latestSnapshotRef.current && hasRealShopData(latestSnapshotRef.current)) {
            await runCloudPush(uid, true);
          }
          if (!cloudWs && latestWholesaleRef.current.items.length > 0) {
            void saveWholesaleToFirestore(uid, latestWholesaleRef.current);
          } else if (cloudWs) {
            setWholesaleConfig(cloudWs);
          }
          const localInv = latestInventoryRef.current;
          const localHasInv =
            localInv.suppliers.length > 0 ||
            localInv.purchases.length > 0 ||
            localInv.movements.length > 0 ||
            localInv.returns.length > 0 ||
            localInv.itemStates.length > 0 ||
            (localInv.orderPurchases?.length || 0) > 0;
          if (!cloudInv && localHasInv) {
            void saveInventoryToFirestore(uid, localInv);
          } else if (cloudInv) {
            setInventoryConfig(cloudInv);
          }
          if (cloudInt) {
            await apiFetch('/api/sync/hydrate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ mode, integrations: cloudInt }),
            }).catch(() => {});
            setIntegrationsReloadKey((k) => k + 1);
          } else if (syncHashesRef.current.shopExists) {
            void backupIntegrationsToCloud(uid, true);
          }
          if (showSuccessNotice) {
            setCloudNotice('ক্লাউডে এখনো কোনো পুরোনো ব্যাকআপ পাওয়া যায়নি — নতুন ডাটা যোগ করলেই অটো-সেভ হবে।');
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
          setCloudError('ক্লাউড অনুমতি পাওয়া যায়নি — অনুগ্রহ করে সঠিক Google ইমেইল দিয়ে লগইন করুন।');
        } else if (hydrateRetryCountRef.current < 3) {
          // Auto-retry transient errors after Publish so real data always comes back automatically
          const attempt = hydrateRetryCountRef.current + 1;
          hydrateRetryCountRef.current = attempt;
          const delayMs = attempt === 1 ? 1200 : attempt === 2 ? 2500 : 5000;
          setCloudError(`ক্লাউড থেকে ডাটা পুনরুদ্ধারের চেষ্টা চলছে (${attempt}/3)...`);
          setTimeout(() => {
            void hydrateFromCloud(uid, mode, showSuccessNotice);
          }, delayMs);
        } else {
          setCloudError('ক্লাউড ডাটা লোড করা যায়নি — ইন্টারনেট যাচাই করে আবার চেষ্টা করুন।');
        }
      } finally {
        hydratingRef.current = false;
        setCloudSyncing(false);
      }
    },
    [cloudMode, runCloudPush, backupIntegrationsToCloud]
  );

  // Initial safe cloud restore/merge on every Google Sign-In — wait for userRoleLoaded FIRST!
  useEffect(() => {
    if (!authReady || !authUser || !userRoleLoaded || loading || accessDeniedMessage) return;
    if (ROLE_RANK[userRole] < ROLE_RANK.admin) return;
    if (cloudMode === 'drive' && !getDriveAccessToken()) return;
    if (hydratedForUidRef.current === authUser.uid) return;
    hydratedForUidRef.current = authUser.uid;
    void hydrateFromCloud(authUser.uid, 'merge', false);
  }, [authReady, authUser, userRoleLoaded, loading, accessDeniedMessage, userRole, cloudMode, driveConnected, hydrateFromCloud]);

  // Automatic background re-sync whenever internet reconnects (zero manual clicks)
  useEffect(() => {
    if (!authReady || !authUser || !userRoleLoaded || ROLE_RANK[userRole] < ROLE_RANK.admin) return;
    const onOnline = () => {
      if (cloudMode === 'drive' && !getDriveAccessToken()) return;
      void hydrateFromCloud(authUser.uid, 'merge', false);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [authReady, authUser, userRoleLoaded, userRole, cloudMode, hydrateFromCloud]);

  // Flush pending cloud save immediately before tab closes / publishes / hides
  useEffect(() => {
    if (!authReady || !authUser || !userRoleLoaded || ROLE_RANK[userRole] < ROLE_RANK.admin) return;
    const flushNow = () => {
      if (cloudVerifiedRef.current && latestSnapshotRef.current) {
        void runCloudPush(authUser.uid, false);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [authReady, authUser, userRoleLoaded, userRole, runCloudPush]);

  // Keep latestSnapshotRef synced with immediate local UI mutations too
  useEffect(() => {
    if (loading) return;
    latestSnapshotRef.current = {
      products,
      settings,
      orders,
      escalations,
      customers,
      logs,
      phoneBridge,
      orderCounter,
      workspaces,
      teamMembers,
    };
  }, [loading, products, settings, orders, escalations, customers, logs, phoneBridge, orderCounter, workspaces, teamMembers]);

  // Flush explicit user edits immediately (0ms wait!) so Publishing right after saving NEVER loses anything
  const flushSnapshotPatchNow = useCallback(
    (patch: Partial<ShopSnapshot>) => {
      const base = latestSnapshotRef.current || {
        products,
        settings,
        orders,
        escalations,
        customers,
        logs,
        phoneBridge,
        orderCounter,
        workspaces,
        teamMembers,
      };
      latestSnapshotRef.current = { ...base, ...patch };
      if (authUser && ROLE_RANK[userRole] >= ROLE_RANK.admin) {
        if (cloudVerifiedRef.current) {
          void runCloudPush(authUser.uid, true);
        } else {
          // Queue instead of dropping edits made during initial hydration right after Publish!
          pendingPushRef.current = true;
        }
      }
    },
    [
      authUser,
      userRole,
      products,
      settings,
      orders,
      escalations,
      customers,
      logs,
      phoneBridge,
      orderCounter,
      workspaces,
      teamMembers,
      runCloudPush,
    ]
  );

  // Instant debounced auto-push (500ms) on ANY real content change — never waits for 6s polling!
  useEffect(() => {
    if (!authReady || !authUser || !userRoleLoaded || loading || accessDeniedMessage) return;
    if (ROLE_RANK[userRole] < ROLE_RANK.admin) return;
    if (!cloudVerifiedRef.current) return;
    if (hydratedForUidRef.current !== authUser.uid) return;
    const digest = JSON.stringify({
      products,
      settings,
      orders,
      escalations,
      customers,
      phoneBridge,
      orderCounter,
      workspaces,
      teamMembers,
    });
    if (digest === lastPushedDigestRef.current && lastPushedRevRef.current === serverRevision) {
      return;
    }
    const timer = setTimeout(() => {
      void runCloudPush(authUser.uid, false);
    }, 500);
    return () => clearTimeout(timer);
  }, [
    authReady,
    authUser,
    userRoleLoaded,
    loading,
    accessDeniedMessage,
    userRole,
    serverRevision,
    products,
    settings,
    orders,
    escalations,
    customers,
    phoneBridge,
    orderCounter,
    workspaces,
    teamMembers,
    runCloudPush,
  ]);

  const handleExplicitCloudDelete = useCallback(
    async (sub: 'products' | 'orders' | 'escalations', id: string): Promise<boolean> => {
      if (!authUser) return true;
      const hashedId = safeDocId(id);
      // 1. Register persistent tombstone & clear hash SYNCHRONOUSLY before any push can fire
      pendingDeletesRef.current[sub].add(id);
      pendingDeletesRef.current[sub].add(hashedId);
      writeDeletedTombstones(authUser.uid, pendingDeletesRef.current);
      syncHashesRef.current[sub].delete(hashedId);
      if (cloudMode !== 'firebase') {
        if (cloudMode === 'drive' && cloudVerifiedRef.current) {
          void runCloudPush(authUser.uid, true);
        }
        return true;
      }
      try {
        await deleteFirestoreDoc(authUser.uid, sub, id);
        return true;
      } catch {
        try {
          await new Promise((r) => setTimeout(r, 700));
          await deleteFirestoreDoc(authUser.uid, sub, id);
          return true;
        } catch {
          setCloudError(
            'ক্লাউড ডাটাবেস থেকে স্থায়ীভাবে মুছতে সমস্যা হয়েছে — ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।'
          );
          return false;
        }
      }
    },
    [authUser, cloudMode, runCloudPush]
  );

  const visibleNavItems = NAV_ITEMS.filter(
    (item) => ROLE_RANK[userRole] >= ROLE_RANK[item.minRole]
  );

  // Redirect moderators/staff automatically if active tab requires higher role
  useEffect(() => {
    if (loading || !isAuthenticated || accessDeniedMessage) return;
    const current = NAV_ITEMS.find((item) => item.key === activeTab);
    if (current && ROLE_RANK[userRole] < ROLE_RANK[current.minRole]) {
      setActiveTab('orders');
    }
  }, [loading, isAuthenticated, accessDeniedMessage, userRole, activeTab]);

  async function handleCloudSignIn() {
    setCloudError(null);
    setError(null);
    try {
      await signInWithGoogle();
      setDriveConnected(Boolean(getDriveAccessToken()));
    } catch {
      setCloudError(
        'Google সাইন-ইন সম্পন্ন হয়নি। নতুন শপ মালিক হলে অ্যাডমিনের পাঠানো “লগইন লিংক” ব্যবহার করে সরাসরি ঢুকুন।'
      );
    }
  }

  async function handleShopLinkSubmit(e: React.FormEvent) {
    e.preventDefault();
    const token = extractShopTokenFromInput(shopLinkInput);
    if (!token) {
      setCloudError('সঠিক শপ লগইন লিংক পেস্ট করুন (যেমন: https://.../?access=shop_...)।');
      return;
    }
    setShopLinkBusy(true);
    setCloudError(null);
    setError(null);
    setShopAccessToken(token);
    try {
      const res = await apiFetch('/api/bootstrap');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        clearShopAccessToken();
        setCloudError(data?.error || 'লগইন লিংকটি অবৈধ বা মেয়াদ শেষ হয়ে গেছে।');
        return;
      }
      setShopLinkInput('');
      setAccessDeniedMessage(null);
      setLoading(true);
      setShopSession({
        workspaceId: data.workspaceId || 'shop',
        shopName: data.authShopName || data.settings?.shopName || 'শপ ড্যাশবোর্ড',
        ownerEmail: data.authEmail || '',
      });
    } catch {
      clearShopAccessToken();
      setCloudError('সার্ভারে সংযোগ করা যায়নি — পুনরায় চেষ্টা করুন।');
    } finally {
      setShopLinkBusy(false);
    }
  }

  async function handleConnectDrive() {
    if (!authUser) {
      await handleCloudSignIn();
      return;
    }
    setCloudError(null);
    setCloudNotice(null);
    setCloudSyncing(true);
    try {
      await connectGoogleDrive();
      setDriveConnected(true);
      hydratedForUidRef.current = authUser.uid;
      await hydrateFromCloud(authUser.uid, 'merge', true);
    } catch (err) {
      setCloudError(
        err instanceof Error ? err.message : 'Google Drive সংযোগ ব্যর্থ হয়েছে। পুনরায় চেষ্টা করুন।'
      );
      setCloudSyncing(false);
    }
  }

  async function handleCloudSignOut() {
    clearShopAccessToken();
    setShopSession(null);
    setAccessDeniedMessage(null);
    setCloudError(null);
    setLoading(false);
    try {
      if (auth.currentUser) {
        await logOutFirebase();
      }
    } catch {
      // ignore sign-out error
    }
  }

  async function handleClearLogs() {
    const res = await apiFetch('/api/logs', { method: 'DELETE' });
    if (res.ok) {
      setLogs([]);
    }
  }

  function handleSelectTab(tab: TabKey) {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  }

  // Show loading splash while checking auth session
  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="h-9 w-9 mx-auto rounded-full border-2 border-teal-700 border-t-transparent animate-spin" />
          <p className="text-sm text-slate-600">সুরক্ষিত সংযোগ যাচাই হচ্ছে...</p>
        </div>
      </div>
    );
  }

  // Strict Login Gate: block unauthenticated visitors from seeing any shop data
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-teal-900 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200 p-7 sm:p-8 space-y-5">
          <div className="text-center space-y-2">
            <div className="h-12 w-12 mx-auto rounded-2xl bg-teal-700 text-white flex items-center justify-center shadow-sm">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">বার্তা অটো</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              আপনার দোকানের অর্ডার, কাস্টমার চ্যাট ও অটো-রিপ্লাই সুরক্ষিত রাখতে লগইন করুন।
            </p>
          </div>

          {cloudError && (
            <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{cloudError}</span>
            </div>
          )}

          {/* Primary clean Google Sign-In (zero sensitive scopes) */}
          <button
            type="button"
            onClick={() => void handleCloudSignIn()}
            className="w-full h-11 px-4 bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-sm font-medium rounded-xl inline-flex items-center justify-center gap-3 transition-colors shadow-xs cursor-pointer"
          >
            <svg className="h-5 w-5 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
              <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
            </svg>
            Google দিয়ে লগইন
          </button>

          <div className="relative flex items-center py-0.5">
            <div className="flex-grow border-t border-slate-200" />
            <span className="shrink-0 mx-3 text-[11px] font-medium text-slate-400">
              অথবা শপ লগইন লিংক
            </span>
            <div className="flex-grow border-t border-slate-200" />
          </div>

          {/* Instant 1-Tap Magic Shop Link Login (zero Google verification barrier) */}
          <form onSubmit={handleShopLinkSubmit} className="space-y-2.5">
            <div className="relative">
              <Link2 className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={shopLinkInput}
                onChange={(e) => setShopLinkInput(e.target.value)}
                placeholder="অ্যাডমিনের পাঠানো শপ লগইন লিংক পেস্ট করুন"
                className="w-full h-10 pl-9 pr-3 text-xs border border-slate-300 rounded-xl focus:outline-none focus:border-teal-600"
              />
            </div>
            <button
              type="submit"
              disabled={shopLinkBusy || !shopLinkInput.trim()}
              className="w-full h-10 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
            >
              {shopLinkBusy ? 'যাচাই হচ্ছে...' : 'লিংক দিয়ে সরাসরি প্রবেশ করুন'}
            </button>
          </form>

          <p className="text-[11px] text-center text-slate-500 leading-relaxed">
            নতুন শপ মালিকরা অ্যাডমিনের পাঠানো লিংকে ট্যাপ করলেই কোনো Google ভেরিফিকেশন ঝামেলা ছাড়াই সাথে সাথে প্রবেশ করতে পারবেন।
          </p>
        </div>
      </div>
    );
  }

  // Unauthorized / suspended / expired account gate (403)
  if (accessDeniedMessage) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-2xl border border-rose-200 shadow-sm p-7 text-center space-y-5">
          <div className="h-12 w-12 mx-auto rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center">
            <Lock className="h-6 w-6" />
          </div>
          <div className="space-y-2">
            <h1 className="text-lg font-bold text-slate-900">অনুমতি প্রয়োজন</h1>
            <p className="text-sm text-slate-600 leading-relaxed">{accessDeniedMessage}</p>
            {activeEmailLabel && (
              <p className="text-xs font-mono text-slate-500 bg-slate-50 border border-slate-200 rounded-lg py-2 px-3">
                {activeEmailLabel}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleCloudSignOut()}
            className="h-10 px-5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            সাইন-আউট করুন
          </button>
        </div>
      </div>
    );
  }

  const activeNav =
    visibleNavItems.find((item) => item.key === activeTab) ?? visibleNavItems[0] ?? NAV_ITEMS[1];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen">
        <div className="h-16 px-6 border-b border-slate-200 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => handleSelectTab(ROLE_RANK[userRole] >= ROLE_RANK.admin ? 'phone' : 'orders')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            বার্তা অটো
          </button>
          <span className="px-2 py-0.5 text-[10px] font-semibold bg-teal-50 text-teal-800 border border-teal-200 rounded-md whitespace-nowrap">
            {ROLE_SHORT_LABELS[userRole]}
          </span>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleSelectTab(item.key)}
                className={`w-full h-10 px-3 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-slate-100 text-slate-900'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4.5 w-4.5 shrink-0" strokeWidth={1.75} />
                <span className="truncate flex-1 text-left">{item.label}</span>
                {item.key === 'escalations' && escalations.filter((e) => e.status === 'open').length > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-bold bg-rose-600 text-white rounded-full tabular-nums">
                    {escalations.filter((e) => e.status === 'open').length}
                  </span>
                )}
                {item.key === 'crm' && (() => {
                  const todayDhaka = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
                  const dueCount = customers.filter((c) => c.followUpDate && c.followUpDate <= todayDhaka).length;
                  return dueCount > 0 ? (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold bg-teal-700 text-white rounded-full tabular-nums">
                      {dueCount}
                    </span>
                  ) : null;
                })()}
                {item.key === 'team' && userRole === 'owner' && !isShopLinkSession && (() => {
                  const todayDhaka = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
                  const [ty, tm, td] = todayDhaka.split('-').map(Number);
                  const todayMs = Date.UTC(ty, tm - 1, td);
                  const count = workspaces.filter((ws) => {
                    if (ws.id === 'main-shop') return false;
                    if ((ws.balanceDue || 0) > 0) return true;
                    if (ws.expiresAt && /^\d{4}-\d{2}-\d{2}$/.test(ws.expiresAt)) {
                      const [ey, em, ed] = ws.expiresAt.split('-').map(Number);
                      const daysLeft = Math.round((Date.UTC(ey, em - 1, ed) - todayMs) / 86400000);
                      return daysLeft <= (ws.reminderDaysBefore ?? 7);
                    }
                    return false;
                  }).length;
                  return count > 0 ? (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold bg-amber-500 text-white rounded-full tabular-nums">
                      {count}
                    </span>
                  ) : null;
                })()}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          {ROLE_RANK[userRole] >= ROLE_RANK.admin && authUser && (
            <CloudSyncCard
              user={authUser}
              authReady={authReady}
              syncing={cloudSyncing}
              syncError={cloudError}
              syncNotice={cloudNotice}
              lastSyncedLabel={lastSyncedLabel}
              cloudMode={cloudMode}
              driveConnected={driveConnected}
              onConnectDrive={() => void handleConnectDrive()}
              onSignIn={() => void handleCloudSignIn()}
              onSignOut={() => void handleCloudSignOut()}
              onManualSync={() => {
                if (authUser) void runCloudPush(authUser.uid, true);
              }}
              onRestoreFromCloud={() => {
                if (authUser) void hydrateFromCloud(authUser.uid, 'restore', true);
              }}
            />
          )}
          <PWAInstallButton />
          <div className="text-xs text-slate-500 space-y-1 px-1">
            <p className="font-medium text-slate-800 truncate">
              {isShopLinkSession && shopSession?.shopName ? shopSession.shopName : settings.shopName}
            </p>
            <p className="truncate font-mono text-[11px]">{activeEmailLabel}</p>
            <button
              type="button"
              onClick={() => void handleCloudSignOut()}
              className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-rose-700 hover:text-rose-800 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              সাইন-আউট
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-white h-full border-r border-slate-200 flex flex-col">
            <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between">
              <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
                বার্তা অটো
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
                aria-label="মেনু বন্ধ করুন"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleSelectTab(item.key)}
                    className={`w-full h-11 px-3 rounded-lg flex items-center gap-3 text-sm font-medium whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-slate-100 text-slate-900'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-4.5 w-4.5 shrink-0" strokeWidth={1.75} />
                    <span className="flex-1 text-left">{item.label}</span>
                    {item.key === 'escalations' && escalations.filter((e) => e.status === 'open').length > 0 && (
                      <span className="px-1.5 py-0.5 text-[10px] font-bold bg-rose-600 text-white rounded-full tabular-nums">
                        {escalations.filter((e) => e.status === 'open').length}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-3">
              {ROLE_RANK[userRole] >= ROLE_RANK.admin && authUser && (
                <CloudSyncCard
                  user={authUser}
                  authReady={authReady}
                  syncing={cloudSyncing}
                  syncError={cloudError}
                  syncNotice={cloudNotice}
                  lastSyncedLabel={lastSyncedLabel}
                  cloudMode={cloudMode}
                  driveConnected={driveConnected}
                  onConnectDrive={() => void handleConnectDrive()}
                  onSignIn={() => void handleCloudSignIn()}
                  onSignOut={() => void handleCloudSignOut()}
                  onManualSync={() => {
                    if (authUser) void runCloudPush(authUser.uid, true);
                  }}
                  onRestoreFromCloud={() => {
                    if (authUser) void hydrateFromCloud(authUser.uid, 'restore', true);
                  }}
                />
              )}
              <PWAInstallButton />
              <button
                type="button"
                onClick={() => void handleCloudSignOut()}
                className="w-full h-9 px-3 border border-rose-200 bg-rose-50 text-rose-700 text-xs font-medium rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                সাইন-আউট ({ROLE_SHORT_LABELS[userRole]})
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-4 sm:px-6 lg:px-8 bg-white border-b border-slate-200 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg cursor-pointer"
              aria-label="মেনু খুলুন"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
              {activeNav.title}
            </h1>
          </div>

          {ROLE_RANK[userRole] >= ROLE_RANK.admin && (
            <button
              type="button"
              onClick={() =>
                handleSelectTab(activeTab === 'phone' ? 'simulator' : 'phone')
              }
              className="h-9 px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {activeTab === 'phone' ? 'রিপ্লাই টেস্টার' : 'ফোন কানেক্ট'}
            </button>
          )}
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 pb-24 sm:pb-24">
          {error && (
            <div className="mb-6 flex items-start gap-2.5 p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-800">
              <AlertCircle className="h-4.5 w-4.5 shrink-0 mt-0.5 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
                <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
                <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
              </div>
              <div className="h-96 bg-white border border-slate-200 rounded-xl animate-pulse" />
            </div>
          ) : activeTab === 'phone' && ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <PhoneBridgeView
              phoneBridge={phoneBridge}
              logs={logs}
              onPhoneBridgeChange={(nextPb) => {
                setPhoneBridge(nextPb);
                flushSnapshotPatchNow({ phoneBridge: nextPb });
              }}
              onLogAdded={(log) =>
                setLogs((prev) =>
                  prev.some((existing) => existing.id === log.id) ? prev : [log, ...prev]
                )
              }
            />
          ) : activeTab === 'orders' ? (
            <OrdersView
              orders={orders}
              products={products}
              customers={customers}
              settings={settings}
              onOrdersChange={(nextOrders) => {
                setOrders(nextOrders);
                flushSnapshotPatchNow({ orders: nextOrders });
              }}
              onDeleteOrder={(id) => handleExplicitCloudDelete('orders', id)}
            />
          ) : activeTab === 'reports' ? (
            <ReportsView
              orders={orders}
              products={products}
              escalations={escalations}
              customers={customers}
              shopName={settings.shopName}
              onNavigateTab={(tab) => handleSelectTab(tab)}
            />
          ) : activeTab === 'crm' ? (
            <CrmView
              userRole={userRole}
              onCustomersUpdated={(nextCustomers) => {
                setCustomers(nextCustomers);
              }}
              onBackupRestored={(payload) => {
                if (authUser) {
                  for (const p of payload.products) {
                    pendingDeletesRef.current.products.delete(p.id);
                    pendingDeletesRef.current.products.delete(safeDocId(p.id));
                  }
                  for (const o of payload.orders) {
                    pendingDeletesRef.current.orders.delete(o.id);
                    pendingDeletesRef.current.orders.delete(safeDocId(o.id));
                  }
                  for (const e of payload.escalations) {
                    pendingDeletesRef.current.escalations.delete(e.id);
                    pendingDeletesRef.current.escalations.delete(safeDocId(e.id));
                  }
                  writeDeletedTombstones(authUser.uid, pendingDeletesRef.current);
                }
                setProducts(payload.products);
                setSettings(payload.settings);
                writeLocalSettingsBackup(payload.settings);
                setOrders(payload.orders);
                setEscalations(payload.escalations);
                setCustomers(payload.customers);
                flushSnapshotPatchNow({
                  products: payload.products,
                  settings: payload.settings,
                  orders: payload.orders,
                  escalations: payload.escalations,
                  customers: payload.customers,
                });
                setServerRevision((r) => r + 1);
              }}
            />
          ) : activeTab === 'escalations' ? (
            <EscalationsView
              escalations={escalations}
              settings={settings}
              onEscalationsChange={(nextEsc) => {
                setEscalations(nextEsc);
                flushSnapshotPatchNow({ escalations: nextEsc });
              }}
              onDeleteEscalation={(id) => handleExplicitCloudDelete('escalations', id)}
            />
          ) : activeTab === 'wholesale' ? (
            <WholesaleView
              products={products}
              settings={settings}
              wholesaleConfig={wholesaleConfig}
              userRole={userRole}
              onWholesaleSaved={async (next) => {
                setWholesaleConfig(next);
                if (authUser) {
                  await saveWholesaleToFirestore(authUser.uid, next);
                }
              }}
            />
          ) : activeTab === 'inventory' ? (
            <InventoryView
              products={products}
              orders={orders}
              inventoryConfig={inventoryConfig}
              userRole={userRole}
              shopName={settings.shopName}
              shopPhone={settings.orderPhone}
              onInventorySaved={async (next) => {
                setInventoryConfig(next);
                if (authUser && !isShopLinkSession && cloudMode === 'firebase') {
                  return await saveInventoryToFirestore(authUser.uid, next);
                }
                return true;
              }}
            />
          ) : activeTab === 'simulator' && ROLE_RANK[userRole] >= ROLE_RANK.moderator ? (
            <SimulatorView
              products={products}
              settings={settings}
              logs={logs}
              phoneBridge={phoneBridge}
              onLogAdded={(log) => setLogs((prev) => [log, ...prev])}
              onNavigatePhone={() => handleSelectTab('phone')}
              onNavigateCatalog={() => handleSelectTab('catalog')}
            />
          ) : activeTab === 'catalog' && ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <CatalogView
              products={products}
              onProductsChange={(nextProducts) => {
                setProducts(nextProducts);
                flushSnapshotPatchNow({ products: nextProducts });
              }}
              onDeleteProduct={(id) => handleExplicitCloudDelete('products', id)}
              onKnowledgeImported={(nextProducts, nextSettings) => {
                if (authUser) {
                  for (const p of nextProducts) {
                    pendingDeletesRef.current.products.delete(p.id);
                    pendingDeletesRef.current.products.delete(safeDocId(p.id));
                  }
                  writeDeletedTombstones(authUser.uid, pendingDeletesRef.current);
                }
                setProducts(nextProducts);
                setSettings(nextSettings);
                writeLocalSettingsBackup(nextSettings);
                flushSnapshotPatchNow({ products: nextProducts, settings: nextSettings });
              }}
              onNavigateAiPolicy={() => handleSelectTab('ai-policy')}
            />
          ) : activeTab === 'ai-policy' && ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <AiPolicyView
              products={products}
              settings={settings}
              onSettingsSaved={(nextSettings) => {
                setSettings(nextSettings);
                writeLocalSettingsBackup(nextSettings);
                flushSnapshotPatchNow({ settings: nextSettings });
              }}
              onKnowledgeImported={(nextProducts, nextSettings) => {
                if (authUser) {
                  for (const p of nextProducts) {
                    pendingDeletesRef.current.products.delete(p.id);
                    pendingDeletesRef.current.products.delete(safeDocId(p.id));
                  }
                  writeDeletedTombstones(authUser.uid, pendingDeletesRef.current);
                }
                setProducts(nextProducts);
                setSettings(nextSettings);
                writeLocalSettingsBackup(nextSettings);
                flushSnapshotPatchNow({ products: nextProducts, settings: nextSettings });
              }}
              onNavigateCatalog={() => handleSelectTab('catalog')}
            />
          ) : activeTab === 'integrations' && ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <IntegrationsView
              reloadKey={integrationsReloadKey}
              onIntegrationsSaved={
                authUser && !isShopLinkSession && cloudMode === 'firebase'
                  ? () => backupIntegrationsToCloud(authUser.uid, false)
                  : undefined
              }
            />
          ) : activeTab === 'team' && ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <TeamSaasView
              settings={settings}
              teamMembers={teamMembers}
              workspaces={workspaces}
              aiProviders={aiProviders}
              replyStats={replyStats}
              currentRole={userRole}
              isShopLinkSession={isShopLinkSession}
              onSettingsSaved={(nextSettings) => {
                setSettings(nextSettings);
                writeLocalSettingsBackup(nextSettings);
                flushSnapshotPatchNow({ settings: nextSettings });
              }}
              onTeamMembersChange={(nextTeam) => {
                setTeamMembers(nextTeam);
                flushSnapshotPatchNow({ teamMembers: nextTeam });
              }}
              onWorkspacesChange={(nextWs, nextTeam) => {
                setWorkspaces(nextWs);
                const patch: Partial<ShopSnapshot> = { workspaces: nextWs };
                if (Array.isArray(nextTeam)) {
                  setTeamMembers(nextTeam);
                  patch.teamMembers = nextTeam;
                }
                flushSnapshotPatchNow(patch);
                setServerRevision((r) => r + 1);
              }}
            />
          ) : activeTab === 'logs' ? (
            <LogsView logs={logs} onClearLogs={handleClearLogs} />
          ) : ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <SetupGuideView
              settings={settings}
              readiness={readiness}
              onSettingsSaved={(nextSettings) => {
                setSettings(nextSettings);
                writeLocalSettingsBackup(nextSettings);
                flushSnapshotPatchNow({ settings: nextSettings });
              }}
            />
          ) : (
            <OrdersView
              orders={orders}
              products={products}
              customers={customers}
              settings={settings}
              onOrdersChange={setOrders}
            />
          )}
        </main>
      </div>
      <ProductCalculator products={products} settings={settings} />
      <OfflineIndicator />
    </div>
  );
}
