import {Box, Sparkles} from 'lucide-react';
import {useEffect, useState} from 'react';

interface StoreProductImageProps {
  src: string;
  alt: string;
  pixelated?: boolean;
  className?: string;
  fallbackIcon?: 'box' | 'sparkles';
}

export function StoreProductImage({
  src,
  alt,
  pixelated = false,
  className = '',
  fallbackIcon = 'sparkles',
}: StoreProductImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return fallbackIcon === 'box' ? (
      <Box className="h-8 w-8 text-[#8C8C94]" aria-hidden="true" />
    ) : (
      <Sparkles className="h-8 w-8 text-[#E25303]/70" aria-hidden="true" />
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
