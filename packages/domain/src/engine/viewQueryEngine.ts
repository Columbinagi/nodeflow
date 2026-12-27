import type { Comment } from '../types/audit.js';
import type { WorkItemInstance } from '../types/instance.js';
import type {
  ColumnSource,
  DelayFlag,
  ViewQueryRequest,
  ViewRowControls,
} from '../types/view.js';
import type { TemplateVersion } from '../types/workflow.js';
import {
  diffCalendarDays,
  evaluateCondition,
  toCalendarDateString,
} from './conditionEvaluator.js';
import { isNodeDone } from './workflowEngine.js';

export interface ViewQueryContext {
  templateVersions: Record<string, TemplateVersion>;
  comments?: Comment[];
  allInstancesById?: Record<string, WorkItemInstance>;
  now?: Date;
}

export interface ViewQueryRow {
  instance: WorkItemInstance;
  controls: ViewRowControls;
  values: Record<string, unknown>;
}

export interface ViewQueryGroup {
  key: string;
  label: string;
  count: number;
  rows: ViewQueryRow[];
  subGroups?: ViewQueryGroup[];
}

export interface ViewQueryResult {
  rows: ViewQueryRow[];
  groups?: ViewQueryGroup[];
  total: number;
  nextCursor?: string;
  hasMore: boolean;
}

/**
 * 计算 5 态延期标识（自然日：今天 - 截止日）
 * - overdue: 延期 N 天
 * - due_today: 今日到期
 * - incomplete_schedule: 排期不全
 * - normal: 正常
 * - none: 无延期适用（已完成或无进行中且无截止日）
 */
export function computeDelayFlag(
  instance: WorkItemInstance,
  now: Date = new Date(),
): DelayFlag {
  if (instance.isCompleted) {
    return { state: 'none', label: '-' };
  }

  const todayStr = toCalendarDateString(now);
  const activeNodes = instance.nodeInstances.filter((n) => n.activationState === 'active');

  // 节点流：优先看进行中节点的截止日；若没有进行中节点，回退实例整体排期
  if (activeNodes.length > 0) {
    const inProgress = activeNodes.filter((n) => n.runStatus === 'in_progress');
    if (inProgress.length === 0) {
      if (!instance.plannedEnd) return { state: 'none', label: '-' };
      const diff = diffCalendarDays(todayStr, instance.plannedEnd);
      if (diff > 0) return { state: 'overdue', overdueDays: diff, label: `延期 ${diff} 天` };
      if (diff === 0) return { state: 'due_today', overdueDays: 0, label: '今日到期' };
      return { state: 'normal', label: '正常' };
    }

    const withEnd = inProgress.filter((n) => Boolean(n.plannedEnd));
    if (withEnd.length === 0) {
      return { state: 'incomplete_schedule', label: '排期不全' };
    }

    let maxOverdue = -Infinity;
    for (const ni of withEnd) {
      const diff = diffCalendarDays(todayStr, ni.plannedEnd!);
      if (diff > maxOverdue) maxOverdue = diff;
    }

    if (maxOverdue > 0) {
      return {
        state: 'overdue',
        overdueDays: maxOverdue,
        label: `延期 ${maxOverdue} 天`,
      };
    }
    if (maxOverdue === 0) {
      return { state: 'due_today', overdueDays: 0, label: '今日到期' };
    }
    if (withEnd.length < inProgress.length) {
      return { state: 'incomplete_schedule', label: '排期不全' };
    }
    return { state: 'normal', label: '正常' };
  }

  // 状态流：按实例整体 plannedEnd 计算
  if (!instance.plannedEnd) {
    return { state: 'incomplete_schedule', label: '排期不全' };
  }
  const diff = diffCalendarDays(todayStr, instance.plannedEnd);
  if (diff > 0) {
    return { state: 'overdue', overdueDays: diff, label: `延期 ${diff} 天` };
  }
  if (diff === 0) {
    return { state: 'due_today', overdueDays: 0, label: '今日到期' };
  }
  return { state: 'normal', label: '正常' };
}

/** 计算单条实例的 6 个核心流程投影控件 */
export function computeRowControls(
  instance: WorkItemInstance,
  templateVersion: TemplateVersion | undefined,
  comments: Comment[] = [],
  now: Date = new Date(),
): ViewRowControls {
  const activeNodesDef = instance.nodeInstances.filter((n) => n.activationState === 'active');
  const inProgress = activeNodesDef.filter((n) => n.runStatus === 'in_progress');
  const completedCount = activeNodesDef.filter((n) => isNodeDone(n)).length;

  const activeNodes = inProgress.map((ni) => {
    const def = templateVersion?.nodes.find((d) => d.id === ni.nodeDefId);
    return {
      nodeInstanceId: ni.id,
      nodeDefId: ni.nodeDefId,
      nodeCode: def?.nodeCode ?? ni.nodeDefId,
      name: def?.name ?? '未知节点',
      nodeKind: def?.nodeKind,
      assigneeIds: ni.assigneeIds,
      plannedEnd: ni.plannedEnd,
      runStatus: ni.runStatus,
    };
  });

  // 参与人员聚合（负责人 + 当前节点负责人 + 已确认人）
  const participantSet = new Set<string>(instance.ownerIds);
  for (const uid of instance.currentAssigneeIds) participantSet.add(uid);
  for (const ni of activeNodesDef) {
    for (const uid of ni.assigneeIds) participantSet.add(uid);
    for (const uid of ni.confirmedByIds) participantSet.add(uid);
  }

  // 最新评论
  const instanceComments = comments
    .filter((c) => c.instanceId === instance.id && !c.isDeleted)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const latest = instanceComments[0];

  // 各节点完成时间
  const nodeCompletedAt: Record<string, string | undefined> = {};
  for (const ni of instance.nodeInstances) {
    if (ni.actualEndAt) {
      nodeCompletedAt[ni.nodeDefId] = ni.actualEndAt;
    }
  }

  return {
    activeNodes,
    nodeSchedule: {
      start: instance.plannedStart,
      end: instance.plannedEnd,
      completedCount,
      totalActiveCount: activeNodesDef.length,
    },
    participants: [...participantSet],
    delayFlag: computeDelayFlag(instance, now),
    latestComment: latest
      ? {
          id: latest.id,
          authorId: latest.authorId,
          content: latest.content,
          createdAt: latest.createdAt,
        }
      : undefined,
    nodeCompletedAt,
  };
}

/** 提取实例用于条件求值的扁平键值映射（含标准系统字段 + 自定义字段） */
function extractInstanceFieldMap(instance: WorkItemInstance): Record<string, unknown> {
  return {
    id: instance.id,
    code: instance.code,
    title: instance.title,
    description: instance.description,
    template_id: instance.templateId,
    status: instance.status,
    is_completed: instance.isCompleted,
    lifecycle_state: instance.lifecycleState,
    owner_ids: instance.ownerIds,
    current_assignee_ids: instance.currentAssigneeIds,
    priority: instance.priority,
    planned_start: instance.plannedStart,
    planned_end: instance.plannedEnd,
    watchers: instance.watchers,
    created_by: instance.createdBy,
    created_at: instance.createdAt,
    updated_by: instance.updatedBy,
    updated_at: instance.updatedAt,
    completed_at: instance.completedAt,
    ...instance.fields,
  };
}

/** 从列源读取排序/分组标量值 */
function resolveColumnValue(
  row: ViewQueryRow,
  source: ColumnSource,
  allInstancesById: Record<string, WorkItemInstance> = {},
): unknown {
  if (source.kind === 'field') {
    return row.values[source.fieldKey];
  }
  if (source.kind === 'control') {
    switch (source.controlKey) {
      case 'delay_flag': {
        const order: Record<string, number> = {
          overdue: 0,
          due_today: 1,
          incomplete_schedule: 2,
          normal: 3,
          none: 4,
        };
        const base = order[row.controls.delayFlag.state] ?? 9;
        if (row.controls.delayFlag.state === 'overdue') {
          return -row.controls.delayFlag.overdueDays;
        }
        return base;
      }
      case 'active_nodes':
        return row.controls.activeNodes.map((n) => n.name).join(', ');
      case 'node_schedule':
        return row.controls.nodeSchedule.end ?? '';
      case 'participants':
        return row.controls.participants.join(', ');
      case 'latest_comment':
        return row.controls.latestComment?.createdAt ?? '';
      case 'node_completed_at': {
        const nodeDefId =
          typeof source.params?.nodeDefId === 'string'
            ? source.params.nodeDefId
            : undefined;
        return nodeDefId ? row.controls.nodeCompletedAt?.[nodeDefId] ?? '' : '';
      }
    }
  }
  // relation
  const relIds = row.values[source.fieldKey];
  if (!Array.isArray(relIds) || relIds.length === 0) return '';
  return relIds
    .map((id) => {
      const target = typeof id === 'string' ? allInstancesById[id] : undefined;
      if (!target) return '';
      const map = extractInstanceFieldMap(target);
      return String(map[source.targetFieldKey] ?? '');
    })
    .filter(Boolean)
    .join(', ');
}

function compareValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === undefined || a === null || a === '') return 1;
  if (b === undefined || b === null || b === '') return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return String(a).localeCompare(String(b), 'zh-CN');
}

function toGroupKey(val: unknown): string {
  if (val === undefined || val === null || val === '') return '__empty__';
  if (Array.isArray(val)) return val.length ? val.join(',') : '__empty__';
  return String(val);
}

function toGroupLabel(val: unknown): string {
  if (val === undefined || val === null || val === '') return '未填写';
  if (typeof val === 'boolean') return val ? '是' : '否';
  if (Array.isArray(val)) return val.length ? val.join('、') : '未填写';
  return String(val);
}

function buildGroups(
  rows: ViewQueryRow[],
  groupSpecs: NonNullable<ViewQueryRequest['groupBy']>,
  level: number,
  allInstancesById: Record<string, WorkItemInstance>,
): ViewQueryGroup[] {
  const spec = groupSpecs[level];
  if (!spec) return [];

  const buckets = new Map<string, { label: string; rows: ViewQueryRow[] }>();
  for (const row of rows) {
    const raw = resolveColumnValue(row, spec.source, allInstancesById);
    const key = toGroupKey(raw);
    if (!spec.showEmpty && key === '__empty__') continue;
    const label = toGroupLabel(raw);
    const existing = buckets.get(key);
    if (existing) {
      existing.rows.push(row);
    } else {
      buckets.set(key, { label, rows: [row] });
    }
  }

  const groups: ViewQueryGroup[] = [];
  for (const [key, bucket] of buckets.entries()) {
    const group: ViewQueryGroup = {
      key,
      label: bucket.label,
      count: bucket.rows.length,
      rows: bucket.rows,
    };
    if (level + 1 < groupSpecs.length) {
      group.subGroups = buildGroups(bucket.rows, groupSpecs, level + 1, allInstancesById);
    }
    groups.push(group);
  }
  return groups;
}

/**
 * 通用视图查询与投影引擎（ViewQuery 本地执行器）
 * ① 过滤空间/类型/软删/终止数据
 * ② 执行嵌套 AND/OR 条件筛选或固定视图 ID 锁定
 * ③ 计算 6 个核心流程投影控件
 * ④ 多列排序与 1–2 级分组
 * ⑤ 分页返回
 */
export function executeViewQuery(
  instances: WorkItemInstance[],
  context: ViewQueryContext,
  req: ViewQueryRequest,
): ViewQueryResult {
  const now = context.now ?? new Date();
  const comments = context.comments ?? [];
  const allInstancesById = context.allInstancesById ?? {};

  // 1. 基础范围过滤
  let filtered = instances.filter((inst) => {
    if (inst.spaceId !== req.spaceId || inst.typeId !== req.typeId) return false;
    if (!req.includeDeleted && inst.deletionState === 'soft_deleted') return false;
    if (!req.includeTerminated && inst.lifecycleState === 'terminated') return false;
    return true;
  });

  // 2. 固定视图或条件视图过滤
  if (req.viewKind === 'fixed' && req.fixedInstanceIds) {
    const fixedSet = new Set(req.fixedInstanceIds);
    filtered = filtered.filter((inst) => fixedSet.has(inst.id));
  } else if (req.filterTree) {
    filtered = filtered.filter((inst) => {
      const values = extractInstanceFieldMap(inst);
      return evaluateCondition(req.filterTree, values, { now });
    });
  }

  // 3. 构建行与 6 个投影控件
  let rows: ViewQueryRow[] = filtered.map((instance) => {
    const tv = context.templateVersions[instance.templateVersionId];
    return {
      instance,
      controls: computeRowControls(instance, tv, comments, now),
      values: extractInstanceFieldMap(instance),
    };
  });

  // 4. 多列排序
  if (req.sorts && req.sorts.length > 0) {
    rows = [...rows].sort((a, b) => {
      for (const sort of req.sorts!) {
        const va = resolveColumnValue(a, sort.source, allInstancesById);
        const vb = resolveColumnValue(b, sort.source, allInstancesById);
        const cmp = compareValues(va, vb);
        if (cmp !== 0) {
          return sort.direction === 'desc' ? -cmp : cmp;
        }
      }
      return 0;
    });
  }

  const total = rows.length;

  // 5. 分页
  const startOffset = req.pagination.cursor ? Number(req.pagination.cursor) || 0 : 0;
  const pageSize = req.pagination.pageSize ?? 50;
  const pagedRows = rows.slice(startOffset, startOffset + pageSize);
  const nextOffset = startOffset + pageSize;
  const hasMore = nextOffset < total;

  // 6. 1–2 级分组（基于分页后或全部？按全量排序结果分组更直观，小数据集一致）
  const groups =
    req.groupBy && req.groupBy.length > 0
      ? buildGroups(pagedRows, req.groupBy, 0, allInstancesById)
      : undefined;

  return {
    rows: pagedRows,
    groups,
    total,
    nextCursor: hasMore ? String(nextOffset) : undefined,
    hasMore,
  };
}
