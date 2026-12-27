import { useEffect, useRef, useState } from 'react';
import { Diamond, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import type {
  CompleteMode,
  EdgeDef,
  FieldDef,
  GatePolicy,
  NodeDef,
  NodeEventDef,
  NodeFormFieldRef,
  NodeKind,
  PresetSubtaskDef,
  RoleDef,
  TemplateVersion,
  User,
} from '@nodeflow/domain';
import {
  Badge,
  Button,
  Checkbox,
  ChipMultiSelect,
  FormField,
  Input,
  Select,
  Switch,
  Tabs,
  Textarea,
} from '../../ui';
import { ConditionRuleEditor } from '../ConditionRuleEditor';
import { pickEnum } from '../AdminShared';
import { makeTempId } from './templateDraftHelpers';

type DrawerTab = 'info' | 'flow' | 'subtasks' | 'events';

const DRAWER_TABS = [
  { value: 'info', label: '节点信息' },
  { value: 'flow', label: '节点流转' },
  { value: 'subtasks', label: '子任务' },
  { value: 'events', label: '节点事件' },
] as const;

const NODE_KIND_LIST: ReadonlyArray<'execution' | 'gate'> = ['execution', 'gate'];
const COMPLETE_MODE_LIST: ReadonlyArray<CompleteMode> = ['single_confirm', 'multi_confirm', 'auto'];
const EDGE_KIND_LIST: ReadonlyArray<'sequence' | 'conditional'> = ['sequence', 'conditional'];
const SCHEDULE_MODE_LIST: ReadonlyArray<'calendar' | 'workday'> = ['calendar', 'workday'];
const ROLE_MATCH_LIST: ReadonlyArray<'or' | 'and'> = ['or', 'and'];
const EVENT_KIND_LIST: ReadonlyArray<NodeEventDef['kind']> = [
  'set_status',
  'set_field',
  'fallback_assignee',
  'lock_fields',
];
const EVENT_TRIGGER_LIST: ReadonlyArray<'on_enter' | 'on_complete'> = ['on_enter', 'on_complete'];

export interface NodePropertyDrawerProps {
  version: TemplateVersion;
  node: NodeDef | undefined;
  fields: FieldDef[];
  roles: RoleDef[];
  users: User[];
  readOnly: boolean;
  onClose: () => void;
  onChangeVersion: (next: TemplateVersion) => void;
  onDeleteNode: (nodeId: string) => void;
}

function defaultGatePolicy(currentNodeId: string, allNodes: readonly NodeDef[]): GatePolicy {
  const fallbackTarget = allNodes.find((n) => n.id !== currentNodeId && n.nodeKind !== 'gate')?.id;
  return {
    reviewDeliverableIds: [],
    outputConclusionLabel: '评审签认结论',
    freezeReviewedFieldsOnPass: false,
    rejectRule: {
      mode: 'return_to_node',
      returnToNodeId: fallbackTarget,
      blockedDownstreamNodeIds: [],
      rejectHint: '评审未通过，请退回修改后重新提交',
      lockAfterPass: true,
    },
  };
}

export function NodePropertyDrawer({
  version,
  node,
  fields,
  roles,
  users,
  readOnly,
  onClose,
  onChangeVersion,
  onDeleteNode,
}: NodePropertyDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>('info');
  const [newEdgeTargetId, setNewEdgeTargetId] = useState('');
  const [newEdgeKind, setNewEdgeKind] = useState<'sequence' | 'conditional'>('sequence');
  const [newEventKind, setNewEventKind] = useState<NodeEventDef['kind']>('set_status');
  const baselineRef = useRef<{ nodeId: string; snapshot: NodeDef } | null>(null);
  const [, forceTick] = useState(0);

  useEffect(() => {
    if (!node) {
      baselineRef.current = null;
      return;
    }
    if (!baselineRef.current || baselineRef.current.nodeId !== node.id) {
      baselineRef.current = { nodeId: node.id, snapshot: structuredClone(node) };
      forceTick((n) => n + 1);
    }
  }, [node]);

  if (!node) return null;

  const currentBaseline =
    baselineRef.current?.nodeId === node.id ? baselineRef.current.snapshot : node;
  const isDirty = JSON.stringify(node) !== JSON.stringify(currentBaseline);

  const handleResetDraft = () => {
    if (readOnly || !baselineRef.current) return;
    onChangeVersion({
      ...version,
      nodes: version.nodes.map((n) =>
        n.id === node.id ? structuredClone(baselineRef.current!.snapshot) : n,
      ),
    });
  };

  const handleApplyChanges = () => {
    if (readOnly) return;
    baselineRef.current = { nodeId: node.id, snapshot: structuredClone(node) };
    forceTick((n) => n + 1);
  };

  const updateNode = (patch: Partial<NodeDef>) => {
    onChangeVersion({
      ...version,
      nodes: version.nodes.map((n) => (n.id === node.id ? { ...n, ...patch } : n)),
    });
  };

  const updateSpec = (patch: Partial<NonNullable<NodeDef['nodeSpec']>>) => {
    const base = node.nodeSpec ?? { inputs: [], action: '', outputs: [], notes: '' };
    updateNode({ nodeSpec: { ...base, ...patch } });
  };

  const updateGatePolicy = (patch: Partial<GatePolicy>) => {
    const base = node.gatePolicy ?? defaultGatePolicy(node.id, version.nodes);
    updateNode({ gatePolicy: { ...base, ...patch } });
  };

  const updateRejectRule = (patch: Partial<GatePolicy['rejectRule']>) => {
    const base = node.gatePolicy ?? defaultGatePolicy(node.id, version.nodes);
    updateNode({
      gatePolicy: {
        ...base,
        rejectRule: {
          ...base.rejectRule,
          ...patch,
        },
      },
    });
  };

  const handleNodeKindChange = (nextKind: NodeKind) => {
    if (nextKind === 'gate') {
      updateNode({
        nodeKind: 'gate',
        isMilestone: true,
        gatePolicy: node.gatePolicy ?? defaultGatePolicy(node.id, version.nodes),
      });
    } else {
      updateNode({
        nodeKind: nextKind,
        isMilestone: false,
      });
    }
  };

  // Form field toggles
  const formRefMap = new Map(node.formFields.map((f) => [f.fieldKey, f]));
  const toggleFormField = (fieldKey: string, checked: boolean) => {
    if (checked) {
      if (!formRefMap.has(fieldKey)) {
        const next: NodeFormFieldRef[] = [...node.formFields, { fieldKey, required: false, readOnly: false }];
        updateNode({ formFields: next });
      }
    } else {
      updateNode({ formFields: node.formFields.filter((f) => f.fieldKey !== fieldKey) });
    }
  };
  const updateFormField = (fieldKey: string, patch: Partial<NodeFormFieldRef>) => {
    updateNode({
      formFields: node.formFields.map((f) => (f.fieldKey === fieldKey ? { ...f, ...patch } : f)),
    });
  };

  // Edges
  const incomingEdges = version.edges.filter((e) => e.targetNodeId === node.id);
  const outgoingEdges = version.edges.filter((e) => e.sourceNodeId === node.id);
  const nodeById = new Map(version.nodes.map((n) => [n.id, n]));

  const addOutgoingEdge = () => {
    if (!newEdgeTargetId) return;
    const edge: EdgeDef = {
      id: makeTempId('ed'),
      versionId: version.id,
      sourceNodeId: node.id,
      targetNodeId: newEdgeTargetId,
      edgeKind: newEdgeKind,
      transitionFormFields: [],
      sortOrder: version.edges.length,
    };
    onChangeVersion({ ...version, edges: [...version.edges, edge] });
    setNewEdgeTargetId('');
  };

  const updateEdge = (edgeId: string, patch: Partial<EdgeDef>) => {
    onChangeVersion({
      ...version,
      edges: version.edges.map((e) => (e.id === edgeId ? { ...e, ...patch } : e)),
    });
  };

  const removeEdge = (edgeId: string) => {
    onChangeVersion({
      ...version,
      edges: version.edges.filter((e) => e.id !== edgeId),
    });
  };

  // Events
  const addEvent = () => {
    let ev: NodeEventDef;
    switch (newEventKind) {
      case 'set_status':
        ev = { kind: 'set_status', trigger: 'on_complete', statusValue: '进行中' };
        break;
      case 'set_field':
        ev = { kind: 'set_field', trigger: 'on_complete', fieldKey: fields[0]?.fieldKey ?? 'status', value: '' };
        break;
      case 'fallback_assignee':
        ev = { kind: 'fallback_assignee', trigger: 'on_enter', userIds: users[0] ? [users[0].id] : [] };
        break;
      case 'lock_fields':
        ev = { kind: 'lock_fields', trigger: 'on_complete', fieldKeys: [] };
        break;
    }
    updateNode({ events: [...node.events, ev] });
  };

  const updateEventAt = (idx: number, nextEv: NodeEventDef) => {
    updateNode({
      events: node.events.map((ev, i) => (i === idx ? nextEv : ev)),
    });
  };

  const removeEventAt = (idx: number) => {
    updateNode({ events: node.events.filter((_, i) => i !== idx) });
  };

  // Preset subtasks
  const addSubtask = () => {
    const sub: PresetSubtaskDef = {
      id: makeTempId('sub'),
      nodeDefId: node.id,
      title: '新预置子任务',
      defaultAssigneeIds: [],
      offsetStartDays: 0,
      durationDays: 1,
      isBlocker: false,
      deliverableRequired: false,
      allowDelete: false,
      allowDeleteRoleIds: [],
      sortOrder: node.presetSubtasks.length,
    };
    updateNode({ presetSubtasks: [...node.presetSubtasks, sub] });
  };

  const updateSubtask = (id: string, patch: Partial<PresetSubtaskDef>) => {
    updateNode({
      presetSubtasks: node.presetSubtasks.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    });
  };

  const removeSubtask = (id: string) => {
    updateNode({
      presetSubtasks: node.presetSubtasks.filter((s) => s.id !== id),
    });
  };

  const isGate = node.nodeKind === 'gate';
  const gatePolicy = node.gatePolicy ?? defaultGatePolicy(node.id, version.nodes);
  const displayOptions = node.displayOptions ?? {
    showEstimate: false,
    showSchedule: true,
    requireProgress: true,
  };
  const roleOptions = roles.map((r) => ({ value: r.id, label: r.name }));
  const userOptions = users.map((u) => ({ value: u.id, label: u.displayName }));
  const deliverableOptions = version.deliverables.map((d) => ({ value: d.id, label: `${d.code} ${d.name}` }));
  const fieldOptions = fields.map((f) => ({ value: f.fieldKey, label: f.label }));

  return (
    <aside
      aria-label="节点属性抽屉"
      className="w-[388px] shrink-0 h-full bg-surface border-l border-border rounded-none flex flex-col min-h-0 overflow-hidden"
    >
      {/* 抽屉顶栏：节点类型徽章 + 可编辑节点名 + 删除垃圾桶 + × */}
      <div className="px-4 py-3 border-b border-border flex items-start justify-between gap-2 shrink-0 bg-surface">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Badge tone={isGate ? 'amber' : 'blue'}>
              {isGate ? '◆ 阶段门' : '执行节点'} · {node.nodeCode}
            </Badge>
            {readOnly && <Badge tone="neutral">历史只读</Badge>}
          </div>
          <Input
            aria-label="节点名称"
            value={node.name}
            disabled={readOnly}
            onChange={(e) => updateNode({ name: e.target.value })}
            className="h-8 text-sm font-semibold text-ink-0 border-transparent bg-canvas-subtle hover:border-border-control focus:bg-surface focus:border-primary"
          />
        </div>
        <div className="flex items-center gap-0.5 shrink-0 pt-0.5">
          {!readOnly && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="删除此节点"
              title="删除此节点"
              onClick={() => onDeleteNode(node.id)}
              className="h-7 w-7 text-danger hover:bg-danger-bg"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label="关闭属性抽屉"
            onClick={onClose}
            className="h-7 w-7 shrink-0"
          >
            <X className="w-4 h-4" />
          </Button>
        </div>
      </div>

      <div className="px-4 border-b border-border overflow-x-auto shrink-0">
        <Tabs
          items={DRAWER_TABS}
          value={tab}
          onChange={setTab}
          ariaLabel="节点属性分页"
          variant="line"
          className="w-full justify-between gap-3"
        />
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-4 space-y-5">
        {tab === 'info' && (
          <>
            {/* 1. 基础信息配置 */}
            <section className="space-y-3">
              <h4 className="text-xs font-semibold text-ink-0">基础信息配置</h4>
              <div className="grid grid-cols-2 gap-3">
                <FormField label="节点编码">
                  <Input
                    aria-label="节点编码"
                    value={node.nodeCode}
                    disabled={readOnly}
                    onChange={(e) => updateNode({ nodeCode: e.target.value })}
                    className="font-mono text-xs h-8"
                  />
                </FormField>
                <FormField label="接口标识">
                  <Input
                    aria-label="接口标识"
                    value={node.apiKey}
                    disabled={readOnly}
                    onChange={(e) => updateNode({ apiKey: e.target.value })}
                    className="font-mono text-xs h-8"
                  />
                </FormField>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <FormField label="节点类型">
                  <Select
                    aria-label="节点类型"
                    disabled={readOnly}
                    value={node.nodeKind === 'gate' ? 'gate' : 'execution'}
                    onChange={(e) =>
                      handleNodeKindChange(pickEnum(e.target.value, NODE_KIND_LIST, 'execution'))
                    }
                    className="w-full h-8 text-xs"
                  >
                    <option value="execution">执行节点</option>
                    <option value="gate">阶段门 (◆)</option>
                  </Select>
                </FormField>
                <FormField label="所属阶段">
                  <Select
                    allowClear
                    placeholder="未分配"
                    aria-label="所属阶段"
                    disabled={readOnly}
                    value={node.stageId ?? ''}
                    onChange={(e) => updateNode({ stageId: e.target.value || undefined })}
                    className="w-full h-8 text-xs"
                  >
                    {version.stages.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} {s.name}
                      </option>
                    ))}
                  </Select>
                </FormField>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <FormField label="所属并行组">
                  <Select
                    allowClear
                    placeholder="无分组"
                    aria-label="所属并行组"
                    disabled={readOnly}
                    value={node.groupId ?? ''}
                    onChange={(e) => updateNode({ groupId: e.target.value || undefined })}
                    className="w-full h-8 text-xs"
                  >
                    {version.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="平台标签">
                  <Input
                    aria-label="平台标签"
                    value={node.nodeSpec?.platformTag ?? ''}
                    disabled={readOnly}
                    placeholder="如 PLM / CAD / 线下"
                    onChange={(e) => updateSpec({ platformTag: e.target.value || undefined })}
                    className="h-8 text-xs"
                  />
                </FormField>
              </div>
            </section>

            {/* 2. 节点字段及显示配置（扁平单层，无外框包裹） */}
            <section className="space-y-3 pt-5 border-t border-border">
              <h4 className="text-xs font-semibold text-ink-0">节点字段及显示配置</h4>
              <div className="text-xs text-ink-2">系统字段显示选项</div>
              <div className="flex flex-col items-start gap-2.5">
                <Checkbox
                  checked={displayOptions.showEstimate}
                  disabled={readOnly}
                  label="默认显示估分"
                  onChange={(val) =>
                    updateNode({
                      displayOptions: { ...displayOptions, showEstimate: val },
                    })
                  }
                >
                  <span className="text-xs text-ink-0">默认显示估分</span>
                </Checkbox>
                <Checkbox
                  checked={displayOptions.showSchedule}
                  disabled={readOnly}
                  label="默认显示排期"
                  onChange={(val) =>
                    updateNode({
                      displayOptions: { ...displayOptions, showSchedule: val },
                    })
                  }
                >
                  <span className="text-xs text-ink-0">默认显示排期</span>
                </Checkbox>
                <Checkbox
                  checked={displayOptions.requireProgress}
                  disabled={readOnly}
                  label="需填写进度"
                  onChange={(val) =>
                    updateNode({
                      displayOptions: { ...displayOptions, requireProgress: val },
                    })
                  }
                >
                  <span className="text-xs text-ink-0">需填写进度</span>
                </Checkbox>
              </div>
            </section>

            {/* 3. 节点详情与输入 / 动作 / 输出（扁平单层轻量布局） */}
            <section className="space-y-4 pt-5 border-t border-border">
              <h4 className="text-xs font-semibold text-ink-0">节点详情</h4>

              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center h-5 px-2 rounded-[6px] text-xs font-semibold bg-[#E8F0FA] text-[#1f4f8f]">
                    输入
                  </span>
                  <span className="text-xs text-ink-2">逗号分隔多个输入项</span>
                </div>
                <Input
                  aria-label="输入说明"
                  value={(node.nodeSpec?.inputs ?? []).map((i) => i.label).join('，')}
                  disabled={readOnly}
                  placeholder="如 需求规格书，预算审批单"
                  onChange={(e) => {
                    const labels = e.target.value
                      .split(/[，,]/)
                      .map((s) => s.trim())
                      .filter(Boolean);
                    updateSpec({ inputs: labels.map((label) => ({ label })) });
                  }}
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center h-5 px-2 rounded-[6px] text-xs font-semibold bg-[#EEF0FD] text-[#3F46B5]">
                    动作
                  </span>
                  <span className="text-xs text-ink-2">执行人核心操作说明</span>
                </div>
                <Textarea
                  aria-label="核心动作"
                  rows={2}
                  value={node.nodeSpec?.action ?? ''}
                  disabled={readOnly}
                  placeholder="填写本节点需要完成的核心动作与核查标准"
                  onChange={(e) => updateSpec({ action: e.target.value })}
                  className="text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center h-5 px-2 rounded-[6px] text-xs font-semibold bg-[#ECF7EC] text-[#25772F]">
                    输出
                  </span>
                  <span className="text-xs text-ink-2">逗号分隔多个输出交付</span>
                </div>
                <Input
                  aria-label="输出交付"
                  value={(node.nodeSpec?.outputs ?? []).map((o) => o.label).join('，')}
                  disabled={readOnly}
                  placeholder="如 方案评审纪要"
                  onChange={(e) => {
                    const labels = e.target.value
                      .split(/[，,]/)
                      .map((s) => s.trim())
                      .filter(Boolean);
                    updateSpec({ outputs: labels.map((label) => ({ label })) });
                  }}
                  className="h-8 text-xs"
                />
              </div>

              <FormField label="备注说明">
                <Textarea
                  aria-label="备注说明"
                  rows={2}
                  value={node.nodeSpec?.notes ?? ''}
                  disabled={readOnly}
                  onChange={(e) => updateSpec({ notes: e.target.value })}
                  className="text-xs"
                />
              </FormField>

              {isGate && (
                <div
                  data-testid="gate-policy-section"
                  className="rounded-[6px] border border-[#F3D299] bg-[#FFF8EA] p-3 space-y-2.5"
                >
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center h-5 px-2 rounded-[3px] text-xs font-semibold bg-[#A4530A] text-white">
                      未通过
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#8A4B08]">
                      <Diamond className="w-3 h-3" />
                      阶段门未通过退回与评审策略
                    </span>
                  </div>

                  <FormField label="评审输入交付物">
                    {deliverableOptions.length > 0 ? (
                      <ChipMultiSelect
                        ariaLabel="评审输入交付物"
                        options={deliverableOptions}
                        value={gatePolicy.reviewDeliverableIds}
                        disabled={readOnly}
                        onChange={(next) => updateGatePolicy({ reviewDeliverableIds: next })}
                      />
                    ) : (
                      <div className="text-xs text-[#8A4B08]">请先在「大纲 → 交付物」新增交付物</div>
                    )}
                  </FormField>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-ink-0">过门后冻结被评审字段</span>
                    <Switch
                      checked={gatePolicy.freezeReviewedFieldsOnPass}
                      disabled={readOnly}
                      label="过门后冻结被评审字段"
                      onChange={(checked) => updateGatePolicy({ freezeReviewedFieldsOnPass: checked })}
                    />
                  </div>

                  <div className="pt-2 border-t border-[#F3D299] space-y-2">
                    <FormField label="未通过处理方式">
                      <Select
                        aria-label="阶段门未通过处理方式"
                        disabled={readOnly}
                        value={gatePolicy.rejectRule.mode}
                        onChange={(e) =>
                          updateRejectRule({
                            mode: e.target.value === 'stay_and_revise' ? 'stay_and_revise' : 'return_to_node',
                          })
                        }
                        className="w-full h-8 text-xs bg-surface"
                      >
                        <option value="return_to_node">回滚至前置节点重做</option>
                        <option value="stay_and_revise">留在本节点复审</option>
                      </Select>
                    </FormField>

                    {gatePolicy.rejectRule.mode === 'return_to_node' && (
                      <FormField label="回滚目标节点">
                        <Select
                          allowClear
                          placeholder="请选择回滚目标节点"
                          aria-label="回滚目标节点"
                          disabled={readOnly}
                          value={gatePolicy.rejectRule.returnToNodeId ?? ''}
                          onChange={(e) =>
                            updateRejectRule({ returnToNodeId: e.target.value || undefined })
                          }
                          className="w-full h-8 text-xs bg-surface"
                        >
                          {version.nodes
                            .filter((n) => n.id !== node.id)
                            .map((n) => (
                              <option key={n.id} value={n.id}>
                                {n.nodeCode} {n.name}
                              </option>
                            ))}
                        </Select>
                      </FormField>
                    )}

                    <FormField label="未通过说明文案">
                      <Textarea
                        aria-label="未通过说明文案"
                        rows={2}
                        disabled={readOnly}
                        value={gatePolicy.rejectRule.rejectHint}
                        onChange={(e) => updateRejectRule({ rejectHint: e.target.value })}
                        className="text-xs bg-surface"
                      />
                    </FormField>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-ink-0">过门后锁定本阶段门</span>
                      <Switch
                        checked={gatePolicy.rejectRule.lockAfterPass}
                        disabled={readOnly}
                        label="过门后锁定本阶段门"
                        onChange={(checked) => updateRejectRule({ lockAfterPass: checked })}
                      />
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* 4. 节点表单交付物配置 */}
            <section className="space-y-2.5 pt-5 border-t border-border">
              <h4 className="text-xs font-semibold text-ink-0">节点表单交付物配置</h4>
              {fields.length === 0 ? (
                <div className="text-xs text-ink-2 py-2 text-center">当前类型暂无字段定义</div>
              ) : (
                <div className="divide-y divide-border">
                  {fields.map((field) => {
                    const ref = formRefMap.get(field.fieldKey);
                    const checked = ref !== undefined;
                    return (
                      <div
                        key={field.id}
                        className="py-2 flex items-center justify-between gap-2"
                      >
                        <Checkbox
                          checked={checked}
                          disabled={readOnly}
                          label={`关联字段 ${field.label}`}
                          onChange={(val) => toggleFormField(field.fieldKey, val)}
                        >
                          <span className="text-xs font-medium text-ink-0">{field.label}</span>
                          <span className="ml-1 text-xs font-mono text-ink-2">
                            {field.fieldKey}
                          </span>
                        </Checkbox>
                        {checked && ref && (
                          <div className="flex items-center gap-2 shrink-0">
                            <Checkbox
                              checked={ref.required}
                              disabled={readOnly}
                              label={`${field.label} 必填`}
                              onChange={(val) => updateFormField(field.fieldKey, { required: val })}
                            >
                              <span className="text-xs">必填</span>
                            </Checkbox>
                            <Checkbox
                              checked={ref.readOnly}
                              disabled={readOnly}
                              label={`${field.label} 只读`}
                              onChange={(val) => updateFormField(field.fieldKey, { readOnly: val })}
                            >
                              <span className="text-xs">只读</span>
                            </Checkbox>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}

        {tab === 'flow' && (
          <>
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-ink-0">前序入边</h4>
                <Badge tone="neutral">{incomingEdges.length}</Badge>
              </div>
              {incomingEdges.length === 0 ? (
                <div className="text-xs text-ink-2">无入边（起始节点）</div>
              ) : (
                <div className="space-y-1.5">
                  {incomingEdges.map((e) => {
                    const src = nodeById.get(e.sourceNodeId);
                    return (
                      <div
                        key={e.id}
                        className="px-2.5 py-2 rounded-[6px] border border-border-card bg-canvas-subtle text-xs flex items-center justify-between gap-2"
                      >
                        <span className="truncate text-ink-0">
                          {src ? `${src.nodeCode} ${src.name}` : e.sourceNodeId} → 本节点
                        </span>
                        <Badge tone={e.edgeKind === 'conditional' ? 'amber' : 'neutral'}>
                          {e.edgeKind === 'conditional' ? '条件' : '顺序'}
                        </Badge>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="space-y-2.5 pt-5 border-t border-border">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-ink-0">后继出边与流转条件</h4>
                <Badge tone="neutral">{outgoingEdges.length}</Badge>
              </div>
              {outgoingEdges.map((e) => {
                const dst = nodeById.get(e.targetNodeId);
                return (
                  <div key={e.id} className="p-2.5 rounded-[6px] border border-border-card bg-canvas-subtle space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-ink-0 truncate">
                        → {dst ? `${dst.nodeCode} ${dst.name}` : e.targetNodeId}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <Select
                          aria-label="边类型"
                          disabled={readOnly}
                          value={e.edgeKind === 'conditional' ? 'conditional' : 'sequence'}
                          onChange={(ev) =>
                            updateEdge(e.id, {
                              edgeKind: pickEnum(ev.target.value, EDGE_KIND_LIST, 'sequence'),
                            })
                          }
                          className="h-6 text-xs px-1.5 pr-6"
                        >
                          <option value="sequence">顺序</option>
                          <option value="conditional">条件</option>
                        </Select>
                        {!readOnly && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-danger hover:bg-danger-bg"
                            aria-label="删除连线"
                            onClick={() => removeEdge(e.id)}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                    {e.edgeKind === 'conditional' && (
                      <ConditionRuleEditor
                        value={e.conditionExpr}
                        fields={fields}
                        label={`连线条件 ${e.id}`}
                        onChange={(expr) => updateEdge(e.id, { conditionExpr: expr })}
                      />
                    )}
                  </div>
                );
              })}

              {!readOnly && (
                <div className="flex items-center gap-1.5 pt-1">
                  <Select
                    allowClear
                    placeholder="选择目标节点"
                    aria-label="新增出边目标节点"
                    value={newEdgeTargetId}
                    onChange={(e) => setNewEdgeTargetId(e.target.value)}
                    className="flex-1 h-8 text-xs min-w-0"
                  >
                    {version.nodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.nodeCode} {n.name}
                      </option>
                    ))}
                  </Select>
                  <Select
                    aria-label="新增出边类型"
                    value={newEdgeKind}
                    onChange={(e) =>
                      setNewEdgeKind(pickEnum(e.target.value, EDGE_KIND_LIST, 'sequence'))
                    }
                    className="w-[72px] h-8 text-xs px-2 pr-6"
                  >
                    <option value="sequence">顺序</option>
                    <option value="conditional">条件</option>
                  </Select>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!newEdgeTargetId}
                    onClick={addOutgoingEdge}
                    className="h-8 px-2"
                  >
                    <Plus className="w-3.5 h-3.5" /> 连线
                  </Button>
                </div>
              )}
            </section>

            <section className="space-y-2.5 pt-5 border-t border-border">
              <h4 className="text-xs font-semibold text-ink-0">负责人规则与完成方式</h4>
              <FormField label="负责角色">
                <ChipMultiSelect
                  ariaLabel="负责角色"
                  options={roleOptions}
                  value={node.assigneeRule.roleIds}
                  disabled={readOnly}
                  onChange={(next) =>
                    updateNode({ assigneeRule: { ...node.assigneeRule, roleIds: next } })
                  }
                />
              </FormField>
              <FormField label="默认成员">
                <ChipMultiSelect
                  ariaLabel="默认成员"
                  options={userOptions}
                  value={node.assigneeRule.defaultUserIds}
                  disabled={readOnly}
                  onChange={(next) =>
                    updateNode({ assigneeRule: { ...node.assigneeRule, defaultUserIds: next } })
                  }
                />
              </FormField>
              <FormField label="完成方式">
                <Select
                  aria-label="完成方式"
                  disabled={readOnly}
                  value={node.completeMode}
                  onChange={(e) =>
                    updateNode({
                      completeMode: pickEnum(e.target.value, COMPLETE_MODE_LIST, 'single_confirm'),
                    })
                  }
                  className="w-full h-8 text-xs"
                >
                  <option value="single_confirm">单人确认完成</option>
                  <option value="multi_confirm">多人会签完成</option>
                  <option value="auto">条件自动完成</option>
                </Select>
              </FormField>
            </section>

            <section className="space-y-2.5 pt-5 border-t border-border">
              <h4 className="text-xs font-semibold text-ink-0">显隐裁剪规则</h4>
              <ConditionRuleEditor
                value={node.visibilityRule?.conditionExpr}
                fields={fields}
                label="节点显隐条件"
                onChange={(expr) =>
                  updateNode({
                    visibilityRule: {
                      roleMatchMode: node.visibilityRule?.roleMatchMode ?? 'or',
                      roleIds: node.visibilityRule?.roleIds,
                      conditionExpr: expr,
                    },
                  })
                }
              />
              <FormField label="角色匹配模式（默认 OR）">
                <Select
                  aria-label="角色匹配模式"
                  disabled={readOnly}
                  value={node.visibilityRule?.roleMatchMode ?? 'or'}
                  onChange={(e) =>
                    updateNode({
                      visibilityRule: {
                        ...node.visibilityRule,
                        roleMatchMode: pickEnum(e.target.value, ROLE_MATCH_LIST, 'or'),
                      },
                    })
                  }
                  className="w-full h-8 text-xs"
                >
                  <option value="or">OR（命中任一角色）</option>
                  <option value="and">AND（同时命中所有角色）</option>
                </Select>
              </FormField>
            </section>

            <section className="space-y-2.5 pt-5 border-t border-border">
              <h4 className="text-xs font-semibold text-ink-0">排期与估分规则（+0天 = 当天）</h4>
              <div className="grid grid-cols-3 gap-2">
                <FormField label="日历模式">
                  <Select
                    aria-label="排期日历模式"
                    disabled={readOnly}
                    value={node.scheduleRule?.mode ?? 'calendar'}
                    onChange={(e) =>
                      updateNode({
                        scheduleRule: {
                          mode: pickEnum(e.target.value, SCHEDULE_MODE_LIST, 'calendar'),
                          startOffsetDays: node.scheduleRule?.startOffsetDays ?? 0,
                          durationDays: node.scheduleRule?.durationDays ?? 1,
                        },
                      })
                    }
                    className="w-full h-8 text-xs"
                  >
                    <option value="calendar">自然日</option>
                    <option value="workday">工作日</option>
                  </Select>
                </FormField>
                <FormField label="开始偏移(天)">
                  <Input
                    type="number"
                    aria-label="开始偏移天数"
                    disabled={readOnly}
                    value={node.scheduleRule?.startOffsetDays ?? 0}
                    onChange={(e) =>
                      updateNode({
                        scheduleRule: {
                          mode: node.scheduleRule?.mode ?? 'calendar',
                          startOffsetDays: Number.parseInt(e.target.value, 10) || 0,
                          durationDays: node.scheduleRule?.durationDays ?? 1,
                        },
                      })
                    }
                    className="h-8 text-xs"
                  />
                </FormField>
                <FormField label="工期(天)">
                  <Input
                    type="number"
                    min={0}
                    aria-label="工期天数"
                    disabled={readOnly}
                    value={node.scheduleRule?.durationDays ?? 1}
                    onChange={(e) =>
                      updateNode({
                        scheduleRule: {
                          mode: node.scheduleRule?.mode ?? 'calendar',
                          startOffsetDays: node.scheduleRule?.startOffsetDays ?? 0,
                          durationDays: Math.max(0, Number.parseInt(e.target.value, 10) || 0),
                        },
                      })
                    }
                    className="h-8 text-xs"
                  />
                </FormField>
              </div>
            </section>
          </>
        )}

        {tab === 'subtasks' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-ink-0">
                预置轻量子任务（{node.presetSubtasks.length}）
              </h4>
              {!readOnly ? (
                <Button variant="primary-soft" size="sm" onClick={addSubtask} className="h-7 px-2 text-xs">
                  <Plus className="w-3.5 h-3.5" /> 新增子任务
                </Button>
              ) : (
                <Badge tone="neutral">{node.presetSubtasks.length}</Badge>
              )}
            </div>

            {node.presetSubtasks.length === 0 && (
              <div className="py-6 text-center text-xs text-ink-2 border border-dashed border-border-control rounded-[6px]">
                暂无预置子任务
              </div>
            )}

            {node.presetSubtasks.map((sub) => (
              <div key={sub.id} className="p-3 rounded-[6px] border border-border-card bg-canvas-subtle space-y-2.5">
                <div className="flex items-center gap-1.5">
                  <Input
                    aria-label="子任务标题"
                    disabled={readOnly}
                    value={sub.title}
                    onChange={(e) => updateSubtask(sub.id, { title: e.target.value })}
                    className="h-8 text-xs flex-1"
                  />
                  {!readOnly && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-danger hover:bg-danger-bg shrink-0"
                      aria-label="删除子任务"
                      onClick={() => removeSubtask(sub.id)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Checkbox
                    checked={sub.isBlocker}
                    disabled={readOnly}
                    label="阻塞节点完成"
                    onChange={(val) => updateSubtask(sub.id, { isBlocker: val })}
                  >
                    <span className="text-xs">阻塞</span>
                  </Checkbox>
                  <Checkbox
                    checked={sub.deliverableRequired}
                    disabled={readOnly}
                    label="交付必填"
                    onChange={(val) => updateSubtask(sub.id, { deliverableRequired: val })}
                  >
                    <span className="text-xs">交付必填</span>
                  </Checkbox>
                  <Checkbox
                    checked={sub.allowDelete}
                    disabled={readOnly}
                    label="允许实例删除"
                    onChange={(val) => updateSubtask(sub.id, { allowDelete: val })}
                  >
                    <span className="text-xs">可删</span>
                  </Checkbox>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <FormField label="开始偏移(天)">
                    <Input
                      type="number"
                      disabled={readOnly}
                      value={sub.offsetStartDays}
                      onChange={(e) =>
                        updateSubtask(sub.id, {
                          offsetStartDays: Number.parseInt(e.target.value, 10) || 0,
                        })
                      }
                      className="h-8 text-xs"
                    />
                  </FormField>
                  <FormField label="工期(天)">
                    <Input
                      type="number"
                      min={0}
                      disabled={readOnly}
                      value={sub.durationDays}
                      onChange={(e) =>
                        updateSubtask(sub.id, {
                          durationDays: Math.max(0, Number.parseInt(e.target.value, 10) || 0),
                        })
                      }
                      className="h-8 text-xs"
                    />
                  </FormField>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'events' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-ink-0">
                节点事件（{node.events.length}）
              </h4>
              {!readOnly ? (
                <div className="flex items-center gap-1.5">
                  <Select
                    aria-label="新增事件类型"
                    value={newEventKind}
                    onChange={(e) =>
                      setNewEventKind(pickEnum(e.target.value, EVENT_KIND_LIST, 'set_status'))
                    }
                    className="h-7 text-xs"
                  >
                    <option value="set_status">设置状态</option>
                    <option value="set_field">更新字段</option>
                    <option value="fallback_assignee">兜底负责人</option>
                    <option value="lock_fields">锁定字段</option>
                  </Select>
                  <Button variant="primary-soft" size="sm" onClick={addEvent} className="h-7 px-2">
                    <Plus className="w-3.5 h-3.5" />
                  </Button>
                </div>
              ) : (
                <Badge tone="neutral">{node.events.length}</Badge>
              )}
            </div>

            {node.events.length === 0 && (
              <div className="py-6 text-center text-xs text-ink-2 border border-dashed border-border-control rounded-[6px]">
                暂无节点事件
              </div>
            )}

            {node.events.map((ev, idx) => (
              <div key={idx} className="p-3 rounded-[6px] border border-border-card bg-canvas-subtle space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge tone="neutral">{ev.kind}</Badge>
                  <div className="flex items-center gap-1">
                    <Select
                      aria-label="触发时机"
                      disabled={readOnly}
                      value={ev.trigger}
                      onChange={(e) =>
                        updateEventAt(idx, {
                          ...ev,
                          trigger: pickEnum(e.target.value, EVENT_TRIGGER_LIST, 'on_complete'),
                        })
                      }
                      className="h-6 text-xs"
                    >
                      <option value="on_enter">进入时</option>
                      <option value="on_complete">完成时</option>
                    </Select>
                    {!readOnly && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-danger hover:bg-danger-bg"
                        aria-label="删除事件"
                        onClick={() => removeEventAt(idx)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
                {ev.kind === 'set_status' && (
                  <Input
                    aria-label="目标状态值"
                    disabled={readOnly}
                    value={ev.statusValue}
                    onChange={(e) => updateEventAt(idx, { ...ev, statusValue: e.target.value })}
                    placeholder="状态值"
                    className="h-8 text-xs"
                  />
                )}
                {ev.kind === 'set_field' && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <Select
                      aria-label="目标字段"
                      disabled={readOnly}
                      value={ev.fieldKey}
                      onChange={(e) => updateEventAt(idx, { ...ev, fieldKey: e.target.value })}
                      className="h-8 text-xs"
                    >
                      {fields.map((f) => (
                        <option key={f.id} value={f.fieldKey}>
                          {f.label}
                        </option>
                      ))}
                    </Select>
                    <Input
                      aria-label="写入值"
                      disabled={readOnly}
                      value={typeof ev.value === 'string' ? ev.value : String(ev.value ?? '')}
                      onChange={(e) => updateEventAt(idx, { ...ev, value: e.target.value })}
                      className="h-8 text-xs"
                    />
                  </div>
                )}
                {ev.kind === 'fallback_assignee' && (
                  <ChipMultiSelect
                    ariaLabel="兜底负责人"
                    options={userOptions}
                    value={ev.userIds}
                    disabled={readOnly}
                    onChange={(next) => updateEventAt(idx, { ...ev, userIds: next })}
                  />
                )}
                {ev.kind === 'lock_fields' && (
                  <ChipMultiSelect
                    ariaLabel="锁定字段"
                    options={fieldOptions}
                    value={ev.fieldKeys}
                    disabled={readOnly}
                    onChange={(next) => updateEventAt(idx, { ...ev, fieldKeys: next })}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 底部固定吸底保存栏 */}
      <div
        data-testid="node-drawer-footer"
        className="px-4 py-2.5 border-t border-border bg-surface flex items-center justify-between gap-2 shrink-0"
      >
        <div className="flex items-center gap-1.5 min-w-0 text-xs">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              readOnly ? 'bg-[#8F959E]' : isDirty ? 'bg-[#F2B705]' : 'bg-[#3BB346]'
            }`}
            aria-hidden="true"
          />
          <span className={isDirty && !readOnly ? 'text-[#8A6D00] font-medium truncate' : 'text-ink-2 truncate'}>
            {readOnly ? '只读历史版本' : isDirty ? '有未保存修改' : '已同步草稿'}
          </span>
        </div>
        {!readOnly && (
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              size="sm"
              className="h-8 px-2.5 text-xs"
              disabled={!isDirty}
              onClick={handleResetDraft}
            >
              <RotateCcw className="w-3 h-3" /> 重置
            </Button>
            <Button
              variant="primary"
              size="sm"
              className="h-8 px-3 text-xs"
              onClick={handleApplyChanges}
            >
              应用修改
            </Button>
          </div>
        )}
      </div>
    </aside>
  );
}
