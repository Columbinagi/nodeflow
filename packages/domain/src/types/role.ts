import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema } from './common.js';

/** 用户实体（一期内置模拟账号，底层外键完整引用 userId） */
export const UserSchema = z.object({
  id: IdSchema,
  email: z.string().email(),
  displayName: z.string().min(1),
  avatarColor: z.string().default('#2563EB'),
  title: z.string().default(''),
  isSpaceAdmin: z.boolean().default(false),
  status: z.enum(['active', 'disabled']).default('active'),
  createdAt: IsoDateTimeSchema,
});
export type User = z.infer<typeof UserSchema>;

/** 用户组（多人协同预留） */
export const UserGroupSchema = z.object({
  id: IdSchema,
  spaceId: IdSchema,
  name: z.string().min(1),
  memberIds: z.array(IdSchema).default([]),
  createdAt: IsoDateTimeSchema,
});
export type UserGroup = z.infer<typeof UserGroupSchema>;

/** 流程角色定义（岗位帽子，与实例人分离） */
export const RoleDefSchema = z.object({
  id: IdSchema,
  typeId: IdSchema,
  roleKey: z.string().min(1),
  name: z.string().min(1),
  isOwner: z.boolean().default(false),
  visibilityMode: z.enum(['always', 'conditional', 'on_demand']).default('always'),
  singleOnly: z.boolean().default(false),
  defaultUserIds: z.array(IdSchema).default([]),
  sortOrder: z.number().int().default(0),
});
export type RoleDef = z.infer<typeof RoleDefSchema>;

/** 实例角色成员绑定 */
export const InstanceRoleMemberSchema = z.object({
  id: IdSchema,
  instanceId: IdSchema,
  roleId: IdSchema,
  userIds: z.array(IdSchema).default([]),
  manualOverridden: z.boolean().default(false),
  updatedAt: IsoDateTimeSchema,
});
export type InstanceRoleMember = z.infer<typeof InstanceRoleMemberSchema>;

/** 权限动作枚举 */
export const AuthActionSchema = z.enum([
  'space.manage',
  'instance.view',
  'instance.create',
  'instance.edit',
  'instance.delete',
  'instance.terminate',
  'instance.freeze',
  'field.view',
  'field.edit',
  'watchers.edit',
  'node.complete',
  'node.rollback',
  'node.force_rollback',
  'node.delete',
  'node.restore',
  'subtask.manage',
  'template.manage',
  'comment.create',
  'comment.delete',
]);
export type AuthAction = z.infer<typeof AuthActionSchema>;

/** 权限策略表（预留多人协同：禁止优先、允许取宽） */
export const PermissionPolicySchema = z.object({
  id: IdSchema,
  spaceId: IdSchema,
  subjectType: z.enum(['user', 'group', 'role', 'everyone']),
  subjectId: IdSchema,
  effect: z.enum(['allow', 'deny']),
  actions: z.array(AuthActionSchema),
  scope: z.enum(['space', 'type', 'field', 'instance', 'node']).default('space'),
  targetId: z.string().optional(),
  fieldKey: z.string().optional(),
  createdAt: IsoDateTimeSchema,
});
export type PermissionPolicy = z.infer<typeof PermissionPolicySchema>;
