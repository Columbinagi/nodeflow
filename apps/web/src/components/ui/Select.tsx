import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface SelectOptionItem {
  value: string;
  label: React.ReactNode;
  textLabel: string;
  disabled: boolean;
  groupLabel?: string;
}

export interface SelectProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    'onChange' | 'value' | 'defaultValue' | 'children'
  > {
  value?: string | number | readonly string[];
  defaultValue?: string | number | readonly string[];
  onChange?: (event: React.ChangeEvent<HTMLSelectElement>) => void;
  /** 开启后在首位渲染空值选项，用于受控清空 / 重置 */
  allowClear?: boolean;
  /** 清空选项 / 空值时的展示文案 */
  placeholder?: string;
  name?: string;
  required?: boolean;
  children?: React.ReactNode;
}

interface DropdownRect {
  top: number;
  left: number;
  minWidth: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

function extractNodeText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractNodeText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractNodeText(node.props.children);
  }
  return '';
}

function parseOptionChildren(
  children: React.ReactNode,
  groupLabel?: string,
  acc: SelectOptionItem[] = [],
): SelectOptionItem[] {
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;

    if (child.type === React.Fragment) {
      const fragProps = child.props as { children?: React.ReactNode };
      parseOptionChildren(fragProps.children, groupLabel, acc);
      return;
    }

    if (child.type === 'optgroup') {
      const optGroupProps = child.props as { label?: string; children?: React.ReactNode };
      parseOptionChildren(optGroupProps.children, optGroupProps.label ?? groupLabel, acc);
      return;
    }

    if (child.type === 'option') {
      const optProps = child.props as {
        value?: string | number | readonly string[];
        disabled?: boolean;
        children?: React.ReactNode;
      };
      const labelNode = optProps.children;
      const textLabel = extractNodeText(labelNode);
      const rawValue = optProps.value !== undefined ? optProps.value : textLabel;
      const value = Array.isArray(rawValue) ? rawValue.join(',') : String(rawValue);
      acc.push({
        value,
        label: labelNode ?? textLabel,
        textLabel: textLabel || value,
        disabled: Boolean(optProps.disabled),
        groupLabel,
      });
    }
  });
  return acc;
}

function createSelectChangeEvent(
  value: string,
  name?: string,
): React.ChangeEvent<HTMLSelectElement> {
  const target = { value, name: name ?? '' };
  return {
    target,
    currentTarget: target,
    type: 'change',
    bubbles: false,
    cancelable: false,
    defaultPrevented: false,
    eventPhase: 0,
    isTrusted: false,
    nativeEvent: new Event('change'),
    timeStamp: Date.now(),
    preventDefault: () => undefined,
    stopPropagation: () => undefined,
    isDefaultPrevented: () => false,
    isPropagationStopped: () => false,
    persist: () => undefined,
  } as unknown as React.ChangeEvent<HTMLSelectElement>;
}

function normalizeValue(val?: string | number | readonly string[]): string {
  if (val === undefined || val === null) return '';
  if (Array.isArray(val)) return val.length > 0 ? String(val[0]) : '';
  return String(val);
}

/**
 * 统一受控非原生下拉组件（React Portal 浮层 + 键盘导航 + 自动避让视口）
 * 高 32px、圆角 3px、14px 字号、白底灰边
 */
export const Select = React.forwardRef<HTMLButtonElement, SelectProps>(
  (
    {
      className,
      children,
      allowClear = false,
      placeholder = '请选择…',
      value,
      defaultValue,
      onChange,
      disabled = false,
      name,
      required,
      id,
      title,
      onKeyDown,
      onClick,
      type = 'button',
      ...rest
    },
    ref,
  ) => {
    const isControlled = value !== undefined;
    const [uncontrolledValue, setUncontrolledValue] = useState<string>(() =>
      normalizeValue(defaultValue),
    );
    const currentValue = isControlled ? normalizeValue(value) : uncontrolledValue;

    const [open, setOpen] = useState(false);
    const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
    const [rect, setRect] = useState<DropdownRect | null>(null);

    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const listRef = useRef<HTMLDivElement | null>(null);

    const setMergedRef = useCallback(
      (node: HTMLButtonElement | null) => {
        triggerRef.current = node;
        if (typeof ref === 'function') {
          ref(node);
        } else if (ref) {
          (ref as React.MutableRefObject<HTMLButtonElement | null>).current = node;
        }
      },
      [ref],
    );

    const options = useMemo<SelectOptionItem[]>(() => {
      const parsed = parseOptionChildren(children);
      if (allowClear) {
        const hasEmpty = parsed.some((opt) => opt.value === '');
        if (!hasEmpty) {
          return [
            {
              value: '',
              label: placeholder,
              textLabel: placeholder,
              disabled: false,
            },
            ...parsed,
          ];
        }
      }
      return parsed;
    }, [children, allowClear, placeholder]);

    const selectedOption = useMemo(
      () => options.find((opt) => opt.value === currentValue),
      [options, currentValue],
    );

    const updatePosition = useCallback(() => {
      const el = triggerRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const viewportW = window.innerWidth;
      const viewportH = window.innerHeight;
      const gap = 4;
      const margin = 8;
      const preferredMaxH = 264;
      const spaceBelow = viewportH - r.bottom - gap - margin;
      const spaceAbove = r.top - gap - margin;
      const estimatedH = Math.min(preferredMaxH, Math.max(44, options.length * 32 + 8));

      const flipUp = spaceBelow < Math.min(estimatedH, 160) && spaceAbove > spaceBelow;
      const maxHeight = Math.max(
        100,
        Math.min(preferredMaxH, flipUp ? spaceAbove : spaceBelow),
      );
      const minWidth = Math.min(Math.max(r.width, 120), viewportW - margin * 2);

      let left = r.left;
      if (left + minWidth > viewportW - margin) {
        left = Math.max(margin, viewportW - margin - minWidth);
      }
      if (left < margin) left = margin;

      const top = flipUp ? Math.max(margin, r.top - gap) : r.bottom + gap;

      setRect({
        top,
        left,
        minWidth,
        maxHeight,
        placement: flipUp ? 'top' : 'bottom',
      });
    }, [options.length]);

    const findFirstEnabled = useCallback(() => {
      return options.findIndex((opt) => !opt.disabled);
    }, [options]);

    const findNextEnabled = useCallback(
      (start: number, delta: 1 | -1) => {
        if (options.length === 0) return -1;
        let idx = start;
        for (let i = 0; i < options.length; i += 1) {
          idx = (idx + delta + options.length) % options.length;
          if (!options[idx]?.disabled) return idx;
        }
        return -1;
      },
      [options],
    );

    const openDropdown = useCallback(() => {
      if (disabled) return;
      const selIdx = options.findIndex((opt) => opt.value === currentValue && !opt.disabled);
      setHighlightedIndex(selIdx >= 0 ? selIdx : findFirstEnabled());
      setOpen(true);
    }, [disabled, options, currentValue, findFirstEnabled]);

    const closeDropdown = useCallback(() => {
      setOpen(false);
    }, []);

    const commitValue = useCallback(
      (opt: SelectOptionItem) => {
        if (opt.disabled) return;
        if (!isControlled) {
          setUncontrolledValue(opt.value);
        }
        onChange?.(createSelectChangeEvent(opt.value, name));
        setOpen(false);
        triggerRef.current?.focus();
      },
      [isControlled, onChange, name],
    );

    useLayoutEffect(() => {
      if (!open) return;
      updatePosition();
    }, [open, updatePosition]);

    useEffect(() => {
      if (!open) return;
      const onPointerDown = (e: MouseEvent) => {
        const target = e.target as Node;
        if (triggerRef.current?.contains(target)) return;
        if (listRef.current?.contains(target)) return;
        closeDropdown();
      };
      const onScrollOrResize = (e: Event) => {
        if (e.type === 'scroll' && listRef.current?.contains(e.target as Node)) {
          return;
        }
        const el = triggerRef.current;
        if (!el || !el.isConnected) {
          closeDropdown();
          return;
        }
        const r = el.getBoundingClientRect();
        if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) {
          closeDropdown();
          return;
        }
        updatePosition();
      };
      document.addEventListener('mousedown', onPointerDown);
      window.addEventListener('resize', onScrollOrResize);
      window.addEventListener('scroll', onScrollOrResize, true);
      return () => {
        document.removeEventListener('mousedown', onPointerDown);
        window.removeEventListener('resize', onScrollOrResize);
        window.removeEventListener('scroll', onScrollOrResize, true);
      };
    }, [open, closeDropdown, updatePosition]);

    useEffect(() => {
      if (!open || highlightedIndex < 0) return;
      const itemEl = listRef.current?.querySelector<HTMLElement>(
        `[data-option-index="${highlightedIndex}"]`,
      );
      itemEl?.scrollIntoView({ block: 'nearest' });
    }, [open, highlightedIndex]);

    const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
      onKeyDown?.(e);
      if (e.defaultPrevented || disabled) return;

      if (e.key === 'Escape') {
        if (open) {
          e.preventDefault();
          e.stopPropagation();
          closeDropdown();
        }
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (!open) {
          openDropdown();
        } else {
          setHighlightedIndex((prev) => findNextEnabled(prev, 1));
        }
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (!open) {
          openDropdown();
        } else {
          setHighlightedIndex((prev) => findNextEnabled(prev < 0 ? 0 : prev, -1));
        }
        return;
      }

      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (!open) {
          openDropdown();
        } else if (highlightedIndex >= 0 && options[highlightedIndex]) {
          commitValue(options[highlightedIndex]);
        }
        return;
      }

      if (e.key === 'Tab' && open) {
        closeDropdown();
      }
    };

    const handleTriggerClick = (e: React.MouseEvent<HTMLButtonElement>) => {
      onClick?.(e);
      if (e.defaultPrevented || disabled) return;
      if (open) {
        closeDropdown();
      } else {
        openDropdown();
      }
    };

    const displayLabel = selectedOption ? selectedOption.label : placeholder;
    const isPlaceholder = !selectedOption || (currentValue === '' && !selectedOption.textLabel);

    let lastGroup: string | undefined;

    return (
      <>
        <button
          ref={setMergedRef}
          id={id}
          type={type}
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-required={required}
          data-select-value={currentValue}
          disabled={disabled}
          title={title}
          onClick={handleTriggerClick}
          onKeyDown={handleTriggerKeyDown}
          className={cn(
            'h-8 inline-flex items-center justify-between gap-2 rounded-[6px] border border-border-control bg-surface px-3 pr-2.5 text-sm text-ink-0 transition-colors text-left',
            'hover:border-primary/60 focus:outline-none focus:border-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-light-active focus-visible:outline-offset-0',
            'cursor-pointer disabled:bg-fill-disabled disabled:border-border-disabled disabled:text-ink-disabled disabled:cursor-not-allowed',
            open && 'border-primary outline outline-2 outline-primary-light-active outline-offset-0',
            className,
          )}
          {...rest}
        >
          <span
            className={cn(
              'truncate flex-1 min-w-0',
              isPlaceholder && 'text-ink-muted',
            )}
          >
            {displayLabel}
          </span>
          <ChevronDown
            className={cn(
              'w-3.5 h-3.5 shrink-0 text-ink-muted transition-transform duration-150',
              open && 'rotate-180 text-primary',
            )}
            aria-hidden="true"
          />
        </button>

        {open &&
          rect &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              ref={listRef}
              role="listbox"
              aria-activedescendant={
                highlightedIndex >= 0 ? `nf-opt-${highlightedIndex}` : undefined
              }
              style={{
                position: 'fixed',
                top: rect.placement === 'bottom' ? rect.top : undefined,
                bottom: rect.placement === 'top' ? window.innerHeight - rect.top : undefined,
                left: rect.left,
                minWidth: rect.minWidth,
                maxHeight: rect.maxHeight,
                zIndex: 9999,
              }}
              className="overflow-y-auto rounded-[8px] border border-border bg-surface p-1 shadow-[var(--nf-shadow-elevated)]"
            >
              {options.length === 0 ? (
                <div className="px-2.5 py-2 text-xs text-ink-muted text-center">暂无可选项</div>
              ) : (
                options.map((opt, idx) => {
                  const isSelected = opt.value === currentValue;
                  const isHighlighted = idx === highlightedIndex;
                  const showGroupHeader =
                    opt.groupLabel !== undefined && opt.groupLabel !== lastGroup;
                  if (opt.groupLabel !== undefined) {
                    lastGroup = opt.groupLabel;
                  }
                  return (
                    <React.Fragment key={`${opt.value}-${idx}`}>
                      {showGroupHeader && (
                        <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-ink-muted select-none">
                          {opt.groupLabel}
                        </div>
                      )}
                      <button
                        id={`nf-opt-${idx}`}
                        type="button"
                        role="option"
                        data-option-index={idx}
                        data-value={opt.value}
                        aria-selected={isSelected}
                        disabled={opt.disabled}
                        onMouseEnter={() => {
                          if (!opt.disabled) setHighlightedIndex(idx);
                        }}
                        onMouseDown={(e) => {
                          e.preventDefault();
                        }}
                        onClick={() => commitValue(opt)}
                        className={cn(
                          'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[6px] text-left text-[13px] leading-5 transition-colors',
                          isSelected
                            ? 'bg-[#EEF2FD] text-[#3250EB] font-medium'
                            : isHighlighted
                              ? 'bg-fill-0 text-ink-0'
                              : 'text-ink-0 hover:bg-fill-0',
                          opt.disabled && 'opacity-45 cursor-not-allowed hover:bg-transparent',
                        )}
                      >
                        <span className="truncate flex-1 min-w-0">{opt.label}</span>
                        {isSelected && (
                          <Check className="w-3.5 h-3.5 shrink-0 text-[#3250EB]" aria-hidden="true" />
                        )}
                      </button>
                    </React.Fragment>
                  );
                })
              )}
            </div>,
            document.body,
          )}
      </>
    );
  },
);
Select.displayName = 'Select';
