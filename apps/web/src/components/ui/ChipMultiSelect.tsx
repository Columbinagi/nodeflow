import React from 'react';
import { cn } from '../../lib/utils';

export interface ChipOption<T extends string> {
  value: T;
  label: React.ReactNode;
  disabled?: boolean;
  title?: string;
}

export interface ChipMultiSelectProps<T extends string> {
  options: ReadonlyArray<ChipOption<T>>;
  value: ReadonlyArray<T>;
  onChange: (next: T[]) => void;
  /** group 无障碍名称 */
  ariaLabel: string;
  disabled?: boolean;
  emptyText?: string;
  className?: string;
}

/**
 * 受控多选芯片组（button aria-pressed）：3px 圆角，12px 字号，选中采用浅蓝底蓝字
 */
export function ChipMultiSelect<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  disabled = false,
  emptyText = '暂无可选项',
  className,
}: ChipMultiSelectProps<T>) {
  const selected = new Set(value);

  const toggle = (optionValue: T) => {
    const next = new Set(selected);
    if (next.has(optionValue)) next.delete(optionValue);
    else next.add(optionValue);
    onChange(options.map((o) => o.value).filter((v) => next.has(v)));
  };

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn('flex flex-wrap gap-2', className)}
    >
      {options.length === 0 && (
        <span className="text-xs text-ink-2">{emptyText}</span>
      )}
      {options.map((option) => {
        const active = selected.has(option.value);
        const itemDisabled = disabled || Boolean(option.disabled);
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            disabled={itemDisabled}
            title={option.title}
            onClick={() => toggle(option.value)}
            className={cn(
              'h-7 px-2 rounded-[3px] border text-xs font-medium transition-colors inline-flex items-center gap-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-light-active focus-visible:outline-offset-1',
              active
                ? 'bg-primary-light text-primary border-primary-light-active'
                : 'bg-surface text-ink-1 border-border-control hover:bg-fill-0',
              itemDisabled && 'opacity-60 cursor-not-allowed',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
