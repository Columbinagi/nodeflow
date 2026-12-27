import { z } from 'zod';
import { formatZodError } from '../engine/boundary.js';
import { AuditLogSchema, CommentSchema, NotificationSchema } from '../types/audit.js';
import { FieldDefSchema } from '../types/field.js';
import {
  SubtaskInstanceSchema,
  WorkItemInstanceSchema,
} from '../types/instance.js';
import { FormLayoutSchema } from '../types/layout.js';
import {
  InstanceRoleMemberSchema,
  PermissionPolicySchema,
  RoleDefSchema,
  UserGroupSchema,
  UserSchema,
} from '../types/role.js';
import { SpaceSchema, WorkItemTypeSchema } from '../types/space.js';
import { ViewDefSchema } from '../types/view.js';
import {
  TemplateVersionSchema,
  WorkflowTemplateSchema,
} from '../types/workflow.js';
import type { WorkspaceSnapshot } from './interfaces.js';

/**
 * 工作区完整快照的边界 Schema。
 * JSON 文件导入、跨端传输等外部数据必须先经此解析，才能进入仓储与内部逻辑；
 * 各实体复用自身 Schema，缺失的默认值在解析时自动补齐，未知键被剥离。
 */
export const WorkspaceSnapshotSchema = z.object({
  schemaVersion: z.number().int().min(1),
  exportedAt: z.string().min(1),
  users: z.array(UserSchema),
  userGroups: z.array(UserGroupSchema),
  spaces: z.array(SpaceSchema),
  workItemTypes: z.array(WorkItemTypeSchema),
  fields: z.array(FieldDefSchema),
  layouts: z.array(FormLayoutSchema),
  roles: z.array(RoleDefSchema),
  instanceRoleMembers: z.array(InstanceRoleMemberSchema),
  permissionPolicies: z.array(PermissionPolicySchema),
  templates: z.array(WorkflowTemplateSchema),
  templateVersions: z.array(TemplateVersionSchema),
  instances: z.array(WorkItemInstanceSchema),
  subtasks: z.array(SubtaskInstanceSchema),
  views: z.array(ViewDefSchema),
  comments: z.array(CommentSchema),
  notifications: z.array(NotificationSchema),
  auditLogs: z.array(AuditLogSchema),
});

export type WorkspaceSnapshotInput = z.input<typeof WorkspaceSnapshotSchema>;

export type SnapshotParseResult =
  | { ok: true; snapshot: WorkspaceSnapshot }
  | { ok: false; errors: string[] };

/**
 * 解析未知来源的快照数据（UI 导入入口使用）。
 * 非法数据返回可读的错误列表，绝不静默放行。
 */
export function safeParseWorkspaceSnapshot(raw: unknown): SnapshotParseResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, errors: ['文件内容不是 JSON 对象，无法识别为工作区快照'] };
  }
  const result = WorkspaceSnapshotSchema.safeParse(raw);
  if (result.success) return { ok: true, snapshot: result.data };
  return { ok: false, errors: formatZodError(result.error) };
}

/** 解析未知来源的快照数据；非法数据抛出 ZodError */
export function parseWorkspaceSnapshot(raw: unknown): WorkspaceSnapshot {
  return WorkspaceSnapshotSchema.parse(raw);
}
