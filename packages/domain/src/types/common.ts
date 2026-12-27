import { z } from 'zod';

/** 稳定标识字符串（UUID 或可读前缀 ID） */
export const IdSchema = z.string().min(1);
export type Id = z.infer<typeof IdSchema>;

/** ISO 时间戳字符串 */
export const IsoDateTimeSchema = z.string().min(1);
export type IsoDateTime = z.infer<typeof IsoDateTimeSchema>;

/** 日历日期 YYYY-MM-DD */
export const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式须为 YYYY-MM-DD');
export type IsoDate = z.infer<typeof IsoDateSchema>;

/** 流程模式：节点流 (DAG) | 状态流 (FSM) */
export const FlowModeSchema = z.enum(['node_flow', 'state_flow']);
export type FlowMode = z.infer<typeof FlowModeSchema>;

/** 工作项实例生命周期（与完成态、软删态正交） */
export const LifecycleStateSchema = z.enum(['active', 'terminated', 'frozen']);
export type LifecycleState = z.infer<typeof LifecycleStateSchema>;

/** 软删除状态（与生命周期正交） */
export const DeletionStateSchema = z.enum(['active', 'soft_deleted']);
export type DeletionState = z.infer<typeof DeletionStateSchema>;

/** 节点激活状态（解决实例裁剪与模板升级冲突） */
export const NodeActivationStateSchema = z.enum([
  'active',
  'inactive_by_condition',
  'deleted_by_user',
]);
export type NodeActivationState = z.infer<typeof NodeActivationStateSchema>;

/** 节点运行状态 */
export const NodeRunStatusSchema = z.enum([
  'not_started',
  'in_progress',
  'completed',
  'overdue_completed',
]);
export type NodeRunStatus = z.infer<typeof NodeRunStatusSchema>;

/** 阶段门签认结论 */
export const GateDecisionSchema = z.enum(['pending', 'passed', 'rejected']);
export type GateDecision = z.infer<typeof GateDecisionSchema>;

/** 启用/停用状态 */
export const EnableStatusSchema = z.enum(['active', 'disabled']);
export type EnableStatus = z.infer<typeof EnableStatusSchema>;

/** 空间访问预设（一期简化三档） */
export const AccessPresetSchema = z.enum(['private', 'team_readonly', 'team_collab']);
export type AccessPreset = z.infer<typeof AccessPresetSchema>;

/** 角色多条件匹配模式（默认 OR，避免官方默认 AND 易配错痛点） */
export const RoleMatchModeSchema = z.enum(['or', 'and']);
export type RoleMatchMode = z.infer<typeof RoleMatchModeSchema>;

/** 分页请求 */
export const PaginationRequestSchema = z.object({
  cursor: z.string().optional(),
  pageSize: z.number().int().min(1).max(500).default(50),
});
export type PaginationRequest = z.infer<typeof PaginationRequestSchema>;

/** 分页响应 */
export interface PaginatedResult<T> {
  items: T[];
  total: number;
  nextCursor?: string;
  hasMore: boolean;
}

/** 统一系统字段 fieldKey 清单（规范化命名，规避历史混乱） */
export const SYSTEM_FIELD_KEYS = [
  'id',
  'code',
  'title',
  'description',
  'template_id',
  'status',
  'is_completed',
  'lifecycle_state',
  'owner_ids',
  'current_assignee_ids',
  'priority',
  'planned_start',
  'planned_end',
  'watchers',
  'created_by',
  'created_at',
  'updated_by',
  'updated_at',
  'completed_at',
] as const;

export const SystemFieldKeySchema = z.enum(SYSTEM_FIELD_KEYS);
export type SystemFieldKey = z.infer<typeof SystemFieldKeySchema>;

/** 通用错误结构 */
export interface DomainError {
  code: string;
  message: string;
  fieldKey?: string;
  details?: Record<string, unknown>;
}
