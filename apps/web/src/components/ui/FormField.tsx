import React from 'react';
import { cn } from '../../lib/utils';

export interface FormFieldProps {
  label: string;
  /** 字段说明（显示在控件下方） */
  hint?: React.ReactNode;
  /** 校验错误（显示在最下方并高亮） */
  error?: string;
  required?: boolean;
  /** 关联的控件 id（原生 input/textarea 使用；自绘按钮控件由自身 aria-label 提供） */
  htmlFor?: string;
  /** 标题行右侧附加内容，如锁定标识 */
  trailing?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

/** 表单项统一外观：12px 标签 + 8px 间距 + 控件 + 12px 提示/错误 */
export function FormField({
  label,
  hint,
  error,
  required = false,
  htmlFor,
  trailing,
  children,
  className,
}: FormFieldProps) {
  return (
    <div className={cn('space-y-2 min-w-0', className)}>
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={htmlFor}
          className="text-xs font-medium text-ink-1 inline-flex items-center gap-1 min-w-0"
        >
          <span className="truncate">{label}</span>
          {required && <span className="text-danger">*</span>}
        </label>
        {trailing}
      </div>
      {children}
      {error ? (
        <p className="text-xs font-medium text-danger leading-4">{error}</p>
      ) : hint ? (
        <p className="text-xs text-ink-2 leading-4">{hint}</p>
      ) : null}
    </div>
  );
}
