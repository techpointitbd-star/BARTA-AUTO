import type { ReactNode } from 'react';
import { CheckSquare, ChevronDown, ChevronUp, Loader2, X } from 'lucide-react';
import { useState } from 'react';
import { formatNumberBn } from '../utils/productPricing';

interface BulkActionDockProps {
  count: number;
  unitLabel?: string;
  busy?: boolean;
  totalFilteredCount?: number;
  allFilteredSelected?: boolean;
  onSelectAllFiltered?: () => void;
  onClear: () => void;
  /** Primary one-click actions always visible in the top/compact bar */
  quickActions?: ReactNode;
  /** Expanded control panel (supplier dropdown, price/cost/stock adjusters, etc.) */
  children?: ReactNode;
  defaultExpanded?: boolean;
}

/**
 * Shared floating glassmorphic command dock for multi-select bulk actions across
 * Costing, Inventory, Catalog, Wholesale, and Supplier Orders.
 * Mobile-first: sits cleanly above the bottom navigation dock with safe-area offset.
 */
export function BulkActionDock({
  count,
  unitLabel = 'টি',
  busy = false,
  totalFilteredCount,
  allFilteredSelected,
  onSelectAllFiltered,
  onClear,
  quickActions,
  children,
  defaultExpanded = true,
}: BulkActionDockProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  if (count <= 0) return null;

  return (
    <div
      role="region"
      aria-label="বাল্ক অ্যাকশন বার"
      className="fixed inset-x-2.5 sm:inset-x-4 lg:left-[268px] lg:right-6 bottom-[calc(env(safe-area-inset-bottom,0px)+4.65rem)] lg:bottom-5 z-40 pointer-events-none"
    >
      <div className="pointer-events-auto mx-auto max-w-5xl rounded-2xl border border-slate-700/80 bg-slate-950/94 text-white shadow-[0_20px_50px_rgba(2,6,23,0.45)] backdrop-blur-xl overflow-hidden">
        {/* Top slim command header */}
        <div className="px-3 py-2.5 sm:px-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex h-7 items-center gap-1.5 rounded-xl bg-teal-500/20 border border-teal-400/35 px-2.5 text-xs font-bold text-teal-200 tabular-nums shrink-0">
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-300" />
              ) : (
                <CheckSquare className="h-3.5 w-3.5 text-teal-300" />
              )}
              <span>
                {formatNumberBn(count)}
                {unitLabel} সিলেক্ট
              </span>
            </span>

            {onSelectAllFiltered &&
              typeof totalFilteredCount === 'number' &&
              totalFilteredCount > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onSelectAllFiltered}
                  className="h-7 px-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-medium text-slate-200 whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {allFilteredSelected
                    ? 'ফিল্টার আনসিলেক্ট'
                    : `সব ${formatNumberBn(totalFilteredCount)}`}
                </button>
              )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            {quickActions}

            {children && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-medium text-slate-200 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                aria-expanded={expanded}
              >
                <span className="hidden sm:inline">{expanded ? 'সংক্ষিপ্ত' : 'বিস্তারিত'}</span>
                {expanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronUp className="h-3.5 w-3.5" />
                )}
              </button>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={onClear}
              aria-label="সিলেকশন বাতিল করুন"
              title="সিলেকশন বাতিল"
              className="h-8 w-8 rounded-lg bg-white/10 hover:bg-rose-500/30 text-slate-300 hover:text-white inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Expandable action controls */}
        {children && expanded && (
          <div className="px-3 pb-3 pt-2 sm:px-4 border-t border-white/10 max-h-[42vh] overflow-y-auto">
            <div className="flex flex-wrap items-center gap-2">{children}</div>
          </div>
        )}
      </div>
    </div>
  );
}
