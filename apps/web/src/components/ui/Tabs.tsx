import React, { useRef } from 'react';
import { cn } from '../../lib/utils';

export interface TabItem<T extends string> {
  value: T;
  label: React.ReactNode;
  disabled?: boolean;
}

export interface TabsProps<T extends string> {
  items: ReadonlyArray<TabItem<T>>;
  value: T;
  onChange: (value: T) => void;
  /** tablist 无障碍名称 */
  ariaLabel: string;
  /** 默认 line（2px #3250EB 底部指示线）；underline 为兼容别名；pill 降级为浅灰槽 3px 轻分段 */
  variant?: 'line' | 'underline' | 'pill';
  className?: string;
}

/**
 * 受控页签（role=tablist）：统一飞书项目线条式 Tabs，严禁实心蓝底大胶囊
 */
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  variant = 'line',
  className,
}: TabsProps<T>) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const isPill = variant === 'pill';

  const moveTo = (index: number) => {
    if (items.length === 0) return;
    const wrapped = (index + items.length) % items.length;
    const target = items[wrapped];
    if (!target || target.disabled) return;
    tabRefs.current[wrapped]?.focus();
    onChange(target.value);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const current = Math.max(
      0,
      items.findIndex((item) => item.value === value),
    );
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      moveTo(current + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      moveTo(current - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      moveTo(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      moveTo(items.length - 1);
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={cn(
        isPill
          ? 'inline-flex items-center gap-1 p-1 rounded-[3px] bg-fill-0'
          : 'inline-flex items-center gap-5',
        className,
      )}
    >
      {items.map((item, index) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={item.disabled}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(item.value)}
            className={cn(
              'inline-flex items-center gap-2 whitespace-nowrap text-sm leading-5 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-light-active focus-visible:outline-offset-1',
              isPill
                ? cn(
                    'h-6 px-3 rounded-[3px] text-xs',
                    active
                      ? 'bg-surface text-primary font-semibold'
                      : 'text-ink-2 font-normal hover:text-ink-0',
                  )
                : cn(
                    'h-10 px-0.5 border-b-2 -mb-px',
                    active
                      ? 'border-primary text-primary font-semibold'
                      : 'border-transparent text-ink-2 font-normal hover:text-ink-0',
                  ),
              item.disabled && 'opacity-50 cursor-not-allowed',
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
