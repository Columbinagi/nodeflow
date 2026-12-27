import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  X,
} from 'lucide-react';
import { cn } from '../../lib/utils';

export interface DatePickerProps {
  value?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  allowClear?: boolean;
  id?: string;
  'aria-label'?: string;
  className?: string;
  size?: 'sm' | 'default';
  min?: string;
  max?: string;
  defaultOpen?: boolean;
  onClose?: () => void;
}

interface PopoverPos {
  top: number;
  left: number;
  placement: 'bottom' | 'top';
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatYmd(year: number, monthZeroBased: number, day: number): string {
  return `${year}-${pad2(monthZeroBased + 1)}-${pad2(day)}`;
}

function parseYmd(value?: string): { year: number; month: number; day: number } | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function getTodayYmd(): string {
  const now = new Date();
  return formatYmd(now.getFullYear(), now.getMonth(), now.getDate());
}

interface CalendarCell {
  dateStr: string;
  day: number;
  inCurrentMonth: boolean;
}

function buildCalendarGrid(year: number, monthZeroBased: number): CalendarCell[] {
  const firstDay = new Date(year, monthZeroBased, 1);
  // 周一为 0，周日为 6
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthZeroBased + 1, 0).getDate();
  const prevMonthDays = new Date(year, monthZeroBased, 0).getDate();

  const cells: CalendarCell[] = [];

  for (let i = startOffset - 1; i >= 0; i -= 1) {
    const d = prevMonthDays - i;
    const prevDate = new Date(year, monthZeroBased - 1, d);
    cells.push({
      dateStr: formatYmd(prevDate.getFullYear(), prevDate.getMonth(), prevDate.getDate()),
      day: d,
      inCurrentMonth: false,
    });
  }

  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push({
      dateStr: formatYmd(year, monthZeroBased, d),
      day: d,
      inCurrentMonth: true,
    });
  }

  let nextDay = 1;
  while (cells.length < 42) {
    const nextDate = new Date(year, monthZeroBased + 1, nextDay);
    cells.push({
      dateStr: formatYmd(nextDate.getFullYear(), nextDate.getMonth(), nextDate.getDate()),
      day: nextDay,
      inCurrentMonth: false,
    });
    nextDay += 1;
  }

  return cells;
}

/**
 * 统一受控日期选择器（React Portal 日历浮层，输出标准 YYYY-MM-DD）
 */
export function DatePicker({
  value = '',
  onChange,
  placeholder = '选择日期',
  disabled = false,
  readOnly = false,
  allowClear = true,
  id,
  'aria-label': ariaLabel,
  className,
  size = 'default',
  min,
  max,
  defaultOpen = false,
  onClose,
}: DatePickerProps) {
  const normalizedValue = value ? value.slice(0, 10) : '';
  const todayStr = useMemo(() => getTodayYmd(), []);

  const initialParsed = parseYmd(normalizedValue) ?? parseYmd(todayStr)!;
  const [open, setOpen] = useState<boolean>(defaultOpen && !disabled && !readOnly);
  const [viewYear, setViewYear] = useState<number>(initialParsed.year);
  const [viewMonth, setViewMonth] = useState<number>(initialParsed.month);
  const [pos, setPos] = useState<PopoverPos | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const closePopover = useCallback(() => {
    setOpen(false);
    onClose?.();
  }, [onClose]);

  const openPopover = useCallback(() => {
    if (disabled || readOnly) return;
    const target = parseYmd(normalizedValue) ?? parseYmd(todayStr)!;
    setViewYear(target.year);
    setViewMonth(target.month);
    setOpen(true);
  }, [disabled, readOnly, normalizedValue, todayStr]);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const popW = 268;
    const popH = 312;
    const gap = 4;
    const margin = 8;
    const spaceBelow = window.innerHeight - r.bottom - gap - margin;
    const spaceAbove = r.top - gap - margin;
    const flipUp = spaceBelow < popH && spaceAbove > spaceBelow;

    let left = r.left;
    if (left + popW > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - margin - popW);
    }
    if (left < margin) left = margin;

    const top = flipUp ? Math.max(margin, r.top - gap) : r.bottom + gap;
    setPos({ top, left, placement: flipUp ? 'top' : 'bottom' });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      closePopover();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closePopover();
        triggerRef.current?.focus();
      }
    };
    const onScrollOrResize = () => {
      const el = triggerRef.current;
      if (!el || !el.isConnected) {
        closePopover();
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) {
        closePopover();
        return;
      }
      updatePosition();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open, closePopover, updatePosition]);

  const cells = useMemo(
    () => buildCalendarGrid(viewYear, viewMonth),
    [viewYear, viewMonth],
  );

  const isDateDisabled = useCallback(
    (dateStr: string) => {
      if (min && dateStr < min.slice(0, 10)) return true;
      if (max && dateStr > max.slice(0, 10)) return true;
      return false;
    },
    [min, max],
  );

  const shiftMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  const shiftYear = (delta: number) => {
    setViewYear((y) => y + delta);
  };

  const handleSelectDate = (dateStr: string) => {
    if (isDateDisabled(dateStr)) return;
    onChange(dateStr);
    closePopover();
    triggerRef.current?.focus();
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange('');
    closePopover();
  };

  const canClear = allowClear && Boolean(normalizedValue) && !disabled && !readOnly;
  const todayDisabled = isDateDisabled(todayStr);

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => {
          if (open) closePopover();
          else openPopover();
        }}
        className={cn(
          'inline-flex items-center justify-between gap-1.5 rounded-[6px] border border-border-control bg-surface px-2.5 text-left transition-colors tabular-nums',
          size === 'sm' ? 'h-7 text-xs' : 'h-8 text-sm',
          'hover:border-primary/60 focus:outline-none focus:border-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-light-active focus-visible:outline-offset-0',
          open && 'border-primary outline outline-2 outline-primary-light-active outline-offset-0',
          disabled || readOnly
            ? 'bg-fill-disabled border-border-disabled text-ink-disabled cursor-not-allowed'
            : 'cursor-pointer text-ink-0',
          className,
        )}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0 flex-1">
          <Calendar className="w-3.5 h-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
          <span
            className={cn(
              'truncate',
              !normalizedValue && 'text-ink-muted',
            )}
          >
            {normalizedValue || placeholder}
          </span>
        </span>
        {canClear && (
          <span
            role="button"
            tabIndex={-1}
            aria-label="清空日期"
            onClick={handleClear}
            className="inline-flex items-center justify-center w-4 h-4 rounded-[4px] text-ink-muted hover:text-ink-0 hover:bg-fill-1 shrink-0"
          >
            <X className="w-3 h-3" />
          </span>
        )}
      </button>

      {open &&
        pos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="选择日期"
            style={{
              position: 'fixed',
              top: pos.placement === 'bottom' ? pos.top : undefined,
              bottom: pos.placement === 'top' ? window.innerHeight - pos.top : undefined,
              left: pos.left,
              width: 268,
              zIndex: 9999,
            }}
            className="rounded-[8px] border border-border bg-surface p-3 shadow-[var(--nf-shadow-elevated)] select-none"
          >
            {/* 头部年月导航 */}
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  aria-label="上一年"
                  onClick={() => shiftYear(-1)}
                  className="inline-flex items-center justify-center w-6 h-6 rounded-[6px] text-ink-muted hover:text-ink-0 hover:bg-fill-0 transition-colors"
                >
                  <ChevronsLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="上个月"
                  onClick={() => shiftMonth(-1)}
                  className="inline-flex items-center justify-center w-6 h-6 rounded-[6px] text-ink-muted hover:text-ink-0 hover:bg-fill-0 transition-colors"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="text-sm font-semibold text-ink-0 tabular-nums">
                {viewYear}-{pad2(viewMonth + 1)}
              </div>

              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  aria-label="下个月"
                  onClick={() => shiftMonth(1)}
                  className="inline-flex items-center justify-center w-6 h-6 rounded-[6px] text-ink-muted hover:text-ink-0 hover:bg-fill-0 transition-colors"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="下一年"
                  onClick={() => shiftYear(1)}
                  className="inline-flex items-center justify-center w-6 h-6 rounded-[6px] text-ink-muted hover:text-ink-0 hover:bg-fill-0 transition-colors"
                >
                  <ChevronsRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* 星期表头 */}
            <div className="grid grid-cols-7 mb-1">
              {WEEKDAYS.map((wd) => (
                <div
                  key={wd}
                  className="h-6 flex items-center justify-center text-[11px] font-medium text-ink-muted"
                >
                  {wd}
                </div>
              ))}
            </div>

            {/* 日期网格（固定 6 行 × 7 列） */}
            <div className="grid grid-cols-7 gap-y-0.5">
              {cells.map((cell) => {
                const isSelected = cell.dateStr === normalizedValue;
                const isToday = cell.dateStr === todayStr;
                const cellDisabled = isDateDisabled(cell.dateStr);
                return (
                  <button
                    key={cell.dateStr}
                    type="button"
                    disabled={cellDisabled}
                    onClick={() => handleSelectDate(cell.dateStr)}
                    className={cn(
                      'h-7 w-7 mx-auto flex items-center justify-center rounded-[6px] text-xs tabular-nums transition-colors',
                      isSelected
                        ? 'bg-[#3250EB] text-white font-medium'
                        : isToday
                          ? 'ring-1 ring-inset ring-[#3250EB] text-[#3250EB] font-medium hover:bg-[#EEF2FD]'
                          : cell.inCurrentMonth
                            ? 'text-ink-0 hover:bg-fill-0'
                            : 'text-ink-faint hover:bg-fill-0',
                      cellDisabled && 'opacity-35 cursor-not-allowed hover:bg-transparent',
                    )}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            {/* 底部快捷栏 */}
            <div className="flex items-center justify-between mt-2 pt-2 border-t border-border">
              <button
                type="button"
                disabled={todayDisabled}
                onClick={() => handleSelectDate(todayStr)}
                className="text-xs font-medium text-[#3250EB] hover:underline disabled:opacity-40 disabled:no-underline disabled:cursor-not-allowed"
              >
                今天
              </button>
              {allowClear && (
                <button
                  type="button"
                  onClick={() => {
                    onChange('');
                    closePopover();
                    triggerRef.current?.focus();
                  }}
                  className="text-xs text-ink-muted hover:text-ink-0"
                >
                  清空
                </button>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
