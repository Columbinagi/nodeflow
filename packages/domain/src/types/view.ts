import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema, PaginationRequestSchema } from './common.js';
import { ConditionGroupSchema } from './field.js';

/** 6 个核心流程投影控件键 */
export const ControlKeySchema = z.enum([
  'active_nodes',
  'node_schedule',
  'participants',
  'delay_flag',
  'latest_comment',
  'node_completed_at',
]);
export type ControlKey = z.infer<typeof ControlKeySchema>;

/** 统一列源协议 */
export const ColumnSourceSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('field'),
    fieldKey: z.string().min(1),
  }),
  z.object({
    kind: z.literal('control'),
    controlKey: ControlKeySchema,
    params: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({
    kind: z.literal('relation'),
    fieldKey: z.string().min(1),
    targetFieldKey: z.string().min(1),
  }),
]);
export type ColumnSource = z.infer<typeof ColumnSourceSchema>;

/** 排序定义 */
export const SortSpecSchema = z.object({
  source: ColumnSourceSchema,
  direction: z.enum(['asc', 'desc']).default('asc'),
});
export type SortSpec = z.infer<typeof SortSpecSchema>;

/** 分组定义（最多 2 级） */
export const GroupSpecSchema = z.object({
  source: ColumnSourceSchema,
  showEmpty: z.boolean().default(true),
});
export type GroupSpec = z.infer<typeof GroupSpecSchema>;

/** 视图定义实体 */
export const ViewDefSchema = z.object({
  id: IdSchema,
  spaceId: IdSchema,
  typeId: IdSchema,
  name: z.string().min(1),
  viewKind: z.enum(['condition', 'fixed']).default('condition'),
  viewMode: z.enum(['table', 'canvas', 'kanban', 'gantt']).default('table'),
  filterTree: ConditionGroupSchema.optional(),
  sorts: z.array(SortSpecSchema).default([]),
  groupBy: z.array(GroupSpecSchema).max(2).default([]),
  projections: z.array(ColumnSourceSchema).default([]),
  fixedInstanceIds: z.array(IdSchema).default([]),
  includeTerminated: z.boolean().default(false),
  isDefault: z.boolean().default(false),
  sortOrder: z.number().int().default(0),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type ViewDef = z.infer<typeof ViewDefSchema>;

/** 通用查询请求协议 */
export const ViewQueryRequestSchema = z.object({
  spaceId: IdSchema,
  typeId: IdSchema,
  viewKind: z.enum(['condition', 'fixed']).default('condition'),
  fixedInstanceIds: z.array(IdSchema).optional(),
  filterTree: ConditionGroupSchema.optional(),
  sorts: z.array(SortSpecSchema).optional(),
  groupBy: z.array(GroupSpecSchema).max(2).optional(),
  projections: z.array(ColumnSourceSchema).default([]),
  includeTerminated: z.boolean().default(false),
  includeDeleted: z.boolean().default(false),
  pagination: PaginationRequestSchema.default({ pageSize: 50 }),
});
export type ViewQueryRequest = z.infer<typeof ViewQueryRequestSchema>;

/** 延期标识 5 态 */
export type DelayFlag =
  | { state: 'overdue'; overdueDays: number; label: string }
  | { state: 'due_today'; overdueDays: 0; label: string }
  | { state: 'incomplete_schedule'; label: string }
  | { state: 'normal'; label: string }
  | { state: 'none'; label: string };

/** 投影计算结果 */
export interface ViewRowControls {
  activeNodes: Array<{
    nodeInstanceId: string;
    nodeDefId: string;
    nodeCode: string;
    name: string;
    nodeKind?: 'normal' | 'execution' | 'gate' | 'milestone' | 'start' | 'process' | 'archive';
    assigneeIds: string[];
    plannedEnd?: string;
    runStatus: string;
  }>;
  nodeSchedule: {
    start?: string;
    end?: string;
    completedCount: number;
    totalActiveCount: number;
  };
  participants: string[];
  delayFlag: DelayFlag;
  latestComment?: {
    id: string;
    authorId: string;
    content: string;
    createdAt: string;
  };
  nodeCompletedAt?: Record<string, string | undefined>;
}
