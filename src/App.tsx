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
} from 'lucide-react';
import { auth, logOutFirebase, signInWithGoogle } from './firebase';
import {
  computeHashesFromSnapshot,
  createEmptyHashes,
  loadShopFromFirestore,
  pushSnapshotDiffToFirestore,
  type ShopSnapshot,
  type SyncHashes,
} from './services/firestoreSync';
import type {
  BootstrapPayload,
  CustomerProfile,
  Escalation,
  IntegrationReadiness,
  Order,
  PhoneBridgeConfig,
  Product,
  ReplyLog,
  StoreSettings,
} from './types';
import { PhoneBridgeView } from './components/PhoneBridgeView';
import { OrdersView } from './components/OrdersView';
import { EscalationsView } from './components/EscalationsView';
import { SimulatorView } from './components/SimulatorView';
import { CatalogView } from './components/CatalogView';
import { LogsView } from './components/LogsView';
import { SetupGuideView } from './components/SetupGuideView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { CloudSyncCard } from './components/CloudSyncCard';

type TabKey = 'phone' | 'orders' | 'escalations' | 'simulator' | 'catalog' | 'logs' | 'setup';

const NAV_ITEMS: { key: TabKey; label: string; title: string; icon: typeof MessageSquareText }[] = [
  {
    key: 'phone',
    label: 'ফোন কানেক্ট',
    title: 'ফোন নোটিফিকেশন অটো-রিপ্লাই ব্রিজ',
    icon: Smartphone,
  },
  {
    key: 'orders',
    label: 'অর্ডার ও হিস্ট্রি',
    title: 'অর্ডার, কুরিয়ার ও কাস্টমার হিস্ট্রি',
    icon: ShoppingBag,
  },
  {
    key: 'escalations',
    label: 'দামাদামি / হোলসেল',
    title: 'দামাদামি ও হোলসেল টিম ফলো-আপ',
    icon: Handshake,
  },
  {
    key: 'simulator',
    label: 'লাইভ সিমুলেটর',
    title: 'হোয়াটসঅ্যাপ ও মেসেঞ্জার টেস্ট সিমুলেটর',
    icon: MessageSquareText,
  },
  {
    key: 'catalog',
    label: 'প্রোডাক্ট ও AI সেটআপ',
    title: 'প্রোডাক্ট ক্যাটালগ ও প্যারাগ্রাফ সেটআপ',
    icon: Package,
  },
  {
    key: 'logs',
    label: 'রিপ্লাই লগ',
    title: 'অটো-রিপ্লাই ইতিহাস',
    icon: History,
  },
  {
    key: 'setup',
    label: 'দোকানের তথ্য',
    title: 'দোকানের তথ্য ও রিপ্লাই নীতিমালা',
    icon: BookOpen,
  },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('phone');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [products, setProducts] = useState<Product[]>([]);
  const [settings, setSettings] = useState<StoreSettings>({
    shopName: 'টেকপয়েন্ট শপ বিডি',
    deliveryInsideDhaka: 70,
    deliveryOutsideDhaka: 130,
    deliveryTime: 'ঢাকার ভেতরে ২৪ ঘণ্টা এবং ঢাকার বাইরে ২–৩ কার্যদিবস',
    paymentMethods: 'ক্যাশ অন ডেলিভারি, বিকাশ এবং নগদ',
    orderPhone: '01700-000000',
    replyTone: 'friendly',
    fallbackInstruction: '',
    knowledgeParagraph: '',
    autoReplyEnabled: true,
  });
  const [logs, setLogs] = useState<ReplyLog[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [escalations, setEscalations] = useState<Escalation[]>([]);
  const [customers, setCustomers] = useState<CustomerProfile[]>([]);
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
    allowWhatsapp: true,
    allowWhatsappBusiness: true,
    allowMessenger: true,
    allowedPages: '',
    ignoredContacts: '',
    lastPingAt: null,
    lastSender: null,
    lastApp: null,
  });
  const [orderCounter, setOrderCounter] = useState<number>(1001);
  const [serverRevision, setServerRevision] = useState<number>(0);

  // Firebase persistent cloud backup state
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [lastSyncedLabel, setLastSyncedLabel] = useState<string | null>(null);
  const hydratedForUidRef = useRef<string | null>(null);
  const syncHashesRef = useRef<SyncHashes>(createEmptyHashes());
  const latestSnapshotRef = useRef<ShopSnapshot | null>(null);
  const lastPushedRevRef = useRef<number>(-1);
  const pushInFlightRef = useRef<boolean>(false);

  useEffect(() => {
    let active = true;
    async function load(isBackground = false) {
      if (isBackground && typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await fetch('/api/bootstrap');
        if (!res.ok) {
          throw new Error('সার্ভার থেকে তথ্য লোড করা যায়নি।');
        }
        const data = (await res.json()) as BootstrapPayload;
        if (!active) return;
        setProducts(data.products);
        setSettings(data.settings);
        setLogs(data.logs);
        if (Array.isArray(data.orders)) {
          setOrders(data.orders);
        }
        if (Array.isArray(data.escalations)) {
          setEscalations(data.escalations);
        }
        if (Array.isArray(data.customers)) {
          setCustomers(data.customers);
        }
        setReadiness(data.readiness);
        if (data.phoneBridge) {
          setPhoneBridge(data.phoneBridge);
        }
        const nextCounter = typeof data.orderCounter === 'number' ? data.orderCounter : 1001;
        setOrderCounter(nextCounter);
        const nextRev = typeof data.revision === 'number' ? data.revision : 0;
        setServerRevision(nextRev);
        latestSnapshotRef.current = {
          products: data.products,
          settings: data.settings,
          orders: Array.isArray(data.orders) ? data.orders : [],
          escalations: Array.isArray(data.escalations) ? data.escalations : [],
          customers: Array.isArray(data.customers) ? data.customers : [],
          logs: data.logs,
          phoneBridge: data.phoneBridge,
          orderCounter: nextCounter,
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
    // Real-time two-way sync: pull updates made from the Android app every 6s
    const timer = setInterval(() => load(true), 6000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  // Track Firebase Auth readiness
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (!user) {
        hydratedForUidRef.current = null;
        syncHashesRef.current = createEmptyHashes();
        lastPushedRevRef.current = -1;
        setLastSyncedLabel(null);
      }
    });
    return unsub;
  }, []);

  const runCloudPush = useCallback(async (uid: string, force = false) => {
    const snap = latestSnapshotRef.current;
    if (!snap || pushInFlightRef.current) return;
    if (!force && lastPushedRevRef.current === serverRevision && syncHashesRef.current.shopExists) {
      return;
    }
    pushInFlightRef.current = true;
    setCloudSyncing(true);
    setCloudError(null);
    try {
      const { wroteCount, nextHashes } = await pushSnapshotDiffToFirestore(
        uid,
        snap,
        syncHashesRef.current
      );
      syncHashesRef.current = nextHashes;
      lastPushedRevRef.current = serverRevision;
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
    }
  }, [serverRevision, lastSyncedLabel]);

  // Initial hydrate (after redeploy) or first backup on Google Sign-In
  useEffect(() => {
    if (!authReady || !authUser || loading) return;
    if (hydratedForUidRef.current === authUser.uid) return;
    hydratedForUidRef.current = authUser.uid;

    let cancelled = false;
    (async () => {
      setCloudSyncing(true);
      setCloudError(null);
      try {
        const res = await loadShopFromFirestore(authUser.uid);
        if (cancelled) return;
        const local = latestSnapshotRef.current;
        const localLooksFresh =
          !local ||
          (local.orders.length === 0 &&
            local.escalations.length === 0 &&
            local.customers.length === 0 &&
            local.logs.length === 0);
        const cloudHasRichData =
          res.exists &&
          res.snapshot &&
          (res.snapshot.orders.length > 0 ||
            res.snapshot.escalations.length > 0 ||
            res.snapshot.customers.length > 0 ||
            res.snapshot.products.length > 0 ||
            Boolean(res.snapshot.settings.knowledgeParagraph?.trim()));

        if (cloudHasRichData && res.snapshot && localLooksFresh) {
          const hydrateRes = await fetch('/api/sync/hydrate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(res.snapshot),
          });
          if (hydrateRes.ok) {
            const hydrated = (await hydrateRes.json()) as BootstrapPayload;
            if (!cancelled) {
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
              lastPushedRevRef.current = nextR;
            }
          }
          // Populate diff hashes purely in memory (zero redundant Firestore writes)
          syncHashesRef.current = computeHashesFromSnapshot(res.snapshot);
          setLastSyncedLabel(
            new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })
          );
        } else if (local) {
          // Local server has active data — ensure cloud backup is up to date
          syncHashesRef.current.shopExists = res.exists;
          await runCloudPush(authUser.uid, true);
        }
      } catch {
        if (!cancelled) {
          setCloudError('ক্লাউড ডাটা লোড করা যায়নি।');
        }
      } finally {
        if (!cancelled) setCloudSyncing(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, authUser, loading, runCloudPush]);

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
    };
  }, [loading, products, settings, orders, escalations, customers, logs, phoneBridge, orderCounter]);

  // Debounced auto-push whenever serverRevision changes (web or phone APK edits!)
  useEffect(() => {
    if (!authReady || !authUser || loading) return;
    if (hydratedForUidRef.current !== authUser.uid) return;
    if (lastPushedRevRef.current === serverRevision) return;
    const timer = setTimeout(() => {
      void runCloudPush(authUser.uid, false);
    }, 1500);
    return () => clearTimeout(timer);
  }, [authReady, authUser, loading, serverRevision, runCloudPush]);

  async function handleCloudSignIn() {
    setCloudError(null);
    try {
      await signInWithGoogle();
    } catch {
      setCloudError('Google সাইন-ইন বাতিল হয়েছে বা ব্যর্থ হয়েছে।');
    }
  }

  async function handleCloudSignOut() {
    try {
      await logOutFirebase();
    } catch {
      // ignore sign-out error
    }
  }

  async function handleClearLogs() {
    const res = await fetch('/api/logs', { method: 'DELETE' });
    if (res.ok) {
      setLogs([]);
    }
  }

  function handleSelectTab(tab: TabKey) {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  }

  const activeNav = NAV_ITEMS.find((item) => item.key === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen">
        <div className="h-16 px-6 border-b border-slate-200 flex items-center">
          <button
            type="button"
            onClick={() => handleSelectTab('simulator')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            বার্তা অটো
          </button>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {NAV_ITEMS.map((item) => {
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
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <CloudSyncCard
            user={authUser}
            authReady={authReady}
            syncing={cloudSyncing}
            syncError={cloudError}
            lastSyncedLabel={lastSyncedLabel}
            onSignIn={() => void handleCloudSignIn()}
            onSignOut={() => void handleCloudSignOut()}
            onManualSync={() => {
              if (authUser) void runCloudPush(authUser.uid, true);
            }}
          />
          <PWAInstallButton />
          <div className="text-xs text-slate-500 space-y-0.5 px-1">
            <p className="font-medium text-slate-800 truncate">{settings.shopName}</p>
            <p>
              {settings.autoReplyEnabled ? 'অটো-রিপ্লাই চালু' : 'অটো-রিপ্লাই বিরতিতে'}
            </p>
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
            <nav className="flex-1 p-4 space-y-1">
              {NAV_ITEMS.map((item) => {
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
              <CloudSyncCard
                user={authUser}
                authReady={authReady}
                syncing={cloudSyncing}
                syncError={cloudError}
                lastSyncedLabel={lastSyncedLabel}
                onSignIn={() => void handleCloudSignIn()}
                onSignOut={() => void handleCloudSignOut()}
                onManualSync={() => {
                  if (authUser) void runCloudPush(authUser.uid, true);
                }}
              />
              <PWAInstallButton />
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

          <button
            type="button"
            onClick={() =>
              handleSelectTab(activeTab === 'phone' ? 'simulator' : 'phone')
            }
            className="h-9 px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {activeTab === 'phone' ? 'লাইভ সিমুলেটর' : 'ফোন কানেক্ট'}
          </button>
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8">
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
          ) : activeTab === 'phone' ? (
            <PhoneBridgeView
              phoneBridge={phoneBridge}
              logs={logs}
              onPhoneBridgeChange={setPhoneBridge}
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
              onOrdersChange={setOrders}
            />
          ) : activeTab === 'escalations' ? (
            <EscalationsView
              escalations={escalations}
              settings={settings}
              onEscalationsChange={setEscalations}
            />
          ) : activeTab === 'simulator' ? (
            <SimulatorView
              products={products}
              settings={settings}
              logs={logs}
              phoneBridge={phoneBridge}
              onLogAdded={(log) => setLogs((prev) => [log, ...prev])}
              onNavigatePhone={() => handleSelectTab('phone')}
              onNavigateCatalog={() => handleSelectTab('catalog')}
            />
          ) : activeTab === 'catalog' ? (
            <CatalogView
              products={products}
              knowledgeParagraph={settings.knowledgeParagraph || ''}
              onProductsChange={setProducts}
              onKnowledgeImported={(nextProducts, nextSettings) => {
                setProducts(nextProducts);
                setSettings(nextSettings);
              }}
            />
          ) : activeTab === 'logs' ? (
            <LogsView logs={logs} onClearLogs={handleClearLogs} />
          ) : (
            <SetupGuideView
              settings={settings}
              readiness={readiness}
              onSettingsSaved={setSettings}
            />
          )}
        </main>
      </div>
      <OfflineIndicator />
    </div>
  );
}
