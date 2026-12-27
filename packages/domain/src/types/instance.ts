import { z } from 'zod';
import {
  DeletionStateSchema,
  GateDecisionSchema,
  IdSchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  LifecycleStateSchema,
  NodeActivationStateSchema,
  NodeRunStatusSchema,
} from './common.js';

/** 阶段门单轮评审签认记录 */
export const GateReviewRecordSchema = z.object({
  id: IdSchema,
  round: z.number().int().min(1),
  decision: z.enum(['passed', 'rejected']),
  reviewerId: IdSchema,
  comment: z.string().default(''),
  returnedToNodeDefId: IdSchema.optional(),
  resetNodeDefIds: z.array(IdSchema).default([]),
  decidedAt: IsoDateTimeSchema,
});
export type GateReviewRecord = z.infer<typeof GateReviewRecordSchema>;

/** 轻量子任务运行态实例（固定二态 todo | done） */
export const SubtaskInstanceSchema = z.object({
  id: IdSchema,
  instanceId: IdSchema,
  nodeInstanceId: IdSchema,
  presetDefId: IdSchema.optional(),
  title: z.string().min(1),
  status: z.enum(['todo', 'done']).default('todo'),
  assigneeIds: z.array(IdSchema).default([]),
  plannedStart: IsoDateSchema.optional(),
  plannedEnd: IsoDateSchema.optional(),
  estimateDays: z.number().nonnegative().optional(),
  isBlocker: z.boolean().default(false),
  deliverableRequired: z.boolean().default(false),
  deliverableValue: z.string().optional(),
  source: z.enum(['preset', 'manual']).default('manual'),
  allowDelete: z.boolean().default(true),
  deletionState: DeletionStateSchema.default('active'),
  sortOrder: z.number().int().default(0),
  completedAt: IsoDateTimeSchema.optional(),
  completedBy: IdSchema.optional(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type SubtaskInstance = z.infer<typeof SubtaskInstanceSchema>;

/** 节点运行态实例 */
export const NodeInstanceSchema = z.object({
  id: IdSchema,
  instanceId: IdSchema,
  nodeDefId: IdSchema,
  runStatus: NodeRunStatusSchema.default('not_started'),
  activationState: NodeActivationStateSchema.default('active'),
  assigneeIds: z.array(IdSchema).default([]),
  confirmedByIds: z.array(IdSchema).default([]),
  plannedStart: IsoDateSchema.optional(),
  plannedEnd: IsoDateSchema.optional(),
  estimateDays: z.number().nonnegative().optional(),
  actualHours: z.number().nonnegative().optional(),
  progress: z.number().min(0).max(100).default(0),
  nodeFields: z.record(z.string(), z.unknown()).default({}),
  isFrozen: z.boolean().default(false),
  autoCompleted: z.boolean().default(false),
  gateDecision: GateDecisionSchema.default('pending'),
  gateRecords: z.array(GateReviewRecordSchema).default([]),
  actualStartAt: IsoDateTimeSchema.optional(),
  actualEndAt: IsoDateTimeSchema.optional(),
  updatedAt: IsoDateTimeSchema,
});
export type NodeInstance = z.infer<typeof NodeInstanceSchema>;

/** 工作项实例（字段定义与实例值严格分离） */
export const WorkItemInstanceSchema = z.object({
  id: IdSchema,
  spaceId: IdSchema,
  typeId: IdSchema,
  code: z.string().min(1),
  templateId: IdSchema,
  templateVersionId: IdSchema,
  title: z.string().min(1),
  description: z.string().default(''),
  status: z.string().default('未开始'),
  currentStateId: IdSchema.optional(),
  isCompleted: z.boolean().default(false),
  lifecycleState: LifecycleStateSchema.default('active'),
  terminationReason: z.string().optional(),
  deletionState: DeletionStateSchema.default('active'),
  deletedAt: IsoDateTimeSchema.optional(),
  ownerIds: z.array(IdSchema).default([]),
  currentAssigneeIds: z.array(IdSchema).default([]),
  priority: z.string().optional(),
  plannedStart: IsoDateSchema.optional(),
  plannedEnd: IsoDateSchema.optional(),
  watchers: z.array(IdSchema).default([]),
  /** 结构化自定义字段值（键为稳定 fieldKey） */
  fields: z.record(z.string(), z.unknown()).default({}),
  /** 被节点事件锁定只读的字段集合 */
  lockedFieldKeys: z.array(z.string()).default([]),
  /** 已关闭/归档但保留历史值的字段 key */
  archivedFieldKeys: z.array(z.string()).default([]),
  /** 运行态节点列表（节点流使用，状态流可为空） */
  nodeInstances: z.array(NodeInstanceSchema).default([]),
  createdBy: IdSchema,
  createdAt: IsoDateTimeSchema,
  updatedBy: IdSchema,
  updatedAt: IsoDateTimeSchema,
  completedAt: IsoDateTimeSchema.optional(),
});
export type WorkItemInstance = z.infer<typeof WorkItemInstanceSchema>;
