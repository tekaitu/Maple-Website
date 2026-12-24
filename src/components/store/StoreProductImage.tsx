import {useEffect, useRef, useState} from 'react';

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
}: StoreProductImageProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setFailed(false);
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [src]);

  if (!src || failed) {
    return <div role="img" aria-label={alt} className="h-full w-full" />;
  }

  return (
    <img
      ref={imgRef}
      src={src}
      alt={alt}
      loading="eager"
      decoding="async"
      referrerPolicy="no-referrer"
      onLoad={() => setLoaded(true)}
      onError={() => setFailed(true)}
      className={`${pixelated ? '[image-rendering:pixelated]' : ''} transition-opacity duration-200 ${
        loaded ? 'opacity-100' : 'opacity-0'
      } ${className}`}
    />
  );
}

