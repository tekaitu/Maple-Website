import {
  ArrowUp,
  Check,
  Clipboard,
  Copy,
  ExternalLink,
  Home,
  LifeBuoy,
  Link2,
  Moon,
  RotateCw,
  Shield,
  ShoppingBag,
  Sparkles,
  Sun,
  User,
} from 'lucide-react';
import {
  ComponentType,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {usePlatform} from '../context/PlatformContext';
import {
  getPanelAbsoluteUrl,
  getStoreAbsoluteUrl,
  getSupportAbsoluteUrl,
  openMaplePlusSection,
} from '../lib/surface';
import {announceOverlayOpen, subscribeOverlayClose} from '../lib/overlayCoordination';
import {MapleShardIcon} from './MapleShardIcon';

interface MapleContextMenuProps {
  isDark: boolean;
  onToggleTheme: () => void;
}

interface ContextState {
  x: number;
  y: number;
  selectedText: string;
  linkHref: string | null;
  editableTarget: HTMLInputElement | HTMLTextAreaElement | null;
}

interface MenuItem {
  id: string;
  label: string;
  shortcut?: string;
  icon: ComponentType<{className?: string}>;
  accent?: boolean;
  onSelect: () => void | Promise<void>;
}

export function MapleContextMenu({isDark, onToggleTheme}: MapleContextMenuProps) {
  const {account, navigate, openMaplePlusModal, isSupportSurface, isPanelSurface} = usePlatform();
  const [menu, setMenu] = useState<ContextState | null>(null);
  const [position, setPosition] = useState<{left: number; top: number}>({left: 0, top: 0});
  const [toast, setToast] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const isStaff =
    account !== null &&
    (account.role === 'admin' || account.role === 'staff' || account.role === 'moderator');

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 1800);
  }, []);

  const copyText = useCallback(
    async (text: string, label: string) => {
      try {
        await navigator.clipboard.writeText(text);
        showToast(label);
      } catch {
        showToast('Clipboard permission unavailable');
      }
    },
    [showToast],
  );

  useEffect(() => {
    const handleContextMenu = (event: MouseEvent) => {
      // Shift + Right-Click preserves browser developer tools access if needed
      if (event.shiftKey) return;

      event.preventDefault();

      const target = event.target as HTMLElement | null;
      const anchor = target?.closest<HTMLAnchorElement>('a[href]') ?? null;
      const editable =
        target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
          ? target
          : null;
      const selectedText = window.getSelection()?.toString().trim() ?? '';

      setFocusedIndex(-1);
      setMenu({
        x: event.clientX,
        y: event.clientY,
        selectedText,
        linkHref: anchor?.href ?? null,
        editableTarget:
          editable && !editable.disabled && !editable.readOnly ? editable : null,
      });
    };

    document.addEventListener('contextmenu', handleContextMenu);
    return () => {
      document.removeEventListener('contextmenu', handleContextMenu);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const pad = 10;
    const left = Math.max(
      pad,
      Math.min(menu.x, window.innerWidth - rect.width - pad),
    );
    const top = Math.max(
      pad,
      Math.min(menu.y, window.innerHeight - rect.height - pad),
    );
    setPosition({left, top});
  }, [menu]);

  useEffect(() => {
    if (!menu) return;

    const close = () => setMenu(null);
    announceOverlayOpen('context-menu');
    const unsubOverlay = subscribeOverlayClose('context-menu', close);

    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        close();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    window.addEventListener('scroll', close, {passive: true});

    return () => {
      unsubOverlay();
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
      window.removeEventListener('scroll', close);
    };
  }, [menu]);

  const groups: MenuItem[][] = [];

  if (menu) {
    const contextualItems: MenuItem[] = [];
    if (menu.selectedText) {
      contextualItems.push({
        id: 'copy-selection',
        label: 'Copy Selected Text',
        shortcut: 'Ctrl+C',
        icon: Copy,
        onSelect: () => copyText(menu.selectedText, 'Copied selected text'),
      });
    }
    if (menu.editableTarget) {
      const targetEl = menu.editableTarget;
      contextualItems.push({
        id: 'paste-field',
        label: 'Paste',
        shortcut: 'Ctrl+V',
        icon: Clipboard,
        onSelect: async () => {
          try {
            const clipText = await navigator.clipboard.readText();
            const start = targetEl.selectionStart ?? targetEl.value.length;
            const end = targetEl.selectionEnd ?? targetEl.value.length;
            const nextVal =
              targetEl.value.slice(0, start) + clipText + targetEl.value.slice(end);
            const proto =
              targetEl instanceof HTMLTextAreaElement
                ? HTMLTextAreaElement.prototype
                : HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
            setter?.call(targetEl, nextVal);
            targetEl.dispatchEvent(new Event('input', {bubbles: true}));
            targetEl.focus();
          } catch {
            targetEl.focus();
            showToast('Use Ctrl+V to paste into input');
          }
        },
      });
    }
    if (menu.linkHref) {
      const href = menu.linkHref;
      contextualItems.push({
        id: 'open-link',
        label: 'Open Link',
        icon: ExternalLink,
        onSelect: () => {
          window.location.assign(href);
        },
      });
      contextualItems.push({
        id: 'copy-link',
        label: 'Copy Link Address',
        icon: Link2,
        onSelect: () => copyText(href, 'Link copied'),
      });
    }
    if (contextualItems.length > 0) {
      groups.push(contextualItems);
    }

    const navItems: MenuItem[] = [
      {
        id: 'nav-home',
        label: 'Home',
        icon: Home,
        onSelect: () => navigate('home'),
      },
      {
        id: 'nav-store',
        label: 'Store',
        icon: ShoppingBag,
        onSelect: () => {
          window.location.assign(getStoreAbsoluteUrl('/'));
        },
      },
      {
        id: 'open-shards',
        label: "Maple Shards",
        icon: ({className}) => <MapleShardIcon className={className} />,
        accent: true,
        onSelect: () => {
          window.location.assign(getStoreAbsoluteUrl('/shards'));
        },
      },
      {
        id: 'open-maple-plus',
        label: (account?.maplePlus || account?.maplePlusActive) ? 'Manage Maple+' : 'Maple+',
        icon: Sparkles,
        accent: true,
        onSelect: () => {
          if (account?.maplePlus || account?.maplePlusActive) {
            openMaplePlusModal();
          } else {
            openMaplePlusSection(navigate, {isSupportSurface, isPanelSurface});
          }
        },
      },
      {
        id: 'nav-support',
        label: 'Support',
        icon: LifeBuoy,
        onSelect: () => {
          window.location.assign(getSupportAbsoluteUrl('/'));
        },
      },
      {
        id: 'nav-account',
        label: account ? 'My Account' : 'Sign In',
        icon: User,
        onSelect: () => navigate('account'),
      },
    ];

    if (isStaff) {
      navItems.push({
        id: 'nav-panel',
        label: 'Staff Panel',
        icon: Shield,
        onSelect: () => {
          window.location.assign(getPanelAbsoluteUrl('/'));
        },
      });
    }
    groups.push(navItems);

    groups.push([
      {
        id: 'toggle-theme',
        label: isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        icon: isDark ? Sun : Moon,
        onSelect: () => onToggleTheme(),
      },
      {
        id: 'copy-url',
        label: 'Copy Page URL',
        icon: Link2,
        onSelect: () => copyText(window.location.href, 'Page URL copied'),
      },
      {
        id: 'scroll-top',
        label: 'Back to Top',
        icon: ArrowUp,
        onSelect: () => window.scrollTo({top: 0, behavior: 'smooth'}),
      },
      {
        id: 'reload',
        label: 'Reload Page',
        icon: RotateCw,
        onSelect: () => window.location.reload(),
      },
    ]);
  }

  const flatItems = groups.flat();

  return (
    <>
      {menu && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Maple quick menu"
          style={{left: `${position.left}px`, top: `${position.top}px`}}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setFocusedIndex((prev) => (prev + 1) % Math.max(1, flatItems.length));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setFocusedIndex((prev) =>
                prev <= 0 ? flatItems.length - 1 : prev - 1,
              );
            } else if (e.key === 'Enter' && focusedIndex >= 0 && flatItems[focusedIndex]) {
              e.preventDefault();
              const item = flatItems[focusedIndex];
              setMenu(null);
              void item.onSelect();
            }
          }}
          className="fixed z-[110] w-60 overflow-hidden rounded-2xl border border-[#EAD4C6] bg-[#FFF9F5]/95 p-1.5 text-slate-900 shadow-[0_22px_54px_rgba(42,14,1,0.22)] backdrop-blur-2xl dark:border-[#4A1C08] dark:bg-[#1B0902]/95 dark:text-white dark:shadow-[0_24px_60px_rgba(0,0,0,0.75)]"
        >
          <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] font-bold tracking-tight text-[#8C5A3E] dark:text-[#D9B8A6]">
            <span>Maple Client</span>
            <span className="font-normal opacity-75">Quick Menu</span>
          </div>

          {groups.map((group, groupIndex) => (
            <div
              key={group[0]?.id ?? groupIndex}
              className="mt-1 border-t border-[#EAD4C6]/75 pt-1 dark:border-white/[0.08]"
            >
              {group.map((item) => {
                const Icon = item.icon;
                const flatIdx = flatItems.findIndex((x) => x.id === item.id);
                const isFocused = flatIdx === focusedIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    onMouseEnter={() => setFocusedIndex(flatIdx)}
                    onClick={() => {
                      setMenu(null);
                      void item.onSelect();
                    }}
                    className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                      isFocused
                        ? 'bg-[#FFF0E5] text-[#C74602] dark:bg-[#19191D] dark:text-amber-300'
                        : item.accent
                          ? 'text-[#C74602] hover:bg-[#FFF0E5] dark:text-amber-300 dark:hover:bg-[#19191D]'
                          : 'text-slate-800 hover:bg-[#FFF0E5] hover:text-[#C74602] dark:text-[#D2CCC6] dark:hover:bg-[#19191D] dark:hover:text-white'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.shortcut && (
                      <span className="shrink-0 font-mono text-[10px] text-[#8C5A3E]/80 dark:text-[#A5A09B]/80">
                        {item.shortcut}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 z-[120] inline-flex -translate-x-1/2 items-center gap-2 rounded-xl border border-[#EAD4C6] bg-[#FFF8F4]/95 px-3.5 py-2 text-xs font-semibold text-slate-900 shadow-lg backdrop-blur-xl dark:border-[#4A1C08] dark:bg-[#240C03]/95 dark:text-white"
        >
          <Check className="h-3.5 w-3.5 text-[#E25303] dark:text-amber-300" aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}
    </>
  );
}
