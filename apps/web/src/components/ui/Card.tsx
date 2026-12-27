import React from 'react';
import { cn } from '../../lib/utils';

/** NodeFlow v2 Card：白底、发丝级边框、10px 圆角、极轻轮廓 */
export function Card({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'bg-surface border border-border-card rounded-[10px]',
        className,
      )}
      {...props}
    />
  );
}
