import React from 'react';
import { Check } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** 无障碍名称，必填 */
  label: string;
  /** 显示在复选框右侧的可见文案，缺省同 label */
  children?: React.ReactNode;
  disabled?: boolean;
  className?: string;
}

/**
 * 受控复选框（button role=checkbox）：3px 圆角，14px/12px 标准排版
 */
export function Checkbox({
  checked,
  onChange,
  label,
  children,
  disabled = false,
  className,
}: CheckboxProps) {
  return (
    <label
      className={cn(
        'inline-flex items-start gap-2 select-none',
        disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
        className,
      )}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'mt-[2px] h-4 w-4 shrink-0 rounded-[4px] border flex items-center justify-center transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-light-active focus-visible:outline-offset-1',
          checked
            ? 'bg-primary border-primary text-white'
            : 'bg-surface border-border-control hover:border-primary',
        )}
      >
        {checked && <Check className="w-3 h-3" strokeWidth={3} />}
      </button>
      <span className="text-sm leading-5 text-ink-1">{children ?? label}</span>
    </label>
  );
}
