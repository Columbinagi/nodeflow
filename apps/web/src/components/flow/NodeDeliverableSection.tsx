import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  GitBranch,
  History,
  Save,
  ShieldAlert,
} from 'lucide-react';
import {
  evaluateFieldState,
  type FieldDef,
  type NodeDef,
  type NodeInstance,
  type TemplateVersion,
  type User,
  type WorkItemInstance,
} from '@nodeflow/domain';
import { FieldRenderer } from '../forms/FieldRenderer';
import { Badge, Button, Textarea } from '../ui';
import { cn, formatDateTime } from '../../lib/utils';

export interface BoundFieldRef {
  fieldKey: string;
  required: boolean;
  readOnly: boolean;
}

export function computeBoundFieldRefs(
  nodeDef: NodeDef,
  templateVersion: TemplateVersion,
  isGate: boolean,
): BoundFieldRef[] {
  const seen = new Map<string, BoundFieldRef>();
  for (const ref of nodeDef.formFields) {
    seen.set(ref.fieldKey, {
      fieldKey: ref.fieldKey,
      required: ref.required,
      readOnly: ref.readOnly,
    });
  }
  if (!isGate && nodeDef.nodeSpec?.outputs) {
    for (const out of nodeDef.nodeSpec.outputs) {
      if (!out.deliverableId) continue;
      const deliv = templateVersion.deliverables.find((d) => d.id === out.deliverableId);
      if (!deliv) continue;
      for (const fk of deliv.fieldKeys) {
        if (!seen.has(fk)) {
          seen.set(fk, { fieldKey: fk, required: false, readOnly: false });
        }
      }
    }
  }
  return [...seen.values()];
}

export interface NodeDeliverableSectionProps {
  instance: WorkItemInstance;
  templateVersion: TemplateVersion;
  nodeDef: NodeDef;
  nodeInstance?: NodeInstance;
  fieldDefs: FieldDef[];
  allInstances: WorkItemInstance[];
  users: User[];
  boundFieldRefs: BoundFieldRef[];
  draftFields: Record<string, unknown>;
  onDraftFieldChange: (fieldKey: string, val: unknown) => void;
  isGate: boolean;
  isGlobalReadOnly: boolean;
  busy: boolean;
  rejectOpen: boolean;
  rejectComment: string;
  onRejectCommentChange: (val: string) => void;
  onCancelReject: () => void;
  onConfirmReject: () => void;
  onSaveFields: () => void;
  onJumpToNode: (nodeDefId: string) => void;
  userName: (uid: string) => string;
}

/**
 * 节点详情 ① 表单与前置交付物（含阶段门驳回与历史评审记录）
 */
export function NodeDeliverableSection({
  instance,
  templateVersion,
  nodeDef,
  nodeInstance,
  fieldDefs,
  allInstances,
  users,
  boundFieldRefs,
  draftFields,
  onDraftFieldChange,
  isGate,
  isGlobalReadOnly,
  busy,
  rejectOpen,
  rejectComment,
  onRejectCommentChange,
  onCancelReject,
  onConfirmReject,
  onSaveFields,
  onJumpToNode,
  userName,
}: NodeDeliverableSectionProps) {
  const [formOpen, setFormOpen] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(false);

  const preDeliverables = useMemo(() => {
    if (isGate) return [];
    const ids = new Set<string>();
    const out: Array<{ id: string; code: string; name: string; producerNodeId?: string; fieldKeys: string[] }> = [];
    for (const inp of nodeDef.nodeSpec?.inputs ?? []) {
      if (!inp.deliverableId || ids.has(inp.deliverableId)) continue;
      const d = templateVersion.deliverables.find((x) => x.id === inp.deliverableId);
      if (!d) continue;
      ids.add(d.id);
      out.push(d);
    }
    return out;
  }, [isGate, nodeDef.nodeSpec?.inputs, templateVersion.deliverables]);

  const reviewDeliverables = useMemo(() => {
    if (!isGate || !nodeDef.gatePolicy) return [];
    return nodeDef.gatePolicy.reviewDeliverableIds
      .map((id) => templateVersion.deliverables.find((d) => d.id === id))
      .filter((d): d is NonNullable<typeof d> => Boolean(d));
  }, [isGate, nodeDef.gatePolicy, templateVersion.deliverables]);

  const evaluatedFieldStates = useMemo(() => {
    return evaluateFieldState(
      fieldDefs,
      undefined,
      draftFields,
      new Set(Object.keys(draftFields)),
      {
        isCreate: false,
        lockedFieldKeys: instance.lockedFieldKeys,
      },
    );
  }, [fieldDefs, draftFields, instance.lockedFieldKeys]);

  const rejectHistory = nodeInstance?.gateRecords ?? [];

  return (
    <div className="space-y-3 pt-3 border-t border-border">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setFormOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-0 hover:text-primary"
        >
          {formOpen ? (
            <ChevronDown className="w-4 h-4 text-ink-2" />
          ) : (
            <ChevronRight className="w-4 h-4 text-ink-2" />
          )}
          <span>{isGate ? '表单与前置交付物 · 评审结论' : '表单与前置交付物'}</span>
        </button>
        {formOpen && boundFieldRefs.length > 0 && !isGlobalReadOnly && (
          <Button
            variant="primary-soft"
            size="sm"
            className="h-8 px-3 text-xs whitespace-nowrap"
            disabled={busy}
            onClick={onSaveFields}
          >
            <Save className="w-3.5 h-3.5" />
            <span>保存表单</span>
          </Button>
        )}
      </div>

      {formOpen && preDeliverables.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-medium text-ink-1 pl-2 border-l-2 border-primary">
            前置节点交付物
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {preDeliverables.map((deliv) => (
              <div
                key={deliv.id}
                className="rounded-[8px] bg-fill-0 p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Badge tone="neutral">{deliv.code}</Badge>
                    <span className="text-sm font-medium text-ink-0 truncate">{deliv.name}</span>
                  </div>
                  {deliv.producerNodeId && (
                    <button
                      type="button"
                      onClick={() => onJumpToNode(deliv.producerNodeId!)}
                      className="text-xs text-primary hover:underline shrink-0"
                    >
                      查看产出节点
                    </button>
                  )}
                </div>
                {deliv.fieldKeys.slice(0, 4).map((fk) => {
                  const fDef = fieldDefs.find((f) => f.fieldKey === fk);
                  if (!fDef) return null;
                  const producerNode = deliv.producerNodeId
                    ? instance.nodeInstances.find((n) => n.nodeDefId === deliv.producerNodeId)
                    : undefined;
                  const val =
                    producerNode && fk in producerNode.nodeFields
                      ? producerNode.nodeFields[fk]
                      : instance.fields[fk];
                  return (
                    <FieldRenderer
                      key={fk}
                      field={fDef}
                      value={val}
                      onChange={() => {}}
                      readOnly
                      locked={instance.lockedFieldKeys.includes(fk)}
                      archived={instance.archivedFieldKeys.includes(fk)}
                      users={users}
                      instances={allInstances}
                      compact
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {formOpen && isGate && nodeDef.gatePolicy?.rejectRule && (
        <div className="rounded-[6px] border border-[#F2C94C] bg-[#FFFDEA] px-3 py-2 text-xs text-[#8A6D00] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#FC8800]" />
          <div className="space-y-0.5">
            <div className="font-semibold">未通过退回与阻断规则</div>
            <p>{nodeDef.gatePolicy.rejectRule.rejectHint}</p>
          </div>
        </div>
      )}

      {formOpen && isGate && reviewDeliverables.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {reviewDeliverables.map((deliv) => (
            <div
              key={deliv.id}
              className="rounded-[6px] border border-border bg-canvas-subtle p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Badge tone="amber">{deliv.code}</Badge>
                  <span className="text-sm font-medium text-ink-0 truncate">{deliv.name}</span>
                </div>
                {deliv.producerNodeId && (
                  <button
                    type="button"
                    onClick={() => onJumpToNode(deliv.producerNodeId!)}
                    className="text-xs text-primary hover:underline shrink-0"
                  >
                    查看产出节点
                  </button>
                )}
              </div>
              {deliv.fieldKeys.map((fk) => {
                const fDef = fieldDefs.find((f) => f.fieldKey === fk);
                if (!fDef) return null;
                const producerNode = deliv.producerNodeId
                  ? instance.nodeInstances.find((n) => n.nodeDefId === deliv.producerNodeId)
                  : undefined;
                const val =
                  producerNode && fk in producerNode.nodeFields
                    ? producerNode.nodeFields[fk]
                    : instance.fields[fk];
                return (
                  <FieldRenderer
                    key={fk}
                    field={fDef}
                    value={val}
                    onChange={() => {}}
                    readOnly
                    locked={instance.lockedFieldKeys.includes(fk)}
                    archived={instance.archivedFieldKeys.includes(fk)}
                    users={users}
                    instances={allInstances}
                    compact
                  />
                );
              })}
            </div>
          ))}
        </div>
      )}

      {formOpen && (boundFieldRefs.length > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-4 pt-1">
          {boundFieldRefs.map((ref) => {
            const fDef = fieldDefs.find((f) => f.fieldKey === ref.fieldKey);
            if (!fDef) {
              return (
                <div key={ref.fieldKey} className="text-xs text-ink-2">
                  字段 {ref.fieldKey}（未找到定义）
                </div>
              );
            }
            const st = evaluatedFieldStates[ref.fieldKey];
            if (st && !st.visible) return null;
            const locked = instance.lockedFieldKeys.includes(ref.fieldKey);
            const archived = instance.archivedFieldKeys.includes(ref.fieldKey);
            return (
              <div
                key={ref.fieldKey}
                className={cn(
                  fDef.dataType === 'textarea' || fDef.dataType === 'richtext'
                    ? 'lg:col-span-2'
                    : '',
                )}
              >
                <FieldRenderer
                  field={fDef}
                  value={draftFields[ref.fieldKey]}
                  onChange={(val) => onDraftFieldChange(ref.fieldKey, val)}
                  readOnly={isGlobalReadOnly || ref.readOnly || Boolean(st?.readOnly)}
                  locked={locked}
                  archived={archived}
                  required={ref.required || Boolean(st?.required)}
                  users={users}
                  instances={allInstances}
                />
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-ink-2 pl-3">当前节点未配置交付物表单字段。</p>
      ))}

      {formOpen && isGate && rejectOpen && !isGlobalReadOnly && (
        <div className="rounded-[6px] border border-[#F6B1A6] bg-danger-bg p-3 space-y-2">
          <div className="text-xs font-semibold text-[#D52515] flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4" />
            <span>填写未通过驳回原因 / 整改要求（必填）</span>
          </div>
          <Textarea
            autoFocus
            value={rejectComment}
            onChange={(e) => onRejectCommentChange(e.target.value)}
            placeholder="请明确说明缺项、问题点及整改要求…"
            className="bg-surface"
          />
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" onClick={onCancelReject}>
              取消
            </Button>
            <Button variant="danger" disabled={busy} onClick={onConfirmReject}>
              确认退回整改
            </Button>
          </div>
        </div>
      )}

      {formOpen && isGate && rejectHistory.length > 0 && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setHistoryOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-1 hover:text-primary"
          >
            <History className="w-3.5 h-3.5" />
            <span>历史评审记录（{rejectHistory.length} 轮）</span>
            {historyOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>
          {historyOpen && (
            <div className="space-y-2">
              {[...rejectHistory].reverse().map((rec) => (
                <div
                  key={rec.id}
                  className={cn(
                    'rounded-[6px] border p-3 text-xs space-y-1',
                    rec.decision === 'rejected'
                      ? 'bg-danger-bg border-[#F6B1A6]'
                      : 'bg-success-bg border-[#A9DFB0]',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone={rec.decision === 'rejected' ? 'red' : 'green'}>
                      第 {rec.round} 轮 · {rec.decision === 'rejected' ? '未通过退回' : '签认通过'}
                    </Badge>
                    <span className="text-ink-2 tabular-nums">
                      {formatDateTime(rec.decidedAt)}
                    </span>
                  </div>
                  <div className="text-ink-1">评审人：{userName(rec.reviewerId)}</div>
                  {rec.comment && <p className="text-ink-0 leading-5">{rec.comment}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export interface NodeSpecSectionProps {
  nodeDef: NodeDef;
  templateVersion: TemplateVersion;
  relations: {
    predecessors: NodeDef[];
    successors: NodeDef[];
    siblings: NodeDef[];
  };
  onJumpToNode: (nodeDefId: string) => void;
}

/**
 * 节点详情 ③ 节点说明与上下游跳转胶囊（输入 → 动作 → 输出 + 上下游/并行跳转）
 */
export function NodeSpecSection({
  nodeDef,
  templateVersion,
  relations,
  onJumpToNode,
}: NodeSpecSectionProps) {
  const [specOpen, setSpecOpen] = useState(true);

  return (
    <div className="space-y-3 pt-3 border-t border-border">
      <button
        type="button"
        onClick={() => setSpecOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-0 hover:text-primary"
      >
        {specOpen ? (
          <ChevronDown className="w-4 h-4 text-ink-2" />
        ) : (
          <ChevronRight className="w-4 h-4 text-ink-2" />
        )}
        <span>节点说明与上下游</span>
      </button>

      {specOpen && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          {/* 输入 → 动作 → 输出 */}
          <div className="rounded-[8px] bg-fill-0 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-ink-2 shrink-0">输入：</span>
              {(nodeDef.nodeSpec?.inputs ?? []).length > 0 ? (
                nodeDef.nodeSpec!.inputs.map((inp, idx) => {
                  const deliv = inp.deliverableId
                    ? templateVersion.deliverables.find((d) => d.id === inp.deliverableId)
                    : undefined;
                  const producerId = deliv?.producerNodeId;
                  return producerId ? (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => onJumpToNode(producerId)}
                      className="h-5 px-2 rounded-[6px] bg-surface text-primary hover:bg-primary-light inline-flex items-center gap-1 transition-colors"
                    >
                      {deliv && !inp.label.startsWith(deliv.code) && (
                        <span className="font-medium">{deliv.code}</span>
                      )}
                      <span>{inp.label}</span>
                    </button>
                  ) : (
                    <Badge key={idx} tone="neutral">
                      {inp.label}
                    </Badge>
                  );
                })
              ) : (
                <span className="text-ink-faint">无前置输入</span>
              )}
            </div>

            <div className="flex items-start gap-1.5 text-ink-1">
              <ArrowDown className="w-3.5 h-3.5 text-ink-faint mt-0.5 shrink-0" />
              <p className="leading-5">
                {nodeDef.nodeSpec?.action || nodeDef.description || '按节点要求完成并提交交付物。'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-ink-2 shrink-0">输出：</span>
              {(nodeDef.nodeSpec?.outputs ?? []).length > 0 ? (
                nodeDef.nodeSpec!.outputs.map((out, idx) => {
                  const deliv = out.deliverableId
                    ? templateVersion.deliverables.find((d) => d.id === out.deliverableId)
                    : undefined;
                  return (
                    <Badge key={idx} tone="blue">
                      {deliv && !out.label.startsWith(deliv.code)
                        ? `${deliv.code} ${out.label}`
                        : out.label}
                    </Badge>
                  );
                })
              ) : (
                <span className="text-ink-faint">无显式输出交付物</span>
              )}
            </div>

            {nodeDef.nodeSpec?.notes && (
              <p className="pt-2 border-t border-border text-ink-2 leading-5">
                <b className="text-ink-1 font-medium">说明：</b>
                {nodeDef.nodeSpec.notes}
              </p>
            )}
          </div>

          {/* 上下游跳转胶囊 */}
          <div className="rounded-[8px] bg-fill-0 p-3.5 space-y-2.5">
            {[
              { label: '上游节点', items: relations.predecessors },
              { label: '下游节点', items: relations.successors },
              ...(relations.siblings.length > 0
                ? [{ label: '同组并行', items: relations.siblings }]
                : []),
            ].map((grp) => (
              <div key={grp.label} className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 font-medium text-ink-2 w-20 shrink-0">
                  <GitBranch className="w-3 h-3" />
                  {grp.label}
                </span>
                {grp.items.length === 0 ? (
                  <span className="text-ink-faint">无</span>
                ) : (
                  grp.items.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => onJumpToNode(n.id)}
                      className="h-6 px-2 rounded-[6px] bg-surface hover:bg-primary-light hover:text-primary text-ink-1 inline-flex items-center gap-1 transition-colors"
                    >
                      <span className="text-ink-2 tabular-nums">{n.nodeCode}</span>
                      <span>{n.name}</span>
                      <ArrowRight className="w-3 h-3 opacity-60" />
                    </button>
                  ))
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
