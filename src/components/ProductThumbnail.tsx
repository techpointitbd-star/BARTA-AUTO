import { useEffect, useState } from 'react';
import { Package } from 'lucide-react';

interface ProductThumbnailProps {
  src?: string;
  alt: string;
  className?: string;
}

export function ProductThumbnail({ src, alt, className = 'h-11 w-11' }: ProductThumbnailProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`${className} shrink-0 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400`}
        aria-label={alt}
      >
        <Package className="h-5 w-5" strokeWidth={1.75} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} shrink-0 rounded-lg object-cover border border-slate-200 bg-slate-100`}
    />
  );
}
