export type DateFilterPreset =
  | 'all'
  | 'today'
  | 'yesterday'
  | '7d'
  | 'this_month'
  | 'last_month'
  | 'custom';

export interface DateFilterState {
  preset: DateFilterPreset;
  from: string;
  to: string;
}

export const DEFAULT_DATE_FILTER: DateFilterState = {
  preset: 'all',
  from: '',
  to: '',
};

export const DATE_FILTER_PRESETS: { key: DateFilterPreset; label: string }[] = [
  { key: 'all', label: 'সব' },
  { key: 'today', label: 'আজকে' },
  { key: 'yesterday', label: 'গতকাল' },
  { key: '7d', label: 'গত ৭ দিন' },
  { key: 'this_month', label: 'এই মাস' },
  { key: 'last_month', label: 'গত মাস' },
  { key: 'custom', label: 'তারিখ' },
];

export function toDhakaDateKey(input?: string | Date | null): string {
  if (!input) return '';
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    return input.trim();
  }
  const dt = typeof input === 'string' ? new Date(input) : input;
  if (!Number.isFinite(dt.getTime())) return '';
  return new Date(dt.getTime() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function addDaysUtc(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

export function resolveDateFilterRange(filter: DateFilterState): {
  from: string;
  to: string;
  label: string;
} {
  const today = toDhakaDateKey(new Date());
  switch (filter.preset) {
    case 'today':
      return { from: today, to: today, label: `আজকে (${today})` };
    case 'yesterday': {
      const y = addDaysUtc(today, -1);
      return { from: y, to: y, label: `গতকাল (${y})` };
    }
    case '7d': {
      const f = addDaysUtc(today, -6);
      return { from: f, to: today, label: `গত ৭ দিন (${f} → ${today})` };
    }
    case 'this_month': {
      const f = `${today.slice(0, 7)}-01`;
      return { from: f, to: today, label: `এই মাস (${today.slice(0, 7)})` };
    }
    case 'last_month': {
      const [y, m] = today.split('-').map(Number);
      const firstPrev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10);
      const lastPrev = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
      return { from: firstPrev, to: lastPrev, label: `গত মাস (${firstPrev.slice(0, 7)})` };
    }
    case 'custom': {
      const f = filter.from || '';
      const t = filter.to || '';
      if (!f && !t) return { from: '', to: '', label: 'সব তারিখ' };
      return { from: f, to: t, label: `${f || '...'} → ${t || '...'}` };
    }
    case 'all':
    default:
      return { from: '', to: '', label: 'সব তারিখ' };
  }
}

export function isDateInFilter(
  input: string | Date | null | undefined,
  filter: DateFilterState
): boolean {
  if (!filter || filter.preset === 'all') return true;
  const { from, to } = resolveDateFilterRange(filter);
  if (!from && !to) return true;
  const key = toDhakaDateKey(input);
  if (!key) return false;
  if (from && key < from) return false;
  if (to && key > to) return false;
  return true;
}
