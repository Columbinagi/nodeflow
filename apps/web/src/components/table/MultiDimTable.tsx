import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnSizingState,
} from '@tanstack/react-table';
import {
  AlarmClock,
  ArrowRight,
  CalendarCheck,
  CalendarClock,
  CalendarRange,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  Flag,
  GitCommitHorizontal,
  Lock,
  MessageSquare,
  MessageSquareText,
  Trash2,
  Type,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { FieldTypeIcon } from '../admin/AdminShared';
import {
  authorize,
  type DelayFlag,
  type FieldDef,
  type GroupSpec,
  type User,
  type ViewQueryGroup,
  type ViewQueryRow,
  type WorkItemInstance,
} from '@nodeflow/domain';
import { Badge, Button, Checkbox, DatePicker, Input, Select } from '../ui';
import {
  ROW_HEIGHT_OPTIONS,
  formatFieldNumber,
  formatGroupLabel,
  getDelayFlagLabel,
  getLatestNodeCompletedAt,
  getPriorityMeta,
  PRIORITY_OPTIONS,
  type RowHeightMode,
  type TableColumnMeta,
} from './tableUtils';
import { cn, formatDateTime, formatShortDate } from '../../lib/utils';

/** 系统列 / 6 个流程投影列的成套轻图标（自定义字段走 FieldTypeIcon） */
const COLUMN_HEADER_ICONS: Record<string, LucideIcon> = {
  primary: Type,
  status: CircleDashed,
  priority: Flag,
  owner_ids: UserRound,
  planned_end: CalendarClock,
  ctrl_active_nodes: GitCommitHorizontal,
  ctrl_delay_flag: AlarmClock,
  ctrl_node_schedule: CalendarRange,
  ctrl_participants: Users,
  ctrl_latest_comment: MessageSquareText,
  ctrl_node_completed_at: CalendarCheck,
};

function ColumnHeaderIcon({ col }: { col: TableColumnMeta }) {
  if (col.kind === 'custom' && col.fieldDef) {
    return <FieldTypeIcon dataType={col.fieldDef.dataType} className="text-ink-faint" />;
  }
  const Icon = COLUMN_HEADER_ICONS[col.id];
  if (!Icon) return null;
  return <Icon className="w-3.5 h-3.5 shrink-0 text-ink-faint" strokeWidth={1.6} aria-hidden="true" />;
}

export interface MultiDimTableProps {
  rows: ViewQueryRow[];
  groups?: ViewQueryGroup[];
  groupBy: GroupSpec[];
  columns: TableColumnMeta[];
  hiddenColumnIds: string[];
  columnOrder: string[];
  columnWidths: Record<string, number>;
  pinPrimary: boolean;
  rowHeight: RowHeightMode;
  selectedIds: string[];
  users: User[];
  currentUser: User | null;
  fieldDefs: FieldDef[];
  onToggleSelect: (instanceId: string, checked: boolean) => void;
  onToggleSelectAll: (checked: boolean) => void;
  onColumnWidthChange: (colId: string, width: number) => void;
  onInlineEditInstance: (
    instance: WorkItemInstance,
    patch: {
      title?: string;
      priority?: string;
      ownerIds?: string[];
      plannedEnd?: string;
      fieldKey?: string;
      fieldValue?: unknown;
    },
  ) => Promise<void>;
  onOpenInstance: (instance: WorkItemInstance) => void;
  onOpenNodeDrawer: (instance: WorkItemInstance, nodeDefId: string) => void;
  onRequestRecycle: (instance: WorkItemInstance) => void;
  onNotify: (tone: 'ok' | 'err' | 'warn', message: string) => void;
}

const SELECT_COL_WIDTH = 40;
const ACTIONS_COL_WIDTH = 80;

function renderDelayBadge(flag: DelayFlag) {
  const label = getDelayFlagLabel(flag);
  switch (flag.state) {
    case 'overdue':
      return (
        <Badge tone="red" className="h-5 rounded-[6px] border-transparent tabular-nums whitespace-nowrap">
          {label}
        </Badge>
      );
    case 'due_today':
      return (
        <Badge tone="amber" className="h-5 rounded-[6px] border-transparent whitespace-nowrap">
          {label}
        </Badge>
      );
    case 'incomplete_schedule':
      return (
        <Badge tone="neutral" className="h-5 rounded-[6px] border-transparent whitespace-nowrap">
          {label}
        </Badge>
      );
    case 'normal':
      return (
        <Badge tone="green" className="h-5 rounded-[6px] border-transparent whitespace-nowrap">
          {label}
        </Badge>
      );
    case 'none':
      return <span className="text-xs text-ink-faint">-</span>;
  }
}

export function MultiDimTable({
  rows,
  groups,
  groupBy,
  columns,
  hiddenColumnIds,
  columnOrder,
  columnWidths,
  pinPrimary,
  rowHeight,
  selectedIds,
  users,
  currentUser,
  fieldDefs,
  onToggleSelect,
  onToggleSelectAll,
  onColumnWidthChange,
  onInlineEditInstance,
  onOpenInstance,
  onOpenNodeDrawer,
  onRequestRecycle,
  onNotify,
}: MultiDimTableProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrolledX, setScrolledX] = useState(false);
  const [collapsedGroupKeys, setCollapsedGroupKeys] = useState<Record<string, boolean>>({});
  const [editingCell, setEditingCell] = useState<{
    instanceId: string;
    colId: string;
  } | null>(null);
  const [draftText, setDraftText] = useState('');
  const titleClickTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (titleClickTimerRef.current !== null) {
        window.clearTimeout(titleClickTimerRef.current);
      }
    };
  }, []);

  const heightMeta =
    ROW_HEIGHT_OPTIONS.find((o) => o.value === rowHeight) ?? ROW_HEIGHT_OPTIONS[1]!;

  const userName = (uid: string) =>
    users.find((u) => u.id === uid)?.displayName ?? uid;
  const getUser = (uid: string) => users.find((u) => u.id === uid);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allSelected = rows.length > 0 && rows.every((r) => selectedSet.has(r.instance.id));

  // 可见且按顺序排列的数据列
  const visibleOrderedCols = useMemo(() => {
    const hiddenSet = new Set(hiddenColumnIds);
    const filtered = columns.filter((c) => c.isPrimary || !hiddenSet.has(c.id));
    return [...filtered].sort((a, b) => {
      if (a.isPrimary) return -1;
      if (b.isPrimary) return 1;
      const ia = columnOrder.indexOf(a.id);
      const ib = columnOrder.indexOf(b.id);
      if (ia === -1 && ib === -1) return 0;
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
  }, [columns, hiddenColumnIds, columnOrder]);

  // TanStack 列宽状态受控于 columnWidths + 拖拽即时预览
  const [resizingSizing, setResizingSizing] = useState<ColumnSizingState>({});

  const columnSizing = useMemo<ColumnSizingState>(() => {
    const sizing: ColumnSizingState = {
      _select: SELECT_COL_WIDTH,
      _actions: ACTIONS_COL_WIDTH,
    };
    for (const col of visibleOrderedCols) {
      sizing[col.id] =
        resizingSizing[col.id] ?? columnWidths[col.id] ?? col.defaultWidth;
    }
    return sizing;
  }, [visibleOrderedCols, columnWidths, resizingSizing]);

  const canEditCell = (instance: WorkItemInstance, fieldKey?: string): { ok: boolean; reason?: string } => {
    if (!currentUser) return { ok: false, reason: '请先选择当前用户' };
    if (instance.lifecycleState === 'frozen') {
      return { ok: false, reason: '该实例已冻结，只读状态下禁止编辑' };
    }
    if (instance.lifecycleState === 'terminated') {
      return { ok: false, reason: '该实例已终止，如需修改请先恢复' };
    }
    const decision = authorize(currentUser, fieldKey ? 'field.edit' : 'instance.edit', {
      spaceId: instance.spaceId,
      typeId: instance.typeId,
      instance,
      fieldKey,
    });
    if (!decision.allowed) {
      return { ok: false, reason: decision.reason ?? '当前无编辑权限' };
    }
    return { ok: true };
  };

  const startEdit = (instance: WorkItemInstance, col: TableColumnMeta, initial: string) => {
    const check = canEditCell(instance, col.kind === 'custom' ? col.fieldKey : undefined);
    if (!check.ok) {
      onNotify('warn', check.reason ?? '当前单元格不可编辑');
      return;
    }
    setDraftText(initial);
    setEditingCell({ instanceId: instance.id, colId: col.id });
  };

  const commitTextEdit = async (instance: WorkItemInstance, col: TableColumnMeta) => {
    const value = draftText;
    setEditingCell(null);
    if (col.id === 'primary') {
      const trimmed = value.trim();
      if (!trimmed || trimmed === instance.title) return;
      await onInlineEditInstance(instance, { title: trimmed });
      return;
    }
    if (col.id === 'planned_end') {
      if ((instance.plannedEnd ?? '') === value) return;
      await onInlineEditInstance(instance, { plannedEnd: value || undefined });
      return;
    }
    if (col.kind === 'custom' && col.fieldKey && col.fieldDef) {
      const currentVal = instance.fields[col.fieldKey];
      if (col.fieldDef.dataType === 'number') {
        if (value.trim() === '') {
          await onInlineEditInstance(instance, { fieldKey: col.fieldKey, fieldValue: undefined });
          return;
        }
        const num = Number(value);
        if (Number.isNaN(num)) {
          onNotify('err', '请输入有效的数字');
          return;
        }
        if (num === currentVal) return;
        await onInlineEditInstance(instance, { fieldKey: col.fieldKey, fieldValue: num });
        return;
      }
      if (String(currentVal ?? '') === value) return;
      await onInlineEditInstance(instance, { fieldKey: col.fieldKey, fieldValue: value });
    }
  };

  // 构建 TanStack Table v8 列定义
  const tableColumns = useMemo<ColumnDef<ViewQueryRow>[]>(() => {
    const selectCol: ColumnDef<ViewQueryRow> = {
      id: '_select',
      size: SELECT_COL_WIDTH,
      minSize: SELECT_COL_WIDTH,
      maxSize: SELECT_COL_WIDTH,
      enableResizing: false,
      header: () => (
        <div className="flex items-center justify-center">
          <Checkbox
            checked={allSelected}
            onChange={(checked) => onToggleSelectAll(checked)}
            label="全选当前行"
          >
            <span className="sr-only">全选</span>
          </Checkbox>
        </div>
      ),
      cell: ({ row }) => {
        const inst = row.original.instance;
        const checked = selectedSet.has(inst.id);
        return (
          <div className="flex items-center justify-center">
            <Checkbox
              checked={checked}
              onChange={(c) => onToggleSelect(inst.id, c)}
              label={`选择 ${inst.code}`}
            >
              <span className="sr-only">{inst.code}</span>
            </Checkbox>
          </div>
        );
      },
    };

    const dataCols: ColumnDef<ViewQueryRow>[] = visibleOrderedCols.map((col) => ({
      id: col.id,
      size: col.defaultWidth,
      minSize: col.minWidth,
      maxSize: 680,
      enableResizing: true,
      header: () => (
        <div
          className="flex items-center gap-1.5 min-w-0 whitespace-nowrap select-none"
          title={col.kind === 'control' ? `${col.label}（流程投影控件，只读实时计算）` : col.label}
        >
          <ColumnHeaderIcon col={col} />
          <span className="truncate">{col.label}</span>
        </div>
      ),
      cell: ({ row }) => renderDataCell(row.original, col),
    }));

    const actionsCol: ColumnDef<ViewQueryRow> = {
      id: '_actions',
      size: ACTIONS_COL_WIDTH,
      minSize: ACTIONS_COL_WIDTH,
      maxSize: ACTIONS_COL_WIDTH,
      enableResizing: false,
      header: () => <div className="text-right pr-1">操作</div>,
      cell: ({ row }) => {
        const inst = row.original.instance;
        return (
          <div className="flex items-center justify-end gap-0.5 whitespace-nowrap">
            <Link
              to={`/instances/${inst.id}`}
              className="h-7 w-7 inline-flex items-center justify-center rounded-[6px] text-ink-2 hover:text-primary hover:bg-primary-light transition-colors"
              title="全屏打开工作项详情"
              aria-label={`全屏打开 ${inst.code}`}
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-ink-faint hover:text-danger hover:bg-danger-bg shrink-0"
              aria-label={`将 ${inst.code} 移入回收站`}
              title="移入回收站（30 天内可恢复）"
              onClick={() => onRequestRecycle(inst)}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          </div>
        );
      },
    };

    return [selectCol, ...dataCols, actionsCol];
  }, [
    visibleOrderedCols,
    allSelected,
    selectedSet,
    editingCell,
    draftText,
    users,
    currentUser,
  ]); // eslint-disable-line react-hooks/exhaustive-deps

  function renderDataCell(row: ViewQueryRow, col: TableColumnMeta): React.ReactNode {
    const { instance, controls } = row;
    const isEditing =
      editingCell?.instanceId === instance.id && editingCell?.colId === col.id;
    const isFrozen = instance.lifecycleState === 'frozen';
    const isTerminated = instance.lifecycleState === 'terminated';

    // 主列：编号 + 名称（单击打开详情，按偏好决定全屏或半屏抽屉；双击原地编辑标题）
    if (col.id === 'primary') {
      if (isEditing) {
        return (
          <Input
            autoFocus
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onBlur={() => void commitTextEdit(instance, col)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void commitTextEdit(instance, col);
              if (e.key === 'Escape') setEditingCell(null);
            }}
            className="h-8 text-sm w-full"
          />
        );
      }
      return (
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => onOpenInstance(instance)}
            className="text-xs font-normal text-ink-2 hover:text-primary hover:underline transition-colors shrink-0 tabular-nums whitespace-nowrap"
            style={{ fontFamily: 'var(--nf-font-mono)' }}
            title={`打开 ${instance.code} 详情`}
          >
            {instance.code}
          </button>
          <button
            type="button"
            onClick={() => {
              if (titleClickTimerRef.current !== null) {
                window.clearTimeout(titleClickTimerRef.current);
              }
              titleClickTimerRef.current = window.setTimeout(() => {
                titleClickTimerRef.current = null;
                onOpenInstance(instance);
              }, 220);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (titleClickTimerRef.current !== null) {
                window.clearTimeout(titleClickTimerRef.current);
                titleClickTimerRef.current = null;
              }
              startEdit(instance, col, instance.title);
            }}
            className="text-sm font-medium text-ink-0 truncate text-left flex-1 min-w-0 hover:text-primary transition-colors"
            title={`${instance.title}（单击打开详情，双击原地编辑标题）`}
          >
            {instance.title}
          </button>
          {isFrozen && (
            <Badge tone="violet" className="shrink-0 px-1.5 h-5 rounded-[6px] border-transparent text-xs">
              <Lock className="w-2.5 h-2.5" /> 冻结
            </Badge>
          )}
          {isTerminated && (
            <Badge tone="neutral" className="shrink-0 px-1.5 h-5 rounded-[6px] border-transparent text-xs">
              已终止
            </Badge>
          )}
        </div>
      );
    }

    // 状态列
    if (col.id === 'status') {
      return (
        <Badge
          tone={
            instance.isCompleted
              ? 'green'
              : isFrozen
              ? 'violet'
              : isTerminated
              ? 'neutral'
              : 'blue'
          }
          className="max-w-full truncate"
        >
          {instance.status}
        </Badge>
      );
    }

    // 优先级（受控行内下拉）
    if (col.id === 'priority') {
      const meta = getPriorityMeta(instance.priority);
      const editable = canEditCell(instance).ok;
      if (isEditing) {
        return (
          <Select
            autoFocus
            value={instance.priority ?? 'opt_pri_p2'}
            aria-label={`修改 ${instance.code} 优先级`}
            onChange={async (e) => {
              const next = e.target.value;
              setEditingCell(null);
              if (next !== instance.priority) {
                await onInlineEditInstance(instance, { priority: next });
              }
            }}
            onBlur={() => setEditingCell(null)}
            className="h-7 text-xs w-full"
          >
            {PRIORITY_OPTIONS.map((p) => (
              <option key={p.optionId} value={p.optionId}>
                {p.label}
              </option>
            ))}
          </Select>
        );
      }
      return (
        <button
          type="button"
          onClick={() => {
            if (!editable) {
              onNotify('warn', canEditCell(instance).reason ?? '不可编辑');
              return;
            }
            setEditingCell({ instanceId: instance.id, colId: col.id });
          }}
          className={cn(
            'inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-[6px] text-xs font-medium text-ink-1 border-0 bg-transparent transition-colors',
            editable ? 'hover:bg-fill-0 cursor-pointer' : 'cursor-not-allowed opacity-75',
          )}
          title={editable ? '点击原地修改优先级' : '只读状态不可修改'}
        >
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: meta.dotColor }}
          />
          <span className="truncate">{meta.label}</span>
        </button>
      );
    }

    // 负责人（受控行内切换）
    if (col.id === 'owner_ids') {
      const editable = canEditCell(instance).ok;
      if (isEditing) {
        return (
          <Select
            autoFocus
            value={instance.ownerIds[0] ?? ''}
            aria-label={`修改 ${instance.code} 负责人`}
            onChange={async (e) => {
              const uid = e.target.value;
              setEditingCell(null);
              if (uid) {
                await onInlineEditInstance(instance, { ownerIds: [uid] });
              }
            }}
            onBlur={() => setEditingCell(null)}
            className="h-7 text-xs w-full"
          >
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.displayName}
              </option>
            ))}
          </Select>
        );
      }
      return (
        <button
          type="button"
          onClick={() => {
            if (!editable) {
              onNotify('warn', canEditCell(instance).reason ?? '不可编辑');
              return;
            }
            setEditingCell({ instanceId: instance.id, colId: col.id });
          }}
          className={cn(
            'inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-md max-w-full transition-colors',
            editable ? 'hover:bg-slate-100 cursor-pointer' : 'cursor-not-allowed opacity-75',
          )}
          title={editable ? '点击调整负责人' : '只读状态'}
        >
          {instance.ownerIds.length > 0 ? (
            <>
              <span
                className="w-5 h-5 rounded-full text-[10px] font-bold text-white inline-flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: getUser(instance.ownerIds[0]!)?.avatarColor ?? '#64748B',
                }}
              >
                {userName(instance.ownerIds[0]!).slice(0, 1)}
              </span>
              <span className="text-xs text-ink-secondary truncate">
                {instance.ownerIds.map(userName).join('、')}
              </span>
            </>
          ) : (
            <span className="text-xs text-ink-faint">未指派</span>
          )}
        </button>
      );
    }

    // 计划截止日
    if (col.id === 'planned_end') {
      if (isEditing) {
        return (
          <DatePicker
            size="sm"
            defaultOpen
            value={draftText}
            onChange={(val) => {
              setEditingCell(null);
              if ((instance.plannedEnd?.slice(0, 10) ?? '') !== val) {
                void onInlineEditInstance(instance, { plannedEnd: val || undefined });
              }
            }}
            onClose={() => setEditingCell(null)}
            className="w-full"
          />
        );
      }
      return (
        <button
          type="button"
          onDoubleClick={() => startEdit(instance, col, instance.plannedEnd?.slice(0, 10) ?? '')}
          className="text-xs text-ink-1 tabular-nums hover:text-primary hover:bg-fill-0 px-1.5 py-0.5 rounded-[6px] transition-colors w-full text-left"
          title="双击修改计划截止日"
        >
          {formatShortDate(instance.plannedEnd)}
        </button>
      );
    }

    // ── 6 个核心流程投影控件 ───────────────────────────────────────────
    if (col.kind === 'control') {
      switch (col.controlKey) {
        case 'active_nodes': {
          if (controls.activeNodes.length === 0) {
            return (
              <span className="text-xs text-ink-faint tabular-nums">
                {controls.nodeSchedule.totalActiveCount > 0
                  ? `${controls.nodeSchedule.completedCount}/${controls.nodeSchedule.totalActiveCount} 已完成`
                  : instance.status}
              </span>
            );
          }
          const firstNode = controls.activeNodes[0]!;
          const extraCount = controls.activeNodes.length - 1;
          const isGate = firstNode.nodeKind === 'gate';
          const allNodesTooltip = controls.activeNodes
            .map((n) => `${n.nodeCode} ${n.name}`)
            .join('、');
          return (
            <div className="flex items-center gap-1 flex-nowrap min-w-0 overflow-hidden">
              <button
                key={firstNode.nodeInstanceId}
                type="button"
                onClick={() => onOpenNodeDrawer(instance, firstNode.nodeDefId)}
                className={cn(
                  'inline-flex items-center gap-1 h-5 text-xs font-medium px-1.5 rounded-[6px] border border-transparent transition-colors whitespace-nowrap min-w-0 max-w-full cursor-pointer',
                  isGate
                    ? 'bg-warning-bg text-[#B85A00] hover:bg-[#FCEACA]'
                    : 'bg-primary-light text-primary hover:bg-primary-light-hover',
                )}
                title={`点击打开「${firstNode.nodeCode} ${firstNode.name}」作业与流转弹窗`}
              >
                {isGate && (
                  <span
                    className="inline-block w-1.5 h-1.5 rotate-45 bg-[#D97706] shrink-0"
                    aria-hidden="true"
                  />
                )}
                <b className="tabular-nums shrink-0">{firstNode.nodeCode}</b>
                <span className="truncate">{firstNode.name}</span>
              </button>
              {extraCount > 0 && (
                <button
                  type="button"
                  onClick={() => onOpenNodeDrawer(instance, controls.activeNodes[1]!.nodeDefId)}
                  className="inline-flex items-center justify-center h-5 px-1.5 rounded-[6px] bg-fill-0 border border-transparent text-xs font-medium text-ink-2 hover:bg-fill-1 hover:text-ink-0 tabular-nums shrink-0 whitespace-nowrap"
                  title={`进行中节点共 ${controls.activeNodes.length} 个：${allNodesTooltip}`}
                >
                  +{extraCount}
                </button>
              )}
            </div>
          );
        }

        case 'delay_flag':
          return renderDelayBadge(controls.delayFlag);

        case 'node_schedule': {
          const s = controls.nodeSchedule;
          const pct =
            s.totalActiveCount > 0
              ? Math.round((s.completedCount / s.totalActiveCount) * 100)
              : instance.isCompleted
              ? 100
              : 0;
          return (
            <div className="space-y-1 w-full min-w-0">
              <div className="flex items-center justify-between text-xs text-ink-2 tabular-nums gap-2">
                <span className="truncate">
                  {s.start ? s.start.slice(5, 10) : '-'} ~ {s.end ? s.end.slice(5, 10) : '-'}
                </span>
                <span className="font-medium text-ink-1 shrink-0">
                  {s.totalActiveCount > 0
                    ? `${s.completedCount}/${s.totalActiveCount}`
                    : instance.isCompleted
                    ? '完成'
                    : '-'}
                </span>
              </div>
              <div className="h-[3px] w-full rounded-full bg-fill-0 overflow-hidden">
                <div
                  className={cn(
                    'h-full rounded-full transition-all',
                    pct >= 100 ? 'bg-success' : 'bg-primary',
                  )}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        }

        case 'participants': {
          const maxShow = 3;
          const visible = controls.participants.slice(0, maxShow);
          const extra = controls.participants.length - visible.length;
          return (
            <div className="flex items-center gap-1 min-w-0" title={controls.participants.map(userName).join('、')}>
              {visible.map((uid) => {
                const u = getUser(uid);
                return (
                  <span
                    key={uid}
                    className="inline-flex items-center gap-1 pl-0.5 pr-1.5 py-0.5 rounded-full bg-fill-0 border border-transparent text-[11px] font-medium text-ink-1 whitespace-nowrap shrink-0"
                  >
                    <span
                      className="w-4 h-4 rounded-full text-[9px] font-bold text-white inline-flex items-center justify-center"
                      style={{ backgroundColor: u?.avatarColor ?? '#64748B' }}
                    >
                      {userName(uid).slice(0, 1)}
                    </span>
                    <span>{userName(uid)}</span>
                  </span>
                );
              })}
              {extra > 0 && (
                <span className="text-[10.5px] font-semibold text-ink-muted tabular-nums shrink-0">
                  +{extra}
                </span>
              )}
              {controls.participants.length === 0 && (
                <span className="text-xs text-ink-faint">-</span>
              )}
            </div>
          );
        }

        case 'latest_comment': {
          const c = controls.latestComment;
          if (!c) return <span className="text-xs text-ink-faint">暂无评论</span>;
          const full = `${userName(c.authorId)}：${c.content}`;
          return (
            <div
              className="flex items-center gap-1.5 text-[11.5px] text-ink-secondary min-w-0"
              title={full}
            >
              <MessageSquare className="w-3 h-3 text-slate-400 shrink-0" />
              <span className="truncate">{full}</span>
            </div>
          );
        }

        case 'node_completed_at': {
          const ts = getLatestNodeCompletedAt(row);
          return (
            <span className="text-xs text-ink-muted tabular-nums whitespace-nowrap">
              {formatDateTime(ts)}
            </span>
          );
        }
      }
    }

    // ── 自定义字段列（支持行内真编辑） ─────────────────────────────────
    const fieldDef = col.fieldDef;
    const rawVal = col.fieldKey ? instance.fields[col.fieldKey] : undefined;
    const isLocked = col.fieldKey ? instance.lockedFieldKeys.includes(col.fieldKey) && !currentUser?.isSpaceAdmin : false;
    const editable = col.editable && !isLocked && canEditCell(instance, col.fieldKey).ok;

    if (!fieldDef) return <span className="text-xs text-ink-faint">-</span>;

    if (fieldDef.dataType === 'boolean') {
      const checked = Boolean(rawVal);
      return (
        <Checkbox
          checked={checked}
          disabled={!editable}
          label={`${instance.code} ${fieldDef.label}`}
          onChange={(next) =>
            void onInlineEditInstance(instance, {
              fieldKey: fieldDef.fieldKey,
              fieldValue: next,
            })
          }
        >
          <span className="text-xs text-ink-secondary">{checked ? '是' : '否'}</span>
        </Checkbox>
      );
    }

    if (fieldDef.dataType === 'single_select') {
      const opt = fieldDef.options.find((o) => o.optionId === rawVal);
      if (isEditing) {
        return (
          <Select
            autoFocus
            value={typeof rawVal === 'string' ? rawVal : ''}
            allowClear
            placeholder="清空"
            aria-label={`编辑 ${instance.code} ${fieldDef.label}`}
            onChange={async (e) => {
              const v = e.target.value;
              setEditingCell(null);
              await onInlineEditInstance(instance, {
                fieldKey: fieldDef.fieldKey,
                fieldValue: v || undefined,
              });
            }}
            onBlur={() => setEditingCell(null)}
            className="h-7 text-xs w-full"
          >
            {fieldDef.options
              .filter((o) => !o.disabled)
              .map((o) => (
                <option key={o.optionId} value={o.optionId}>
                  {o.label}
                </option>
              ))}
          </Select>
        );
      }
      return (
        <button
          type="button"
          onClick={() => {
            if (!editable) {
              onNotify('warn', isLocked ? '该字段已被流程事件锁定为只读' : '不可编辑');
              return;
            }
            setEditingCell({ instanceId: instance.id, colId: col.id });
          }}
          className={cn(
            'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11.5px] font-medium border max-w-full truncate transition-colors',
            opt ? 'bg-fill-0 border-transparent text-ink-1' : 'border-dashed border-border-control text-ink-faint',
            editable && 'hover:bg-primary-light hover:text-primary',
          )}
        >
          {opt ? (
            <>
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: opt.color }}
              />
              <span className="truncate">{opt.label}</span>
            </>
          ) : (
            <span>未选择</span>
          )}
        </button>
      );
    }

    if (fieldDef.dataType === 'multi_select') {
      const selectedOpts = Array.isArray(rawVal)
        ? rawVal
            .map((id) => fieldDef.options.find((o) => o.optionId === id))
            .filter((o): o is NonNullable<typeof o> => Boolean(o))
        : [];
      return (
        <div className="flex flex-wrap gap-1">
          {selectedOpts.length > 0 ? (
            selectedOpts.map((o) => (
              <span
                key={o.optionId}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-[11px] font-medium text-ink-secondary"
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: o.color }}
                />
                {o.label}
              </span>
            ))
          ) : (
            <span className="text-xs text-ink-faint">-</span>
          )}
        </div>
      );
    }

    if (fieldDef.dataType === 'number') {
      if (isEditing) {
        return (
          <Input
            type="number"
            autoFocus
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onBlur={() => void commitTextEdit(instance, col)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void commitTextEdit(instance, col);
              if (e.key === 'Escape') setEditingCell(null);
            }}
            className="h-7 text-xs w-full tabular-nums"
          />
        );
      }
      return (
        <button
          type="button"
          onDoubleClick={() =>
            startEdit(
              instance,
              col,
              rawVal === undefined || rawVal === null ? '' : String(rawVal),
            )
          }
          className="text-xs text-ink-1 tabular-nums hover:text-primary hover:bg-fill-0 px-1.5 py-0.5 rounded-[6px] w-full text-left"
          title="双击编辑数值"
        >
          {formatFieldNumber(rawVal, fieldDef)}
        </button>
      );
    }

    if (fieldDef.dataType === 'date') {
      if (isEditing) {
        return (
          <DatePicker
            size="sm"
            defaultOpen
            value={draftText}
            onChange={(val) => {
              setEditingCell(null);
              if (!col.fieldKey) return;
              const current = typeof rawVal === 'string' ? rawVal.slice(0, 10) : '';
              if (current !== val) {
                void onInlineEditInstance(instance, {
                  fieldKey: col.fieldKey,
                  fieldValue: val || undefined,
                });
              }
            }}
            onClose={() => setEditingCell(null)}
            className="w-full"
          />
        );
      }
      return (
        <button
          type="button"
          onDoubleClick={() => startEdit(instance, col, typeof rawVal === 'string' ? rawVal.slice(0, 10) : '')}
          className="text-xs text-ink-1 tabular-nums hover:text-primary hover:bg-fill-0 px-1.5 py-0.5 rounded-[6px] w-full text-left"
          title="双击修改日期"
        >
          {formatShortDate(typeof rawVal === 'string' ? rawVal : undefined)}
        </button>
      );
    }

    // 文本 / 多行 / URL
    if (isEditing) {
      return (
        <Input
          autoFocus
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          onBlur={() => void commitTextEdit(instance, col)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void commitTextEdit(instance, col);
            if (e.key === 'Escape') setEditingCell(null);
          }}
          className="h-7 text-xs w-full"
        />
      );
    }
    const display =
      rawVal === undefined || rawVal === null || rawVal === '' ? '-' : String(rawVal);
    return (
      <span
        onDoubleClick={() => startEdit(instance, col, display === '-' ? '' : display)}
        className={cn(
          'block truncate text-xs px-1.5 py-0.5 rounded-[6px] transition-colors',
          display === '-' ? 'text-ink-faint' : 'text-ink-1',
          editable && 'cursor-text hover:bg-fill-0 hover:text-ink-0',
        )}
        title={display === '-' ? '双击输入' : `${display}（双击编辑）`}
      >
        {display}
      </span>
    );
  }

  const table = useReactTable({
    data: rows,
    columns: tableColumns,
    state: { columnSizing },
    columnResizeMode: 'onChange',
    onColumnSizingChange: (updater) => {
      setResizingSizing((prev) => {
        const next = typeof updater === 'function' ? updater(columnSizing) : updater;
        return { ...prev, ...next };
      });
    },
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.instance.id,
  });

  const handleResizePointerUp = (colId: string) => {
    const finalWidth = resizingSizing[colId];
    if (finalWidth !== undefined) {
      onColumnWidthChange(colId, Math.round(finalWidth));
      setResizingSizing((prev) => {
        const copy = { ...prev };
        delete copy[colId];
        return copy;
      });
    }
  };

  const rowsById = useMemo(() => {
    const map = new Map(table.getRowModel().rows.map((r) => [r.original.instance.id, r]));
    return map;
  }, [table, rows]);

  const totalTableWidth = table.getTotalSize();

  const toggleGroupCollapse = (fullKey: string) => {
    setCollapsedGroupKeys((prev) => ({ ...prev, [fullKey]: !prev[fullKey] }));
  };

  const renderRowCells = (rowModel: ReturnType<typeof table.getRowModel>['rows'][number]) => {
    const selected = selectedSet.has(rowModel.original.instance.id);
    return (
      <tr
        key={rowModel.id}
        data-instance-code={rowModel.original.instance.code}
        className={cn(
          'transition-colors group/row',
          selected ? 'bg-primary-light' : 'bg-surface hover:bg-[#F5F7FA]',
        )}
        style={{ height: heightMeta.minRowHeight }}
      >
        {rowModel.getVisibleCells().map((cell) => {
          const isSelect = cell.column.id === '_select';
          const isPrimary = cell.column.id === 'primary';
          const stickyLeft = isSelect || (pinPrimary && isPrimary);
          const leftOffset = isSelect ? 0 : SELECT_COL_WIDTH;
          const isStickyEdge = (pinPrimary && isPrimary) || (!pinPrimary && isSelect);
          const showStickyShadow = scrolledX && isStickyEdge;

          return (
            <td
              key={cell.id}
              className={cn(
                'box-border align-middle border-b border-r border-border last:border-r-0 text-sm',
                heightMeta.cellPadClass,
                isSelect && 'px-0',
                stickyLeft && 'sticky z-10',
                stickyLeft && (selected ? 'bg-primary-light' : 'bg-surface group-hover/row:bg-[#F5F7FA]'),
                isStickyEdge && 'border-r border-r-[rgba(28,31,35,0.12)]',
                showStickyShadow && 'shadow-[4px_0_10px_-2px_rgba(28,31,35,0.08)]',
              )}
              style={{
                width: cell.column.getSize(),
                minWidth: cell.column.getSize(),
                maxWidth: cell.column.getSize(),
                left: stickyLeft ? leftOffset : undefined,
              }}
            >
              {flexRender(cell.column.columnDef.cell, cell.getContext())}
            </td>
          );
        })}
      </tr>
    );
  };

  const renderGroupedRows = (
    groupList: ViewQueryGroup[],
    level: number,
    parentKey: string,
  ): React.ReactNode[] => {
    const spec = groupBy[level];
    const nodes: React.ReactNode[] = [];
    for (const grp of groupList) {
      const fullKey = `${parentKey}::${level}:${grp.key}`;
      const collapsed = Boolean(collapsedGroupKeys[fullKey]);
      const displayLabel = spec
        ? formatGroupLabel(grp.key, grp.label, spec.source, fieldDefs)
        : grp.label;

      nodes.push(
        <tr key={`grp_${fullKey}`} className="bg-[#F7F9FC] border-b border-[#E2E8F0]">
          <td
            colSpan={table.getVisibleLeafColumns().length}
            className={cn(
              'py-2 px-3 text-[12.5px] font-bold text-ink sticky left-0 border-b border-[#E2E8F0]',
              level > 0 && 'pl-9 bg-[#F8FAFC]',
            )}
          >
            <button
              type="button"
              onClick={() => toggleGroupCollapse(fullKey)}
              className="inline-flex items-center gap-1.5 hover:text-accent transition-colors"
            >
              {collapsed ? (
                <ChevronRight className="w-4 h-4 text-ink-muted" />
              ) : (
                <ChevronDown className="w-4 h-4 text-ink-muted" />
              )}
              <span className="text-[11px] font-semibold text-ink-muted">
                {level === 0 ? '分组' : '子组'}
              </span>
              <span>{displayLabel}</span>
              <span className="inline-flex items-center justify-center min-w-[20px] h-[18px] px-1.5 rounded-full bg-white border border-slate-200 text-[11px] font-bold text-ink-secondary tabular-nums">
                {grp.count}
              </span>
            </button>
          </td>
        </tr>,
      );

      if (!collapsed) {
        if (grp.subGroups && grp.subGroups.length > 0) {
          nodes.push(...renderGroupedRows(grp.subGroups, level + 1, fullKey));
        } else {
          for (const row of grp.rows) {
            const rm = rowsById.get(row.instance.id);
            if (rm) nodes.push(renderRowCells(rm));
          }
        }
      }
    }
    return nodes;
  };

  const completedCount = rows.filter((r) => r.instance.isCompleted).length;
  const completionPct = rows.length > 0 ? Math.round((completedCount / rows.length) * 100) : 0;

  return (
    <div className="w-full min-w-0 bg-surface">
      <div
        ref={scrollRef}
        data-testid="multidim-table-scroll"
        onScroll={(e) => setScrolledX(e.currentTarget.scrollLeft > 4)}
        className="w-full overflow-x-auto bg-surface"
      >
        <table
          className="border-separate border-spacing-0 text-left table-fixed"
          style={{ width: Math.max(totalTableWidth, 100), minWidth: '100%' }}
        >
          <thead>
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id} className="bg-[var(--nf-table-header-bg)] h-10">
                {headerGroup.headers.map((header) => {
                  const isSelect = header.column.id === '_select';
                  const isPrimary = header.column.id === 'primary';
                  const stickyLeft = isSelect || (pinPrimary && isPrimary);
                  const leftOffset = isSelect ? 0 : SELECT_COL_WIDTH;
                  const isStickyEdge = (pinPrimary && isPrimary) || (!pinPrimary && isSelect);
                  const showStickyShadow = scrolledX && isStickyEdge;

                  return (
                    <th
                      key={header.id}
                      className={cn(
                        'box-border relative h-10 px-3 text-xs font-medium text-ink-2 border-b border-r border-border last:border-r-0 select-none whitespace-nowrap bg-[var(--nf-table-header-bg)] overflow-hidden',
                        isSelect && 'px-0',
                        stickyLeft ? 'sticky z-30 bg-[var(--nf-table-header-bg)]' : 'z-20',
                        isStickyEdge && 'border-r border-r-[rgba(28,31,35,0.12)]',
                        showStickyShadow && 'shadow-[4px_0_10px_-2px_rgba(28,31,35,0.08)]',
                      )}
                      style={{
                        width: header.getSize(),
                        minWidth: header.getSize(),
                        maxWidth: header.getSize(),
                        left: stickyLeft ? leftOffset : undefined,
                      }}
                    >
                      {header.isPlaceholder
                        ? null
                        : flexRender(header.column.columnDef.header, header.getContext())}

                      {header.column.getCanResize() && (
                        <div
                          data-testid={`resize-handle-${header.column.id}`}
                          onMouseDown={header.getResizeHandler()}
                          onTouchStart={header.getResizeHandler()}
                          onMouseUp={() => handleResizePointerUp(header.column.id)}
                          onTouchEnd={() => handleResizePointerUp(header.column.id)}
                          title="拖动调整列宽"
                          className={cn(
                            'absolute top-0 right-0 h-full w-1.5 cursor-col-resize select-none touch-none transition-colors hover:bg-primary/50',
                            header.column.getIsResizing() && 'bg-primary',
                          )}
                        />
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {groups && groups.length > 0 && groupBy.length > 0
              ? renderGroupedRows(groups, 0, 'root')
              : table.getRowModel().rows.map((rm) => renderRowCells(rm))}
          </tbody>
        </table>
      </div>

      {/* 表格右下角轻量汇总信息（对齐飞书项目） */}
      <div className="flex items-center justify-end gap-4 px-4 h-9 border-t border-border bg-surface text-xs text-ink-2 tabular-nums">
        <span>
          总项数 <b className="font-semibold text-ink-0">{rows.length}</b>
        </span>
        <span>
          已完成 <b className="font-semibold text-ink-0">{completedCount}</b>
        </span>
        <span>
          完成进度 <b className="font-semibold text-ink-0">{completionPct}%</b>
        </span>
      </div>
    </div>
  );
}
