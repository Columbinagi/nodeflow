import { z } from 'zod';
import {
  EnableStatusSchema,
  FlowModeSchema,
  IdSchema,
  IsoDateTimeSchema,
  RoleMatchModeSchema,
} from './common.js';
import { ConditionExprSchema } from './field.js';

/**
 * 节点类型：
 * - 节点流新模板统一使用 'execution'（执行节点）与 'gate'（阶段门节点，非容器）
 * - 保留 'normal' | 'milestone' 兼容既有模板与旧单测
 * - 'start' | 'process' | 'archive' 供状态流 FSM 使用（及节点流兼容归档节点）
 */
export const NodeKindSchema = z.enum([
  'execution',
  'gate',
  'normal',
  'milestone',
  'start',
  'process',
  'archive',
]);
export type NodeKind = z.infer<typeof NodeKindSchema>;

/** 节点完成方式 */
export const CompleteModeSchema = z.enum(['auto', 'single_confirm', 'multi_confirm']);
export type CompleteMode = z.infer<typeof CompleteModeSchema>;

/** 顶层阶段元数据（绝非画布容器框；节点通过 stageId 归属） */
export const StageDefSchema = z.object({
  id: IdSchema,
  code: z.string().min(1),
  name: z.string().min(1),
  summary: z.string().default(''),
  colorToken: z.string().default('#1E3A5F'),
  sortOrder: z.number().int().default(0),
});
export type StageDef = z.infer<typeof StageDefSchema>;

/** 模板级正式交付物目录（承载接力棒与结构化字段映射，类型不限附件） */
export const DeliverableDefSchema = z.object({
  id: IdSchema,
  code: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  fieldKeys: z.array(z.string()).default([]),
  producerNodeId: IdSchema.optional(),
});
export type DeliverableDef = z.infer<typeof DeliverableDefSchema>;

/** 节点输入/输出交付物引用 */
export const NodeIORefSchema = z.object({
  deliverableId: IdSchema.optional(),
  label: z.string().min(1),
});
export type NodeIORef = z.infer<typeof NodeIORefSchema>;

/** 节点作业与验收单核心语义：输入 → 动作 → 输出 ＋ 说明 ＋ 平台标签 */
export const NodeSpecSchema = z.object({
  inputs: z.array(NodeIORefSchema).default([]),
  action: z.string().default(''),
  outputs: z.array(NodeIORefSchema).default([]),
  notes: z.string().default(''),
  platformTag: z.string().optional(),
  roleSummary: z.string().optional(),
});
export type NodeSpec = z.infer<typeof NodeSpecSchema>;

/** 阶段门未通过拦截与退回硬规则 */
export const GateRejectRuleSchema = z.object({
  mode: z.enum(['return_to_node', 'stay_and_revise']).default('return_to_node'),
  returnToNodeId: IdSchema.optional(),
  blockedDownstreamNodeIds: z.array(IdSchema).default([]),
  rejectHint: z.string().min(1),
  lockAfterPass: z.boolean().default(true),
});
export type GateRejectRule = z.infer<typeof GateRejectRuleSchema>;

/** 阶段门节点专属把关策略 */
export const GatePolicySchema = z.object({
  reviewDeliverableIds: z.array(IdSchema).default([]),
  outputConclusionLabel: z.string().default('评审签认结论'),
  freezeReviewedFieldsOnPass: z.boolean().default(false),
  rejectRule: GateRejectRuleSchema,
});
export type GatePolicy = z.infer<typeof GatePolicySchema>;

/** 节点分组框（仅用于并行/范围虚线框；不将 Stage 当作画布容器框） */
export const NodeGroupDefSchema = z.object({
  id: IdSchema,
  title: z.string().min(1),
  kind: z.enum(['parallel', 'scope', 'stage']).default('parallel'),
  description: z.string().optional(),
  colorToken: z.string().optional(),
});
export type NodeGroupDef = z.infer<typeof NodeGroupDefSchema>;

/** 节点事件定义（一期支持 4 种内置事件） */
export const NodeEventDefSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('set_status'),
    trigger: z.enum(['on_enter', 'on_complete']).default('on_complete'),
    statusValue: z.string(),
  }),
  z.object({
    kind: z.literal('set_field'),
    trigger: z.enum(['on_enter', 'on_complete']).default('on_complete'),
    fieldKey: z.string(),
    value: z.unknown(),
  }),
  z.object({
    kind: z.literal('fallback_assignee'),
    trigger: z.enum(['on_enter', 'on_complete']).default('on_enter'),
    roleId: z.string().optional(),
    userIds: z.array(IdSchema),
  }),
  z.object({
    kind: z.literal('lock_fields'),
    trigger: z.enum(['on_enter', 'on_complete']).default('on_complete'),
    fieldKeys: z.array(z.string()),
  }),
]);
export type NodeEventDef = z.infer<typeof NodeEventDefSchema>;

/** 节点排期偏移规则 */
export const ScheduleRuleSchema = z.object({
  mode: z.enum(['calendar', 'workday']).default('calendar'),
  startOffsetDays: z.number().int().default(0),
  durationDays: z.number().int().min(0).default(1),
  baseNodeId: IdSchema.optional(),
});
export type ScheduleRule = z.infer<typeof ScheduleRuleSchema>;

/** 节点负责规则 */
export const AssigneeRuleSchema = z.object({
  roleIds: z.array(IdSchema).default([]),
  defaultUserIds: z.array(IdSchema).default([]),
});
export type AssigneeRule = z.infer<typeof AssigneeRuleSchema>;

/** 节点显隐/裁剪规则（多角色匹配默认 OR） */
export const VisibilityRuleSchema = z.object({
  conditionExpr: ConditionExprSchema.optional(),
  roleIds: z.array(IdSchema).optional(),
  roleMatchMode: RoleMatchModeSchema.default('or'),
});
export type VisibilityRule = z.infer<typeof VisibilityRuleSchema>;

/** 节点表单字段引用 */
export const NodeFormFieldRefSchema = z.object({
  fieldKey: z.string().min(1),
  required: z.boolean().default(false),
  readOnly: z.boolean().default(false),
});
export type NodeFormFieldRef = z.infer<typeof NodeFormFieldRefSchema>;

/** 预置轻量子任务定义 */
export const PresetSubtaskDefSchema = z.object({
  id: IdSchema,
  nodeDefId: IdSchema,
  title: z.string().min(1),
  defaultAssigneeIds: z.array(IdSchema).default([]),
  estimateDays: z.number().nonnegative().optional(),
  offsetStartDays: z.number().int().default(0),
  durationDays: z.number().int().min(0).default(1),
  isBlocker: z.boolean().default(false),
  deliverableRequired: z.boolean().default(false),
  allowDelete: z.boolean().default(false),
  allowDeleteRoleIds: z.array(IdSchema).default([]),
  sortOrder: z.number().int().default(0),
});
export type PresetSubtaskDef = z.infer<typeof PresetSubtaskDefSchema>;

/** 节点系统字段显示偏好（可选，向后兼容） */
export const NodeDisplayOptionsSchema = z.object({
  showEstimate: z.boolean().default(false),
  showSchedule: z.boolean().default(true),
  requireProgress: z.boolean().default(true),
});
export type NodeDisplayOptions = z.infer<typeof NodeDisplayOptionsSchema>;

/** 节点定义（DAG 节点或 FSM 状态共用骨架） */
export const NodeDefSchema = z.object({
  id: IdSchema,
  versionId: IdSchema,
  nodeCode: z.string().min(1),
  apiKey: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  nodeKind: NodeKindSchema.default('execution'),
  stageId: IdSchema.optional(),
  groupId: IdSchema.optional(),
  isMilestone: z.boolean().default(false),
  nodeSpec: NodeSpecSchema.optional(),
  gatePolicy: GatePolicySchema.optional(),
  displayOptions: NodeDisplayOptionsSchema.optional(),
  assigneeRule: AssigneeRuleSchema.default({ roleIds: [], defaultUserIds: [] }),
  completeMode: CompleteModeSchema.default('single_confirm'),
  completeConditionExpr: ConditionExprSchema.optional(),
  visibilityRule: VisibilityRuleSchema.optional(),
  allowDelete: z.boolean().default(false),
  allowDeleteRoleIds: z.array(IdSchema).default([]),
  formFields: z.array(NodeFormFieldRefSchema).default([]),
  formSchemaRef: z.string().optional(),
  extraDependencyNodeIds: z.array(IdSchema).default([]),
  events: z.array(NodeEventDefSchema).default([]),
  scheduleRule: ScheduleRuleSchema.optional(),
  presetSubtasks: z.array(PresetSubtaskDefSchema).default([]),
  columnIndex: z.number().int().min(0).default(0),
  rowIndex: z.number().int().min(0).default(0),
  sortOrder: z.number().int().default(0),
});
export type NodeDef = z.infer<typeof NodeDefSchema>;

/** 边定义（节点流拓扑/条件边 或 状态流合法迁移边） */
export const EdgeDefSchema = z.object({
  id: IdSchema,
  versionId: IdSchema,
  sourceNodeId: IdSchema,
  targetNodeId: IdSchema,
  edgeKind: z.enum(['sequence', 'conditional', 'state_transition', 'dependency']).default('sequence'),
  label: z.string().optional(),
  conditionExpr: ConditionExprSchema.optional(),
  transitionFormRef: z.string().optional(),
  transitionFormFields: z.array(NodeFormFieldRefSchema).default([]),
  sortOrder: z.number().int().default(0),
});
export type EdgeDef = z.infer<typeof EdgeDefSchema>;

/** 节点流全局状态派生规则（首条命中） */
export const StatusRuleSchema = z.object({
  id: IdSchema,
  label: z.string().min(1),
  whenAllCompleted: z.array(IdSchema).optional(),
  whenAnyInProgress: z.array(IdSchema).optional(),
  conditionExpr: ConditionExprSchema.optional(),
  sortOrder: z.number().int().default(0),
});
export type StatusRule = z.infer<typeof StatusRuleSchema>;

/** 模板版本不可变快照 */
export const TemplateVersionSchema = z.object({
  id: IdSchema,
  templateId: IdSchema,
  versionNo: z.number().int().min(1),
  lockVersion: z.number().int().min(1).default(1),
  stages: z.array(StageDefSchema).default([]),
  deliverables: z.array(DeliverableDefSchema).default([]),
  groups: z.array(NodeGroupDefSchema).default([]),
  nodes: z.array(NodeDefSchema).default([]),
  edges: z.array(EdgeDefSchema).default([]),
  statusRules: z.array(StatusRuleSchema).default([]),
  disabledFieldKeys: z.array(z.string()).default([]),
  changelog: z.string().default(''),
  publishedAt: IsoDateTimeSchema,
});
export type TemplateVersion = z.infer<typeof TemplateVersionSchema>;

/** 流程模板元数据 */
export const WorkflowTemplateSchema = z.object({
  id: IdSchema,
  spaceId: IdSchema,
  typeId: IdSchema,
  name: z.string().min(1),
  description: z.string().default(''),
  flowMode: FlowModeSchema,
  status: EnableStatusSchema.default('active'),
  sortOrder: z.number().int().default(0),
  latestVersionId: IdSchema,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type WorkflowTemplate = z.infer<typeof WorkflowTemplateSchema>;
