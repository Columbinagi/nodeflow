import React from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { cn } from '../../lib/utils';

export type AlertTone = 'info' | 'success' | 'warning' | 'error';

export interface AlertProps {
  tone?: AlertTone;
  title?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

/** 统一提示条：操作结果 / 校验错误 / 风险警示（飞书项目 6px 圆角） */
export function Alert({ tone = 'info', title, children, className }: AlertProps) {
  const styles: Record<AlertTone, { box: string; icon: React.ReactNode }> = {
    info: {
      box: 'bg-primary-light border-primary-light-hover text-ink-0',
      icon: <Info className="w-4 h-4 shrink-0 text-primary" />,
    },
    success: {
      box: 'bg-success-bg border-success/30 text-ink-0',
      icon: <CheckCircle2 className="w-4 h-4 shrink-0 text-success" />,
    },
    warning: {
      box: 'bg-warning-bg border-warning/30 text-ink-0',
      icon: <AlertTriangle className="w-4 h-4 shrink-0 text-warning" />,
    },
    error: {
      box: 'bg-danger-bg border-danger/30 text-ink-0',
      icon: <XCircle className="w-4 h-4 shrink-0 text-danger" />,
    },
  };

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'rounded-[6px] border px-3 py-2 text-xs leading-5 flex items-start gap-2',
        styles[tone].box,
        className,
      )}
    >
      <span className="mt-0.5">{styles[tone].icon}</span>
      <div className="min-w-0 space-y-1">
        {title && <div className="font-semibold text-ink-0">{title}</div>}
        <div className="text-ink-1">{children}</div>
      </div>
    </div>
  );
}
