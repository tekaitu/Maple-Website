import {
  Check,
  ChevronDown,
  Loader2,
  RotateCcw,
  Search,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import {FormEvent, useEffect, useMemo, useRef, useState} from 'react';
import {
  BUILTIN_PREVIEW_SKINS,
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
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const modalInputRef = useRef<HTMLInputElement | null>(null);

  // Pre-render crisp local pixelated face thumbnails for all built-in skins once
  const builtInThumbs = useMemo(() => {
    const map: Record<string, string> = {};
    if (typeof document === 'undefined') return map;
    for (const def of BUILTIN_PREVIEW_SKINS) {
      map[def.id] = renderSkinHeadThumbnailDataUrl(def.createCanvas(), 48);
    }
    return map;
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
      return linkedProfile?.username ? `${linkedProfile.username} (You)` : 'My Skin';
    }
    if (selection.kind === 'builtin') {
      return BUILTIN_PREVIEW_SKINS.find((s) => s.id === selection.id)?.name ?? 'Steve';
    }
    return selection.username;
  }, [selection, linkedProfile?.username]);

  const currentThumb = useMemo(() => {
    if (selection.kind === 'builtin') {
      return builtInThumbs[selection.id] || '';
    }
    if (selection.kind === 'linked') {
      return activeThumbUrl || '';
    }
    return (
      thumbnailByUsername[selection.username.toLowerCase()] ||
      activeThumbUrl ||
      ''
    );
  }, [selection, builtInThumbs, activeThumbUrl, thumbnailByUsername]);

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
      className={`inline-flex ${sizeClass} shrink-0 items-center justify-center overflow-hidden rounded-md border border-white/15 bg-[#201E24]`}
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
  const isDefaultSelected = linkedProfile
    ? selection.kind === 'linked'
    : selection.kind === 'builtin' && selection.id === 'steve';

  return (
    <div className="relative" ref={dropdownRef}>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setDropdownOpen((prev) => !prev)}
          aria-expanded={dropdownOpen}
          aria-haspopup="menu"
          data-testid="skin-selector-trigger"
          className={`inline-flex min-h-[34px] items-center gap-2 rounded-lg border border-white/12 bg-[#1A191F] px-2.5 py-1.5 text-left text-xs text-white transition-colors hover:border-[#E25303]/60 hover:bg-[#222028] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E25303] ${
            compact ? 'max-w-[180px]' : 'max-w-[230px]'
          }`}
        >
          {loading ? (
            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-white/12 bg-[#25232B]">
              <Loader2 className="h-3 w-3 animate-spin text-[#E25303]" aria-hidden="true" />
            </span>
          ) : (
            renderThumbBox(currentThumb, currentLabel, 'h-5 w-5')
          )}
          <span className="min-w-0 truncate font-medium">{currentLabel}</span>
          {!compact && (
            <span className="hidden shrink-0 text-[10px] text-[#9A948E] sm:inline">
              {modelLabel}
            </span>
          )}
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-[#9A948E] transition-transform ${
              dropdownOpen ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {!isDefaultSelected && (
          <button
            type="button"
            onClick={() => {
              onClearError?.();
              setInputError(null);
              onResetDefault();
            }}
            title="Reset to default skin"
            aria-label="Reset to default skin"
            className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg border border-white/12 bg-[#1A191F] text-[#B5AFA9] transition-colors hover:border-white/25 hover:bg-[#222028] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E25303]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Dropdown Menu */}
      {dropdownOpen && (
        <div
          role="menu"
          aria-label="Choose preview skin"
          className="absolute left-0 top-full z-30 mt-2 w-64 overflow-hidden rounded-xl border border-white/15 bg-[#16151B] shadow-[0_18px_40px_rgba(0,0,0,0.55)]"
        >
          <div className="border-b border-white/10 px-3 py-2">
            <p className="text-[11px] font-semibold text-[#C7C2BC]">Preview Skin</p>
          </div>

          <div className="max-h-64 overflow-y-auto p-1.5">
            {linkedProfile && (
              <button
                type="button"
                role="menuitemradio"
                aria-checked={activeKey === 'linked'}
                onClick={handlePickLinked}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                  activeKey === 'linked'
                    ? 'bg-[#E25303]/18 text-white'
                    : 'text-[#D2CCC6] hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                {renderThumbBox(
                  activeKey === 'linked' ? activeThumbUrl || '' : '',
                  linkedProfile.username,
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{linkedProfile.username}</p>
                  <p className="text-[10px] text-[#9A948E]">My Minecraft skin</p>
                </div>
                {activeKey === 'linked' && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-[#F09A5A]" aria-hidden="true" />
                )}
              </button>
            )}

            {BUILTIN_PREVIEW_SKINS.map((def) => {
              const selected = activeKey === `builtin:${def.id}`;
              return (
                <button
                  key={def.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  onClick={() => handlePickBuiltin(def.id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                    selected
                      ? 'bg-[#E25303]/18 text-white'
                      : 'text-[#D2CCC6] hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  {renderThumbBox(builtInThumbs[def.id] || '', def.name)}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{def.name}</p>
                    <p className="text-[10px] text-[#9A948E]">
                      {def.variant === 'slim' ? 'Slim arms' : 'Classic arms'}
                    </p>
                  </div>
                  {selected && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-[#F09A5A]" aria-hidden="true" />
                  )}
                </button>
              );
            })}

            {recentUsernames.length > 0 && (
              <>
                <div className="my-1.5 border-t border-white/10 px-2.5 pt-2">
                  <p className="text-[10px] font-medium text-[#8C8680]">Recent players</p>
                </div>
                {recentUsernames.map((uname) => {
                  const key = `user:${uname.toLowerCase()}`;
                  const selected = activeKey === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      onClick={() => handlePickRecent(uname)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                        selected
                          ? 'bg-[#E25303]/18 text-white'
                          : 'text-[#D2CCC6] hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      {renderThumbBox(thumbnailByUsername[uname.toLowerCase()] || '', uname)}
                      <span className="min-w-0 flex-1 truncate font-medium">{uname}</span>
                      {selected && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[#F09A5A]" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </>
            )}
          </div>

          <div className="flex flex-col gap-1 border-t border-white/10 bg-[#121116] p-1.5">
            <button
              type="button"
              onClick={openModal}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#E25303] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602]"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Browse skins or lookup player</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClearError?.();
                setInputError(null);
                onResetDefault();
                setDropdownOpen(false);
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-medium text-[#A5A09B] transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Reset to default</span>
            </button>
          </div>
        </div>
      )}

      {/* Skin Selection Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Choose preview skin"
          onClick={() => setModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#151419] text-white shadow-[0_24px_60px_rgba(0,0,0,0.65)]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
              <div>
                <h2 className="font-display text-base font-bold text-white">Preview Skin</h2>
                <p className="mt-0.5 text-xs text-[#A5A09B]">
                  Choose a character skin while keeping this cosmetic equipped.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close skin selector"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/12 bg-[#1D1C22] text-[#B5AFA9] transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="overflow-y-auto p-5">
              {/* Lookup by Minecraft Username */}
              <form onSubmit={handleUsernameSubmit} className="space-y-2">
                <label
                  htmlFor="maple-preview-skin-username"
                  className="block text-xs font-semibold text-[#D2CCC6]"
                >
                  Preview any Minecraft player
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
                      placeholder="Enter Minecraft username"
                      className="h-10 w-full rounded-lg border border-white/15 bg-[#0F0E13] pl-9 pr-3 text-sm text-white placeholder-[#7C7670] focus:border-[#E25303] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#E25303] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60"
                  >
                    {loading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <span>Load</span>
                    )}
                  </button>
                </div>
                {(inputError || error) && (
                  <p role="alert" className="text-xs text-rose-300">
                    {inputError || error}
                  </p>
                )}
              </form>

              {/* Linked Account Skin */}
              {linkedProfile && (
                <div className="mt-5">
                  <p className="mb-2 text-xs font-semibold text-[#A5A09B]">Your Account</p>
                  <button
                    type="button"
                    onClick={() => {
                      handlePickLinked();
                      setModalOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors ${
                      activeKey === 'linked'
                        ? 'border-[#E25303] bg-[#E25303]/14 text-white'
                        : 'border-white/12 bg-[#1B1A20] text-[#D2CCC6] hover:border-white/25 hover:text-white'
                    }`}
                  >
                    {renderThumbBox(
                      activeKey === 'linked' ? activeThumbUrl || '' : '',
                      linkedProfile.username,
                      'h-10 w-10',
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold">{linkedProfile.username}</p>
                      <p className="text-xs text-[#9A948E]">Linked Minecraft account</p>
                    </div>
                    {activeKey === 'linked' && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#F09A5A]">
                        <Check className="h-4 w-4" aria-hidden="true" />
                        <span>Selected</span>
                      </span>
                    )}
                  </button>
                </div>
              )}

              {/* Built-in Preview Skins */}
              <div className="mt-5">
                <p className="mb-2 text-xs font-semibold text-[#A5A09B]">Built-in Skins</p>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {BUILTIN_PREVIEW_SKINS.map((def) => {
                    const selected = activeKey === `builtin:${def.id}`;
                    return (
                      <button
                        key={def.id}
                        type="button"
                        onClick={() => {
                          handlePickBuiltin(def.id);
                          setModalOpen(false);
                        }}
                        className={`flex flex-col items-start gap-2 rounded-xl border p-3 text-left transition-colors ${
                          selected
                            ? 'border-[#E25303] bg-[#E25303]/14 text-white'
                            : 'border-white/10 bg-[#1B1A20] text-[#D2CCC6] hover:border-white/25 hover:text-white'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          {renderThumbBox(builtInThumbs[def.id] || '', def.name, 'h-9 w-9')}
                          {selected ? (
                            <Check className="h-4 w-4 text-[#F09A5A]" aria-hidden="true" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5 text-[#5D5854]" aria-hidden="true" />
                          )}
                        </div>
                        <div className="min-w-0 w-full">
                          <p className="truncate text-xs font-bold">{def.name}</p>
                          <p className="text-[11px] text-[#9A948E]">
                            {def.variant === 'slim' ? 'Slim model' : 'Classic model'}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Recent Looked-up Skins */}
              {recentUsernames.length > 0 && (
                <div className="mt-5">
                  <p className="mb-2 text-xs font-semibold text-[#A5A09B]">Recent Players</p>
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
                          className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                            selected
                              ? 'border-[#E25303] bg-[#E25303]/14 text-white'
                              : 'border-white/10 bg-[#1B1A20] text-[#D2CCC6] hover:border-white/25 hover:text-white'
                          }`}
                        >
                          {renderThumbBox(
                            thumbnailByUsername[uname.toLowerCase()] || '',
                            uname,
                            'h-7 w-7',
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
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-white/10 bg-[#111015] px-5 py-3">
              <button
                type="button"
                onClick={() => {
                  onClearError?.();
                  setInputError(null);
                  onResetDefault();
                  setModalOpen(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 px-3 py-2 text-xs font-medium text-[#C7C2BC] transition-colors hover:bg-white/10 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset to default</span>
              </button>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg bg-white/10 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/20"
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
