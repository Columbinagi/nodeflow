import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '../../lib/utils';

export type ToastTone = 'success' | 'info' | 'warning' | 'error';

export interface ToastOptions {
  id?: string;
  title?: string;
  message: string;
  tone?: ToastTone;
  duration?: number;
}

interface ToastItem extends Required<Pick<ToastOptions, 'id' | 'message' | 'tone' | 'duration'>> {
  title?: string;
}

interface ToastContextValue {
  toast: (options: ToastOptions | string) => string;
  success: (message: string, title?: string) => string;
  info: (message: string, title?: string) => string;
  warning: (message: string, title?: string) => string;
  error: (message: string, title?: string) => string;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const TONE_META: Record<
  ToastTone,
  { icon: React.ComponentType<{ className?: string }>; iconClass: string; borderClass: string }
> = {
  success: {
    icon: CheckCircle2,
    iconClass: 'text-emerald-600',
    borderClass: 'border-emerald-200',
  },
  info: {
    icon: Info,
    iconClass: 'text-[#3250EB]',
    borderClass: 'border-border',
  },
  warning: {
    icon: AlertTriangle,
    iconClass: 'text-amber-600',
    borderClass: 'border-amber-200',
  },
  error: {
    icon: AlertCircle,
    iconClass: 'text-red-600',
    borderClass: 'border-red-200',
  },
};

let toastSeq = 0;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (options: ToastOptions | string): string => {
      const normalized: ToastOptions =
        typeof options === 'string' ? { message: options } : options;
      const id = normalized.id ?? `nf-toast-${Date.now()}-${++toastSeq}`;
      const tone = normalized.tone ?? 'info';
      const duration = normalized.duration ?? 2500;

      setItems((prev) => {
        const filtered = prev.filter((item) => item.id !== id);
        return [...filtered, { id, title: normalized.title, message: normalized.message, tone, duration }];
      });

      const existingTimer = timersRef.current.get(id);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
      }
      if (duration > 0) {
        const timer = window.setTimeout(() => {
          dismiss(id);
        }, duration);
        timersRef.current.set(id, timer);
      }
      return id;
    },
    [dismiss],
  );

  const success = useCallback(
    (message: string, title?: string) => toast({ message, title, tone: 'success' }),
    [toast],
  );
  const info = useCallback(
    (message: string, title?: string) => toast({ message, title, tone: 'info' }),
    [toast],
  );
  const warning = useCallback(
    (message: string, title?: string) => toast({ message, title, tone: 'warning' }),
    [toast],
  );
  const error = useCallback(
    (message: string, title?: string) => toast({ message, title, tone: 'error', duration: 3500 }),
    [toast],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ toast, success, info, warning, error, dismiss }}>
      {children}
      {typeof document !== 'undefined' &&
        items.length > 0 &&
        createPortal(
          <div
            aria-live="polite"
            aria-atomic="false"
            className="fixed top-4 left-1/2 -translate-x-1/2 z-[9999] pointer-events-none flex flex-col items-center gap-2 max-w-[90vw]"
          >
            {items.map((item) => {
              const meta = TONE_META[item.tone];
              const Icon = meta.icon;
              return (
                <div
                  key={item.id}
                  role={item.tone === 'error' ? 'alert' : 'status'}
                  className={cn(
                    'pointer-events-auto flex items-start gap-2.5 min-w-[240px] max-w-[440px] rounded-[6px] border bg-surface px-3.5 py-2.5 shadow-[var(--nf-shadow-elevated)]',
                    meta.borderClass,
                  )}
                >
                  <Icon className={cn('w-4 h-4 shrink-0 mt-0.5', meta.iconClass)} aria-hidden="true" />
                  <div className="flex-1 min-w-0">
                    {item.title && (
                      <div className="text-[13px] font-semibold text-ink-0 leading-snug">
                        {item.title}
                      </div>
                    )}
                    <div className="text-[13px] text-ink-0 leading-snug break-words">
                      {item.message}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="关闭提示"
                    onClick={() => dismiss(item.id)}
                    className="inline-flex items-center justify-center w-5 h-5 rounded-[3px] text-ink-muted hover:text-ink-0 hover:bg-fill-0 shrink-0 -mr-1"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>,
          document.body,
        )}
    </ToastContext.Provider>
  );
}

const NOOP_TOAST: ToastContextValue = {
  toast: () => '',
  success: () => '',
  info: () => '',
  warning: () => '',
  error: () => '',
  dismiss: () => undefined,
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) return NOOP_TOAST;
  return ctx;
}
