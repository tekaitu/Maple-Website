import {Server} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {getServerMonogram, resolveServerLogo} from '../lib/serverLogo';

interface ServerLogoBadgeProps {
  serverName?: string | null;
  serverAddress?: string | null;
  logoUrl?: string | null;
  sizeClassName?: string;
  roundedClassName?: string;
  iconClassName?: string;
  className?: string;
}

/**
 * Displays a Minecraft server's logo (explicit partner logo URL or live server favicon)
 * with a crisp sharp border and automatic fallback to a Server icon / monogram if missing.
 */
export function ServerLogoBadge({
  serverName,
  serverAddress,
  logoUrl,
  sizeClassName = 'h-9 w-9',
  roundedClassName = 'rounded-lg',
  iconClassName = 'h-4 w-4',
  className = '',
}: ServerLogoBadgeProps) {
  const resolved = useMemo(
    () => resolveServerLogo({logoUrl, serverAddress, serverName}),
    [logoUrl, serverAddress, serverName],
  );
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  useEffect(() => {
    setFailedSrc(null);
  }, [resolved?.src]);

  const showImage = Boolean(resolved?.src && failedSrc !== resolved.src);
  const label = serverName?.trim() || serverAddress?.trim() || 'Minecraft Server';

  return (
    <span
      title={label}
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden border border-slate-900/12 bg-white/90 text-slate-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] dark:border-white/[0.14] dark:bg-[#1E1E24] dark:text-[#C4BDB6] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] ${sizeClassName} ${roundedClassName} ${className}`}
    >
      {showImage && resolved ? (
        <img
          src={resolved.src}
          alt={`${label} logo`}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(resolved.src)}
          className={`h-full w-full ${
            resolved.isPixelFavicon
              ? 'object-cover [image-rendering:pixelated]'
              : 'object-cover'
          }`}
        />
      ) : serverName || serverAddress ? (
        <span className="font-mono text-[10px] font-extrabold tracking-tight text-[#C74602] dark:text-[#F09A5A]">
          {getServerMonogram(serverName || serverAddress)}
        </span>
      ) : (
        <Server className={iconClassName} aria-hidden="true" />
      )}
    </span>
  );
}
