import {useState, type ReactNode} from 'react';
import {
  isLegacyForbiddenBadgeAssetUrl,
  OFFICIAL_MAPLE_ICON_ASSETS,
  resolveOfficialMapleIcon,
} from '../../shared/mapleIcons';

interface MaplePlusBadgeProps {
  className?: string;
  sizeClassName?: string;
}

/**
 * Official +Maple Gold emblem rendered from the supplied Maple+.png asset
 * without geometric cropping, color filters, or synthetic SVG replacements.
 */
export function MaplePlusBadge({
  className = '',
  sizeClassName = 'h-5 w-5',
}: MaplePlusBadgeProps) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center bg-transparent align-middle leading-none select-none ${sizeClassName} ${className}`}
    >
      <img
        src={OFFICIAL_MAPLE_ICON_ASSETS.maple_plus}
        alt="+Maple"
        title="+Maple Subscriber"
        className="block h-full w-full bg-transparent object-contain object-center select-none"
        draggable={false}
      />
    </span>
  );
}

interface MapleAccountIconProps {
  isMaplePlus?: boolean;
  primaryRoleId?: string | null;
  iconColorHex?: string | null;
  iconAssetPath?: string | null;
  source?: 'primary_role' | 'maple_plus' | 'default' | null;
  roleTitle?: string | null;
  /** Internal role labels must only be exposed inside authorized staff interfaces. */
  showRoleLabel?: boolean;
  className?: string;
  sizeClassName?: string;
  /** Kept only for backward prop compatibility; official PNG assets are never CSS-inverted. */
  invertRegular?: boolean;
}

/**
 * Mandatory, unequippable Official Maple Icon rendered strictly BEFORE a player's username.
 * Uses the exact user-supplied PNG variant matching Primary Role, +Maple (only if player), or Regular User.
 */
export function MapleAccountIcon({
  isMaplePlus = false,
  primaryRoleId,
  iconColorHex,
  iconAssetPath,
  source,
  roleTitle,
  showRoleLabel = false,
  className = '',
  sizeClassName = 'h-[18px] w-[18px]',
}: MapleAccountIconProps) {
  const resolved = resolveOfficialMapleIcon({
    primaryRoleId,
    colorHex: iconColorHex,
    isMaplePlus,
    source,
    iconAssetPath,
  });

  const displayLabel = roleTitle
    ? `${roleTitle}${resolved.source === 'maple_plus' ? ' (+Maple)' : ''}`
    : resolved.label;
  const title = showRoleLabel
    ? `${displayLabel} Maple Icon (${resolved.colorName})`
    : resolved.source === 'maple_plus'
      ? '+Maple Icon (Gold)'
      : `Maple Icon (${resolved.colorName})`;

  return (
    <span
      data-maple-icon-role={resolved.roleId}
      data-maple-icon-source={resolved.source}
      className={`inline-flex shrink-0 items-center justify-center bg-transparent align-middle leading-none select-none ${sizeClassName} ${className}`}
      title={title}
    >
      <img
        src={resolved.assetPath}
        alt={title}
        className="block h-full w-full bg-transparent object-contain object-center select-none"
        draggable={false}
      />
    </span>
  );
}

/**
 * Strictly cosmetic +Maple subscriber tag rendered AFTER a player username when active.
 */
export function MaplePlusGoldTag({
  className = '',
}: {
  className?: string;
}) {
  return (
    <span
      title="Maple+ Cosmetic Indicator"
      className={`inline-flex items-center rounded-md border border-[#EAB308]/45 bg-[#EAB308]/15 px-1.5 py-0.5 font-mono text-[10px] font-extrabold tracking-tight text-[#B45309] dark:text-[#FACC15] ${className}`}
    >
      +Maple
    </span>
  );
}

export interface EquippedBadgeVisual {
  id: string;
  name: string;
  iconAssetUrl?: string | null;
  previewImageUrl?: string | null;
  eventName?: string | null;
  associatedPartnerName?: string | null;
}

/**
 * Optional equipped Player Badge rendered strictly AFTER a player username.
 * Displays ONLY a real uploaded partner/event badge image — never Lucide icons, circles, or Maple Icons.
 */
export function EquippedBadgeEmblem({
  badge,
  sizeClassName = 'h-5 w-5',
  className = '',
  showNamePill = false,
}: {
  badge?: EquippedBadgeVisual | null;
  sizeClassName?: string;
  className?: string;
  showNamePill?: boolean;
}) {
  const [imageFailed, setImageFailed] = useState(false);

  if (!badge) return null;
  const rawUrl = (badge.iconAssetUrl ?? badge.previewImageUrl ?? '').trim();
  if (!rawUrl || imageFailed || isLegacyForbiddenBadgeAssetUrl(rawUrl)) {
    return null;
  }

  const contextLabel = badge.associatedPartnerName
    ? `${badge.name} · Partner: ${badge.associatedPartnerName}`
    : badge.eventName
      ? `${badge.name} · Event: ${badge.eventName}`
      : badge.name;

  if (showNamePill) {
    return (
      <span
        data-equipped-badge-id={badge.id}
        title={contextLabel}
        className={`inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-900/12 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-800 dark:border-white/15 dark:bg-[#202024] dark:text-[#E5E0DA] ${className}`}
      >
        <img
          src={rawUrl}
          alt={badge.name}
          onError={() => setImageFailed(true)}
          className={`block shrink-0 rounded-xs object-contain select-none ${sizeClassName}`}
          draggable={false}
        />
        <span>{badge.name}</span>
      </span>
    );
  }

  return (
    <span
      data-equipped-badge-id={badge.id}
      title={contextLabel}
      className={`inline-flex shrink-0 items-center justify-center select-none ${sizeClassName} ${className}`}
    >
      <img
        src={rawUrl}
        alt={badge.name}
        onError={() => setImageFailed(true)}
        className="block h-full w-full rounded-xs object-contain select-none"
        draggable={false}
      />
    </span>
  );
}

/**
 * Canonical Maple identity lockup across website & panel views:
 * [Official Maple Icon] [Username] [Optional +Maple] [Optional Equipped Badge]
 */
export function PlayerIdentityLockup({
  username,
  primaryRoleId,
  iconColorHex,
  iconAssetPath,
  iconSource,
  roleTitle,
  showRoleLabel = false,
  isMaplePlus = false,
  showMaplePlusTag = false,
  equippedBadge,
  iconSizeClassName = 'h-[18px] w-[18px]',
  badgeSizeClassName = 'h-5 w-5',
  usernameClassName = 'font-bold text-slate-950 dark:text-white',
  className = '',
  childrenAfterUsername,
}: {
  username: string;
  primaryRoleId?: string | null;
  iconColorHex?: string | null;
  iconAssetPath?: string | null;
  iconSource?: 'primary_role' | 'maple_plus' | 'default' | null;
  roleTitle?: string | null;
  showRoleLabel?: boolean;
  isMaplePlus?: boolean;
  showMaplePlusTag?: boolean;
  equippedBadge?: EquippedBadgeVisual | null;
  iconSizeClassName?: string;
  badgeSizeClassName?: string;
  usernameClassName?: string;
  className?: string;
  childrenAfterUsername?: ReactNode;
}) {
  return (
    <span className={`inline-flex min-w-0 flex-wrap items-center gap-1.5 ${className}`}>
      <MapleAccountIcon
        isMaplePlus={isMaplePlus}
        primaryRoleId={primaryRoleId}
        iconColorHex={iconColorHex}
        iconAssetPath={iconAssetPath}
        source={iconSource}
        roleTitle={roleTitle}
        showRoleLabel={showRoleLabel}
        sizeClassName={iconSizeClassName}
      />
      <span className={`truncate ${usernameClassName}`}>{username}</span>
      {showMaplePlusTag && isMaplePlus && <MaplePlusGoldTag />}
      {equippedBadge && (
        <EquippedBadgeEmblem badge={equippedBadge} sizeClassName={badgeSizeClassName} />
      )}
      {childrenAfterUsername}
    </span>
  );
}
