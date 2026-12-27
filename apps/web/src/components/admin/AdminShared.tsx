import React from 'react';
import {
  AlignLeft,
  ArrowLeftRight,
  Box,
  Briefcase,
  Calendar,
  CalendarClock,
  CalendarRange,
  CircleDot,
  FileText,
  Flag,
  GitBranch,
  Hash,
  Inbox,
  Layers,
  Link2,
  ListChecks,
  ListTree,
  Lock,
  Paperclip,
  Pilcrow,
  Radio,
  Rocket,
  Shield,
  Sigma,
  Table2,
  ToggleLeft,
  Type,
  UserRound,
  Users,
  Workflow,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { FieldDataType, FlowMode } from '@nodeflow/domain';
import { cn } from '../../lib/utils';

/** 空间 / 工作项类型可选图标（离线内置 lucide，不依赖任何外网图标资源） */
export const ADMIN_ICON_OPTIONS: ReadonlyArray<{ value: string; label: string; icon: LucideIcon }> = [
  { value: 'layers', label: '图层', icon: Layers },
  { value: 'workflow', label: '流程', icon: Workflow },
  { value: 'git-branch', label: '分支', icon: GitBranch },
  { value: 'circle-dot', label: '节点', icon: CircleDot },
  { value: 'briefcase', label: '项目', icon: Briefcase },
  { value: 'box', label: '物料', icon: Box },
  { value: 'flag', label: '里程碑', icon: Flag },
  { value: 'shield', label: '质量', icon: Shield },
  { value: 'users', label: '团队', icon: Users },
  { value: 'rocket', label: '发布', icon: Rocket },
  { value: 'zap', label: '敏捷', icon: Zap },
  { value: 'file-text', label: '文档', icon: FileText },
];

/** 按图标名渲染；未知名称回退到默认流程图标，保证历史数据不崩 */
export function IconByName({ name, className }: { name: string; className?: string }) {
  const Icon = ADMIN_ICON_OPTIONS.find((option) => option.value === name)?.icon ?? Workflow;
  return <Icon className={className} />;
}

export const FIELD_TYPE_LABELS: Record<FieldDataType, string> = {
  text: '单行文本',
  textarea: '多行文本',
  richtext: '富文本',
  number: '数字',
  single_select: '单选',
  multi_select: '多选',
  boolean: '开关',
  date: '日期',
  datetime: '日期时间',
  date_range: '日期区间',
  user: '人员',
  attachment: '附件',
  url: '链接',
  relation: '关联',
  cascader: '级联（二期）',
  formula: '公式（二期）',
  subtable: '子表（二期）',
  external_signal: '外部信号（二期）',
};

export const FLOW_MODE_LABELS: Record<FlowMode, string> = {
  node_flow: '节点流',
  state_flow: '状态流',
};

/**
 * 把 <select> 的字符串值安全收敛为枚举成员，非法值回退默认。
 * 代替 `as` 强转：原生控件返回的始终是 string，必须经成员校验才能当枚举使用。
 */
export function pickEnum<T extends string>(value: string, allowed: ReadonlyArray<T>, fallback: T): T {
  return allowed.find((item) => item === value) ?? fallback;
}

/** 锁定标识：不可变字段 / 系统项统一使用 */
export function LockNote({ children = '已锁定' }: { children?: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium px-1.5 h-5 rounded-[6px] bg-fill-0 text-ink-1 border border-border whitespace-nowrap">
      <Lock className="w-2.5 h-2.5" />
      {children}
    </span>
  );
}

/** 只读值展示（替代被锁定的输入框） */
export function ReadOnlyValue({
  children,
  mono = true,
  className,
}: {
  children: React.ReactNode;
  mono?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'min-h-8 rounded-[6px] border border-dashed border-border-control bg-canvas-subtle px-2.5 py-1.5 flex items-center gap-2 text-sm text-ink-1 break-words',
        mono && 'font-mono text-xs',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** 面板标题区：标题 + 说明 + 右侧操作 */
export function PanelHeader({
  title,
  description,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <h3 className="nf-sec-heading">{title}</h3>
        {description && (
          <p className="text-xs text-ink-muted leading-relaxed">{description}</p>
        )}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2 shrink-0">{children}</div>}
    </div>
  );
}

/** 空状态（未指定图标时回退为收件箱图标） */
export function EmptyState({
  icon,
  title,
  description,
  children,
}: {
  icon?: LucideIcon;
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const Icon = icon ?? Inbox;
  return (
    <div className="rounded-[6px] border border-dashed border-border-control bg-canvas-subtle px-4 py-8 text-center space-y-2">
      <div className="w-9 h-9 mx-auto rounded-[6px] bg-surface border border-border flex items-center justify-center text-ink-2">
        <Icon className="w-4 h-4" />
      </div>
      <div className="text-sm font-semibold text-ink-1">{title}</div>
      {description && <p className="text-xs text-ink-2 leading-relaxed">{description}</p>}
      {children && <div className="flex justify-center gap-2 pt-1">{children}</div>}
    </div>
  );
}

/** 字段类型柔和语义浅色 20px / 3px 方 Tag */
const FIELD_TYPE_TAG_STYLES: Record<FieldDataType, string> = {
  text: 'bg-[#F2F3F5] text-[#4E5969]',
  textarea: 'bg-[#FFF5E6] text-[#B86E00]',
  richtext: 'bg-[#F5F0FE] text-[#5A45D6]',
  number: 'bg-[#ECF2FA] text-[#2F5496]',
  single_select: 'bg-[#E6F7F5] text-[#0D7377]',
  multi_select: 'bg-[#E6F7F5] text-[#0D7377]',
  boolean: 'bg-[#ECF7EC] text-[#25772F]',
  date: 'bg-[#FFF8EA] text-[#B86E00]',
  datetime: 'bg-[#FFF8EA] text-[#B86E00]',
  date_range: 'bg-[#FFF8EA] text-[#B86E00]',
  user: 'bg-[#FEF0EE] text-[#C93B2B]',
  attachment: 'bg-[#F5F0FE] text-[#5A45D6]',
  url: 'bg-[#EEF2FD] text-[#3250EB]',
  relation: 'bg-[#EEF2FD] text-[#3250EB]',
  cascader: 'bg-[#F2F3F5] text-[#4E5969]',
  formula: 'bg-[#F2F3F5] text-[#4E5969]',
  subtable: 'bg-[#F2F3F5] text-[#4E5969]',
  external_signal: 'bg-[#F2F3F5] text-[#4E5969]',
};

/** 全站成套字段类型轻图标（13+1 一期类型 + 二期占位，统一 lucide 线性风格） */
export const FIELD_TYPE_ICONS: Record<FieldDataType, LucideIcon> = {
  text: Type,
  textarea: AlignLeft,
  richtext: Pilcrow,
  number: Hash,
  single_select: CircleDot,
  multi_select: ListChecks,
  boolean: ToggleLeft,
  date: Calendar,
  datetime: CalendarClock,
  date_range: CalendarRange,
  user: UserRound,
  attachment: Paperclip,
  url: Link2,
  relation: ArrowLeftRight,
  cascader: ListTree,
  formula: Sigma,
  subtable: Table2,
  external_signal: Radio,
};

/** 字段类型前缀图标（默认 14px / 1.6 描边，颜色继承父级 currentColor） */
export function FieldTypeIcon({ dataType, className }: { dataType: FieldDataType; className?: string }) {
  const Icon = FIELD_TYPE_ICONS[dataType] ?? Type;
  return <Icon className={cn('w-3.5 h-3.5 shrink-0', className)} strokeWidth={1.6} aria-hidden="true" />;
}

/** 字段类型徽标（20px / 6px 柔和语义浅色无硬边框 Tag + 同色系 13px 轻图标） */
export function DataTypeBadge({ dataType }: { dataType: FieldDataType }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 h-5 pl-1.5 pr-2 rounded-[6px] border border-transparent text-xs font-medium leading-4 whitespace-nowrap',
        FIELD_TYPE_TAG_STYLES[dataType],
      )}
    >
      <FieldTypeIcon dataType={dataType} className="w-[13px] h-[13px] opacity-80" />
      {FIELD_TYPE_LABELS[dataType]}
    </span>
  );
}

/** 轻量分区标题（克制细微竖线，避免大面积蓝条重复堆叠） */
export function BlueBarSectionTitle({
  children,
  trailing,
  className,
}: {
  children: React.ReactNode;
  trailing?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex items-center justify-between gap-2', className)}>
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="w-[2px] h-3 rounded-full bg-primary/55 shrink-0" aria-hidden="true" />
        <h4 className="text-xs font-semibold text-ink-0 leading-4 truncate">{children}</h4>
      </div>
      {trailing}
    </div>
  );
}

/** 统一的小号区块标题（卡片内分节） */
export function SectionTitle({
  children,
  trailing,
}: {
  children: React.ReactNode;
  trailing?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="text-xs font-semibold text-ink-0">{children}</div>
      {trailing}
    </div>
  );
}
