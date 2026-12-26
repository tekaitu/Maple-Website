interface MapleShardIconProps {
  className?: string;
}

export function MapleShardIcon({className = 'h-6 w-6'}: MapleShardIconProps) {
  return (
    <img
      src="/assets/aistudio/Untitled41_20261226195826_d7e91323.png"
      alt="Maple Shards token"
      draggable={false}
      className={`inline-block shrink-0 scale-[1.38] bg-transparent object-contain select-none ${className}`}
    />
  );
}
