import {siteConfig} from '../config/site';

interface MaplePlusBadgeProps {
  className?: string;
  sizeClassName?: string;
}

export function MaplePlusBadge({
  className = '',
  sizeClassName = 'h-5 w-5',
}: MaplePlusBadgeProps) {
  return (
    <img
      src={siteConfig.assets.maplePlusIcon}
      alt="Maple+"
      title="Maple+ Subscriber"
      className={`inline-block shrink-0 select-none object-contain ${sizeClassName} ${className}`}
      draggable={false}
    />
  );
}
