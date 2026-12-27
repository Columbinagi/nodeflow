import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Download,
  Eye,
  FileJson2,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  RECYCLE_RETENTION_DAYS,
  getRecycleRemainingDays,
  type AccessPreset,
  type Space,
  type WorkItemInstance,
  type WorkItemType,
  type WorkspaceSnapshot,
} from '@nodeflow/domain';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  FormField,
  Input,
  Select,
  Textarea,
} from '../ui';
import {
  ADMIN_ICON_OPTIONS,
  EmptyState,
  IconByName,
  LockNote,
  PanelHeader,
  ReadOnlyValue,
  SectionTitle,
  pickEnum,
} from './AdminShared';
import type { AdminActions } from './useAdminActions';
import { useActionState } from './useActionState';
import { formatDateTime } from '../../lib/utils';

export interface SpaceAndRecyclePanelProps {
  space: Space | null;
  types: WorkItemType[];
  deletedInstances: WorkItemInstance[];
  actions: Pick<
    AdminActions,
    | 'saveSpace'
    | 'restoreInstance'
    | 'permanentlyDeleteInstance'
    | 'exportSnapshotFile'
    | 'importSnapshotFile'
    | 'commitImport'
  >;
}

interface SpaceDraft {
  name: string;
  description: string;
  icon: string;
  accessPreset: AccessPreset;
}

const ACCESS_PRESETS: ReadonlyArray<{ value: AccessPreset; label: string; description: string }> = [
  { value: 'private', label: '个人私有', description: '仅空间所有者可见、可编辑' },
  { value: 'team_readonly', label: '团队只读', description: '团队成员可查看，但不可编辑' },
  { value: 'team_collab', label: '团队协作', description: '团队成员可查看并协作编辑' },
];
const ACCESS_PRESET_VALUES: ReadonlyArray<AccessPreset> = ACCESS_PRESETS.map((p) => p.value);

function toDraft(space: Space): SpaceDraft {
  return {
    name: space.name,
    description: space.description,
    icon: space.icon,
    accessPreset: space.accessPreset,
  };
}

function RetentionBadge({ deletedAt }: { deletedAt: string | undefined }) {
  const days = deletedAt ? getRecycleRemainingDays(deletedAt) : 0;
  if (days <= 0) return <Badge tone="red">已超 {RECYCLE_RETENTION_DAYS} 天保留期</Badge>;
  if (days <= 3) return <Badge tone="red">剩余 {days} 天</Badge>;
  if (days <= 7) return <Badge tone="amber">剩余 {days} 天</Badge>;
  return <Badge tone="neutral">剩余 {days} 天</Badge>;
}

export function SpaceAndRecyclePanel({
  space,
  types,
  deletedInstances,
  actions,
}: SpaceAndRecyclePanelProps) {
  const { busy, notice, execute, clearNotice } = useActionState();

  // ---- 空间设置草稿：仅随空间保存时间变化重置，避免其他操作刷新数据时冲掉未保存输入 ----
  const [draft, setDraft] = useState<SpaceDraft | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const spaceVersion = `${space?.id ?? ''}#${space?.updatedAt ?? ''}`;

  useEffect(() => {
    setNameError(null);
    setDraft(space ? toDraft(space) : null);
    // 依赖用版本串而非对象引用：仓储每次读取都会返回新对象
  }, [spaceVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty =
    space !== null &&
    draft !== null &&
    (draft.name !== space.name ||
      draft.description !== space.description ||
      draft.icon !== space.icon ||
      draft.accessPreset !== space.accessPreset);

  const handleSaveSpace = async () => {
    if (!space || !draft) return;
    const name = draft.name.trim();
    if (!name) {
      setNameError('请填写空间名称');
      return;
    }
    if (name.length > 100) {
      setNameError('空间名称最多 100 个字符');
      return;
    }
    setNameError(null);
    await execute(() =>
      actions.saveSpace({
        ...space,
        name,
        description: draft.description.trim(),
        icon: draft.icon,
        accessPreset: draft.accessPreset,
        updatedAt: new Date().toISOString(),
      }),
    );
  };

  // ---- 回收站：查看 / 恢复 / 二次确认彻底删除 ----
  const [viewing, setViewing] = useState<WorkItemInstance | null>(null);
  const [pendingDelete, setPendingDelete] = useState<WorkItemInstance | null>(null);
  const [deleteAcknowledged, setDeleteAcknowledged] = useState(false);

  const openDeleteDialog = (inst: WorkItemInstance) => {
    setDeleteAcknowledged(false);
    setPendingDelete(inst);
  };

  const handleRestore = async (inst: WorkItemInstance) => {
    await execute(() => actions.restoreInstance(inst.id));
  };

  const handlePermanentDelete = async () => {
    if (!pendingDelete || !deleteAcknowledged) return;
    const target = pendingDelete;
    setPendingDelete(null);
    setViewing(null);
    await execute(() => actions.permanentlyDeleteInstance(target.id));
  };

  // ---- JSON 快照导入导出 ----
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingImport, setPendingImport] = useState<{
    fileName: string;
    snapshot: WorkspaceSnapshot;
  } | null>(null);

  const handleExport = async () => {
    await execute(() => actions.exportSnapshotFile());
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    // 先清空 value，确保同一个文件再次选择时仍能触发 onChange
    if (fileInputRef.current) fileInputRef.current.value = '';
    const ok = await execute(async () => {
      const snapshot = await actions.importSnapshotFile(file);
      setPendingImport({ fileName: file.name, snapshot });
      return '快照校验通过，请确认是否覆盖本地数据';
    });
    if (!ok) setPendingImport(null);
  };

  const handleCommitImport = async () => {
    if (!pendingImport) return;
    const snapshot = pendingImport.snapshot;
    setPendingImport(null);
    setDraft(null);
    await execute(() => actions.commitImport(snapshot));
  };

  const typeNameOf = (typeId: string) =>
    types.find((t) => t.id === typeId)?.name ?? typeId;

  const importSummary: ReadonlyArray<readonly [string, number]> = pendingImport
    ? [
        ['空间', pendingImport.snapshot.spaces.length],
        ['工作项类型', pendingImport.snapshot.workItemTypes.length],
        ['字段', pendingImport.snapshot.fields.length],
        ['布局', pendingImport.snapshot.layouts.length],
        ['流程角色', pendingImport.snapshot.roles.length],
        ['实例', pendingImport.snapshot.instances.length],
      ]
    : [];

  return (
    <div className="space-y-4">
      <PanelHeader
        title="空间基础与回收站"
        description="空间名称、图标与访问预设可随时修改；slug 创建后不可变。回收站保留软删除实例 30 天。"
      />

      {notice && (
        <Alert tone={notice.tone} className="justify-between">
          <span>{notice.text}</span>
          <Button variant="ghost" size="sm" onClick={clearNotice} aria-label="关闭提示">
            知道了
          </Button>
        </Alert>
      )}

      {!space ? (
        <EmptyState title="当前空间不存在" description="请先在顶栏切换到有效空间。" />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
          {/* 空间设置 */}
          <Card className="p-4 space-y-4">
            <SectionTitle>空间设置</SectionTitle>
            {draft && (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <FormField label="空间名称" required error={nameError ?? undefined} htmlFor="admin-space-name">
                    <Input
                      id="admin-space-name"
                      value={draft.name}
                      maxLength={100}
                      onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    />
                  </FormField>
                  <FormField label="slug（不可变）" hint="创建时确定，被外部链接引用">
                    <ReadOnlyValue>
                      <LockNote>不可变</LockNote>
                      {space.slug}
                    </ReadOnlyValue>
                  </FormField>
                  <FormField label="图标" htmlFor="admin-space-icon">
                    <div className="flex items-center gap-2">
                      <span className="w-8 h-8 rounded-[3px] bg-primary-light text-primary flex items-center justify-center shrink-0">
                        <IconByName name={draft.icon} className="w-4 h-4" />
                      </span>
                      <Select
                        id="admin-space-icon"
                        value={draft.icon}
                        onChange={(e) => setDraft({ ...draft, icon: e.target.value })}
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
                <FormField label="空间说明" htmlFor="admin-space-desc">
                  <Textarea
                    id="admin-space-desc"
                    value={draft.description}
                    onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                    placeholder="一句话说明该空间的用途"
                  />
                </FormField>
                <FormField label="访问预设" htmlFor="admin-space-access">
                  <Select
                    id="admin-space-access"
                    value={draft.accessPreset}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        accessPreset: pickEnum(e.target.value, ACCESS_PRESET_VALUES, 'team_collab'),
                      })
                    }
                  >
                    {ACCESS_PRESETS.map((preset) => (
                      <option key={preset.value} value={preset.value}>
                        {preset.label}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <p className="text-xs text-ink-2 -mt-2">
                  {ACCESS_PRESETS.find((p) => p.value === draft.accessPreset)?.description}
                </p>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-xs text-ink-2">
                    {dirty ? '有未保存的修改' : '所有修改已保存'}
                  </span>
                  <Button
                    variant="primary"
                    disabled={!dirty || busy}
                    onClick={() => void handleSaveSpace()}
                  >
                    保存空间设置
                  </Button>
                </div>
              </>
            )}
          </Card>

          {/* JSON 快照导入导出 */}
          <Card className="p-4 space-y-3">
            <SectionTitle>JSON 快照导入导出</SectionTitle>
            <p className="text-xs text-ink-muted leading-relaxed">
              导出当前浏览器内的完整工作区快照（空间 / 类型 / 字段 / 布局 / 角色 / 模板 / 实例 / 留痕）。
              导入时会先做结构校验，校验通过并经确认后才覆盖本地数据。
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => void handleExport()}>
                <Download className="w-3.5 h-3.5" /> 导出快照 (.json)
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => fileInputRef.current?.click()}>
                <Upload className="w-3.5 h-3.5" /> 导入快照
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                aria-label="选择快照 JSON 文件"
                onChange={(e) => void handleImportFile(e.target.files?.[0])}
              />
            </div>
          </Card>
        </div>
      )}

      {/* 回收站 */}
      <Card className="p-4 space-y-3">
        <SectionTitle
          trailing={
            <Badge tone={deletedInstances.length > 0 ? 'amber' : 'neutral'}>
              {deletedInstances.length} 条已软删
            </Badge>
          }
        >
          回收站（保留 {RECYCLE_RETENTION_DAYS} 天）
        </SectionTitle>
        {deletedInstances.length === 0 ? (
          <EmptyState
            icon={Archive}
            title="回收站是空的"
            description="在工作项列表中执行「移入回收站」后，实例会出现在这里，期间可随时恢复或彻底清除。"
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[720px]">
              <thead>
                <tr className="text-xs font-semibold text-ink-2 border-b border-border bg-canvas-subtle">
                  <th className="py-2 px-3 whitespace-nowrap">实例</th>
                  <th className="py-2 px-3 whitespace-nowrap">工作项类型</th>
                  <th className="py-2 px-3 whitespace-nowrap">移入时间</th>
                  <th className="py-2 px-3 whitespace-nowrap">保留期</th>
                  <th className="py-2 px-3 text-right whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-sm">
                {deletedInstances.map((inst) => (
                  <tr key={inst.id} className="hover:bg-fill-0">
                    <td className="py-2.5 px-3 min-w-[220px]">
                      <div className="font-semibold text-ink-0 truncate">{inst.title}</div>
                      <span className="text-xs font-medium px-1.5 py-0.5 rounded-[3px] bg-fill-0 text-ink-1">
                        {inst.code}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-ink-secondary whitespace-nowrap">{typeNameOf(inst.typeId)}</td>
                    <td className="py-2.5 px-3 text-xs text-ink-muted whitespace-nowrap tabular-nums">
                      {formatDateTime(inst.deletedAt)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <RetentionBadge deletedAt={inst.deletedAt} />
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button variant="ghost" size="sm" onClick={() => setViewing(inst)}>
                          <Eye className="w-3.5 h-3.5" /> 查看
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => void handleRestore(inst)}
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> 一键恢复
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          className="text-danger hover:text-danger-hover hover:bg-danger-bg"
                          onClick={() => openDeleteDialog(inst)}
                        >
                          <Trash2 className="w-3.5 h-3.5" /> 彻底删除
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* 查看软删实例摘要（不跳转工作台，避免对已软删实例执行写操作） */}
      <Dialog
        open={viewing !== null}
        onClose={() => setViewing(null)}
        title={viewing ? `回收站实例 ${viewing.code}` : '回收站实例'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setViewing(null)}>关闭</Button>
            <Button
              variant="primary"
              disabled={busy}
              onClick={async () => {
                if (viewing) {
                  setViewing(null);
                  await handleRestore(viewing);
                }
              }}
            >
              <RotateCcw className="w-3.5 h-3.5" /> 恢复此实例
            </Button>
          </>
        }
      >
        {viewing && (
          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            <div className="col-span-2">
              <div className="text-xs font-semibold text-ink-2 mb-1">标题</div>
              <div className="text-sm font-semibold text-ink-0">{viewing.title}</div>
            </div>
            <div>
              <div className="text-xs font-semibold text-ink-2 mb-1">工作项类型</div>
              <div className="text-sm text-ink-1">{typeNameOf(viewing.typeId)}</div>
            </div>
            <div>
              <div className="text-xs font-semibold text-ink-2 mb-1">状态 / 生命周期</div>
              <div className="text-sm text-ink-1">
                {viewing.status} · {viewing.lifecycleState}
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold text-ink-2 mb-1">移入回收站时间</div>
              <div className="text-sm text-ink-1 tabular-nums">{formatDateTime(viewing.deletedAt)}</div>
            </div>
            <div>
              <div className="text-xs font-semibold text-ink-2 mb-1">自定义字段值数量</div>
              <div className="text-sm text-ink-1 tabular-nums">
                {Object.keys(viewing.fields).length}
              </div>
            </div>
          </div>
        )}
      </Dialog>

      {/* 彻底删除二次确认 */}
      <Dialog
        open={pendingDelete !== null}
        onClose={() => !busy && setPendingDelete(null)}
        title={`彻底删除 ${pendingDelete?.code ?? ''}？`}
        description="彻底删除后实例及其子任务、评论、角色绑定将被清除且不可恢复，其他实例中指向它的关联引用也会被一并清理。操作留痕（审计日志）将永久保留。"
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setPendingDelete(null)}>
              取消
            </Button>
            <Button
              variant="danger"
              disabled={!deleteAcknowledged || busy}
              onClick={() => void handlePermanentDelete()}
            >
              <Trash2 className="w-3.5 h-3.5" /> 确认彻底删除
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {pendingDelete && (
            <div className="rounded-[6px] bg-canvas-subtle border border-border px-3 py-2 text-xs text-ink-1">
              <span className="font-semibold text-ink-0">{pendingDelete.title}</span> · {typeNameOf(pendingDelete.typeId)}
            </div>
          )}
          <Checkbox
            checked={deleteAcknowledged}
            onChange={setDeleteAcknowledged}
            label="我已知晓彻底删除不可恢复"
          >
            我已知晓此操作不可恢复
          </Checkbox>
        </div>
      </Dialog>

      {/* 导入确认 */}
      <Dialog
        open={pendingImport !== null}
        onClose={() => setPendingImport(null)}
        title="确认导入快照并覆盖本地数据？"
        description="导入会用快照内容整体替换当前浏览器中的全部工作区数据，当前未导出的修改将丢失。"
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setPendingImport(null)}>
              取消
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => void handleCommitImport()}>
              <FileJson2 className="w-3.5 h-3.5" /> 确认导入
            </Button>
          </>
        }
      >
        {pendingImport && (
          <div className="space-y-3">
            <div className="text-xs text-ink-muted break-all">文件：{pendingImport.fileName}</div>
            <div className="grid grid-cols-3 gap-2">
              {importSummary.map(([label, count]) => (
                <div key={label} className="rounded-[6px] bg-canvas-subtle border border-border px-3 py-2">
                  <div className="text-xs text-ink-2">{label}</div>
                  <div className="text-base font-semibold text-ink-0 tabular-nums">{count}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
