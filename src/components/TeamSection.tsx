import {useEffect, useState} from 'react';
import type {OfficialMapleRoleIconKey} from '../../shared/mapleIcons';
import {fetchMinecraftSkin} from '../lib/minecraftSkin';
import {MapleAccountIcon} from './MaplePlusBadge';
import {Reveal} from './Reveal';

interface TeamMember {
  id: string;
  name: string;
  ign: string;
  uuid: string;
  primaryRoleId: OfficialMapleRoleIconKey;
}

const TEAM_MEMBERS: TeamMember[] = [
  {
    id: 'tekaitu',
    name: 'tekaitu',
    ign: 'BigRatMonstar',
    uuid: 'daa36763e5cf4da4aab1802a17f7e5f5',
    primaryRoleId: 'owner',
  },
  {
    id: 'iaboud',
    name: 'iAboud',
    ign: 'iAboud',
    uuid: 'cb880c34d9854a81afd0455a165eb680',
    primaryRoleId: 'owner',
  },
  {
    id: '0lawi',
    name: '0Lawi',
    ign: '0Lawi',
    uuid: 'cad8a39ca8c44dd393097fb7b3ef3971',
    primaryRoleId: 'manager',
  },
  {
    id: 'itzdreamy',
    name: 'ItzDreamy',
    ign: 'ItzDreamy',
    uuid: 'e749ade2af174eb9b7ae7150493d7599',
    primaryRoleId: 'manager',
  },
];

function extractPixelFaceDataUrl(skinCanvas: HTMLCanvasElement): string | null {
  try {
    const faceCanvas = document.createElement('canvas');
    faceCanvas.width = 64;
    faceCanvas.height = 64;
    const ctx = faceCanvas.getContext('2d');
    if (!ctx) return null;

    ctx.imageSmoothingEnabled = false;
    // Base 8x8 head face (row 8..16, col 8..16)
    ctx.drawImage(skinCanvas, 8, 8, 8, 8, 0, 0, 64, 64);
    // Outer 8x8 helmet / hair overlay (row 8..16, col 40..48)
    if (skinCanvas.height >= 64) {
      ctx.drawImage(skinCanvas, 40, 8, 8, 8, 0, 0, 64, 64);
    }
    return faceCanvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

function MinecraftFaceAvatar({member}: {member: TeamMember}) {
  const [faceSrc, setFaceSrc] = useState<string>(
    `https://mc-heads.net/avatar/${member.uuid}/128`,
  );
  const [fallbackStep, setFallbackStep] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchMinecraftSkin(member.ign, controller.signal)
      .then((result) => {
        if (controller.signal.aborted || result.source === 'fallback') return;
        const cropped = extractPixelFaceDataUrl(result.canvas);
        if (cropped) {
          setFaceSrc(cropped);
        }
      })
      .catch(() => {
        // Keep direct UUID avatar fallback
      });

    return () => controller.abort();
  }, [member.ign]);

  const handleImageError = () => {
    if (fallbackStep === 0) {
      setFallbackStep(1);
      setFaceSrc(`https://minotar.net/helm/${encodeURIComponent(member.ign)}/128.png`);
    } else if (fallbackStep === 1) {
      setFallbackStep(2);
    }
  };

  if (fallbackStep >= 2) {
    return (
      <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-xl bg-[#FFF3EC] font-display text-sm font-extrabold text-[#E25303] dark:bg-[#19191D] dark:text-[#F09A5A]">
        {member.name.slice(0, 2).toUpperCase()}
      </div>
    );
  }

  return (
    <div className="h-13 w-13 shrink-0 overflow-hidden rounded-xl border border-slate-900/10 bg-[#FFF3EC] dark:border-white/[0.12] dark:bg-[#19191D]">
      <img
        src={faceSrc}
        alt={`${member.name} Minecraft skin face`}
        loading="lazy"
        onError={handleImageError}
        className="h-full w-full object-cover [image-rendering:pixelated] select-none"
        draggable={false}
      />
    </div>
  );
}

export function TeamSection() {
  return (
    <section id="team" className="py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-baseline sm:gap-5">
            <h2 className="font-display text-3xl font-extrabold tracking-tight text-slate-950 uppercase sm:text-4xl dark:text-white">
              Our Team
            </h2>
            <p className="text-sm font-medium text-slate-600 sm:text-base dark:text-[#D2CCC6]">
              A small crew from all around — we will be happy to have you here :)
            </p>
          </div>
        </Reveal>

        <Reveal delay={0.06}>
          <div className="mt-10 grid grid-cols-1 gap-x-8 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
            {TEAM_MEMBERS.map((member) => (
              <div key={member.id} className="flex items-center gap-4">
                <MinecraftFaceAvatar member={member} />

                <div className="min-w-0">
                  <h3 className="flex items-center gap-2 truncate font-display text-base font-bold text-slate-950 dark:text-white">
                    <MapleAccountIcon
                      primaryRoleId={member.primaryRoleId}
                      sizeClassName="h-[18px] w-[18px] shrink-0"
                    />
                    <span className="truncate">{member.name}</span>
                  </h3>
                </div>
              </div>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
