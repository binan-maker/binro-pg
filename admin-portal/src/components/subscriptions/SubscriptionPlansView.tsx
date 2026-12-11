'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowRight, Info, PackageCheck } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { StatusTag, Surface } from '@/components/ui/surface';
import { formatCountIN, formatDateIST, formatINRFromPaise } from '@/lib/format';
import type { SubscriptionPlanItem } from '@/types/admin';

interface SubscriptionPlansViewProps {
  plans: SubscriptionPlanItem[];
}

function formatFeatureEntries(features: Record<string, unknown>): Array<[string, string]> {
  return Object.entries(features).map(([key, value]) => {
    const label = key.replaceAll('_', ' ');
    if (typeof value === 'boolean') {
      return [label, value ? 'Included' : 'Not included'];
    }
    if (typeof value === 'number') {
      return [label, formatCountIN(value)];
    }
    if (typeof value === 'string') {
      return [label, value];
    }
    return [label, JSON.stringify(value)];
  });
}

export function SubscriptionPlansView({ plans }: SubscriptionPlansViewProps) {
  const [showInactive, setShowInactive] = useState(true);

  const visiblePlans = showInactive
    ? plans
    : plans.filter((plan) => plan.is_active);

  const activeCount = plans.filter((p) => p.is_active).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Subscription Plans
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Active and archived INR subscription plans configured in the
            platform database ({formatCountIN(activeCount)} active of{' '}
            {formatCountIN(plans.length)} total).
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setShowInactive(true)}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                showInactive
                  ? 'bg-[#0F5C63] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Plans
            </button>
            <button
              type="button"
              onClick={() => setShowInactive(false)}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                !showInactive
                  ? 'bg-[#0F5C63] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Active Only
            </button>
          </div>

          <Link href="/subscriptions">
            <Button type="button" variant="outline" size="sm">
              Subscriptions
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </Link>
        </div>
      </div>

      <Surface className="p-4">
        <div className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-700">
          <Info
            className="mt-0.5 h-4 w-4 shrink-0 text-[#0F5C63]"
            aria-hidden="true"
          />
          <p>
            Subscription plans are displayed read-only from{' '}
            <span className="font-mono text-slate-900">
              public.subscription_plans
            </span>
            . Plan creation and price modification are deferred because no
            audited plan-management write RPC exists in the current database
            API.
          </p>
        </div>
      </Surface>

      {visiblePlans.length === 0 ? (
        <Surface className="px-6 py-14 text-center">
          <PackageCheck
            className="mx-auto h-8 w-8 text-slate-300"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-medium text-slate-900">
            No subscription plans match the current filter
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Try showing inactive plans or confirm plans are seeded in the
            database.
          </p>
        </Surface>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {visiblePlans.map((plan) => {
            const features = formatFeatureEntries(plan.features ?? {});

            return (
              <Surface key={plan.id} className="flex flex-col justify-between p-5">
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold text-slate-900">
                        {plan.name}
                      </h2>
                      <p className="mt-0.5 font-mono text-xs text-slate-500">
                        {plan.code}
                      </p>
                    </div>
                    <StatusTag tone={plan.is_active ? 'success' : 'neutral'}>
                      {plan.is_active ? 'Active' : 'Inactive'}
                    </StatusTag>
                  </div>

                  <p className="text-xs leading-relaxed text-slate-600">
                    {plan.description || 'No plan description recorded.'}
                  </p>

                  <div className="border-y border-slate-200 py-3">
                    <p className="text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                      {formatINRFromPaise(plan.price_paise)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 tabular-nums">
                      {formatCountIN(plan.billing_duration_days)} billing days ·{' '}
                      {formatCountIN(plan.trial_days)} default trial days ·{' '}
                      {plan.currency_code}
                    </p>
                  </div>

                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Configured Limits &amp; Features
                    </p>
                    {features.length === 0 ? (
                      <p className="mt-1.5 text-xs text-slate-500">
                        No structured feature flags recorded.
                      </p>
                    ) : (
                      <dl className="mt-2 space-y-1.5 text-xs">
                        {features.map(([key, value]) => (
                          <div
                            key={key}
                            className="flex items-center justify-between gap-2"
                          >
                            <dt className="capitalize text-slate-600">{key}</dt>
                            <dd className="font-mono font-medium text-slate-900 tabular-nums">
                              {value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </div>
                </div>

                <div className="mt-5 border-t border-slate-200 pt-3 text-[11px] text-slate-500 tabular-nums">
                  Created {formatDateIST(plan.created_at)} · Updated{' '}
                  {formatDateIST(plan.updated_at)}
                </div>
              </Surface>
            );
          })}
        </div>
      )}
    </div>
  );
}
