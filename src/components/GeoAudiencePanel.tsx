import { Fragment, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  MapPin,
  Search,
  Store,
} from 'lucide-react';
import type { Order, Product, ProfitLossConfig } from '../types';
import {
  analyzeOrderGeography,
  buildAudienceTargetingCopyText,
  type GeoChannelFilter,
  type GeoDistrictStats,
  type GeoThanaStats,
} from '../utils/geoBangladesh';

interface GeoAudiencePanelProps {
  orders: Order[];
  products: Product[];
  financeConfig?: ProfitLossConfig | null;
  dateLabel: string;
}

type AudienceSubTab = 'overview' | 'products' | 'wholesale';
type SortKey = 'orders' | 'revenue' | 'wholesale';

function csvCell(val: unknown): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ');
  return `"${s.replace(/"/g, '""')}"`;
}

function fmtMoney(n: number): string {
  return `৳${Math.round(n || 0).toLocaleString('en-US')}`;
}

export function GeoAudiencePanel({
  orders,
  products,
  financeConfig,
  dateLabel,
}: GeoAudiencePanelProps) {
  const [subTab, setSubTab] = useState<AudienceSubTab>('overview');
  const [channelFilter, setChannelFilter] = useState<GeoChannelFilter>('all');
  const [productFilter, setProductFilter] = useState<string>('');
  const [sortBy, setSortBy] = useState<SortKey>('orders');
  const [search, setSearch] = useState('');
  const [expandedDistrictId, setExpandedDistrictId] = useState<string | null>(null);
  const [expandedProduct, setExpandedProduct] = useState<string | null>(null);
  const [showUnmatched, setShowUnmatched] = useState(false);
  const [copied, setCopied] = useState(false);

  // Full product list for the dropdown (independent of active channel filter)
  const baseAnalytics = useMemo(
    () =>
      analyzeOrderGeography({
        orders,
        products,
        financeConfig,
        channelFilter: 'all',
      }),
    [orders, products, financeConfig]
  );

  // Effective channel filter: wholesale sub-tab automatically scopes to wholesale orders
  const effectiveChannel: GeoChannelFilter =
    subTab === 'wholesale' ? 'wholesale' : channelFilter;

  const analytics = useMemo(
    () =>
      analyzeOrderGeography({
        orders,
        products,
        financeConfig,
        channelFilter: effectiveChannel,
        productFilter,
      }),
    [orders, products, financeConfig, effectiveChannel, productFilter]
  );

  const searchLow = search.trim().toLowerCase();

  const sortedDistricts = useMemo<GeoDistrictStats[]>(() => {
    let list = [...analytics.districts];
    if (searchLow) {
      list = list.filter(
        (d) =>
          d.districtBn.toLowerCase().includes(searchLow) ||
          d.districtEn.toLowerCase().includes(searchLow) ||
          d.divisionBn.toLowerCase().includes(searchLow) ||
          d.topProduct.toLowerCase().includes(searchLow) ||
          d.thanas.some((t) => t.thanaBn.toLowerCase().includes(searchLow))
      );
    }
    list.sort((a, b) => {
      if (sortBy === 'revenue') return b.revenue - a.revenue || b.orderCount - a.orderCount;
      if (sortBy === 'wholesale') {
        return b.wholesaleOrders - a.wholesaleOrders || b.wholesaleSharePct - a.wholesaleSharePct;
      }
      return b.orderCount - a.orderCount || b.revenue - a.revenue;
    });
    return list;
  }, [analytics.districts, searchLow, sortBy]);

  const rankedThanas = useMemo<GeoThanaStats[]>(() => {
    let list = analytics.thanas.filter((t) => !t.thanaBn.includes('অনির্দিষ্ট'));
    if (searchLow) {
      list = list.filter(
        (t) =>
          t.thanaBn.toLowerCase().includes(searchLow) ||
          t.districtBn.toLowerCase().includes(searchLow) ||
          t.topProduct.toLowerCase().includes(searchLow)
      );
    }
    list.sort((a, b) => {
      if (sortBy === 'revenue') return b.revenue - a.revenue || b.orderCount - a.orderCount;
      if (sortBy === 'wholesale') {
        return b.wholesaleOrders - a.wholesaleOrders || b.wholesaleSharePct - a.wholesaleSharePct;
      }
      return b.orderCount - a.orderCount || b.revenue - a.revenue;
    });
    return list;
  }, [analytics.thanas, searchLow, sortBy]);

  const filteredProductMatrix = useMemo(() => {
    if (!searchLow) return analytics.productMatrix;
    return analytics.productMatrix.filter(
      (p) =>
        p.productName.toLowerCase().includes(searchLow) ||
        p.topDistrict?.label.toLowerCase().includes(searchLow) ||
        p.topThana?.label.toLowerCase().includes(searchLow) ||
        p.topWholesaleDistrict?.label.toLowerCase().includes(searchLow)
    );
  }, [analytics.productMatrix, searchLow]);

  const maxDistrictMetric = useMemo(() => {
    if (sortedDistricts.length === 0) return 1;
    if (sortBy === 'revenue') return Math.max(1, ...sortedDistricts.map((d) => d.revenue));
    if (sortBy === 'wholesale') return Math.max(1, ...sortedDistricts.map((d) => d.wholesaleOrders));
    return Math.max(1, ...sortedDistricts.map((d) => d.orderCount));
  }, [sortedDistricts, sortBy]);

  const maxThanaMetric = useMemo(() => {
    const top = rankedThanas.slice(0, 8);
    if (top.length === 0) return 1;
    if (sortBy === 'revenue') return Math.max(1, ...top.map((t) => t.revenue));
    if (sortBy === 'wholesale') return Math.max(1, ...top.map((t) => t.wholesaleOrders));
    return Math.max(1, ...top.map((t) => t.orderCount));
  }, [rankedThanas, sortBy]);

  const maxDivisionCount = useMemo(
    () => Math.max(1, ...analytics.divisions.map((d) => d.orderCount)),
    [analytics.divisions]
  );

  async function handleCopyTargeting() {
    const text = buildAudienceTargetingCopyText(analytics, {
      mode: effectiveChannel,
      productFilter: productFilter || undefined,
      dateLabel,
    });
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  function handleExportCsv() {
    const header = [
      'বিভাগ',
      'জেলা',
      'District (EN)',
      'থানা / এলাকা',
      'মোট অর্ডার',
      'অর্ডার রেশিও (%)',
      'রিটেল অর্ডার',
      'পাইকার অর্ডার',
      'পাইকার রেশিও (%)',
      'বিক্রি (৳)',
      'শীর্ষ পণ্য',
    ]
      .map(csvCell)
      .join(',');

    const rows: string[] = [];
    for (const d of sortedDistricts) {
      if (d.thanas.length === 0) {
        rows.push(
          [
            d.divisionBn,
            d.districtBn,
            d.districtEn,
            '—',
            d.orderCount,
            d.sharePct,
            d.retailOrders,
            d.wholesaleOrders,
            d.wholesaleSharePct,
            d.revenue,
            d.topProduct,
          ]
            .map(csvCell)
            .join(',')
        );
      } else {
        for (const t of d.thanas) {
          rows.push(
            [
              d.divisionBn,
              d.districtBn,
              d.districtEn,
              t.thanaBn,
              t.orderCount,
              t.sharePct,
              t.retailOrders,
              t.wholesaleOrders,
              t.wholesaleSharePct,
              t.revenue,
              t.topProduct,
            ]
              .map(csvCell)
              .join(',')
          );
        }
      }
    }

    const csv = '\uFEFF' + [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audience-geo-ratio-${effectiveChannel}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // Empty state
  if (baseAnalytics.activeOrders === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
        <MapPin className="h-8 w-8 text-slate-300 mx-auto" />
        <p className="mt-3 text-sm font-medium text-slate-800">
          নির্বাচিত সময়সীমায় বিশ্লেষণের মতো অর্ডার নেই
        </p>
        <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
          অর্ডার এলেই ঠিকানা থেকে জেলা ও থানা স্বয়ংক্রিয়ভাবে শনাক্ত হয়ে রিটেল, পাইকার ও পণ্যভিত্তিক রেশিও এখানে দেখা যাবে।
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Executive 4-column summary strip (full-width, single-elevation hairline dividers) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200/80 border border-slate-200 rounded-xl overflow-hidden">
        <div className="bg-white p-4 sm:p-5">
          <p className="text-xs text-slate-500">শীর্ষ জেলা</p>
          <p className="mt-1 text-lg sm:text-xl font-semibold text-slate-900 truncate">
            {analytics.topDistrict ? analytics.topDistrict.districtBn : '—'}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {analytics.topDistrict
              ? `${analytics.topDistrict.orderCount}টি অর্ডার · ${analytics.topDistrict.sharePct}%`
              : 'তথ্য নেই'}
          </p>
        </div>

        <div className="bg-white p-4 sm:p-5">
          <p className="text-xs text-slate-500">শীর্ষ থানা / এলাকা</p>
          <p className="mt-1 text-lg sm:text-xl font-semibold text-slate-900 truncate">
            {analytics.topThana ? analytics.topThana.thanaBn : '—'}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums truncate">
            {analytics.topThana
              ? `${analytics.topThana.districtBn} · ${analytics.topThana.sharePct}%`
              : 'তথ্য নেই'}
          </p>
        </div>

        <div className="bg-white p-4 sm:p-5">
          <p className="text-xs text-slate-500">পাইকারির শীর্ষ জেলা</p>
          <p className="mt-1 text-lg sm:text-xl font-semibold text-slate-900 truncate">
            {baseAnalytics.topWholesaleDistrict
              ? baseAnalytics.topWholesaleDistrict.districtBn
              : '—'}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {baseAnalytics.topWholesaleDistrict
              ? `${baseAnalytics.topWholesaleDistrict.wholesaleOrders}টি পাইকার · ${baseAnalytics.wholesaleSharePct}% মোট`
              : 'পাইকারি অর্ডার নেই'}
          </p>
        </div>

        <div className="bg-white p-4 sm:p-5">
          <p className="text-xs text-slate-500">স্বয়ংক্রিয় শনাক্তকরণ</p>
          <p className="mt-1 text-lg sm:text-xl font-semibold text-teal-700 tabular-nums">
            {analytics.recognitionRatePct}%
          </p>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {analytics.uniqueDistricts} জেলা · {analytics.uniqueThanas} থানা
          </p>
        </div>
      </div>

      {/* Unified Workspace Container */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Toolbar: Sub-tabs + Channel Filter + Product Filter + Actions */}
        <div className="p-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Primary sub-tabs */}
            <div
              className="inline-flex items-center p-1 bg-slate-100 rounded-lg"
              role="tablist"
              aria-label="অডিয়েন্স বিশ্লেষণের ধরন"
            >
              <button
                type="button"
                role="tab"
                aria-selected={subTab === 'overview'}
                onClick={() => setSubTab('overview')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  subTab === 'overview'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                জেলা ও থানা
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={subTab === 'products'}
                onClick={() => setSubTab('products')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  subTab === 'products'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                পণ্য × এলাকা
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={subTab === 'wholesale'}
                onClick={() => setSubTab('wholesale')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  subTab === 'wholesale'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                পাইকার হাব ({baseAnalytics.wholesaleOrders})
              </button>
            </div>

            {/* Utility actions */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyTargeting}
                disabled={analytics.districts.length === 0}
                className="h-9 px-3 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'কপি হয়েছে' : 'টার্গেট লিস্ট কপি'}
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={sortedDistricts.length === 0}
                className="h-9 px-3 bg-white hover:bg-slate-50 border border-slate-200 disabled:opacity-50 text-slate-700 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                CSV
              </button>
            </div>
          </div>

          {/* Filter row */}
          <div className="flex flex-wrap items-center gap-2.5">
            {subTab !== 'wholesale' && (
              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg">
                {(
                  [
                    { key: 'all', label: `সব (${baseAnalytics.activeOrders})` },
                    { key: 'retail', label: `রিটেল (${baseAnalytics.retailOrders})` },
                    { key: 'wholesale', label: `পাইকার (${baseAnalytics.wholesaleOrders})` },
                  ] as Array<{ key: GeoChannelFilter; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setChannelFilter(opt.key)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors tabular-nums ${
                      channelFilter === opt.key
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <select
              value={productFilter}
              onChange={(e) => setProductFilter(e.target.value)}
              aria-label="পণ্য অনুযায়ী ফিল্টার"
              className="h-8 px-2.5 border border-slate-200 rounded-lg text-xs bg-white text-slate-800 max-w-[220px]"
            >
              <option value="">সব পণ্য</option>
              {baseAnalytics.productNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>

            {subTab !== 'products' && (
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                aria-label="সাজানোর ক্রম"
                className="h-8 px-2.5 border border-slate-200 rounded-lg text-xs bg-white text-slate-800"
              >
                <option value="orders">ক্রম: অর্ডার সংখ্যা</option>
                <option value="revenue">ক্রম: বিক্রি (৳)</option>
                <option value="wholesale">ক্রম: পাইকারি অর্ডার</option>
              </select>
            )}

            <div className="relative flex-1 min-w-[170px] max-w-xs ml-auto">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="জেলা, থানা বা পণ্য খুঁজুন..."
                className="w-full h-8 pl-8 pr-3 border border-slate-200 rounded-lg text-xs bg-slate-50/70 focus:bg-white text-slate-900 placeholder:text-slate-400"
              />
            </div>
          </div>
        </div>

        {/* ===================== SUB-TAB 1: DISTRICT & THANA OVERVIEW ===================== */}
        {subTab === 'overview' && (
          <div className="divide-y divide-slate-200">
            {/* 8-Division stacked ratio overview */}
            {analytics.divisions.length > 0 && (
              <div className="p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      বিভাগভিত্তিক অর্ডার রেশিও
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      কোন বিভাগে রিটেল এবং পাইকার অর্ডারের অনুপাত কেমন
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-teal-600" aria-hidden="true" />
                      রিটেল
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-amber-500" aria-hidden="true" />
                      পাইকার
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-3">
                  {analytics.divisions.map((div) => {
                    const totalW = Math.max(4, Math.round((div.orderCount / maxDivisionCount) * 100));
                    const wsRatio =
                      div.orderCount > 0 ? Math.round((div.wholesaleOrders / div.orderCount) * 100) : 0;
                    return (
                      <div key={div.divisionId} className="space-y-1">
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="font-medium text-slate-800 truncate">
                            {div.divisionBn}
                          </span>
                          <span className="text-slate-500 tabular-nums shrink-0">
                            {div.orderCount}টি · {div.sharePct}%
                          </span>
                        </div>
                        <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full flex rounded-full overflow-hidden"
                            style={{ width: `${totalW}%` }}
                          >
                            {div.retailOrders > 0 && (
                              <div
                                className="h-full bg-teal-600"
                                style={{ width: `${100 - wsRatio}%` }}
                              />
                            )}
                            {div.wholesaleOrders > 0 && (
                              <div
                                className="h-full bg-amber-500"
                                style={{ width: `${wsRatio}%` }}
                              />
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 2-Column Balanced Split: Top Districts & Top Thanas */}
            <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 items-stretch">
              {/* Top Districts */}
              <div className="p-4 sm:p-5">
                <div className="flex items-baseline justify-between gap-2 mb-3">
                  <h3 className="text-sm font-semibold text-slate-900">শীর্ষ জেলা</h3>
                  <span className="text-xs text-slate-500 tabular-nums">
                    শীর্ষ {Math.min(8, sortedDistricts.length)} / {sortedDistricts.length}
                  </span>
                </div>
                {sortedDistricts.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-400">
                    ফিল্টারের সাথে মিলে যাওয়া কোনো জেলা পাওয়া যায়নি।
                  </p>
                ) : (
                  <div className="space-y-3">
                    {sortedDistricts.slice(0, 8).map((d, idx) => {
                      const val =
                        sortBy === 'revenue'
                          ? d.revenue
                          : sortBy === 'wholesale'
                            ? d.wholesaleOrders
                            : d.orderCount;
                      const barPct = Math.max(4, Math.round((val / maxDistrictMetric) * 100));
                      const wsPct = d.orderCount > 0 ? Math.round((d.wholesaleOrders / d.orderCount) * 100) : 0;
                      return (
                        <button
                          key={d.districtId}
                          type="button"
                          onClick={() =>
                            setExpandedDistrictId((prev) =>
                              prev === d.districtId ? null : d.districtId
                            )
                          }
                          className="w-full text-left group cursor-pointer"
                        >
                          <div className="flex items-baseline justify-between gap-2 text-xs">
                            <span className="font-medium text-slate-900 group-hover:text-teal-700 truncate transition-colors">
                              <span className="text-slate-400 tabular-nums mr-1.5">
                                {idx + 1}.
                              </span>
                              {d.districtBn}
                              <span className="text-slate-400 font-normal ml-1.5">
                                · {d.topProduct}
                              </span>
                            </span>
                            <span className="tabular-nums text-slate-700 shrink-0 font-medium">
                              {sortBy === 'revenue'
                                ? `${fmtMoney(d.revenue)} · ${d.revenueSharePct}%`
                                : `${d.orderCount}টি · ${d.sharePct}%`}
                            </span>
                          </div>
                          <div className="mt-1.5 h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full flex rounded-full overflow-hidden"
                              style={{ width: `${barPct}%` }}
                            >
                              {d.retailOrders > 0 && (
                                <div
                                  className="h-full bg-teal-600"
                                  style={{ width: `${100 - wsPct}%` }}
                                />
                              )}
                              {d.wholesaleOrders > 0 && (
                                <div
                                  className="h-full bg-amber-500"
                                  style={{ width: `${wsPct}%` }}
                                />
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Top Thanas */}
              <div className="p-4 sm:p-5">
                <div className="flex items-baseline justify-between gap-2 mb-3">
                  <h3 className="text-sm font-semibold text-slate-900">শীর্ষ থানা ও এলাকা</h3>
                  <span className="text-xs text-slate-500 tabular-nums">
                    শীর্ষ {Math.min(8, rankedThanas.length)} / {rankedThanas.length}
                  </span>
                </div>
                {rankedThanas.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-400">
                    থানা বা এলাকার নামসহ ঠিকানা এলে এখানে রেশিও দেখা যাবে।
                  </p>
                ) : (
                  <div className="space-y-3">
                    {rankedThanas.slice(0, 8).map((t, idx) => {
                      const val =
                        sortBy === 'revenue'
                          ? t.revenue
                          : sortBy === 'wholesale'
                            ? t.wholesaleOrders
                            : t.orderCount;
                      const barPct = Math.max(4, Math.round((val / maxThanaMetric) * 100));
                      const wsPct = t.orderCount > 0 ? Math.round((t.wholesaleOrders / t.orderCount) * 100) : 0;
                      return (
                        <div key={t.key} className="space-y-1.5">
                          <div className="flex items-baseline justify-between gap-2 text-xs">
                            <span className="font-medium text-slate-900 truncate">
                              <span className="text-slate-400 tabular-nums mr-1.5">
                                {idx + 1}.
                              </span>
                              {t.thanaBn}
                              <span className="text-slate-400 font-normal ml-1.5">
                                · {t.districtBn}
                              </span>
                            </span>
                            <span className="tabular-nums text-slate-700 shrink-0 font-medium">
                              {sortBy === 'revenue'
                                ? `${fmtMoney(t.revenue)} · ${t.revenueSharePct}%`
                                : `${t.orderCount}টি · ${t.sharePct}%`}
                            </span>
                          </div>
                          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full flex rounded-full overflow-hidden"
                              style={{ width: `${barPct}%` }}
                            >
                              {t.retailOrders > 0 && (
                                <div
                                  className="h-full bg-slate-700"
                                  style={{ width: `${100 - wsPct}%` }}
                                />
                              )}
                              {t.wholesaleOrders > 0 && (
                                <div
                                  className="h-full bg-amber-500"
                                  style={{ width: `${wsPct}%` }}
                                />
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Full Expandable District -> Thana & Top Product Ratio Table */}
            <div className="overflow-x-auto">
              <div className="px-4 sm:px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-800">
                  সব জেলার বিস্তারিত তালিকা (থানা ও পণ্য দেখতে যেকোনো সারিতে ক্লিক করুন)
                </h3>
                <span className="text-xs text-slate-500 tabular-nums">
                  {sortedDistricts.length}টি জেলা
                </span>
              </div>
              {sortedDistricts.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  কোনো জেলা পাওয়া যায়নি।
                </div>
              ) : (
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-4">জেলা ও বিভাগ</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">অর্ডার (রেশিও)</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">রিটেল / পাইকার</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">সবচেয়ে বেশি নেওয়া পণ্য</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">সফল ডেলিভারি</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">বিক্রি</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {sortedDistricts.map((d) => {
                      const isExpanded = expandedDistrictId === d.districtId;
                      return (
                        <Fragment key={d.districtId}>
                          <tr
                            onClick={() =>
                              setExpandedDistrictId(isExpanded ? null : d.districtId)
                            }
                            className="hover:bg-slate-50 cursor-pointer transition-colors"
                          >
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-1.5">
                                {isExpanded ? (
                                  <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                )}
                                <div className="min-w-0">
                                  <span className="font-medium text-slate-900">
                                    {d.districtBn}
                                  </span>
                                  <span className="ml-1.5 text-xs text-slate-400">
                                    · {d.divisionBn} · {d.thanas.length} এলাকা
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-3 text-right whitespace-nowrap">
                              <span className="font-semibold text-slate-900">{d.orderCount}</span>
                              <span className="text-xs text-slate-500 ml-1">({d.sharePct}%)</span>
                            </td>
                            <td className="py-3 px-3 text-right whitespace-nowrap text-xs">
                              <span className="text-teal-700 font-medium">{d.retailOrders}</span>
                              <span className="text-slate-300 mx-1">/</span>
                              <span
                                className={
                                  d.wholesaleOrders > 0
                                    ? 'text-amber-700 font-semibold'
                                    : 'text-slate-400'
                                }
                              >
                                {d.wholesaleOrders}
                              </span>
                              {d.wholesaleOrders > 0 && (
                                <span className="text-slate-400 ml-1">
                                  ({d.wholesaleSharePct}%)
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-slate-700 max-w-[200px] truncate">
                              {d.topProduct}
                            </td>
                            <td className="py-3 px-3 text-right text-slate-600 whitespace-nowrap">
                              {d.deliveredCount + d.cancelledCount > 0
                                ? `${d.deliveryRatePct}%`
                                : '—'}
                            </td>
                            <td className="py-3 px-4 text-right font-semibold text-slate-900 whitespace-nowrap">
                              {fmtMoney(d.revenue)}
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="bg-slate-50/70">
                              <td colSpan={6} className="px-4 sm:px-6 py-4">
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                                  {/* Thanas inside this district */}
                                  <div>
                                    <p className="text-xs font-semibold text-slate-800 mb-2">
                                      {d.districtBn}-এর থানা ও এলাকাভিত্তিক রেশিও
                                    </p>
                                    <div className="divide-y divide-slate-200/80 border-t border-slate-200/80">
                                      {d.thanas.map((t) => {
                                        const localShare =
                                          d.orderCount > 0
                                            ? Math.round((t.orderCount / d.orderCount) * 1000) / 10
                                            : 0;
                                        return (
                                          <div
                                            key={t.key}
                                            className="py-2 flex items-center justify-between gap-2 text-xs"
                                          >
                                            <div className="min-w-0">
                                              <span className="font-medium text-slate-900">
                                                {t.thanaBn}
                                              </span>
                                              <span className="text-slate-500 ml-1.5 truncate">
                                                · {t.topProduct}
                                              </span>
                                            </div>
                                            <div className="shrink-0 text-right tabular-nums">
                                              <span className="font-medium text-slate-800">
                                                {t.orderCount}টি ({localShare}%)
                                              </span>
                                              {t.wholesaleOrders > 0 && (
                                                <span className="ml-2 text-amber-700 font-medium">
                                                  পাইকার {t.wholesaleOrders}
                                                </span>
                                              )}
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>

                                  {/* Top products inside this district */}
                                  <div>
                                    <p className="text-xs font-semibold text-slate-800 mb-2">
                                      {d.districtBn}-এ সবচেয়ে জনপ্রিয় পণ্য
                                    </p>
                                    <div className="divide-y divide-slate-200/80 border-t border-slate-200/80">
                                      {d.topProducts.map((p) => (
                                        <div
                                          key={p.productName}
                                          className="py-2 flex items-center justify-between gap-2 text-xs"
                                        >
                                          <div className="min-w-0">
                                            <span className="font-medium text-slate-900 truncate block">
                                              {p.productName}
                                            </span>
                                          </div>
                                          <div className="shrink-0 text-right tabular-nums text-slate-600">
                                            <span className="font-medium text-slate-900">
                                              {p.orders}টি অর্ডার
                                            </span>
                                            <span className="mx-1.5 text-slate-300">·</span>
                                            <span>{p.sharePct}%</span>
                                            {p.wholesaleOrders > 0 && (
                                              <>
                                                <span className="mx-1.5 text-slate-300">·</span>
                                                <span className="text-amber-700 font-medium">
                                                  পাইকার {p.wholesaleOrders}
                                                </span>
                                              </>
                                            )}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* ===================== SUB-TAB 2: PRODUCT × GEOGRAPHY MATRIX ===================== */}
        {subTab === 'products' && (
          <div className="overflow-x-auto">
            {filteredProductMatrix.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                কোনো পণ্যের ভৌগোলিক তথ্য পাওয়া যায়নি।
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4">পণ্যের নাম</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">অর্ডার</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">শীর্ষ জেলা (রেশিও)</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">শীর্ষ থানা</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">পাইকারির শীর্ষ জেলা</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">রিটেল / পাইকার</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {filteredProductMatrix.map((pm) => {
                    const isOpen = expandedProduct === pm.productName;
                    return (
                      <Fragment key={pm.productName}>
                        <tr
                          onClick={() =>
                            setExpandedProduct(isOpen ? null : pm.productName)
                          }
                          className="hover:bg-slate-50 cursor-pointer transition-colors"
                        >
                          <td className="py-3 px-4 font-medium text-slate-900">
                            <div className="flex items-center gap-1.5">
                              {isOpen ? (
                                <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              )}
                              <span className="truncate max-w-[220px]">{pm.productName}</span>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap text-slate-700">
                            {pm.orderCount}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            {pm.topDistrict ? (
                              <span className="text-slate-900">
                                {pm.topDistrict.label}
                                <span className="text-xs text-slate-500 ml-1">
                                  ({pm.topDistrict.sharePct}%)
                                </span>
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            {pm.topThana ? (
                              <span className="text-slate-700">
                                {pm.topThana.label}
                                <span className="text-xs text-slate-400 ml-1">
                                  · {pm.topThana.subLabel}
                                </span>
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            {pm.topWholesaleDistrict ? (
                              <span className="text-amber-800 font-medium">
                                {pm.topWholesaleDistrict.label}
                                <span className="text-xs text-amber-700/80 font-normal ml-1">
                                  ({pm.topWholesaleDistrict.sharePct}%)
                                </span>
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap text-xs">
                            <span className="text-teal-700 font-medium">{pm.retailOrders}</span>
                            <span className="text-slate-300 mx-1">/</span>
                            <span
                              className={
                                pm.wholesaleOrders > 0
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-slate-400'
                              }
                            >
                              {pm.wholesaleOrders}
                            </span>
                          </td>
                        </tr>

                        {isOpen && (
                          <tr className="bg-slate-50/70">
                            <td colSpan={6} className="px-4 sm:px-6 py-4">
                              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                                <div>
                                  <p className="text-xs font-semibold text-slate-800 mb-2">
                                    কোন জেলায় কতটি ({pm.productName})
                                  </p>
                                  <div className="space-y-2">
                                    {pm.districts.slice(0, 8).map((d) => (
                                      <div key={d.label} className="space-y-1">
                                        <div className="flex justify-between text-xs">
                                          <span className="font-medium text-slate-800">
                                            {d.label}
                                            <span className="text-slate-400 font-normal ml-1">
                                              · {d.subLabel}
                                            </span>
                                          </span>
                                          <span className="tabular-nums text-slate-600">
                                            {d.orders}টি · {d.sharePct}%
                                            {d.wholesaleOrders > 0
                                              ? ` (পাইকার ${d.wholesaleOrders})`
                                              : ''}
                                          </span>
                                        </div>
                                        <div className="h-1.5 bg-slate-200/70 rounded-full overflow-hidden">
                                          <div
                                            className="h-full bg-teal-600 rounded-full"
                                            style={{ width: `${Math.max(4, d.sharePct)}%` }}
                                          />
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>

                                <div>
                                  <p className="text-xs font-semibold text-slate-800 mb-2">
                                    কোন থানায় সবচেয়ে বেশি ({pm.productName})
                                  </p>
                                  <div className="divide-y divide-slate-200/80 border-t border-slate-200/80">
                                    {pm.thanas.slice(0, 8).map((t) => (
                                      <div
                                        key={`${t.subLabel}-${t.label}`}
                                        className="py-1.5 flex items-center justify-between text-xs"
                                      >
                                        <span className="text-slate-800 font-medium">
                                          {t.label}
                                          <span className="text-slate-400 font-normal ml-1">
                                            · {t.subLabel}
                                          </span>
                                        </span>
                                        <span className="tabular-nums text-slate-600">
                                          {t.orders}টি · {t.sharePct}%
                                          {t.wholesaleOrders > 0
                                            ? ` · পাইকার ${t.wholesaleOrders}`
                                            : ''}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* ===================== SUB-TAB 3: WHOLESALE HUB ===================== */}
        {subTab === 'wholesale' && (
          <div className="p-4 sm:p-5">
            {analytics.activeOrders === 0 ? (
              <div className="py-12 text-center">
                <Store className="h-8 w-8 text-slate-300 mx-auto" />
                <p className="mt-3 text-sm font-medium text-slate-800">
                  এই সময়সীমায় কোনো পাইকার / হোলসেল অর্ডার পাওয়া যায়নি
                </p>
                <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
                  পয়েন্ট ডেলিভারি, ২০+ কেজি ওজন, ১৫+ পিস অথবা নোটে “পাইকারি / হোলসেল” থাকা অর্ডার স্বয়ংক্রিয়ভাবে এখানে আলাদা হয়ে যায়।
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                {/* Wholesale quick readout */}
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pb-4 border-b border-slate-100 text-xs text-slate-600">
                  <span>
                    মোট পাইকার অর্ডার:{' '}
                    <strong className="text-slate-900 tabular-nums">
                      {analytics.wholesaleOrders}টি
                    </strong>
                  </span>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span>
                    মোট পাইকার বিক্রি:{' '}
                    <strong className="text-slate-900 tabular-nums">
                      {fmtMoney(analytics.wholesaleRevenue)}
                    </strong>
                  </span>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span>
                    সব অর্ডারের মধ্যে অংশ:{' '}
                    <strong className="text-amber-700 tabular-nums">
                      {baseAnalytics.wholesaleSharePct}%
                    </strong>
                  </span>
                </div>

                {/* 2-col: Wholesale Districts & Wholesale Thanas */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 mb-3">
                      পাইকার অর্ডারের শীর্ষ জেলা
                    </h3>
                    <div className="divide-y divide-slate-100 border-t border-slate-200">
                      {sortedDistricts.slice(0, 12).map((d, idx) => (
                        <div key={d.districtId} className="py-2.5 space-y-1.5">
                          <div className="flex items-baseline justify-between gap-2 text-xs">
                            <span className="font-medium text-slate-900 truncate">
                              <span className="text-slate-400 tabular-nums mr-1.5">
                                {idx + 1}.
                              </span>
                              {d.districtBn}
                              <span className="text-slate-400 font-normal ml-1.5">
                                · {d.topWholesaleProduct}
                              </span>
                            </span>
                            <span className="tabular-nums text-slate-700 font-medium shrink-0">
                              {d.wholesaleOrders}টি · {d.sharePct}% · {fmtMoney(d.wholesaleRevenue)}
                            </span>
                          </div>
                          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-amber-500 rounded-full"
                              style={{ width: `${Math.max(4, d.sharePct)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 mb-3">
                      পাইকার অর্ডারের শীর্ষ থানা ও এলাকা
                    </h3>
                    <div className="divide-y divide-slate-100 border-t border-slate-200">
                      {rankedThanas.slice(0, 12).map((t, idx) => (
                        <div
                          key={t.key}
                          className="py-2.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900 truncate">
                              <span className="text-slate-400 tabular-nums mr-1.5">
                                {idx + 1}.
                              </span>
                              {t.thanaBn}
                              <span className="text-slate-400 font-normal ml-1.5">
                                · {t.districtBn}
                              </span>
                            </p>
                            <p className="text-slate-500 truncate mt-0.5 pl-4">
                              {t.topProduct}
                            </p>
                          </div>
                          <div className="text-right tabular-nums shrink-0">
                            <p className="font-semibold text-amber-800">
                              {t.wholesaleOrders}টি ({t.sharePct}%)
                            </p>
                            <p className="text-slate-500">{fmtMoney(t.wholesaleRevenue)}</p>
                          </div>
                        </div>
                      ))}
                      {rankedThanas.length === 0 && (
                        <p className="py-6 text-xs text-slate-400 text-center">
                          নির্দিষ্ট থানার নামসহ পাইকার অর্ডার এলে এখানে দেখা যাবে।
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Transparent unmatched address notice (only when present) */}
        {analytics.unknownOrders > 0 && (
          <div className="border-t border-slate-200 bg-slate-50/60 px-4 sm:px-5 py-3">
            <button
              type="button"
              onClick={() => setShowUnmatched((v) => !v)}
              className="w-full flex items-center justify-between gap-2 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <span>
                ঠিকানা থেকে জেলা শনাক্ত হয়নি: <strong className="tabular-nums">{analytics.unknownOrders}টি</strong> অর্ডার
              </span>
              <span className="font-medium text-teal-700 shrink-0">
                {showUnmatched ? 'লুকান' : 'দেখুন'}
              </span>
            </button>
            {showUnmatched && (
              <div className="mt-3 divide-y divide-slate-200/80 border-t border-slate-200/80">
                {analytics.unmatchedSamples.map((s) => (
                  <div
                    key={s.orderId}
                    className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-slate-900 tabular-nums">
                        {s.orderCode}
                      </span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="text-slate-700">{s.customerName}</span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="text-slate-500">{s.address}</span>
                    </div>
                    <span className="text-slate-500 tabular-nums shrink-0">
                      {s.channel === 'wholesale' ? 'পাইকার' : 'রিটেল'} · {fmtMoney(s.totalAmount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
