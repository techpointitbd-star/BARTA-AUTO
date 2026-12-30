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
              <ol className="text-sm text-slate-600 space-y-2 list-decimal list-inside leading-relaxed">
                <li>Safari ব্রাউজারের নিচে <strong>Share</strong> বাটনে চাপুন।</li>
                <li>নিচে স্ক্রল করে <strong>Add to Home Screen</strong> নির্বাচন করুন।</li>
                <li><strong>Add</strong> চাপলেই ফোনে অ্যাপটি ইনস্টল হয়ে যাবে।</li>
              </ol>
            ) : (
              <ol className="text-sm text-slate-600 space-y-2 list-decimal list-inside leading-relaxed">
                <li>পাবলিশ করা লিংকটি ফোনের <strong>Chrome</strong> ব্রাউজারে খুলুন।</li>
                <li>উপরের ডানদিকের মেনু (⋮) থেকে <strong>Install app</strong> বা <strong>Add to Home screen</strong> চাপুন।</li>
                <li>হোম স্ক্রিনে আইকন চলে আসবে এবং সরাসরি অ্যাপ হিসেবে চলবে।</li>
              </ol>
            )}

            <p className="text-xs text-slate-500 leading-relaxed border-t border-slate-100 pt-3">
              মনে রাখবেন: এই ওয়েব অ্যাপ দিয়ে সব প্রোডাক্ট, লগ ও নিয়ম ফোন থেকেই নিয়ন্ত্রণ করতে
              পারবেন। সরাসরি WhatsApp/Messenger নোটিফিকেশন পড়ে অটো-রিপ্লাই দেওয়ার জন্য{' '}
              <strong>ফোন কানেক্ট</strong> ট্যাব থেকে আপনার APK বা AutoResponder এককালীন চালু করে
              নিন।
            </p>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full h-10 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg cursor-pointer"
            >
              বুঝেছি
            </button>
          </div>
        </div>
      )}
    </>
  );
}
