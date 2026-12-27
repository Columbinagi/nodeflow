import React from 'react';
import { Check } from 'lucide-react';
import { cn } from '../../lib/utils';

/** 与种子数据语义色一致的选项调色板（离线内置，不依赖外部色板资源） */
export const OPTION_COLOR_PALETTE: readonly string[] = [
  '#64748B',
  '#3250EB',
  '#0F766E',
  '#3BB346',
  '#FC8800',
  '#F93920',
  '#6F5FF4',
  '#DB2777',
];

export interface ColorPaletteProps {
  value: string;
  onChange: (color: string) => void;
  /** radiogroup 无障碍名称 */
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
}

/** 受控单选调色板（role=radiogroup / radio）：3px 圆角 */
export function ColorPalette({
  value,
  onChange,
  ariaLabel,
  disabled = false,
  className,
}: ColorPaletteProps) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn('inline-flex items-center gap-2', className)}
    >
      {OPTION_COLOR_PALETTE.map((color) => {
        const active = color.toLowerCase() === value.toLowerCase();
        return (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={`颜色 ${color}`}
            title={color}
            disabled={disabled}
            onClick={() => onChange(color)}
            className={cn(
              'h-5 w-5 rounded-[3px] border flex items-center justify-center transition-transform focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-light-active focus-visible:outline-offset-1',
              active ? 'ring-2 ring-offset-1 ring-primary border-transparent' : 'border-black/10 hover:scale-110',
              disabled && 'opacity-60 cursor-not-allowed',
            )}
            style={{ backgroundColor: color }}
          >
            {active && <Check className="w-3 h-3 text-white" strokeWidth={3} />}
          </button>
        );
      })}
    </div>
  );
}
