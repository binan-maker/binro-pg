import Link from 'next/link';
import { ArrowLeft, Building2 } from 'lucide-react';

import { Surface } from '@/components/ui/surface';

export default function BusinessNotFoundPage() {
  return (
    <Surface className="p-7">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-500">
          <Building2 className="h-5 w-5" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-base font-semibold text-slate-900">
            Business Not Found
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            No business record matches the provided identifier.
          </p>
          <Link
            href="/businesses"
            className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-[#0F5C63] hover:text-[#0C4A50]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Return to Businesses Directory
          </Link>
        </div>
      </div>
    </Surface>
  );
}
