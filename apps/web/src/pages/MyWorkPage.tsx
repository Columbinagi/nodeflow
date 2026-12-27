import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import {
  diffCalendarDays,
  toCalendarDateString,
  type SubtaskInstance,
  type TemplateVersion,
  type WorkItemInstance,
} from '@nodeflow/domain';
import { useApp } from '../context/AppContext';
import { cn } from '../lib/utils';
import {
  MyWorkIcon,
  NodeFlowTypeIcon,
  StateFlowTypeIcon,
} from '../components/ui/NavIcons';

type TimeBucket = 'overdue' | 'today' | 'week' | 'month' | 'future' | 'unscheduled';
type TodoKindFilter = 'all' | 'node' | 'subtask' | 'state';

interface TodoItem {
  key: string;
  kind: 'node' | 'subtask' | 'state';
  instanceId: string;
  instanceCode: string;
  instanceTitle: string;
  title: string;
  plannedEnd?: string;
  bucket: TimeBucket;
  overdueDays: number;
  lifecycleState: WorkItemInstance['lifecycleState'];
}

function classifyBucket(
  plannedEnd: string | undefined,
  today: string,
): { bucket: TimeBucket; overdueDays: number } {
  if (!plannedEnd) return { bucket: 'unscheduled', overdueDays: 0 };
  const diff = diffCalendarDays(today, plannedEnd);
  if (diff > 0) return { bucket: 'overdue', overdueDays: diff };
  if (diff === 0) return { bucket: 'today', overdueDays: 0 };
  const daysLeft = -diff;
  if (daysLeft <= 7) return { bucket: 'week', overdueDays: 0 };
  if (daysLeft <= 30) return { bucket: 'month', overdueDays: 0 };
  return { bucket: 'future', overdueDays: 0 };
}

const BUCKET_META: Array<{
  key: TimeBucket;
  label: string;
  dot: string;
}> = [
  { key: 'overdue', label: '已延期', dot: '#F93920' },
  { key: 'today', label: '今日到期', dot: '#FC8800' },
  { key: 'week', label: '本周待办（未来 7 天）', dot: '#3250EB' },
  { key: 'month', label: '本月待办（未来 30 天）', dot: '#6F5FF4' },
  { key: 'future', label: '更远排期', dot: '#8F959E' },
  { key: 'unscheduled', label: '未排期', dot: '#8F959E' },
];

const KIND_LABEL: Record<TodoItem['kind'], { label: string; cls: string }> = {
  node: { label: '节点', cls: 'bg-primary-light text-primary' },
  subtask: { label: '子任务', cls: 'bg-[#F5F0FE] text-[#6F5FF4]' },
  state: { label: '状态流', cls: 'bg-success-bg text-success-text' },
};

export function MyWorkPage() {
  const { repo, currentUser, currentSpace, dataVersion, workItemTypes } = useApp();
  const [instances, setInstances] = useState<WorkItemInstance[]>([]);
  const [subtasks, setSubtasks] = useState<SubtaskInstance[]>([]);
  const [versions, setVersions] = useState<Record<string, TemplateVersion>>({});
  const [loading, setLoading] = useState(true);
  const [kindFilter, setKindFilter] = useState<TodoKindFilter>('all');

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      const [instList, subList, verList] = await Promise.all([
        repo.listInstances(),
        repo.listSubtasks(),
        repo.listTemplateVersions(),
      ]);
      if (!active) return;
      const map: Record<string, TemplateVersion> = {};
      for (const v of verList) map[v.id] = v;
      setInstances(instList);
      setSubtasks(subList);
      setVersions(map);
      setLoading(false);
    };
    void load();
    return () => {
      active = false;
    };
  }, [repo, dataVersion]);

  const todoItems = useMemo<TodoItem[]>(() => {
    if (!currentUser) return [];
    const today = toCalendarDateString(new Date());
    const result: TodoItem[] = [];

    for (const inst of instances) {
      if (inst.deletionState === 'soft_deleted' || inst.lifecycleState === 'terminated') continue;
      if (inst.isCompleted) continue;

      const tv = versions[inst.templateVersionId];

      if (inst.nodeInstances.length > 0) {
        for (const ni of inst.nodeInstances) {
          if (ni.activationState !== 'active' || ni.runStatus !== 'in_progress') continue;
          if (!ni.assigneeIds.includes(currentUser.id)) continue;
          const def = tv?.nodes.find((d) => d.id === ni.nodeDefId);
          const { bucket, overdueDays } = classifyBucket(ni.plannedEnd, today);
          result.push({
            key: `node_${ni.id}`,
            kind: 'node',
            instanceId: inst.id,
            instanceCode: inst.code,
            instanceTitle: inst.title,
            title: `${def?.nodeCode ?? ''} ${def?.name ?? '节点'}`.trim(),
            plannedEnd: ni.plannedEnd,
            bucket,
            overdueDays,
            lifecycleState: inst.lifecycleState,
          });
        }
      } else if (inst.currentAssigneeIds.includes(currentUser.id)) {
        const { bucket, overdueDays } = classifyBucket(inst.plannedEnd, today);
        result.push({
          key: `state_${inst.id}`,
          kind: 'state',
          instanceId: inst.id,
          instanceCode: inst.code,
          instanceTitle: inst.title,
          title: `当前状态：${inst.status}`,
          plannedEnd: inst.plannedEnd,
          bucket,
          overdueDays,
          lifecycleState: inst.lifecycleState,
        });
      }
    }

    for (const sub of subtasks) {
      if (sub.deletionState === 'soft_deleted' || sub.status === 'done') continue;
      if (!sub.assigneeIds.includes(currentUser.id)) continue;
      const inst = instances.find((i) => i.id === sub.instanceId);
      if (!inst || inst.deletionState === 'soft_deleted' || inst.lifecycleState === 'terminated') {
        continue;
      }
      const { bucket, overdueDays } = classifyBucket(sub.plannedEnd, today);
      result.push({
        key: `sub_${sub.id}`,
        kind: 'subtask',
        instanceId: inst.id,
        instanceCode: inst.code,
        instanceTitle: inst.title,
        title: `子任务：${sub.title}${sub.isBlocker ? '（阻塞）' : ''}`,
        plannedEnd: sub.plannedEnd,
        bucket,
        overdueDays,
        lifecycleState: inst.lifecycleState,
      });
    }

    return result.sort((a, b) => {
      if (!a.plannedEnd && !b.plannedEnd) return 0;
      if (!a.plannedEnd) return 1;
      if (!b.plannedEnd) return -1;
      return a.plannedEnd.localeCompare(b.plannedEnd);
    });
  }, [instances, subtasks, versions, currentUser]);

  const filteredTodos = useMemo(
    () => (kindFilter === 'all' ? todoItems : todoItems.filter((i) => i.kind === kindFilter)),
    [todoItems, kindFilter],
  );

  const counts = useMemo(() => {
    const overdue = todoItems.filter((i) => i.bucket === 'overdue').length;
    const today = todoItems.filter((i) => i.bucket === 'today').length;
    const completed = instances.filter((i) => i.isCompleted && i.deletionState === 'active').length;
    const nodes = todoItems.filter((i) => i.kind === 'node').length;
    const subs = todoItems.filter((i) => i.kind === 'subtask').length;
    const states = todoItems.filter((i) => i.kind === 'state').length;
    return { total: todoItems.length, overdue, today, completed, nodes, subs, states };
  }, [todoItems, instances]);

  if (loading) {
    return <div className="text-sm text-ink-2 p-6">正在读取本地 IndexedDB 数据…</div>;
  }

  return (
    <div className="max-w-6xl mx-auto space-y-4">
      {/* 顶部通透指标卡（单一白条 + 竖发丝分隔） */}
      <div className="bg-surface rounded-[12px] border border-border grid grid-cols-2 lg:grid-cols-4 overflow-hidden">
        {[
          {
            label: '我的进行中待办',
            value: counts.total,
            Icon: Clock,
            iconCls: 'bg-primary-light text-primary',
            valCls: 'text-ink-0',
          },
          {
            label: '已延期',
            value: counts.overdue,
            Icon: AlertCircle,
            iconCls: 'bg-danger-bg text-danger-text',
            valCls: 'text-danger-text',
          },
          {
            label: '今日到期',
            value: counts.today,
            Icon: CalendarClock,
            iconCls: 'bg-warning-bg text-warning-text',
            valCls: 'text-warning-text',
          },
          {
            label: '空间已完成实例',
            value: counts.completed,
            Icon: CheckCircle2,
            iconCls: 'bg-success-bg text-success-text',
            valCls: 'text-success-text',
          },
        ].map(({ label, value, Icon, iconCls, valCls }, idx) => (
          <div
            key={label}
            className={cn(
              'px-5 py-4 flex items-center justify-between gap-3',
              idx > 0 && 'lg:border-l lg:border-border',
              idx >= 2 && 'border-t border-border lg:border-t-0',
            )}
          >
            <div>
              <div className="text-xs text-ink-2">{label}</div>
              <div className={cn('mt-1 text-[22px] font-semibold tabular-nums leading-7', valCls)}>
                {value}
              </div>
            </div>
            <div className={cn('w-9 h-9 rounded-[9px] flex items-center justify-center shrink-0', iconCls)}>
              <Icon className="w-4 h-4" />
            </div>
          </div>
        ))}
      </div>

      {/* 工作项类型快速入口 */}
      {currentSpace && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {workItemTypes.map((type) => {
            const typeCount = instances.filter(
              (i) =>
                i.typeId === type.id &&
                i.deletionState === 'active' &&
                i.lifecycleState !== 'terminated',
            ).length;
            return (
              <Link
                key={type.id}
                to={`/spaces/${type.spaceId}/types/${type.id}`}
                className="group bg-surface rounded-[12px] border border-border px-4 py-3.5 hover:border-border-control hover:shadow-[var(--nf-shadow-card-hover)] transition-all flex items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  {type.flowMode === 'node_flow' ? (
                    <NodeFlowTypeIcon className="w-8 h-8 rounded-[9px] mt-0.5 [&>svg]:w-[18px] [&>svg]:h-[18px]" />
                  ) : (
                    <StateFlowTypeIcon className="w-8 h-8 rounded-[9px] mt-0.5 [&>svg]:w-[18px] [&>svg]:h-[18px]" />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] font-semibold text-ink-0 truncate">
                        {type.name}
                      </span>
                      <span
                        className={cn(
                          'inline-flex items-center px-2 h-5 rounded-full text-[11px] font-medium shrink-0',
                          type.flowMode === 'node_flow'
                            ? 'bg-primary-light text-primary'
                            : 'bg-success-bg text-success-text',
                        )}
                      >
                        {type.flowMode === 'node_flow' ? '节点流' : '状态流'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-ink-2 line-clamp-1">{type.description}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 text-xs font-medium text-primary tabular-nums">
                  <span>{typeCount} 条活跃</span>
                  <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* 时间桶待办列表 */}
      <div className="bg-surface rounded-[12px] border border-border overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <MyWorkIcon className="w-6 h-6 rounded-[7px]" />
            <h2 className="text-[14px] font-semibold text-ink-0 tracking-[-0.015em]">
              {currentUser?.displayName ?? '当前用户'} 的待办时间桶
            </h2>
            <span className="text-xs text-ink-faint">按截止日正序</span>
          </div>

          <div
            role="tablist"
            aria-label="待办类型筛选"
            className="inline-flex items-center p-[3px] rounded-full bg-fill-0"
          >
            {(
              [
                { key: 'all', label: `全部 (${counts.total})` },
                { key: 'node', label: `节点 (${counts.nodes})` },
                { key: 'subtask', label: `子任务 (${counts.subs})` },
                { key: 'state', label: `状态流 (${counts.states})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                role="tab"
                aria-selected={kindFilter === opt.key}
                data-mywork-filter={opt.key}
                onClick={() => setKindFilter(opt.key)}
                className={cn(
                  'h-6 px-3 rounded-full text-xs font-medium transition-all tabular-nums whitespace-nowrap',
                  kindFilter === opt.key
                    ? 'bg-surface text-primary shadow-[var(--nf-shadow-card)]'
                    : 'text-ink-2 hover:text-ink-0',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {filteredTodos.length === 0 ? (
          <div className="py-14 flex flex-col items-center gap-2.5 text-center">
            <MyWorkIcon className="w-10 h-10 rounded-[12px] [&>svg]:w-6 [&>svg]:h-6 opacity-80" />
            <div className="text-[13px] font-medium text-ink-1">太棒了，暂无待办</div>
            <div className="text-xs text-ink-faint">当前筛选条件下暂无进行中待办项。</div>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {BUCKET_META.map((meta) => {
              const items = filteredTodos.filter((i) => i.bucket === meta.key);
              if (items.length === 0) return null;
              return (
                <section key={meta.key}>
                  <div className="px-5 py-2 bg-[var(--nf-table-header-bg)] flex items-center gap-2 border-b border-border">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: meta.dot }}
                    />
                    <span className="text-xs font-medium text-ink-1">{meta.label}</span>
                    <span className="text-xs text-ink-faint tabular-nums">{items.length}</span>
                  </div>
                  <div className="divide-y divide-border">
                    {items.map((item) => {
                      const kMeta = KIND_LABEL[item.kind];
                      return (
                        <Link
                          key={item.key}
                          to={`/instances/${item.instanceId}`}
                          className="flex items-center justify-between gap-3 px-5 py-3 bg-surface hover:bg-fill-0/60 transition-colors"
                        >
                          <div className="min-w-0 flex items-center gap-2.5">
                            <span className="text-[11px] font-medium px-1.5 h-5 rounded-[5px] bg-fill-0 text-ink-1 inline-flex items-center shrink-0 tabular-nums">
                              {item.instanceCode}
                            </span>
                            <span
                              className={cn(
                                'text-[11px] font-medium px-1.5 h-5 rounded-[5px] inline-flex items-center shrink-0',
                                kMeta.cls,
                              )}
                            >
                              {kMeta.label}
                            </span>
                            <div className="min-w-0">
                              <div className="text-[13px] font-medium text-ink-0 truncate">
                                {item.title}
                              </div>
                              <div className="text-[11.5px] text-ink-2 truncate">
                                {item.instanceTitle}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            {item.lifecycleState === 'frozen' && (
                              <span className="px-1.5 h-5 rounded-[5px] text-[11px] font-medium bg-[#F5F0FE] text-[#6F5FF4] inline-flex items-center">
                                已冻结
                              </span>
                            )}
                            {item.bucket === 'overdue' && (
                              <span className="px-1.5 h-5 rounded-[5px] text-[11px] font-medium bg-danger-bg text-danger-text inline-flex items-center tabular-nums">
                                延期 {item.overdueDays} 天
                              </span>
                            )}
                            <span className="text-xs text-ink-2 tabular-nums">
                              {item.plannedEnd ?? '未排期'}
                            </span>
                            <ArrowRight className="w-3.5 h-3.5 text-ink-faint" />
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
