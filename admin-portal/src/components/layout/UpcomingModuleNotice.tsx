import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

import { StatusTag, Surface } from '@/components/ui/surface';

interface UpcomingModuleNoticeProps {
  title: string;
  stage: string;
  description: string;
}

export function UpcomingModuleNotice({
  title,
  stage,
  description,
}: UpcomingModuleNoticeProps) {
  return (
    <Surface className="p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">
            {title}
          </h1>
          <p className="mt-1 text-sm text-slate-600">{description}</p>
        </div>
        <StatusTag tone="brand">{stage}</StatusTag>
      </div>

      <div className="mt-6 border-t border-slate-200 pt-4">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0F5C63] hover:text-[#0C4A50]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Overview
        </Link>
      </div>
    </Surface>
  );
}
