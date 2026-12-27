import { useCallback, useMemo } from 'react';
import {
  FieldDefSchema,
  FormLayoutSchema,
  RoleDefSchema,
  SpaceSchema,
  TemplateVersionSchema,
  WorkflowTemplateSchema,
  WorkItemTypeSchema,
  parseAtBoundary,
  parseWorkspaceSnapshot,
  safeParseWorkspaceSnapshot,
  type FieldDef,
  type FormLayout,
  type RoleDef,
  type Space,
  type TemplateVersion,
  type WorkflowTemplate,
  type WorkItemType,
  type WorkspaceSnapshot,
} from '@nodeflow/domain';
import { useApp } from '../../context/AppContext';
import { buildSnapshotFilename, downloadJsonFile, readJsonFile } from '../../lib/fileTransfer';

/**
 * 后台写操作的命令式外壳：Zod 边界解析 → 仓储持久化 → 刷新工作区。
 * 面板只收集草稿并通过这些回调抛出变更，不直接触碰仓储。
 * 每个动作解析为一条成功文案，供面板展示结果提示。
 */
export interface AdminActions {
  saveSpace(space: Space): Promise<string>;
  saveWorkItemType(type: WorkItemType): Promise<string>;
  saveField(field: FieldDef): Promise<string>;
  saveLayout(layout: FormLayout): Promise<string>;
  saveRole(role: RoleDef): Promise<string>;
  saveTemplate(template: WorkflowTemplate): Promise<string>;
  publishTemplateVersion(template: WorkflowTemplate, nextVersion: TemplateVersion): Promise<string>;
  restoreInstance(instanceId: string): Promise<string>;
  permanentlyDeleteInstance(instanceId: string): Promise<string>;
  exportSnapshotFile(): Promise<string>;
  /** 读取并校验导入文件；校验失败抛出可读错误，成功返回待确认的快照 */
  importSnapshotFile(file: File): Promise<WorkspaceSnapshot>;
  /** 用户确认后真正覆盖本地数据 */
  commitImport(snapshot: WorkspaceSnapshot): Promise<string>;
}

export function useAdminActions(): AdminActions {
  const { repo, currentUser, refreshWorkspace } = useApp();
  const actorId = currentUser?.id ?? 'u_owner';

  const commit = useCallback(
    async (work: () => Promise<void>, summary: string) => {
      await work();
      await refreshWorkspace();
      return summary;
    },
    [refreshWorkspace],
  );

  return useMemo<AdminActions>(
    () => ({
      saveSpace: (space) =>
        commit(async () => {
          await repo.saveSpace(parseAtBoundary(SpaceSchema, space, '空间配置'), actorId);
        }, `空间「${space.name}」已保存`),

      saveWorkItemType: (type) =>
        commit(async () => {
          await repo.saveWorkItemType(
            parseAtBoundary(WorkItemTypeSchema, type, '工作项类型'),
            actorId,
          );
        }, `工作项类型「${type.name}」已保存`),

      saveField: (field) =>
        commit(async () => {
          await repo.saveField(parseAtBoundary(FieldDefSchema, field, '字段定义'), actorId);
        }, `字段「${field.label}」已保存`),

      saveLayout: (layout) =>
        commit(async () => {
          await repo.saveLayout(parseAtBoundary(FormLayoutSchema, layout, '表单布局'), actorId);
        }, `布局已保存（${layout.scope === 'detail' ? '详情页' : '新建页'}）`),

      saveRole: (role) =>
        commit(async () => {
          await repo.saveRole(parseAtBoundary(RoleDefSchema, role, '流程角色'), actorId);
        }, `流程角色「${role.name}」已保存`),

      saveTemplate: (template) =>
        commit(async () => {
          await repo.saveTemplate(
            parseAtBoundary(WorkflowTemplateSchema, template, '流程模板'),
            actorId,
          );
        }, `流程模板「${template.name}」已保存`),

      publishTemplateVersion: (template, nextVersion) =>
        commit(async () => {
          const parsedVersion = parseAtBoundary(TemplateVersionSchema, nextVersion, '流程模板版本');
          const parsedTemplate = parseAtBoundary(
            WorkflowTemplateSchema,
            {
              ...template,
              latestVersionId: parsedVersion.id,
              updatedAt: parsedVersion.publishedAt,
            },
            '流程模板',
          );
          await repo.saveTemplateVersion(parsedVersion, actorId);
          await repo.saveTemplate(parsedTemplate, actorId);
        }, `已发布「${template.name}」新版本 v${nextVersion.versionNo}`),

      restoreInstance: (instanceId) =>
        commit(async () => {
          await repo.restoreInstance(instanceId, actorId);
        }, '实例已从回收站恢复'),

      permanentlyDeleteInstance: (instanceId) =>
        commit(async () => {
          await repo.permanentlyDeleteInstance(instanceId, actorId);
        }, '实例已被彻底删除，不可恢复'),

      exportSnapshotFile: async () => {
        const snapshot = await repo.exportSnapshot();
        // 导出前自检：保证下载的产物本身就能通过边界 Schema 被重新导入
        parseWorkspaceSnapshot(snapshot);
        downloadJsonFile(buildSnapshotFilename(), snapshot);
        return `已导出完整快照：${snapshot.spaces.length} 个空间 / ${snapshot.workItemTypes.length} 个类型 / ${snapshot.instances.length} 条实例`;
      },

      importSnapshotFile: async (file) => {
        const raw = await readJsonFile(file);
        const result = safeParseWorkspaceSnapshot(raw);
        if (!result.ok) {
          throw new Error(`快照校验未通过，已拒绝导入：${result.errors.join('；')}`);
        }
        return result.snapshot;
      },

      commitImport: (snapshot) =>
        commit(async () => {
          // 确认弹窗期间对象可能被改动，落库前再过一次边界解析
          await repo.importSnapshot(parseWorkspaceSnapshot(snapshot));
        }, '快照已导入并覆盖本地数据'),
    }),
    [repo, actorId, commit],
  );
}
