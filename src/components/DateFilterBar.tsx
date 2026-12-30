import { Calendar } from 'lucide-react';
import {
  DATE_FILTER_PRESETS,
  type DateFilterPreset,
  type DateFilterState,
} from '../utils/dateFilter';
import { formatNumberBn } from '../utils/productPricing';

interface DateFilterBarProps {
  value: DateFilterState;
  onChange: (next: DateFilterState) => void;
  matchCount?: number;
  countSuffix?: string;
  compact?: boolean;
}

export function DateFilterBar({
  value,
  onChange,
  matchCount,
  countSuffix = 'টি',
  compact = false,
}: DateFilterBarProps) {
  function selectPreset(preset: DateFilterPreset) {
    if (preset === 'custom') {
      onChange({
        preset,
        from: value.from || '',
        to: value.to || '',
      });
      return;
    }
    onChange({ preset, from: '', to: '' });
  }

  return (
    <div
      className={`flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50/80 ${
        compact ? 'px-2.5 py-2' : 'px-3 py-2.5'
      } sm:flex-row sm:flex-wrap sm:items-center sm:justify-between`}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 pr-1 text-[11px] font-semibold text-slate-600">
          <Calendar className="h-3.5 w-3.5 text-teal-700" />
          তারিখ:
        </span>
        {DATE_FILTER_PRESETS.map((opt) => {
          const active = value.preset === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              onClick={() => selectPreset(opt.key)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#0f766e] text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-600 hover:border-teal-300 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {value.preset === 'custom' && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <input
              type="date"
              value={value.from}
              onChange={(e) => onChange({ ...value, from: e.target.value })}
              className="h-7 rounded-lg border border-slate-300 bg-white px-2 text-[11px] text-slate-800 focus:border-teal-600 focus:outline-none"
            />
            <span className="text-slate-400">→</span>
            <input
              type="date"
              value={value.to}
              onChange={(e) => onChange({ ...value, to: e.target.value })}
              className="h-7 rounded-lg border border-slate-300 bg-white px-2 text-[11px] text-slate-800 focus:border-teal-600 focus:outline-none"
            />
          </div>
        )}
        {typeof matchCount === 'number' && (
          <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
            মোট {formatNumberBn(matchCount)} {countSuffix}
          </span>
        )}
      </div>
    </div>
  );
}
