import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema } from './common.js';
import { ConditionExprSchema, DefaultRuleSchema } from './field.js';

/** 表单布局作用域 */
export const FormLayoutScopeSchema = z.enum([
  'create',
  'detail',
  'node_form',
  'transition_form',
]);
export type FormLayoutScope = z.infer<typeof FormLayoutScopeSchema>;

/** 字段放置项（引用 fieldKey，同字段可多处放置共享同一份实例值） */
export const FieldPlacementSchema = z.object({
  id: IdSchema,
  fieldKey: z.string().min(1),
  colSpan: z.union([z.literal(1), z.literal(2)]).default(1),
  readOnly: z.boolean().default(false),
  requiredOverride: z.boolean().optional(),
  visibleExpr: ConditionExprSchema.optional(),
  defaultRuleOverride: DefaultRuleSchema.optional(),
  labelOverride: z.string().optional(),
  sortOrder: z.number().int().default(0),
});
export type FieldPlacement = z.infer<typeof FieldPlacementSchema>;

/** 字段分组 */
export const GroupDefSchema = z.object({
  id: IdSchema,
  title: z.string().min(1),
  columns: z.union([z.literal(1), z.literal(2)]).default(2),
  collapsible: z.boolean().default(true),
  defaultCollapsed: z.boolean().default(false),
  placements: z.array(FieldPlacementSchema).default([]),
  sortOrder: z.number().int().default(0),
});
export type GroupDef = z.infer<typeof GroupDefSchema>;

/** Tab 页签定义 */
export const TabDefSchema = z.object({
  id: IdSchema,
  key: z.string().min(1),
  title: z.string().min(1),
  builtinKind: z
    .enum(['basic', 'flow', 'subtasks', 'comments', 'audit', 'custom'])
    .default('custom'),
  visibleExpr: ConditionExprSchema.optional(),
  groups: z.array(GroupDefSchema).default([]),
  sortOrder: z.number().int().default(0),
});
export type TabDef = z.infer<typeof TabDefSchema>;

/** 页面布局实体 */
export const FormLayoutSchema = z.object({
  id: IdSchema,
  typeId: IdSchema,
  scope: FormLayoutScopeSchema,
  targetRefId: IdSchema.optional(),
  syncWithDetail: z.boolean().optional(),
  labelPosition: z.enum(['top', 'left']).default('top'),
  tabs: z.array(TabDefSchema).default([]),
  updatedAt: IsoDateTimeSchema,
});
export type FormLayout = z.infer<typeof FormLayoutSchema>;
