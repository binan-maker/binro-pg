import Link from 'next/link';
import { ArrowLeft, Layers } from 'lucide-react';

import { Surface } from '@/components/ui/surface';

export default function SubscriptionNotFound() {
  return (
    <Surface className="p-8 text-center">
      <Layers className="mx-auto h-9 w-9 text-slate-300" aria-hidden="true" />
      <h1 className="mt-3 text-base font-semibold text-slate-900">
        Subscription Not Found
      </h1>
      <p className="mt-1 text-xs text-slate-600">
        No subscription record matches the requested identifier.
      </p>
      <Link
        href="/subscriptions"
        className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-[#0F5C63] hover:text-[#0C4A50]"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Subscriptions
      </Link>
    </Surface>
  );
}
