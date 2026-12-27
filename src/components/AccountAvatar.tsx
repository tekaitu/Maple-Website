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
  customStatusColorHex?: string | null;
  customStatusLabel?: string | null;
  muteNotifications?: boolean;
}

const VALID_HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function AccountAvatar({
  account,
  sizeClassName = 'h-9 w-9',
  roundedClassName = 'rounded-xl',
  textSizeClassName = 'text-sm',
  className = '',
  showOnlineDot = false,
  statusOverride,
  customStatusColorHex,
  customStatusLabel,
  muteNotifications = false,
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
  const isDnd = effectiveStatus === 'dnd' || Boolean(muteNotifications);
  const validCustomColor =
    customStatusColorHex && VALID_HEX_COLOR_RE.test(customStatusColorHex.trim())
      ? customStatusColorHex.trim().toUpperCase()
      : null;
  const dotTitle = customStatusLabel?.trim()
    ? `${customStatusLabel.trim()}${isDnd ? ' · Do not disturb' : ''}`
    : `Status: ${statusMeta.label}`;

  const statusDot = showOnlineDot ? (
    <span
      title={dotTitle}
      aria-label={dotTitle}
      data-presence-status={effectiveStatus}
      style={validCustomColor && effectiveStatus !== 'dnd' ? {backgroundColor: validCustomColor} : undefined}
      className={`pointer-events-none absolute -right-0.5 -bottom-0.5 flex h-3 w-3 items-center justify-center rounded-full ring-2 ring-[#FFF8F4] transition-colors dark:ring-[#141416] ${
        effectiveStatus === 'dnd'
          ? 'bg-red-500'
          : validCustomColor
            ? ''
            : statusMeta.dotClass
      }`}
    >
      {isDnd && (
        <span
          aria-hidden="true"
          className="h-[2px] w-[6px] rounded-full bg-white"
        />
      )}
    </span>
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
