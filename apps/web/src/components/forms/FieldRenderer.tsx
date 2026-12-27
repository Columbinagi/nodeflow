import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Archive,
  ExternalLink,
  Link2,
  Lock,
  Paperclip,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  FieldDef,
  NumberFormat,
  OptionDef,
  User,
  WorkItemInstance,
} from '@nodeflow/domain';
import { cn } from '../../lib/utils';
import { DatePicker, Select } from '../ui';

export interface AttachmentMeta {
  id: string;
  name: string;
  size: number;
  type: string;
  uploadedAt: string;
}

export interface DateRangeValue {
  start?: string;
  end?: string;
}

export interface FieldRendererProps {
  field: FieldDef;
  value: unknown;
  onChange: (val: unknown) => void;
  readOnly?: boolean;
  locked?: boolean;
  archived?: boolean;
  required?: boolean;
  error?: string;
  users?: User[];
  instances?: WorkItemInstance[];
  compact?: boolean;
  hideLabel?: boolean;
}

/** 数字展示格式化（严格保持原值存储） */
export function formatNumberDisplay(val: unknown, fmt?: NumberFormat): string {
  if (val === undefined || val === null || val === '') return '';
  const raw = Number(val);
  if (Number.isNaN(raw)) return String(val);

  let scaled = raw;
  let autoSuffix = '';
  if (fmt?.scale === 'percent') {
    scaled = raw * 100;
    autoSuffix = '%';
  } else if (fmt?.scale === 'thousand') {
    scaled = raw / 1000;
    autoSuffix = '千';
  } else if (fmt?.scale === 'ten_thousand') {
    scaled = raw / 10000;
    autoSuffix = '万';
  }

  const decimals = fmt?.decimals ?? 0;
  const fixed = scaled.toFixed(decimals);
  const [intPart, decPart] = fixed.split('.');
  const formattedInt =
    fmt?.thousandSeparator === false
      ? intPart!
      : intPart!.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const body = decPart !== undefined ? `${formattedInt}.${decPart}` : formattedInt;
  return `${fmt?.prefix ?? ''}${body}${fmt?.suffix ?? autoSuffix}`;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function sortedOptions(options: OptionDef[]): OptionDef[] {
  return [...options].sort((a, b) => a.sortOrder - b.sortOrder);
}

/**
 * 通用结构化字段渲染与编辑器（支持一期全部 13+1 核心类型）
 * - 选项值严格使用不可变 optionId
 * - multi_select 支持 exclusive 排他互斥
 * - 严格尊重 readOnly / locked / archived
 */
export function FieldRenderer({
  field,
  value,
  onChange,
  readOnly = false,
  locked = false,
  archived = false,
  required = false,
  error,
  users = [],
  instances = [],
  compact = false,
  hideLabel = false,
}: FieldRendererProps) {
  const [numberFocused, setNumberFocused] = useState(false);
  const disabled = readOnly || locked || archived;

  const inputBase = cn(
    'w-full rounded-lg border text-[12.5px] text-ink bg-white transition-colors',
    'focus:outline-none focus:ring-2 focus:ring-accent/30 focus:border-accent',
    disabled
      ? 'bg-slate-50 text-ink-secondary border-slate-200 cursor-not-allowed'
      : 'border-border hover:border-slate-300',
    error && 'border-red-400 focus:ring-red-200',
    compact ? 'h-7 px-2 text-xs' : 'h-8 px-2.5',
  );

  const toggleMultiOption = (opt: OptionDef) => {
    if (disabled) return;
    const current = Array.isArray(value) ? [...(value as string[])] : [];
    const exists = current.includes(opt.optionId);
    if (exists) {
      onChange(current.filter((id) => id !== opt.optionId));
      return;
    }
    if (opt.exclusive) {
      // 排他选项：清空其余选项
      onChange([opt.optionId]);
      return;
    }
    // 选择非排他选项时自动移除排他选项
    const exclusiveIds = new Set(
      field.options.filter((o) => o.exclusive).map((o) => o.optionId),
    );
    const cleaned = current.filter((id) => !exclusiveIds.has(id));
    onChange([...cleaned, opt.optionId]);
  };

  const handleAttachmentPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const existing: AttachmentMeta[] = Array.isArray(value)
      ? (value as AttachmentMeta[])
      : [];
    const added: AttachmentMeta[] = Array.from(files).map((f) => ({
      id: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: f.name,
      size: f.size,
      type: f.type || 'application/octet-stream',
      uploadedAt: new Date().toISOString(),
    }));
    onChange([...existing, ...added]);
    e.target.value = '';
  };

  const renderControl = () => {
    switch (field.dataType) {
      case 'text':
        return (
          <input
            type="text"
            className={inputBase}
            disabled={disabled}
            value={typeof value === 'string' ? value : value == null ? '' : String(value)}
            placeholder={disabled ? '-' : `请输入${field.label}`}
            onChange={(e) => onChange(e.target.value)}
          />
        );

      case 'textarea':
      case 'richtext':
        return (
          <textarea
            className={cn(
              inputBase,
              'h-auto py-2 resize-y leading-relaxed',
              compact ? 'min-h-[60px]' : 'min-h-[76px]',
            )}
            disabled={disabled}
            value={typeof value === 'string' ? value : value == null ? '' : String(value)}
            placeholder={
              disabled
                ? '-'
                : field.dataType === 'richtext'
                ? `请输入${field.label}（支持多行/Markdown 文本）`
                : `请输入${field.label}`
            }
            onChange={(e) => onChange(e.target.value)}
          />
        );

      case 'number': {
        const displayVal =
          disabled || !numberFocused
            ? formatNumberDisplay(value, field.numberFormat)
            : value === undefined || value === null
            ? ''
            : String(value);
        return (
          <input
            type={numberFocused && !disabled ? 'number' : 'text'}
            step="any"
            className={cn(inputBase, 'tabular-nums')}
            disabled={disabled}
            value={displayVal}
            placeholder={disabled ? '-' : `请输入${field.label}`}
            onFocus={() => setNumberFocused(true)}
            onBlur={() => setNumberFocused(false)}
            onChange={(e) => {
              const raw = e.target.value;
              if (raw === '') {
                onChange(undefined);
                return;
              }
              const parsed = Number(raw);
              if (!Number.isNaN(parsed)) onChange(parsed);
            }}
          />
        );
      }

      case 'single_select': {
        const opts = sortedOptions(field.options);
        return (
          <Select
            className={inputBase}
            disabled={disabled}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(e.target.value || undefined)}
          >
            <option value="">请选择…</option>
            {opts.map((opt) => (
              <option key={opt.optionId} value={opt.optionId} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))}
          </Select>
        );
      }

      case 'multi_select': {
        const opts = sortedOptions(field.options);
        const selected = new Set(Array.isArray(value) ? (value as string[]) : []);
        return (
          <div className="flex flex-wrap gap-1.5">
            {opts.map((opt) => {
              const active = selected.has(opt.optionId);
              return (
                <button
                  key={opt.optionId}
                  type="button"
                  disabled={disabled || opt.disabled}
                  onClick={() => toggleMultiOption(opt)}
                  className={cn(
                    'px-2 py-1 rounded-md border text-[11.5px] font-medium transition-colors inline-flex items-center gap-1',
                    active
                      ? 'bg-primary text-white border-primary shadow-sm'
                      : 'bg-white text-ink-secondary border-border hover:bg-slate-50',
                    (disabled || opt.disabled) && 'opacity-60 cursor-not-allowed',
                  )}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: active ? '#FFFFFF' : opt.color }}
                  />
                  <span>{opt.label}</span>
                  {opt.exclusive && (
                    <span className="text-[9px] opacity-75">互斥</span>
                  )}
                </button>
              );
            })}
            {opts.length === 0 && (
              <span className="text-xs text-ink-faint">暂无选项</span>
            )}
          </div>
        );
      }

      case 'boolean': {
        const checked = Boolean(value);
        return (
          <label
            className={cn(
              'inline-flex items-center gap-2 select-none',
              disabled ? 'cursor-not-allowed opacity-75' : 'cursor-pointer',
            )}
          >
            <button
              type="button"
              role="switch"
              aria-checked={checked}
              disabled={disabled}
              onClick={() => onChange(!checked)}
              className={cn(
                'relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors border',
                checked
                  ? 'bg-primary border-primary'
                  : 'bg-slate-200 border-slate-300',
              )}
            >
              <span
                className={cn(
                  'inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform mt-[1px]',
                  checked ? 'translate-x-4' : 'translate-x-[1px]',
                )}
              />
            </button>
            <span className="text-xs font-medium text-ink-secondary">
              {checked ? '是 / 已开启' : '否 / 未开启'}
            </span>
          </label>
        );
      }

      case 'date':
        return (
          <DatePicker
            className={cn(inputBase, 'w-full')}
            disabled={disabled}
            value={typeof value === 'string' ? value.slice(0, 10) : ''}
            onChange={(val) => onChange(val || undefined)}
          />
        );

      case 'datetime':
        return (
          <input
            type="datetime-local"
            className={cn(inputBase, 'tabular-nums')}
            disabled={disabled}
            value={typeof value === 'string' ? value.slice(0, 16) : ''}
            onChange={(e) => onChange(e.target.value || undefined)}
          />
        );

      case 'date_range': {
        const range = (value && typeof value === 'object' ? value : {}) as DateRangeValue;
        return (
          <div className="flex items-center gap-1.5">
            <DatePicker
              className={cn(inputBase, 'flex-1 min-w-0')}
              disabled={disabled}
              placeholder="开始日期"
              value={range.start?.slice(0, 10) ?? ''}
              onChange={(val) =>
                onChange({ ...range, start: val || undefined })
              }
            />
            <span className="text-xs text-ink-muted shrink-0">至</span>
            <DatePicker
              className={cn(inputBase, 'flex-1 min-w-0')}
              disabled={disabled}
              placeholder="结束日期"
              value={range.end?.slice(0, 10) ?? ''}
              onChange={(val) =>
                onChange({ ...range, end: val || undefined })
              }
            />
          </div>
        );
      }

      case 'user': {
        const isMulti = field.multiple;
        if (!isMulti) {
          return (
            <Select
              className={inputBase}
              disabled={disabled}
              value={typeof value === 'string' ? value : ''}
              onChange={(e) => onChange(e.target.value || undefined)}
            >
              <option value="">请选择成员…</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.displayName}（{u.title || u.email}）
                </option>
              ))}
            </Select>
          );
        }
        const selected = new Set(Array.isArray(value) ? (value as string[]) : []);
        return (
          <div className="flex flex-wrap gap-1.5">
            {users.map((u) => {
              const active = selected.has(u.id);
              return (
                <button
                  key={u.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    const next = new Set(selected);
                    if (active) next.delete(u.id);
                    else next.add(u.id);
                    onChange([...next]);
                  }}
                  className={cn(
                    'px-2 py-1 rounded-full border text-[11.5px] font-medium transition-colors inline-flex items-center gap-1',
                    active
                      ? 'bg-primary text-white border-primary'
                      : 'bg-white text-ink-secondary border-border hover:bg-slate-50',
                    disabled && 'opacity-60 cursor-not-allowed',
                  )}
                >
                  <span
                    className="w-3.5 h-3.5 rounded-full text-[9px] font-bold text-white inline-flex items-center justify-center shrink-0"
                    style={{ backgroundColor: active ? 'rgba(255,255,255,0.28)' : u.avatarColor }}
                  >
                    {u.displayName.slice(0, 1)}
                  </span>
                  <span>{u.displayName}</span>
                </button>
              );
            })}
          </div>
        );
      }

      case 'url': {
        const urlStr = typeof value === 'string' ? value : '';
        const safeHref =
          urlStr.startsWith('http://') || urlStr.startsWith('https://')
            ? urlStr
            : urlStr
            ? `https://${urlStr}`
            : '';
        return (
          <div className="flex items-center gap-1.5">
            <input
              type="url"
              className={inputBase}
              disabled={disabled}
              value={urlStr}
              placeholder={disabled ? '-' : 'https://...'}
              onChange={(e) => onChange(e.target.value)}
            />
            {safeHref && (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="h-8 w-8 shrink-0 rounded-lg border border-border bg-white hover:bg-slate-50 inline-flex items-center justify-center text-primary"
                title="在新标签页打开链接"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        );
      }

      case 'attachment': {
        const items: AttachmentMeta[] = Array.isArray(value)
          ? (value as AttachmentMeta[])
          : [];
        return (
          <div className="space-y-1.5">
            {items.length > 0 && (
              <div className="space-y-1">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Paperclip className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                      <span className="font-medium text-ink truncate">{item.name}</span>
                      <span className="text-[10.5px] text-ink-muted shrink-0">
                        {formatFileSize(item.size)}
                      </span>
                    </div>
                    {!disabled && (
                      <button
                        type="button"
                        onClick={() => onChange(items.filter((x) => x.id !== item.id))}
                        className="text-slate-400 hover:text-red-600 p-0.5"
                        title="移除附件"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {!disabled ? (
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-dashed border-slate-300 bg-white hover:bg-slate-50 text-xs text-ink-secondary cursor-pointer transition-colors">
                <Upload className="w-3.5 h-3.5" />
                <span>挂载本地文件元信息</span>
                <input
                  type="file"
                  multiple
                  className="hidden"
                  onChange={handleAttachmentPick}
                />
              </label>
            ) : (
              items.length === 0 && (
                <span className="text-xs text-ink-faint">暂无附件</span>
              )
            )}
          </div>
        );
      }

      case 'relation': {
        const selectedIds = Array.isArray(value)
          ? (value as string[])
          : typeof value === 'string' && value
          ? [value]
          : [];
        const targetTypeId = field.relationConfig?.targetTypeId;
        const candidates = instances.filter(
          (inst) => !targetTypeId || inst.typeId === targetTypeId,
        );
        const isMulti = field.relationConfig?.multiple ?? true;

        return (
          <div className="space-y-1.5">
            {selectedIds.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {selectedIds.map((id) => {
                  const inst = instances.find((i) => i.id === id);
                  return (
                    <span
                      key={id}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-xs text-blue-800"
                    >
                      <Link2 className="w-3 h-3 shrink-0" />
                      <Link to={`/instances/${id}`} className="hover:underline font-medium">
                        {inst ? `${inst.code} ${inst.title}` : id}
                      </Link>
                      {!disabled && (
                        <button
                          type="button"
                          onClick={() =>
                            onChange(
                              isMulti
                                ? selectedIds.filter((x) => x !== id)
                                : undefined,
                            )
                          }
                          className="ml-0.5 text-blue-400 hover:text-red-600"
                        >
                          ×
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
            )}
            {!disabled && (
              <Select
                className={inputBase}
                value=""
                onChange={(e) => {
                  const pick = e.target.value;
                  if (!pick) return;
                  if (isMulti) {
                    if (!selectedIds.includes(pick)) onChange([...selectedIds, pick]);
                  } else {
                    onChange(pick);
                  }
                }}
              >
                <option value="">+ 添加关联实例…</option>
                {candidates
                  .filter((c) => !selectedIds.includes(c.id))
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.title}
                    </option>
                  ))}
              </Select>
            )}
          </div>
        );
      }

      default:
        return (
          <input
            type="text"
            className={inputBase}
            disabled={true}
            value={value == null ? '' : String(value)}
            placeholder="二期预留字段类型"
          />
        );
    }
  };

  return (
    <div className="space-y-1">
      {!hideLabel && (
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11.5px] font-semibold text-ink-secondary inline-flex items-center gap-1 min-w-0">
            <span className="truncate">{field.label}</span>
            {required && <span className="text-red-500">*</span>}
          </label>
          <div className="flex items-center gap-1 shrink-0">
            {locked && (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.2 rounded bg-violet-50 text-violet-700 border border-violet-200">
                <Lock className="w-2.5 h-2.5" /> 已锁定
              </span>
            )}
            {archived && (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 border border-slate-200">
                <Archive className="w-2.5 h-2.5" /> 历史归档
              </span>
            )}
          </div>
        </div>
      )}
      {renderControl()}
      {field.description && !compact && !error && (
        <p className="text-[10.5px] text-ink-muted leading-snug">{field.description}</p>
      )}
      {error && <p className="text-[10.5px] font-medium text-red-600">{error}</p>}
    </div>
  );
}
