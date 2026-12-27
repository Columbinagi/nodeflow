import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Diamond,
  Package,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DeliverableDef,
  FieldDef,
  NodeGroupDef,
  StageDef,
  TemplateVersion,
} from '@nodeflow/domain';
import { Badge, Button, ChipMultiSelect, FormField, Input, Select, Tabs, Textarea } from '../../ui';
import { cn } from '../../../lib/utils';
import { makeTempId } from './templateDraftHelpers';

type OutlineTab = 'nodes' | 'stages' | 'deliverables' | 'groups';

export interface NodeFlowOutlineSidebarProps {
  version: TemplateVersion;
  fields: FieldDef[];
  selectedNodeId?: string;
  readOnly: boolean;
  onSelectNode: (nodeId: string) => void;
  onAddNode: (kind: 'execution' | 'gate') => void;
  onChangeVersion: (next: TemplateVersion) => void;
  onClose?: () => void;
}

const OUTLINE_TABS = [
  { value: 'nodes', label: '节点' },
  { value: 'stages', label: '阶段' },
  { value: 'deliverables', label: '交付物' },
  { value: 'groups', label: '并行组' },
] as const;

export function NodeFlowOutlineSidebar({
  version,
  fields,
  selectedNodeId,
  readOnly,
  onSelectNode,
  onAddNode,
  onChangeVersion,
  onClose,
}: NodeFlowOutlineSidebarProps) {
  const [tab, setTab] = useState<OutlineTab>('nodes');

  const sortedStages = [...version.stages].sort((a, b) => a.sortOrder - b.sortOrder);
  const unassignedNodes = version.nodes.filter(
    (n) => !n.stageId || !version.stages.some((s) => s.id === n.stageId),
  );

  // Stage CRUD
  const addStage = () => {
    const idx = version.stages.length + 1;
    const stage: StageDef = {
      id: makeTempId('stg'),
      code: `S${idx}`,
      name: `阶段 ${idx}`,
      summary: '',
      colorToken: '#3250EB',
      sortOrder: version.stages.length,
    };
    onChangeVersion({ ...version, stages: [...version.stages, stage] });
  };

  const updateStage = (id: string, patch: Partial<StageDef>) => {
    onChangeVersion({
      ...version,
      stages: version.stages.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    });
  };

  const moveStage = (id: string, dir: -1 | 1) => {
    const list = [...sortedStages];
    const i = list.findIndex((s) => s.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    const tmp = list[i]!;
    list[i] = list[j]!;
    list[j] = tmp;
    onChangeVersion({
      ...version,
      stages: list.map((s, idx) => ({ ...s, sortOrder: idx })),
    });
  };

  const removeStage = (id: string) => {
    onChangeVersion({
      ...version,
      stages: version.stages.filter((s) => s.id !== id),
      nodes: version.nodes.map((n) => (n.stageId === id ? { ...n, stageId: undefined } : n)),
    });
  };

  // Deliverable CRUD
  const addDeliverable = () => {
    const idx = version.deliverables.length + 1;
    const del: DeliverableDef = {
      id: makeTempId('dlv'),
      code: `D${String(idx).padStart(2, '0')}`,
      name: `交付物 ${idx}`,
      description: '',
      fieldKeys: [],
    };
    onChangeVersion({ ...version, deliverables: [...version.deliverables, del] });
  };

  const updateDeliverable = (id: string, patch: Partial<DeliverableDef>) => {
    onChangeVersion({
      ...version,
      deliverables: version.deliverables.map((d) => (d.id === id ? { ...d, ...patch } : d)),
    });
  };

  const removeDeliverable = (id: string) => {
    onChangeVersion({
      ...version,
      deliverables: version.deliverables.filter((d) => d.id !== id),
    });
  };

  // Parallel Group CRUD
  const addGroup = () => {
    const idx = version.groups.length + 1;
    const grp: NodeGroupDef = {
      id: makeTempId('grp'),
      title: `并行组 ${idx}`,
      kind: 'parallel',
      description: '',
    };
    onChangeVersion({ ...version, groups: [...version.groups, grp] });
  };

  const updateGroup = (id: string, patch: Partial<NodeGroupDef>) => {
    onChangeVersion({
      ...version,
      groups: version.groups.map((g) => (g.id === id ? { ...g, ...patch } : g)),
    });
  };

  const removeGroup = (id: string) => {
    onChangeVersion({
      ...version,
      groups: version.groups.filter((g) => g.id !== id),
      nodes: version.nodes.map((n) => (n.groupId === id ? { ...n, groupId: undefined } : n)),
    });
  };

  const fieldOptions = fields.map((f) => ({ value: f.fieldKey, label: f.label }));

  return (
    <aside
      aria-label="流程模板大纲"
      className="w-[264px] shrink-0 bg-surface border border-border-card rounded-[6px] flex flex-col min-h-0 overflow-hidden shadow-[0_8px_24px_rgba(31,35,41,0.12)]"
    >
      <div className="px-3 h-10 border-b border-border flex items-center justify-between gap-2 shrink-0">
        <span className="text-sm font-semibold text-ink-0">模板大纲</span>
        {onClose && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="关闭大纲栏"
            title="关闭大纲栏"
            onClick={onClose}
            className="h-6 w-6"
          >
            <X className="w-4 h-4" />
          </Button>
        )}
      </div>

      <div className="px-3 border-b border-border overflow-x-auto shrink-0">
        <Tabs
          items={OUTLINE_TABS}
          value={tab}
          onChange={setTab}
          ariaLabel="大纲分类"
          variant="line"
          className="w-full justify-between gap-3"
        />
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-3 space-y-3">
        {tab === 'nodes' && (
          <>
            {!readOnly && (
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="primary-soft"
                  size="sm"
                  onClick={() => onAddNode('execution')}
                  className="h-8 justify-center"
                >
                  <Plus className="w-3.5 h-3.5" /> 执行节点
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onAddNode('gate')}
                  className="h-8 justify-center"
                >
                  <Diamond className="w-3.5 h-3.5" /> 阶段门
                </Button>
              </div>
            )}

            {sortedStages.map((stage) => {
              const stageNodes = version.nodes
                .filter((n) => n.stageId === stage.id)
                .sort((a, b) => a.columnIndex - b.columnIndex || a.rowIndex - b.rowIndex);
              return (
                <div key={stage.id} className="space-y-1.5">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-xs font-semibold text-ink-1 truncate">
                      {stage.code} · {stage.name}
                    </span>
                    <Badge tone="neutral">{stageNodes.length}</Badge>
                  </div>
                  <div className="space-y-1">
                    {stageNodes.map((n) => {
                      const isGate = n.nodeKind === 'gate';
                      const active = n.id === selectedNodeId;
                      return (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => onSelectNode(n.id)}
                          className={cn(
                            'w-full text-left px-2 py-1.5 rounded-[6px] border text-xs flex items-center gap-2 transition-colors',
                            active
                              ? 'bg-primary-light border-primary text-primary font-medium'
                              : isGate
                                ? 'bg-canvas-subtle border-border-control text-ink-0 hover:bg-fill-0'
                                : 'bg-surface border-border-card text-ink-0 hover:bg-fill-0',
                          )}
                        >
                          <span
                            className={cn(
                              'px-1.5 h-5 inline-flex items-center rounded-[3px] font-mono text-xs font-medium shrink-0',
                              isGate ? 'bg-warning-bg text-warning' : 'bg-primary-light text-primary',
                            )}
                          >
                            {isGate ? '◆ ' : ''}
                            {n.nodeCode}
                          </span>
                          <span className="truncate flex-1">{n.name}</span>
                        </button>
                      );
                    })}
                    {stageNodes.length === 0 && (
                      <div className="text-xs text-ink-2 px-2 py-1">暂无节点</div>
                    )}
                  </div>
                </div>
              );
            })}

            {unassignedNodes.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-semibold text-ink-2">未分配阶段</span>
                  <Badge tone="neutral">{unassignedNodes.length}</Badge>
                </div>
                <div className="space-y-1">
                  {unassignedNodes.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => onSelectNode(n.id)}
                      className={cn(
                        'w-full text-left px-2 py-1.5 rounded-[6px] border text-xs flex items-center gap-2 transition-colors',
                        n.id === selectedNodeId
                          ? 'bg-primary-light border-primary text-primary font-medium'
                          : 'bg-surface border-border-card text-ink-0 hover:bg-fill-0',
                      )}
                    >
                      <span className="px-1.5 h-5 inline-flex items-center rounded-[3px] bg-fill-0 text-ink-1 font-mono text-xs font-medium shrink-0">
                        {n.nodeCode}
                      </span>
                      <span className="truncate">{n.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {tab === 'stages' && (
          <div className="space-y-2.5">
            {!readOnly && (
              <Button variant="primary-soft" size="sm" className="w-full h-8 justify-center" onClick={addStage}>
                <Plus className="w-3.5 h-3.5" /> 新增阶段
              </Button>
            )}
            <p className="text-xs text-ink-2 leading-snug">
              阶段仅作大纲与统计归属，不在画布中渲染容器框。
            </p>
            {sortedStages.map((stage, idx) => (
              <div key={stage.id} className="p-2.5 rounded-[6px] border border-border-card bg-canvas-subtle space-y-2">
                <div className="flex items-center gap-1.5">
                  <Input
                    aria-label="阶段编码"
                    value={stage.code}
                    disabled={readOnly}
                    onChange={(e) => updateStage(stage.id, { code: e.target.value })}
                    className="w-16 h-8 text-xs font-mono"
                  />
                  <Input
                    aria-label="阶段名称"
                    value={stage.name}
                    disabled={readOnly}
                    onChange={(e) => updateStage(stage.id, { name: e.target.value })}
                    className="flex-1 h-8 text-xs"
                  />
                </div>
                {!readOnly && (
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6"
                      aria-label="上移阶段"
                      disabled={idx === 0}
                      onClick={() => moveStage(stage.id, -1)}
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6"
                      aria-label="下移阶段"
                      disabled={idx === sortedStages.length - 1}
                      onClick={() => moveStage(stage.id, 1)}
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-danger hover:bg-danger-bg"
                      aria-label="删除阶段"
                      onClick={() => removeStage(stage.id)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'deliverables' && (
          <div className="space-y-2.5">
            {!readOnly && (
              <Button variant="primary-soft" size="sm" className="w-full h-8 justify-center" onClick={addDeliverable}>
                <Package className="w-3.5 h-3.5" /> 新增交付物
              </Button>
            )}
            {version.deliverables.length === 0 && (
              <div className="text-xs text-ink-2 text-center py-4">暂无交付物定义</div>
            )}
            {version.deliverables.map((dlv) => (
              <div key={dlv.id} className="p-2.5 rounded-[6px] border border-border-card bg-canvas-subtle space-y-2">
                <div className="flex items-center gap-1.5">
                  <Input
                    aria-label="交付物编码"
                    value={dlv.code}
                    disabled={readOnly}
                    onChange={(e) => updateDeliverable(dlv.id, { code: e.target.value })}
                    className="w-16 h-8 text-xs font-mono"
                  />
                  <Input
                    aria-label="交付物名称"
                    value={dlv.name}
                    disabled={readOnly}
                    onChange={(e) => updateDeliverable(dlv.id, { name: e.target.value })}
                    className="flex-1 h-8 text-xs"
                  />
                  {!readOnly && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-danger hover:bg-danger-bg shrink-0"
                      aria-label="删除交付物"
                      onClick={() => removeDeliverable(dlv.id)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
                <FormField label="产出节点">
                  <Select
                    allowClear
                    placeholder="未指定产出节点"
                    disabled={readOnly}
                    value={dlv.producerNodeId ?? ''}
                    onChange={(e) =>
                      updateDeliverable(dlv.id, {
                        producerNodeId: e.target.value || undefined,
                      })
                    }
                    className="w-full h-8 text-xs"
                  >
                    {version.nodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.nodeCode} {n.name}
                      </option>
                    ))}
                  </Select>
                </FormField>
                {fieldOptions.length > 0 && (
                  <FormField label="关联字段">
                    <ChipMultiSelect
                      ariaLabel={`${dlv.name} 关联字段`}
                      options={fieldOptions}
                      value={dlv.fieldKeys}
                      disabled={readOnly}
                      onChange={(next) => updateDeliverable(dlv.id, { fieldKeys: next })}
                    />
                  </FormField>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'groups' && (
          <div className="space-y-2.5">
            {!readOnly && (
              <Button variant="primary-soft" size="sm" className="w-full h-8 justify-center" onClick={addGroup}>
                <Plus className="w-3.5 h-3.5" /> 新增并行组
              </Button>
            )}
            <p className="text-xs text-ink-2 leading-snug">
              并行组会在画布上显示为虚线分组框。
            </p>
            {version.groups.length === 0 && (
              <div className="text-xs text-ink-2 text-center py-4">暂无并行组</div>
            )}
            {version.groups.map((grp) => (
              <div key={grp.id} className="p-2.5 rounded-[6px] border border-dashed border-border-control bg-canvas-subtle space-y-2">
                <div className="flex items-center gap-1.5">
                  <Input
                    aria-label="并行组标题"
                    value={grp.title}
                    disabled={readOnly}
                    onChange={(e) => updateGroup(grp.id, { title: e.target.value })}
                    className="flex-1 h-8 text-xs"
                  />
                  {!readOnly && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-danger hover:bg-danger-bg shrink-0"
                      aria-label="删除并行组"
                      onClick={() => removeGroup(grp.id)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
                <Textarea
                  aria-label="并行组说明"
                  value={grp.description ?? ''}
                  disabled={readOnly}
                  placeholder="可选说明"
                  onChange={(e) => updateGroup(grp.id, { description: e.target.value })}
                  rows={2}
                  className="text-xs"
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
