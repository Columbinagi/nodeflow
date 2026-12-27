import React from 'react';
import { cn } from '../../lib/utils';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'primary-soft'
  | 'ghost'
  | 'danger'
  | 'danger-soft'
  | 'outline';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'icon';
}

/**
 * 飞书项目 5 级 Button 体系：
 * - primary: 实心主色 #3250EB（同一工具条限 1 个）
 * - secondary: 白底灰边 #D0D3D6
 * - primary-soft: 浅底蓝字 #EEF2FD / #3250EB
 * - ghost: 无框透明底深灰字（工具栏专用）
 * - danger / danger-soft: 实心红 / 浅红底红字
 * - outline: 兼容别名，映射为白底主色字淡蓝边
 * 圆角严格 3px，默认高 32px（紧凑行内 sm 为 24px）
 */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'secondary', size = 'md', type = 'button', ...props }, ref) => {
    const variants: Record<ButtonVariant, string> = {
      primary:
        'bg-primary text-white border border-primary hover:bg-primary-hover active:bg-primary-active',
      secondary:
        'bg-surface text-ink-1 border border-border-control hover:bg-fill-0 hover:text-ink-0',
      'primary-soft':
        'bg-primary-light text-primary border border-transparent hover:bg-primary-light-hover active:bg-primary-light-active',
      outline:
        'bg-surface text-primary border border-primary-light-active hover:bg-primary-light',
      ghost:
        'bg-transparent text-ink-1 border border-transparent hover:bg-fill-0 hover:text-ink-0',
      danger:
        'bg-danger text-white border border-danger hover:bg-danger-hover',
      'danger-soft':
        'bg-danger-bg text-danger border border-transparent hover:bg-[#FEDDD2]',
    };

    const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
      sm: 'h-6 px-2 text-xs rounded-[6px] gap-1',
      md: 'h-8 px-3 text-sm rounded-[6px] gap-2',
      icon: 'h-8 w-8 p-0 rounded-[6px] justify-center',
    };

    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          'inline-flex items-center font-medium transition-colors whitespace-nowrap select-none disabled:opacity-50 disabled:pointer-events-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-light-active focus-visible:outline-offset-1',
          variants[variant],
          sizes[size],
          className,
        )}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';
