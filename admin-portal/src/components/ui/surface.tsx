import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

export function Surface({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-lg border border-slate-200 bg-white',
        className,
      )}
      {...props}
    />
  );
}

const statusTagVariants = cva(
  'inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium tracking-wide whitespace-nowrap shrink-0',
  {
    variants: {
      tone: {
        neutral: 'border-slate-200 bg-slate-50 text-slate-600',
        brand: 'border-[#0F5C63]/20 bg-[#EEF6F7] text-[#0F5C63]',
        success: 'border-emerald-200 bg-emerald-50 text-[#16A34A]',
        warning: 'border-amber-200 bg-amber-50 text-[#D97706]',
        danger: 'border-red-200 bg-red-50 text-[#DC2626]',
      },
    },
    defaultVariants: {
      tone: 'neutral',
    },
  },
);

export interface StatusTagProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof statusTagVariants> {}

export function StatusTag({ className, tone, ...props }: StatusTagProps) {
  return (
    <span className={cn(statusTagVariants({ tone, className }))} {...props} />
  );
}

export function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('animate-pulse rounded bg-slate-200/70', className)}
      {...props}
    />
  );
}
