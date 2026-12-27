import { useEffect, useMemo, useState } from 'react';
import {
  AlignHorizontalJustifyStart,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Diamond,
  GitBranch,
  ListTree,
  Plus,
  Rocket,
  Trash2,
  Waypoints,
} from 'lucide-react';
import {
  buildNextTemplateVersion,
  createBlankTemplateAndVersion,
  validateTemplateVersion,
  type FieldDef,
  type RoleDef,
  type TemplateValidationResult,
  type TemplateVersion,
  type User,
  type WorkflowTemplate,
  type WorkItemType,
} from '@nodeflow/domain';
import {
  Alert,
  Badge,
  Button,
  Dialog,
  FormField,
  Input,
  Select,
  Switch,
  Tabs,
  Textarea,
} from '../../ui';
import { NodeFlowCanvas } from '../../flow/NodeFlowCanvas';
import type { HighlightScope } from '../../flow/graphTraversal';
import { EmptyState } from '../AdminShared';
import { useActionState } from '../useActionState';
import type { AdminActions } from '../useAdminActions';
import { NodeFlowOutlineSidebar } from './NodeFlowOutlineSidebar';
import { NodePropertyDrawer } from './NodePropertyDrawer';
import { StateFlowMatrixEditor } from './StateFlowMatrixEditor';
import {
  autoAlignNodeFlowVersion,
  cloneVersion,
  insertNodeBetweenEdge,
  insertParallelBranchNode,
  insertSerialNode,
  removeNodeFromVersion,
} from './templateDraftHelpers';

type EditorTab = 'meta' | 'flow';

export interface TemplateEditorPanelProps {
  spaceId: string;
  type: WorkItemType;
  allTypes: WorkItemType[];
  onSelectType: (typeId: string) => void;
  onBackToAdmin: () => void;
  templates: WorkflowTemplate[];
  versionsOf: (templateId: string) => TemplateVersion[];
  fields: FieldDef[];
  roles: RoleDef[];
  users: User[];
  actions: AdminActions;
}

export function TemplateEditorPanel({
  spaceId,
  type,
  allTypes,
  onSelectType,
  onBackToAdmin,
  templates,
  versionsOf,
  fields,
  roles,
  users,
  actions,
}: TemplateEditorPanelProps) {
  const { busy, notice, execute, clearNotice } = useActionState();

  const [selectedTemplateId, setSelectedTemplateId] = useState<string | undefined>(templates[0]?.id);
  const activeTemplate = templates.find((t) => t.id === selectedTemplateId) ?? templates[0];
  const versions = activeTemplate ? versionsOf(activeTemplate.id) : [];
  const latestVersion = activeTemplate
    ? versions.find((v) => v.id === activeTemplate.latestVersionId) ?? versions[0]
    : undefined;

  const [viewingVersionId, setViewingVersionId] = useState<string | undefined>(latestVersion?.id);
  const viewingVersion = versions.find((v) => v.id === viewingVersionId) ?? latestVersion;
  const isHistoricalReadOnly =
    viewingVersion !== undefined && latestVersion !== undefined && viewingVersion.id !== latestVersion.id;

  const [draftVersion, setDraftVersion] = useState<TemplateVersion | null>(
    latestVersion ? cloneVersion(latestVersion) : null,
  );
  const [dirty, setDirty] = useState(false);

  // 顶栏页签：基本信息 | 流程图（默认进入流程图，保证画布占满首屏）
  const [editorTab, setEditorTab] = useState<EditorTab>('flow');

  // 左侧大纲默认收起（释放 ≥85% 面积给纯净白画布）
  const [outlineOpen, setOutlineOpen] = useState(false);

  // 画布选中与高亮（右侧 360px 内嵌栏未选中时收起）
  const [selectedNodeId, setSelectedNodeId] = useState<string | undefined>(undefined);
  const [highlightScope, setHighlightScope] = useState<HighlightScope>('adjacent');
  const [focusSignal, setFocusSignal] = useState<{ nodeDefId: string; seq: number } | undefined>(undefined);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // 弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [newTplName, setNewTplName] = useState('');
  const [newTplDesc, setNewTplDesc] = useState('');

  const [publishOpen, setPublishOpen] = useState(false);
  const [changelog, setChangelog] = useState('');
  const [publishCheck, setPublishCheck] = useState<TemplateValidationResult | null>(null);

  // 模板元信息编辑（基本信息 Tab）
  const [metaName, setMetaName] = useState(activeTemplate?.name ?? '');
  const [metaDesc, setMetaDesc] = useState(activeTemplate?.description ?? '');

  useEffect(() => {
    if (activeTemplate && activeTemplate.id !== selectedTemplateId) {
      setSelectedTemplateId(activeTemplate.id);
    }
    setMetaName(activeTemplate?.name ?? '');
    setMetaDesc(activeTemplate?.description ?? '');
  }, [activeTemplate, selectedTemplateId]);

  useEffect(() => {
    if (!latestVersion) {
      setDraftVersion(null);
      setViewingVersionId(undefined);
      setDirty(false);
      return;
    }
    setViewingVersionId(latestVersion.id);
    setDraftVersion(cloneVersion(latestVersion));
    setDirty(false);
    setSelectedNodeId(undefined);
    setDrawerOpen(false);
  }, [latestVersion?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const workingVersion = isHistoricalReadOnly ? viewingVersion : draftVersion;

  const validation = useMemo(
    () => (workingVersion ? validateTemplateVersion(workingVersion, type.flowMode) : null),
    [workingVersion, type.flowMode],
  );

  const handleDraftChange = (next: TemplateVersion) => {
    if (isHistoricalReadOnly) return;
    setDraftVersion(next);
    setDirty(true);
    clearNotice();
  };

  const handleSelectNodeFromOutline = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    setDrawerOpen(true);
    setFocusSignal((prev) => ({ nodeDefId: nodeId, seq: (prev?.seq ?? 0) + 1 }));
  };

  const handleCanvasSelectNode = (nodeId: string | undefined) => {
    setSelectedNodeId(nodeId);
    setDrawerOpen(Boolean(nodeId));
  };

  const handleInsertSerial = (kind: 'execution' | 'gate') => {
    if (!workingVersion || isHistoricalReadOnly) return;
    const { nextVersion, createdNodeId } = insertSerialNode(workingVersion, selectedNodeId, kind);
    handleDraftChange(nextVersion);
    setSelectedNodeId(createdNodeId);
    setDrawerOpen(true);
    setFocusSignal((prev) => ({ nodeDefId: createdNodeId, seq: (prev?.seq ?? 0) + 1 }));
  };

  const handleInsertParallel = () => {
    if (!workingVersion || isHistoricalReadOnly) return;
    const { nextVersion, createdNodeId } = insertParallelBranchNode(workingVersion, selectedNodeId);
    handleDraftChange(nextVersion);
    setSelectedNodeId(createdNodeId);
    setDrawerOpen(true);
    setFocusSignal((prev) => ({ nodeDefId: createdNodeId, seq: (prev?.seq ?? 0) + 1 }));
  };

  const handleQuickInsertAfterNode = (anchorNodeId: string) => {
    if (!workingVersion || isHistoricalReadOnly) return;
    const { nextVersion, createdNodeId } = insertSerialNode(workingVersion, anchorNodeId, 'execution');
    handleDraftChange(nextVersion);
    setSelectedNodeId(createdNodeId);
    setDrawerOpen(true);
    setFocusSignal((prev) => ({ nodeDefId: createdNodeId, seq: (prev?.seq ?? 0) + 1 }));
  };

  const handleQuickInsertOnEdge = (fromNodeId: string, toNodeId: string) => {
    if (!workingVersion || isHistoricalReadOnly) return;
    const { nextVersion, createdNodeId } = insertNodeBetweenEdge(workingVersion, fromNodeId, toNodeId);
    handleDraftChange(nextVersion);
    setSelectedNodeId(createdNodeId);
    setDrawerOpen(true);
    setFocusSignal((prev) => ({ nodeDefId: createdNodeId, seq: (prev?.seq ?? 0) + 1 }));
  };

  const handleDeleteNode = (nodeId: string) => {
    if (!workingVersion || isHistoricalReadOnly) return;
    handleDraftChange(removeNodeFromVersion(workingVersion, nodeId));
    if (selectedNodeId === nodeId) {
      setSelectedNodeId(undefined);
      setDrawerOpen(false);
    }
  };

  const handleAlignFlow = () => {
    if (!workingVersion || isHistoricalReadOnly || type.flowMode !== 'node_flow') return;
    handleDraftChange(autoAlignNodeFlowVersion(workingVersion));
  };

  const handleSaveTemplateMeta = async () => {
    if (!activeTemplate || !metaName.trim()) return;
    await execute(async () => {
      await actions.saveTemplate({
        ...activeTemplate,
        name: metaName.trim(),
        description: metaDesc.trim(),
        updatedAt: new Date().toISOString(),
      });
      return '模板基本信息已保存';
    });
  };

  const handleToggleStatus = async (checked: boolean) => {
    if (!activeTemplate) return;
    await actions.saveTemplate({
      ...activeTemplate,
      status: checked ? 'active' : 'disabled',
      updatedAt: new Date().toISOString(),
    });
  };

  const handleCreateBlankTemplate = async () => {
    if (!newTplName.trim()) return;
    const { template, version } = createBlankTemplateAndVersion({
      spaceId,
      typeId: type.id,
      name: newTplName,
      description: newTplDesc,
      flowMode: type.flowMode,
      nowIso: new Date().toISOString(),
    });
    const ok = await execute(async () => {
      const msg = await actions.publishTemplateVersion(template, version);
      return `已新建模板「${template.name}」（${msg}）`;
    });
    if (ok) {
      setSelectedTemplateId(template.id);
      setCreateOpen(false);
      setNewTplName('');
      setNewTplDesc('');
    }
  };

  const openPublishDialog = () => {
    if (!workingVersion) return;
    setPublishCheck(validateTemplateVersion(workingVersion, type.flowMode));
    setChangelog('');
    setPublishOpen(true);
  };

  const handleConfirmPublish = async () => {
    if (!activeTemplate || !latestVersion || !draftVersion) return;
    const check = validateTemplateVersion(draftVersion, type.flowMode);
    setPublishCheck(check);
    if (!check.valid) return;

    const nextVersion = buildNextTemplateVersion(
      latestVersion,
      draftVersion,
      changelog,
      new Date().toISOString(),
    );
    const ok = await execute(() => actions.publishTemplateVersion(activeTemplate, nextVersion));
    if (ok) {
      setPublishOpen(false);
      setDirty(false);
      setViewingVersionId(nextVersion.id);
      setDraftVersion(cloneVersion(nextVersion));
    }
  };

  const selectedNode = workingVersion?.nodes.find((n) => n.id === selectedNodeId);
  const editorTabs = useMemo(
    () => [
      { value: 'meta' as const, label: '基本信息' },
      { value: 'flow' as const, label: type.flowMode === 'node_flow' ? '流程图' : '状态流' },
    ],
    [type.flowMode],
  );

  return (
    <div className="h-full min-h-0 flex flex-col bg-surface overflow-hidden">
      {/* 单行 48px 紧凑白底画布工具条（与外层 40px Tab 合计 88px ≤ 96px） */}
      <header
        data-testid="template-editor-toolbar"
        className="h-12 shrink-0 px-3 bg-surface border-b border-border flex items-center gap-2 min-w-0"
      >
        <Button
          variant="ghost"
          size="sm"
          onClick={onBackToAdmin}
          className="h-8 shrink-0 text-ink-1 hover:text-ink-0 px-2"
        >
          <ArrowLeft className="w-4 h-4" /> 返回模板列表
        </Button>

        <span className="h-4 w-px bg-border shrink-0" />

        <div className="flex items-center gap-2 min-w-0 shrink-0">
          {activeTemplate ? (
            <>
              <span className="text-sm font-semibold text-ink-0 truncate max-w-[168px]">
                {activeTemplate.name}
              </span>
              <Select
                aria-label="切换模板版本"
                value={viewingVersion?.id ?? ''}
                onChange={(e) => {
                  setViewingVersionId(e.target.value);
                  setSelectedNodeId(undefined);
                  setDrawerOpen(false);
                }}
                className="h-8 w-[96px] text-xs font-mono shrink-0"
              >
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    v{v.versionNo}
                    {v.id === activeTemplate.latestVersionId ? ' 最新' : ' 历史'}
                  </option>
                ))}
              </Select>
            </>
          ) : (
            <span className="text-sm font-semibold text-ink-2 truncate">暂无模板</span>
          )}
        </div>

        <span className="h-4 w-px bg-border shrink-0" />

        <Tabs
          items={editorTabs}
          value={editorTab}
          onChange={setEditorTab}
          ariaLabel="流程配置视图"
          variant="line"
          className="shrink-0"
        />

        <div className="ml-auto flex items-center gap-1.5 shrink-0">
          {isHistoricalReadOnly ? (
            <Badge tone="neutral">只读历史版</Badge>
          ) : dirty ? (
            <Badge tone="amber">未保存</Badge>
          ) : null}

          {type.flowMode === 'node_flow' && editorTab === 'flow' && activeTemplate && (
            <>
              <Button
                variant={outlineOpen ? 'primary-soft' : 'ghost'}
                size="sm"
                className="h-8 px-2"
                aria-label="展开或收起大纲"
                onClick={() => setOutlineOpen((prev) => !prev)}
              >
                <ListTree className="w-3.5 h-3.5" /> 大纲
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2"
                disabled={isHistoricalReadOnly || !workingVersion}
                onClick={handleAlignFlow}
              >
                <AlignHorizontalJustifyStart className="w-3.5 h-3.5" /> 对齐流程图
              </Button>
            </>
          )}

          {validation && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 px-2"
              onClick={openPublishDialog}
              title="查看校验结果与发布预览"
            >
              {validation.errors.length > 0 ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-danger">
                  <AlertTriangle className="w-3.5 h-3.5" /> {validation.errors.length} 错误
                </span>
              ) : validation.warnings.length > 0 ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-warning">
                  <AlertTriangle className="w-3.5 h-3.5" /> {validation.warnings.length} 提醒
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
                  <CheckCircle2 className="w-3.5 h-3.5" /> 预览
                </span>
              )}
            </Button>
          )}

          <Button
            variant="primary"
            size="sm"
            className="h-8"
            disabled={busy || isHistoricalReadOnly || !workingVersion}
            onClick={openPublishDialog}
          >
            <Rocket className="w-3.5 h-3.5" /> 保存发布
          </Button>
        </div>
      </header>

      {notice && (
        <div className="px-4 pt-2 shrink-0 bg-canvas">
          <Alert
            tone={notice.tone === 'error' ? 'error' : 'success'}
            title={notice.tone === 'error' ? '操作失败' : '操作成功'}
          >
            {notice.text}
          </Alert>
        </div>
      )}

      {/* 主体工作区 */}
      {!activeTemplate || !workingVersion ? (
        <div className="flex-1 flex items-center justify-center p-8 bg-canvas">
          <EmptyState
            icon={Waypoints}
            title="当前工作项类型还没有流程模板"
            description="点击「新建模板」创建一个初始流程模板开始编排。"
          >
            <Button variant="primary" size="sm" className="h-8" onClick={() => setCreateOpen(true)}>
              <Plus className="w-3.5 h-3.5" /> 新建模板
            </Button>
          </EmptyState>
        </div>
      ) : editorTab === 'meta' ? (
        <div className="flex-1 min-h-0 overflow-auto p-6 bg-canvas">
          <div className="max-w-2xl mx-auto space-y-4">
            <div className="bg-surface border border-border-card rounded-[6px] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
                <div>
                  <h2 className="text-base font-semibold text-ink-0">模板基本信息</h2>
                  <p className="text-xs text-ink-2 mt-0.5">
                    管理当前工作项类型、模板名称、启停状态及新建模板
                  </p>
                </div>
                <Button
                  variant="primary-soft"
                  size="sm"
                  className="h-8"
                  onClick={() => setCreateOpen(true)}
                >
                  <Plus className="w-3.5 h-3.5" /> 新建模板
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <FormField label="工作项类型">
                  <Select
                    aria-label="选择要配置的工作项类型"
                    value={type.id}
                    onChange={(e) => onSelectType(e.target.value)}
                    className="w-full h-8 text-sm"
                  >
                    {allTypes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                        {t.enabled ? '' : '（已停用）'}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="切换流程模板">
                  <Select
                    aria-label="选择流程模板"
                    value={activeTemplate.id}
                    onChange={(e) => {
                      setSelectedTemplateId(e.target.value);
                      setSelectedNodeId(undefined);
                      setDrawerOpen(false);
                    }}
                    className="w-full h-8 text-sm"
                  >
                    {templates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name}
                        {tpl.status === 'disabled' ? '（已停用）' : ''}
                      </option>
                    ))}
                  </Select>
                </FormField>
              </div>

              <FormField label="模板名称" required>
                <Input
                  aria-label="编辑模板名称"
                  value={metaName}
                  onChange={(e) => setMetaName(e.target.value)}
                  className="h-8 text-sm"
                />
              </FormField>

              <FormField label="模板说明">
                <Textarea
                  aria-label="编辑模板说明"
                  rows={3}
                  value={metaDesc}
                  onChange={(e) => setMetaDesc(e.target.value)}
                  placeholder="说明适用场景与交付标准"
                  className="text-sm"
                />
              </FormField>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-border">
                <div className="flex items-center gap-2">
                  <Switch
                    checked={activeTemplate.status === 'active'}
                    label="模板启用状态"
                    onChange={(checked) => void handleToggleStatus(checked)}
                  />
                  <span className="text-sm text-ink-1">
                    {activeTemplate.status === 'active' ? '已启用' : '已停用'}
                  </span>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-8"
                  disabled={busy || !metaName.trim()}
                  onClick={() => void handleSaveTemplateMeta()}
                >
                  保存元信息
                </Button>
              </div>
            </div>

            {validation && (
              <div className="bg-surface border border-border-card rounded-[6px] p-5 space-y-2">
                <div className="text-sm font-semibold text-ink-0">当前版本结构校验</div>
                <div className="text-xs text-ink-2">
                  版本 v{workingVersion.versionNo} · {workingVersion.nodes.length} 个
                  {type.flowMode === 'node_flow' ? '节点' : '状态'} / {workingVersion.edges.length} 条连线
                </div>
                {validation.errors.length === 0 ? (
                  <Alert tone="success" title="结构正常">
                    当前模板没有阻断性结构错误。
                  </Alert>
                ) : (
                  <Alert tone="error" title={`发现 ${validation.errors.length} 个阻断错误`}>
                    <ul className="list-disc pl-4 space-y-1">
                      {validation.errors.map((err, idx) => (
                        <li key={idx}>{err.message}</li>
                      ))}
                    </ul>
                  </Alert>
                )}
              </div>
            )}
          </div>
        </div>
      ) : type.flowMode === 'node_flow' ? (
        /* 节点流主工作区：纯净纯白画布 + 按需展开大纲 + 悬浮快捷插入栏 + 右侧 388px 内嵌配置栏 */
        <div className="flex-1 min-h-0 flex min-w-0 overflow-hidden bg-surface">
          <div className="relative flex-1 min-w-0 min-h-0 flex flex-col bg-surface [&_.fc-grid]:!bg-none [&_.fc-grid]:!bg-surface [&_.fc-stage]:!bg-surface [&_.fc-mm-vp]:![stroke-width:1.5px]">
            {/* 按需展开的浮动大纲抽屉（默认收起） */}
            {outlineOpen && (
              <div className="absolute left-3 top-3 bottom-3 z-40 flex">
                <NodeFlowOutlineSidebar
                  version={workingVersion}
                  fields={fields}
                  selectedNodeId={selectedNodeId}
                  readOnly={isHistoricalReadOnly}
                  onSelectNode={(nodeId) => handleSelectNodeFromOutline(nodeId)}
                  onAddNode={(kind) => handleInsertSerial(kind)}
                  onChangeVersion={handleDraftChange}
                  onClose={() => setOutlineOpen(false)}
                />
              </div>
            )}

            {/* 底部居中悬浮轻量快捷插入栏（不额外占用顶部工具栏高度） */}
            {!isHistoricalReadOnly && (
              <div
                aria-label="画布快捷编排栏"
                className="absolute left-1/2 -translate-x-1/2 bottom-3 z-30 inline-flex items-center gap-1 px-2 h-9 bg-surface border border-border rounded-[6px]"
                style={{ boxShadow: '0 4px 14px rgba(0, 0, 0, 0.08)' }}
              >
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => handleInsertSerial('execution')}
                >
                  <Plus className="w-3.5 h-3.5" /> 插入节点
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => handleInsertSerial('gate')}
                >
                  <Diamond className="w-3 h-3" /> 阶段门
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={handleInsertParallel}
                >
                  <GitBranch className="w-3.5 h-3.5" /> 并行分支
                </Button>
                {selectedNodeId && (
                  <>
                    <span className="w-px h-4 bg-border mx-0.5" />
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs text-danger hover:bg-danger-bg"
                      onClick={() => handleDeleteNode(selectedNodeId)}
                    >
                      <Trash2 className="w-3.5 h-3.5" /> 删除
                    </Button>
                  </>
                )}
              </div>
            )}

            <div className="flex-1 min-h-0 flex flex-col">
              <NodeFlowCanvas
                mode="edit"
                variant="full"
                templateVersion={workingVersion}
                overrideTitle={`${activeTemplate.name} · v${workingVersion.versionNo}${isHistoricalReadOnly ? '（只读）' : ''}`}
                selectedNodeId={selectedNodeId}
                onSelectNode={handleCanvasSelectNode}
                highlightScope={highlightScope}
                onHighlightScopeChange={setHighlightScope}
                focusSignal={focusSignal}
                drawerOpen={drawerOpen && Boolean(selectedNode)}
                onQuickInsertAfterNode={isHistoricalReadOnly ? undefined : handleQuickInsertAfterNode}
                onQuickInsertOnEdge={isHistoricalReadOnly ? undefined : handleQuickInsertOnEdge}
              />
            </div>
          </div>

          {/* 右侧 388px 内嵌多 Tab 节点配置栏（未选中时收起） */}
          {drawerOpen && selectedNode && (
            <NodePropertyDrawer
              version={workingVersion}
              node={selectedNode}
              fields={fields}
              roles={roles}
              users={users}
              readOnly={isHistoricalReadOnly}
              onClose={() => setDrawerOpen(false)}
              onChangeVersion={handleDraftChange}
              onDeleteNode={handleDeleteNode}
            />
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-hidden p-4 bg-canvas">
          <StateFlowMatrixEditor
            version={workingVersion}
            fields={fields}
            roles={roles}
            readOnly={isHistoricalReadOnly}
            onChangeVersion={handleDraftChange}
          />
        </div>
      )}

      {/* 新建空白流程模板弹窗 */}
      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="新建流程模板"
        description={`为当前工作项类型「${type.name}」创建一个${type.flowMode === 'node_flow' ? '节点流' : '状态流'}初始模板。`}
        footer={
          <>
            <Button variant="secondary" size="sm" className="h-8" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              className="h-8"
              disabled={busy || !newTplName.trim()}
              onClick={() => void handleCreateBlankTemplate()}
            >
              创建模板
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <FormField label="模板名称" required>
            <Input
              aria-label="模板名称"
              value={newTplName}
              onChange={(e) => setNewTplName(e.target.value)}
              placeholder="如 标准交付模板"
            />
          </FormField>
          <FormField label="模板说明">
            <Textarea
              aria-label="模板说明"
              rows={2}
              value={newTplDesc}
              onChange={(e) => setNewTplDesc(e.target.value)}
              placeholder="可选：说明适用场景"
            />
          </FormField>
        </div>
      </Dialog>

      {/* 校验并发布新版本弹窗 */}
      <Dialog
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        title="校验并发布新版本"
        description={
          activeTemplate && latestVersion
            ? `基于当前「${activeTemplate.name}」v${latestVersion.versionNo} 生成不可变新版本 v${latestVersion.versionNo + 1}。`
            : undefined
        }
        size="lg"
        footer={
          <>
            <Button variant="secondary" size="sm" className="h-8" onClick={() => setPublishOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              className="h-8"
              disabled={busy || !publishCheck?.valid}
              onClick={() => void handleConfirmPublish()}
            >
              确认发布 v{(latestVersion?.versionNo ?? 0) + 1}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {publishCheck && publishCheck.errors.length > 0 && (
            <Alert tone="error" title={`发现 ${publishCheck.errors.length} 个阻断问题，无法发布`}>
              <ul className="list-disc pl-4 space-y-1">
                {publishCheck.errors.map((err, idx) => (
                  <li key={idx}>{err.message}</li>
                ))}
              </ul>
            </Alert>
          )}

          {publishCheck && publishCheck.warnings.length > 0 && (
            <Alert tone="warning" title={`存在 ${publishCheck.warnings.length} 个提醒（确认后可继续发布）`}>
              <ul className="list-disc pl-4 space-y-1">
                {publishCheck.warnings.map((w, idx) => (
                  <li key={idx}>{w.message}</li>
                ))}
              </ul>
            </Alert>
          )}

          {publishCheck && publishCheck.valid && publishCheck.warnings.length === 0 && (
            <Alert tone="success" title="校验全部通过">
              未发现流程结构问题，可以安全发布新版本。
            </Alert>
          )}

          <FormField label="变更说明">
            <Textarea
              aria-label="版本变更说明"
              rows={3}
              value={changelog}
              onChange={(e) => setChangelog(e.target.value)}
              placeholder="简要记录本次模板调整内容，如：新增评审节点、优化回滚说明"
            />
          </FormField>
        </div>
      </Dialog>
    </div>
  );
}
