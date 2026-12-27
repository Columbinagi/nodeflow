import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Clock, Scissors, Send } from 'lucide-react';
import {
  evaluateAutoCompleteNodes,
  evaluateNodeVisibility,
  reconcileNodeFlowStates,
  type AuditLog,
  type Comment,
  type ConditionExpr,
  type EdgeDef,
  type FieldDef,
  type SubtaskInstance,
  type TemplateVersion,
  type WorkItemInstance,
} from '@nodeflow/domain';
import { useApp } from '../../context/AppContext';
import { NodeFlowCanvas } from './NodeFlowCanvas';
import { InlineNodeDetailCard } from './InlineNodeDetailCard';
import { StateTransitionDialog } from './StateTransitionDialog';
import { InstanceDetailHeader } from './InstanceDetailHeader';
import {
  InstanceDetailTabs,
  getDetailAvatarBg,
  type BusinessTab,
} from './InstanceDetailTabs';
import type { HighlightScope } from './graphTraversal';
import { Badge, Button, Card, Dialog, Switch, Textarea, useToast } from '../ui';
import { cn } from '../../lib/utils';

export type DetailOpenMode = 'fullscreen' | 'drawer';

const DETAIL_MODE_STORAGE_KEY = 'nf_detail_open_mode';

export function getDetailOpenMode(): DetailOpenMode {
  if (typeof window === 'undefined') return 'fullscreen';
  try {
    const val = window.localStorage.getItem(DETAIL_MODE_STORAGE_KEY);
    return val === 'drawer' ? 'drawer' : 'fullscreen';
  } catch {
    return 'fullscreen';
  }
}

export function setDetailOpenMode(mode: DetailOpenMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DETAIL_MODE_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export interface InstanceDetailViewProps {
  instanceId: string;
  layoutMode: DetailOpenMode;
  initialNodeId?: string;
  onToggleLayoutMode?: () => void;
  onClose?: () => void;
}

function collectExprKeys(expr: ConditionExpr, out: Set<string>): void {
  if (expr.kind === 'rule') {
    if (expr.fieldKey) out.add(expr.fieldKey);
    return;
  }
  for (const child of expr.children) collectExprKeys(child, out);
}

function collectVisibleWhenFieldKeys(tv: TemplateVersion): string[] {
  const keys = new Set<string>();
  for (const node of tv.nodes) {
    if (node.visibilityRule?.conditionExpr) collectExprKeys(node.visibilityRule.conditionExpr, keys);
  }
  return [...keys];
}

/**
 * 可复用工作项详情主组件：同时支持全屏路由页与右侧半屏抽屉 (~50vw)
 * - 节点流：顶部标题行 → 流程控制条 → 横向节点流程带 → 内联选中节点详情卡 → 底部业务 Tab
 * - 状态流：顶部标题行 → 状态流转条（弹 StateTransitionDialog）→ 底部业务 Tab
 */
export function InstanceDetailView({
  instanceId,
  layoutMode,
  initialNodeId,
  onToggleLayoutMode,
  onClose,
}: InstanceDetailViewProps) {
  const navigate = useNavigate();
  const toast = useToast();
  const { repo, users, currentUser, dataVersion, refreshWorkspace } = useApp();

  const [instance, setInstance] = useState<WorkItemInstance | null>(null);
  const [templateVersion, setTemplateVersion] = useState<TemplateVersion | null>(null);
  const [fieldDefs, setFieldDefs] = useState<FieldDef[]>([]);
  const [subtasks, setSubtasks] = useState<SubtaskInstance[]>([]);
  const [allInstances, setAllInstances] = useState<WorkItemInstance[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const [selectedNodeId, setSelectedNodeId] = useState<string | undefined>(initialNodeId);
  const [stripCollapsed, setStripCollapsed] = useState(false);
  const [nodeCardCollapsed, setNodeCardCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<BusinessTab>('fields');

  // 弹窗状态
  const [fullCanvasOpen, setFullCanvasOpen] = useState(false);
  const [fullCanvasScope, setFullCanvasScope] = useState<HighlightScope>('both');
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [lifecycleModal, setLifecycleModal] = useState<'terminate' | 'restore' | null>(null);
  const [lifecycleReason, setLifecycleReason] = useState('');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [restoreNodesOpen, setRestoreNodesOpen] = useState(false);
  const [fsmEdge, setFsmEdge] = useState<EdgeDef | null>(null);

  // 顶栏状态
  const [editingTitle, setEditingTitle] = useState('');
  const [shareCopied, setShareCopied] = useState(false);
  const [titleSaved, setTitleSaved] = useState(false);

  // 基本信息草稿
  const [baseFieldsDraft, setBaseFieldsDraft] = useState<Record<string, unknown>>({});
  const [baseFieldNotice, setBaseFieldNotice] = useState<string | null>(null);

  // 评论草稿与粘性输入框
  const [newComment, setNewComment] = useState('');
  const commentTextareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = commentTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(140, Math.max(36, el.scrollHeight))}px`;
  }, [newComment]);

  const loadData = useCallback(async () => {
    const inst = await repo.getInstance(instanceId);
    if (!inst) {
      setInstance(null);
      return;
    }
    const [tv, fds, subs, spaceInsts, cmts, logs] = await Promise.all([
      repo.getTemplateVersion(inst.templateVersionId),
      repo.listFields(inst.typeId),
      repo.listSubtasks(inst.id),
      repo.listInstances(inst.spaceId),
      repo.listComments(inst.id),
      repo.listAuditLogs(inst.spaceId, inst.id),
    ]);
    setInstance(inst);
    setEditingTitle(inst.title);
    setBaseFieldsDraft({ ...inst.fields });
    setTemplateVersion(tv ?? null);
    setFieldDefs(fds);
    setSubtasks(subs);
    setAllInstances(spaceInsts);
    setComments(cmts);
    setAuditLogs(logs);
  }, [repo, instanceId]);

  useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  // 快捷键 Cmd/Ctrl + Shift + S 切换全屏 / 半屏
  useEffect(() => {
    if (!onToggleLayoutMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        const nextMode: DetailOpenMode = layoutMode === 'fullscreen' ? 'drawer' : 'fullscreen';
        setDetailOpenMode(nextMode);
        onToggleLayoutMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [layoutMode, onToggleLayoutMode]);

  const isNodeFlow = Boolean(instance && instance.nodeInstances.length > 0);

  // 初始化选中节点（优先 initialNodeId，其次本人负责的进行中节点，其次最左进行中节点，其次首个节点）
  useEffect(() => {
    if (!instance || !templateVersion || !isNodeFlow) return;
    if (initialNodeId && templateVersion.nodes.some((n) => n.id === initialNodeId)) {
      setSelectedNodeId(initialNodeId);
      return;
    }
    if (selectedNodeId && templateVersion.nodes.some((n) => n.id === selectedNodeId)) {
      return;
    }
    const sorted = [...templateVersion.nodes].sort(
      (a, b) => a.sortOrder - b.sortOrder || a.columnIndex - b.columnIndex,
    );
    const inProgressDefs = sorted.filter((def) => {
      const ni = instance.nodeInstances.find((x) => x.nodeDefId === def.id);
      return ni?.activationState === 'active' && ni.runStatus === 'in_progress';
    });
    const mine = currentUser
      ? inProgressDefs.find((def) => {
          const ni = instance.nodeInstances.find((x) => x.nodeDefId === def.id);
          return ni?.assigneeIds.includes(currentUser.id);
        })
      : undefined;
    setSelectedNodeId(mine?.id ?? inProgressDefs[0]?.id ?? sorted[0]?.id);
  }, [instance?.id, templateVersion?.id, initialNodeId]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedNodeDef = useMemo(() => {
    if (!selectedNodeId || !templateVersion) return undefined;
    return templateVersion.nodes.find((n) => n.id === selectedNodeId);
  }, [selectedNodeId, templateVersion]);

  const userName = (uid: string) =>
    users.find((u) => u.id === uid)?.displayName ?? uid;

  const isFrozen = instance?.lifecycleState === 'frozen';
  const isTerminated = instance?.lifecycleState === 'terminated';
  const isWatching = Boolean(currentUser && instance?.watchers.includes(currentUser.id));

  const priorityTag = useMemo(() => {
    if (!instance?.priority) return null;
    const pField = fieldDefs.find((f) => f.fieldKey === 'priority');
    const opt = pField?.options.find((o) => o.optionId === instance.priority);
    const label = opt?.label ?? instance.priority;
    const lower = label.toLowerCase();
    const tone: 'red' | 'amber' | 'blue' | 'neutral' =
      lower.includes('p0') || lower.includes('紧急')
        ? 'red'
        : lower.includes('p1') || lower.includes('高')
        ? 'amber'
        : lower.includes('p2')
        ? 'blue'
        : 'neutral';
    return { label, tone };
  }, [instance?.priority, fieldDefs]);

  const deletedNodes = useMemo(() => {
    if (!instance || !templateVersion) return [];
    return instance.nodeInstances
      .filter((ni) => ni.activationState === 'deleted_by_user')
      .map((ni) => ({
        ni,
        def: templateVersion.nodes.find((n) => n.id === ni.nodeDefId),
      }))
      .filter((item): item is { ni: typeof item.ni; def: NonNullable<typeof item.def> } =>
        Boolean(item.def),
      );
  }, [instance, templateVersion]);

  const controlSwitchFields = useMemo(() => {
    if (!templateVersion) return [];
    const keys = collectVisibleWhenFieldKeys(templateVersion);
    return fieldDefs.filter((f) => f.dataType === 'boolean' && keys.includes(f.fieldKey));
  }, [templateVersion, fieldDefs]);

  const flowRoleChips = useMemo(() => {
    if (!instance || !isNodeFlow) return [];
    const uidSet = new Set<string>();
    for (const id of instance.ownerIds) uidSet.add(id);
    for (const ni of instance.nodeInstances) {
      if (ni.activationState !== 'active') continue;
      for (const id of ni.assigneeIds) uidSet.add(id);
    }
    return [...uidSet].slice(0, 6);
  }, [instance, isNodeFlow]);

  const fsmOutgoingEdges = useMemo(() => {
    if (!instance || !templateVersion || isNodeFlow) return [];
    return templateVersion.edges
      .filter(
        (e) =>
          e.edgeKind === 'state_transition' &&
          e.sourceNodeId === instance.currentStateId,
      )
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [instance, templateVersion, isNodeFlow]);

  const handleSaveTitle = async () => {
    if (!instance || !currentUser || !editingTitle.trim() || isFrozen || isTerminated) return;
    if (editingTitle.trim() === instance.title) return;
    const updated: WorkItemInstance = {
      ...instance,
      title: editingTitle.trim(),
      updatedBy: currentUser.id,
      updatedAt: new Date().toISOString(),
    };
    await repo.saveInstance(updated, currentUser.id, `更新实例标题为「${updated.title}」`);
    setTitleSaved(true);
    setTimeout(() => setTitleSaved(false), 1600);
    await refreshWorkspace();
  };

  const handleToggleWatch = async () => {
    if (!instance || !currentUser) return;
    const nextWatchers = isWatching
      ? instance.watchers.filter((w) => w !== currentUser.id)
      : [...instance.watchers, currentUser.id];
    const updated: WorkItemInstance = {
      ...instance,
      watchers: nextWatchers,
      updatedBy: currentUser.id,
      updatedAt: new Date().toISOString(),
    };
    await repo.saveInstance(
      updated,
      currentUser.id,
      `${isWatching ? '取消关注' : '关注'}实例 ${instance.code}`,
    );
    await refreshWorkspace();
  };

  const handleShare = async () => {
    if (!instance) return;
    const url = `${window.location.origin}/instances/${instance.id}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // clipboard API may be unavailable in non-HTTPS contexts
    }
    setShareCopied(true);
    toast.success('已复制分享链接');
    setTimeout(() => setShareCopied(false), 1800);
  };

  const handleToggleFreeze = async () => {
    if (!instance || !currentUser || isTerminated) return;
    setMoreMenuOpen(false);
    const nextState = isFrozen ? 'active' : 'frozen';
    const updated: WorkItemInstance = {
      ...instance,
      lifecycleState: nextState,
      updatedBy: currentUser.id,
      updatedAt: new Date().toISOString(),
    };
    await repo.saveInstance(
      updated,
      currentUser.id,
      `${nextState === 'frozen' ? '冻结' : '解冻'}实例 ${instance.code}`,
    );
    await refreshWorkspace();
  };

  const handleConfirmLifecycle = async () => {
    if (!instance || !currentUser || !lifecycleModal) return;
    const reason = lifecycleReason.trim();
    if (lifecycleModal === 'terminate' && !reason) return;
    const updated: WorkItemInstance = {
      ...instance,
      lifecycleState: lifecycleModal === 'terminate' ? 'terminated' : 'active',
      terminationReason: lifecycleModal === 'terminate' ? reason : undefined,
      updatedBy: currentUser.id,
      updatedAt: new Date().toISOString(),
    };
    await repo.saveInstance(
      updated,
      currentUser.id,
      lifecycleModal === 'terminate'
        ? `终止实例 ${instance.code}：${reason}`
        : `恢复实例 ${instance.code}${reason ? `：${reason}` : ''}`,
    );
    setLifecycleModal(null);
    setLifecycleReason('');
    await refreshWorkspace();
  };

  const handleConfirmDelete = async () => {
    if (!instance || !currentUser) return;
    await repo.softDeleteInstance(instance.id, currentUser.id);
    setDeleteConfirmOpen(false);
    await refreshWorkspace();
    if (onClose) {
      onClose();
    } else {
      navigate(`/spaces/${instance.spaceId}/types/${instance.typeId}`);
    }
  };

  const applyAndSaveFields = async (nextFieldsPatch: Record<string, unknown>, reason: string) => {
    if (!instance || !templateVersion || !currentUser || isFrozen || isTerminated) return;
    const nowIso = new Date().toISOString();
    const mergedFields = { ...instance.fields };
    for (const [fk, val] of Object.entries(nextFieldsPatch)) {
      if (instance.lockedFieldKeys.includes(fk)) continue;
      mergedFields[fk] = val;
    }

    let nextInst: WorkItemInstance = {
      ...instance,
      fields: mergedFields,
      updatedBy: currentUser.id,
      updatedAt: nowIso,
    };

    if (nextInst.nodeInstances.length > 0) {
      const evalValues: Record<string, unknown> = {
        id: nextInst.id,
        code: nextInst.code,
        title: nextInst.title,
        status: nextInst.status,
        priority: nextInst.priority,
        ...mergedFields,
      };
      const visibilityChanges: string[] = [];
      const nextNodes = nextInst.nodeInstances.map((ni) => {
        if (ni.activationState === 'deleted_by_user') return ni;
        const def = templateVersion.nodes.find((d) => d.id === ni.nodeDefId);
        if (!def) return ni;
        const visible = evaluateNodeVisibility(def, evalValues, []);
        const targetActivation = visible ? 'active' : 'inactive_by_condition';
        if (ni.activationState !== targetActivation) {
          visibilityChanges.push(`${def.nodeCode}${visible ? '已激活' : '已按条件隐藏'}`);
          return { ...ni, activationState: targetActivation as 'active' | 'inactive_by_condition', updatedAt: nowIso };
        }
        return ni;
      });
      const reconciled = reconcileNodeFlowStates(
        { ...nextInst, nodeInstances: nextNodes },
        templateVersion,
      );
      if (!reconciled.ok) {
        toast.warning('下游节点已完成，请先回滚后再重新激活前置节点');
        return;
      }
      nextInst = reconciled.updatedInstance;
      const autoRes = evaluateAutoCompleteNodes(nextInst, templateVersion, subtasks, {
        actor: currentUser,
        fieldDefs,
      });
      nextInst = autoRes.updatedInstance;

      const autoTip =
        autoRes.autoCompletedNodeDefIds.length > 0
          ? `；触发自动完成 ${autoRes.autoCompletedNodeDefIds.length} 个节点`
          : '';
      const visTip =
        visibilityChanges.length > 0 ? `；条件显隐变更：${visibilityChanges.join('、')}` : '';

      await repo.saveInstance(nextInst, currentUser.id, `${reason}${visTip}${autoTip}`);
      setBaseFieldNotice(`已保存${visTip}${autoTip}`);
    } else {
      await repo.saveInstance(nextInst, currentUser.id, reason);
      setBaseFieldNotice('基本信息已保存');
    }

    await refreshWorkspace();
  };

  const handleRestoreDeletedNode = async (nodeInstId: string) => {
    if (!instance || !templateVersion || !currentUser) return;
    const target = instance.nodeInstances.find((n) => n.id === nodeInstId);
    const def = target ? templateVersion.nodes.find((d) => d.id === target.nodeDefId) : undefined;
    const nowIso = new Date().toISOString();
    const candidate: WorkItemInstance = {
      ...instance,
      nodeInstances: instance.nodeInstances.map((ni) =>
        ni.id === nodeInstId ? { ...ni, activationState: 'active', updatedAt: nowIso } : ni,
      ),
      updatedBy: currentUser.id,
      updatedAt: nowIso,
    };
    const reconciled = reconcileNodeFlowStates(candidate, templateVersion);
    if (!reconciled.ok) {
      toast.warning('下游节点已完成，请先回滚后再重新激活前置节点');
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
      `恢复已删除节点 ${def ? `${def.nodeCode}「${def.name}」` : nodeInstId}`,
    );
    await refreshWorkspace();
  };

  const handleAddComment = async () => {
    if (!instance || !currentUser || !newComment.trim()) return;
    const text = newComment.trim();
    const nowIso = new Date().toISOString();
    // 解析评论中的 @姓名 提及用户
    const mentionedUsers = users.filter((u) => text.includes(`@${u.displayName}`));
    const mentionIds = [...new Set(mentionedUsers.map((u) => u.id))];

    await repo.addComment({
      id: `cmt_${Date.now().toString(36)}`,
      spaceId: instance.spaceId,
      instanceId: instance.id,
      authorId: currentUser.id,
      content: text,
      mentions: mentionIds,
      isDeleted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    for (const recipient of mentionedUsers) {
      await repo.addNotification({
        id: `ntf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        spaceId: instance.spaceId,
        recipientId: recipient.id,
        kind: 'comment_mention',
        title: `${currentUser.displayName} 在 ${instance.code} 评论中 @ 了你`,
        body: text.slice(0, 120),
        instanceId: instance.id,
        read: false,
        createdAt: nowIso,
      });
    }

    setNewComment('');
    await refreshWorkspace();
  };

  if (!instance || !templateVersion) {
    return (
      <div className="p-8 max-w-4xl mx-auto">
        <Card className="p-8 text-center space-y-3">
          <p className="text-sm text-ink-2">未找到该工作项实例或已被删除。</p>
          {onClose ? (
            <Button variant="secondary" onClick={onClose}>
              关闭
            </Button>
          ) : (
            <Link to="/" className="text-sm font-medium text-primary hover:underline">
              返回我的工作
            </Link>
          )}
        </Card>
      </div>
    );
  }

  const handleToggleModeClick = () => {
    const nextMode: DetailOpenMode = layoutMode === 'fullscreen' ? 'drawer' : 'fullscreen';
    setDetailOpenMode(nextMode);
    onToggleLayoutMode?.();
  };

  return (
    <div
      className={cn(
        'h-full w-full flex flex-col overflow-hidden bg-canvas',
        layoutMode === 'drawer' && 'rounded-none transition-transform duration-200 ease-[cubic-bezier(0.2,0,0,1)]',
      )}
    >
      {/* 顶部标题行 */}
      <InstanceDetailHeader
        instance={instance}
        layoutMode={layoutMode}
        editingTitle={editingTitle}
        onEditingTitleChange={setEditingTitle}
        onSaveTitle={() => void handleSaveTitle()}
        titleSaved={titleSaved}
        priorityTag={priorityTag}
        isFrozen={isFrozen}
        isTerminated={isTerminated}
        isWatching={isWatching}
        onToggleWatch={() => void handleToggleWatch()}
        shareCopied={shareCopied}
        onShare={() => void handleShare()}
        onToggleLayoutMode={onToggleLayoutMode}
        onToggleModeClick={handleToggleModeClick}
        moreMenuOpen={moreMenuOpen}
        onMoreMenuOpenChange={setMoreMenuOpen}
        onToggleFreeze={() => void handleToggleFreeze()}
        onOpenTerminateModal={() => {
          setLifecycleReason('');
          setLifecycleModal('terminate');
        }}
        onOpenRestoreModal={() => {
          setLifecycleReason('');
          setLifecycleModal('restore');
        }}
        onOpenDeleteConfirm={() => setDeleteConfirmOpen(true)}
        onClose={onClose}
      />

      {/* 节点流：轻量流程控制 / 裁剪条 */}
      {isNodeFlow && (
        <div className="shrink-0 bg-surface border-b border-border px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            {flowRoleChips.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-ink-2 shrink-0">参与人：</span>
                {flowRoleChips.map((uid) => (
                  <Badge key={uid} tone="neutral">
                    {userName(uid)}
                  </Badge>
                ))}
              </div>
            )}

            {controlSwitchFields.map((field) => (
              <div key={field.id} className="inline-flex items-center gap-1.5">
                <Switch
                  checked={Boolean(instance.fields[field.fieldKey])}
                  disabled={isFrozen || isTerminated}
                  label={field.label}
                  onChange={(checked) =>
                    void applyAndSaveFields(
                      { [field.fieldKey]: checked },
                      `切换流程控制开关「${field.label}」为${checked ? '开' : '关'}`,
                    )
                  }
                />
                <span className="text-ink-1">{field.label}</span>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isTerminated && instance.terminationReason && (
              <span className="text-ink-2 truncate max-w-[260px]">
                终止原因：{instance.terminationReason}
              </span>
            )}
            <Button
              variant="ghost"
              size="sm"
              disabled={deletedNodes.length === 0 || isFrozen || isTerminated}
              onClick={() => setRestoreNodesOpen(true)}
              title={deletedNodes.length > 0 ? '恢复被手动裁剪删除的节点' : '暂无已删除节点'}
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>
                恢复已删除节点{deletedNodes.length > 0 ? ` (${deletedNodes.length})` : ''}
              </span>
            </Button>
          </div>
        </div>
      )}

      {/* 主体纵向滚动区 */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-[1440px] mx-auto p-4 space-y-4">
          {/* 节点流：上横向流程带 + 正下方内联选中节点详情卡 */}
          {isNodeFlow && (
            <>
              <div
                className={
                  stripCollapsed
                    ? 'h-[48px]'
                    : 'h-[268px] min-h-[260px] max-h-[280px] [&>.fc-shell.fc-embedded]:!h-full [&>.fc-shell.fc-embedded]:!min-h-[260px] [&>.fc-shell.fc-embedded]:!max-h-[280px]'
                }
              >
                <NodeFlowCanvas
                  instance={instance}
                  templateVersion={templateVersion}
                  mode="runtime"
                  variant="embedded"
                  users={users}
                  currentUserId={currentUser?.id}
                  selectedNodeId={selectedNodeId}
                  onSelectNode={(nodeDefId) => {
                    if (nodeDefId) {
                      setSelectedNodeId(nodeDefId);
                      setNodeCardCollapsed(false);
                    }
                  }}
                  highlightScope={fullCanvasScope}
                  onHighlightScopeChange={setFullCanvasScope}
                  drawerOpen={false}
                  collapsed={stripCollapsed}
                  onToggleCollapse={() => setStripCollapsed((v) => !v)}
                  onOpenFullCanvas={() => setFullCanvasOpen(true)}
                />
              </div>

              {selectedNodeDef && (
                <InlineNodeDetailCard
                  instance={instance}
                  templateVersion={templateVersion}
                  nodeDef={selectedNodeDef}
                  fieldDefs={fieldDefs}
                  subtasks={subtasks}
                  allInstances={allInstances}
                  users={users}
                  currentUser={currentUser}
                  repo={repo}
                  collapsed={nodeCardCollapsed}
                  onToggleCollapse={() => setNodeCardCollapsed((v) => !v)}
                  onJumpToNode={(nodeDefId) => {
                    setSelectedNodeId(nodeDefId);
                    setNodeCardCollapsed(false);
                  }}
                  onUpdated={async () => {
                    await refreshWorkspace();
                  }}
                />
              )}
            </>
          )}

          {/* 状态流：紧凑状态流转条（点击弹出 StateTransitionDialog） */}
          {!isNodeFlow && (
            <section className="rounded-[10px] border border-border-card bg-surface p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-ink-2">当前状态</span>
                  <Badge tone={instance.isCompleted ? 'green' : 'blue'}>{instance.status}</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!isFrozen && !isTerminated && fsmOutgoingEdges.length > 0 ? (
                    fsmOutgoingEdges.map((edge) => {
                      const target = templateVersion.nodes.find((n) => n.id === edge.targetNodeId);
                      return (
                        <Button
                          key={edge.id}
                          variant={target?.nodeKind === 'archive' ? 'primary' : 'secondary'}
                          onClick={() => setFsmEdge(edge)}
                        >
                          <ArrowRight className="w-4 h-4" />
                          <span>{edge.label || `流转至 ${target?.name ?? edge.targetNodeId}`}</span>
                        </Button>
                      );
                    })
                  ) : isFrozen || isTerminated ? (
                    <span className="text-xs text-ink-2">
                      实例处于{isFrozen ? '冻结' : '终止'}状态，已锁定状态流转
                    </span>
                  ) : (
                    <span className="text-xs text-ink-2">当前状态无可执行出边</span>
                  )}
                </div>
              </div>

              {/* 状态序列预览 */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border">
                {templateVersion.nodes.map((st, idx) => {
                  const active = st.id === instance.currentStateId;
                  return (
                    <div key={st.id} className="inline-flex items-center gap-2">
                      <span
                        className={cn(
                          'h-6 px-2.5 rounded-[6px] text-xs inline-flex items-center gap-1 border border-transparent',
                          active
                            ? 'bg-primary-light text-primary font-semibold'
                            : 'bg-fill-0 text-ink-2',
                        )}
                      >
                        {st.nodeKind === 'archive' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : (
                          <Clock className="w-3 h-3" />
                        )}
                        {st.name}
                      </span>
                      {idx < templateVersion.nodes.length - 1 && (
                        <ArrowRight className="w-3 h-3 text-ink-faint" />
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 最下方：业务 Tab（42px line 线条式） */}
          <InstanceDetailTabs
            instance={instance}
            templateVersion={templateVersion}
            fieldDefs={fieldDefs}
            subtasks={subtasks}
            allInstances={allInstances}
            comments={comments}
            auditLogs={auditLogs}
            users={users}
            isNodeFlow={isNodeFlow}
            isFrozen={isFrozen}
            isTerminated={isTerminated}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            baseFieldsDraft={baseFieldsDraft}
            onBaseFieldsDraftChange={setBaseFieldsDraft}
            baseFieldNotice={baseFieldNotice}
            onDismissBaseFieldNotice={() => setBaseFieldNotice(null)}
            onSaveBaseFields={() =>
              void applyAndSaveFields(baseFieldsDraft, '更新实例基本信息字段')
            }
            onLocateNode={(nodeDefId) => {
              setSelectedNodeId(nodeDefId);
              setNodeCardCollapsed(false);
            }}
          />
        </div>
      </div>

      {/* 固定底部 52px 粘性评论栏（Enter 换行，Cmd/Ctrl+Enter 发送并立即追加） */}
      <footer className="shrink-0 min-h-[52px] border-t border-border bg-surface px-4 py-2 flex items-end gap-2.5 z-20">
        <span
          className="w-7 h-7 rounded-full text-white text-xs font-medium inline-flex items-center justify-center shrink-0 mb-1"
          style={{ backgroundColor: getDetailAvatarBg(currentUser?.displayName ?? '我') }}
          title={currentUser?.displayName ?? '当前用户'}
        >
          {(currentUser?.displayName ?? '我').slice(0, 1)}
        </span>
        <textarea
          ref={commentTextareaRef}
          rows={1}
          value={newComment}
          onChange={(e) => setNewComment(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void handleAddComment();
            }
          }}
          placeholder="请输入评论（Enter 换行，Cmd/Ctrl + Enter 发送）"
          aria-label="发表评论"
          className="flex-1 min-h-[36px] max-h-[140px] resize-none overflow-y-auto rounded-[6px] border border-border-control bg-[var(--nf-surface-subtle)] focus:bg-surface focus:border-primary px-3 py-2 text-sm leading-5 text-ink-0 placeholder:text-ink-faint focus:outline-none transition-colors"
        />
        <Button
          variant="primary"
          size="sm"
          className="h-9 px-3 shrink-0 whitespace-nowrap"
          disabled={!newComment.trim()}
          onClick={() => void handleAddComment()}
        >
          <Send className="w-3.5 h-3.5" />
          <span>发送</span>
        </Button>
      </footer>

      {/* 展开全图 Dialog（只读 runtime 模式复用 NodeFlowCanvas） */}
      {isNodeFlow && (
        <Dialog
          open={fullCanvasOpen}
          onClose={() => setFullCanvasOpen(false)}
          size="xl"
          title={`完整流程图 · ${instance.code}`}
          description="点击节点可切换下方内联详情并关闭全图总览。"
        >
          <div className="h-[62vh] min-h-[420px] rounded-[6px] border border-border overflow-hidden relative">
            <NodeFlowCanvas
              instance={instance}
              templateVersion={templateVersion}
              mode="runtime"
              users={users}
              currentUserId={currentUser?.id}
              selectedNodeId={selectedNodeId}
              onSelectNode={(nid) => {
                if (nid) {
                  setSelectedNodeId(nid);
                  setNodeCardCollapsed(false);
                }
              }}
              highlightScope={fullCanvasScope}
              onHighlightScopeChange={setFullCanvasScope}
              drawerOpen={false}
            />
          </div>
        </Dialog>
      )}

      {/* 恢复已删除节点 Dialog */}
      <Dialog
        open={restoreNodesOpen}
        onClose={() => setRestoreNodesOpen(false)}
        size="sm"
        title="恢复已删除节点"
        description="以下节点曾被手动裁剪移除，点击恢复后将重新加入流程。"
      >
        {deletedNodes.length === 0 ? (
          <p className="text-sm text-ink-2 py-4 text-center">当前没有可恢复的已删除节点。</p>
        ) : (
          <div className="space-y-2">
            {deletedNodes.map(({ ni, def }) => (
              <div
                key={ni.id}
                className="flex items-center justify-between gap-2 rounded-[6px] border border-border bg-canvas-subtle px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-ink-0 truncate">{def.name}</div>
                  <div className="text-xs text-ink-2">{def.nodeCode}</div>
                </div>
                <Button
                  variant="primary-soft"
                  onClick={() => void handleRestoreDeletedNode(ni.id)}
                >
                  恢复
                </Button>
              </div>
            ))}
          </div>
        )}
      </Dialog>

      {/* 终止 / 恢复原因弹窗 */}
      <Dialog
        open={Boolean(lifecycleModal)}
        onClose={() => setLifecycleModal(null)}
        size="sm"
        title={
          lifecycleModal === 'terminate'
            ? `终止工作项 ${instance.code}`
            : `恢复工作项 ${instance.code}`
        }
        description={
          lifecycleModal === 'terminate'
            ? '终止后将退出默认视图且禁止写操作，历史与留痕永久保留。请填写终止原因。'
            : '恢复后将回到进行中协作状态，可填写恢复说明（选填）。'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setLifecycleModal(null)}>
              取消
            </Button>
            <Button
              variant={lifecycleModal === 'terminate' ? 'danger' : 'primary'}
              disabled={lifecycleModal === 'terminate' && !lifecycleReason.trim()}
              onClick={() => void handleConfirmLifecycle()}
            >
              {lifecycleModal === 'terminate' ? '终止工作项' : '恢复工作项'}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <label className="text-xs font-medium text-ink-1 block">
            {lifecycleModal === 'terminate' ? '终止原因（必填）' : '恢复说明（选填）'}
          </label>
          <Textarea
            autoFocus
            value={lifecycleReason}
            onChange={(e) => setLifecycleReason(e.target.value)}
            placeholder={
              lifecycleModal === 'terminate'
                ? '例如：方案合并至新版本需求，不再单独跟进'
                : '例如：重启评估，继续推进'
            }
          />
        </div>
      </Dialog>

      {/* 删除确认弹窗 */}
      <Dialog
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        size="sm"
        title={`删除工作项 ${instance.code}`}
        description="删除后该工作项将移入软删除状态，不在前台列表展示。"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteConfirmOpen(false)}>
              取消
            </Button>
            <Button variant="danger" onClick={() => void handleConfirmDelete()}>
              确认删除
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-1">
          确定要删除「<b className="text-ink-0 font-semibold">{instance.title}</b>」吗？
        </p>
      </Dialog>

      {/* 状态流转表单弹窗 */}
      <StateTransitionDialog
        open={Boolean(fsmEdge)}
        onClose={() => setFsmEdge(null)}
        instance={instance}
        templateVersion={templateVersion}
        edge={fsmEdge}
        fieldDefs={fieldDefs}
        users={users}
        allInstances={allInstances}
        currentUser={currentUser}
        repo={repo}
        onSuccess={refreshWorkspace}
      />
    </div>
  );
}
