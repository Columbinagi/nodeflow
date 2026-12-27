import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Plus,
  SlidersHorizontal,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  evaluateAutoCompleteNodes,
  recalculateNodeScheduleEnvelope,
  type FieldDef,
  type IRepository,
  type NodeInstance,
  type SubtaskInstance,
  type TemplateVersion,
  type User,
  type WorkItemInstance,
} from '@nodeflow/domain';
import { Badge, Button, Checkbox, DatePicker, Input, Popover, Select } from '../ui';
import { cn, formatShortDate } from '../../lib/utils';

export interface NodeSubtaskSectionProps {
  instance: WorkItemInstance;
  templateVersion: TemplateVersion;
  nodeDefId: string;
  nodeInstance?: NodeInstance;
  fieldDefs: FieldDef[];
  allSubtasks: SubtaskInstance[];
  nodeSubtasks: SubtaskInstance[];
  activeNodeSubtasksCount: number;
  doneSubtasksCount: number;
  users: User[];
  currentUser: User | null;
  repo: IRepository;
  isGlobalReadOnly: boolean;
  isNarrow: boolean;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onUpdated: () => Promise<void>;
  userName: (uid: string) => string;
}

/**
 * 节点详情 ② 全部任务（轻量子任务清单，支持行内快速新增与阻塞校验）
 */
export function NodeSubtaskSection({
  instance,
  templateVersion,
  nodeDefId,
  nodeInstance,
  fieldDefs,
  allSubtasks,
  nodeSubtasks,
  activeNodeSubtasksCount,
  doneSubtasksCount,
  users,
  currentUser,
  repo,
  isGlobalReadOnly,
  isNarrow,
  busy,
  onBusyChange,
  onUpdated,
  userName,
}: NodeSubtaskSectionProps) {
  const [tasksOpen, setTasksOpen] = useState(true);
  const [newSubTitle, setNewSubTitle] = useState('');
  const [newSubAssignee, setNewSubAssignee] = useState('');
  const [newSubEnd, setNewSubEnd] = useState('');
  const [newSubEstimate, setNewSubEstimate] = useState('');
  const [newSubBlocker, setNewSubBlocker] = useState(false);
  const [subMoreOpen, setSubMoreOpen] = useState(false);
  const [confirmDeleteSubId, setConfirmDeleteSubId] = useState<string | null>(null);

  useEffect(() => {
    setConfirmDeleteSubId(null);
    setNewSubAssignee(currentUser?.id ?? users[0]?.id ?? '');
  }, [nodeDefId, instance.id, instance.updatedAt, nodeInstance?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const hasExtraSubtaskFields = Boolean(newSubEnd || newSubEstimate || newSubBlocker);

  const handleAddSubtask = async () => {
    if (!nodeInstance || !currentUser || !newSubTitle.trim() || isGlobalReadOnly) return;
    onBusyChange(true);
    try {
      const parsedEst = newSubEstimate.trim() ? Number(newSubEstimate) : undefined;
      const estimateDays =
        parsedEst !== undefined && !Number.isNaN(parsedEst) && parsedEst >= 0
          ? parsedEst
          : undefined;
      const nowIso = new Date().toISOString();
      const sub: SubtaskInstance = {
        id: `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        instanceId: instance.id,
        nodeInstanceId: nodeInstance.id,
        title: newSubTitle.trim(),
        status: 'todo',
        assigneeIds: newSubAssignee ? [newSubAssignee] : [currentUser.id],
        plannedEnd: newSubEnd || undefined,
        estimateDays,
        isBlocker: newSubBlocker,
        deliverableRequired: false,
        source: 'manual',
        allowDelete: true,
        deletionState: 'active',
        sortOrder: nodeSubtasks.length + 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await repo.saveSubtask(sub, currentUser.id);
      const nextAllSubs = [...allSubtasks, sub];
      const nextInst = recalculateNodeScheduleEnvelope(instance, nextAllSubs);
      await repo.saveInstance(nextInst, currentUser.id, `新增子任务「${sub.title}」并重算排期包络`);
      setNewSubTitle('');
      setNewSubEnd('');
      setNewSubEstimate('');
      setNewSubBlocker(false);
      await onUpdated();
    } finally {
      onBusyChange(false);
    }
  };

  const handleToggleSubtask = async (sub: SubtaskInstance, patch: Partial<SubtaskInstance>) => {
    if (!currentUser || isGlobalReadOnly) return;
    onBusyChange(true);
    try {
      const nowIso = new Date().toISOString();
      const updatedSub: SubtaskInstance = {
        ...sub,
        ...patch,
        completedAt:
          patch.status === 'done' ? nowIso : patch.status === 'todo' ? undefined : sub.completedAt,
        completedBy:
          patch.status === 'done'
            ? currentUser.id
            : patch.status === 'todo'
            ? undefined
            : sub.completedBy,
        updatedAt: nowIso,
      };
      await repo.saveSubtask(updatedSub, currentUser.id);
      const nextAllSubs = allSubtasks.map((s) => (s.id === updatedSub.id ? updatedSub : s));
      let nextInst = recalculateNodeScheduleEnvelope(instance, nextAllSubs);
      const autoRes = evaluateAutoCompleteNodes(nextInst, templateVersion, nextAllSubs, {
        actor: currentUser,
        fieldDefs,
      });
      nextInst = autoRes.updatedInstance;
      await repo.saveInstance(nextInst, currentUser.id, `更新子任务「${updatedSub.title}」`);
      setConfirmDeleteSubId(null);
      await onUpdated();
    } finally {
      onBusyChange(false);
    }
  };

  return (
    <div className="space-y-2 pt-3 border-t border-border">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setTasksOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-0 hover:text-primary"
        >
          {tasksOpen ? (
            <ChevronDown className="w-4 h-4 text-ink-2" />
          ) : (
            <ChevronRight className="w-4 h-4 text-ink-2" />
          )}
          <span>全部任务 ({doneSubtasksCount}/{activeNodeSubtasksCount})</span>
        </button>
        <span className="text-xs text-ink-2 hidden sm:inline">勾选即时保存，阻塞任务未完成将阻止节点完成</span>
      </div>

      {tasksOpen && (
        <div className="rounded-[6px] border border-border overflow-hidden">
          {nodeSubtasks.length > 0 && (
            <div className="divide-y divide-border">
              {nodeSubtasks.map((sub) => {
                const deleted = sub.deletionState !== 'active';
                return (
                  <div
                    key={sub.id}
                    className={cn(
                      'px-3 py-2 flex flex-wrap items-center gap-3 text-sm hover:bg-fill-0 transition-colors',
                      deleted && 'bg-canvas-subtle opacity-65',
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-[200px] flex-1">
                      <Checkbox
                        checked={sub.status === 'done'}
                        disabled={isGlobalReadOnly || deleted || busy}
                        label={`完成任务 ${sub.title}`}
                        onChange={(checked) =>
                          void handleToggleSubtask(sub, {
                            status: checked ? 'done' : 'todo',
                          })
                        }
                      >
                        <span
                          className={cn(
                            'text-sm leading-5',
                            sub.status === 'done' || deleted
                              ? 'line-through text-ink-2'
                              : 'text-ink-0',
                          )}
                        >
                          {sub.title}
                        </span>
                      </Checkbox>
                      {sub.isBlocker && <Badge tone="red">阻塞</Badge>}
                      {deleted && <Badge tone="neutral">已删除</Badge>}
                    </div>

                    <div className="flex items-center gap-4 text-xs text-ink-2 shrink-0">
                      <span className="min-w-[60px] text-ink-1">
                        {sub.assigneeIds.length ? sub.assigneeIds.map(userName).join('、') : '-'}
                      </span>
                      <span className="min-w-[56px] tabular-nums text-right">
                        {typeof sub.estimateDays === 'number' ? `${sub.estimateDays} 人天` : '-'}
                      </span>
                      <span className="min-w-[84px] tabular-nums text-right">
                        {sub.plannedEnd ? formatShortDate(sub.plannedEnd) : '-'}
                      </span>

                      {!isGlobalReadOnly && (
                        <div className="flex items-center gap-2 min-w-[96px] justify-end">
                          {!deleted ? (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleToggleSubtask(sub, { isBlocker: !sub.isBlocker })
                                }
                                className="text-xs text-ink-2 hover:text-primary"
                              >
                                {sub.isBlocker ? '解除阻塞' : '标阻塞'}
                              </button>
                              {confirmDeleteSubId === sub.id ? (
                                <span className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleToggleSubtask(sub, {
                                        deletionState: 'soft_deleted',
                                      })
                                    }
                                    className="text-xs font-medium text-danger hover:underline"
                                  >
                                    确认
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteSubId(null)}
                                    className="text-xs text-ink-2"
                                  >
                                    取消
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteSubId(sub.id)}
                                  className="text-ink-faint hover:text-danger"
                                  title="删除任务"
                                  aria-label={`删除任务 ${sub.title}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                void handleToggleSubtask(sub, { deletionState: 'active' })
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                            >
                              <Undo2 className="w-3 h-3" /> 恢复
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* 行内快速新增（D-01 修复：严格 flex-nowrap，窄屏将次要字段收进「更多设置」Popover，+ 新增任务永不孤立换行） */}
          {!isGlobalReadOnly && nodeInstance && (
            <div className="px-3 py-2 bg-[var(--nf-surface-subtle)] border-t border-border flex flex-nowrap items-center gap-2">
              <Input
                value={newSubTitle}
                onChange={(e) => setNewSubTitle(e.target.value)}
                placeholder="+ 填写任务标题，回车快速添加…"
                className="flex-1 min-w-[140px]"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleAddSubtask();
                }}
              />

              {!isNarrow ? (
                <>
                  <Select
                    value={newSubAssignee}
                    onChange={(e) => setNewSubAssignee(e.target.value)}
                    aria-label="子任务负责人"
                    className="w-24 shrink-0"
                  >
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.displayName}
                      </option>
                    ))}
                  </Select>
                  <Input
                    type="number"
                    min={0}
                    step={0.5}
                    value={newSubEstimate}
                    onChange={(e) => setNewSubEstimate(e.target.value)}
                    placeholder="估分"
                    className="w-16 tabular-nums shrink-0"
                  />
                  <DatePicker
                    value={newSubEnd}
                    onChange={setNewSubEnd}
                    placeholder="截止日期"
                    aria-label="子任务截止日期"
                    className="w-[132px] shrink-0"
                  />
                  <div className="shrink-0">
                    <Checkbox
                      checked={newSubBlocker}
                      onChange={setNewSubBlocker}
                      label="设为阻塞任务"
                    >
                      <span className="text-xs text-ink-1 whitespace-nowrap">阻塞</span>
                    </Checkbox>
                  </div>
                </>
              ) : (
                <Popover
                  open={subMoreOpen}
                  onClose={() => setSubMoreOpen(false)}
                  align="right"
                  ariaLabel="子任务更多设置"
                  panelClassName="w-64 p-3 space-y-2.5"
                  trigger={
                    <Button
                      variant={hasExtraSubtaskFields ? 'primary-soft' : 'secondary'}
                      size="sm"
                      className="h-8 px-2.5 text-xs shrink-0 whitespace-nowrap"
                      onClick={() => setSubMoreOpen((v) => !v)}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>更多设置</span>
                      {hasExtraSubtaskFields && (
                        <span className="w-1.5 h-1.5 rounded-full bg-primary" />
                      )}
                    </Button>
                  }
                >
                  <div className="space-y-2 text-xs">
                    <div className="space-y-1">
                      <label className="text-ink-2 block">负责人</label>
                      <Select
                        value={newSubAssignee}
                        onChange={(e) => setNewSubAssignee(e.target.value)}
                        aria-label="子任务负责人"
                        className="w-full"
                      >
                        {users.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.displayName}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-ink-2 block">估分（人天）</label>
                      <Input
                        type="number"
                        min={0}
                        step={0.5}
                        value={newSubEstimate}
                        onChange={(e) => setNewSubEstimate(e.target.value)}
                        placeholder="例如 1.5"
                        className="w-full tabular-nums"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-ink-2 block">截止日期</label>
                      <DatePicker
                        value={newSubEnd}
                        onChange={setNewSubEnd}
                        placeholder="截止日期"
                        aria-label="子任务截止日期"
                        className="w-full"
                      />
                    </div>
                    <div className="pt-1">
                      <Checkbox
                        checked={newSubBlocker}
                        onChange={setNewSubBlocker}
                        label="设为阻塞任务"
                      >
                        <span className="text-xs text-ink-1">设为阻塞任务</span>
                      </Checkbox>
                    </div>
                  </div>
                </Popover>
              )}

              <Button
                variant="secondary"
                size="sm"
                className="h-8 px-2.5 text-xs shrink-0 whitespace-nowrap"
                disabled={!newSubTitle.trim() || busy}
                onClick={() => void handleAddSubtask()}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新增任务</span>
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
