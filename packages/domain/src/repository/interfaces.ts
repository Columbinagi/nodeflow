import type { ViewQueryResult } from '../engine/viewQueryEngine.js';
import type { AuditLog, Comment, Notification } from '../types/audit.js';
import type { FieldDef } from '../types/field.js';
import type {
  SubtaskInstance,
  WorkItemInstance,
} from '../types/instance.js';
import type { FormLayout } from '../types/layout.js';
import type {
  InstanceRoleMember,
  PermissionPolicy,
  RoleDef,
  User,
  UserGroup,
} from '../types/role.js';
import type { Space, WorkItemType } from '../types/space.js';
import type { ViewDef, ViewQueryRequest } from '../types/view.js';
import type {
  TemplateVersion,
  WorkflowTemplate,
} from '../types/workflow.js';

/** 工作区完整快照结构（供 IndexedDB 持久化与 JSON 导入导出共用） */
export interface WorkspaceSnapshot {
  schemaVersion: number;
  exportedAt: string;
  users: User[];
  userGroups: UserGroup[];
  spaces: Space[];
  workItemTypes: WorkItemType[];
  fields: FieldDef[];
  layouts: FormLayout[];
  roles: RoleDef[];
  instanceRoleMembers: InstanceRoleMember[];
  permissionPolicies: PermissionPolicy[];
  templates: WorkflowTemplate[];
  templateVersions: TemplateVersion[];
  instances: WorkItemInstance[];
  subtasks: SubtaskInstance[];
  views: ViewDef[];
  comments: Comment[];
  notifications: Notification[];
  auditLogs: AuditLog[];
}

/**
 * 统一仓储异步契约（M1 使用 IndexedDbRepository，M2 无缝替换为 HttpRepository）
 */
export interface IRepository {
  /** 初始化并确保种子数据就绪 */
  init(): Promise<void>;

  /** 读取当前全部用户 */
  listUsers(): Promise<User[]>;

  /** 空间 */
  listSpaces(includeDeleted?: boolean): Promise<Space[]>;
  getSpace(spaceId: string): Promise<Space | undefined>;
  saveSpace(space: Space, actorId?: string): Promise<Space>;

  /** 工作项类型 */
  listWorkItemTypes(spaceId: string): Promise<WorkItemType[]>;
  getWorkItemType(typeId: string): Promise<WorkItemType | undefined>;
  saveWorkItemType(type: WorkItemType, actorId?: string): Promise<WorkItemType>;

  /** 字段与布局 */
  listFields(typeId: string): Promise<FieldDef[]>;
  saveField(field: FieldDef, actorId?: string): Promise<FieldDef>;
  listLayouts(typeId: string): Promise<FormLayout[]>;
  saveLayout(layout: FormLayout, actorId?: string): Promise<FormLayout>;

  /** 角色与策略 */
  listRoles(typeId: string): Promise<RoleDef[]>;
  saveRole(role: RoleDef, actorId?: string): Promise<RoleDef>;
  listInstanceRoleMembers(instanceId: string): Promise<InstanceRoleMember[]>;
  listPermissionPolicies(spaceId: string): Promise<PermissionPolicy[]>;

  /** 流程模板与不可变版本 */
  listTemplates(spaceId: string, typeId?: string): Promise<WorkflowTemplate[]>;
  getTemplateVersion(versionId: string): Promise<TemplateVersion | undefined>;
  listTemplateVersions(templateId?: string): Promise<TemplateVersion[]>;
  saveTemplate(template: WorkflowTemplate, actorId?: string): Promise<WorkflowTemplate>;
  saveTemplateVersion(version: TemplateVersion, actorId?: string): Promise<TemplateVersion>;

  /** 工作项实例 */
  listInstances(spaceId?: string, typeId?: string): Promise<WorkItemInstance[]>;
  getInstance(instanceId: string): Promise<WorkItemInstance | undefined>;
  saveInstance(instance: WorkItemInstance, actorId?: string, auditSummary?: string): Promise<WorkItemInstance>;
  softDeleteInstance(instanceId: string, actorId: string): Promise<void>;
  restoreInstance(instanceId: string, actorId: string): Promise<void>;
  /** 彻底清除已软删实例（活动实例调用会被拒绝），不可恢复 */
  permanentlyDeleteInstance(instanceId: string, actorId: string): Promise<void>;

  /** 通用查询 */
  queryInstances(req: ViewQueryRequest, now?: Date): Promise<ViewQueryResult>;

  /** 轻量子任务 */
  listSubtasks(instanceId?: string): Promise<SubtaskInstance[]>;
  saveSubtask(subtask: SubtaskInstance, actorId?: string): Promise<SubtaskInstance>;

  /** 视图、评论、通知、审计 */
  listViews(spaceId: string, typeId: string): Promise<ViewDef[]>;
  saveView(view: ViewDef): Promise<ViewDef>;
  deleteView(viewId: string): Promise<void>;

  listComments(instanceId?: string): Promise<Comment[]>;
  addComment(comment: Comment): Promise<Comment>;

  listNotifications(recipientId?: string): Promise<Notification[]>;
  addNotification(notification: Notification): Promise<Notification>;
  markNotificationRead(notificationId: string): Promise<void>;
  markAllNotificationsRead(recipientId: string): Promise<void>;

  listAuditLogs(spaceId?: string, instanceId?: string): Promise<AuditLog[]>;
  appendAuditLog(log: AuditLog): Promise<AuditLog>;

  /** 快照导入导出与一键重置 */
  exportSnapshot(): Promise<WorkspaceSnapshot>;
  importSnapshot(snapshot: WorkspaceSnapshot): Promise<void>;
  resetToSeed(seed?: WorkspaceSnapshot): Promise<void>;
}
