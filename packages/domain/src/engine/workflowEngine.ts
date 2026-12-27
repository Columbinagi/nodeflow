import type { FieldDef } from '../types/field.js';
import type {
  GateReviewRecord,
  NodeInstance,
  SubtaskInstance,
  WorkItemInstance,
} from '../types/instance.js';
import type { User } from '../types/role.js';
import type {
  EdgeDef,
  NodeDef,
  TemplateVersion,
} from '../types/workflow.js';
import { authorize } from './authz.js';
import {
  addCalendarDays,
  diffCalendarDays,
  evaluateCondition,
  isValueEmpty,
  parseCalendarDate,
  toCalendarDateString,
} from './conditionEvaluator.js';

/** 判断日期是否为工作日（周一至周五） */
function isWorkday(date: Date): boolean {
  const day = date.getDay();
  return day !== 0 && day !== 6;
}

/**
 * 排期偏移计算（消除跨日坑）
 * 严格按日历日期计算：+0 天 = 当天，+1 天 = 次日
 */
export function computeOffsetDate(
  baseDate: string,
  offsetDays: number,
  mode: 'calendar' | 'workday' = 'calendar',
): string {
  const d = parseCalendarDate(baseDate);
  if (!d) return baseDate;
  if (offsetDays === 0) return toCalendarDateString(d);

  if (mode === 'calendar') {
    return addCalendarDays(toCalendarDateString(d), offsetDays);
  }

  // 工作日偏移
  const step = offsetDays > 0 ? 1 : -1;
  let remaining = Math.abs(offsetDays);
  const cursor = new Date(d.getTime());
  while (remaining > 0) {
    cursor.setDate(cursor.getDate() + step);
    if (isWorkday(cursor)) {
      remaining--;
    }
  }
  return toCalendarDateString(cursor);
}

/** 判断节点是否已完成（正常完成或逾期完成） */
export function isNodeDone(node: NodeInstance): boolean {
  return node.runStatus === 'completed' || node.runStatus === 'overdue_completed';
}

/** 获取模板中某节点的全部直接前序节点 ID（含连线与高级依赖） */
export function getPredecessorNodeDefIds(
  version: TemplateVersion,
  nodeDefId: string,
): string[] {
  const nodeDef = version.nodes.find((n) => n.id === nodeDefId);
  const preds = new Set<string>();
  for (const edge of version.edges) {
    if (
      (edge.edgeKind === 'sequence' ||
        edge.edgeKind === 'conditional' ||
        edge.edgeKind === 'dependency') &&
      edge.targetNodeId === nodeDefId
    ) {
      preds.add(edge.sourceNodeId);
    }
  }
  for (const extraId of nodeDef?.extraDependencyNodeIds ?? []) {
    preds.add(extraId);
  }
  return [...preds];
}

/** 获取模板中某节点的全部直接后继节点 ID */
export function getSuccessorNodeDefIds(
  version: TemplateVersion,
  nodeDefId: string,
): string[] {
  const succs = new Set<string>();
  for (const edge of version.edges) {
    if (
      (edge.edgeKind === 'sequence' ||
        edge.edgeKind === 'conditional' ||
        edge.edgeKind === 'dependency') &&
      edge.sourceNodeId === nodeDefId
    ) {
      succs.add(edge.targetNodeId);
    }
  }
  for (const n of version.nodes) {
    if (n.extraDependencyNodeIds.includes(nodeDefId)) {
      succs.add(n.id);
    }
  }
  return [...succs];
}

/** 获取全部下游可达节点 ID（BFS） */
export function getDownstreamNodeDefIds(
  version: TemplateVersion,
  startNodeDefId: string,
): string[] {
  const visited = new Set<string>();
  const queue = getSuccessorNodeDefIds(version, startNodeDefId);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur) || cur === startNodeDefId) continue;
    visited.add(cur);
    for (const next of getSuccessorNodeDefIds(version, cur)) {
      if (!visited.has(next)) queue.push(next);
    }
  }
  return [...visited];
}

/**
 * 评估节点显隐/激活条件（多角色显隐默认 OR）
 */
export function evaluateNodeVisibility(
  nodeDef: NodeDef,
  instanceValues: Record<string, unknown>,
  activeRoleIds: string[] = [],
  now?: Date,
): boolean {
  const rule = nodeDef.visibilityRule;
  if (!rule) return true;

  if (rule.conditionExpr && !evaluateCondition(rule.conditionExpr, instanceValues, { now })) {
    return false;
  }

  if (rule.roleIds && rule.roleIds.length > 0) {
    const mode = rule.roleMatchMode ?? 'or';
    const roleSet = new Set(activeRoleIds);
    const matched =
      mode === 'or'
        ? rule.roleIds.some((rid) => roleSet.has(rid))
        : rule.roleIds.every((rid) => roleSet.has(rid));
    if (!matched) return false;
  }

  return true;
}

/** 构建合并后的字段值上下文（实例字段 + 当前节点字段） */
function buildEvalValues(
  instance: WorkItemInstance,
  nodeInstance?: NodeInstance,
): Record<string, unknown> {
  return {
    id: instance.id,
    code: instance.code,
    title: instance.title,
    status: instance.status,
    priority: instance.priority,
    is_completed: instance.isCompleted,
    lifecycle_state: instance.lifecycleState,
    ...instance.fields,
    ...(nodeInstance?.nodeFields ?? {}),
  };
}

/** 节点完成校验结果 */
export interface NodeCompletionError {
  step: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  code: string;
  message: string;
  missingFieldKeys?: string[];
  blockingSubtaskIds?: string[];
  unfinishedPredecessorIds?: string[];
}

export interface CompleteNodeContext {
  instance: WorkItemInstance;
  templateVersion: TemplateVersion;
  nodeInstanceId: string;
  subtasks: SubtaskInstance[];
  actor: User;
  /** 是否为系统自动完成触发 */
  isAuto?: boolean;
  now?: Date;
  fieldDefs?: FieldDef[];
}

export interface CompleteNodeResult {
  ok: boolean;
  errors: NodeCompletionError[];
  updatedInstance: WorkItemInstance;
  completedNow: boolean;
  confirmedCount?: number;
  requiredConfirmCount?: number;
  unlockedNodeDefIds: string[];
}

/** 应用节点内置事件 */
function applyNodeEvents(
  instance: WorkItemInstance,
  nodeDef: NodeDef,
  trigger: 'on_enter' | 'on_complete',
): WorkItemInstance {
  let next = instance;
  for (const event of nodeDef.events) {
    if (event.trigger !== trigger) continue;
    switch (event.kind) {
      case 'set_status':
        next = { ...next, status: event.statusValue };
        break;
      case 'set_field':
        next = {
          ...next,
          fields: { ...next.fields, [event.fieldKey]: event.value },
        };
        break;
      case 'lock_fields': {
        const locked = new Set(next.lockedFieldKeys);
        for (const key of event.fieldKeys) locked.add(key);
        next = { ...next, lockedFieldKeys: [...locked] };
        break;
      }
      case 'fallback_assignee': {
        const updatedNodes = next.nodeInstances.map((ni) => {
          if (ni.nodeDefId !== nodeDef.id) return ni;
          if (ni.assigneeIds.length > 0) return ni;
          return { ...ni, assigneeIds: [...event.userIds] };
        });
        next = { ...next, nodeInstances: updatedNodes };
        break;
      }
    }
  }
  return next;
}

/**
 * 节点完成 8 步统一校验管线
 * 1. runStatus === 'in_progress'
 * 2. 实例与节点未冻结未终止
 * 3. 操作人鉴权（非自动时）
 * 4. 前序激活节点与高级依赖均完成
 * 5. 可见有效必填交付物全填齐
 * 6. 所有未删 isBlocker=true 子任务均 done
 * 7. 自定义完成流转条件全满足
 * 8. 完成方式判定（single_confirm 并签 / multi_confirm 会签 / auto 自动完成）
 */
export function validateAndCompleteNode(
  ctx: CompleteNodeContext,
): CompleteNodeResult {
  const now = ctx.now ?? new Date();
  const nowIso = now.toISOString();
  const todayStr = toCalendarDateString(now);

  const nodeIdx = ctx.instance.nodeInstances.findIndex(
    (n) => n.id === ctx.nodeInstanceId,
  );
  if (nodeIdx === -1) {
    return {
      ok: false,
      errors: [{ step: 1, code: 'NODE_NOT_FOUND', message: '未找到目标节点实例。' }],
      updatedInstance: ctx.instance,
      completedNow: false,
      unlockedNodeDefIds: [],
    };
  }

  const node = ctx.instance.nodeInstances[nodeIdx]!;
  const nodeDef = ctx.templateVersion.nodes.find((n) => n.id === node.nodeDefId);
  if (!nodeDef) {
    return {
      ok: false,
      errors: [{ step: 1, code: 'NODE_DEF_NOT_FOUND', message: '未找到对应模板节点定义。' }],
      updatedInstance: ctx.instance,
      completedNow: false,
      unlockedNodeDefIds: [],
    };
  }

  const errors: NodeCompletionError[] = [];

  // Step 1: 节点状态 = in_progress
  if (node.activationState !== 'active') {
    errors.push({
      step: 1,
      code: 'NODE_INACTIVE',
      message: `节点「${nodeDef.name}」当前未激活或已裁剪，不可完成。`,
    });
  } else if (node.runStatus !== 'in_progress') {
    errors.push({
      step: 1,
      code: 'NODE_NOT_IN_PROGRESS',
      message: `节点「${nodeDef.name}」当前状态为「${node.runStatus}」，仅进行中节点可完成。`,
    });
  }

  // Step 2: 实例与节点未冻结未终止
  if (ctx.instance.lifecycleState === 'frozen' || node.isFrozen) {
    errors.push({
      step: 2,
      code: 'FROZEN',
      message: '实例或当前节点已冻结，禁止完成操作。',
    });
  }
  if (ctx.instance.lifecycleState === 'terminated') {
    errors.push({
      step: 2,
      code: 'TERMINATED',
      message: '实例已终止，禁止完成操作。',
    });
  }

  // Step 3: 操作人鉴权（非自动时）
  if (!ctx.isAuto) {
    const auth = authorize(ctx.actor, 'node.complete', {
      spaceId: ctx.instance.spaceId,
      typeId: ctx.instance.typeId,
      instance: ctx.instance,
      nodeInstance: node,
    });
    if (!auth.allowed) {
      errors.push({
        step: 3,
        code: auth.code ?? 'UNAUTHORIZED',
        message: auth.reason ?? '当前用户无权完成该节点。',
      });
    }
  }

  // Step 4: 前序激活节点与高级依赖均完成
  const predDefIds = getPredecessorNodeDefIds(ctx.templateVersion, nodeDef.id);
  const unfinishedPreds: string[] = [];
  for (const predId of predDefIds) {
    const predNode = ctx.instance.nodeInstances.find((n) => n.nodeDefId === predId);
    if (!predNode) continue;
    // 未激活/已裁剪的前序节点不阻塞下游
    if (predNode.activationState !== 'active') continue;
    if (!isNodeDone(predNode)) {
      unfinishedPreds.push(predId);
    }
  }
  if (unfinishedPreds.length > 0) {
    errors.push({
      step: 4,
      code: 'PREDECESSORS_INCOMPLETE',
      message: `尚有 ${unfinishedPreds.length} 个前序节点未完成，禁止提前完成。`,
      unfinishedPredecessorIds: unfinishedPreds,
    });
  }

  // Step 5: 可见有效必填交付物全填齐（若为阶段门节点，同时核验评审输入交付物）
  const evalValues = buildEvalValues(ctx.instance, node);
  const disabledKeys = new Set(ctx.templateVersion.disabledFieldKeys);
  const missingFields: string[] = [];
  for (const ref of nodeDef.formFields) {
    if (!ref.required) continue;
    // 模板关闭的字段不再执行必填拦截（历史值只读保留）
    if (disabledKeys.has(ref.fieldKey)) continue;
    const def = ctx.fieldDefs?.find((f) => f.fieldKey === ref.fieldKey);
    if (def) {
      const valid =
        def.status === 'active' && evaluateCondition(def.validityExpr, evalValues, { now });
      const visible = valid && evaluateCondition(def.visibleExpr, evalValues, { now });
      if (!valid || !visible) continue;
    }
    const val = evalValues[ref.fieldKey];
    if (isValueEmpty(val)) {
      missingFields.push(ref.fieldKey);
    }
  }
  if (nodeDef.nodeKind === 'gate' && nodeDef.gatePolicy) {
    const missingGate = checkGateReviewDeliverables(ctx.instance, ctx.templateVersion, nodeDef);
    for (const fk of missingGate.missingFieldKeys) {
      if (!missingFields.includes(fk)) missingFields.push(fk);
    }
  }
  if (missingFields.length > 0) {
    errors.push({
      step: 5,
      code:
        nodeDef.nodeKind === 'gate' && nodeDef.gatePolicy
          ? 'MISSING_REVIEW_DELIVERABLES'
          : 'MISSING_REQUIRED_DELIVERABLES',
      message: `缺少必填交付物字段：${missingFields.join('、')}`,
      missingFieldKeys: missingFields,
    });
  }

  // Step 6: 所有未删 isBlocker=true 子任务均 done
  const blockingSubtasks = ctx.subtasks.filter(
    (s) =>
      s.nodeInstanceId === node.id &&
      s.deletionState === 'active' &&
      s.isBlocker &&
      s.status !== 'done',
  );
  if (blockingSubtasks.length > 0) {
    errors.push({
      step: 6,
      code: 'BLOCKING_SUBTASKS_PENDING',
      message: `尚有 ${blockingSubtasks.length} 条阻塞子任务未完成：${blockingSubtasks.map((s) => s.title).join('、')}`,
      blockingSubtaskIds: blockingSubtasks.map((s) => s.id),
    });
  }

  // Step 7: 自定义完成流转条件全满足
  if (
    nodeDef.completeConditionExpr &&
    !evaluateCondition(nodeDef.completeConditionExpr, evalValues, { now })
  ) {
    errors.push({
      step: 7,
      code: 'COMPLETE_CONDITION_NOT_MET',
      message: `节点「${nodeDef.name}」的自定义完成条件尚未满足。`,
    });
  }

  if (errors.length > 0) {
    return {
      ok: false,
      errors,
      updatedInstance: ctx.instance,
      completedNow: false,
      unlockedNodeDefIds: [],
    };
  }

  // Step 8: 完成方式判定（auto / single_confirm / multi_confirm）
  let updatedNodes = ctx.instance.nodeInstances.map((n) => ({ ...n }));
  const targetNode = updatedNodes[nodeIdx]!;

  if (nodeDef.completeMode === 'multi_confirm' && !ctx.isAuto) {
    const requiredUsers =
      targetNode.assigneeIds.length > 0
        ? targetNode.assigneeIds
        : [ctx.actor.id];
    const confirmedSet = new Set(targetNode.confirmedByIds);
    confirmedSet.add(ctx.actor.id);
    targetNode.confirmedByIds = [...confirmedSet];
    targetNode.updatedAt = nowIso;

    const allConfirmed = requiredUsers.every((uid) => confirmedSet.has(uid));
    if (!allConfirmed) {
      const updated = deriveInstanceStatus(
        {
          ...ctx.instance,
          nodeInstances: updatedNodes,
          updatedBy: ctx.actor.id,
          updatedAt: nowIso,
        },
        ctx.templateVersion,
      );
      return {
        ok: true,
        errors: [],
        updatedInstance: updated,
        completedNow: false,
        confirmedCount: requiredUsers.filter((uid) => confirmedSet.has(uid)).length,
        requiredConfirmCount: requiredUsers.length,
        unlockedNodeDefIds: [],
      };
    }
  }

  // 正式标记节点完成
  const isOverdue = Boolean(targetNode.plannedEnd && todayStr > targetNode.plannedEnd);
  targetNode.runStatus = isOverdue ? 'overdue_completed' : 'completed';
  targetNode.progress = 100;
  targetNode.actualEndAt = nowIso;
  targetNode.autoCompleted = Boolean(ctx.isAuto || nodeDef.completeMode === 'auto');
  targetNode.updatedAt = nowIso;

  if (nodeDef.completeMode === 'single_confirm' && !ctx.isAuto) {
    const confirmedSet = new Set(targetNode.confirmedByIds);
    confirmedSet.add(ctx.actor.id);
    targetNode.confirmedByIds = [...confirmedSet];
  }

  let workingInstance: WorkItemInstance = {
    ...ctx.instance,
    nodeInstances: updatedNodes,
    updatedBy: ctx.actor.id,
    updatedAt: nowIso,
  };

  // 触发 on_complete 事件
  workingInstance = applyNodeEvents(workingInstance, nodeDef, 'on_complete');

  // 解锁满足前序条件的下游激活节点
  const unlockedNodeDefIds: string[] = [];
  const nextNodes = workingInstance.nodeInstances.map((n) => ({ ...n }));
  for (const succId of getSuccessorNodeDefIds(ctx.templateVersion, nodeDef.id)) {
    const succNode = nextNodes.find((n) => n.nodeDefId === succId);
    const succDef = ctx.templateVersion.nodes.find((n) => n.id === succId);
    if (!succNode || !succDef) continue;
    if (succNode.activationState !== 'active') continue;
    if (succNode.runStatus !== 'not_started') continue;

    const succPreds = getPredecessorNodeDefIds(ctx.templateVersion, succId);
    const allPredsDone = succPreds.every((pid) => {
      const pNode = nextNodes.find((n) => n.nodeDefId === pid);
      if (!pNode || pNode.activationState !== 'active') return true;
      return isNodeDone(pNode);
    });

    if (allPredsDone) {
      succNode.runStatus = 'in_progress';
      succNode.actualStartAt = nowIso;
      succNode.updatedAt = nowIso;
      unlockedNodeDefIds.push(succId);
    }
  }

  workingInstance = { ...workingInstance, nodeInstances: nextNodes };

  // 触发新解锁节点的 on_enter 事件
  for (const unlockedId of unlockedNodeDefIds) {
    const unlockedDef = ctx.templateVersion.nodes.find((n) => n.id === unlockedId);
    if (unlockedDef) {
      workingInstance = applyNodeEvents(workingInstance, unlockedDef, 'on_enter');
    }
  }

  // 全局状态派生
  workingInstance = deriveInstanceStatus(workingInstance, ctx.templateVersion, now);

  return {
    ok: true,
    errors: [],
    updatedInstance: workingInstance,
    completedNow: true,
    confirmedCount: targetNode.confirmedByIds.length,
    requiredConfirmCount: Math.max(1, targetNode.assigneeIds.length),
    unlockedNodeDefIds,
  };
}

/**
 * 避坑改造：自动完成事件驱动引擎
 * 当字段值、子任务状态或条件变化时重跑完整 8 步管线（含自定义完成条件），
 * 支持链式自动完成多个连续 auto 节点。
 */
export function evaluateAutoCompleteNodes(
  instance: WorkItemInstance,
  templateVersion: TemplateVersion,
  subtasks: SubtaskInstance[],
  options: { actor: User; now?: Date; fieldDefs?: FieldDef[] },
): {
  updatedInstance: WorkItemInstance;
  autoCompletedNodeDefIds: string[];
} {
  let current = instance;
  const autoCompletedNodeDefIds: string[] = [];
  const maxPasses = templateVersion.nodes.length + 1;

  for (let pass = 0; pass < maxPasses; pass++) {
    let progressed = false;
    for (const ni of current.nodeInstances) {
      if (ni.activationState !== 'active' || ni.runStatus !== 'in_progress') continue;
      const def = templateVersion.nodes.find((n) => n.id === ni.nodeDefId);
      if (!def || def.completeMode !== 'auto') continue;

      const res = validateAndCompleteNode({
        instance: current,
        templateVersion,
        nodeInstanceId: ni.id,
        subtasks,
        actor: options.actor,
        isAuto: true,
        now: options.now,
        fieldDefs: options.fieldDefs,
      });
      if (res.ok && res.completedNow) {
        current = res.updatedInstance;
        autoCompletedNodeDefIds.push(def.id);
        progressed = true;
      }
    }
    if (!progressed) break;
  }

  return { updatedInstance: current, autoCompletedNodeDefIds };
}

export interface RollbackNodeContext {
  instance: WorkItemInstance;
  templateVersion: TemplateVersion;
  nodeInstanceId: string;
  actor: User;
  /** 强制回滚（自动完成节点必须为 true 且需要管理员权限） */
  force?: boolean;
  /** 是否级联重置下游节点为 not_started（默认 true） */
  cascade?: boolean;
  now?: Date;
}

export interface RollbackNodeResult {
  ok: boolean;
  error?: string;
  code?: string;
  updatedInstance: WorkItemInstance;
  resetDownstreamNodeDefIds: string[];
}

/**
 * 节点回滚与管理员强制回滚（级联重置下游受影响节点为 not_started）
 */
export function rollbackNode(ctx: RollbackNodeContext): RollbackNodeResult {
  const now = ctx.now ?? new Date();
  const nowIso = now.toISOString();
  const cascade = ctx.cascade ?? true;

  const target = ctx.instance.nodeInstances.find((n) => n.id === ctx.nodeInstanceId);
  if (!target) {
    return {
      ok: false,
      code: 'NODE_NOT_FOUND',
      error: '未找到目标节点实例。',
      updatedInstance: ctx.instance,
      resetDownstreamNodeDefIds: [],
    };
  }
  const targetDef = ctx.templateVersion.nodes.find((n) => n.id === target.nodeDefId);
  if (!targetDef) {
    return {
      ok: false,
      code: 'NODE_DEF_NOT_FOUND',
      error: '未找到对应节点定义。',
      updatedInstance: ctx.instance,
      resetDownstreamNodeDefIds: [],
    };
  }

  if (!isNodeDone(target)) {
    return {
      ok: false,
      code: 'NODE_NOT_COMPLETED',
      error: `节点「${targetDef.name}」尚未完成，无需回滚。`,
      updatedInstance: ctx.instance,
      resetDownstreamNodeDefIds: [],
    };
  }

  const isAutoCompleted = target.autoCompleted || targetDef.completeMode === 'auto';
  if (isAutoCompleted) {
    if (!ctx.force) {
      return {
        ok: false,
        code: 'FORCE_ROLLBACK_REQUIRED',
        error: `节点「${targetDef.name}」为自动完成节点，请管理员使用强制回滚。`,
        updatedInstance: ctx.instance,
        resetDownstreamNodeDefIds: [],
      };
    }
    const forceAuth = authorize(ctx.actor, 'node.force_rollback', {
      spaceId: ctx.instance.spaceId,
      typeId: ctx.instance.typeId,
      instance: ctx.instance,
      nodeInstance: target,
    });
    if (!forceAuth.allowed) {
      return {
        ok: false,
        code: forceAuth.code ?? 'ADMIN_REQUIRED',
        error: forceAuth.reason ?? '强制回滚需要空间管理员权限。',
        updatedInstance: ctx.instance,
        resetDownstreamNodeDefIds: [],
      };
    }
  } else {
    const auth = authorize(ctx.actor, 'node.rollback', {
      spaceId: ctx.instance.spaceId,
      typeId: ctx.instance.typeId,
      instance: ctx.instance,
      nodeInstance: target,
    });
    if (!auth.allowed) {
      return {
        ok: false,
        code: auth.code ?? 'UNAUTHORIZED',
        error: auth.reason ?? '无权回滚该节点。',
        updatedInstance: ctx.instance,
        resetDownstreamNodeDefIds: [],
      };
    }
  }

  const downstreamDefIds = cascade
    ? getDownstreamNodeDefIds(ctx.templateVersion, targetDef.id)
    : [];
  const downstreamSet = new Set(downstreamDefIds);

  // 撤回目标节点及下游节点的 lock_fields 事件
  const unlockKeys = new Set<string>();
  for (const def of ctx.templateVersion.nodes) {
    if (def.id === targetDef.id || downstreamSet.has(def.id)) {
      for (const ev of def.events) {
        if (ev.kind === 'lock_fields') {
          for (const k of ev.fieldKeys) unlockKeys.add(k);
        }
      }
    }
  }

  const resetDownstreamNodeDefIds: string[] = [];
  const updatedNodes = ctx.instance.nodeInstances.map((ni) => {
    if (ni.id === target.id) {
      return {
        ...ni,
        runStatus: 'in_progress' as const,
        confirmedByIds: [],
        autoCompleted: false,
        actualEndAt: undefined,
        progress: ni.progress === 100 ? 0 : ni.progress,
        updatedAt: nowIso,
      };
    }
    if (downstreamSet.has(ni.nodeDefId) && ni.runStatus !== 'not_started') {
      resetDownstreamNodeDefIds.push(ni.nodeDefId);
      return {
        ...ni,
        runStatus: 'not_started' as const,
        confirmedByIds: [],
        autoCompleted: false,
        actualStartAt: undefined,
        actualEndAt: undefined,
        progress: 0,
        updatedAt: nowIso,
      };
    }
    return ni;
  });

  const updated = deriveInstanceStatus(
    {
      ...ctx.instance,
      nodeInstances: updatedNodes,
      lockedFieldKeys: ctx.instance.lockedFieldKeys.filter((k) => !unlockKeys.has(k)),
      isCompleted: false,
      completedAt: undefined,
      updatedBy: ctx.actor.id,
      updatedAt: nowIso,
    },
    ctx.templateVersion,
    now,
  );

  return {
    ok: true,
    updatedInstance: updated,
    resetDownstreamNodeDefIds,
  };
}

export interface TransitionStateContext {
  instance: WorkItemInstance;
  templateVersion: TemplateVersion;
  targetStateId: string;
  actor: User;
  /** 本次流转表单提交的值 */
  formValues?: Record<string, unknown>;
  now?: Date;
}

export interface TransitionStateResult {
  ok: boolean;
  error?: string;
  code?: string;
  missingFieldKeys?: string[];
  updatedInstance: WorkItemInstance;
  edge?: EdgeDef;
}

/**
 * 状态流 FSM 迁移引擎
 * 校验合法出边、流转表单必填项，进入 nodeKind === 'archive' 自动置 isCompleted = true 与 completedAt
 */
export function transitionState(
  ctx: TransitionStateContext,
): TransitionStateResult {
  const now = ctx.now ?? new Date();
  const nowIso = now.toISOString();

  if (ctx.instance.lifecycleState === 'frozen') {
    return {
      ok: false,
      code: 'FROZEN',
      error: '实例已冻结，禁止状态流转。',
      updatedInstance: ctx.instance,
    };
  }
  if (ctx.instance.lifecycleState === 'terminated') {
    return {
      ok: false,
      code: 'TERMINATED',
      error: '实例已终止，禁止状态流转。',
      updatedInstance: ctx.instance,
    };
  }

  const currentStateId = ctx.instance.currentStateId;
  if (!currentStateId) {
    return {
      ok: false,
      code: 'NO_CURRENT_STATE',
      error: '当前实例缺少 currentStateId。',
      updatedInstance: ctx.instance,
    };
  }

  const edge = ctx.templateVersion.edges.find(
    (e) =>
      e.edgeKind === 'state_transition' &&
      e.sourceNodeId === currentStateId &&
      e.targetNodeId === ctx.targetStateId,
  );
  if (!edge) {
    return {
      ok: false,
      code: 'ILLEGAL_TRANSITION',
      error: `不允许从当前状态直接流转到目标状态「${ctx.targetStateId}」。`,
      updatedInstance: ctx.instance,
    };
  }

  const targetState = ctx.templateVersion.nodes.find(
    (n) => n.id === ctx.targetStateId,
  );
  if (!targetState) {
    return {
      ok: false,
      code: 'TARGET_STATE_NOT_FOUND',
      error: '目标状态在模板中不存在。',
      updatedInstance: ctx.instance,
    };
  }

  // 合并提交表单值
  const mergedFields: Record<string, unknown> = {
    ...ctx.instance.fields,
    ...(ctx.formValues ?? {}),
  };

  // 校验流转表单必填项
  const missingFieldKeys: string[] = [];
  for (const fieldRef of edge.transitionFormFields) {
    if (!fieldRef.required) continue;
    const val = mergedFields[fieldRef.fieldKey];
    if (isValueEmpty(val)) {
      missingFieldKeys.push(fieldRef.fieldKey);
    }
  }
  if (missingFieldKeys.length > 0) {
    return {
      ok: false,
      code: 'MISSING_TRANSITION_FIELDS',
      error: `流转表单缺少必填字段：${missingFieldKeys.join('、')}`,
      missingFieldKeys,
      updatedInstance: ctx.instance,
      edge,
    };
  }

  const enteringArchive = targetState.nodeKind === 'archive';
  const nextInstance: WorkItemInstance = {
    ...ctx.instance,
    currentStateId: targetState.id,
    status: targetState.name,
    fields: mergedFields,
    isCompleted: enteringArchive,
    completedAt: enteringArchive ? nowIso : undefined,
    updatedBy: ctx.actor.id,
    updatedAt: nowIso,
  };

  return {
    ok: true,
    updatedInstance: nextInstance,
    edge,
  };
}

/**
 * 排期包络重算：子任务排期撑大节点排期，所有激活节点排期向上包络汇总为实例整体排期
 */
export function recalculateNodeScheduleEnvelope(
  instance: WorkItemInstance,
  subtasks: SubtaskInstance[],
): WorkItemInstance {
  let instanceStart = instance.plannedStart;
  let instanceEnd = instance.plannedEnd;
  let hasNodeDates = false;
  let minNodeStart: string | undefined;
  let maxNodeEnd: string | undefined;

  const updatedNodes = instance.nodeInstances.map((ni) => {
    const activeSubs = subtasks.filter(
      (s) => s.nodeInstanceId === ni.id && s.deletionState === 'active',
    );
    let nodeStart = ni.plannedStart;
    let nodeEnd = ni.plannedEnd;

    for (const sub of activeSubs) {
      if (sub.plannedStart && (!nodeStart || sub.plannedStart < nodeStart)) {
        nodeStart = sub.plannedStart;
      }
      if (sub.plannedEnd && (!nodeEnd || sub.plannedEnd > nodeEnd)) {
        nodeEnd = sub.plannedEnd;
      }
    }

    if (ni.activationState === 'active') {
      if (nodeStart) {
        hasNodeDates = true;
        if (!minNodeStart || nodeStart < minNodeStart) minNodeStart = nodeStart;
      }
      if (nodeEnd) {
        hasNodeDates = true;
        if (!maxNodeEnd || nodeEnd > maxNodeEnd) maxNodeEnd = nodeEnd;
      }
    }

    if (nodeStart !== ni.plannedStart || nodeEnd !== ni.plannedEnd) {
      return { ...ni, plannedStart: nodeStart, plannedEnd: nodeEnd };
    }
    return ni;
  });

  if (hasNodeDates) {
    instanceStart = minNodeStart ?? instanceStart;
    instanceEnd = maxNodeEnd ?? instanceEnd;
  }

  return {
    ...instance,
    nodeInstances: updatedNodes,
    plannedStart: instanceStart,
    plannedEnd: instanceEnd,
  };
}

/** 模板升级 Diff 报告 */
export interface TemplateUpgradeDiff {
  fromVersionId: string;
  toVersionId: string;
  addedNodes: Array<{ nodeDefId: string; nodeCode: string; name: string }>;
  removedNodes: Array<{ nodeDefId: string; nodeCode: string; name: string }>;
  manuallyDeletedNodesPreserved: Array<{
    nodeDefId: string;
    nodeCode: string;
    name: string;
  }>;
  disabledFieldsWithValues: Array<{
    fieldKey: string;
    existingValue: unknown;
  }>;
}

/** 计算模板升级 Diff（默认不复活 deleted_by_user 节点） */
export function computeTemplateUpgradeDiff(
  instance: WorkItemInstance,
  fromVersion: TemplateVersion,
  toVersion: TemplateVersion,
): TemplateUpgradeDiff {
  const fromIds = new Set(fromVersion.nodes.map((n) => n.id));
  const toIds = new Set(toVersion.nodes.map((n) => n.id));

  const addedNodes = toVersion.nodes
    .filter((n) => !fromIds.has(n.id))
    .map((n) => ({ nodeDefId: n.id, nodeCode: n.nodeCode, name: n.name }));

  const removedNodes = fromVersion.nodes
    .filter((n) => !toIds.has(n.id))
    .map((n) => ({ nodeDefId: n.id, nodeCode: n.nodeCode, name: n.name }));

  const manuallyDeletedNodesPreserved = instance.nodeInstances
    .filter((ni) => ni.activationState === 'deleted_by_user' && toIds.has(ni.nodeDefId))
    .map((ni) => {
      const def = toVersion.nodes.find((n) => n.id === ni.nodeDefId)!;
      return { nodeDefId: def.id, nodeCode: def.nodeCode, name: def.name };
    });

  const disabledFieldsWithValues = toVersion.disabledFieldKeys
    .filter((key) => !isValueEmpty(instance.fields[key]))
    .map((key) => ({ fieldKey: key, existingValue: instance.fields[key] }));

  return {
    fromVersionId: fromVersion.id,
    toVersionId: toVersion.id,
    addedNodes,
    removedNodes,
    manuallyDeletedNodesPreserved,
    disabledFieldsWithValues,
  };
}

export interface ApplyTemplateUpgradeOptions {
  /** 是否强制重置实例手动裁剪（默认 false：不复活 deleted_by_user 节点） */
  resetManualPruning?: boolean;
  /** 新增节点初始策略 */
  newNodeInitStrategy?: 'all_not_started' | 'infer_from_predecessors';
  now?: Date;
  actorId?: string;
}

/**
 * 执行模板升级并合并实例状态
 * - 默认保留 deleted_by_user 裁剪态，不静默复活
 * - 被关闭字段若有历史值，标记到 archivedFieldKeys 只读保留，绝不丢弃
 */
export function applyTemplateUpgrade(
  instance: WorkItemInstance,
  _fromVersion: TemplateVersion,
  toVersion: TemplateVersion,
  options: ApplyTemplateUpgradeOptions = {},
): WorkItemInstance {
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const resetManualPruning = options.resetManualPruning ?? false;
  const strategy = options.newNodeInitStrategy ?? 'all_not_started';

  const existingByDefId = new Map<string, NodeInstance>();
  for (const ni of instance.nodeInstances) {
    existingByDefId.set(ni.nodeDefId, ni);
  }

  const mergedNodes: NodeInstance[] = toVersion.nodes.map((def) => {
    const existing = existingByDefId.get(def.id);
    if (existing) {
      if (existing.activationState === 'deleted_by_user' && !resetManualPruning) {
        return { ...existing };
      }
      if (existing.activationState === 'deleted_by_user' && resetManualPruning) {
        return {
          ...existing,
          activationState: 'active',
          updatedAt: nowIso,
        };
      }
      return { ...existing };
    }

    // 新增节点
    let runStatus: NodeInstance['runStatus'] = 'not_started';
    if (strategy === 'infer_from_predecessors') {
      const preds = getPredecessorNodeDefIds(toVersion, def.id);
      if (preds.length > 0) {
        const allPredsDone = preds.every((pid) => {
          const pn = existingByDefId.get(pid);
          return pn ? isNodeDone(pn) : false;
        });
        if (allPredsDone) runStatus = 'completed';
      }
    }

    return {
      id: `ni_${instance.id}_${def.id}`,
      instanceId: instance.id,
      nodeDefId: def.id,
      runStatus,
      activationState: 'active',
      assigneeIds: [...def.assigneeRule.defaultUserIds],
      confirmedByIds: [],
      progress: runStatus === 'completed' ? 100 : 0,
      nodeFields: {},
      isFrozen: false,
      autoCompleted: false,
      gateDecision: 'pending',
      gateRecords: [],
      updatedAt: nowIso,
    };
  });

  // 保留被关闭字段的历史值（只读归档，不删除 instance.fields 内的数据）
  const archivedSet = new Set(instance.archivedFieldKeys);
  for (const key of toVersion.disabledFieldKeys) {
    if (!isValueEmpty(instance.fields[key])) {
      archivedSet.add(key);
    }
  }

  return deriveInstanceStatus(
    {
      ...instance,
      templateVersionId: toVersion.id,
      nodeInstances: mergedNodes,
      archivedFieldKeys: [...archivedSet],
      updatedBy: options.actorId ?? instance.updatedBy,
      updatedAt: nowIso,
    },
    toVersion,
    now,
  );
}

/**
 * 全局状态派生（统一维护 status、isCompleted、currentAssigneeIds、completedAt）
 */
export function deriveInstanceStatus(
  instance: WorkItemInstance,
  templateVersion: TemplateVersion,
  now: Date = new Date(),
): WorkItemInstance {
  const nowIso = now.toISOString();

  // 状态流：直接以 currentStateId 对应节点名称为准
  if (instance.currentStateId && instance.nodeInstances.length === 0) {
    const stateDef = templateVersion.nodes.find((n) => n.id === instance.currentStateId);
    const isCompleted = stateDef?.nodeKind === 'archive';
    return {
      ...instance,
      status: stateDef?.name ?? instance.status,
      isCompleted,
      completedAt: isCompleted ? (instance.completedAt ?? nowIso) : undefined,
    };
  }

  // 节点流：汇总激活节点状态
  const activeNodes = instance.nodeInstances.filter((n) => n.activationState === 'active');
  const inProgressNodes = activeNodes.filter((n) => n.runStatus === 'in_progress');
  const allDone = activeNodes.length > 0 && activeNodes.every((n) => isNodeDone(n));

  // 当前待办人聚合
  const assigneeSet = new Set<string>();
  for (const ni of inProgressNodes) {
    for (const uid of ni.assigneeIds) assigneeSet.add(uid);
  }

  // 优先匹配模板自定义 statusRules（首条命中）
  let status = instance.status;
  let matchedRule = false;
  const sortedRules = [...templateVersion.statusRules].sort((a, b) => a.sortOrder - b.sortOrder);
  for (const rule of sortedRules) {
    const allCompletedOk = rule.whenAllCompleted?.length
      ? rule.whenAllCompleted.every((id) => {
          const n = instance.nodeInstances.find((ni) => ni.nodeDefId === id);
          return !n || n.activationState !== 'active' || isNodeDone(n);
        })
      : true;
    const anyInProgressOk = rule.whenAnyInProgress?.length
      ? rule.whenAnyInProgress.some((id) => {
          const n = instance.nodeInstances.find((ni) => ni.nodeDefId === id);
          return n?.activationState === 'active' && n.runStatus === 'in_progress';
        })
      : true;
    const exprOk = rule.conditionExpr
      ? evaluateCondition(rule.conditionExpr, buildEvalValues(instance), { now })
      : true;
    if (allCompletedOk && anyInProgressOk && exprOk) {
      status = rule.label;
      matchedRule = true;
      break;
    }
  }

  if (!matchedRule) {
    if (allDone) {
      status = '已完成';
    } else if (inProgressNodes.length > 0) {
      const firstDef = templateVersion.nodes.find((n) => n.id === inProgressNodes[0]!.nodeDefId);
      status = inProgressNodes.length === 1
        ? `进行中 · ${firstDef?.name ?? ''}`.trim()
        : `进行中（${inProgressNodes.length} 个并行节点）`;
    } else {
      status = '未开始';
    }
  }

  return {
    ...instance,
    status,
    isCompleted: allDone,
    currentAssigneeIds: [...assigneeSet],
    completedAt: allDone ? (instance.completedAt ?? nowIso) : undefined,
  };
}

/** 计算节点相对截止日的自然日延期天数（正数表示超期，0 表示今日到期） */
export function getNodeOverdueDays(
  plannedEnd: string | undefined,
  now: Date = new Date(),
): number | null {
  if (!plannedEnd) return null;
  const todayStr = toCalendarDateString(now);
  return diffCalendarDays(todayStr, plannedEnd);
}

/** 核验阶段门评审输入交付物是否齐备（读取实例字段 + 上游产出节点 nodeFields） */
function checkGateReviewDeliverables(
  instance: WorkItemInstance,
  templateVersion: TemplateVersion,
  gateDef: NodeDef,
): {
  missingDeliverableIds: string[];
  missingFieldKeys: string[];
  reviewedFieldKeys: string[];
} {
  const missingDeliverableIds = new Set<string>();
  const missingFieldKeys = new Set<string>();
  const reviewedFieldKeys = new Set<string>();
  const policy = gateDef.gatePolicy;
  if (!policy) {
    return { missingDeliverableIds: [], missingFieldKeys: [], reviewedFieldKeys: [] };
  }

  for (const delivId of policy.reviewDeliverableIds) {
    const deliv = templateVersion.deliverables.find((d) => d.id === delivId);
    if (!deliv) continue;
    const producerNode = deliv.producerNodeId
      ? instance.nodeInstances.find((n) => n.nodeDefId === deliv.producerNodeId)
      : undefined;

    for (const fk of deliv.fieldKeys) {
      reviewedFieldKeys.add(fk);
      const val =
        producerNode && fk in producerNode.nodeFields && !isValueEmpty(producerNode.nodeFields[fk])
          ? producerNode.nodeFields[fk]
          : instance.fields[fk];
      if (isValueEmpty(val)) {
        missingDeliverableIds.add(delivId);
        missingFieldKeys.add(fk);
      }
    }
  }

  return {
    missingDeliverableIds: [...missingDeliverableIds],
    missingFieldKeys: [...missingFieldKeys],
    reviewedFieldKeys: [...reviewedFieldKeys],
  };
}

/** 获取两节点之间（含下游可达至目标门）的节点 ID 集合 */
function getNodesBetween(
  version: TemplateVersion,
  startNodeDefId: string,
  endGateDefId: string,
): string[] {
  const downstreamFromStart = new Set(getDownstreamNodeDefIds(version, startNodeDefId));
  // 收集从 endGateDefId 反向可达的前序节点
  const upstreamOfGate = new Set<string>([endGateDefId]);
  const queue = [endGateDefId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const pid of getPredecessorNodeDefIds(version, cur)) {
      if (!upstreamOfGate.has(pid)) {
        upstreamOfGate.add(pid);
        queue.push(pid);
      }
    }
  }
  const between: string[] = [];
  for (const id of downstreamFromStart) {
    if (upstreamOfGate.has(id)) between.push(id);
  }
  return between;
}

export interface GateDecisionContext {
  instance: WorkItemInstance;
  templateVersion: TemplateVersion;
  nodeInstanceId: string;
  decision: 'passed' | 'rejected';
  actor: User;
  /** decision === 'rejected' 时必填 */
  comment?: string;
  subtasks?: SubtaskInstance[];
  fieldDefs?: FieldDef[];
  now?: Date;
}

export interface GateDecisionResult {
  ok: boolean;
  code?: string;
  error?: string;
  errors?: NodeCompletionError[];
  gateDecision?: 'pending' | 'passed' | 'rejected';
  missingDeliverableIds?: string[];
  missingFieldKeys?: string[];
  confirmedCount?: number;
  requiredConfirmCount?: number;
  returnedToNodeDefId?: string;
  resetNodeDefIds: string[];
  unlockedNodeDefIds: string[];
  updatedInstance: WorkItemInstance;
}

/**
 * 阶段门把关评估引擎（T1.1b 核心纠偏）
 * - 校验目标节点为 gate 且具备 gatePolicy
 * - passed：校验评审输入交付物 → 复用 8 步完成管线（支持单审/会签）→ 写入 GateReviewRecord → 可选锁定交付物字段 → 解锁下游
 * - rejected：强制要求整改意见 → 绝对阻断下游 → 写入 GateReviewRecord → 按 return_to_node / stay_and_revise 退回并重置受影响节点
 */
export function evaluateGateDecision(
  ctx: GateDecisionContext,
): GateDecisionResult {
  const now = ctx.now ?? new Date();
  const nowIso = now.toISOString();
  const subtasks = ctx.subtasks ?? [];

  const nodeIdx = ctx.instance.nodeInstances.findIndex(
    (n) => n.id === ctx.nodeInstanceId,
  );
  if (nodeIdx === -1) {
    return {
      ok: false,
      code: 'NODE_NOT_FOUND',
      error: '未找到目标阶段门节点实例。',
      resetNodeDefIds: [],
      unlockedNodeDefIds: [],
      updatedInstance: ctx.instance,
    };
  }

  const node = ctx.instance.nodeInstances[nodeIdx]!;
  const nodeDef = ctx.templateVersion.nodes.find((n) => n.id === node.nodeDefId);
  if (!nodeDef || nodeDef.nodeKind !== 'gate' || !nodeDef.gatePolicy) {
    return {
      ok: false,
      code: 'NOT_A_GATE_NODE',
      error: '目标节点不是有效的阶段门节点（缺少 gate 类型或 gatePolicy 配置）。',
      resetNodeDefIds: [],
      unlockedNodeDefIds: [],
      updatedInstance: ctx.instance,
    };
  }

  if (node.activationState !== 'active' || node.runStatus !== 'in_progress') {
    return {
      ok: false,
      code: 'NODE_NOT_IN_PROGRESS',
      error: `阶段门「${nodeDef.name}」当前不在进行中，不可签认。`,
      resetNodeDefIds: [],
      unlockedNodeDefIds: [],
      updatedInstance: ctx.instance,
    };
  }

  if (ctx.instance.lifecycleState === 'frozen' || node.isFrozen) {
    return {
      ok: false,
      code: 'FROZEN',
      error: '实例或阶段门节点已冻结，禁止签认操作。',
      resetNodeDefIds: [],
      unlockedNodeDefIds: [],
      updatedInstance: ctx.instance,
    };
  }

  if (ctx.instance.lifecycleState === 'terminated') {
    return {
      ok: false,
      code: 'TERMINATED',
      error: '实例已终止，禁止签认操作。',
      resetNodeDefIds: [],
      unlockedNodeDefIds: [],
      updatedInstance: ctx.instance,
    };
  }

  const auth = authorize(ctx.actor, 'node.complete', {
    spaceId: ctx.instance.spaceId,
    typeId: ctx.instance.typeId,
    instance: ctx.instance,
    nodeInstance: node,
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.code ?? 'UNAUTHORIZED',
      error: auth.reason ?? '当前用户无权执行阶段门签认。',
      resetNodeDefIds: [],
      unlockedNodeDefIds: [],
      updatedInstance: ctx.instance,
    };
  }

  const policy = nodeDef.gatePolicy;
  const nextRound = (node.gateRecords?.length ?? 0) + 1;

  // ---------------- 分支 A：评审签认通过 ----------------
  if (ctx.decision === 'passed') {
    const check = checkGateReviewDeliverables(ctx.instance, ctx.templateVersion, nodeDef);
    if (check.missingFieldKeys.length > 0) {
      return {
        ok: false,
        code: 'MISSING_REVIEW_DELIVERABLES',
        error: `评审输入交付物未齐备，缺失字段：${check.missingFieldKeys.join('、')}`,
        missingDeliverableIds: check.missingDeliverableIds,
        missingFieldKeys: check.missingFieldKeys,
        resetNodeDefIds: [],
        unlockedNodeDefIds: [],
        updatedInstance: ctx.instance,
      };
    }

    const completeRes = validateAndCompleteNode({
      instance: ctx.instance,
      templateVersion: ctx.templateVersion,
      nodeInstanceId: ctx.nodeInstanceId,
      subtasks,
      actor: ctx.actor,
      fieldDefs: ctx.fieldDefs,
      now,
    });

    if (!completeRes.ok) {
      return {
        ok: false,
        code: completeRes.errors[0]?.code ?? 'GATE_PASS_BLOCKED',
        error: completeRes.errors.map((e) => e.message).join('；'),
        errors: completeRes.errors,
        resetNodeDefIds: [],
        unlockedNodeDefIds: [],
        updatedInstance: ctx.instance,
      };
    }

    // 会签尚未收齐：保持 in_progress + gateDecision: 'pending'
    if (!completeRes.completedNow) {
      return {
        ok: true,
        gateDecision: 'pending',
        confirmedCount: completeRes.confirmedCount,
        requiredConfirmCount: completeRes.requiredConfirmCount,
        resetNodeDefIds: [],
        unlockedNodeDefIds: [],
        updatedInstance: completeRes.updatedInstance,
      };
    }

    // 正式过门放行：写入 GateReviewRecord + 可选冻结评审交付物字段
    const record: GateReviewRecord = {
      id: `gr_${node.id}_r${nextRound}_${Date.now().toString(36)}`,
      round: nextRound,
      decision: 'passed',
      reviewerId: ctx.actor.id,
      comment: (ctx.comment ?? '').trim(),
      resetNodeDefIds: [],
      decidedAt: nowIso,
    };

    const lockedSet = new Set(completeRes.updatedInstance.lockedFieldKeys);
    if (policy.freezeReviewedFieldsOnPass) {
      for (const fk of check.reviewedFieldKeys) lockedSet.add(fk);
    }

    const finalNodes = completeRes.updatedInstance.nodeInstances.map((ni) =>
      ni.id === node.id
        ? {
            ...ni,
            gateDecision: 'passed' as const,
            gateRecords: [...(ni.gateRecords ?? []), record],
          }
        : ni,
    );

    const updated = deriveInstanceStatus(
      {
        ...completeRes.updatedInstance,
        nodeInstances: finalNodes,
        lockedFieldKeys: [...lockedSet],
      },
      ctx.templateVersion,
      now,
    );

    return {
      ok: true,
      gateDecision: 'passed',
      confirmedCount: completeRes.confirmedCount,
      requiredConfirmCount: completeRes.requiredConfirmCount,
      resetNodeDefIds: [],
      unlockedNodeDefIds: completeRes.unlockedNodeDefIds,
      updatedInstance: updated,
    };
  }

  // ---------------- 分支 B：评审未通过（强制阻断下游 + 退回/留审） ----------------
  const trimmedComment = (ctx.comment ?? '').trim();
  if (!trimmedComment) {
    return {
      ok: false,
      code: 'REJECT_COMMENT_REQUIRED',
      error: '阶段门未通过时必须填写驳回原因或整改意见。',
      resetNodeDefIds: [],
      unlockedNodeDefIds: [],
      updatedInstance: ctx.instance,
    };
  }

  const rejectRule = policy.rejectRule;
  const blockedIds = new Set<string>(
    rejectRule.blockedDownstreamNodeIds.length > 0
      ? rejectRule.blockedDownstreamNodeIds
      : getSuccessorNodeDefIds(ctx.templateVersion, nodeDef.id),
  );
  // 连同全部直接/间接下游节点确保不被误解锁
  for (const downId of getDownstreamNodeDefIds(ctx.templateVersion, nodeDef.id)) {
    blockedIds.add(downId);
  }

  if (rejectRule.mode === 'stay_and_revise') {
    const record: GateReviewRecord = {
      id: `gr_${node.id}_r${nextRound}_${Date.now().toString(36)}`,
      round: nextRound,
      decision: 'rejected',
      reviewerId: ctx.actor.id,
      comment: trimmedComment,
      resetNodeDefIds: [],
      decidedAt: nowIso,
    };

    const nextNodes = ctx.instance.nodeInstances.map((ni) => {
      if (ni.id === node.id) {
        return {
          ...ni,
          runStatus: 'in_progress' as const,
          gateDecision: 'rejected' as const,
          confirmedByIds: [],
          gateRecords: [...(ni.gateRecords ?? []), record],
          updatedAt: nowIso,
        };
      }
      if (blockedIds.has(ni.nodeDefId) && ni.runStatus !== 'not_started') {
        return {
          ...ni,
          runStatus: 'not_started' as const,
          confirmedByIds: [],
          actualStartAt: undefined,
          actualEndAt: undefined,
          progress: 0,
          updatedAt: nowIso,
        };
      }
      return ni;
    });

    const updated = deriveInstanceStatus(
      {
        ...ctx.instance,
        nodeInstances: nextNodes,
        isCompleted: false,
        completedAt: undefined,
        updatedBy: ctx.actor.id,
        updatedAt: nowIso,
      },
      ctx.templateVersion,
      now,
    );

    return {
      ok: true,
      gateDecision: 'rejected',
      resetNodeDefIds: [],
      unlockedNodeDefIds: [],
      updatedInstance: updated,
    };
  }

  // mode === 'return_to_node'
  const fallbackPred = getPredecessorNodeDefIds(ctx.templateVersion, nodeDef.id).find((pid) => {
    const pn = ctx.instance.nodeInstances.find((n) => n.nodeDefId === pid);
    return pn && pn.activationState === 'active';
  });
  const returnToNodeDefId = rejectRule.returnToNodeId ?? fallbackPred;
  const betweenIds = returnToNodeDefId
    ? getNodesBetween(ctx.templateVersion, returnToNodeDefId, nodeDef.id)
    : [];
  const resetSet = new Set<string>([...betweenIds, nodeDef.id, ...blockedIds]);
  // 目标退回节点自身为 in_progress，不放进 reset(not_started) 集合
  if (returnToNodeDefId) resetSet.delete(returnToNodeDefId);

  const resetNodeDefIds = [...resetSet].filter((defId) => {
    const ni = ctx.instance.nodeInstances.find((n) => n.nodeDefId === defId);
    return Boolean(ni && (ni.runStatus !== 'not_started' || defId === nodeDef.id));
  });

  const record: GateReviewRecord = {
    id: `gr_${node.id}_r${nextRound}_${Date.now().toString(36)}`,
    round: nextRound,
    decision: 'rejected',
    reviewerId: ctx.actor.id,
    comment: trimmedComment,
    returnedToNodeDefId: returnToNodeDefId,
    resetNodeDefIds,
    decidedAt: nowIso,
  };

  const nextNodes = ctx.instance.nodeInstances.map((ni) => {
    if (returnToNodeDefId && ni.nodeDefId === returnToNodeDefId) {
      return {
        ...ni,
        runStatus: 'in_progress' as const,
        confirmedByIds: [],
        actualEndAt: undefined,
        progress: 0,
        updatedAt: nowIso,
      };
    }
    if (ni.id === node.id) {
      return {
        ...ni,
        runStatus: 'not_started' as const,
        gateDecision: 'rejected' as const,
        confirmedByIds: [],
        actualStartAt: undefined,
        actualEndAt: undefined,
        progress: 0,
        gateRecords: [...(ni.gateRecords ?? []), record],
        updatedAt: nowIso,
      };
    }
    if (resetSet.has(ni.nodeDefId)) {
      return {
        ...ni,
        runStatus: 'not_started' as const,
        confirmedByIds: [],
        actualStartAt: undefined,
        actualEndAt: undefined,
        progress: 0,
        updatedAt: nowIso,
      };
    }
    return ni;
  });

  const updated = deriveInstanceStatus(
    {
      ...ctx.instance,
      nodeInstances: nextNodes,
      isCompleted: false,
      completedAt: undefined,
      updatedBy: ctx.actor.id,
      updatedAt: nowIso,
    },
    ctx.templateVersion,
    now,
  );

  return {
    ok: true,
    gateDecision: 'rejected',
    returnedToNodeDefId: returnToNodeDefId,
    resetNodeDefIds,
    unlockedNodeDefIds: [],
    updatedInstance: updated,
  };
}

/**
 * L31 · 计算某节点的最直接「激活态」有效前置节点 ID 集合
 * 沿模板有向流转边（sequence / conditional / dependency + extraDependencyNodeIds）
 * 逆向穿越所有 activationState !== 'active' 的隐藏/裁剪节点（去重、防环）。
 */
export function getEffectivePredecessorNodeDefIds(
  version: TemplateVersion,
  nodeInstances: NodeInstance[],
  nodeDefId: string,
): string[] {
  const niByDefId = new Map<string, NodeInstance>();
  for (const ni of nodeInstances) {
    niByDefId.set(ni.nodeDefId, ni);
  }

  const effective = new Set<string>();
  const visited = new Set<string>([nodeDefId]);
  const queue = getPredecessorNodeDefIds(version, nodeDefId);

  while (queue.length > 0) {
    const predId = queue.shift()!;
    if (visited.has(predId)) continue;
    visited.add(predId);

    const predNi = niByDefId.get(predId);
    if (!predNi) continue;

    if (predNi.activationState === 'active') {
      effective.add(predId);
    } else {
      for (const upstreamId of getPredecessorNodeDefIds(version, predId)) {
        if (!visited.has(upstreamId)) queue.push(upstreamId);
      }
    }
  }

  return [...effective];
}

export interface NodeFlowInvariantViolation {
  nodeDefId: string;
  nodeCode: string;
  runStatus: string;
  unfinishedPredecessorIds: string[];
  message: string;
}

export interface ValidateNodeFlowInvariantsResult {
  ok: boolean;
  violations: NodeFlowInvariantViolation[];
}

/**
 * L31 · 节点流状态不变式全局守门函数
 * 凡 activationState === 'active' 且 runStatus !== 'not_started' 的节点，
 * 其全部有效前置节点必须均已完成（isNodeDone）。
 */
export function validateNodeFlowInvariants(
  instance: WorkItemInstance,
  templateVersion: TemplateVersion,
): ValidateNodeFlowInvariantsResult {
  if (instance.nodeInstances.length === 0) {
    return { ok: true, violations: [] };
  }

  const defById = new Map<string, NodeDef>();
  for (const d of templateVersion.nodes) defById.set(d.id, d);

  const niByDefId = new Map<string, NodeInstance>();
  for (const ni of instance.nodeInstances) niByDefId.set(ni.nodeDefId, ni);

  const violations: NodeFlowInvariantViolation[] = [];

  for (const ni of instance.nodeInstances) {
    if (ni.activationState !== 'active') continue;
    if (ni.runStatus === 'not_started') continue;

    const effectivePreds = getEffectivePredecessorNodeDefIds(
      templateVersion,
      instance.nodeInstances,
      ni.nodeDefId,
    );
    const unfinishedPredecessorIds = effectivePreds.filter((pid) => {
      const pNi = niByDefId.get(pid);
      return !pNi || !isNodeDone(pNi);
    });

    if (unfinishedPredecessorIds.length > 0) {
      const def = defById.get(ni.nodeDefId);
      const nodeCode = def?.nodeCode ?? ni.nodeDefId;
      const nodeName = def?.name ?? nodeCode;
      const predCodes = unfinishedPredecessorIds.map((pid) => defById.get(pid)?.nodeCode ?? pid);
      violations.push({
        nodeDefId: ni.nodeDefId,
        nodeCode,
        runStatus: ni.runStatus,
        unfinishedPredecessorIds,
        message: `节点 ${nodeCode}「${nodeName}」当前状态为 ${ni.runStatus}，但有效前置节点 ${predCodes.join('、')} 尚未完成。`,
      });
    }
  }

  return {
    ok: violations.length === 0,
    violations,
  };
}

/** 按模板有向流转边对节点 ID 做稳定拓扑排序（环或不可达节点按 columnIndex / sortOrder 兜底） */
function getTopologicalNodeOrder(version: TemplateVersion): string[] {
  const sortedDefs = [...version.nodes].sort(
    (a, b) => a.columnIndex - b.columnIndex || a.sortOrder - b.sortOrder || a.nodeCode.localeCompare(b.nodeCode),
  );
  const indeg = new Map<string, number>();
  const succs = new Map<string, string[]>();
  for (const d of sortedDefs) {
    const preds = getPredecessorNodeDefIds(version, d.id).filter((pid) =>
      version.nodes.some((n) => n.id === pid),
    );
    indeg.set(d.id, preds.length);
    for (const pid of preds) {
      const list = succs.get(pid) ?? [];
      if (!list.includes(d.id)) list.push(d.id);
      succs.set(pid, list);
    }
  }

  const queue: string[] = [];
  for (const d of sortedDefs) {
    if ((indeg.get(d.id) ?? 0) === 0) queue.push(d.id);
  }

  const order: string[] = [];
  const seen = new Set<string>();
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (seen.has(cur)) continue;
    seen.add(cur);
    order.push(cur);
    for (const next of succs.get(cur) ?? []) {
      const rem = (indeg.get(next) ?? 1) - 1;
      indeg.set(next, rem);
      if (rem === 0 && !seen.has(next)) queue.push(next);
    }
  }

  for (const d of sortedDefs) {
    if (!seen.has(d.id)) order.push(d.id);
  }
  return order;
}

export interface ReconcileNodeFlowStatesOptions {
  now?: Date;
  forceResetDownstream?: boolean;
}

export interface ReconcileNodeFlowStatesResult {
  ok: boolean;
  blockedByCompletedDownstream?: string[];
  updatedInstance: WorkItemInstance;
  activatedNodeDefIds: string[];
  resetNodeDefIds: string[];
}

/**
 * L31 · 节点流状态收敛器（在开关显隐、手动裁剪/恢复节点后统一重算）
 * - 非激活节点若处于 in_progress，强制重置为 not_started；
 * - 激活节点按有效传递前置收敛至稳态；
 * - 默认不静默破坏已完成节点，若存在已完成下游前置未完则返回 ok: false 与 blockedByCompletedDownstream。
 */
export function reconcileNodeFlowStates(
  instance: WorkItemInstance,
  templateVersion: TemplateVersion,
  options: ReconcileNodeFlowStatesOptions = {},
): ReconcileNodeFlowStatesResult {
  if (instance.nodeInstances.length === 0) {
    return {
      ok: true,
      updatedInstance: instance,
      activatedNodeDefIds: [],
      resetNodeDefIds: [],
    };
  }

  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const forceResetDownstream = options.forceResetDownstream ?? false;

  const workingNodes = instance.nodeInstances.map((ni) => ({ ...ni }));
  const niByDefId = new Map<string, NodeInstance>();
  for (const ni of workingNodes) niByDefId.set(ni.nodeDefId, ni);

  const activatedSet = new Set<string>();
  const resetSet = new Set<string>();
  const blockedCompletedSet = new Set<string>();

  // Step 1: 清理非激活节点的脏 in_progress 状态
  for (const ni of workingNodes) {
    if (ni.activationState !== 'active' && ni.runStatus === 'in_progress') {
      ni.runStatus = 'not_started';
      ni.confirmedByIds = [];
      ni.actualStartAt = undefined;
      ni.progress = 0;
      ni.updatedAt = nowIso;
      resetSet.add(ni.nodeDefId);
    }
  }

  const topoOrder = getTopologicalNodeOrder(templateVersion);
  const maxPasses = workingNodes.length + 2;

  for (let pass = 0; pass < maxPasses; pass++) {
    let changed = false;

    for (const defId of topoOrder) {
      const ni = niByDefId.get(defId);
      if (!ni || ni.activationState !== 'active') continue;

      const effectivePreds = getEffectivePredecessorNodeDefIds(
        templateVersion,
        workingNodes,
        defId,
      );
      const allPredsDone = effectivePreds.every((pid) => {
        const pNi = niByDefId.get(pid);
        return pNi ? isNodeDone(pNi) : true;
      });

      if (ni.runStatus === 'not_started' && allPredsDone) {
        ni.runStatus = 'in_progress';
        ni.actualStartAt = ni.actualStartAt ?? nowIso;
        ni.updatedAt = nowIso;
        activatedSet.add(defId);
        resetSet.delete(defId);
        changed = true;
      } else if (ni.runStatus === 'in_progress' && !allPredsDone) {
        ni.runStatus = 'not_started';
        ni.confirmedByIds = [];
        ni.actualStartAt = undefined;
        ni.progress = 0;
        ni.updatedAt = nowIso;
        resetSet.add(defId);
        activatedSet.delete(defId);
        changed = true;
      } else if (isNodeDone(ni) && !allPredsDone) {
        if (forceResetDownstream) {
          ni.runStatus = 'not_started';
          ni.confirmedByIds = [];
          ni.autoCompleted = false;
          ni.actualStartAt = undefined;
          ni.actualEndAt = undefined;
          ni.progress = 0;
          ni.updatedAt = nowIso;
          resetSet.add(defId);
          activatedSet.delete(defId);
          changed = true;
        } else {
          blockedCompletedSet.add(defId);
        }
      }
    }

    if (!forceResetDownstream && blockedCompletedSet.size > 0) {
      return {
        ok: false,
        blockedByCompletedDownstream: [...blockedCompletedSet],
        updatedInstance: instance,
        activatedNodeDefIds: [],
        resetNodeDefIds: [],
      };
    }

    if (!changed) break;
  }

  const updatedInstance = deriveInstanceStatus(
    {
      ...instance,
      nodeInstances: workingNodes,
      updatedAt: nowIso,
    },
    templateVersion,
    now,
  );

  return {
    ok: true,
    updatedInstance,
    activatedNodeDefIds: [...activatedSet],
    resetNodeDefIds: [...resetSet],
  };
}

export interface InitializeNodeInstancesOptions {
  evalValues?: Record<string, unknown>;
  activeRoleIds?: string[];
  defaultEntryAssigneeId?: string;
  nowIso?: string;
}

/**
 * L31 · 按 DAG 有效入度为 0 初始化新建工作项的节点实例
 * - 先依据 evaluateNodeVisibility 计算 activationState（active / inactive_by_condition）
 * - 严格按有效前置集合为空（入度 0）点亮所有入口 active 节点（支持多起点并行与非首项入口）
 */
export function initializeNodeInstancesForTemplate(
  instanceId: string,
  templateVersion: TemplateVersion,
  options: InitializeNodeInstancesOptions = {},
): NodeInstance[] {
  const nowIso = options.nowIso ?? new Date().toISOString();
  const evalValues = options.evalValues ?? {};
  const activeRoleIds = options.activeRoleIds ?? [];
  const nowDate = new Date(nowIso);

  const nodeInstances: NodeInstance[] = templateVersion.nodes.map((def) => {
    const visible = evaluateNodeVisibility(def, evalValues, activeRoleIds, nowDate);
    return {
      id: `ni_${instanceId}_${def.id}`,
      instanceId,
      nodeDefId: def.id,
      runStatus: 'not_started',
      activationState: visible ? 'active' : 'inactive_by_condition',
      assigneeIds: [...def.assigneeRule.defaultUserIds],
      confirmedByIds: [],
      progress: 0,
      nodeFields: {},
      isFrozen: false,
      autoCompleted: false,
      gateDecision: 'pending',
      gateRecords: [],
      updatedAt: nowIso,
    };
  });

  const entryIds = new Set<string>();
  for (const ni of nodeInstances) {
    if (ni.activationState !== 'active') continue;
    const effectivePreds = getEffectivePredecessorNodeDefIds(
      templateVersion,
      nodeInstances,
      ni.nodeDefId,
    );
    if (effectivePreds.length === 0) {
      entryIds.add(ni.nodeDefId);
    }
  }

  return nodeInstances.map((ni) => {
    if (!entryIds.has(ni.nodeDefId)) return ni;
    return {
      ...ni,
      runStatus: 'in_progress',
      actualStartAt: nowIso,
      assigneeIds: options.defaultEntryAssigneeId
        ? [options.defaultEntryAssigneeId]
        : ni.assigneeIds,
    };
  });
}
