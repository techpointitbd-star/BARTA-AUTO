import { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  variant?: 'light' | 'dark';
}

export function PWAInstallButton({ compact = false, variant = 'light' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  async function handleClick() {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  }

  const buttonClass = compact
    ? 'h-9 px-3 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer'
    : variant === 'dark'
      ? 'w-full h-9 px-3 bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-slate-200 text-xs font-medium rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors'
      : 'w-full h-10 px-3 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors';

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={buttonClass}
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>ফোনে ইনস্টল করুন</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="bg-white border border-slate-200 rounded-xl w-full max-w-sm p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                {isIOS ? 'iPhone / iPad-এ ইনস্টল করুন' : 'ফোনে অ্যাপ হিসেবে ইনস্টল করুন'}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-sm text-slate-600 space-y-1.5 list-decimal list-inside">
                <li><strong>Share</strong> বাটনে চাপুন</li>
                <li><strong>Add to Home Screen</strong> সিলেক্ট করুন</li>
                <li><strong>Add</strong> চাপুন</li>
              </ol>
            ) : (
              <ol className="text-sm text-slate-600 space-y-1.5 list-decimal list-inside">
                <li>Chrome মেনু (⋮) খুলুন</li>
                <li><strong>Install app</strong> বা <strong>Add to Home screen</strong> চাপুন</li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full h-10 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg cursor-pointer"
            >
              বন্ধ করুন
            </button>
          </div>
        </div>
      )}
    </>
  );
}
