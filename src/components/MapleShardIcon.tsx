interface MapleShardIconProps {
  className?: string;
}

export function MapleShardIcon({className = 'h-6 w-6'}: MapleShardIconProps) {
  return (
    <img
      src="/assets/aistudio/55502c06-e6ba-42d7-84ab-c2c6bf2ad3e8_454d18b1.png"
      alt="Maple Shards token"
      draggable={false}
      className={`inline-block shrink-0 scale-[1.14] bg-transparent object-contain select-none [image-rendering:pixelated] ${className}`}
    />
  );
}
