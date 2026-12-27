import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { Button } from './Button';
import { cn } from '../../lib/utils';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  /** 对齐飞书项目 Modal 官方宽：sm=480 / md=640 / lg=800 / xl=1080 */
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

const DIALOG_SIZES: Record<NonNullable<DialogProps['size']>, string> = {
  sm: 'max-w-[480px]',
  md: 'max-w-[640px]',
  lg: 'max-w-[800px]',
  xl: 'max-w-[1080px]',
};

/** 飞书项目 Modal：12px 圆角（仅此大容器级）、轻遮罩 #888992 25%、16px 标题 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
}: DialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--nf-overlay-bg)] p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={cn(
          'w-full max-h-[calc(100vh-160px)] min-h-[232px] flex flex-col rounded-[12px] bg-surface border border-border shadow-panel overflow-hidden',
          DIALOG_SIZES[size],
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-6 pt-5 pb-4 border-b border-border shrink-0">
          <div>
            <h3 className="text-base font-semibold leading-6 text-ink-0">{title}</h3>
            {description && (
              <p className="mt-1 text-xs leading-5 text-ink-2">{description}</p>
            )}
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="关闭弹窗">
            <X className="w-4 h-4" />
          </Button>
        </div>
        {children && (
          <div className="flex-1 min-h-0 overflow-auto px-6 py-4 text-sm leading-5 text-ink-1">
            {children}
          </div>
        )}
        {footer && (
          <div className="flex items-center justify-end gap-3 px-6 py-4 bg-canvas-subtle border-t border-border shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
