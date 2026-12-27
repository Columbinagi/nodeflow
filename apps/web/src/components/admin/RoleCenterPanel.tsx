import React, { useEffect, useState } from 'react';
import { Plus, Settings2, ShieldCheck, UserCog, Users } from 'lucide-react';
import {
  createRoleDraft,
  finalizeRoleEdit,
  validateRoleKey,
  type RoleDef,
  type User,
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
} from '../ui';
import { EmptyState, LockNote, PanelHeader, ReadOnlyValue, pickEnum } from './AdminShared';
import type { AdminActions } from './useAdminActions';
import { useActionState } from './useActionState';
import { newId } from '../../lib/ids';

export interface RoleCenterPanelProps {
  type: WorkItemType;
  roles: RoleDef[];
  users: User[];
  actions: Pick<AdminActions, 'saveRole'>;
}

const VISIBILITY_MODES: ReadonlyArray<{
  value: RoleDef['visibilityMode'];
  label: string;
  description: string;
}> = [
  { value: 'always', label: '始终显示', description: '实例创建后该角色始终出现在负责人区域' },
  { value: 'conditional', label: '条件显示', description: '满足条件时才出现（条件在流程模板中配置）' },
  { value: 'on_demand', label: '按需指派', description: '默认不出现，需要时由有权限的成员手动添加' },
];
const VISIBILITY_VALUES: ReadonlyArray<RoleDef['visibilityMode']> = VISIBILITY_MODES.map((m) => m.value);

const VISIBILITY_LABELS: Record<RoleDef['visibilityMode'], string> = {
  always: '始终显示',
  conditional: '条件显示',
  on_demand: '按需指派',
};

/** 编辑弹窗的受控草稿：由面板持有，弹窗只通过 onPatch 抛出变更 */
interface RoleEditorState {
  /** undefined = 新建 */
  original: RoleDef | undefined;
  draft: RoleDef;
}

interface RoleEditorDialogProps {
  state: RoleEditorState;
  roles: RoleDef[];
  users: User[];
  busy: boolean;
  onPatch: (patch: Partial<RoleDef>) => void;
  onClose: () => void;
  onSubmit: (role: RoleDef) => Promise<boolean>;
}

function RoleEditorDialog({ state, roles, users, busy, onPatch, onClose, onSubmit }: RoleEditorDialogProps) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { draft, original } = state;
  const originalId = original?.id;

  // 每次打开（或切换目标角色）时清空上一次的校验错误
  useEffect(() => {
    setErrors({});
  }, [originalId]);

  const liveRoleKeyError =
    !original && draft.roleKey.trim() ? validateRoleKey(draft.roleKey, roles)[0]?.message : undefined;

  const handleSubmit = async () => {
    const result = finalizeRoleEdit({ original, draft, siblings: roles });
    if (!result.ok) {
      const map: Record<string, string> = {};
      for (const err of result.errors) {
        if (!(err.path in map)) map[err.path] = err.message;
      }
      setErrors(map);
      return;
    }
    const ok = await onSubmit(result.role);
    if (ok) onClose();
  };

  return (
    <Dialog
      open
      onClose={() => !busy && onClose()}
      title={original ? `编辑角色 · ${original.name}` : '新建流程角色'}
      description="流程角色是与具体人员分离的「岗位帽子」：模板节点按角色指派，实例创建时再由默认成员或实际指派填充。"
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void handleSubmit()}>
            {original ? '保存修改' : '创建角色'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField label="角色名称" required error={errors.name} htmlFor="role-editor-name">
            <Input
              id="role-editor-name"
              autoFocus
              value={draft.name}
              maxLength={40}
              onChange={(e) => onPatch({ name: e.target.value })}
              placeholder="例如：质量评审人"
            />
          </FormField>
          <FormField
            label="roleKey"
            required
            error={errors.roleKey ?? liveRoleKeyError}
            hint="小写字母 / 数字 / 下划线；同一类型内唯一，创建后被模板引用不可修改"
            trailing={original ? <LockNote /> : undefined}
          >
            {original ? (
              <ReadOnlyValue>
                <LockNote>不可变</LockNote>
                {original.roleKey}
              </ReadOnlyValue>
            ) : (
              <Input
                value={draft.roleKey}
                spellCheck={false}
                className="font-mono text-xs"
                onChange={(e) => onPatch({ roleKey: e.target.value })}
                placeholder="例如：qa_reviewer"
              />
            )}
          </FormField>
        </div>

        <div className="flex flex-wrap items-center gap-6">
          <label className="inline-flex items-center gap-2 text-xs text-ink-secondary">
            <Switch
              checked={draft.isOwner}
              onChange={(isOwner) => onPatch({ isOwner })}
              label="该角色为负责人"
            />
            负责人角色（isOwner）
          </label>
          <label className="inline-flex items-center gap-2 text-xs text-ink-secondary">
            <Switch
              checked={draft.singleOnly}
              onChange={(singleOnly) => onPatch({ singleOnly })}
              label="该角色仅限单人"
            />
            仅限单人（singleOnly）
          </label>
        </div>

        <FormField
          label="出现方式"
          required
          hint={VISIBILITY_MODES.find((m) => m.value === draft.visibilityMode)?.description}
          htmlFor="role-editor-visibility"
        >
          <Select
            id="role-editor-visibility"
            value={draft.visibilityMode}
            onChange={(e) => onPatch({ visibilityMode: pickEnum(e.target.value, VISIBILITY_VALUES, 'always') })}
          >
            {VISIBILITY_MODES.map((mode) => (
              <option key={mode.value} value={mode.value}>
                {mode.label}
              </option>
            ))}
          </Select>
        </FormField>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-ink-0">默认成员</div>
          <ChipMultiSelect
            ariaLabel="角色默认成员"
            value={draft.defaultUserIds}
            onChange={(defaultUserIds) => onPatch({ defaultUserIds })}
            options={users.map((user) => ({
              value: user.id,
              label: `${user.displayName}${user.title ? ` · ${user.title}` : ''}`,
            }))}
            emptyText="当前空间没有可选成员"
          />
          <p className="text-xs text-ink-2">
            新建实例时自动把这些成员填入该角色。
            {draft.singleOnly && draft.defaultUserIds.length > 1
              ? '该角色已限单人，实际生效时只取第一位。'
              : '可多选。'}
          </p>
        </div>
      </div>
    </Dialog>
  );
}

export function RoleCenterPanel({ type, roles, users, actions }: RoleCenterPanelProps) {
  const { busy, notice, execute, clearNotice } = useActionState();
  const [editor, setEditor] = useState<RoleEditorState | null>(null);

  const userNameOf = (userId: string) => users.find((u) => u.id === userId)?.displayName ?? userId;

  const patchEditor = (patch: Partial<RoleDef>) =>
    setEditor((prev) => (prev ? { ...prev, draft: { ...prev.draft, ...patch } } : prev));

  const openCreate = () =>
    setEditor({
      original: undefined,
      draft: createRoleDraft({ roleId: newId('role'), typeId: type.id, sortOrder: roles.length + 1 }),
    });

  const openEdit = (role: RoleDef) => setEditor({ original: role, draft: structuredClone(role) });

  const handleSubmit = async (role: RoleDef): Promise<boolean> => execute(() => actions.saveRole(role));

  // 列表上的快捷开关同样经规则函数归一化（锁定 roleKey）后再过边界校验落库
  const handleQuickToggle = async (role: RoleDef, patch: Partial<RoleDef>) => {
    const result = finalizeRoleEdit({ original: role, draft: { ...role, ...patch }, siblings: roles });
    if (!result.ok) return;
    await execute(() => actions.saveRole(result.role));
  };

  return (
    <div className="space-y-4">
      <PanelHeader
        title="流程角色"
        description={
          <>
            管理「{type.name}」的流程角色。roleKey 创建后被模板节点引用，不可修改；默认成员在新建实例时自动填入角色。
          </>
        }
      >
        <Button variant="primary" size="sm" onClick={openCreate}>
          <Plus className="w-3.5 h-3.5" /> 新建角色
        </Button>
      </PanelHeader>

      {notice && (
        <Alert tone={notice.tone} className="justify-between">
          <span>{notice.text}</span>
          <Button variant="ghost" size="sm" onClick={clearNotice} aria-label="关闭提示">
            知道了
          </Button>
        </Alert>
      )}

      <Card className="overflow-hidden">
        {roles.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={ShieldCheck}
              title="该类型还没有流程角色"
              description="点击右上角「新建角色」，为模板节点定义可指派的岗位帽子。"
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="bg-canvas-subtle border-b border-border text-xs font-semibold text-ink-2">
                  <th className="py-2.5 px-4 whitespace-nowrap">角色</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-center">负责人</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-center">仅限单人</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">出现方式</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">默认成员</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-sm">
                {roles.map((role) => (
                  <tr key={role.id} className="hover:bg-fill-0">
                    <td className="py-3 px-4 min-w-[180px]">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-ink-0">{role.name}</span>
                        {role.isOwner && <Badge tone="blue">负责人</Badge>}
                      </div>
                      <code className="text-xs text-ink-2 font-mono">{role.roleKey}</code>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <Switch
                        checked={role.isOwner}
                        disabled={busy}
                        onChange={(isOwner) => void handleQuickToggle(role, { isOwner })}
                        label={`将「${role.name}」设为负责人角色`}
                      />
                    </td>
                    <td className="py-3 px-4 text-center">
                      <Switch
                        checked={role.singleOnly}
                        disabled={busy}
                        onChange={(singleOnly) => void handleQuickToggle(role, { singleOnly })}
                        label={`将「${role.name}」设为仅限单人`}
                      />
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs text-ink-secondary">
                      {VISIBILITY_LABELS[role.visibilityMode]}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-1">
                        {role.defaultUserIds.length === 0 ? (
                          <span className="text-xs text-ink-faint inline-flex items-center gap-1">
                            <Users className="w-3 h-3" /> 无
                          </span>
                        ) : (
                          role.defaultUserIds.map((userId) => (
                            <span
                              key={userId}
                              className="inline-flex items-center gap-1 px-2 h-5 rounded-[3px] bg-fill-0 border border-border text-xs text-ink-1"
                            >
                              <UserCog className="w-3 h-3 text-ink-2" />
                              {userNameOf(userId)}
                            </span>
                          ))
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Button variant="ghost" size="sm" onClick={() => openEdit(role)}>
                        <Settings2 className="w-3.5 h-3.5" /> 编辑
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {editor && (
        <RoleEditorDialog
          state={editor}
          roles={roles}
          users={users}
          busy={busy}
          onPatch={patchEditor}
          onClose={() => setEditor(null)}
          onSubmit={handleSubmit}
        />
      )}
    </div>
  );
}
