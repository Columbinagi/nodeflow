import type { NodeInstance, WorkItemInstance } from '../types/instance.js';
import type { AuthAction, PermissionPolicy, User } from '../types/role.js';
import type { Space } from '../types/space.js';

export interface AuthResource {
  spaceId: string;
  typeId?: string;
  instance?: WorkItemInstance;
  nodeInstance?: NodeInstance;
  fieldKey?: string;
}

export interface AuthContext {
  space?: Space;
  policies?: PermissionPolicy[];
  userGroupIds?: string[];
  instanceRoleIds?: string[];
}

export interface AuthDecision {
  allowed: boolean;
  reason?: string;
  code?:
    | 'DENIED_BY_POLICY'
    | 'FROZEN'
    | 'TERMINATED'
    | 'NO_FIELD_VIEW'
    | 'FIELD_LOCKED'
    | 'NO_WATCHERS_EDIT'
    | 'ADMIN_REQUIRED'
    | 'READONLY_SPACE';
}

function policyMatches(
  policy: PermissionPolicy,
  user: User,
  action: AuthAction,
  resource: AuthResource,
  ctx: AuthContext,
): boolean {
  if (policy.spaceId !== resource.spaceId) return false;
  if (!policy.actions.includes(action)) return false;

  // 主体匹配
  const groupIds = ctx.userGroupIds ?? [];
  const roleIds = ctx.instanceRoleIds ?? [];
  const subjectMatched =
    policy.subjectType === 'everyone' ||
    (policy.subjectType === 'user' && policy.subjectId === user.id) ||
    (policy.subjectType === 'group' && groupIds.includes(policy.subjectId)) ||
    (policy.subjectType === 'role' && roleIds.includes(policy.subjectId));
  if (!subjectMatched) return false;

  // 作用域匹配
  switch (policy.scope) {
    case 'space':
      return true;
    case 'type':
      return !policy.targetId || policy.targetId === resource.typeId;
    case 'instance':
      return !policy.targetId || policy.targetId === resource.instance?.id;
    case 'node':
      return !policy.targetId || policy.targetId === resource.nodeInstance?.nodeDefId;
    case 'field':
      return !policy.fieldKey || policy.fieldKey === resource.fieldKey;
  }
}

const WRITE_ACTIONS: ReadonlySet<AuthAction> = new Set([
  'instance.edit',
  'field.edit',
  'watchers.edit',
  'node.complete',
  'node.rollback',
  'node.delete',
  'node.restore',
  'subtask.manage',
]);

/**
 * 统一鉴权器（禁止优先、允许取宽 + 三条避坑硬守卫）
 * 一期个人 Owner 全权，但底层完整执行策略求值与避坑拦截。
 */
export function authorize(
  user: User,
  action: AuthAction,
  resource: AuthResource,
  ctx: AuthContext = {},
): AuthDecision {
  const policies = ctx.policies ?? [];

  // 避坑守卫 1：冻结实例 / 冻结节点禁止一切普通写操作
  if (WRITE_ACTIONS.has(action)) {
    if (resource.instance?.lifecycleState === 'frozen') {
      return {
        allowed: false,
        code: 'FROZEN',
        reason: '实例已冻结，只读状态下禁止执行写操作，请先解冻。',
      };
    }
    if (resource.nodeInstance?.isFrozen) {
      return {
        allowed: false,
        code: 'FROZEN',
        reason: '该节点已冻结，只读状态下禁止执行写操作。',
      };
    }
    if (
      resource.instance?.lifecycleState === 'terminated' &&
      action !== 'instance.view'
    ) {
      return {
        allowed: false,
        code: 'TERMINATED',
        reason: '实例已终止，请先恢复实例再执行写操作。',
      };
    }
  }

  // 避坑守卫 2：节点事件锁定字段只读，仅管理员可强制解锁（普通编辑一律拦截）
  if (
    action === 'field.edit' &&
    resource.fieldKey &&
    resource.instance?.lockedFieldKeys.includes(resource.fieldKey) &&
    !user.isSpaceAdmin
  ) {
    return {
      allowed: false,
      code: 'FIELD_LOCKED',
      reason: `字段「${resource.fieldKey}」已被流程事件锁定为只读。`,
    };
  }

  // 先检查显式 deny 策略（禁止优先，管理员也受显式 deny 约束，除非强制回滚）
  const matchedPolicies = policies.filter((p) =>
    policyMatches(p, user, action, resource, ctx),
  );
  if (matchedPolicies.some((p) => p.effect === 'deny')) {
    return {
      allowed: false,
      code: 'DENIED_BY_POLICY',
      reason: '当前权限策略明确禁止执行该操作。',
    };
  }

  // 避坑守卫 3：无字段查看权 → 禁止编辑字段（防止 API 越权绕过）
  if (action === 'field.edit') {
    const viewDecision = authorize(
      user,
      'field.view',
      resource,
      ctx,
    );
    if (!viewDecision.allowed) {
      return {
        allowed: false,
        code: 'NO_FIELD_VIEW',
        reason: '无该字段查看权限，禁止编辑该字段（防越权硬约束）。',
      };
    }
  }

  // 避坑守卫 4：修改关注人需具备 watchers.edit（不能绕过关注人编辑权）
  if (action === 'watchers.edit' && resource.fieldKey === 'watchers') {
    const watcherPolicies = policies.filter((p) =>
      policyMatches(p, user, 'watchers.edit', resource, ctx),
    );
    if (watcherPolicies.some((p) => p.effect === 'deny')) {
      return {
        allowed: false,
        code: 'NO_WATCHERS_EDIT',
        reason: '无关注人字段编辑权限，禁止修改关注人。',
      };
    }
  }

  // 强制回滚仅限管理员
  if (action === 'node.force_rollback' && !user.isSpaceAdmin) {
    return {
      allowed: false,
      code: 'ADMIN_REQUIRED',
      reason: '强制回滚自动完成节点需要空间管理员权限。',
    };
  }

  // 显式 allow 优先
  if (matchedPolicies.some((p) => p.effect === 'allow')) {
    return { allowed: true };
  }

  // 管理员默认全权（在未被显式 deny 的前提下）
  if (user.isSpaceAdmin) {
    return { allowed: true };
  }

  // 无显式策略时，依据空间简化预设放行/收紧
  const preset = ctx.space?.accessPreset ?? 'team_collab';
  if (preset === 'private') {
    return {
      allowed: false,
      code: 'DENIED_BY_POLICY',
      reason: '当前空间为个人私有模式，仅空间管理员可访问。',
    };
  }
  if (preset === 'team_readonly') {
    const readOnlyAllowed: ReadonlySet<AuthAction> = new Set([
      'instance.view',
      'field.view',
      'comment.create',
    ]);
    if (!readOnlyAllowed.has(action)) {
      return {
        allowed: false,
        code: 'READONLY_SPACE',
        reason: '当前空间为团队只读模式，禁止修改数据。',
      };
    }
    return { allowed: true };
  }

  // team_collab：默认允许常规协作操作，管理类仅管理员
  const adminOnlyActions: ReadonlySet<AuthAction> = new Set([
    'space.manage',
    'template.manage',
    'node.force_rollback',
  ]);
  if (adminOnlyActions.has(action)) {
    return {
      allowed: false,
      code: 'ADMIN_REQUIRED',
      reason: '该操作需要空间管理员权限。',
    };
  }
  return { allowed: true };
}
