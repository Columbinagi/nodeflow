import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { Button } from './Button';

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

/** 右侧抽屉（贴边直角，飞书项目轻遮罩 + S4 阴影） */
export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
}: DrawerProps) {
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
      className="fixed inset-0 z-40 flex justify-end bg-[var(--nf-overlay-bg)]"
      onClick={onClose}
    >
      <aside
        className="w-[400px] max-w-[100vw] h-full bg-surface border-l border-border shadow-[var(--nf-shadow-drawer)] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border shrink-0">
          <div className="min-w-0">
            <div className="nf-sec-heading truncate">{title}</div>
            {subtitle && (
              <p className="mt-0.5 text-xs text-ink-2 truncate">{subtitle}</p>
            )}
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="关闭抽屉">
            <X className="w-4 h-4" />
          </Button>
        </div>
        <div className="flex-1 min-h-0 overflow-auto p-4">{children}</div>
        {footer && (
          <div className="px-4 py-3 bg-canvas-subtle border-t border-border shrink-0">{footer}</div>
        )}
      </aside>
    </div>
  );
}
