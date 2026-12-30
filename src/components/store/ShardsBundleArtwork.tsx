import {useEffect, useState} from 'react';
import shardsPack1200Img from '../../assets/images/shards_pack_1200_1798294914110.jpg';
import shardsPack3000Img from '../../assets/images/shards_pack_3000_crystals_1798295284090.jpg';
import shardsPack6000Img from '../../assets/images/shards_pack_6000_1798294915626.jpg';
import shardsPack12000Img from '../../assets/images/shards_pack_12000_1798294914821.jpg';
import {MapleShardIcon} from '../MapleShardIcon';

interface BundleArtMeta {
  src: string;
  alt: string;
  imgClassName?: string;
}

const BUNDLE_ARTWORK: Record<string, BundleArtMeta> = {
  'bundle-1200': {
    src: shardsPack1200Img,
    alt: 'Single glowing amber Maple Shard crystal',
    imgClassName: 'scale-[1.08]',
  },
  'bundle-3000': {
    src: shardsPack3000Img,
    alt: 'Cluster of three glowing amber crystal Shards',
    imgClassName: 'scale-[1.06]',
  },
  'bundle-6000': {
    src: shardsPack6000Img,
    alt: 'Leather pouch overflowing with glowing Maple Shards',
    // Inner square frame spans ~16%–84% of the generated image; zoom past it cleanly so all four tiles match.
    imgClassName: 'scale-[1.50]',
  },
  'bundle-12000': {
    src: shardsPack12000Img,
    alt: 'Ornate treasure chest overflowing with radiant Maple Shards',
    imgClassName: 'scale-[1.04]',
  },
};

interface ShardsBundleArtworkProps {
  bundleId: string;
  bundleName: string;
  imageUrl?: string | null;
  aspectClassName?: string;
  className?: string;
}

export function ShardsBundleArtwork({
  bundleId,
  bundleName,
  imageUrl,
  aspectClassName = 'aspect-[4/3]',
  className = '',
}: ShardsBundleArtworkProps) {
  const [failed, setFailed] = useState(false);
  const customSrc = imageUrl && imageUrl.trim() ? imageUrl.trim() : null;
  const meta = customSrc ? null : BUNDLE_ARTWORK[bundleId];

  useEffect(() => {
    setFailed(false);
  }, [customSrc, bundleId]);

  if ((!customSrc && !meta) || failed) {
    return (
      <div
        className={`relative flex ${aspectClassName} w-full items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-[#FFF5EE] to-[#FFE6D8] ring-1 ring-inset ring-[#E25303]/15 dark:from-[#202024] dark:to-[#141416] dark:ring-[#302A27] ${className}`}
      >
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(circle_at_50%_55%,rgba(226,83,3,0.28),transparent_68%)]"
        />
        <MapleShardIcon className="relative h-14 w-14 drop-shadow-[0_6px_18px_rgba(226,83,3,0.38)]" />
      </div>
    );
  }

  return (
    <div
      className={`relative ${aspectClassName} w-full overflow-hidden rounded-xl bg-[#FFF5EE] ring-1 ring-inset ring-[#E25303]/12 dark:bg-[#141416] dark:ring-white/10 ${className}`}
    >
      <div className="h-full w-full transition-transform duration-300 group-hover:scale-[1.05]">
        <img
          src={customSrc ?? meta!.src}
          alt={customSrc ? bundleName : meta!.alt || bundleName}
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setFailed(true)}
          className={`h-full w-full object-cover ${customSrc ? '' : meta?.imgClassName ?? ''}`}
        />
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/28 via-transparent to-transparent"
      />
    </div>
  );
}
