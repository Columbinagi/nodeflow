import React from 'react';
import { cn } from '../../lib/utils';

/** 统一单行输入框：高 32px、圆角 6px、14px 字号、白底轻描边 */
export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      'h-8 w-full rounded-[6px] border border-border-control bg-surface px-3 text-sm text-ink-0 placeholder:text-ink-faint transition-colors focus:outline-none focus:border-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-light-active focus-visible:outline-offset-0 disabled:bg-fill-disabled disabled:border-border-disabled disabled:text-ink-disabled disabled:cursor-not-allowed',
      className,
    )}
    {...props}
  />
));
Input.displayName = 'Input';
