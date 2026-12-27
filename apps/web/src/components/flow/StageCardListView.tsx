import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Crosshair,
  Lock,
  Scissors,
  Search,
} from 'lucide-react';
import type {
  NodeDef,
  NodeInstance,
  SubtaskInstance,
  TemplateVersion,
  User,
  WorkItemInstance,
} from '@nodeflow/domain';
import { Badge, Button, DatePicker, Input, Select } from '../ui';
import { cn, formatShortDate } from '../../lib/utils';

export interface StageCardListViewProps {
  instance: WorkItemInstance;
  templateVersion: TemplateVersion;
  users: User[];
  subtasks?: SubtaskInstance[];
  readOnly?: boolean;
  onPickNode: (nodeDefId: string) => void;
  onUpdateNodeSchedule?: (
    nodeInstanceId: string,
    patch: { plannedStart?: string; plannedEnd?: string; estimateDays?: number },
  ) => Promise<void>;
}

function isOverdueDate(plannedEnd?: string): boolean {
  if (!plannedEnd) return false;
  return plannedEnd.slice(0, 10) < new Date().toISOString().slice(0, 10);
}

/**
 * 节点排期总览（升级自原阶段节点卡清单，对齐飞书项目底部「节点详情」批量排期总表）
 */
export function StageCardListView({
  instance,
  templateVersion,
  users,
  subtasks = [],
  readOnly = false,
  onPickNode,
  onUpdateNodeSchedule,
}: StageCardListViewProps) {
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [stageFilter, setStageFilter] = useState<string>('all');

  const userName = (uid: string) =>
    users.find((u) => u.id === uid)?.displayName ?? uid;

  const nodeInstMap = useMemo(
    () => new Map(instance.nodeInstances.map((ni) => [ni.nodeDefId, ni])),
    [instance.nodeInstances],
  );

  const stageMap = useMemo(
    () => new Map(templateVersion.stages.map((s) => [s.id, s])),
    [templateVersion.stages],
  );

  const estimateByNodeInst = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of subtasks) {
      if (s.deletionState !== 'active') continue;
      if (typeof s.estimateDays === 'number') {
        map.set(s.nodeInstanceId, (map.get(s.nodeInstanceId) ?? 0) + s.estimateDays);
      }
    }
    return map;
  }, [subtasks]);

  const rows = useMemo(() => {
    const sorted = [...templateVersion.nodes].sort(
      (a, b) => a.sortOrder - b.sortOrder || a.columnIndex - b.columnIndex,
    );
    const kw = keyword.trim().toLowerCase();
    return sorted
      .map((def) => ({ def, ni: nodeInstMap.get(def.id) }))
      .filter(({ def, ni }) => {
        if (stageFilter !== 'all' && def.stageId !== stageFilter) return false;
        if (kw) {
          const hit =
            def.name.toLowerCase().includes(kw) ||
            def.nodeCode.toLowerCase().includes(kw);
          if (!hit) return false;
        }
        if (statusFilter !== 'all') {
          const pruned = !ni || ni.activationState !== 'active';
          if (statusFilter === 'pruned') return pruned;
          if (pruned) return false;
          if (statusFilter === 'done') {
            return ni.runStatus === 'completed' || ni.runStatus === 'overdue_completed';
          }
          if (statusFilter === 'in_progress') return ni.runStatus === 'in_progress';
          if (statusFilter === 'not_started') return ni.runStatus === 'not_started';
          if (statusFilter === 'overdue') {
            return (
              ni.runStatus === 'overdue_completed' ||
              (ni.runStatus === 'in_progress' && isOverdueDate(ni.plannedEnd))
            );
          }
        }
        return true;
      });
  }, [templateVersion.nodes, nodeInstMap, keyword, statusFilter, stageFilter]);

  const totalEstimate = useMemo(() => {
    let sum = 0;
    for (const { ni } of rows) {
      if (!ni || ni.activationState !== 'active') continue;
      sum += ni.estimateDays ?? estimateByNodeInst.get(ni.id) ?? 0;
    }
    return sum;
  }, [rows, estimateByNodeInst]);

  const canEditSchedule = Boolean(onUpdateNodeSchedule) && !readOnly;

  const renderStatusBadge = (def: NodeDef, ni?: NodeInstance) => {
    if (!ni || ni.activationState !== 'active') {
      return (
        <Badge tone="neutral">
          <Scissors className="w-3 h-3" /> 已裁剪
        </Badge>
      );
    }
    if (ni.isFrozen) {
      return (
        <Badge tone="violet">
          <Lock className="w-3 h-3" /> 已冻结
        </Badge>
      );
    }
    if (ni.runStatus === 'overdue_completed') {
      return (
        <Badge tone="red">
          <AlertCircle className="w-3 h-3" /> 超期完成
        </Badge>
      );
    }
    if (ni.runStatus === 'completed') {
      return (
        <Badge tone="green">
          <CheckCircle2 className="w-3 h-3" /> {def.nodeKind === 'gate' ? '已过门' : '已完成'}
        </Badge>
      );
    }
    if (ni.runStatus === 'in_progress') {
      const overdue = isOverdueDate(ni.plannedEnd);
      return overdue ? (
        <Badge tone="red">
          <AlertCircle className="w-3 h-3" /> 进行中·延期
        </Badge>
      ) : (
        <Badge tone="amber">
          <Clock className="w-3 h-3" /> {def.nodeKind === 'gate' ? '待过门' : '进行中'}
        </Badge>
      );
    }
    return <Badge tone="neutral">未开始</Badge>;
  };

  return (
    <div className="space-y-3">
      {/* 筛选条 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-56">
            <Search className="w-3.5 h-3.5 text-ink-faint absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索节点名称或编码"
              className="pl-8"
            />
          </div>
          {templateVersion.stages.length > 0 && (
            <Select
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value)}
              aria-label="按阶段筛选"
            >
              <option value="all">全部阶段</option>
              {templateVersion.stages
                .slice()
                .sort((a, b) => a.sortOrder - b.sortOrder)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} {s.name}
                  </option>
                ))}
            </Select>
          )}
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="按状态筛选"
          >
            <option value="all">全部状态</option>
            <option value="in_progress">进行中</option>
            <option value="overdue">超期 / 延期</option>
            <option value="done">已完成</option>
            <option value="not_started">未开始</option>
            <option value="pruned">已裁剪</option>
          </Select>
        </div>

        <div className="text-xs text-ink-2 tabular-nums">
          共 <b className="text-ink-0 font-semibold">{rows.length}</b> 个节点 · 总估分{' '}
          <b className="text-ink-0 font-semibold">{totalEstimate > 0 ? `${totalEstimate} 人天` : '-'}</b>
        </div>
      </div>

      {/* 紧凑批量排期总表 */}
      <div className="rounded-[6px] border border-border-card bg-surface overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-sm">
          <thead>
            <tr className="h-10 bg-canvas-subtle border-b border-border text-xs font-medium text-ink-2 text-left">
              <th className="px-3 w-[280px]">节点</th>
              <th className="px-3 w-[124px]">状态</th>
              <th className="px-3 w-[140px]">负责人</th>
              <th className="px-3 w-[96px]">总估分</th>
              <th className="px-3 w-[260px]">总排期</th>
              <th className="px-3 w-[88px] text-right">操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-sm text-ink-2">
                  没有匹配的节点
                </td>
              </tr>
            ) : (
              rows.map(({ def, ni }) => {
                const stage = def.stageId ? stageMap.get(def.stageId) : undefined;
                const pruned = !ni || ni.activationState !== 'active';
                const estVal = ni ? ni.estimateDays ?? estimateByNodeInst.get(ni.id) : undefined;
                const editableRow = canEditSchedule && ni && !pruned && !ni.isFrozen;

                return (
                  <tr
                    key={def.id}
                    className={cn(
                      'h-12 border-b border-border last:border-b-0 hover:bg-fill-0 transition-colors',
                      pruned && 'opacity-60',
                    )}
                  >
                    <td className="px-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs text-ink-2 tabular-nums shrink-0">
                          {def.nodeCode}
                        </span>
                        <button
                          type="button"
                          onClick={() => onPickNode(def.id)}
                          className="font-medium text-ink-0 hover:text-primary truncate text-left"
                        >
                          {def.name}
                        </button>
                        {def.nodeKind === 'gate' && <Badge tone="amber">阶段门</Badge>}
                        {stage && (
                          <span className="text-xs text-ink-2 hidden xl:inline shrink-0">
                            · {stage.code}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3">{renderStatusBadge(def, ni)}</td>
                    <td className="px-3 text-xs text-ink-1 truncate max-w-[140px]">
                      {ni?.assigneeIds.length ? ni.assigneeIds.map(userName).join('、') : '-'}
                    </td>
                    <td className="px-3 text-xs tabular-nums text-ink-1">
                      {editableRow ? (
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          defaultValue={estVal ?? ''}
                          placeholder="-"
                          onBlur={(e) => {
                            const raw = e.target.value.trim();
                            const num = raw === '' ? undefined : Number(raw);
                            if (num !== undefined && Number.isNaN(num)) return;
                            if (num !== ni.estimateDays) {
                              void onUpdateNodeSchedule?.(ni.id, { estimateDays: num });
                            }
                          }}
                          className="h-8 w-16 rounded-[3px] border border-transparent hover:border-border-control focus:border-primary bg-transparent focus:bg-surface px-2 text-xs tabular-nums focus:outline-none"
                        />
                      ) : estVal !== undefined ? (
                        `${estVal} 人天`
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="px-3 text-xs tabular-nums text-ink-1">
                      {editableRow ? (
                        <div className="flex items-center gap-1.5">
                          <DatePicker
                            value={ni.plannedStart ?? ''}
                            placeholder="开始"
                            onChange={(val) =>
                              void onUpdateNodeSchedule?.(ni.id, {
                                plannedStart: val || undefined,
                              })
                            }
                            className="w-[132px] text-xs px-2"
                          />
                          <span className="text-ink-faint">~</span>
                          <DatePicker
                            value={ni.plannedEnd ?? ''}
                            placeholder="结束"
                            onChange={(val) =>
                              void onUpdateNodeSchedule?.(ni.id, {
                                plannedEnd: val || undefined,
                              })
                            }
                            className="w-[132px] text-xs px-2"
                          />
                        </div>
                      ) : (
                        <span>
                          {formatShortDate(ni?.plannedStart)} ~ {formatShortDate(ni?.plannedEnd)}
                        </span>
                      )}
                    </td>
                    <td className="px-3 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onPickNode(def.id)}
                      >
                        <Crosshair className="w-3.5 h-3.5" />
                        <span>定位</span>
                      </Button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
