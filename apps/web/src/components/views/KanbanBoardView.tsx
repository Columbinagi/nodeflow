import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Calendar,
  CheckCircle2,
  Inbox,
  MoreHorizontal,
  Plus,
} from 'lucide-react';
import {
  transitionState,
  type EdgeDef,
  type FieldDef,
  type IRepository,
  type TemplateVersion,
  type User,
  type ViewQueryRow,
  type WorkItemInstance,
} from '@nodeflow/domain';
import { StateTransitionDialog } from '../flow/StateTransitionDialog';
import { Button, Input, Popover, Select } from '../ui';
import { cn, formatShortDate } from '../../lib/utils';

export interface KanbanQuickCreatePatch {
  currentStateId?: string;
  status?: string;
  priority?: string;
  fieldKey?: string;
  fieldValue?: unknown;
}

export interface KanbanBoardViewProps {
  rows: ViewQueryRow[];
  flowMode: 'node_flow' | 'state_flow';
  templateVersion: TemplateVersion | null;
  fieldDefs: FieldDef[];
  users: User[];
  currentUser: User | null;
  allInstances: WorkItemInstance[];
  repo: IRepository;
  onOpenInstance: (instance: WorkItemInstance) => void;
  onQuickCreateInGroup: (title: string, patch: KanbanQuickCreatePatch) => Promise<void>;
  onInstanceUpdated: () => Promise<void>;
  onNotify: (tone: 'ok' | 'err' | 'warn', message: string) => void;
}

interface KanbanColumnDef {
  id: string;
  label: string;
  dotColor: string;
  badgeBg?: string;
  badgeText?: string;
}

const DEFAULT_DOT_COLORS = [
  '#8F959E',
  '#3250EB',
  '#F2B705',
  '#3BB346',
  '#6F5FF4',
  '#FC8800',
  '#F93920',
];

const AVATAR_BG = [
  'bg-primary text-white',
  'bg-[#3BB346] text-white',
  'bg-[#FC8800] text-white',
  'bg-[#6F5FF4] text-white',
  'bg-[#0EA5E9] text-white',
];

function getAvatarBg(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) hash = (hash * 31 + uid.charCodeAt(i)) | 0;
  return AVATAR_BG[Math.abs(hash) % AVATAR_BG.length] ?? AVATAR_BG[0]!;
}

function getOptionColor(token?: string, idx = 0): string {
  if (!token) return DEFAULT_DOT_COLORS[idx % DEFAULT_DOT_COLORS.length]!;
  if (token.startsWith('#')) return token;
  const map: Record<string, string> = {
    red: '#F93920',
    amber: '#FC8800',
    yellow: '#F2B705',
    green: '#3BB346',
    blue: '#3250EB',
    violet: '#6F5FF4',
    purple: '#6F5FF4',
    gray: '#8F959E',
    neutral: '#8F959E',
    slate: '#8F959E',
  };
  return map[token] ?? DEFAULT_DOT_COLORS[idx % DEFAULT_DOT_COLORS.length]!;
}

function shortMmDd(dateStr?: string): string {
  if (!dateStr) return '';
  const s = formatShortDate(dateStr);
  return s.length >= 10 ? s.slice(5) : s;
}

export function KanbanBoardView({
  rows,
  flowMode,
  templateVersion,
  fieldDefs,
  users,
  currentUser,
  allInstances,
  repo,
  onOpenInstance,
  onQuickCreateInGroup,
  onInstanceUpdated,
  onNotify,
}: KanbanBoardViewProps) {
  const singleSelectFields = useMemo(
    () =>
      fieldDefs.filter(
        (f) => f.dataType === 'single_select' && f.options.length > 0,
      ),
    [fieldDefs],
  );

  const defaultGroupFieldKey = useMemo(() => {
    const pri = singleSelectFields.find((f) => f.fieldKey === 'priority');
    return pri?.fieldKey ?? singleSelectFields[0]?.fieldKey ?? 'priority';
  }, [singleSelectFields]);

  const [groupFieldKey, setGroupFieldKey] = useState<string>(defaultGroupFieldKey);
  const effectiveGroupFieldKey = singleSelectFields.some((f) => f.fieldKey === groupFieldKey)
    ? groupFieldKey
    : defaultGroupFieldKey;

  const groupFieldDef = useMemo(
    () => singleSelectFields.find((f) => f.fieldKey === effectiveGroupFieldKey) ?? null,
    [singleSelectFields, effectiveGroupFieldKey],
  );
  /** 纯展示去噪：按「优先级」分列时，列标题已表达优先级，卡片内不再重复 */
  const hidePriorityBadge = flowMode === 'node_flow' && groupFieldDef?.fieldKey === 'priority';

  // 拖拽状态
  const [draggingInstanceId, setDraggingInstanceId] = useState<string | null>(null);
  const [dragOverColId, setDragOverColId] = useState<string | null>(null);

  // 行内新建状态
  const [creatingColId, setCreatingColId] = useState<string | null>(null);
  const [createTitle, setCreateTitle] = useState('');
  const [createBusy, setCreateBusy] = useState(false);

  // 卡片操作菜单
  const [menuOpenCardId, setMenuOpenCardId] = useState<string | null>(null);

  // 状态流必填流转弹窗
  const [fsmDialogState, setFsmDialogState] = useState<{
    instance: WorkItemInstance;
    edge: EdgeDef;
  } | null>(null);

  // 构建分栏定义
  const columns = useMemo<KanbanColumnDef[]>(() => {
    if (flowMode === 'state_flow') {
      if (!templateVersion) return [];
      return [...templateVersion.nodes]
        .sort((a, b) => a.sortOrder - b.sortOrder || a.columnIndex - b.columnIndex)
        .map((n, idx) => {
          const stage = n.stageId
            ? templateVersion.stages.find((s) => s.id === n.stageId)
            : undefined;
          const isDone = n.name.includes('完成') || n.name.includes('关闭') || n.nodeCode === 'DONE';
          return {
            id: n.id,
            label: n.name,
            dotColor: isDone
              ? '#3BB346'
              : getOptionColor(stage?.colorToken, idx),
          };
        });
    }

    // 节点流：严格按单选字段分列，绝不暴露按全局状态拖拽
    if (!groupFieldDef) {
      return [{ id: '__ungrouped__', label: '未分组', dotColor: '#8F959E' }];
    }
    const cols: KanbanColumnDef[] = groupFieldDef.options.map((opt, idx) => ({
      id: opt.optionId,
      label: opt.label,
      dotColor: getOptionColor(opt.color, idx),
    }));
    cols.push({
      id: '__unset__',
      label: `未设置${groupFieldDef.label}`,
      dotColor: '#8F959E',
    });
    return cols;
  }, [flowMode, templateVersion, groupFieldDef]);

  const getRowColumnId = (row: ViewQueryRow): string => {
    const inst = row.instance;
    if (flowMode === 'state_flow') {
      if (inst.currentStateId && columns.some((c) => c.id === inst.currentStateId)) {
        return inst.currentStateId;
      }
      const matchByName = columns.find((c) => c.label === inst.status);
      return matchByName?.id ?? columns[0]?.id ?? '__unset__';
    }
    if (!groupFieldDef) return '__ungrouped__';
    const rawVal =
      groupFieldDef.fieldKey === 'priority'
        ? inst.priority ?? inst.fields[groupFieldDef.fieldKey]
        : inst.fields[groupFieldDef.fieldKey];
    if (typeof rawVal === 'string' && columns.some((c) => c.id === rawVal)) {
      return rawVal;
    }
    return '__unset__';
  };

  const rowsByColumn = useMemo(() => {
    const map = new Map<string, ViewQueryRow[]>();
    for (const col of columns) map.set(col.id, []);
    for (const row of rows) {
      const colId = getRowColumnId(row);
      const bucket = map.get(colId);
      if (bucket) bucket.push(row);
      else if (columns[0]) map.get(columns[0].id)?.push(row);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, columns, flowMode, groupFieldDef?.fieldKey]);

  const priorityMeta = useMemo(() => {
    const pField = fieldDefs.find((f) => f.fieldKey === 'priority');
    const map = new Map<string, { label: string; tone: string }>();
    for (const opt of pField?.options ?? []) {
      const lower = opt.label.toLowerCase();
      const tone =
        lower.includes('p0') || lower.includes('紧急')
          ? 'bg-danger-bg text-danger-text'
          : lower.includes('p1') || lower.includes('高')
          ? 'bg-warning-bg text-warning-text'
          : lower.includes('p2')
          ? 'bg-primary-light text-primary'
          : 'bg-fill-0 text-ink-2';
      map.set(opt.optionId, { label: opt.label, tone });
    }
    return map;
  }, [fieldDefs]);

  const userById = useMemo(() => {
    const m = new Map<string, User>();
    for (const u of users) m.set(u.id, u);
    return m;
  }, [users]);

  const executeMoveToColumn = async (instance: WorkItemInstance, targetColId: string) => {
    setMenuOpenCardId(null);
    if (!currentUser) return;

    const currentRow = rows.find((r) => r.instance.id === instance.id);
    if (currentRow && getRowColumnId(currentRow) === targetColId) return;

    if (instance.lifecycleState === 'frozen' || instance.lifecycleState === 'terminated') {
      onNotify(
        'warn',
        `${instance.code} 当前处于${instance.lifecycleState === 'frozen' ? '冻结' : '终止'}状态，仅只读不可跨列变更`,
      );
      return;
    }

    if (flowMode === 'state_flow') {
      if (!templateVersion) return;
      const edge = templateVersion.edges.find(
        (e) =>
          e.edgeKind === 'state_transition' &&
          e.sourceNodeId === instance.currentStateId &&
          e.targetNodeId === targetColId,
      );
      if (!edge) {
        const targetCol = columns.find((c) => c.id === targetColId);
        onNotify(
          'warn',
          `${instance.code} 当前状态「${instance.status}」无直达「${targetCol?.label ?? targetColId}」的合法流转路径`,
        );
        return;
      }

      // 若目标出边含必填表单字段，自动弹出 StateTransitionDialog
      if (edge.transitionFormFields.some((f) => f.required)) {
        setFsmDialogState({ instance, edge });
        return;
      }

      const res = transitionState({
        instance,
        templateVersion,
        targetStateId: targetColId,
        actor: currentUser,
        formValues: instance.fields,
      });
      if (!res.ok) {
        onNotify('warn', res.error ?? '状态流转被规则拦截');
        return;
      }
      const targetName = templateVersion.nodes.find((n) => n.id === targetColId)?.name ?? targetColId;
      await repo.saveInstance(
        res.updatedInstance,
        currentUser.id,
        `看板拖拽状态流转：${instance.status} → ${targetName}`,
      );
      await onInstanceUpdated();
      onNotify('ok', `已将 ${instance.code} 流转至「${targetName}」`);
      return;
    }

    // 节点流：仅更新当前分组的单选字段
    if (!groupFieldDef) return;
    const nextVal = targetColId === '__unset__' ? undefined : targetColId;
    const targetLabel = columns.find((c) => c.id === targetColId)?.label ?? '未设置';
    const nowIso = new Date().toISOString();
    const updated: WorkItemInstance = {
      ...instance,
      priority:
        groupFieldDef.fieldKey === 'priority' ? (nextVal as string | undefined) : instance.priority,
      fields: {
        ...instance.fields,
        [groupFieldDef.fieldKey]: nextVal,
      },
      updatedBy: currentUser.id,
      updatedAt: nowIso,
    };
    await repo.saveInstance(
      updated,
      currentUser.id,
      `看板跨列修改 ${groupFieldDef.label} 为「${targetLabel}」`,
    );
    await onInstanceUpdated();
    onNotify('ok', `已将 ${instance.code} 的${groupFieldDef.label}更新为「${targetLabel}」`);
  };

  const handleConfirmInlineCreate = async (col: KanbanColumnDef) => {
    const trimmed = createTitle.trim();
    if (!trimmed || createBusy) return;
    setCreateBusy(true);
    try {
      const patch: KanbanQuickCreatePatch = {};
      if (flowMode === 'state_flow') {
        patch.currentStateId = col.id;
        patch.status = col.label;
      } else if (groupFieldDef && col.id !== '__unset__') {
        if (groupFieldDef.fieldKey === 'priority') patch.priority = col.id;
        patch.fieldKey = groupFieldDef.fieldKey;
        patch.fieldValue = col.id;
      }
      await onQuickCreateInGroup(trimmed, patch);
      setCreateTitle('');
      setCreatingColId(null);
    } finally {
      setCreateBusy(false);
    }
  };

  return (
    <div className="w-full min-w-0 bg-surface">
      {/* 看板轻量分组控制条 */}
      <div className="px-4 py-2 border-b border-border flex flex-wrap items-center justify-between gap-2 text-xs text-ink-2">
        <div className="flex items-center gap-2">
          <span className="font-medium text-ink-1">分组方式</span>
          {flowMode === 'state_flow' ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 h-6 rounded-[6px] bg-primary-light text-primary font-medium">
              工作项状态（拖拽触发合法流转）
            </span>
          ) : (
            <Select
              aria-label="看板分组字段"
              value={effectiveGroupFieldKey}
              onChange={(e) => setGroupFieldKey(e.target.value)}
              className="h-7 min-w-[136px] text-xs"
            >
              {singleSelectFields.map((f) => (
                <option key={f.fieldKey} value={f.fieldKey}>
                  按「{f.label}」分列
                </option>
              ))}
            </Select>
          )}
        </div>
        <div className="flex items-center gap-3 tabular-nums">
          <span>
            共 <b className="font-semibold text-ink-0">{rows.length}</b> 项 · {columns.length} 列
          </span>
          {flowMode === 'node_flow' && (
            <span className="text-ink-faint">节点流仅按字段分组，全局状态由节点规则自动派生</span>
          )}
        </div>
      </div>

      {/* 横向滚动看板列区 */}
      <div
        className="px-4 py-4 overflow-x-auto"
        data-testid="kanban-board-scroll"
      >
        <div className="flex items-start gap-3 min-w-max pb-2">
          {columns.map((col) => {
            const colRows = rowsByColumn.get(col.id) ?? [];
            const isOver = dragOverColId === col.id && draggingInstanceId !== null;
            const isCreatingHere = creatingColId === col.id;

            return (
              <section
                key={col.id}
                data-kanban-col={col.id}
                data-kanban-col-label={col.label}
                onDragOver={(e) => {
                  if (!draggingInstanceId) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverColId !== col.id) setDragOverColId(col.id);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setDragOverColId((prev) => (prev === col.id ? null : prev));
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const instId =
                    e.dataTransfer.getData('text/plain') || draggingInstanceId;
                  setDragOverColId(null);
                  setDraggingInstanceId(null);
                  if (!instId) return;
                  const targetRow = rows.find((r) => r.instance.id === instId);
                  if (targetRow) void executeMoveToColumn(targetRow.instance, col.id);
                }}
                className={cn(
                  'w-[280px] shrink-0 rounded-[10px] p-2 flex flex-col gap-2 transition-colors',
                  'bg-[var(--nf-column-bg)]',
                  isOver && 'ring-2 ring-dashed ring-primary bg-primary-light/40',
                )}
              >
                {/* 列头 */}
                <header className="group/col h-8 px-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: col.dotColor }}
                      aria-hidden="true"
                    />
                    <span className="text-[13px] font-medium text-ink-0 truncate">
                      {col.label}
                    </span>
                    <span className="text-xs text-ink-faint tabular-nums shrink-0">
                      {colRows.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={`在「${col.label}」新建`}
                    onClick={() => {
                      setCreatingColId(col.id);
                      setCreateTitle('');
                    }}
                    className="h-6 w-6 rounded-[6px] inline-flex items-center justify-center text-ink-faint hover:text-ink-0 hover:bg-fill-1 opacity-0 group-hover/col:opacity-100 focus-visible:opacity-100 transition-opacity"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </header>

                {/* 卡片列表 */}
                <div className="flex flex-col gap-2 min-h-[56px]">
                  {isOver && (
                    <div className="h-10 rounded-[10px] border-2 border-dashed border-primary bg-primary-light/60 flex items-center justify-center text-xs font-medium text-primary">
                      松手移入「{col.label}」
                    </div>
                  )}

                  {colRows.length === 0 && !isOver && !isCreatingHere && (
                    <div className="rounded-[10px] border border-dashed border-[var(--nf-border-control)] bg-surface/50 px-3 py-5 flex flex-col items-center gap-1.5 text-center text-xs text-ink-faint">
                      <Inbox className="w-4 h-4 text-ink-faint/70" strokeWidth={1.6} aria-hidden="true" />
                      <span>暂无工作项，可拖入卡片或下方新建</span>
                    </div>
                  )}

                  {colRows.map((row) => {
                    const inst = row.instance;
                    const isFrozen = inst.lifecycleState === 'frozen';
                    const isTerminated = inst.lifecycleState === 'terminated';
                    const isDragging = draggingInstanceId === inst.id;
                    // 去噪：按优先级分栏时，卡片内不再重复与列标题相同的优先级徽标
                    const pInfo =
                      inst.priority && !hidePriorityBadge
                        ? priorityMeta.get(inst.priority)
                        : undefined;
                    const firstActive = row.controls.activeNodes[0];
                    const activeNodesLabel = firstActive
                      ? `${firstActive.nodeCode} ${firstActive.name}`.trim()
                      : undefined;
                    const overdueDays =
                      row.controls.delayFlag.state === 'overdue'
                        ? row.controls.delayFlag.overdueDays
                        : 0;
                    const owners = inst.ownerIds
                      .map((uid) => userById.get(uid))
                      .filter((u): u is User => Boolean(u));

                    const completedNodes = inst.nodeInstances.filter(
                      (n) => n.activationState === 'active' && n.runStatus === 'completed',
                    ).length;
                    const activeNodeTotal = inst.nodeInstances.filter(
                      (n) => n.activationState === 'active',
                    ).length;

                    return (
                      <article
                        key={inst.id}
                        draggable={!isFrozen && !isTerminated}
                        data-kanban-card={inst.id}
                        data-kanban-code={inst.code}
                        onDragStart={(e) => {
                          setDraggingInstanceId(inst.id);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', inst.id);
                        }}
                        onDragEnd={() => {
                          setDraggingInstanceId(null);
                          setDragOverColId(null);
                        }}
                        onClick={() => onOpenInstance(inst)}
                        className={cn(
                          'group/card relative bg-surface rounded-[10px] border border-[var(--nf-border-card)] p-3',
                          'shadow-[var(--nf-shadow-card)] hover:shadow-[var(--nf-shadow-card-hover)] transition-all duration-150 cursor-pointer select-none',
                          isDragging && 'opacity-50 scale-[0.98] ring-2 ring-primary/40',
                          isTerminated && 'opacity-70',
                        )}
                      >
                        {/* 顶部：标题 + 菜单 */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="font-mono text-[11px] leading-4 text-ink-faint tracking-[0.02em] tabular-nums mb-1">
                              {inst.code}
                            </div>
                            <h3 className="text-[13px] font-semibold text-ink-0 leading-[19px] line-clamp-2 break-words">
                              {inst.title}
                            </h3>
                          </div>

                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="shrink-0"
                          >
                            <Popover
                              open={menuOpenCardId === inst.id}
                              onClose={() => setMenuOpenCardId(null)}
                              align="right"
                              ariaLabel={`${inst.code} 移动菜单`}
                              trigger={
                                <button
                                  type="button"
                                  aria-label={`${inst.code} 更多操作`}
                                  onClick={() =>
                                    setMenuOpenCardId((prev) =>
                                      prev === inst.id ? null : inst.id,
                                    )
                                  }
                                  className={cn(
                                    'h-6 w-6 rounded-[6px] inline-flex items-center justify-center text-ink-faint hover:text-ink-0 hover:bg-fill-0 transition-opacity',
                                    menuOpenCardId === inst.id
                                      ? 'opacity-100 bg-fill-0'
                                      : 'opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100',
                                  )}
                                >
                                  <MoreHorizontal className="w-3.5 h-3.5" />
                                </button>
                              }
                              panelClassName="w-48 p-1.5"
                            >
                              <div className="px-2 py-1 text-[11px] font-medium text-ink-faint flex items-center gap-1.5">
                                <ArrowRightLeft className="w-3 h-3" />
                                <span>移动至…</span>
                              </div>
                              <div className="flex flex-col gap-0.5">
                                {columns
                                  .filter((c) => c.id !== col.id)
                                  .map((targetCol) => (
                                    <button
                                      key={targetCol.id}
                                      type="button"
                                      onClick={() =>
                                        void executeMoveToColumn(inst, targetCol.id)
                                      }
                                      className="w-full px-2 py-1.5 rounded-[6px] text-left text-xs text-ink-1 hover:bg-fill-0 flex items-center gap-2 transition-colors"
                                    >
                                      <span
                                        className="w-2 h-2 rounded-full shrink-0"
                                        style={{ backgroundColor: targetCol.dotColor }}
                                      />
                                      <span className="truncate">{targetCol.label}</span>
                                    </button>
                                  ))}
                              </div>
                            </Popover>
                          </div>
                        </div>

                        {/* 第二类信息：≤ 2 个无框轻徽标（与列标题重复者已隐藏；无徽标时整行收起） */}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 empty:hidden">
                          {pInfo && (
                            <span
                              className={cn(
                                'inline-flex items-center px-1.5 h-5 rounded-[5px] text-[11px] font-medium',
                                pInfo.tone,
                              )}
                            >
                              {pInfo.label}
                            </span>
                          )}
                          {isFrozen ? (
                            <span className="inline-flex items-center px-1.5 h-5 rounded-[5px] text-[11px] font-medium bg-[#F5F0FE] text-[#6F5FF4]">
                              已冻结
                            </span>
                          ) : activeNodesLabel ? (
                            <span className="inline-flex items-center px-1.5 h-5 rounded-[5px] text-[11px] font-medium bg-fill-0 text-ink-1 max-w-[140px] truncate">
                              {activeNodesLabel}
                            </span>
                          ) : null}
                        </div>

                        {/* 第三/四类信息：排期/进度/超期 + 负责人正圆头像 */}
                        <div className="mt-2.5 pt-2 border-t border-border/70 h-[29px] flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 h-5 leading-5 text-[11px] text-ink-2 tabular-nums min-w-0">
                            {overdueDays > 0 && !inst.isCompleted ? (
                              <span className="inline-flex items-center gap-0.5 text-danger-text font-medium shrink-0">
                                <AlertCircle className="w-3 h-3" />
                                延期{overdueDays}天
                              </span>
                            ) : inst.isCompleted ? (
                              <span className="inline-flex items-center gap-0.5 text-success-text font-medium shrink-0">
                                <CheckCircle2 className="w-3 h-3" />
                                已完成
                              </span>
                            ) : inst.plannedEnd ? (
                              <span className="inline-flex items-center gap-1 shrink-0">
                                <Calendar className="w-3 h-3 text-ink-faint" />
                                {shortMmDd(inst.plannedEnd)}
                              </span>
                            ) : (
                              <span className="text-ink-faint shrink-0">未排期</span>
                            )}

                            {activeNodeTotal > 0 && (
                              <span className="inline-flex items-center gap-2 text-ink-faint shrink-0">
                                <span className="w-px h-2.5 bg-border" aria-hidden="true" />
                                {completedNodes}/{activeNodeTotal}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center -space-x-1.5 shrink-0">
                            {owners.slice(0, 2).map((u) => (
                              <span
                                key={u.id}
                                title={u.displayName}
                                className={cn(
                                  'w-5 h-5 rounded-full text-[10px] font-semibold inline-flex items-center justify-center ring-[1.5px] ring-surface',
                                  getAvatarBg(u.id),
                                )}
                              >
                                {u.displayName.slice(0, 1)}
                              </span>
                            ))}
                            {owners.length > 2 && (
                              <span className="w-5 h-5 rounded-full bg-fill-1 text-[10px] font-medium text-ink-1 inline-flex items-center justify-center ring-[1.5px] ring-surface">
                                +{owners.length - 2}
                              </span>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}

                  {/* 列底行内新建 */}
                  {isCreatingHere ? (
                    <div className="bg-surface rounded-[10px] border border-primary/40 p-2 shadow-[var(--nf-shadow-card)] space-y-2">
                      <Input
                        autoFocus
                        value={createTitle}
                        onChange={(e) => setCreateTitle(e.target.value)}
                        placeholder={`输入标题，回车新建到「${col.label}」`}
                        className="h-8 text-xs"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleConfirmInlineCreate(col);
                          } else if (e.key === 'Escape') {
                            setCreatingColId(null);
                            setCreateTitle('');
                          }
                        }}
                      />
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setCreatingColId(null);
                            setCreateTitle('');
                          }}
                        >
                          取消
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={!createTitle.trim() || createBusy}
                          onClick={() => void handleConfirmInlineCreate(col)}
                        >
                          创建
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setCreatingColId(col.id);
                        setCreateTitle('');
                      }}
                      className="w-full h-8 px-2 rounded-[8px] text-xs font-medium text-ink-2 hover:text-ink-0 hover:bg-fill-1 inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>新建</span>
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>

      {/* 状态流有必填流转表单时弹出真实流转弹窗 */}
      {templateVersion && fsmDialogState && (
        <StateTransitionDialog
          open={Boolean(fsmDialogState)}
          onClose={() => setFsmDialogState(null)}
          instance={fsmDialogState.instance}
          templateVersion={templateVersion}
          edge={fsmDialogState.edge}
          fieldDefs={fieldDefs}
          users={users}
          allInstances={allInstances}
          currentUser={currentUser}
          repo={repo}
          onSuccess={async () => {
            onNotify('ok', `已完成 ${fsmDialogState.instance.code} 状态流转`);
            await onInstanceUpdated();
          }}
        />
      )}
    </div>
  );
}
