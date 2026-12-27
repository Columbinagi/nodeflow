import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  Crosshair,
} from 'lucide-react';
import {
  addCalendarDays,
  diffCalendarDays,
  recalculateNodeScheduleEnvelope,
  toCalendarDateString,
  type IRepository,
  type SubtaskInstance,
  type TemplateVersion,
  type User,
  type ViewQueryRow,
  type WorkItemInstance,
} from '@nodeflow/domain';
import { cn } from '../../lib/utils';

export type GanttScale = 'day' | 'week' | 'month';

export interface GanttTimelineViewProps {
  rows: ViewQueryRow[];
  templateVersion: TemplateVersion | null;
  users: User[];
  currentUser: User | null;
  repo: IRepository;
  onOpenInstance: (instance: WorkItemInstance) => void;
  onInstanceUpdated: () => Promise<void>;
  onNotify: (tone: 'ok' | 'err' | 'warn', message: string) => void;
}

interface TreeRow {
  id: string;
  kind: 'instance' | 'node';
  instance: WorkItemInstance;
  nodeDefId?: string;
  nodeInstanceId?: string;
  label: string;
  code?: string;
  ownerIds: string[];
  plannedStart?: string;
  plannedEnd?: string;
  progress: number; // 0..1
  isCompleted: boolean;
  isMilestone: boolean;
  overdueDays: number;
  hasChildren: boolean;
  isExpanded: boolean;
  isFrozen: boolean;
  isTerminated: boolean;
}

interface DragState {
  rowId: string;
  instanceId: string;
  nodeInstanceId?: string;
  mode: 'move' | 'resize-left' | 'resize-right';
  startClientX: number;
  origStart: string;
  origEnd: string;
  curStart: string;
  curEnd: string;
  tooltipX: number;
  tooltipY: number;
}

const ROW_H = 40;
const LEFT_W = 320;
const DAY_PX: Record<GanttScale, number> = {
  day: 36,
  week: 16,
  month: 6,
};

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

function normalizeDateStr(raw?: string): string | undefined {
  if (!raw) return undefined;
  return raw.slice(0, 10);
}

function parseLocalDate(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1);
}

function shiftDate(ymd: string, deltaDays: number): string {
  return addCalendarDays(ymd, deltaDays);
}

function formatMmDd(ymd: string): string {
  return ymd.length >= 10 ? ymd.slice(5) : ymd;
}

function isoWeekLabel(d: Date): string {
  const tmp = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `W${String(weekNo).padStart(2, '0')}`;
}

export function GanttTimelineView({
  rows,
  templateVersion,
  users,
  currentUser,
  repo,
  onOpenInstance,
  onInstanceUpdated,
  onNotify,
}: GanttTimelineViewProps) {
  const [scale, setScale] = useState<GanttScale>('day');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    const first = rows.find((r) => r.instance.nodeInstances.length > 0)?.instance.id;
    return first ? new Set([first]) : new Set();
  });
  const [dragState, setDragState] = useState<DragState | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const today = useMemo(() => toCalendarDateString(new Date()), []);
  const userById = useMemo(() => {
    const m = new Map<string, User>();
    for (const u of users) m.set(u.id, u);
    return m;
  }, [users]);

  const toggleExpand = (instanceId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(instanceId)) next.delete(instanceId);
      else next.add(instanceId);
      return next;
    });
  };

  // 构建左侧树表扁平行
  const treeRows = useMemo<TreeRow[]>(() => {
    const out: TreeRow[] = [];
    for (const row of rows) {
      const inst = row.instance;
      const activeNodes = inst.nodeInstances.filter((ni) => ni.activationState === 'active');
      const hasChildren = activeNodes.length > 0;
      const isExpanded = hasChildren && expandedIds.has(inst.id);
      const completedNodes = activeNodes.filter((ni) => ni.runStatus === 'completed').length;
      const progress =
        inst.isCompleted
          ? 1
          : activeNodes.length > 0
          ? completedNodes / activeNodes.length
          : 0;

      const pStart = normalizeDateStr(inst.plannedStart);
      const pEnd = normalizeDateStr(inst.plannedEnd) ?? pStart;
      const overdueDays =
        !inst.isCompleted && pEnd ? Math.max(0, diffCalendarDays(today, pEnd)) : 0;

      out.push({
        id: `inst:${inst.id}`,
        kind: 'instance',
        instance: inst,
        label: inst.title,
        code: inst.code,
        ownerIds: inst.ownerIds,
        plannedStart: pStart,
        plannedEnd: pEnd,
        progress,
        isCompleted: inst.isCompleted,
        isMilestone: Boolean(pStart && pEnd && pStart === pEnd && activeNodes.length === 0),
        overdueDays,
        hasChildren,
        isExpanded,
        isFrozen: inst.lifecycleState === 'frozen',
        isTerminated: inst.lifecycleState === 'terminated',
      });

      if (isExpanded) {
        const sortedNodes = [...activeNodes].sort((a, b) => {
          const da = templateVersion?.nodes.find((n) => n.id === a.nodeDefId);
          const db = templateVersion?.nodes.find((n) => n.id === b.nodeDefId);
          return (
            (da?.columnIndex ?? 0) - (db?.columnIndex ?? 0) ||
            (da?.rowIndex ?? 0) - (db?.rowIndex ?? 0) ||
            (da?.sortOrder ?? 0) - (db?.sortOrder ?? 0)
          );
        });
        for (const ni of sortedNodes) {
          const def = templateVersion?.nodes.find((n) => n.id === ni.nodeDefId);
          const nStart = normalizeDateStr(ni.plannedStart);
          const nEnd = normalizeDateStr(ni.plannedEnd) ?? nStart;
          const isDone = ni.runStatus === 'completed';
          const isMilestone = Boolean(
            def?.isMilestone ||
              def?.nodeKind === 'milestone' ||
              def?.nodeKind === 'gate' ||
              (nStart && nEnd && nStart === nEnd),
          );
          const nodeOverdue =
            !isDone && nEnd ? Math.max(0, diffCalendarDays(today, nEnd)) : 0;
          out.push({
            id: `node:${ni.id}`,
            kind: 'node',
            instance: inst,
            nodeDefId: ni.nodeDefId,
            nodeInstanceId: ni.id,
            label: def ? `${def.nodeCode} ${def.name}` : ni.nodeDefId,
            ownerIds: ni.assigneeIds,
            plannedStart: nStart,
            plannedEnd: nEnd,
            progress: isDone ? 1 : ni.runStatus === 'in_progress' ? 0.5 : 0,
            isCompleted: isDone,
            isMilestone,
            overdueDays: nodeOverdue,
            hasChildren: false,
            isExpanded: false,
            isFrozen: inst.lifecycleState === 'frozen' || Boolean(ni.isFrozen),
            isTerminated: inst.lifecycleState === 'terminated',
          });
        }
      }
    }
    return out;
  }, [rows, expandedIds, templateVersion, today]);

  // 计算时间轴起止范围
  const timelineBounds = useMemo(() => {
    let minD = shiftDate(today, -14);
    let maxD = shiftDate(today, 35);
    for (const tr of treeRows) {
      if (tr.plannedStart && tr.plannedStart < minD) minD = tr.plannedStart;
      if (tr.plannedEnd && tr.plannedEnd > maxD) maxD = tr.plannedEnd;
    }
    minD = shiftDate(minD, -7);
    maxD = shiftDate(maxD, 14);
    const totalDays = Math.max(30, diffCalendarDays(maxD, minD) + 1);
    return { minD, maxD, totalDays };
  }, [treeRows, today]);

  const pxPerDay = DAY_PX[scale];
  const timelineWidth = timelineBounds.totalDays * pxPerDay;
  const todayX = diffCalendarDays(today, timelineBounds.minD) * pxPerDay;

  // 双层表头分桶
  const headerGroups = useMemo(() => {
    const months: Array<{ key: string; label: string; left: number; width: number }> = [];
    const subTicks: Array<{
      key: string;
      label: string;
      left: number;
      width: number;
      isWeekend: boolean;
      isToday: boolean;
    }> = [];

    let curMonthKey = '';
    let curMonthStart = 0;
    let curMonthDays = 0;

    for (let i = 0; i < timelineBounds.totalDays; i++) {
      const ymd = shiftDate(timelineBounds.minD, i);
      const d = parseLocalDate(ymd);
      const mKey = ymd.slice(0, 7);
      if (mKey !== curMonthKey) {
        if (curMonthKey) {
          months.push({
            key: curMonthKey,
            label: `${curMonthKey.slice(0, 4)}年${Number(curMonthKey.slice(5, 7))}月`,
            left: curMonthStart * pxPerDay,
            width: curMonthDays * pxPerDay,
          });
        }
        curMonthKey = mKey;
        curMonthStart = i;
        curMonthDays = 1;
      } else {
        curMonthDays += 1;
      }

      const dow = d.getDay();
      if (scale === 'day') {
        subTicks.push({
          key: ymd,
          label: String(d.getDate()),
          left: i * pxPerDay,
          width: pxPerDay,
          isWeekend: dow === 0 || dow === 6,
          isToday: ymd === today,
        });
      }
    }
    if (curMonthKey) {
      months.push({
        key: curMonthKey,
        label: `${curMonthKey.slice(0, 4)}年${Number(curMonthKey.slice(5, 7))}月`,
        left: curMonthStart * pxPerDay,
        width: curMonthDays * pxPerDay,
      });
    }

    if (scale === 'week') {
      let i = 0;
      while (i < timelineBounds.totalDays) {
        const ymd = shiftDate(timelineBounds.minD, i);
        const d = parseLocalDate(ymd);
        const daysToEndOfWeek = d.getDay() === 0 ? 1 : 8 - d.getDay();
        const span = Math.min(daysToEndOfWeek, timelineBounds.totalDays - i);
        subTicks.push({
          key: `w_${ymd}`,
          label: `${isoWeekLabel(d)} ${formatMmDd(ymd)}`,
          left: i * pxPerDay,
          width: span * pxPerDay,
          isWeekend: false,
          isToday: false,
        });
        i += span;
      }
    } else if (scale === 'month') {
      for (const m of months) {
        subTicks.push({
          key: `ms_${m.key}`,
          label: `${Number(m.key.slice(5, 7))}月`,
          left: m.left,
          width: m.width,
          isWeekend: false,
          isToday: false,
        });
      }
    }

    return { months, subTicks };
  }, [timelineBounds, pxPerDay, scale, today]);

  const handleScrollToday = () => {
    const el = scrollRef.current;
    if (!el) return;
    const target = Math.max(0, todayX - el.clientWidth / 2);
    el.scrollTo({ left: target, behavior: 'smooth' });
  };

  const persistScheduleChange = async (
    instance: WorkItemInstance,
    nodeInstanceId: string | undefined,
    newStart: string,
    newEnd: string,
  ) => {
    if (!currentUser) return;
    const nowIso = new Date().toISOString();

    if (nodeInstanceId) {
      const subs: SubtaskInstance[] = await repo.listSubtasks(instance.id);
      const patched: WorkItemInstance = {
        ...instance,
        nodeInstances: instance.nodeInstances.map((ni) =>
          ni.id === nodeInstanceId
            ? { ...ni, plannedStart: newStart, plannedEnd: newEnd, updatedAt: nowIso }
            : ni,
        ),
        updatedBy: currentUser.id,
        updatedAt: nowIso,
      };
      const enveloped = recalculateNodeScheduleEnvelope(patched, subs);
      const def = templateVersion?.nodes.find(
        (n) =>
          n.id ===
          instance.nodeInstances.find((x) => x.id === nodeInstanceId)?.nodeDefId,
      );
      await repo.saveInstance(
        enveloped,
        currentUser.id,
        `甘特图调整节点 ${def?.nodeCode ?? ''} 排期为 ${newStart} ~ ${newEnd}（已重算实例包络）`,
      );
      await onInstanceUpdated();
      onNotify(
        'ok',
        `已更新 ${instance.code} ${def?.nodeCode ?? '节点'} 排期至 ${formatMmDd(newStart)} → ${formatMmDd(newEnd)}`,
      );
    } else {
      const patched: WorkItemInstance = {
        ...instance,
        plannedStart: newStart,
        plannedEnd: newEnd,
        updatedBy: currentUser.id,
        updatedAt: nowIso,
      };
      await repo.saveInstance(
        patched,
        currentUser.id,
        `甘特图调整 ${instance.code} 排期为 ${newStart} ~ ${newEnd}`,
      );
      await onInstanceUpdated();
      onNotify(
        'ok',
        `已更新 ${instance.code} 排期至 ${formatMmDd(newStart)} → ${formatMmDd(newEnd)}`,
      );
    }
  };

  const handleOneClickSchedule = async (tr: TreeRow) => {
    if (tr.isFrozen || tr.isTerminated) {
      onNotify('warn', `${tr.instance.code} 处于只读状态，无法排期`);
      return;
    }
    const end = shiftDate(today, 3);
    await persistScheduleChange(tr.instance, tr.nodeInstanceId, today, end);
  };

  const beginDrag = (
    e: React.PointerEvent<HTMLElement>,
    tr: TreeRow,
    mode: DragState['mode'],
  ) => {
    e.stopPropagation();
    if (!tr.plannedStart || !tr.plannedEnd) return;
    if (tr.isFrozen || tr.isTerminated) {
      onNotify('warn', `${tr.instance.code} 当前处于冻结/终止状态，仅只读不可拖拽改期`);
      return;
    }
    const target = e.currentTarget;
    target.setPointerCapture?.(e.pointerId);
    setDragState({
      rowId: tr.id,
      instanceId: tr.instance.id,
      nodeInstanceId: tr.nodeInstanceId,
      mode,
      startClientX: e.clientX,
      origStart: tr.plannedStart,
      origEnd: tr.plannedEnd,
      curStart: tr.plannedStart,
      curEnd: tr.plannedEnd,
      tooltipX: e.clientX,
      tooltipY: e.clientY,
    });
  };

  const onPointerMoveBar = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState) return;
    const dx = e.clientX - dragState.startClientX;
    const deltaDays = Math.round(dx / pxPerDay);
    let nextStart = dragState.origStart;
    let nextEnd = dragState.origEnd;

    if (dragState.mode === 'move') {
      nextStart = shiftDate(dragState.origStart, deltaDays);
      nextEnd = shiftDate(dragState.origEnd, deltaDays);
    } else if (dragState.mode === 'resize-left') {
      const candidate = shiftDate(dragState.origStart, deltaDays);
      nextStart = candidate <= dragState.origEnd ? candidate : dragState.origEnd;
    } else {
      const candidate = shiftDate(dragState.origEnd, deltaDays);
      nextEnd = candidate >= dragState.origStart ? candidate : dragState.origStart;
    }

    setDragState((prev) =>
      prev
        ? {
            ...prev,
            curStart: nextStart,
            curEnd: nextEnd,
            tooltipX: e.clientX,
            tooltipY: e.clientY,
          }
        : null,
    );
  };

  const onPointerUpBar = () => {
    if (!dragState) return;
    const finished = dragState;
    setDragState(null);
    if (finished.curStart === finished.origStart && finished.curEnd === finished.origEnd) {
      return;
    }
    const targetRow = treeRows.find((r) => r.id === finished.rowId);
    if (!targetRow) return;
    void persistScheduleChange(
      targetRow.instance,
      finished.nodeInstanceId,
      finished.curStart,
      finished.curEnd,
    );
  };

  return (
    <div
      className="w-full min-w-0 bg-surface select-none"
      onPointerMove={onPointerMoveBar}
      onPointerUp={onPointerUpBar}
      onPointerCancel={() => setDragState(null)}
    >
      {/* 顶部刻度切换栏 */}
      <div className="px-4 py-2 border-b border-border flex flex-wrap items-center justify-between gap-2 text-xs text-ink-2">
        <div className="flex items-center gap-3 tabular-nums">
          <span>
            共 <b className="font-semibold text-ink-0">{rows.length}</b> 项
          </span>
          <span className="text-ink-faint">拖拽排期条可平移日期，拖拽左右边缘可拉伸工期</span>
        </div>

        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="甘特时间刻度"
            className="inline-flex items-center p-0.5 rounded-[7px] bg-fill-0"
          >
            {(
              [
                { key: 'day', label: '日' },
                { key: 'week', label: '周' },
                { key: 'month', label: '月' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                data-gantt-scale={opt.key}
                onClick={() => setScale(opt.key)}
                className={cn(
                  'h-6 px-2.5 rounded-[5px] text-xs font-medium transition-all',
                  scale === opt.key
                    ? 'bg-surface text-primary shadow-[var(--nf-shadow-card)]'
                    : 'text-ink-2 hover:text-ink-0',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleScrollToday}
            className="h-7 px-2.5 rounded-[6px] text-xs font-medium text-ink-1 hover:bg-fill-0 inline-flex items-center gap-1 transition-colors"
          >
            <Crosshair className="w-3.5 h-3.5 text-primary" />
            <span>定位今天</span>
          </button>
        </div>
      </div>

      {/* 主体：左固定 320px 树表 + 右横向滚动时间轴 */}
      <div className="flex w-full min-w-0 overflow-hidden">
        {/* 左侧紧凑树表 */}
        <div
          className="shrink-0 border-r border-border bg-surface"
          style={{ width: LEFT_W }}
        >
          {/* 表头（高度与右侧双层标尺 52px 对齐） */}
          <div className="h-[52px] px-3 border-b border-border bg-[var(--nf-table-header-bg)] flex items-end pb-2 text-xs font-medium text-ink-2">
            <span className="flex-1 min-w-0">工作项 / 节点</span>
            <span className="w-10 text-center shrink-0">负责人</span>
            <span className="w-12 text-right shrink-0">工期</span>
          </div>

          {/* 树行 */}
          <div>
            {treeRows.map((tr) => {
              const owner = tr.ownerIds[0] ? userById.get(tr.ownerIds[0]) : undefined;
              const startStr =
                dragState?.rowId === tr.id ? dragState.curStart : tr.plannedStart;
              const endStr =
                dragState?.rowId === tr.id ? dragState.curEnd : tr.plannedEnd;
              const days =
                startStr && endStr
                  ? tr.isMilestone
                    ? 0
                    : Math.max(1, diffCalendarDays(endStr, startStr) + 1)
                  : null;

              return (
                <div
                  key={tr.id}
                  data-gantt-tree-row={tr.id}
                  style={{ height: ROW_H }}
                  className={cn(
                    'px-3 border-b border-border flex items-center gap-1.5 hover:bg-fill-0/70 transition-colors',
                    tr.kind === 'node' && 'bg-[var(--nf-canvas-subtle)]/50',
                  )}
                >
                  <div
                    className={cn(
                      'flex-1 min-w-0 flex items-center gap-1',
                      tr.kind === 'node' && 'pl-5',
                    )}
                  >
                    {tr.hasChildren ? (
                      <button
                        type="button"
                        aria-label={tr.isExpanded ? '收起节点子行' : '展开节点子行'}
                        data-gantt-expand={tr.instance.id}
                        onClick={() => toggleExpand(tr.instance.id)}
                        className="w-5 h-5 rounded-[4px] inline-flex items-center justify-center text-ink-faint hover:text-ink-0 hover:bg-fill-1 shrink-0"
                      >
                        {tr.isExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                      </button>
                    ) : (
                      <span className="w-5 shrink-0" />
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenInstance(tr.instance)}
                      className="min-w-0 flex-1 text-left flex items-center gap-1.5 hover:text-primary transition-colors"
                    >
                      {tr.code && (
                        <span className="text-[11px] font-medium text-ink-faint tabular-nums shrink-0">
                          {tr.code}
                        </span>
                      )}
                      <span
                        className={cn(
                          'truncate text-[13px]',
                          tr.kind === 'instance'
                            ? 'font-medium text-ink-0'
                            : 'font-normal text-ink-1',
                        )}
                      >
                        {tr.label}
                      </span>
                    </button>
                  </div>

                  <div className="w-10 flex justify-center shrink-0">
                    {owner ? (
                      <span
                        title={owner.displayName}
                        className={cn(
                          'w-5 h-5 rounded-full text-[10px] font-semibold inline-flex items-center justify-center',
                          getAvatarBg(owner.id),
                        )}
                      >
                        {owner.displayName.slice(0, 1)}
                      </span>
                    ) : (
                      <span className="text-xs text-ink-faint">-</span>
                    )}
                  </div>

                  <div className="w-12 text-right text-xs text-ink-2 tabular-nums shrink-0">
                    {days !== null ? `${days}d` : '-'}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 右侧横向滚动时间轴 */}
        <div
          ref={scrollRef}
          className="flex-1 min-w-0 overflow-x-auto relative"
          data-testid="gantt-timeline-scroll"
        >
          <div className="relative" style={{ width: timelineWidth }}>
            {/* 双层时间标尺（52px） */}
            <div className="h-[52px] border-b border-border bg-[var(--nf-table-header-bg)] relative sticky top-0 z-10">
              {/* 上层：年月（文案 sticky 吸附可视区左缘，滚动到月中也始终可见；overflow-clip 不影响 sticky） */}
              <div className="h-6 border-b border-border relative">
                {headerGroups.months.map((m) => (
                  <div
                    key={m.key}
                    className="absolute top-0 h-full border-r border-border flex items-center overflow-clip"
                    style={{ left: m.left, width: m.width }}
                  >
                    <span className="sticky left-0 px-2 text-[11px] font-medium text-ink-1 tabular-nums whitespace-nowrap">
                      {m.label}
                    </span>
                  </div>
                ))}
                {/* 「今天」徽标：置于年月层、对齐今日列中心，绝不遮挡下层日期数字 */}
                <span
                  aria-hidden="true"
                  className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 z-[1] inline-flex items-center h-4 px-1.5 rounded-full bg-primary text-white text-[10px] font-medium leading-none whitespace-nowrap shadow-[0_0_0_2px_var(--nf-table-header-bg)]"
                  style={{ left: todayX + pxPerDay / 2 }}
                >
                  今天
                </span>
              </div>
              {/* 下层：日 / 周 / 月 */}
              <div className="h-7 relative">
                {headerGroups.subTicks.map((t) => (
                  <div
                    key={t.key}
                    className={cn(
                      'absolute top-0 h-full border-r border-border flex items-center justify-center text-[11px] tabular-nums whitespace-nowrap overflow-hidden',
                      t.isToday
                        ? 'text-primary font-semibold bg-primary-light/60'
                        : t.isWeekend
                        ? 'text-ink-faint bg-[rgba(28,31,35,0.03)]'
                        : 'text-ink-2',
                    )}
                    style={{ left: t.left, width: t.width }}
                  >
                    {t.label}
                  </div>
                ))}
              </div>
            </div>

            {/* 网格背景 + 周末底色 + 行线 */}
            <div
              className="relative"
              style={{ height: treeRows.length * ROW_H }}
            >
              {/* 周末竖条底色（日刻度下显现） */}
              {scale === 'day' &&
                headerGroups.subTicks
                  .filter((t) => t.isWeekend)
                  .map((t) => (
                    <div
                      key={`wk_${t.key}`}
                      className="absolute top-0 bottom-0 bg-[rgba(28,31,35,0.025)] pointer-events-none"
                      style={{ left: t.left, width: t.width }}
                    />
                  ))}

              {/* 今天参考竖线 */}
              <div
                data-testid="gantt-today-line"
                className="absolute top-0 bottom-0 w-[1.5px] bg-primary z-10 pointer-events-none"
                style={{ left: todayX + pxPerDay / 2 }}
              >
                <span className="sr-only">今天</span>
              </div>

              {/* 各行排期条 */}
              {treeRows.map((tr) => {
                const isDraggingThis = dragState?.rowId === tr.id;
                const startStr = isDraggingThis ? dragState.curStart : tr.plannedStart;
                const endStr = isDraggingThis ? dragState.curEnd : tr.plannedEnd;

                const hasDates = Boolean(startStr && endStr);
                const leftPx = hasDates
                  ? diffCalendarDays(startStr!, timelineBounds.minD) * pxPerDay
                  : 0;
                const spanDays = hasDates
                  ? Math.max(1, diffCalendarDays(endStr!, startStr!) + 1)
                  : 0;
                const barWidth = Math.max(24, spanDays * pxPerDay);

                const fillColor = tr.isCompleted
                  ? 'bg-[#3BB346]'
                  : tr.overdueDays > 0
                  ? 'bg-[#F93920]'
                  : tr.kind === 'instance'
                  ? 'bg-primary'
                  : 'bg-[#4E75F5]';
                const trackBg = tr.isCompleted
                  ? 'bg-[#ECF7EC] border-[#3BB346]/30'
                  : tr.overdueDays > 0
                  ? 'bg-[#FEF2ED] border-[#F93920]/30'
                  : tr.kind === 'instance'
                  ? 'bg-primary-light border-primary/25'
                  : 'bg-[#EEF2FD] border-primary/20';

                return (
                  <div
                    key={`bar_${tr.id}`}
                    style={{ height: ROW_H }}
                    className="relative border-b border-border flex items-center"
                  >
                    {!hasDates ? (
                      <div className="px-4 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleOneClickSchedule(tr)}
                          className="h-6 px-2 rounded-[6px] text-[11px] font-medium text-ink-2 hover:text-primary hover:bg-fill-0 inline-flex items-center gap-1 transition-colors"
                        >
                          <CalendarPlus className="w-3 h-3" />
                          <span>一键排期（今天起3天）</span>
                        </button>
                      </div>
                    ) : tr.isMilestone ? (
                      <div
                        data-gantt-milestone={tr.id}
                        style={{ left: leftPx + pxPerDay / 2 - 7 }}
                        onPointerDown={(e) => beginDrag(e, tr, 'move')}
                        title={`${tr.label} · 里程碑 ${startStr}`}
                        className={cn(
                          'absolute w-[14px] h-[14px] rotate-45 rounded-[2px] border-2 border-surface cursor-grab active:cursor-grabbing z-20 shadow-sm',
                          tr.isCompleted ? 'bg-[#3BB346]' : 'bg-[#F2B705]',
                        )}
                      />
                    ) : (
                      <div
                        data-gantt-bar={tr.id}
                        style={{ left: leftPx, width: barWidth }}
                        onPointerDown={(e) => beginDrag(e, tr, 'move')}
                        className={cn(
                          'group/bar absolute h-[22px] rounded-[7px] border overflow-visible flex items-center cursor-grab active:cursor-grabbing z-20 transition-shadow duration-150 hover:shadow-[0_1px_4px_rgba(31,35,41,0.12)]',
                          trackBg,
                          isDraggingThis && 'ring-2 ring-primary/40 shadow-md opacity-90',
                        )}
                      >
                        {/* 进度填充 */}
                        <div
                          className={cn(
                            'h-full rounded-l-[6px] transition-[width] duration-300 ease-out pointer-events-none',
                            fillColor,
                            tr.progress >= 0.99 && 'rounded-r-[6px]',
                          )}
                          style={{
                            width: `${Math.round(Math.max(0, Math.min(1, tr.progress)) * 100)}%`,
                          }}
                        />

                        {/* 左拉伸手柄 */}
                        <div
                          data-gantt-resize-left={tr.id}
                          onPointerDown={(e) => beginDrag(e, tr, 'resize-left')}
                          className="absolute -left-1 top-0 bottom-0 w-2.5 cursor-ew-resize z-30 flex items-center justify-center"
                        >
                          <span className="w-[3px] h-3 rounded-full bg-surface ring-1 ring-[rgba(31,35,41,0.18)] shadow-sm opacity-0 scale-y-75 group-hover/bar:opacity-100 group-hover/bar:scale-y-100 transition duration-150 pointer-events-none" />
                        </div>
                        {/* 右拉伸手柄 */}
                        <div
                          data-gantt-resize-right={tr.id}
                          onPointerDown={(e) => beginDrag(e, tr, 'resize-right')}
                          className="absolute -right-1 top-0 bottom-0 w-2.5 cursor-ew-resize z-30 flex items-center justify-center"
                        >
                          <span className="w-[3px] h-3 rounded-full bg-surface ring-1 ring-[rgba(31,35,41,0.18)] shadow-sm opacity-0 scale-y-75 group-hover/bar:opacity-100 group-hover/bar:scale-y-100 transition duration-150 pointer-events-none" />
                        </div>

                        {/* 条外右侧标签 / 超期警示 */}
                        <div className="absolute left-full ml-2 flex items-center gap-1.5 whitespace-nowrap pointer-events-none">
                          <span className="text-[11px] text-ink-2 tabular-nums">
                            {formatMmDd(startStr!)}–{formatMmDd(endStr!)}
                          </span>
                          {tr.overdueDays > 0 && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 h-4 rounded-[4px] bg-danger-bg text-danger-text text-[10px] font-medium">
                              <AlertCircle className="w-2.5 h-2.5" />
                              超期{tr.overdueDays}d
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* 拖拽实时日期 Tooltip */}
      {dragState && (
        <div
          className="fixed z-50 px-2.5 py-1 rounded-[6px] bg-[#1C1F23] text-white text-[11px] font-medium tabular-nums shadow-lg pointer-events-none"
          style={{ left: dragState.tooltipX + 12, top: dragState.tooltipY - 28 }}
        >
          {formatMmDd(dragState.curStart)} → {formatMmDd(dragState.curEnd)} ·{' '}
          {Math.max(1, diffCalendarDays(dragState.curEnd, dragState.curStart) + 1)}天
        </div>
      )}
    </div>
  );
}
