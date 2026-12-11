'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import {
  Building2,
  FileClock,
  IndianRupee,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageCheck,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  Users,
  X,
} from 'lucide-react';

import { logoutAction } from '@/app/actions/auth';
import { Button } from '@/components/ui/button';
import { StatusTag } from '@/components/ui/surface';
import { cn } from '@/lib/utils';

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  stageTag?: string;
}

const NAV_ITEMS: NavItem[] = [
  {
    label: 'Overview',
    href: '/dashboard',
    icon: LayoutDashboard,
  },
  {
    label: 'Businesses',
    href: '/businesses',
    icon: Building2,
  },
  {
    label: 'Pending Owners',
    href: '/pending-owners',
    icon: UserCheck,
  },
  {
    label: 'Tenants',
    href: '/tenants',
    icon: Users,
  },
  {
    label: 'Subscription Plans',
    href: '/subscription-plans',
    icon: PackageCheck,
  },
  {
    label: 'Subscriptions',
    href: '/subscriptions',
    icon: Layers,
  },
  {
    label: 'Payments',
    href: '/payments',
    icon: IndianRupee,
  },
  {
    label: 'Audit Logs',
    href: '/audit-logs',
    icon: FileClock,
    stageTag: '15E',
  },
  {
    label: 'Settings',
    href: '/settings',
    icon: SlidersHorizontal,
    stageTag: '15F',
  },
];

interface AdminPortalShellProps {
  adminDisplayName: string;
  children: React.ReactNode;
}

export function AdminPortalShell({
  adminDisplayName,
  children,
}: AdminPortalShellProps) {
  const pathname = usePathname();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const activeItem =
    NAV_ITEMS.find(
      (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
    ) ?? NAV_ITEMS[0];

  const renderNavLinks = (onNavigate?: () => void) => (
    <nav aria-label="Primary administration navigation" className="space-y-1">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive =
          pathname === item.href || pathname.startsWith(`${item.href}/`);

        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={cn(
              'flex items-center justify-between gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors',
              isActive
                ? 'bg-[#EEF6F7] text-[#0F5C63] border border-[#0F5C63]/20'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-transparent',
            )}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Icon
                className={cn(
                  'h-4 w-4 shrink-0',
                  isActive ? 'text-[#0F5C63]' : 'text-slate-500',
                )}
              />
              <span className="truncate">{item.label}</span>
            </span>
            {item.stageTag ? (
              <StatusTag tone="neutral">{item.stageTag}</StatusTag>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-[#F8FAFC]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-[252px] lg:shrink-0 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#0F5C63] text-white">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-tight text-slate-900">
              BinRo PG Admin
            </p>
            <p className="truncate text-[11px] text-slate-500">
              Internal Operations
            </p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-4">
          {renderNavLinks()}
        </div>

        <div className="border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
          <p className="font-medium text-slate-700">Role Boundary</p>
          <p className="mt-0.5 font-mono text-[11px] text-slate-500">
            platform_admin · active
          </p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-[264px] max-w-[85vw] flex-col border-r border-slate-200 bg-white">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#0F5C63] text-white">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                </div>
                <span className="text-sm font-semibold text-slate-900">
                  BinRo PG Admin
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-4">
              {renderNavLinks(() => setMobileNavOpen(false))}
            </div>
          </aside>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden font-medium text-slate-500 sm:inline">
                BinRo PG Admin
              </span>
              <span className="hidden text-slate-300 sm:inline">/</span>
              <span className="truncate font-semibold text-slate-900">
                {activeItem?.label ?? 'Overview'}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium text-slate-900 leading-tight">
                {adminDisplayName}
              </p>
              <p className="font-mono text-[11px] text-slate-500">
                platform_admin
              </p>
            </div>
            <form action={logoutAction}>
              <Button type="submit" variant="outline" size="sm">
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Sign Out
              </Button>
            </form>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
