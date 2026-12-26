import {useEffect, useState} from 'react';
import {User} from 'lucide-react';
import {resolveAccountAvatar} from '../lib/avatar';
import {
  RESOLVED_PRESENCE_META,
  type ResolvedPresenceStatus,
  usePlayerPresence,
} from '../lib/presence';
import type {MapleAccount} from '../types/platform';

interface AccountAvatarProps {
  account: Pick<MapleAccount, 'email' | 'handle' | 'linkedMinecraft' | 'linkedDiscord'> | null;
  sizeClassName?: string;
  roundedClassName?: string;
  textSizeClassName?: string;
  className?: string;
  showOnlineDot?: boolean;
  statusOverride?: ResolvedPresenceStatus;
}

export function AccountAvatar({
  account,
  sizeClassName = 'h-9 w-9',
  roundedClassName = 'rounded-xl',
  textSizeClassName = 'text-sm',
  className = '',
  showOnlineDot = false,
  statusOverride,
}: AccountAvatarProps) {
  const resolved = resolveAccountAvatar(account);
  const {status: liveStatus} = usePlayerPresence(Boolean(account && showOnlineDot));
  const [stage, setStage] = useState<'primary' | 'discord-fallback' | 'initial'>('primary');

  useEffect(() => {
    setStage('primary');
  }, [resolved.src, resolved.fallbackDiscordSrc, resolved.kind]);

  if (!account || resolved.kind === 'guest') {
    return (
      <span
        className={`relative inline-flex shrink-0 items-center justify-center ${sizeClassName} ${roundedClassName} ${className}`}
      >
        <User className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }

  const activeSrc =
    stage === 'primary'
      ? resolved.src
      : stage === 'discord-fallback'
        ? resolved.fallbackDiscordSrc
        : null;

  const isPixelated = stage === 'primary' && resolved.kind === 'minecraft';
  const effectiveStatus = statusOverride ?? liveStatus;
  const statusMeta = RESOLVED_PRESENCE_META[effectiveStatus];

  const statusDot = showOnlineDot ? (
    <span
      title={`Status: ${statusMeta.label}`}
      aria-label={`Status: ${statusMeta.label}`}
      data-presence-status={effectiveStatus}
      className={`pointer-events-none absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[#FFF8F4] transition-colors dark:ring-[#141416] ${statusMeta.dotClass}`}
    />
  ) : null;

  if (activeSrc) {
    return (
      <span className={`relative inline-flex shrink-0 ${sizeClassName}`}>
        <span
          className={`inline-flex h-full w-full overflow-hidden ${roundedClassName} ${className}`}
        >
          <img
            src={activeSrc}
            alt={resolved.alt}
            referrerPolicy="no-referrer"
            onError={() => {
              if (stage === 'primary' && resolved.fallbackDiscordSrc) {
                setStage('discord-fallback');
              } else {
                setStage('initial');
              }
            }}
            className={`h-full w-full object-cover select-none ${
              isPixelated ? '[image-rendering:pixelated]' : ''
            }`}
            draggable={false}
          />
        </span>
        {statusDot}
      </span>
    );
  }

  return (
    <span className={`relative inline-flex shrink-0 ${sizeClassName}`}>
      <span
        title={resolved.alt}
        aria-label={resolved.alt}
        className={`inline-flex h-full w-full items-center justify-center bg-gradient-to-br from-[#E25303] to-[#F59E0B] font-display font-extrabold text-white shadow-xs select-none ${roundedClassName} ${textSizeClassName} ${className}`}
      >
        <span>{resolved.initial}</span>
      </span>
      {statusDot}
    </span>
  );
}
