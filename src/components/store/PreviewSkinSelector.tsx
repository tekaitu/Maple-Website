import {
  Check,
  ChevronDown,
  Loader2,
  Pencil,
  RotateCcw,
  Search,
  User,
  X,
} from 'lucide-react';
import {FormEvent, useEffect, useMemo, useRef, useState} from 'react';
import {
  BUILTIN_PREVIEW_SKINS,
  getCachedOfficialSkinThumbnail,
  loadOfficialDefaultSkin,
  renderSkinHeadThumbnailDataUrl,
  validateMinecraftUsername,
  type BuiltInSkinId,
  type SkinVariant,
} from '../../lib/minecraftSkin';

export type PreviewSkinSelection =
  | {kind: 'linked'}
  | {kind: 'builtin'; id: BuiltInSkinId}
  | {kind: 'username'; username: string};

export interface PreviewSkinSelectorProps {
  selection: PreviewSkinSelection;
  onSelect: (next: PreviewSkinSelection) => void;
  linkedProfile?: {uuid: string; username: string} | null;
  activeVariant?: SkinVariant;
  activeThumbUrl?: string | null;
  loading?: boolean;
  error?: string | null;
  onClearError?: () => void;
  onResetDefault: () => void;
  recentUsernames: string[];
  thumbnailByUsername: Record<string, string>;
  onLookupUsername: (username: string) => void;
  compact?: boolean;
}

export function getSelectionKey(selection: PreviewSkinSelection): string {
  if (selection.kind === 'linked') return 'linked';
  if (selection.kind === 'builtin') return `builtin:${selection.id}`;
  return `user:${selection.username.toLowerCase()}`;
}

export function PreviewSkinSelector({
  selection,
  onSelect,
  linkedProfile = null,
  activeVariant = 'classic',
  activeThumbUrl = null,
  loading = false,
  error = null,
  onClearError,
  onResetDefault,
  recentUsernames,
  thumbnailByUsername,
  onLookupUsername,
  compact = false,
}: PreviewSkinSelectorProps) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [usernameInput, setUsernameInput] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [officialThumbs, setOfficialThumbs] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const def of BUILTIN_PREVIEW_SKINS) {
      const cached = getCachedOfficialSkinThumbnail(def.id);
      if (cached) initial[def.id] = cached;
    }
    return initial;
  });
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const modalInputRef = useRef<HTMLInputElement | null>(null);

  // Load crisp pixelated face crops from the verified official Mojang PNGs once.
  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      BUILTIN_PREVIEW_SKINS.map(async (def) => {
        if (officialThumbs[def.id]) return [def.id, officialThumbs[def.id]] as const;
        const data = await loadOfficialDefaultSkin(def.id);
        const thumb = renderSkinHeadThumbnailDataUrl(data.canvas, 48);
        return [def.id, thumb] as const;
      }),
    ).then((pairs) => {
      if (cancelled) return;
      setOfficialThumbs((prev) => {
        const next = {...prev};
        for (const [id, url] of pairs) {
          if (url) next[id] = url;
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!dropdownOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDropdownOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [dropdownOpen]);

  useEffect(() => {
    if (!modalOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setModalOpen(false);
    };
    document.addEventListener('keydown', handleKey);
    const timer = window.setTimeout(() => modalInputRef.current?.focus(), 60);
    return () => {
      document.removeEventListener('keydown', handleKey);
      window.clearTimeout(timer);
    };
  }, [modalOpen]);

  const currentLabel = useMemo(() => {
    if (selection.kind === 'linked') {
      return linkedProfile?.username ? `${linkedProfile.username}'s skin` : 'My skin';
    }
    if (selection.kind === 'builtin') {
      return BUILTIN_PREVIEW_SKINS.find((s) => s.id === selection.id)?.name ?? 'Steve';
    }
    return `${selection.username}'s skin`;
  }, [selection, linkedProfile?.username]);

  const currentThumb = useMemo(() => {
    if (selection.kind === 'builtin') {
      return officialThumbs[selection.id] || activeThumbUrl || '';
    }
    if (selection.kind === 'linked') {
      return activeThumbUrl || '';
    }
    return (
      thumbnailByUsername[selection.username.toLowerCase()] ||
      activeThumbUrl ||
      ''
    );
  }, [selection, officialThumbs, activeThumbUrl, thumbnailByUsername]);

  const handleUsernameSubmit = (event: FormEvent) => {
    event.preventDefault();
    setInputError(null);
    onClearError?.();
    const check = validateMinecraftUsername(usernameInput);
    if (!check.ok) {
      setInputError(check.error);
      return;
    }
    onLookupUsername(check.username);
    setUsernameInput('');
  };

  const handlePickBuiltin = (id: BuiltInSkinId) => {
    onClearError?.();
    setInputError(null);
    onSelect({kind: 'builtin', id});
    setDropdownOpen(false);
  };

  const handlePickLinked = () => {
    if (!linkedProfile) return;
    onClearError?.();
    setInputError(null);
    onSelect({kind: 'linked'});
    setDropdownOpen(false);
  };

  const handlePickRecent = (username: string) => {
    onClearError?.();
    setInputError(null);
    onSelect({kind: 'username', username});
    setDropdownOpen(false);
  };

  const openModal = () => {
    setDropdownOpen(false);
    setInputError(null);
    setModalOpen(true);
  };

  const renderThumbBox = (thumbUrl: string, name: string, sizeClass = 'h-6 w-6') => (
    <span
      className={`inline-flex ${sizeClass} shrink-0 items-center justify-center overflow-hidden rounded-[5px] border border-white/15 bg-[#201E24]`}
    >
      {thumbUrl ? (
        <img
          src={thumbUrl}
          alt={name}
          className="h-full w-full object-cover [image-rendering:pixelated]"
        />
      ) : (
        <User className="h-3.5 w-3.5 text-[#A5A09B]" aria-hidden="true" />
      )}
    </span>
  );

  const activeKey = getSelectionKey(selection);
  const modelLabel = activeVariant === 'slim' ? 'Slim' : 'Classic';

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setDropdownOpen((prev) => !prev)}
        aria-expanded={dropdownOpen}
        aria-haspopup="menu"
        data-testid="skin-selector-trigger"
        className={`inline-flex min-h-[36px] items-center gap-2 rounded-lg border border-white/12 bg-[#141418] px-2.5 py-1.5 text-left text-xs text-white shadow-[0_8px_24px_rgba(0,0,0,0.42)] transition-colors hover:border-[#E25303]/60 hover:bg-[#1C1B22] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E25303] ${
          compact ? 'max-w-[180px]' : 'max-w-[240px]'
        }`}
      >
        {loading ? (
          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] border border-white/12 bg-[#25232B]">
            <Loader2 className="h-3 w-3 animate-spin text-[#E25303]" aria-hidden="true" />
          </span>
        ) : (
          renderThumbBox(currentThumb, currentLabel, 'h-5 w-5')
        )}
        <span className="min-w-0 truncate font-semibold">{currentLabel}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#9A948E] transition-transform ${
            dropdownOpen ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {/* Compact Dropdown Menu matching reference flow */}
      {dropdownOpen && (
        <div
          role="menu"
          aria-label="Preview skin options"
          className="absolute left-0 top-full z-30 mt-2 w-56 overflow-hidden rounded-xl border border-white/14 bg-[#16151B] p-1.5 shadow-[0_18px_40px_rgba(0,0,0,0.6)]"
        >
          <button
            type="button"
            role="menuitem"
            onClick={openModal}
            className="flex w-full items-center gap-2.5 rounded-lg bg-[#222129] px-3 py-2.5 text-left text-xs font-semibold text-white transition-colors hover:bg-[#2B2933]"
          >
            <Pencil className="h-3.5 w-3.5 shrink-0 text-[#F09A5A]" aria-hidden="true" />
            <span>Change preview skin</span>
          </button>

          {linkedProfile && activeKey !== 'linked' && (
            <button
              type="button"
              role="menuitem"
              onClick={handlePickLinked}
              className="mt-1 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#D2CCC6] transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <User className="h-3.5 w-3.5 shrink-0 text-[#9A948E]" aria-hidden="true" />
              <span className="min-w-0 truncate">Use {linkedProfile.username}&apos;s skin</span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClearError?.();
              setInputError(null);
              onResetDefault();
              setDropdownOpen(false);
            }}
            className="mt-1 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#C7C2BC] transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0 text-[#9A948E]" aria-hidden="true" />
            <span>Reset to default</span>
          </button>

          <div className="mt-1 border-t border-white/[0.08] px-3 py-1.5 text-[10px] text-[#8C8680]">
            Model: {modelLabel}
          </div>
        </div>
      )}

      {/* Change Preview Skin Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Change Preview Skin"
          onClick={() => setModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[88vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-white/14 bg-[#141418] text-white shadow-[0_24px_64px_rgba(0,0,0,0.72)]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <Pencil className="h-4 w-4 text-[#E25303]" aria-hidden="true" />
                <h2 className="font-display text-base font-bold text-white">
                  Change Preview Skin
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close skin selector"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#1C1B22] text-[#B5AFA9] transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="overflow-y-auto px-5 py-4">
              {/* Linked Account Skin */}
              {linkedProfile && (
                <div className="mb-4">
                  <p className="mb-2 text-xs font-medium text-[#A5A09B]">Your Minecraft Account</p>
                  <button
                    type="button"
                    onClick={() => {
                      handlePickLinked();
                      setModalOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                      activeKey === 'linked'
                        ? 'border-[#E25303] bg-[#E25303]/15 text-white'
                        : 'border-white/10 bg-[#1C1B22] text-[#E4E0DC] hover:border-white/25 hover:text-white'
                    }`}
                  >
                    {renderThumbBox(
                      activeKey === 'linked' ? activeThumbUrl || '' : '',
                      linkedProfile.username,
                      'h-8 w-8',
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold">{linkedProfile.username}</p>
                      <p className="text-[11px] text-[#9A948E]">Linked account skin</p>
                    </div>
                    {activeKey === 'linked' && (
                      <Check className="h-4 w-4 shrink-0 text-[#F09A5A]" aria-hidden="true" />
                    )}
                  </button>
                </div>
              )}

              {/* Official Mojang Default Skins */}
              <div>
                <p className="mb-2 text-xs font-medium text-[#A5A09B]">Official Minecraft Skins</p>
                <div className="grid grid-cols-2 gap-2">
                  {BUILTIN_PREVIEW_SKINS.map((def) => {
                    const selected = activeKey === `builtin:${def.id}`;
                    return (
                      <button
                        key={def.id}
                        type="button"
                        data-skin-option={def.id}
                        onClick={() => {
                          handlePickBuiltin(def.id);
                          setModalOpen(false);
                        }}
                        className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                          selected
                            ? 'border-[#E25303] bg-[#E25303]/15 text-white'
                            : 'border-white/10 bg-[#1C1B22] text-[#E4E0DC] hover:border-white/25 hover:bg-[#23222A] hover:text-white'
                        }`}
                      >
                        {renderThumbBox(officialThumbs[def.id] || '', def.name, 'h-7 w-7')}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold">{def.name}</p>
                          <p className="text-[10px] text-[#9A948E]">
                            {def.variant === 'slim' ? 'Slim' : 'Classic'}
                          </p>
                        </div>
                        {selected && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[#F09A5A]" aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Recent Players */}
              {recentUsernames.length > 0 && (
                <div className="mt-4">
                  <p className="mb-2 text-xs font-medium text-[#A5A09B]">Recent Players</p>
                  <div className="grid grid-cols-2 gap-2">
                    {recentUsernames.map((uname) => {
                      const key = `user:${uname.toLowerCase()}`;
                      const selected = activeKey === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => {
                            handlePickRecent(uname);
                            setModalOpen(false);
                          }}
                          className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors ${
                            selected
                              ? 'border-[#E25303] bg-[#E25303]/15 text-white'
                              : 'border-white/10 bg-[#1C1B22] text-[#E4E0DC] hover:border-white/25 hover:text-white'
                          }`}
                        >
                          {renderThumbBox(
                            thumbnailByUsername[uname.toLowerCase()] || '',
                            uname,
                            'h-6 w-6',
                          )}
                          <span className="min-w-0 flex-1 truncate text-xs font-semibold">
                            {uname}
                          </span>
                          {selected && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-[#F09A5A]" aria-hidden="true" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Enter a Minecraft Username */}
              <form
                onSubmit={handleUsernameSubmit}
                className="mt-5 border-t border-white/[0.08] pt-4"
              >
                <label
                  htmlFor="maple-preview-skin-username"
                  className="mb-2 block text-xs font-medium text-[#D2CCC6]"
                >
                  Enter a Minecraft username
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8C8680]"
                      aria-hidden="true"
                    />
                    <input
                      ref={modalInputRef}
                      id="maple-preview-skin-username"
                      type="text"
                      value={usernameInput}
                      maxLength={16}
                      onChange={(e) => {
                        setUsernameInput(e.target.value);
                        if (inputError) setInputError(null);
                      }}
                      placeholder="Enter a Minecraft username"
                      className="h-10 w-full rounded-xl border border-white/12 bg-[#0E0E12] pl-9 pr-3 text-sm text-white placeholder-[#7C7670] focus:border-[#E25303] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#E25303] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60"
                  >
                    {loading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <span>Load</span>
                    )}
                  </button>
                </div>
                {(inputError || error) && (
                  <p role="alert" className="mt-2 text-xs text-rose-300">
                    {inputError || error}
                  </p>
                )}
              </form>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-white/[0.08] bg-[#101014] px-5 py-3">
              <button
                type="button"
                onClick={() => {
                  onClearError?.();
                  setInputError(null);
                  onResetDefault();
                  setModalOpen(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 px-3 py-1.5 text-xs font-medium text-[#C7C2BC] transition-colors hover:bg-white/10 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset to default</span>
              </button>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg bg-white/10 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-white/20"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
