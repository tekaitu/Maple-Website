import {Archive, Sparkles} from 'lucide-react';
import type {CosmeticAnimationMetadataDto} from '../../../shared/bbmodel';
import {isCapeCategory} from '../../../shared/cape';
import {CapePreview} from '../CapePreview';
import {AnimatedCapeCardPreview} from '../store/AnimatedCapeCardPreview';

export interface DashboardCosmeticThumbProps {
  cosmeticId: string;
  slug?: string | null;
  name: string;
  kind: string;
  textureUrl?: string | null;
  isAnimated?: boolean;
  animationSpriteUrl?: string | null;
  animationMetadata?: CosmeticAnimationMetadataDto | null;
  thumbnailUrl?: string | null;
  previewImageUrl?: string | null;
  /** 'card' renders a crisp 3D-tilted animated cape preview; 'mini' renders a compact animated back face. */
  variant?: 'card' | 'mini';
  className?: string;
}

/**
 * Safe cosmetic thumbnail renderer for Dashboard views (Overview, Cosmetics, Listings, Outfits).
 * Capes ALWAYS render animated from their back face — NEVER as a raw sprite sheet <img>.
 */
export function DashboardCosmeticThumb({
  cosmeticId,
  slug,
  name,
  kind,
  textureUrl,
  isAnimated,
  animationSpriteUrl,
  animationMetadata,
  thumbnailUrl,
  previewImageUrl,
  variant = 'card',
  className = '',
}: DashboardCosmeticThumbProps) {
  const isCape = isCapeCategory(kind);
  const effectiveSpriteSrc = animationSpriteUrl || textureUrl || '';
  const hasCapeSource = Boolean(effectiveSpriteSrc || thumbnailUrl || previewImageUrl);

  if (isCape && hasCapeSource) {
    if (variant === 'mini') {
      return (
        <CapePreview
          src={effectiveSpriteSrc || thumbnailUrl || previewImageUrl || ''}
          fallbackSrcs={[textureUrl, thumbnailUrl, previewImageUrl]}
          alt={name}
          animationMetadata={animationMetadata ?? null}
          face="back"
          allowSheet={false}
          playing={true}
          showTransparencyGrid={false}
          showDiagnostics={false}
          className={`h-full w-full bg-transparent ${className}`}
          canvasClassName="h-full w-full object-contain [image-rendering:pixelated]"
        />
      );
    }

    return (
      <AnimatedCapeCardPreview
        id={cosmeticId}
        slug={slug || cosmeticId}
        name={name}
        isAnimated={isAnimated || Boolean(animationMetadata && animationMetadata.frameCount > 1)}
        textureUrl={textureUrl}
        animationSpriteUrl={animationSpriteUrl}
        thumbnailUrl={thumbnailUrl}
        previewImageUrl={previewImageUrl}
        animationMetadata={animationMetadata ?? null}
      />
    );
  }

  const nonCapeImg = thumbnailUrl || previewImageUrl || textureUrl;
  if (nonCapeImg) {
    return (
      <img
        src={nonCapeImg}
        alt={name}
        loading="lazy"
        decoding="async"
        className={
          variant === 'mini'
            ? `h-full w-full object-contain p-0.5 ${className}`
            : `max-h-full max-w-full object-contain drop-shadow-sm transition-transform duration-200 group-hover:scale-105 ${className}`
        }
      />
    );
  }

  if (variant === 'mini') {
    return <Sparkles className="h-4 w-4 text-[#E25303]/60" aria-hidden="true" />;
  }
  return (
    <Archive
      className="h-10 w-10 text-[#E25303]/40 dark:text-[#F09A5A]/40"
      aria-hidden="true"
    />
  );
}
