import { z } from 'zod';
import { EnableStatusSchema, IdSchema, IsoDateTimeSchema } from './common.js';

/** 一期核心 13 种 + 轻量 1 种 + 二期预留 4 种 */
export const FieldDataTypeSchema = z.enum([
  // 13 核心
  'text',
  'textarea',
  'richtext',
  'number',
  'single_select',
  'multi_select',
  'boolean',
  'date',
  'datetime',
  'date_range',
  'user',
  'attachment',
  'url',
  // 1 轻量关联
  'relation',
  // 4 二期预留
  'cascader',
  'formula',
  'subtable',
  'external_signal',
]);
export type FieldDataType = z.infer<typeof FieldDataTypeSchema>;

/** 选项定义（严禁用 label 作为值主键，必须使用不可变 optionId） */
export const OptionDefSchema = z.object({
  optionId: IdSchema,
  label: z.string().min(1),
  color: z.string().default('#64748B'),
  disabled: z.boolean().default(false),
  exclusive: z.boolean().optional(),
  sortOrder: z.number().int().default(0),
});
export type OptionDef = z.infer<typeof OptionDefSchema>;

/** 条件比较操作符 */
export const ConditionOperatorSchema = z.enum([
  'eq',
  'neq',
  'contains',
  'in',
  'not_in',
  'is_empty',
  'is_not_empty',
  'gt',
  'lt',
  'between',
]);
export type ConditionOperator = z.infer<typeof ConditionOperatorSchema>;

/** 动态时间口径 */
export const DynamicDatePresetSchema = z.enum([
  'today',
  'this_week',
  'this_month',
  'last_n_days',
  'next_n_days',
  'overdue',
]);
export type DynamicDatePreset = z.infer<typeof DynamicDatePresetSchema>;

export const DynamicDateValueSchema = z.object({
  preset: DynamicDatePresetSchema,
  n: z.number().int().positive().optional(),
});
export type DynamicDateValue = z.infer<typeof DynamicDateValueSchema>;

/** 单个条件叶节点 */
export const ConditionLeafSchema = z.object({
  kind: z.literal('rule'),
  fieldKey: z.string().min(1),
  operator: ConditionOperatorSchema,
  value: z.unknown().optional(),
  dynamicDate: DynamicDateValueSchema.optional(),
});
export type ConditionLeaf = z.infer<typeof ConditionLeafSchema>;

/** 条件树（支持 AND/OR 递归嵌套） */
export type ConditionGroup = {
  kind: 'group';
  logic: 'and' | 'or';
  children: ConditionExpr[];
};

export type ConditionExpr = ConditionLeaf | ConditionGroup;

export const ConditionExprSchema: z.ZodType<ConditionExpr> = z.lazy(() =>
  z.union([
    ConditionLeafSchema,
    z.object({
      kind: z.literal('group'),
      logic: z.enum(['and', 'or']),
      children: z.array(ConditionExprSchema),
    }),
  ]),
);

export const ConditionGroupSchema: z.ZodType<ConditionGroup> = z.object({
  kind: z.literal('group'),
  logic: z.enum(['and', 'or']),
  children: z.array(ConditionExprSchema),
});

/** 默认值生命周期策略（显式区分，规避官方规则冲突） */
export const DefaultValueStrategySchema = z.enum(['init_only', 'recompute_if_untouched']);
export type DefaultValueStrategy = z.infer<typeof DefaultValueStrategySchema>;

/** 默认值规则 */
export const DefaultRuleSchema = z.object({
  strategy: DefaultValueStrategySchema.default('init_only'),
  value: z.unknown().optional(),
  /** 条件化默认值（首条命中生效） */
  conditionalValues: z
    .array(
      z.object({
        when: ConditionExprSchema,
        value: z.unknown(),
      }),
    )
    .optional(),
  /** 排期偏移规则（相对基准日期 fieldKey 按日历天计算） */
  dateOffset: z
    .object({
      baseFieldKey: z.string(),
      offsetDays: z.number().int(),
      mode: z.enum(['calendar', 'workday']).default('calendar'),
    })
    .optional(),
});
export type DefaultRule = z.infer<typeof DefaultRuleSchema>;

/** 数字格式化配置（原值存储，展示层格式化） */
export const NumberFormatSchema = z.object({
  decimals: z.number().int().min(0).max(8).default(0),
  thousandSeparator: z.boolean().default(true),
  scale: z.enum(['none', 'percent', 'thousand', 'ten_thousand']).default('none'),
  prefix: z.string().optional(),
  suffix: z.string().optional(),
});
export type NumberFormat = z.infer<typeof NumberFormatSchema>;

/** 关联字段配置（一期仅同空间单层关联） */
export const RelationConfigSchema = z.object({
  targetTypeId: IdSchema.optional(),
  multiple: z.boolean().default(true),
  relationKind: z.enum(['normal', 'hierarchy']).default('normal'),
});
export type RelationConfig = z.infer<typeof RelationConfigSchema>;

/** 字段级规则摘要 */
export const FieldRuleSchema = z.object({
  validityExpr: ConditionExprSchema.optional(),
  visibleExpr: ConditionExprSchema.optional(),
  requiredExpr: ConditionExprSchema.optional(),
  required: z.boolean().default(false),
  defaultRule: DefaultRuleSchema.optional(),
});
export type FieldRule = z.infer<typeof FieldRuleSchema>;

/** 字段定义实体（定义与实例值严格分离） */
export const FieldDefSchema = z.object({
  id: IdSchema,
  typeId: IdSchema,
  fieldKey: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z][a-z0-9_]*$/, 'fieldKey 须以小写字母开头，仅含小写字母/数字/下划线'),
  label: z.string().min(1).max(80),
  description: z.string().default(''),
  dataType: FieldDataTypeSchema,
  isSystem: z.boolean().default(false),
  multiple: z.boolean().default(false),
  options: z.array(OptionDefSchema).default([]),
  numberFormat: NumberFormatSchema.optional(),
  relationConfig: RelationConfigSchema.optional(),
  validityExpr: ConditionExprSchema.optional(),
  visibleExpr: ConditionExprSchema.optional(),
  required: z.boolean().default(false),
  requiredExpr: ConditionExprSchema.optional(),
  defaultRule: DefaultRuleSchema.optional(),
  uniqueCheck: z.boolean().default(false),
  status: EnableStatusSchema.default('active'),
  sortOrder: z.number().int().default(0),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type FieldDef = z.infer<typeof FieldDefSchema>;
