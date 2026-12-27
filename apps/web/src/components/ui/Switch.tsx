import React from 'react';
import { cn } from '../../lib/utils';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** 无障碍名称，必填以保证读屏器与 hover 提示可辨识 */
  label: string;
  disabled?: boolean;
  className?: string;
}

/**
 * 受控开关（button role=switch）：轻质感 32×18px 轨道、14px 白球
 */
export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
  className,
}: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-light-active focus-visible:outline-offset-1',
        checked ? 'bg-primary border-primary' : 'bg-fill-1 border-transparent',
        disabled && 'opacity-50 cursor-not-allowed',
        className,
      )}
    >
      <span
        className={cn(
          'inline-block h-[14px] w-[14px] rounded-full bg-surface shadow-sm transform transition-transform',
          checked ? 'translate-x-[15px]' : 'translate-x-[1px]',
        )}
      />
    </button>
  );
}
