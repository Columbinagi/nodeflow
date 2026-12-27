import React, { useEffect, useMemo, useState } from 'react';
import { Database, Info, Plus, Search, Settings2, ShieldCheck } from 'lucide-react';
import type { FieldDef, WorkItemType } from '@nodeflow/domain';
import { Alert, Badge, Button, Input, Switch, Textarea } from '../ui';
import { FieldEditorDialog } from './FieldEditorDialog';
import {
  DataTypeBadge,
  EmptyState,
  FIELD_TYPE_LABELS,
} from './AdminShared';
import type { AdminActions } from './useAdminActions';
import { useActionState } from './useActionState';
import { cn } from '../../lib/utils';

export interface FieldCenterPanelProps {
  type: WorkItemType;
  fields: FieldDef[];
  /** 关联字段的目标类型候选 */
  allTypes: WorkItemType[];
  actions: Pick<AdminActions, 'saveField'>;
}

const DEFAULT_STRATEGY_LABELS: Record<string, string> = {
  init_only: '仅新建生效',
  recompute_if_untouched: '未修改则重算',
};

export function FieldCenterPanel({ type, fields, allTypes, actions }: FieldCenterPanelProps) {
  const { busy, notice, execute, clearNotice } = useActionState();
  // undefined 表示新建；null 表示弹窗关闭
  const [editing, setEditing] = useState<{ original: FieldDef | undefined } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFieldId, setSelectedFieldId] = useState<string | undefined>(fields[0]?.id);

  // 右侧侧栏即时编辑缓冲（名称与描述失焦保存）
  const selectedField =
    fields.find((f) => f.id === selectedFieldId) ?? fields[0];
  const [draftLabel, setDraftLabel] = useState(selectedField?.label ?? '');
  const [draftDesc, setDraftDesc] = useState(selectedField?.description ?? '');

  useEffect(() => {
    if (!fields.some((f) => f.id === selectedFieldId)) {
      setSelectedFieldId(fields[0]?.id);
    }
  }, [fields, selectedFieldId]);

  useEffect(() => {
    setDraftLabel(selectedField?.label ?? '');
    setDraftDesc(selectedField?.description ?? '');
  }, [selectedField?.id, selectedField?.label, selectedField?.description]);

  const filteredFields = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return fields;
    return fields.filter(
      (f) =>
        f.label.toLowerCase().includes(q) ||
        f.fieldKey.toLowerCase().includes(q) ||
        f.id.toLowerCase().includes(q),
    );
  }, [fields, searchQuery]);

  const handleToggleStatus = async (field: FieldDef) => {
    const status = field.status === 'active' ? 'disabled' : 'active';
    await execute(() =>
      actions.saveField({ ...field, status, updatedAt: new Date().toISOString() }),
    );
  };

  const handlePatchSelected = async (patch: Partial<FieldDef>) => {
    if (!selectedField) return;
    await execute(() =>
      actions.saveField({
        ...selectedField,
        ...patch,
        updatedAt: new Date().toISOString(),
      }),
    );
  };

  const handleCommitLabel = async () => {
    if (!selectedField) return;
    const trimmed = draftLabel.trim();
    if (!trimmed || trimmed === selectedField.label) {
      setDraftLabel(selectedField.label);
      return;
    }
    await handlePatchSelected({ label: trimmed });
  };

  const handleCommitDesc = async () => {
    if (!selectedField) return;
    const trimmed = draftDesc.trim();
    if (trimmed === (selectedField.description ?? '')) return;
    await handlePatchSelected({ description: trimmed });
  };

  const handleSubmit = async (field: FieldDef): Promise<boolean> =>
    execute(() => actions.saveField(field));

  const activeCount = fields.filter((f) => f.status === 'active').length;
  const editingOriginal = editing?.original;

  return (
    <div className="min-w-0">
      {notice && (
        <div className="px-5 pt-3">
          <Alert tone={notice.tone} className="justify-between">
            <span>{notice.text}</span>
            <Button variant="ghost" size="sm" onClick={clearNotice} aria-label="关闭提示">
              知道了
            </Button>
          </Alert>
        </div>
      )}

      {/* A-01 左右分栏：左侧无闭合框字段列表 + 单条 1px 竖线 + 右侧常驻 360px 字段配置/权限侧栏 */}
      <div className="flex flex-col xl:flex-row min-w-0 bg-surface overflow-hidden min-h-[540px]">
        {/* 左侧字段表 */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="px-5 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2.5 bg-surface">
            <div className="flex items-center gap-2 min-w-0">
              <h3 className="text-sm font-semibold text-ink-0 truncate">字段管理</h3>
              <Badge tone="neutral">
                启用 {activeCount} / 共 {fields.length}
              </Badge>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-ink-2 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索字段名称、对接标识和 ID"
                  aria-label="搜索字段名称、对接标识和 ID"
                  className="h-8 pl-8 pr-2.5 w-[228px] text-xs bg-canvas-subtle border-border-control"
                />
              </div>
              <Button
                variant="primary"
                size="sm"
                className="h-8"
                onClick={() => setEditing({ original: undefined })}
              >
                <Plus className="w-3.5 h-3.5" /> 新建字段
              </Button>
            </div>
          </div>

          {fields.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Database}
                title="该类型还没有字段"
                description="点击右上角「新建字段」，添加单选、数字、开关、关联等字段定义。"
              />
            </div>
          ) : filteredFields.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Search}
                title="未找到匹配的字段"
                description="请尝试其他字段名称、对接标识或 ID 关键词。"
              />
            </div>
          ) : (
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse min-w-[620px]">
                <thead>
                  <tr className="bg-[var(--nf-table-header-bg)] border-b border-border text-xs font-semibold text-ink-2 h-10">
                    <th className="px-5 whitespace-nowrap">字段名称</th>
                    <th className="px-3 whitespace-nowrap">字段类型</th>
                    <th className="px-3 whitespace-nowrap">默认值</th>
                    <th className="px-3 whitespace-nowrap">对接标识</th>
                    <th className="px-3 whitespace-nowrap text-center">启用</th>
                    <th className="px-5 text-right whitespace-nowrap">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-sm">
                  {filteredFields.map((field) => {
                    const isSelected = selectedField?.id === field.id;
                    return (
                      <tr
                        key={field.id}
                        onClick={() => setSelectedFieldId(field.id)}
                        className={cn(
                          'group h-11 cursor-pointer transition-colors',
                          isSelected
                            ? 'bg-[#EEF2FD] shadow-[inset_2px_0_0_#3250EB]'
                            : 'hover:bg-fill-0',
                          field.status === 'disabled' && 'opacity-70',
                        )}
                      >
                        <td className="px-5 py-1.5 min-w-[160px]">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-medium text-ink-0 truncate text-sm">
                              {field.label}
                            </span>
                            {field.required && (
                              <span className="text-danger text-xs font-semibold" title="必填">
                                *
                              </span>
                            )}
                            {field.isSystem && <Badge tone="amber">系统</Badge>}
                            {field.status === 'disabled' && <Badge tone="neutral">已停用</Badge>}
                          </div>
                        </td>
                        <td className="px-3 py-1.5 whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <DataTypeBadge dataType={field.dataType} />
                            {field.multiple && (
                              <span className="text-xs text-ink-2">多选</span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-1.5 whitespace-nowrap text-xs text-ink-1">
                          {field.defaultRule ? (
                            <span>
                              {DEFAULT_STRATEGY_LABELS[field.defaultRule.strategy] ??
                                field.defaultRule.strategy}
                            </span>
                          ) : (
                            <span className="text-ink-2">不展示默认值</span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 whitespace-nowrap">
                          <code className="text-xs font-mono text-ink-1">{field.fieldKey}</code>
                        </td>
                        <td
                          className="px-3 py-1.5 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex justify-center">
                            <Switch
                              checked={field.status === 'active'}
                              disabled={busy}
                              onChange={() => void handleToggleStatus(field)}
                              label={`${field.status === 'active' ? '停用' : '启用'}字段「${field.label}」`}
                            />
                          </div>
                        </td>
                        <td
                          className="px-5 py-1.5 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity duration-[120ms]"
                            onClick={() => {
                              setSelectedFieldId(field.id);
                              setEditing({ original: field });
                            }}
                          >
                            <Settings2 className="w-3.5 h-3.5" /> 编辑
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* 右侧常驻 360px 字段配置 / 权限侧栏 */}
        <aside
          aria-label="字段配置与权限侧栏"
          className="w-full xl:w-[360px] shrink-0 border-t xl:border-t-0 xl:border-l border-border bg-surface flex flex-col"
        >
          {selectedField ? (
            <div className="flex-1 overflow-y-auto">
              {/* 侧栏顶部摘要 */}
              <div className="px-4 py-3.5 border-b border-border space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="text-sm font-semibold text-ink-0 truncate">
                      {selectedField.label}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={selectedField.isSystem ? 'amber' : 'neutral'}>
                        {selectedField.isSystem ? '系统字段' : '自定义字段'}
                      </Badge>
                      <DataTypeBadge dataType={selectedField.dataType} />
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs shrink-0"
                    onClick={() => setEditing({ original: selectedField })}
                  >
                    高级编辑
                  </Button>
                </div>
                <div className="text-xs text-ink-2 space-y-0.5 pt-0.5">
                  <div className="flex items-center gap-1">
                    <span>字段类型：</span>
                    <span className="text-ink-1 font-medium">
                      {FIELD_TYPE_LABELS[selectedField.dataType]}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span>字段 ID：</span>
                    <code className="font-mono text-ink-1">{selectedField.id}</code>
                  </div>
                </div>
              </div>

              {/* 1. 基础信息配置 */}
              <div className="px-4 py-4 border-b border-border space-y-3">
                <h4 className="text-xs font-semibold text-ink-0">基础信息配置</h4>
                <div className="space-y-1.5">
                  <label
                    htmlFor="field-side-label"
                    className="text-xs font-medium text-ink-1 flex items-center gap-1"
                  >
                    字段名称 <span className="text-danger">*</span>
                  </label>
                  <Input
                    id="field-side-label"
                    value={draftLabel}
                    disabled={busy}
                    onChange={(e) => setDraftLabel(e.target.value)}
                    onBlur={() => void handleCommitLabel()}
                    className="h-8 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-ink-1 flex items-center gap-1">
                    <span>对接标识（fieldKey）</span>
                    <span
                      className="inline-flex items-center text-ink-2 cursor-help"
                      title="已保存字段的 fieldKey 与字段类型不可修改；选项改名保留 optionId，存量实例值不受影响。"
                      aria-label="fieldKey 不可变说明"
                    >
                      <Info className="w-3.5 h-3.5" />
                    </span>
                  </div>
                  <div className="h-8 px-2.5 rounded-[6px] border border-dashed border-border-control bg-canvas-subtle flex items-center text-xs font-mono text-ink-1">
                    {selectedField.fieldKey}
                  </div>
                </div>
              </div>

              {/* 2. 数据规则配置 */}
              <div className="px-4 py-4 border-b border-border space-y-3">
                <h4 className="text-xs font-semibold text-ink-0">数据规则配置</h4>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-ink-0">必填校验</div>
                    <div className="text-xs text-ink-2">新建与保存时要求该字段不为空</div>
                  </div>
                  <Switch
                    checked={Boolean(selectedField.required)}
                    disabled={busy}
                    onChange={(checked) => void handlePatchSelected({ required: checked })}
                    label="必填校验"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-ink-0">重复值校验</div>
                    <div className="text-xs text-ink-2">开启后填写时校验此字段是否重复</div>
                  </div>
                  <Switch
                    checked={Boolean(selectedField.uniqueCheck)}
                    disabled={busy}
                    onChange={(checked) => void handlePatchSelected({ uniqueCheck: checked })}
                    label="重复值校验"
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-ink-1">默认值策略</div>
                  <div className="h-8 px-2.5 rounded-[6px] border border-border-control bg-canvas-subtle flex items-center justify-between text-xs text-ink-1">
                    <span>
                      {selectedField.defaultRule
                        ? (DEFAULT_STRATEGY_LABELS[selectedField.defaultRule.strategy] ??
                          selectedField.defaultRule.strategy)
                        : '不展示默认值'}
                    </span>
                    <button
                      type="button"
                      className="text-primary hover:underline text-xs font-medium"
                      onClick={() => setEditing({ original: selectedField })}
                    >
                      去配置
                    </button>
                  </div>
                </div>
              </div>

              {/* 3. 权限配置（扁平单层布局，去除灰底外框双重嵌套） */}
              <div className="px-4 py-4 border-b border-border space-y-2.5">
                <h4 className="text-xs font-semibold text-ink-0">权限配置</h4>
                <div className="flex items-center gap-1.5 text-xs font-medium text-ink-0">
                  <ShieldCheck className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span>当前空间成员可见与编辑</span>
                </div>
                <p className="text-xs text-ink-2 leading-relaxed">
                  一期支持按字段设置启用/停用、必填与节点级只读；更细粒度的组织级字段权限将在后续版本扩展。
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full h-8 text-xs"
                  onClick={() => setEditing({ original: selectedField })}
                >
                  调整字段规则与属性
                </Button>
              </div>

              {/* 4. 高级信息配置 */}
              <div className="px-4 py-4 space-y-3">
                <h4 className="text-xs font-semibold text-ink-0">高级信息配置</h4>
                <div className="space-y-1.5">
                  <label htmlFor="field-side-desc" className="text-xs font-medium text-ink-1">
                    字段描述
                  </label>
                  <Textarea
                    id="field-side-desc"
                    rows={3}
                    value={draftDesc}
                    disabled={busy}
                    placeholder="请填写字段描述，失焦后自动保存"
                    onChange={(e) => setDraftDesc(e.target.value)}
                    onBlur={() => void handleCommitDesc()}
                    className="text-xs"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 pt-1 text-xs text-ink-2">
                  <span>所属类型：{type.name}</span>
                  <button
                    type="button"
                    className="text-primary hover:underline font-medium"
                    onClick={() => setEditing({ original: selectedField })}
                  >
                    打开完整编辑弹窗
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center p-6 text-xs text-ink-2">
              选择左侧任意字段以查看属性与规则
            </div>
          )}
        </aside>
      </div>

      <FieldEditorDialog
        open={editing !== null}
        original={editingOriginal}
        typeId={type.id}
        siblings={fields}
        allTypes={allTypes}
        busy={busy}
        onClose={() => setEditing(null)}
        onSubmit={handleSubmit}
      />
    </div>
  );
}
