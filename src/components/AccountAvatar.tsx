import {useEffect, useState} from 'react';
import {User} from 'lucide-react';
import {resolveAccountAvatar} from '../lib/avatar';
import type {MapleAccount} from '../types/platform';

interface AccountAvatarProps {
  account: Pick<MapleAccount, 'email' | 'handle' | 'linkedMinecraft' | 'linkedDiscord'> | null;
  sizeClassName?: string;
  roundedClassName?: string;
  textSizeClassName?: string;
  className?: string;
  showOnlineDot?: boolean;
}

export function AccountAvatar({
  account,
  sizeClassName = 'h-9 w-9',
  roundedClassName = 'rounded-xl',
  textSizeClassName = 'text-sm',
  className = '',
  showOnlineDot = false,
}: AccountAvatarProps) {
  const resolved = resolveAccountAvatar(account);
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

  if (activeSrc) {
    return (
      <span
        className={`relative inline-flex shrink-0 overflow-hidden ${sizeClassName} ${roundedClassName} ${className}`}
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
        {showOnlineDot && (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-1 ring-white dark:ring-[#190802]"
          />
        )}
      </span>
    );
  }

  return (
    <span
      title={resolved.alt}
      aria-label={resolved.alt}
      className={`relative inline-flex shrink-0 items-center justify-center bg-gradient-to-br from-[#E25303] to-[#F59E0B] font-display font-extrabold text-white shadow-xs select-none ${sizeClassName} ${roundedClassName} ${textSizeClassName} ${className}`}
    >
      <span>{resolved.initial}</span>
      {showOnlineDot && (
        <span
          aria-hidden="true"
          className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-1 ring-white dark:ring-[#190802]"
        />
      )}
    </span>
  );
}
