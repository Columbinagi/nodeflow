import React from 'react';
import { cn } from '../../lib/utils';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: 'neutral' | 'blue' | 'green' | 'red' | 'amber' | 'violet' | 'navy';
}

/** 统一标签 Tag：高 20px、6px 圆角、无硬描边柔和浅彩底 */
export function Badge({
  className,
  tone = 'neutral',
  children,
  ...props
}: BadgeProps) {
  const tones: Record<NonNullable<BadgeProps['tone']>, string> = {
    neutral: 'bg-fill-0 text-ink-1 border-transparent',
    navy: 'bg-primary-light text-primary border-transparent',
    blue: 'bg-primary-light text-primary border-transparent',
    green: 'bg-success-bg text-[#25772F] border-transparent',
    red: 'bg-danger-bg text-[#D52515] border-transparent',
    amber: 'bg-warning-bg text-[#B85A00] border-transparent',
    violet: 'bg-[#F5F0FE] text-[#5A45D6] border-transparent',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 h-5 px-2 rounded-[6px] text-xs font-medium border border-transparent whitespace-nowrap leading-4',
        tones[tone],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}
