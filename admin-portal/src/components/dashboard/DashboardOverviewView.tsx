'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import {
  Building2,
  Clock,
  CreditCard,
  Layers,
  RefreshCw,
  UserCheck,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { StatusTag, Surface } from '@/components/ui/surface';
import { formatCountIN, formatDateTimeIST } from '@/lib/format';
import type { PortalOverviewMetrics } from '@/types/admin';

interface DashboardOverviewViewProps {
  overview: PortalOverviewMetrics;
}

interface StatCellProps {
  label: string;
  value: number;
  tone?: 'default' | 'brand' | 'success' | 'warning' | 'danger';
  hint?: string;
}

function StatCell({
  label,
  value,
  tone = 'default',
  hint,
}: StatCellProps) {
  const valueColor =
    tone === 'brand'
      ? 'text-[#0F5C63]'
      : tone === 'success'
        ? 'text-[#16A34A]'
        : tone === 'warning'
          ? 'text-[#D97706]'
          : tone === 'danger'
            ? 'text-[#DC2626]'
            : 'text-slate-900';

  return (
    <div className="px-5 py-4">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p
        className={`mt-1.5 font-mono text-2xl font-semibold tracking-tight tabular-nums ${valueColor}`}
      >
        {formatCountIN(value)}
      </p>
      {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function DashboardOverviewView({ overview }: DashboardOverviewViewProps) {
  const router = useRouter();
  const [isRefreshing, startTransition] = useTransition();

  const isDatabaseEmpty =
    overview.total_businesses === 0 &&
    overview.pending_owner_onboarding === 0 &&
    overview.payments_awaiting_verification === 0 &&
    overview.active_subscriptions === 0 &&
    overview.trial_subscriptions === 0;

  return (
    <div className="space-y-6">
      {/* Page Title & Snapshot Timestamp */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Platform Overview
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Live database summary across businesses, owner onboarding, and subscriptions.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span className="font-mono tabular-nums">
              {formatDateTimeIST(overview.generated_at)}
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isRefreshing}
            onClick={() => {
              startTransition(() => {
                router.refresh();
              });
            }}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {isRefreshing ? 'Refreshing...' : 'Refresh'}
          </Button>
        </div>
      </div>

      {isDatabaseEmpty ? (
        <Surface className="p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                No platform records yet
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                The connected BinRo PG database currently has zero registered businesses, onboarding requests, subscriptions, or payment records. Metrics below will update automatically as businesses are created.
              </p>
            </div>
            <StatusTag tone="brand">Connected</StatusTag>
          </div>
        </Surface>
      ) : null}

      {/* Priority Operational Queues */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Surface className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[#EEF6F7] text-[#0F5C63]">
                <UserCheck className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Owner Onboarding Queue
                </h2>
                <p className="text-xs text-slate-500">
                  Pending verification, link sent, or verified awaiting claim
                </p>
              </div>
            </div>
            <StatusTag
              tone={
                overview.pending_owner_onboarding > 0 ? 'warning' : 'neutral'
              }
            >
              {overview.pending_owner_onboarding > 0 ? 'Action Queue' : 'Clear'}
            </StatusTag>
          </div>
          <p className="mt-4 font-mono text-3xl font-semibold tracking-tight tabular-nums text-slate-900">
            {formatCountIN(overview.pending_owner_onboarding)}
          </p>
        </Surface>

        <Surface className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[#EEF6F7] text-[#0F5C63]">
                <CreditCard className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Payments Awaiting Verification
                </h2>
                <p className="text-xs text-slate-500">
                  Recorded or pending verification subscription payments
                </p>
              </div>
            </div>
            <StatusTag
              tone={
                overview.payments_awaiting_verification > 0
                  ? 'warning'
                  : 'neutral'
              }
            >
              {overview.payments_awaiting_verification > 0
                ? 'Needs Review'
                : 'Clear'}
            </StatusTag>
          </div>
          <p className="mt-4 font-mono text-3xl font-semibold tracking-tight tabular-nums text-slate-900">
            {formatCountIN(overview.payments_awaiting_verification)}
          </p>
        </Surface>
      </div>

      {/* Businesses Breakdown */}
      <Surface>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-[#0F5C63]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">
              Businesses Directory Summary
            </h2>
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            Total: {formatCountIN(overview.total_businesses)}
          </span>
        </div>
        <div className="grid grid-cols-2 divide-y divide-slate-200 sm:grid-cols-5 sm:divide-x sm:divide-y-0">
          <StatCell
            label="Total Businesses"
            value={overview.total_businesses}
            tone="brand"
          />
          <StatCell
            label="Active"
            value={overview.active_businesses}
            tone="success"
          />
          <StatCell
            label="Pending Owner"
            value={overview.pending_owner_businesses}
            tone="warning"
          />
          <StatCell
            label="Suspended"
            value={overview.suspended_businesses}
            tone={overview.suspended_businesses > 0 ? 'danger' : 'default'}
          />
          <StatCell label="Archived" value={overview.archived_businesses} />
        </div>
      </Surface>

      {/* Subscriptions Breakdown */}
      <Surface>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#0F5C63]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">
              Subscription Entitlement Snapshot
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            Includes clock-evaluated expiry
          </span>
        </div>
        <div className="grid grid-cols-2 divide-y divide-slate-200 sm:grid-cols-5 sm:divide-x sm:divide-y-0">
          <StatCell
            label="Active"
            value={overview.active_subscriptions}
            tone="success"
          />
          <StatCell
            label="Trial"
            value={overview.trial_subscriptions}
            tone="brand"
          />
          <StatCell
            label="Expired"
            value={overview.expired_subscriptions}
            tone={overview.expired_subscriptions > 0 ? 'warning' : 'default'}
          />
          <StatCell label="Pending" value={overview.pending_subscriptions} />
          <StatCell
            label="Suspended"
            value={overview.suspended_subscriptions}
            tone={overview.suspended_subscriptions > 0 ? 'danger' : 'default'}
          />
        </div>
      </Surface>
    </div>
  );
}
