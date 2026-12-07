import {usePlatform} from '../context/PlatformContext';

/**
 * Resolves live section/feature flags from capabilities.featureFlags.
 * Returns isVisible (defaults true until flags load or if flag not disabled)
 * and isBeta (true only when section/feature is active and marked Beta by admins).
 */
export function useSectionFlag(key: string): {isVisible: boolean; isBeta: boolean} {
  const {capabilities} = usePlatform();
  const entry = capabilities.featureFlags?.[key];
  if (!entry) {
    return {isVisible: true, isBeta: false};
  }
  return {
    isVisible: Boolean(entry.enabled),
    isBeta: Boolean(entry.enabled && entry.isBeta),
  };
}

interface SectionBetaTagProps {
  flagKey: string;
  label?: string;
  className?: string;
}

/**
 * Theme-matched Beta indicator rendered inline inside section/feature headers
 * whenever an administrator selects that section or feature as Beta.
 */
export function SectionBetaTag({flagKey, label = 'Beta', className = ''}: SectionBetaTagProps) {
  const {isBeta} = useSectionFlag(flagKey);
  if (!isBeta) return null;
  return (
    <span
      data-testid={`section-beta-tag-${flagKey}`}
      className={`inline-flex items-center rounded-md border border-[#E25303]/30 bg-[#FFF3EC] px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider text-[#C74602] uppercase dark:border-[#F09A5A]/35 dark:bg-[#2E1001] dark:text-[#F09A5A] ${className}`}
    >
      {label}
    </span>
  );
}
