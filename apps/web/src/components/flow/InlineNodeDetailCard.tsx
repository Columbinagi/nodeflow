import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Lock,
  RotateCcw,
  Scissors,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  evaluateAutoCompleteNodes,
  evaluateGateDecision,
  isNodeDone,
  reconcileNodeFlowStates,
  rollbackNode,
  validateAndCompleteNode,
  type FieldDef,
  type IRepository,
  type NodeDef,
  type SubtaskInstance,
  type TemplateVersion,
  type User,
  type WorkItemInstance,
} from '@nodeflow/domain';
import { getNodeRelations } from './graphTraversal';
import { getDetailAvatarBg } from './InstanceDetailTabs';
import {
  NodeDeliverableSection,
  NodeSpecSection,
  computeBoundFieldRefs,
} from './NodeDeliverableSection';
import { NodeSubtaskSection } from './NodeSubtaskSection';
import { Alert, Badge, Button, useToast } from '../ui';
import { cn, formatShortDate } from '../../lib/utils';

function daysBetween(startIso?: string, endIso?: string): number | undefined {
  if (!startIso || !endIso) return undefined;
  const s = new Date(startIso.slice(0, 10)).getTime();
  const e = new Date(endIso.slice(0, 10)).getTime();
  if (Number.isNaN(s) || Number.isNaN(e)) return undefined;
  return Math.max(0, Math.round((e - s) / 86400000));
}

function mmdd(dateStr?: string): string {
  if (!dateStr) return '';
  const s = formatShortDate(dateStr);
  return s.length >= 10 ? s.slice(5) : s;
}

export interface InlineNodeDetailCardProps {
  instance: WorkItemInstance;
  templateVersion: TemplateVersion;
  nodeDef: NodeDef;
  fieldDefs: FieldDef[];
  subtasks: SubtaskInstance[];
  allInstances: WorkItemInstance[];
  users: User[];
  currentUser: User | null;
  repo: IRepository;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onJumpToNode: (nodeDefId: string) => void;
  onUpdated: () => Promise<void>;
}

/**
 * 内联展开的选中节点详情工作区（对应飞书项目流程图正下方的「节点卡片」）
 * 顺序：① 表单（交付物真表单）→ ② 全部任务（轻量子任务清单）→ ③ 节点说明与上下游跳转胶囊
 */
export function InlineNodeDetailCard({
  instance,
  templateVersion,
  nodeDef,
  fieldDefs,
  subtasks,
  allInstances,
  users,
  currentUser,
  repo,
  collapsed,
  onToggleCollapse,
  onJumpToNode,
  onUpdated,
}: InlineNodeDetailCardProps) {
  const toast = useToast();
  const [draftFields, setDraftFields] = useState<Record<string, unknown>>({});
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  // 阶段门驳回区
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectComment, setRejectComment] = useState('');

  // 可折叠分区状态
  const [metricsOpen, setMetricsOpen] = useState(true);

  // 容器宽度检测（<760px 自动将次要字段收入「更多设置」Popover，杜绝 D-01 换行）
  const cardRef = useRef<HTMLElement>(null);
  const [isNarrow, setIsNarrow] = useState(false);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setIsNarrow(entry.contentRect.width < 760);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const nodeInstance = useMemo(
    () => instance.nodeInstances.find((ni) => ni.nodeDefId === nodeDef.id),
    [instance.nodeInstances, nodeDef.id],
  );

  const stage = useMemo(
    () =>
      nodeDef.stageId
        ? templateVersion.stages.find((s) => s.id === nodeDef.stageId)
        : undefined,
    [nodeDef.stageId, templateVersion.stages],
  );

  const isGate = nodeDef.nodeKind === 'gate';
  const isPruned = Boolean(nodeInstance && nodeInstance.activationState !== 'active');
  const isGlobalReadOnly =
    instance.lifecycleState === 'frozen' ||
    instance.lifecycleState === 'terminated' ||
    Boolean(nodeInstance?.isFrozen);

  const userName = (uid: string) =>
    users.find((u) => u.id === uid)?.displayName ?? uid;

  useEffect(() => {
    const merged: Record<string, unknown> = {
      ...instance.fields,
      ...(nodeInstance?.nodeFields ?? {}),
    };
    setDraftFields(merged);
    setFeedback(null);
    setRejectOpen(false);
    setRejectComment('');
  }, [nodeDef.id, instance.id, instance.updatedAt, nodeInstance?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const boundFieldRefs = useMemo(
    () => computeBoundFieldRefs(nodeDef, templateVersion, isGate),
    [nodeDef, templateVersion, isGate],
  );

  const nodeSubtasks = useMemo(() => {
    if (!nodeInstance) return [];
    return subtasks
      .filter((s) => s.nodeInstanceId === nodeInstance.id)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
  }, [subtasks, nodeInstance]);

  const activeNodeSubtasks = useMemo(
    () => nodeSubtasks.filter((s) => s.deletionState === 'active'),
    [nodeSubtasks],
  );

  const doneSubtasksCount = useMemo(
    () => activeNodeSubtasks.filter((s) => s.status === 'done').length,
    [activeNodeSubtasks],
  );

  const totalEstimateDays = useMemo(() => {
    const subSum = activeNodeSubtasks.reduce(
      (acc, s) => acc + (typeof s.estimateDays === 'number' ? s.estimateDays : 0),
      0,
    );
    if (nodeInstance?.estimateDays !== undefined) return nodeInstance.estimateDays;
    return subSum > 0 ? subSum : undefined;
  }, [activeNodeSubtasks, nodeInstance?.estimateDays]);

  const relations = useMemo(
    () => getNodeRelations(nodeDef.id, templateVersion.nodes, templateVersion.edges),
    [nodeDef.id, templateVersion.nodes, templateVersion.edges],
  );

  const showToast = (tone: 'success' | 'error' | 'warning', text: string) => {
    setFeedback({ tone, text });
    if (tone === 'success') toast.success(text);
    else if (tone === 'error') toast.error(text);
    else toast.warning(text);
  };

  const applyDraftFieldsToInstance = (
    base: WorkItemInstance,
    keysToPersist: string[],
  ): WorkItemInstance => {
    if (!nodeInstance) return base;
    const nowIso = new Date().toISOString();
    const nextFields = { ...base.fields };
    const nextNodeFields = { ...nodeInstance.nodeFields };

    for (const fk of keysToPersist) {
      if (base.lockedFieldKeys.includes(fk)) continue;
      if (fk in draftFields) {
        nextFields[fk] = draftFields[fk];
        nextNodeFields[fk] = draftFields[fk];
      }
    }

    return {
      ...base,
      fields: nextFields,
      nodeInstances: base.nodeInstances.map((ni) =>
        ni.id === nodeInstance.id
          ? { ...ni, nodeFields: nextNodeFields, updatedAt: nowIso }
          : ni,
      ),
      updatedBy: currentUser?.id ?? base.updatedBy,
      updatedAt: nowIso,
    };
  };

  const handleSaveFields = async () => {
    if (!nodeInstance || !currentUser || isGlobalReadOnly) return;
    setBusy(true);
    try {
      const keys = boundFieldRefs.map((r) => r.fieldKey);
      let nextInst = applyDraftFieldsToInstance(instance, keys);
      const autoRes = evaluateAutoCompleteNodes(nextInst, templateVersion, subtasks, {
        actor: currentUser,
        fieldDefs,
      });
      nextInst = autoRes.updatedInstance;
      await repo.saveInstance(
        nextInst,
        currentUser.id,
        `保存节点 ${nodeDef.nodeCode}「${nodeDef.name}」交付物字段${
          autoRes.autoCompletedNodeDefIds.length > 0
            ? `（触发自动完成 ${autoRes.autoCompletedNodeDefIds.length} 个节点）`
            : ''
        }`,
      );
      showToast(
        'success',
        autoRes.autoCompletedNodeDefIds.length > 0
          ? `已保存，并自动完成 ${autoRes.autoCompletedNodeDefIds.length} 个关联节点`
          : '表单内容已保存',
      );
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteNode = async () => {
    if (!nodeInstance || !currentUser || isGlobalReadOnly) return;
    setBusy(true);
    try {
      const keys = boundFieldRefs.map((r) => r.fieldKey);
      const savedInst = applyDraftFieldsToInstance(instance, keys);
      const res = validateAndCompleteNode({
        instance: savedInst,
        templateVersion,
        nodeInstanceId: nodeInstance.id,
        subtasks,
        actor: currentUser,
        fieldDefs,
      });
      if (!res.ok) {
        showToast('error', res.errors.map((e) => e.message).join('；'));
        return;
      }
      const autoRes = evaluateAutoCompleteNodes(res.updatedInstance, templateVersion, subtasks, {
        actor: currentUser,
        fieldDefs,
      });
      const summary = res.completedNow
        ? `完成节点 ${nodeDef.nodeCode}「${nodeDef.name}」`
        : `会签确认 ${nodeDef.nodeCode}「${nodeDef.name}」（${res.confirmedCount}/${res.requiredConfirmCount}）`;
      await repo.saveInstance(autoRes.updatedInstance, currentUser.id, summary);

      // T1.6：完成节点解锁下游时，向被解锁节点的责任人推送站内通知
      if (res.completedNow && res.unlockedNodeDefIds.length > 0) {
        const nowIso = new Date().toISOString();
        for (const unlockedDefId of res.unlockedNodeDefIds) {
          const unlockedDef = templateVersion.nodes.find((n) => n.id === unlockedDefId);
          const unlockedNi = autoRes.updatedInstance.nodeInstances.find(
            (ni) => ni.nodeDefId === unlockedDefId,
          );
          const recipients = new Set<string>(
            unlockedNi?.assigneeIds.length
              ? unlockedNi.assigneeIds
              : instance.ownerIds,
          );
          for (const recipientId of recipients) {
            await repo.addNotification({
              id: `ntf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
              spaceId: instance.spaceId,
              recipientId,
              kind: 'unlocked',
              title: `${instance.code} 解锁待办：${unlockedDef?.nodeCode ?? ''} ${unlockedDef?.name ?? '下游节点'}`.trim(),
              body: `${currentUser.displayName} 已完成前置节点「${nodeDef.name}」，请及时处理下游任务。`,
              instanceId: instance.id,
              nodeInstanceId: unlockedNi?.id,
              read: false,
              createdAt: nowIso,
            });
          }
        }
      }

      showToast(
        'success',
        res.completedNow
          ? `节点已完成${
              res.unlockedNodeDefIds.length > 0
                ? `，已解锁 ${res.unlockedNodeDefIds.length} 个下游节点`
                : ''
            }`
          : `已记录会签确认（${res.confirmedCount}/${res.requiredConfirmCount}），待其余责任人确认`,
      );
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async (force = false) => {
    if (!nodeInstance || !currentUser || isGlobalReadOnly) return;
    setBusy(true);
    try {
      const res = rollbackNode({
        instance,
        templateVersion,
        nodeInstanceId: nodeInstance.id,
        actor: currentUser,
        force,
        cascade: true,
      });
      if (!res.ok) {
        showToast('error', res.error ?? '回滚失败');
        return;
      }
      await repo.saveInstance(
        res.updatedInstance,
        currentUser.id,
        `${force ? '管理员强制' : ''}回滚节点 ${nodeDef.nodeCode}「${nodeDef.name}」（级联重置 ${res.resetDownstreamNodeDefIds.length} 个下游节点）`,
      );
      showToast('success', `已回滚，级联重置 ${res.resetDownstreamNodeDefIds.length} 个下游节点`);
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const handleGatePass = async () => {
    if (!nodeInstance || !currentUser || isGlobalReadOnly) return;
    setBusy(true);
    try {
      const keys = boundFieldRefs.map((r) => r.fieldKey);
      const savedInst = applyDraftFieldsToInstance(instance, keys);
      const res = evaluateGateDecision({
        instance: savedInst,
        templateVersion,
        nodeInstanceId: nodeInstance.id,
        decision: 'passed',
        actor: currentUser,
        comment: rejectComment.trim() || undefined,
        subtasks,
        fieldDefs,
      });
      if (!res.ok) {
        showToast('error', res.error ?? '阶段门签认失败');
        return;
      }
      const autoRes = evaluateAutoCompleteNodes(res.updatedInstance, templateVersion, subtasks, {
        actor: currentUser,
        fieldDefs,
      });
      const summary =
        res.gateDecision === 'passed'
          ? `阶段门 ${nodeDef.nodeCode}「${nodeDef.name}」签认通过放行`
          : `阶段门 ${nodeDef.nodeCode}「${nodeDef.name}」会签确认（${res.confirmedCount}/${res.requiredConfirmCount}）`;
      await repo.saveInstance(autoRes.updatedInstance, currentUser.id, summary);
      showToast(
        'success',
        res.gateDecision === 'passed'
          ? `已过门放行${
              nodeDef.gatePolicy?.freezeReviewedFieldsOnPass ? '，并自动锁定评审交付物字段' : ''
            }`
          : `会签已记录（${res.confirmedCount}/${res.requiredConfirmCount}），待其余评审人签认`,
      );
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const handleGateReject = async () => {
    if (!nodeInstance || !currentUser || isGlobalReadOnly) return;
    if (!rejectComment.trim()) {
      showToast('error', '未通过退回整改时，必须填写驳回意见或整改要求。');
      return;
    }
    setBusy(true);
    try {
      const res = evaluateGateDecision({
        instance,
        templateVersion,
        nodeInstanceId: nodeInstance.id,
        decision: 'rejected',
        actor: currentUser,
        comment: rejectComment.trim(),
        subtasks,
        fieldDefs,
      });
      if (!res.ok) {
        showToast('error', res.error ?? '驳回失败');
        return;
      }
      const targetDef = res.returnedToNodeDefId
        ? templateVersion.nodes.find((n) => n.id === res.returnedToNodeDefId)
        : undefined;
      await repo.saveInstance(
        res.updatedInstance,
        currentUser.id,
        `阶段门 ${nodeDef.nodeCode}「${nodeDef.name}」未通过退回整改：${rejectComment.trim()}`,
      );
      setRejectOpen(false);
      setRejectComment('');
      showToast(
        'warning',
        targetDef
          ? `已退回至 ${targetDef.nodeCode}「${targetDef.name}」，下游已保持锁定阻断`
          : '已驳回并阻断下游，待当前节点整改',
      );
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePrune = async () => {
    if (!nodeInstance || !currentUser || isGlobalReadOnly) return;
    setBusy(true);
    try {
      const nextState = isPruned ? 'active' : 'deleted_by_user';
      const nowIso = new Date().toISOString();
      const candidateInst: WorkItemInstance = {
        ...instance,
        nodeInstances: instance.nodeInstances.map((ni) =>
          ni.id === nodeInstance.id
            ? { ...ni, activationState: nextState, updatedAt: nowIso }
            : ni,
        ),
        updatedBy: currentUser.id,
        updatedAt: nowIso,
      };
      const reconciled = reconcileNodeFlowStates(candidateInst, templateVersion);
      if (!reconciled.ok) {
        showToast('warning', '下游节点已完成，请先回滚后再重新激活前置节点');
        return;
      }
      const autoRes = evaluateAutoCompleteNodes(
        reconciled.updatedInstance,
        templateVersion,
        subtasks,
        {
          actor: currentUser,
          fieldDefs,
        },
      );
      await repo.saveInstance(
        autoRes.updatedInstance,
        currentUser.id,
        `${isPruned ? '恢复' : '手动裁剪'}节点 ${nodeDef.nodeCode}「${nodeDef.name}」`,
      );
      showToast(
        'success',
        isPruned
          ? '已恢复该节点'
          : `已裁剪该节点（不再阻塞下游${
              reconciled.activatedNodeDefIds.length > 0
                ? `，已解锁 ${reconciled.activatedNodeDefIds.length} 个下游节点`
                : ''
            }）`,
      );
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const done = nodeInstance ? isNodeDone(nodeInstance) : false;
  const inProgress = Boolean(
    nodeInstance &&
      nodeInstance.activationState === 'active' &&
      nodeInstance.runStatus === 'in_progress',
  );
  const canPrune = !done && (nodeDef.allowDelete || Boolean(currentUser?.isSpaceAdmin));
  const showManualCompleteBtn =
    !isGlobalReadOnly &&
    Boolean(nodeInstance) &&
    !isGate &&
    inProgress &&
    !isPruned &&
    nodeDef.completeMode !== 'auto';

  const overdueNow =
    Boolean(nodeInstance?.plannedEnd) &&
    nodeInstance!.plannedEnd!.slice(0, 10) < new Date().toISOString().slice(0, 10);

  const progressPct = useMemo(() => {
    if (done) return 100;
    if (activeNodeSubtasks.length > 0) {
      return Math.round((doneSubtasksCount / activeNodeSubtasks.length) * 100);
    }
    return inProgress ? 50 : 0;
  }, [done, activeNodeSubtasks.length, doneSubtasksCount, inProgress]);

  const plannedDurationDays = useMemo(() => {
    if (totalEstimateDays !== undefined) return totalEstimateDays;
    const d = daysBetween(nodeInstance?.plannedStart, nodeInstance?.plannedEnd);
    return d !== undefined ? Math.max(1, d) : undefined;
  }, [totalEstimateDays, nodeInstance?.plannedStart, nodeInstance?.plannedEnd]);

  const actualDurationDays = useMemo(() => {
    if (!nodeInstance?.actualStartAt) return undefined;
    const endIso = nodeInstance.actualEndAt ?? (inProgress ? new Date().toISOString() : undefined);
    if (!endIso) return undefined;
    const d = daysBetween(nodeInstance.actualStartAt, endIso);
    return d !== undefined ? Math.max(1, d) : undefined;
  }, [nodeInstance?.actualStartAt, nodeInstance?.actualEndAt, inProgress]);

  const efficiencyDelta = useMemo(() => {
    if (plannedDurationDays === undefined || actualDurationDays === undefined) return undefined;
    return actualDurationDays - plannedDurationDays;
  }, [plannedDurationDays, actualDurationDays]);

  const upstreamDelayDays = useMemo(() => {
    if (!nodeInstance?.plannedEnd) return 0;
    const today = new Date().toISOString().slice(0, 10);
    const refEnd = nodeInstance.actualEndAt?.slice(0, 10) ?? today;
    const d = daysBetween(nodeInstance.plannedEnd, refEnd);
    if (refEnd <= nodeInstance.plannedEnd.slice(0, 10)) return 0;
    return d ?? 0;
  }, [nodeInstance?.plannedEnd, nodeInstance?.actualEndAt]);

  const primaryAssigneeId = nodeInstance?.assigneeIds[0];
  const primaryAssigneeName = primaryAssigneeId ? userName(primaryAssigneeId) : '';
  const extraAssigneeCount = Math.max(0, (nodeInstance?.assigneeIds.length ?? 0) - 1);
  const scheduleLabel =
    nodeInstance?.plannedStart || nodeInstance?.plannedEnd
      ? `${mmdd(nodeInstance.plannedStart) || '-'} ~ ${mmdd(nodeInstance.plannedEnd) || '-'}`
      : '未排期';

  return (
    <section
      ref={cardRef}
      className="rounded-[10px] border border-border-card bg-surface overflow-hidden"
    >
      {/* 顶部双行头 */}
      <div className="bg-surface border-b border-border">
        {/* 第 1 行：[状态点] 节点名 [进行中 Tag] [延期 Tag]  |  [裁剪] [折叠] [完成节点 solid #3250EB] */}
        <div className="px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={onToggleCollapse}
              className="inline-flex items-center gap-2 text-left min-w-0 hover:text-primary transition-colors"
              title={collapsed ? '展开节点详情' : '折叠节点详情'}
            >
              {collapsed ? (
                <ChevronRight className="w-4 h-4 text-ink-2 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-ink-2 shrink-0" />
              )}
              {done ? (
                <span className="w-4 h-4 rounded-full bg-[#3BB346] text-white inline-flex items-center justify-center shrink-0">
                  <Check className="w-2.5 h-2.5" strokeWidth={3} />
                </span>
              ) : inProgress ? (
                <span
                  className={cn(
                    'w-4 h-4 rounded-full text-white inline-flex items-center justify-center shrink-0',
                    overdueNow ? 'bg-[#F93920]' : 'bg-[#F2B705]',
                  )}
                >
                  {overdueNow ? <AlertCircle className="w-2.5 h-2.5" /> : <Clock className="w-2.5 h-2.5" />}
                </span>
              ) : (
                <span className="w-2.5 h-2.5 rounded-full bg-[#8F959E] shrink-0 mx-0.5" />
              )}
              <span className="text-[16px] font-semibold leading-6 text-ink-0 truncate">
                {nodeDef.name}
              </span>
            </button>

            <Badge tone="neutral" className="shrink-0">{nodeDef.nodeCode}</Badge>
            {isGate && <Badge tone="amber" className="shrink-0">阶段门</Badge>}
            {stage && <span className="text-xs text-ink-2 hidden xl:inline shrink-0">{stage.code}</span>}

            {isPruned && <Badge tone="neutral" className="shrink-0">已裁剪</Badge>}
            {done && (
              <Badge tone={nodeInstance?.runStatus === 'overdue_completed' ? 'red' : 'green'} className="shrink-0">
                <CheckCircle2 className="w-3 h-3" />
                {nodeInstance?.runStatus === 'overdue_completed' ? '超期完成' : isGate ? '已过门' : '已完成'}
              </Badge>
            )}
            {!done && inProgress && !isPruned && (
              <Badge tone="amber" className="shrink-0">{isGate ? '待过门' : '进行中'}</Badge>
            )}
            {!done && inProgress && overdueNow && !isPruned && (
              <Badge tone="red" className="shrink-0">延期</Badge>
            )}
            {!done && !inProgress && !isPruned && <Badge tone="neutral" className="shrink-0">未开始</Badge>}
          </div>

          {/* 右侧主动作区 */}
          <div className="flex items-center gap-1.5 shrink-0">
            {!isGlobalReadOnly && canPrune && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2.5 text-xs whitespace-nowrap"
                disabled={busy}
                onClick={() => void handleTogglePrune()}
                title={isPruned ? '恢复该节点' : '裁剪该节点'}
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>{isPruned ? '恢复' : '裁剪'}</span>
              </Button>
            )}

            <Button
              variant="ghost"
              size="sm"
              className="h-8 px-2.5 text-xs whitespace-nowrap"
              onClick={onToggleCollapse}
            >
              {collapsed ? '展开' : '折叠'}
            </Button>

            {done && !isGlobalReadOnly && nodeInstance && (
              <Button
                variant="secondary"
                size="sm"
                className="h-8 px-3 text-xs whitespace-nowrap"
                disabled={busy}
                onClick={() =>
                  void handleRollback(
                    Boolean(nodeInstance.autoCompleted || nodeDef.completeMode === 'auto'),
                  )
                }
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>
                  {nodeInstance.autoCompleted || nodeDef.completeMode === 'auto'
                    ? '强制回滚'
                    : '回滚'}
                </span>
              </Button>
            )}

            {!isGlobalReadOnly && isGate && inProgress && !isPruned && (
              <>
                <Button
                  variant="danger-soft"
                  size="sm"
                  className="h-8 px-3 text-xs whitespace-nowrap"
                  disabled={busy}
                  onClick={() => setRejectOpen(true)}
                >
                  未通过退回
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  className="h-8 px-3 text-xs whitespace-nowrap"
                  disabled={busy}
                  onClick={() => void handleGatePass()}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>签认通过</span>
                </Button>
              </>
            )}

            {showManualCompleteBtn && (
              <Button
                variant="primary"
                size="sm"
                className="h-8 px-3 text-xs whitespace-nowrap"
                disabled={busy}
                onClick={() => void handleCompleteNode()}
              >
                <Check className="w-3.5 h-3.5" />
                <span>完成节点</span>
              </Button>
            )}
          </div>
        </div>

        {/* 第 2 行：4 列等宽元信息条（#F8F9FA 底，padding 10px 16px） */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-4 py-[10px] border-t border-border bg-[var(--nf-surface-subtle)]">
          {/* 负责人 */}
          <div className="min-w-0 space-y-1">
            <div className="text-[11px] leading-4 text-ink-2">负责人</div>
            <div className="flex items-center gap-1.5 min-w-0">
              {primaryAssigneeName ? (
                <>
                  <span
                    className="w-5 h-5 rounded-full text-white text-[10px] font-medium inline-flex items-center justify-center shrink-0"
                    style={{ backgroundColor: getDetailAvatarBg(primaryAssigneeName) }}
                  >
                    {primaryAssigneeName.slice(0, 1)}
                  </span>
                  <span className="text-sm font-medium text-ink-0 truncate">
                    {primaryAssigneeName}
                    {extraAssigneeCount > 0 ? ` +${extraAssigneeCount}` : ''}
                  </span>
                </>
              ) : (
                <span className="text-sm text-ink-2">未指派</span>
              )}
            </div>
          </div>

          {/* 总估分 */}
          <div className="min-w-0 space-y-1">
            <div className="text-[11px] leading-4 text-ink-2">总估分</div>
            <div className="text-sm font-medium text-ink-0 tabular-nums">
              {totalEstimateDays !== undefined ? `${totalEstimateDays} 人天` : '-'}
              {nodeDef.completeMode === 'multi_confirm' && (
                <span className="ml-2 text-xs font-normal text-ink-2">
                  会签 {nodeInstance?.confirmedByIds.length ?? 0}/
                  {Math.max(1, nodeInstance?.assigneeIds.length ?? 1)}
                </span>
              )}
            </div>
          </div>

          {/* 总排期 */}
          <div className="min-w-0 space-y-1">
            <div className="text-[11px] leading-4 text-ink-2">总排期</div>
            <div className="text-sm font-medium text-ink-0 tabular-nums truncate">
              {scheduleLabel}
            </div>
          </div>

          {/* 进度 */}
          <div className="min-w-0 space-y-1">
            <div className="text-[11px] leading-4 text-ink-2 flex items-center justify-between gap-2">
              <span>进度</span>
              {nodeDef.completeMode === 'auto' && <Badge tone="blue">自动完成</Badge>}
            </div>
            <div className="flex items-center gap-2">
              <div className="flex-1 h-2 rounded-full bg-black/[0.06] overflow-hidden max-w-[140px]">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${progressPct}%`,
                    backgroundColor: overdueNow && !done ? '#F93920' : '#3BB346',
                  }}
                />
              </div>
              <span className="text-xs font-medium text-ink-0 tabular-nums shrink-0">
                {progressPct}%
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 展开主体（去除多层嵌套边框，靠留白 16-20px 与发丝分割线分层） */}
      {!collapsed && (
        <div className="p-5 space-y-5">
          {isGlobalReadOnly && (
            <Alert tone="info" className="py-2">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                {instance.lifecycleState === 'frozen'
                  ? '当前工作项已冻结，表单与操作处于只读状态。'
                  : instance.lifecycleState === 'terminated'
                  ? '当前工作项已终止，如需操作请先在顶栏恢复。'
                  : '当前节点已冻结，处于只读状态。'}
              </span>
            </Alert>
          )}

          {feedback && (
            <Alert tone={feedback.tone}>
              <div className="flex items-start justify-between gap-2">
                <span>{feedback.text}</span>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  className="opacity-70 hover:opacity-100 shrink-0"
                  aria-label="关闭提示"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </Alert>
          )}

          {/* ⓪ 节点指标与排期（紧凑 4 列左对齐键值，无多余外边框与 500px 横向空洞） */}
          <div className="space-y-2.5 pb-4 border-b border-border">
            <button
              type="button"
              onClick={() => setMetricsOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-0 hover:text-primary"
            >
              {metricsOpen ? (
                <ChevronDown className="w-4 h-4 text-ink-2" />
              ) : (
                <ChevronRight className="w-4 h-4 text-ink-2" />
              )}
              <span>节点指标与排期</span>
            </button>
            {metricsOpen && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-3 pt-1 pl-5 text-xs">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-ink-2">计划消耗时长</div>
                  <div className="text-sm text-ink-0 font-medium tabular-nums">
                    {plannedDurationDays !== undefined ? `${plannedDurationDays} 天` : '暂无'}
                  </div>
                </div>
                <div className="space-y-0.5 min-w-0">
                  <div className="text-ink-2">实际消耗时长</div>
                  <div className="text-sm text-ink-0 font-medium tabular-nums">
                    {actualDurationDays !== undefined ? `${actualDurationDays} 天` : '暂无'}
                  </div>
                </div>
                <div className="space-y-0.5 min-w-0">
                  <div className="text-ink-2">自身效率偏差</div>
                  <div
                    className={cn(
                      'text-sm font-medium tabular-nums',
                      efficiencyDelta !== undefined && efficiencyDelta > 0
                        ? 'text-[#D52515]'
                        : efficiencyDelta !== undefined && efficiencyDelta < 0
                        ? 'text-[#25772F]'
                        : 'text-ink-2',
                    )}
                  >
                    {efficiencyDelta !== undefined
                      ? efficiencyDelta > 0
                        ? `+${efficiencyDelta} 天`
                        : `${efficiencyDelta} 天`
                      : '暂无'}
                  </div>
                </div>
                <div className="space-y-0.5 min-w-0">
                  <div className="text-ink-2">前序传导延迟</div>
                  <div
                    className={cn(
                      'text-sm font-medium tabular-nums',
                      upstreamDelayDays > 0 ? 'text-[#D52515]' : 'text-ink-0',
                    )}
                  >
                    {upstreamDelayDays > 0 ? `${upstreamDelayDays} 天` : '0 天'}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* ① 表单与前置交付物（可折叠） */}
          <NodeDeliverableSection
            instance={instance}
            templateVersion={templateVersion}
            nodeDef={nodeDef}
            nodeInstance={nodeInstance}
            fieldDefs={fieldDefs}
            allInstances={allInstances}
            users={users}
            boundFieldRefs={boundFieldRefs}
            draftFields={draftFields}
            onDraftFieldChange={(fieldKey, val) =>
              setDraftFields((prev) => ({ ...prev, [fieldKey]: val }))
            }
            isGate={isGate}
            isGlobalReadOnly={isGlobalReadOnly}
            busy={busy}
            rejectOpen={rejectOpen}
            rejectComment={rejectComment}
            onRejectCommentChange={setRejectComment}
            onCancelReject={() => {
              setRejectOpen(false);
              setRejectComment('');
            }}
            onConfirmReject={() => void handleGateReject()}
            onSaveFields={() => void handleSaveFields()}
            onJumpToNode={onJumpToNode}
            userName={userName}
          />

          {/* ② 全部任务（轻量子任务清单，可折叠） */}
          <NodeSubtaskSection
            instance={instance}
            templateVersion={templateVersion}
            nodeDefId={nodeDef.id}
            nodeInstance={nodeInstance}
            fieldDefs={fieldDefs}
            allSubtasks={subtasks}
            nodeSubtasks={nodeSubtasks}
            activeNodeSubtasksCount={activeNodeSubtasks.length}
            doneSubtasksCount={doneSubtasksCount}
            users={users}
            currentUser={currentUser}
            repo={repo}
            isGlobalReadOnly={isGlobalReadOnly}
            isNarrow={isNarrow}
            busy={busy}
            onBusyChange={setBusy}
            onUpdated={onUpdated}
            userName={userName}
          />

          {/* ③ 节点说明与上下游跳转胶囊（可折叠） */}
          <NodeSpecSection
            nodeDef={nodeDef}
            templateVersion={templateVersion}
            relations={relations}
            onJumpToNode={onJumpToNode}
          />
        </div>
      )}
    </section>
  );
}
