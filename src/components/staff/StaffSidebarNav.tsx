import {
  Bell,
  ClipboardList,
  Coins,
  CreditCard,
  Crown,
  Gavel,
  LayoutGrid,
  LayoutTemplate,
  RefreshCw,
  Server,
  ShieldAlert,
  Sliders,
  Sparkles,
  Tag,
  UserPlus,
  Users,
} from 'lucide-react';
import type {ComponentType} from 'react';

export type StaffNavSection =
  | 'overview'
  | 'payments'
  | 'webhooks'
  | 'financial'
  | 'players'
  | 'roles'
  | 'badges'
  | 'partners'
  | 'cosmetics'
  | 'homepage'
  | 'features'
  | 'punishments'
  | 'moderation'
  | 'shards'
  | 'team'
  | 'announcements'
  | 'audit'
  | 'access';

export interface StaffNavItem {
  id: StaffNavSection;
  label: string;
  icon: ComponentType<{className?: string}>;
}

export interface StaffNavGroup {
  id: string;
  title: string;
  items: StaffNavItem[];
}

/**
 * Organized Maple Panel navigation preserving all 17 existing management sections
 * plus the new Bento Overview entry point. Support inbox remains intentionally omitted.
 */
export const STAFF_NAV_GROUPS: readonly StaffNavGroup[] = [
  {
    id: 'overview',
    title: 'Overview',
    items: [{id: 'overview', label: 'Dashboard', icon: LayoutGrid}],
  },
  {
    id: 'store-economy',
    title: 'Store & Economy',
    items: [
      {id: 'payments', label: 'Payments', icon: CreditCard},
      {id: 'webhooks', label: 'Tebex Webhooks', icon: RefreshCw},
      {id: 'financial', label: 'Financial Audit', icon: Coins},
      {id: 'shards', label: 'Shard Packages', icon: Coins},
      {id: 'cosmetics', label: 'Cosmetics', icon: Sparkles},
    ],
  },
  {
    id: 'users-community',
    title: 'Users & Community',
    items: [
      {id: 'players', label: 'Players', icon: Users},
      {id: 'roles', label: 'Roles & Icons', icon: Crown},
      {id: 'badges', label: 'Badges', icon: Tag},
      {id: 'team', label: 'Team Page', icon: Users},
      {id: 'announcements', label: 'Notifications', icon: Bell},
    ],
  },
  {
    id: 'moderation-security',
    title: 'Moderation & Security',
    items: [
      {id: 'punishments', label: 'Punishments', icon: Gavel},
      {id: 'moderation', label: 'Maple Moderation', icon: ShieldAlert},
      {id: 'audit', label: 'Balance Audit', icon: ClipboardList},
      {id: 'access', label: 'Panel Access', icon: UserPlus},
    ],
  },
  {
    id: 'operations',
    title: 'Operations',
    items: [
      {id: 'homepage', label: 'Homepage', icon: LayoutTemplate},
      {id: 'features', label: 'Sections & Beta', icon: Sliders},
    ],
  },
  {
    id: 'partnerships',
    title: 'Partnerships',
    items: [{id: 'partners', label: 'Partner Servers', icon: Server}],
  },
];

interface StaffSidebarNavProps {
  activeSection: StaffNavSection | 'support';
  onSelect: (section: StaffNavSection) => void;
}

export function StaffSidebarNav({activeSection, onSelect}: StaffSidebarNavProps) {
  return (
    <nav
      aria-label="Maple Panel sections"
      className="rounded-[var(--maple-web-radius-panel)] border border-[color:var(--maple-web-light-border)] bg-[color:var(--maple-web-light-surface)]/95 p-2 lg:sticky lg:top-20 lg:p-3 dark:border-[color:var(--maple-web-dark-border)] dark:bg-[color:var(--maple-web-dark-surface)]/95"
    >
      {/* Mobile / Tablet horizontal scrollable strip */}
      <div className="flex flex-row items-center gap-1 overflow-x-auto pb-0.5 lg:hidden">
        {STAFF_NAV_GROUPS.map((group, groupIndex) => (
          <div key={group.id} className="flex shrink-0 items-center gap-1">
            {groupIndex > 0 && (
              <span
                aria-hidden="true"
                className="mx-1 h-4 w-px shrink-0 bg-slate-900/12 dark:bg-white/12"
              />
            )}
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelect(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-2.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none ${
                    active
                      ? 'bg-[#E25303] text-white dark:bg-[#C65A24] dark:text-white'
                      : 'text-slate-700 hover:bg-[color:var(--maple-web-light-surface-elevated)] hover:text-slate-950 dark:text-[#D2CCC6] dark:hover:bg-[color:var(--maple-web-dark-surface-elevated)] dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {/* Desktop categorized vertical rail */}
      <div className="hidden flex-col gap-4 lg:flex">
        {STAFF_NAV_GROUPS.map((group) => (
          <div key={group.id} className="space-y-1">
            <p className="px-2.5 text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500 dark:text-[#9A948E]">
              {group.title}
            </p>
            <div className="flex flex-col gap-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelect(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex w-full items-center gap-2 rounded-[10px] px-2.5 py-1.5 text-left text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none ${
                      active
                        ? 'bg-[#E25303] text-white dark:bg-[#C65A24] dark:text-white'
                        : 'text-slate-700 hover:bg-[color:var(--maple-web-light-surface-elevated)] hover:text-slate-950 dark:text-[#D2CCC6] dark:hover:bg-[color:var(--maple-web-dark-surface-elevated)] dark:hover:text-white'
                    }`}
                  >
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        active ? 'text-white' : 'text-slate-400 dark:text-[#8E8882]'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </nav>
  );
}
