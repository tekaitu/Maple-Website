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
 * plus the Dashboard overview entry point. Support inbox remains intentionally omitted.
 */
export const STAFF_NAV_GROUPS: readonly StaffNavGroup[] = [
  {
    id: 'overview',
    title: 'Overview',
    items: [{id: 'overview', label: 'Dashboard', icon: LayoutGrid}],
  },
  {
    id: 'store-economy',
    title: 'Store',
    items: [
      {id: 'payments', label: 'Payments', icon: CreditCard},
      {id: 'webhooks', label: 'Webhooks', icon: RefreshCw},
      {id: 'financial', label: 'Financial Audit', icon: Coins},
      {id: 'shards', label: 'Shard Packages', icon: Coins},
      {id: 'cosmetics', label: 'Cosmetics', icon: Sparkles},
    ],
  },
  {
    id: 'users-community',
    title: 'Community',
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
    title: 'Safety',
    items: [
      {id: 'punishments', label: 'Punishments', icon: Gavel},
      {id: 'moderation', label: 'Moderation', icon: ShieldAlert},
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
    title: 'Partners',
    items: [{id: 'partners', label: 'Partner Servers', icon: Server}],
  },
];

export function getStaffNavSectionLabel(section: StaffNavSection | 'support'): string {
  if (section === 'support') return 'Support';
  for (const group of STAFF_NAV_GROUPS) {
    const match = group.items.find((item) => item.id === section);
    if (match) return match.label;
  }
  return 'Dashboard';
}

interface StaffSidebarNavProps {
  activeSection: StaffNavSection | 'support';
  onSelect: (section: StaffNavSection) => void;
}

export function StaffSidebarNav({activeSection, onSelect}: StaffSidebarNavProps) {
  return (
    <nav
      aria-label="Maple Panel sections"
      className="lg:sticky lg:top-[84px] lg:border-r lg:border-slate-900/[0.08] lg:pr-5 dark:lg:border-white/[0.08]"
    >
      {/* Mobile / Tablet horizontal underline tab bar */}
      <div className="flex flex-row items-center gap-1 overflow-x-auto border-b border-slate-900/[0.08] pb-2 lg:hidden dark:border-white/[0.08]">
        {STAFF_NAV_GROUPS.flatMap((group) => group.items).map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none ${
                active
                  ? 'bg-slate-900/[0.06] font-semibold text-slate-950 dark:bg-white/[0.09] dark:text-[#F5F3F1]'
                  : 'font-medium text-slate-600 hover:bg-slate-900/[0.03] hover:text-slate-950 dark:text-[#A5A09B] dark:hover:bg-white/[0.05] dark:hover:text-[#F5F3F1]'
              }`}
            >
              <Icon
                className={`h-3.5 w-3.5 shrink-0 ${
                  active ? 'text-[#E25303] dark:text-[#F09A5A]' : 'text-slate-400 dark:text-[#7E7872]'
                }`}
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Desktop unboxed editorial rail */}
      <div className="hidden flex-col gap-5 lg:flex">
        {STAFF_NAV_GROUPS.map((group) => (
          <div key={group.id} className="space-y-1">
            {group.id !== 'overview' && (
              <p className="px-2.5 pb-0.5 text-[11px] font-medium text-slate-500 dark:text-[#8E8882]">
                {group.title}
              </p>
            )}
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
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none ${
                      active
                        ? 'bg-slate-900/[0.06] font-semibold text-slate-950 dark:bg-white/[0.08] dark:text-[#F5F3F1]'
                        : 'font-medium text-slate-600 hover:bg-slate-900/[0.035] hover:text-slate-950 dark:text-[#A5A09B] dark:hover:bg-white/[0.05] dark:hover:text-[#F5F3F1]'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? 'text-[#E25303] dark:text-[#F09A5A]' : 'text-slate-400 dark:text-[#7E7872]'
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
