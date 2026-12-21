import {Box, Sparkles} from 'lucide-react';
import {useEffect, useState} from 'react';

interface StoreProductImageProps {
  src: string;
  alt: string;
  pixelated?: boolean;
  className?: string;
  fallbackIcon?: 'box' | 'sparkles';
  fallbackLabel?: string;
}

export function StoreProductImage({
  src,
  alt,
  pixelated = false,
  className = '',
  fallbackIcon = 'sparkles',
  fallbackLabel,
}: StoreProductImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className="flex h-full min-h-[120px] w-full flex-col items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-[radial-gradient(ellipse_at_center,#28201D_0%,#16161B_72%)] px-4 text-center"
      >
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[#1D1B20] text-[#E25303]">
          {fallbackIcon === 'box' ? (
            <Box className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          )}
        </div>
        <span className="max-w-[180px] truncate text-xs font-medium text-[#A5A09B]">
          {fallbackLabel || 'Preview unavailable'}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${pixelated ? '[image-rendering:pixelated]' : ''} ${className}`}
    />
  );
}
