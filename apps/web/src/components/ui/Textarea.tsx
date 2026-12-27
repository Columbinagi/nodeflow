import React from 'react';
import { cn } from '../../lib/utils';

/** 统一多行文本框：圆角 6px、14px 字号、最大高 312px 内滚动 */
export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'w-full min-h-[72px] max-h-[312px] rounded-[6px] border border-border-control bg-surface px-3 py-2 text-sm leading-5 text-ink-0 placeholder:text-ink-faint transition-colors focus:outline-none focus:border-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-light-active focus-visible:outline-offset-0 disabled:bg-fill-disabled disabled:border-border-disabled disabled:text-ink-disabled disabled:cursor-not-allowed resize-y',
      className,
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';
