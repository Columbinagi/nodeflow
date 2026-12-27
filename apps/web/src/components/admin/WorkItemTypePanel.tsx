import React, { useState } from 'react';
import { Database, GitBranch, CircleDot, Settings2, Plus } from 'lucide-react';
import {
  createTypeDraft,
  finalizeTypeEdit,
  sanitizeCopyWhitelist,
  validateTypeKey,
  type FieldDef,
  type FlowMode,
  type WorkItemType,
} from '@nodeflow/domain';
import {
  Alert,
  Badge,
  Button,
  Card,
  ChipMultiSelect,
  Dialog,
  FormField,
  Input,
  Select,
  Switch,
  Textarea,
} from '../ui';
import {
  ADMIN_ICON_OPTIONS,
  FLOW_MODE_LABELS,
  IconByName,
  LockNote,
  PanelHeader,
  ReadOnlyValue,
  SectionTitle,
  pickEnum,
} from './AdminShared';
import type { AdminActions } from './useAdminActions';
import { useActionState } from './useActionState';
import { newId } from '../../lib/ids';

export interface WorkItemTypePanelProps {
  spaceId: string;
  types: WorkItemType[];
  fieldsOf: (typeId: string) => FieldDef[];
  actions: Pick<AdminActions, 'saveWorkItemType'>;
  /** 新建类型后引导前往字段中心（导航状态由页面接管） */
  onConfigureFields?: (typeId: string) => void;
  /** 点击「进入配置」后跳转到该工作项类型的配置视图 */
  onOpenTypeConfig?: (typeId: string) => void;
}

const FLOW_MODES: ReadonlyArray<{ value: FlowMode; description: string }> = [
  { value: 'node_flow', description: '节点流：按模板节点从左往右逐步推进，异常支持回滚或终止' },
  { value: 'state_flow', description: '状态流：按状态与合法出边流转，适合轻量的问题/事务跟踪' },
];
const FLOW_MODE_VALUES: ReadonlyArray<FlowMode> = FLOW_MODES.map((m) => m.value);

interface TypeEditorState {
  /** undefined = 新建 */
  original: WorkItemType | undefined;
  draft: WorkItemType;
}

function toErrorMap(errors: ReadonlyArray<{ path: string; message: string }>): Record<string, string> {
  const map: Record<string, string> = {};
  for (const err of errors) {
    if (!(err.path in map)) map[err.path] = err.message;
  }
  return map;
}

export function WorkItemTypePanel({
  spaceId,
  types,
  fieldsOf,
  actions,
  onConfigureFields,
  onOpenTypeConfig,
}: WorkItemTypePanelProps) {
  const { busy, notice, execute, clearNotice } = useActionState();
  const [editor, setEditor] = useState<TypeEditorState | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [createdTypeId, setCreatedTypeId] = useState<string | null>(null);

  const nowIso = () => new Date().toISOString();

  const openCreate = () => {
    setErrors({});
    setCreatedTypeId(null);
    setEditor({
      original: undefined,
      draft: createTypeDraft({
        typeId: newId('type'),
        spaceId,
        sortOrder: types.length + 1,
        nowIso: nowIso(),
      }),
    });
  };

  const openEdit = (type: WorkItemType) => {
    setErrors({});
    setCreatedTypeId(null);
    setEditor({
      original: type,
      // 打开即按当前字段定义收敛白名单：已删除或后来开启查重的字段自动移出
      draft: {
        ...type,
        copyWhitelistKeys: sanitizeCopyWhitelist(type.copyWhitelistKeys, fieldsOf(type.id)),
      },
    });
  };

  const patchDraft = (patch: Partial<WorkItemType>) => {
    setEditor((prev) => (prev ? { ...prev, draft: { ...prev.draft, ...patch } } : prev));
  };

  const handleToggleEnabled = async (type: WorkItemType) => {
    await execute(() =>
      actions.saveWorkItemType({ ...type, enabled: !type.enabled, updatedAt: nowIso() }),
    );
  };

  const handleSubmit = async () => {
    if (!editor) return;
    const result = finalizeTypeEdit({
      original: editor.original,
      draft: editor.draft,
      siblings: types,
      nowIso: nowIso(),
    });
    if (!result.ok) {
      setErrors(toErrorMap(result.errors));
      return;
    }
    const saved = result.type;
    const ok = await execute(() => actions.saveWorkItemType(saved));
    if (ok) {
      setEditor(null);
      if (!editor.original) setCreatedTypeId(saved.id);
    }
  };

  const errorOf = (path: string) => errors[path];

  // typeKey 实时校验：仅在已输入内容时提示，避免空输入即报错干扰录入
  const liveTypeKeyError =
    editor && !editor.original && editor.draft.typeKey.trim()
      ? validateTypeKey(editor.draft.typeKey, types)[0]?.message
      : undefined;
  const selectedFlow = FLOW_MODES.find((m) => m.value === editor?.draft.flowMode);
  const whitelistFields = editor ? fieldsOf(editor.draft.id) : [];
  const uniqueCheckFields = whitelistFields.filter((f) => f.uniqueCheck);

  return (
    <div className="space-y-4">
      <PanelHeader
        title="工作项类型"
        description="类型是空间内的业务对象分类。typeKey 与流程模式创建后锁定；停用类型仅关闭新建入口，历史实例全部保留。"
      >
        <Button variant="primary" size="sm" onClick={openCreate}>
          <Plus className="w-3.5 h-3.5" /> 新建类型
        </Button>
      </PanelHeader>

      {notice && (
        <Alert tone={notice.tone} className="justify-between">
          <span>{notice.text}</span>
          <span className="flex items-center gap-1">
            {createdTypeId && notice.tone === 'success' && onConfigureFields && (
              <Button variant="outline" size="sm" onClick={() => onConfigureFields(createdTypeId)}>
                <Database className="w-3.5 h-3.5" /> 前往字段中心
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={clearNotice} aria-label="关闭提示">
              知道了
            </Button>
          </span>
        </Alert>
      )}

      <Card className="overflow-hidden">
        {types.length === 0 ? (
          <div className="p-8 text-center text-sm text-ink-muted">
            当前空间还没有工作项类型，点击右上角「新建类型」开始。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="bg-canvas-subtle border-b border-border text-xs font-semibold text-ink-2">
                  <th className="py-2.5 px-4 whitespace-nowrap">类型</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">编号前缀</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">流程模式</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">字段</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">启用</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-sm">
                {types.map((type) => {
                  const fieldCount = fieldsOf(type.id).length;
                  const enterConfig = onOpenTypeConfig ?? onConfigureFields;
                  return (
                    <tr
                      key={type.id}
                      className={`hover:bg-fill-0 ${type.enabled ? '' : 'opacity-70'}`}
                    >
                      <td className="py-3 px-4 min-w-[240px]">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-8 h-8 rounded-[3px] bg-primary-light text-primary flex items-center justify-center shrink-0">
                            <IconByName name={type.icon} className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-semibold text-ink-0 truncate">{type.name}</span>
                              {!type.enabled && <Badge tone="neutral">已停用</Badge>}
                            </div>
                            <code className="text-xs text-ink-2 font-mono">{type.typeKey}</code>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <code className="text-xs font-mono px-1.5 py-0.5 rounded-[3px] bg-fill-0 text-ink-1">
                          {type.codePrefix}
                        </code>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 text-xs text-ink-1">
                          {type.flowMode === 'node_flow' ? (
                            <GitBranch className="w-3.5 h-3.5 text-primary" />
                          ) : (
                            <CircleDot className="w-3.5 h-3.5 text-success" />
                          )}
                          {FLOW_MODE_LABELS[type.flowMode]}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-ink-1 whitespace-nowrap">
                        {fieldCount}
                      </td>
                      <td className="py-3 px-4">
                        <Switch
                          checked={type.enabled}
                          onChange={() => void handleToggleEnabled(type)}
                          disabled={busy}
                          label={`${type.enabled ? '停用' : '启用'}类型「${type.name}」`}
                        />
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1">
                          {enterConfig && (
                            <Button
                              variant="primary-soft"
                              size="sm"
                              onClick={() => enterConfig(type.id)}
                            >
                              <Database className="w-3.5 h-3.5" /> 进入配置
                            </Button>
                          )}
                          <Button variant="ghost" size="sm" onClick={() => openEdit(type)}>
                            <Settings2 className="w-3.5 h-3.5" /> 编辑
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Dialog
        open={editor !== null}
        onClose={() => !busy && setEditor(null)}
        size="lg"
        title={editor?.original ? `编辑类型 · ${editor.original.name}` : '新建工作项类型'}
        description={
          editor?.original
            ? 'typeKey 与流程模式已被字段、布局和模板引用，创建后不可修改。'
            : 'typeKey 须在空间内唯一；创建后请继续在字段中心为其配置字段。'
        }
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setEditor(null)}>
              取消
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => void handleSubmit()}>
              {editor?.original ? '保存修改' : '创建类型'}
            </Button>
          </>
        }
      >
        {editor && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField label="类型名称" required error={errorOf('name')} htmlFor="type-editor-name">
                <Input
                  id="type-editor-name"
                  autoFocus
                  value={editor.draft.name}
                  maxLength={80}
                  onChange={(e) => patchDraft({ name: e.target.value })}
                  placeholder="例如：风险评审"
                />
              </FormField>

              <FormField
                label="typeKey"
                required
                error={errorOf('typeKey') ?? liveTypeKeyError}
                hint="小写字母 / 数字 / - / _，2–64 位，空间内唯一"
                trailing={editor.original ? <LockNote /> : undefined}
              >
                {editor.original ? (
                  <ReadOnlyValue>
                    <LockNote>不可变</LockNote>
                    {editor.original.typeKey}
                  </ReadOnlyValue>
                ) : (
                  <Input
                    value={editor.draft.typeKey}
                    maxLength={64}
                    spellCheck={false}
                    onChange={(e) => patchDraft({ typeKey: e.target.value })}
                    placeholder="例如：risk_review"
                    className="font-mono text-xs"
                  />
                )}
              </FormField>

              <FormField label="编号前缀" required error={errorOf('codePrefix')} htmlFor="type-editor-prefix">
                <Input
                  id="type-editor-prefix"
                  value={editor.draft.codePrefix}
                  maxLength={12}
                  spellCheck={false}
                  onChange={(e) => patchDraft({ codePrefix: e.target.value })}
                  placeholder="例如：RSK"
                  className="font-mono text-xs uppercase"
                />
              </FormField>

              <FormField
                label="流程模式"
                required
                error={errorOf('flowMode')}
                hint={selectedFlow?.description}
                trailing={editor.original ? <LockNote /> : undefined}
              >
                {editor.original ? (
                  <ReadOnlyValue mono={false}>
                    <LockNote>不可变</LockNote>
                    {FLOW_MODE_LABELS[editor.original.flowMode]}
                  </ReadOnlyValue>
                ) : (
                  <Select
                    value={editor.draft.flowMode}
                    onChange={(e) =>
                      patchDraft({ flowMode: pickEnum(e.target.value, FLOW_MODE_VALUES, 'node_flow') })
                    }
                  >
                    {FLOW_MODES.map((mode) => (
                      <option key={mode.value} value={mode.value}>
                        {FLOW_MODE_LABELS[mode.value]}
                      </option>
                    ))}
                  </Select>
                )}
              </FormField>

              <FormField label="图标" htmlFor="type-editor-icon">
                <div className="flex items-center gap-2">
                  <span className="w-8 h-8 rounded-[3px] bg-primary-light text-primary flex items-center justify-center shrink-0">
                    <IconByName name={editor.draft.icon} className="w-4 h-4" />
                  </span>
                  <Select
                    id="type-editor-icon"
                    value={editor.draft.icon}
                    onChange={(e) => patchDraft({ icon: e.target.value })}
                    className="flex-1 min-w-0"
                  >
                    {ADMIN_ICON_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                </div>
              </FormField>
            </div>

            <FormField label="类型说明" htmlFor="type-editor-desc">
              <Textarea
                id="type-editor-desc"
                value={editor.draft.description}
                onChange={(e) => patchDraft({ description: e.target.value })}
                placeholder="说明该类型的用途与适用场景"
              />
            </FormField>

            {/* 复制白名单：仅编辑态可配，自动排除开启了查重的字段 */}
            <div className="space-y-2">
              <SectionTitle
                trailing={
                  <Badge tone="neutral">
                    已选 {editor.draft.copyWhitelistKeys.length} / {whitelistFields.length}
                  </Badge>
                }
              >
                复制白名单字段
              </SectionTitle>
              {editor.original ? (
                <>
                  <ChipMultiSelect
                    ariaLabel="复制白名单字段"
                    value={editor.draft.copyWhitelistKeys}
                    onChange={(keys) => patchDraft({ copyWhitelistKeys: keys })}
                    options={whitelistFields.map((field) => ({
                      value: field.fieldKey,
                      label: field.label,
                      disabled: field.uniqueCheck,
                      title: field.uniqueCheck ? `${field.label}（已开启查重，不可复制）` : field.fieldKey,
                    }))}
                    emptyText="该类型还没有字段，请先在字段中心添加"
                  />
                  <div className="text-xs text-ink-2 leading-relaxed">
                    复制实例时仅白名单内的字段值会被带到新实例。
                    {uniqueCheckFields.length > 0 && (
                      <>
                        已自动排除开启查重的字段：
                        {uniqueCheckFields.map((f) => f.label).join('、')}。
                      </>
                    )}
                  </div>
                </>
              ) : (
                <p className="text-xs text-ink-2">
                  新建类型暂无字段。创建并在字段中心添加字段后，回到这里即可配置复制白名单（开启查重的字段会被自动排除）。
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 text-xs text-ink-secondary">
              <Switch
                checked={editor.draft.enabled}
                onChange={(enabled) => patchDraft({ enabled })}
                label="启用该类型"
              />
              <span>启用该类型（关闭后仅屏蔽新建入口，历史实例保留）</span>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
