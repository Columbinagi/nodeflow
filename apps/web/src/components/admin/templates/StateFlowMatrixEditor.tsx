import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Grid2x2,
  List,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  validateTemplateVersion,
  type EdgeDef,
  type FieldDef,
  type NodeDef,
  type NodeFormFieldRef,
  type RoleDef,
  type TemplateVersion,
} from '@nodeflow/domain';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  ChipMultiSelect,
  FormField,
  Input,
  Select,
} from '../../ui';
import { cn } from '../../../lib/utils';
import { BlueBarSectionTitle, pickEnum } from '../AdminShared';
import { createNewNode, makeTempId, removeNodeFromVersion } from './templateDraftHelpers';

type StateKind = 'start' | 'process' | 'archive';
type EditorView = 'list' | 'matrix';

const STATE_KIND_LIST: ReadonlyArray<StateKind> = ['start', 'process', 'archive'];

const STATE_KIND_META: Record<
  StateKind,
  { label: string; badgeTone: 'blue' | 'amber' | 'green'; fill: string; stroke: string; text: string }
> = {
  start: { label: '起始', badgeTone: 'blue', fill: '#EEF2FD', stroke: '#3250EB', text: '#192BA4' },
  process: { label: '过程', badgeTone: 'amber', fill: '#FEF3EB', stroke: '#F57A00', text: '#D26700' },
  archive: { label: '归档', badgeTone: 'green', fill: '#EEFBF1', stroke: '#34C724', text: '#25772F' },
};

function asStateKind(kind: NodeDef['nodeKind']): StateKind {
  if (kind === 'start' || kind === 'archive') return kind;
  return 'process';
}

export interface StateFlowMatrixEditorProps {
  version: TemplateVersion;
  fields: FieldDef[];
  roles: RoleDef[];
  readOnly: boolean;
  onChangeVersion: (next: TemplateVersion) => void;
}

export function StateFlowMatrixEditor({
  version,
  fields,
  roles,
  readOnly,
  onChangeVersion,
}: StateFlowMatrixEditorProps) {
  const [view, setView] = useState<EditorView>('list');
  const [selectedStateId, setSelectedStateId] = useState<string | undefined>(version.nodes[0]?.id);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | undefined>(undefined);
  const [expandedEdgeId, setExpandedEdgeId] = useState<string | undefined>(undefined);
  const [newTargetStateId, setNewTargetStateId] = useState('');

  const states = version.nodes;
  const edges = version.edges.filter((e) => e.edgeKind === 'state_transition');

  const edgeByPair = useMemo(() => {
    const map = new Map<string, EdgeDef>();
    for (const e of edges) {
      map.set(`${e.sourceNodeId}->${e.targetNodeId}`, e);
    }
    return map;
  }, [edges]);

  const roleNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of roles) map.set(r.id, r.name);
    return map;
  }, [roles]);

  const stateById = useMemo(() => {
    const map = new Map<string, NodeDef>();
    for (const s of states) map.set(s.id, s);
    return map;
  }, [states]);

  const validation = useMemo(() => validateTemplateVersion(version, 'state_flow'), [version]);
  const deadEndWarnings = validation.warnings.filter((w) => w.code === 'FSM_DEAD_END_STATE');
  const deadEndIds = useMemo(
    () => new Set(deadEndWarnings.map((w) => w.nodeId).filter(Boolean)),
    [deadEndWarnings],
  );

  // 列表视图默认选中首个状态
  const activeState = states.find((s) => s.id === selectedStateId) ?? states[0];
  const selectedEdge = edges.find((e) => e.id === selectedEdgeId);

  const toggleTransition = (sourceId: string, targetId: string, checked: boolean) => {
    if (sourceId === targetId) return;
    const key = `${sourceId}->${targetId}`;
    const existing = edgeByPair.get(key);
    if (checked && !existing) {
      const src = stateById.get(sourceId);
      const dst = stateById.get(targetId);
      const newEdge: EdgeDef = {
        id: makeTempId('tr'),
        versionId: version.id,
        sourceNodeId: sourceId,
        targetNodeId: targetId,
        edgeKind: 'state_transition',
        label: src && dst ? `${src.name} → ${dst.name}` : '流转',
        transitionFormFields: [],
        sortOrder: version.edges.length,
      };
      onChangeVersion({ ...version, edges: [...version.edges, newEdge] });
    } else if (!checked && existing) {
      onChangeVersion({ ...version, edges: version.edges.filter((e) => e.id !== existing.id) });
      if (selectedEdgeId === existing.id) setSelectedEdgeId(undefined);
      if (expandedEdgeId === existing.id) setExpandedEdgeId(undefined);
    }
  };

  const addState = (kind: StateKind) => {
    const created = createNewNode(version, kind, {
      name: kind === 'start' ? '新建起始状态' : kind === 'archive' ? '新建归档状态' : '新建过程状态',
    });
    onChangeVersion({ ...version, nodes: [...version.nodes, created] });
    setSelectedStateId(created.id);
    setSelectedEdgeId(undefined);
  };

  const updateState = (stateId: string, patch: Partial<NodeDef>) => {
    onChangeVersion({
      ...version,
      nodes: version.nodes.map((n) => (n.id === stateId ? { ...n, ...patch } : n)),
    });
  };

  const deleteState = (stateId: string) => {
    onChangeVersion(removeNodeFromVersion(version, stateId));
    if (selectedStateId === stateId) setSelectedStateId(undefined);
    if (
      selectedEdge &&
      (selectedEdge.sourceNodeId === stateId || selectedEdge.targetNodeId === stateId)
    ) {
      setSelectedEdgeId(undefined);
    }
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
    if (selectedEdgeId === edgeId) setSelectedEdgeId(undefined);
    if (expandedEdgeId === edgeId) setExpandedEdgeId(undefined);
  };

  const moveOutgoingEdge = (sourceId: string, edgeId: string, dir: -1 | 1) => {
    const outgoing = edges
      .filter((e) => e.sourceNodeId === sourceId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const idx = outgoing.findIndex((e) => e.id === edgeId);
    const targetIdx = idx + dir;
    if (idx < 0 || targetIdx < 0 || targetIdx >= outgoing.length) return;
    const swapped = [...outgoing];
    const tmp = swapped[idx]!;
    swapped[idx] = swapped[targetIdx]!;
    swapped[targetIdx] = tmp;

    const orderMap = new Map<string, number>();
    swapped.forEach((e, i) => orderMap.set(e.id, i));
    onChangeVersion({
      ...version,
      edges: version.edges.map((e) =>
        orderMap.has(e.id) ? { ...e, sortOrder: orderMap.get(e.id)! } : e,
      ),
    });
  };

  const toggleTransitionField = (edge: EdgeDef, fieldKey: string, checked: boolean) => {
    if (checked) {
      if (edge.transitionFormFields.some((f) => f.fieldKey === fieldKey)) return;
      const next: NodeFormFieldRef[] = [
        ...edge.transitionFormFields,
        { fieldKey, required: false, readOnly: false },
      ];
      updateEdge(edge.id, { transitionFormFields: next });
    } else {
      updateEdge(edge.id, {
        transitionFormFields: edge.transitionFormFields.filter((f) => f.fieldKey !== fieldKey),
      });
    }
  };

  const updateTransitionField = (
    edge: EdgeDef,
    fieldKey: string,
    patch: Partial<NodeFormFieldRef>,
  ) => {
    updateEdge(edge.id, {
      transitionFormFields: edge.transitionFormFields.map((f) =>
        f.fieldKey === fieldKey ? { ...f, ...patch } : f,
      ),
    });
  };

  const roleOptions = roles.map((r) => ({ value: r.id, label: r.name }));

  const activeOutgoingEdges = activeState
    ? edges
        .filter((e) => e.sourceNodeId === activeState.id)
        .sort((a, b) => a.sortOrder - b.sortOrder)
    : [];

  const availableTargets = activeState
    ? states.filter(
        (s) => s.id !== activeState.id && !edgeByPair.has(`${activeState.id}->${s.id}`),
      )
    : [];

  const handleAddTargetTransition = () => {
    if (!activeState || !newTargetStateId) return;
    toggleTransition(activeState.id, newTargetStateId, true);
    setNewTargetStateId('');
  };

  // SVG 预览图布局计算（仅矩阵辅助视图使用）
  const nodeW = 128;
  const nodeH = 44;
  const gapX = 56;
  const padX = 36;
  const centerY = 92;
  const svgW = Math.max(
    560,
    padX * 2 + states.length * nodeW + Math.max(0, states.length - 1) * gapX,
  );
  const svgH = 184;

  const posMap = new Map<string, { x: number; y: number; cx: number; cy: number; idx: number }>();
  states.forEach((s, idx) => {
    const x = padX + idx * (nodeW + gapX);
    const y = centerY - nodeH / 2;
    posMap.set(s.id, { x, y, cx: x + nodeW / 2, cy: centerY, idx });
  });

  return (
    <div className="h-full min-h-[540px] flex flex-col gap-3 min-w-0">
      {/* 顶部简洁操作栏 */}
      <div className="h-10 shrink-0 px-4 bg-surface border border-border-card rounded-[6px] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-ink-0">
          <span className="font-semibold">状态流配置</span>
          <span className="text-xs text-ink-2">共 {states.length} 个状态 · {edges.length} 条流转规则</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="ghost"
            size="sm"
            className="h-8 text-xs"
            onClick={() => {
              setView((prev) => (prev === 'list' ? 'matrix' : 'list'));
              setSelectedEdgeId(undefined);
            }}
          >
            {view === 'list' ? (
              <>
                <Grid2x2 className="w-3.5 h-3.5" /> 查看流转矩阵
              </>
            ) : (
              <>
                <List className="w-3.5 h-3.5" /> 返回列表配置
              </>
            )}
          </Button>
          {!readOnly && (
            <Button
              variant="primary-soft"
              size="sm"
              className="h-8"
              onClick={() => addState('process')}
            >
              <Plus className="w-3.5 h-3.5" /> 新增状态
            </Button>
          )}
        </div>
      </div>

      {/* 校验提示 */}
      {(validation.errors.length > 0 || validation.warnings.length > 0) && (
        <div className="space-y-1.5 shrink-0">
          {validation.errors.map((err, idx) => (
            <Alert key={`err-${idx}`} tone="error" title="状态流校验错误">
              {err.message}
            </Alert>
          ))}
          {deadEndWarnings.length > 0 && (
            <Alert tone="warning" title="检测到死胡同状态">
              {deadEndWarnings.map((w) => w.message).join('；')}
            </Alert>
          )}
          {validation.warnings
            .filter((w) => w.code === 'FSM_NO_ARCHIVE')
            .map((w, idx) => (
              <Alert key={`warn-${idx}`} tone="warning" title="提示">
                {w.message}
              </Alert>
            ))}
        </div>
      )}

      {view === 'list' ? (
        /* 主界面：左 60% 状态列表表格 + 右 40% 状态流转与表单配置面板 */
        <div className="flex-1 min-h-0 flex gap-4 min-w-0 items-stretch">
          {/* 左 60% 状态列表表格 */}
          <div className="flex-[3] min-w-0 bg-surface border border-border-card rounded-[6px] flex flex-col overflow-hidden">
            <div className="overflow-auto flex-1">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-canvas-subtle border-b border-border text-xs font-semibold text-ink-1">
                    <th className="px-4 py-2.5 text-left whitespace-nowrap">状态名称</th>
                    <th className="px-3 py-2.5 text-left whitespace-nowrap">授权角色</th>
                    <th className="px-3 py-2.5 text-left whitespace-nowrap">状态类型</th>
                    <th className="px-3 py-2.5 text-left whitespace-nowrap">流转表单</th>
                    <th className="px-3 py-2.5 text-left whitespace-nowrap">流转至</th>
                  </tr>
                </thead>
                <tbody>
                  {states.map((row) => {
                    const rowKind = asStateKind(row.nodeKind);
                    const rowMeta = STATE_KIND_META[rowKind];
                    const isActive = activeState?.id === row.id;
                    const isDeadEnd = deadEndIds.has(row.id);
                    const outgoing = edges
                      .filter((e) => e.sourceNodeId === row.id)
                      .sort((a, b) => a.sortOrder - b.sortOrder);
                    const formFieldTotal = outgoing.reduce(
                      (sum, e) => sum + e.transitionFormFields.length,
                      0,
                    );
                    const roleNames = row.assigneeRule.roleIds
                      .map((id) => roleNameById.get(id) ?? id)
                      .filter(Boolean);

                    return (
                      <tr
                        key={row.id}
                        onClick={() => {
                          setSelectedStateId(row.id);
                          setSelectedEdgeId(undefined);
                        }}
                        className={cn(
                          'border-b border-border cursor-pointer transition-colors',
                          isActive ? 'bg-primary-light' : 'hover:bg-fill-0',
                        )}
                      >
                        <td className="px-4 py-3 align-middle">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-medium text-ink-0 truncate">{row.name}</span>
                            <span className="text-xs font-mono text-ink-2 shrink-0">
                              {row.nodeCode}
                            </span>
                            {isDeadEnd && (
                              <AlertTriangle
                                className="w-3.5 h-3.5 text-warning shrink-0"
                                aria-label="死胡同状态"
                              />
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3 align-middle text-xs text-ink-1">
                          {roleNames.length > 0 ? roleNames.join('、') : '不限角色'}
                        </td>
                        <td className="px-3 py-3 align-middle">
                          <Badge tone={rowMeta.badgeTone}>{rowMeta.label}</Badge>
                        </td>
                        <td className="px-3 py-3 align-middle text-xs text-ink-1 whitespace-nowrap">
                          {formFieldTotal > 0 ? `${formFieldTotal} 个字段` : '未配置'}
                        </td>
                        <td className="px-3 py-3 align-middle">
                          {outgoing.length === 0 ? (
                            <span className="text-xs text-ink-2">—</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {outgoing.map((e) => {
                                const target = stateById.get(e.targetNodeId);
                                return (
                                  <Badge key={e.id} tone="neutral">
                                    {target?.name ?? e.targetNodeId}
                                  </Badge>
                                );
                              })}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* 右 40% 状态流转与表单配置面板 */}
          <aside
            aria-label="状态配置面板"
            className="flex-[2] min-w-[320px] max-w-[480px] bg-surface border border-border-card rounded-[6px] flex flex-col min-h-0 overflow-hidden"
          >
            {activeState ? (
              <>
                <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sm font-semibold text-ink-0 truncate">
                      {activeState.name}
                    </span>
                    <Badge tone={STATE_KIND_META[asStateKind(activeState.nodeKind)].badgeTone}>
                      {STATE_KIND_META[asStateKind(activeState.nodeKind)].label}
                    </Badge>
                  </div>
                  {!readOnly && states.length > 1 && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-danger hover:bg-danger-bg shrink-0"
                      aria-label={`删除状态 ${activeState.name}`}
                      onClick={() => deleteState(activeState.id)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>

                <div className="flex-1 min-h-0 overflow-auto p-4 space-y-4">
                  {/* 基础属性 */}
                  <div className="space-y-3">
                    <BlueBarSectionTitle>状态基础属性</BlueBarSectionTitle>
                    <FormField label="状态名称">
                      <Input
                        aria-label="状态名称"
                        disabled={readOnly}
                        value={activeState.name}
                        onChange={(e) => updateState(activeState.id, { name: e.target.value })}
                        className="h-8 text-sm"
                      />
                    </FormField>
                    <div className="grid grid-cols-2 gap-3">
                      <FormField label="状态 ID（只读）">
                        <Input
                          aria-label="状态 ID"
                          disabled
                          readOnly
                          value={activeState.id}
                          className="h-8 font-mono text-xs bg-fill-0 text-ink-2"
                        />
                      </FormField>
                      <FormField label="状态编码">
                        <Input
                          aria-label="状态编码"
                          disabled={readOnly}
                          value={activeState.nodeCode}
                          onChange={(e) => updateState(activeState.id, { nodeCode: e.target.value })}
                          className="h-8 font-mono text-xs"
                        />
                      </FormField>
                    </div>
                    <FormField label="状态类型">
                      <Select
                        aria-label="状态类别"
                        disabled={readOnly}
                        value={asStateKind(activeState.nodeKind)}
                        onChange={(e) =>
                          updateState(activeState.id, {
                            nodeKind: pickEnum(e.target.value, STATE_KIND_LIST, 'process'),
                          })
                        }
                        className="w-full h-8 text-xs"
                      >
                        <option value="start">起始（start）</option>
                        <option value="process">过程（process）</option>
                        <option value="archive">归档（archive）</option>
                      </Select>
                    </FormField>
                    <FormField label="授权角色">
                      <ChipMultiSelect
                        ariaLabel="授权操作角色"
                        options={roleOptions}
                        value={activeState.assigneeRule.roleIds}
                        disabled={readOnly}
                        onChange={(next) =>
                          updateState(activeState.id, {
                            assigneeRule: { ...activeState.assigneeRule, roleIds: next },
                          })
                        }
                      />
                    </FormField>
                  </div>

                  {/* 可流转至下列状态 */}
                  <div className="pt-4 border-t border-border space-y-3">
                    <BlueBarSectionTitle
                      trailing={<span className="text-xs text-ink-2">顺序即前台按钮顺序</span>}
                    >
                      可流转至下列状态（{activeOutgoingEdges.length}）
                    </BlueBarSectionTitle>

                    {activeOutgoingEdges.length === 0 ? (
                      <div className="p-4 text-center text-xs text-ink-2 border border-dashed border-border-control rounded-[6px]">
                        暂无出边流转规则
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {activeOutgoingEdges.map((edge, idx) => {
                          const target = stateById.get(edge.targetNodeId);
                          const isExpanded = expandedEdgeId === edge.id;
                          return (
                            <div
                              key={edge.id}
                              className="rounded-[6px] border border-border-card bg-canvas-subtle overflow-hidden"
                            >
                              <div className="px-3 py-2 flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedEdgeId(isExpanded ? undefined : edge.id)
                                  }
                                  className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
                                  aria-expanded={isExpanded}
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-ink-2 shrink-0" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 text-ink-2 shrink-0" />
                                  )}
                                  <span className="text-sm font-medium text-ink-0 truncate">
                                    {target?.name ?? edge.targetNodeId}
                                  </span>
                                  {target && (
                                    <Badge
                                      tone={STATE_KIND_META[asStateKind(target.nodeKind)].badgeTone}
                                    >
                                      {STATE_KIND_META[asStateKind(target.nodeKind)].label}
                                    </Badge>
                                  )}
                                  {edge.transitionFormFields.length > 0 && (
                                    <Badge tone="blue">
                                      {edge.transitionFormFields.length} 表单项
                                    </Badge>
                                  )}
                                </button>

                                {!readOnly && (
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-6 w-6"
                                      aria-label="上移流转顺序"
                                      disabled={idx === 0}
                                      onClick={() =>
                                        moveOutgoingEdge(activeState.id, edge.id, -1)
                                      }
                                    >
                                      <ArrowUp className="w-3.5 h-3.5" />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-6 w-6"
                                      aria-label="下移流转顺序"
                                      disabled={idx === activeOutgoingEdges.length - 1}
                                      onClick={() =>
                                        moveOutgoingEdge(activeState.id, edge.id, 1)
                                      }
                                    >
                                      <ArrowDown className="w-3.5 h-3.5" />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-6 w-6 text-danger hover:bg-danger-bg"
                                      aria-label={`移除流转至 ${target?.name ?? edge.targetNodeId}`}
                                      onClick={() => removeEdge(edge.id)}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </Button>
                                  </div>
                                )}
                              </div>

                              {isExpanded && (
                                <div className="px-3 pb-3 pt-2 border-t border-border bg-surface space-y-2.5">
                                  <FormField label="流转动作名称">
                                    <Input
                                      aria-label="流转动作名称"
                                      disabled={readOnly}
                                      value={edge.label ?? ''}
                                      onChange={(e) =>
                                        updateEdge(edge.id, { label: e.target.value })
                                      }
                                      placeholder="如 提交复核 / 打回修改"
                                      className="h-8 text-xs"
                                    />
                                  </FormField>
                                  <div className="space-y-1.5">
                                    <div className="text-xs font-medium text-ink-1">
                                      流转表单字段
                                    </div>
                                    {fields.length === 0 ? (
                                      <div className="text-xs text-ink-2">
                                        当前类型暂无字段定义
                                      </div>
                                    ) : (
                                      <div className="space-y-1">
                                        {fields.map((field) => {
                                          const ref = edge.transitionFormFields.find(
                                            (f) => f.fieldKey === field.fieldKey,
                                          );
                                          const checked = ref !== undefined;
                                          return (
                                            <div
                                              key={field.id}
                                              className="px-2.5 py-1.5 rounded-[3px] border border-border-card bg-canvas-subtle flex items-center justify-between gap-2"
                                            >
                                              <Checkbox
                                                checked={checked}
                                                disabled={readOnly}
                                                label={`流转字段 ${field.label}`}
                                                onChange={(val) =>
                                                  toggleTransitionField(edge, field.fieldKey, val)
                                                }
                                              >
                                                <span className="text-xs text-ink-0">
                                                  {field.label}
                                                </span>
                                              </Checkbox>
                                              {checked && ref && (
                                                <Checkbox
                                                  checked={ref.required}
                                                  disabled={readOnly}
                                                  label={`${field.label} 流转必填`}
                                                  onChange={(val) =>
                                                    updateTransitionField(edge, field.fieldKey, {
                                                      required: val,
                                                    })
                                                  }
                                                >
                                                  <span className="text-xs">必填</span>
                                                </Checkbox>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {!readOnly && availableTargets.length > 0 && (
                      <div className="flex items-center gap-2 pt-1">
                        <Select
                          allowClear
                          placeholder="选择目标状态"
                          aria-label="添加目标状态"
                          value={newTargetStateId}
                          onChange={(e) => setNewTargetStateId(e.target.value)}
                          className="flex-1 h-8 text-xs min-w-0"
                        >
                          {availableTargets.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}（{STATE_KIND_META[asStateKind(s.nodeKind)].label}）
                            </option>
                          ))}
                        </Select>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={!newTargetStateId}
                          onClick={handleAddTargetTransition}
                          className="h-8"
                        >
                          <Plus className="w-3.5 h-3.5" /> 添加
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center p-6 text-sm text-ink-2">
                请先在左侧选择或新增一个状态
              </div>
            )}
          </aside>
        </div>
      ) : (
        /* 辅助视图：状态迁移预览图 + 状态-出边矩阵表格 */
        <div className="flex-1 min-h-0 flex gap-3 min-w-0 items-stretch">
          <div className="flex-1 min-w-0 flex flex-col gap-3 min-h-0">
            <div className="bg-surface border border-border-card rounded-[6px] overflow-hidden shrink-0">
              <div className="px-4 py-2 border-b border-border flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-ink-0">状态迁移预览图</div>
                <div className="flex items-center gap-3 text-xs text-ink-2">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-[3px] bg-primary-light border border-primary" />{' '}
                    起始
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-[3px] bg-warning-bg border border-warning" />{' '}
                    过程
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-[3px] bg-success-bg border border-success" />{' '}
                    归档
                  </span>
                </div>
              </div>
              <div className="overflow-x-auto bg-canvas-subtle">
                <svg
                  width={svgW}
                  height={svgH}
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  role="img"
                  aria-label="状态流迁移预览图"
                  className="block"
                >
                  <defs>
                    <marker
                      id="fsm-arrow"
                      markerWidth="8"
                      markerHeight="6"
                      refX="7"
                      refY="3"
                      orient="auto"
                    >
                      <polygon points="0 0, 8 3, 0 6" fill="#8F959E" />
                    </marker>
                    <marker
                      id="fsm-arrow-hl"
                      markerWidth="8"
                      markerHeight="6"
                      refX="7"
                      refY="3"
                      orient="auto"
                    >
                      <polygon points="0 0, 8 3, 0 6" fill="#3250EB" />
                    </marker>
                  </defs>

                  {edges.map((e) => {
                    const a = posMap.get(e.sourceNodeId);
                    const b = posMap.get(e.targetNodeId);
                    if (!a || !b) return null;
                    const isHighlighted =
                      selectedStateId === e.sourceNodeId || selectedEdgeId === e.id;
                    const span = b.idx - a.idx;
                    let d: string;
                    if (span === 1) {
                      d = `M ${a.x + nodeW} ${centerY} L ${b.x - 2} ${centerY}`;
                    } else if (span > 1) {
                      const archY = Math.max(16, centerY - nodeH / 2 - 26 - (span - 1) * 12);
                      d = `M ${a.cx} ${a.y} Q ${(a.cx + b.cx) / 2} ${archY} ${b.cx} ${b.y - 2}`;
                    } else {
                      const dist = Math.abs(span);
                      const archY = Math.min(svgH - 12, centerY + nodeH / 2 + 28 + (dist - 1) * 12);
                      d = `M ${a.cx} ${a.y + nodeH} Q ${(a.cx + b.cx) / 2} ${archY} ${b.cx} ${b.y + nodeH + 2}`;
                    }
                    return (
                      <path
                        key={e.id}
                        d={d}
                        fill="none"
                        stroke={isHighlighted ? '#3250EB' : '#8F959E'}
                        strokeWidth={isHighlighted ? 2 : 1.4}
                        strokeDasharray={span < 0 ? '4 3' : undefined}
                        markerEnd={isHighlighted ? 'url(#fsm-arrow-hl)' : 'url(#fsm-arrow)'}
                        className="cursor-pointer transition-colors"
                        onClick={() => {
                          setSelectedEdgeId(e.id);
                          setSelectedStateId(undefined);
                        }}
                      />
                    );
                  })}

                  {states.map((s) => {
                    const pos = posMap.get(s.id);
                    if (!pos) return null;
                    const kind = asStateKind(s.nodeKind);
                    const meta = STATE_KIND_META[kind];
                    const isSel = selectedStateId === s.id;
                    const isDeadEnd = deadEndIds.has(s.id);
                    return (
                      <g
                        key={s.id}
                        transform={`translate(${pos.x}, ${pos.y})`}
                        className="cursor-pointer"
                        onClick={() => {
                          setSelectedStateId(s.id);
                          setSelectedEdgeId(undefined);
                        }}
                      >
                        <rect
                          width={nodeW}
                          height={nodeH}
                          rx={6}
                          fill={meta.fill}
                          stroke={isSel ? '#192BA4' : isDeadEnd ? '#F54A45' : meta.stroke}
                          strokeWidth={isSel ? 2.2 : 1.2}
                        />
                        <text
                          x={10}
                          y={17}
                          fontSize={12}
                          fontWeight={500}
                          fill={meta.text}
                          fontFamily="monospace"
                        >
                          {s.nodeCode}
                        </text>
                        <text x={10} y={35} fontSize={12} fontWeight={600} fill="#1F2329">
                          {s.name.length > 7 ? `${s.name.slice(0, 7)}…` : s.name}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>

            <div className="bg-surface border border-border-card rounded-[6px] overflow-hidden flex-1 flex flex-col min-h-0">
              <div className="px-4 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div>
                  <div className="text-sm font-semibold text-ink-0">状态-出边流转矩阵</div>
                  <div className="text-xs text-ink-2">
                    行 = 来源状态，列 = 目标状态；勾选即可开通迁移边
                  </div>
                </div>
                {!readOnly && (
                  <div className="flex items-center gap-1.5">
                    <Button variant="secondary" size="sm" className="h-8" onClick={() => addState('process')}>
                      <Plus className="w-3.5 h-3.5" /> 过程状态
                    </Button>
                    <Button variant="secondary" size="sm" className="h-8" onClick={() => addState('archive')}>
                      <Plus className="w-3.5 h-3.5" /> 归档状态
                    </Button>
                  </div>
                )}
              </div>

              <div className="overflow-auto flex-1">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-canvas-subtle border-b border-border">
                      <th className="sticky left-0 z-10 bg-canvas-subtle px-3 py-2 text-left font-semibold text-ink-1 border-r border-border min-w-[160px]">
                        来源 \ 目标
                      </th>
                      {states.map((col) => {
                        const meta = STATE_KIND_META[asStateKind(col.nodeKind)];
                        return (
                          <th
                            key={col.id}
                            className="px-2.5 py-2 text-center font-medium text-ink-0 min-w-[116px] border-r border-border"
                          >
                            <div className="font-mono text-xs text-ink-2">{col.nodeCode}</div>
                            <div className="truncate max-w-[110px] mx-auto">{col.name}</div>
                            <Badge tone={meta.badgeTone} className="mt-1">
                              {meta.label}
                            </Badge>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {states.map((row) => {
                      const rowKind = asStateKind(row.nodeKind);
                      const rowMeta = STATE_KIND_META[rowKind];
                      const isDeadEnd = deadEndIds.has(row.id);
                      return (
                        <tr key={row.id} className="border-b border-border hover:bg-fill-0">
                          <td className="sticky left-0 z-10 bg-surface px-3 py-2 border-r border-border">
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedStateId(row.id);
                                  setSelectedEdgeId(undefined);
                                }}
                                className="text-left min-w-0 flex-1"
                              >
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono text-xs font-medium text-ink-2">
                                    {row.nodeCode}
                                  </span>
                                  <Badge tone={rowMeta.badgeTone}>{rowMeta.label}</Badge>
                                  {isDeadEnd && (
                                    <AlertTriangle
                                      className="w-3.5 h-3.5 text-warning shrink-0"
                                      aria-label="死胡同状态"
                                    />
                                  )}
                                </div>
                                <div className="font-semibold text-ink-0 truncate mt-0.5">
                                  {row.name}
                                </div>
                              </button>
                            </div>
                          </td>

                          {states.map((col) => {
                            if (row.id === col.id) {
                              return (
                                <td
                                  key={col.id}
                                  className="px-2 py-2 text-center bg-fill-0 text-ink-2 border-r border-border"
                                >
                                  —
                                </td>
                              );
                            }
                            const edge = edgeByPair.get(`${row.id}->${col.id}`);
                            const checked = edge !== undefined;
                            return (
                              <td
                                key={col.id}
                                className="px-2 py-2 text-center border-r border-border align-middle"
                              >
                                <div className="inline-flex flex-col items-center gap-1">
                                  <Checkbox
                                    checked={checked}
                                    disabled={readOnly}
                                    label={`${row.name} 到 ${col.name}`}
                                    onChange={(val) => toggleTransition(row.id, col.id, val)}
                                  >
                                    <span className="sr-only">
                                      {row.name} 到 {col.name}
                                    </span>
                                  </Checkbox>
                                  {edge && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedEdgeId(edge.id);
                                        setSelectedStateId(undefined);
                                      }}
                                      className="text-xs font-medium text-primary hover:underline whitespace-nowrap"
                                    >
                                      配表单
                                      {edge.transitionFormFields.length > 0
                                        ? `(${edge.transitionFormFields.length})`
                                        : ''}
                                    </button>
                                  )}
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {selectedEdge && (
            <aside
              aria-label="流转边属性抽屉"
              className="w-[340px] max-w-full shrink-0 bg-surface border border-border-card rounded-[6px] flex flex-col min-h-0 overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2">
                <div className="text-sm font-semibold text-ink-0 truncate">流转边与表单配置</div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  aria-label="关闭抽屉"
                  onClick={() => setSelectedEdgeId(undefined)}
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
              <div className="flex-1 min-h-0 overflow-auto p-4 space-y-3">
                <div className="p-2.5 rounded-[6px] bg-canvas-subtle border border-border-card text-xs text-ink-1">
                  {stateById.get(selectedEdge.sourceNodeId)?.name ?? selectedEdge.sourceNodeId}
                  {' → '}
                  {stateById.get(selectedEdge.targetNodeId)?.name ?? selectedEdge.targetNodeId}
                </div>
                <FormField label="流转动作名称">
                  <Input
                    aria-label="流转动作名称"
                    disabled={readOnly}
                    value={selectedEdge.label ?? ''}
                    onChange={(e) => updateEdge(selectedEdge.id, { label: e.target.value })}
                    placeholder="如 提交复核 / 打回修改"
                    className="h-8 text-xs"
                  />
                </FormField>
                <div className="space-y-2 pt-2 border-t border-border">
                  <div className="text-xs font-semibold text-ink-0">流转弹窗字段</div>
                  {fields.length === 0 ? (
                    <div className="text-xs text-ink-2">当前类型暂无字段定义</div>
                  ) : (
                    <div className="space-y-1.5">
                      {fields.map((field) => {
                        const ref = selectedEdge.transitionFormFields.find(
                          (f) => f.fieldKey === field.fieldKey,
                        );
                        const checked = ref !== undefined;
                        return (
                          <div
                            key={field.id}
                            className="p-2 rounded-[3px] border border-border-card bg-canvas-subtle flex items-center justify-between gap-2"
                          >
                            <Checkbox
                              checked={checked}
                              disabled={readOnly}
                              label={`流转字段 ${field.label}`}
                              onChange={(val) =>
                                toggleTransitionField(selectedEdge, field.fieldKey, val)
                              }
                            >
                              <span className="text-xs text-ink-0">{field.label}</span>
                            </Checkbox>
                            {checked && ref && (
                              <Checkbox
                                checked={ref.required}
                                disabled={readOnly}
                                label={`${field.label} 流转必填`}
                                onChange={(val) =>
                                  updateTransitionField(selectedEdge, field.fieldKey, {
                                    required: val,
                                  })
                                }
                              >
                                <span className="text-xs">必填</span>
                              </Checkbox>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
