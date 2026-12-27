import { z } from 'zod';
import {
  AccessPresetSchema,
  DeletionStateSchema,
  FlowModeSchema,
  IdSchema,
  IsoDateTimeSchema,
} from './common.js';

/** 空间 slug 校验规则：>=2 字符，小写字母/数字/-/_，且不以 _ 开头 */
export const SpaceSlugSchema = z
  .string()
  .min(2, '空间 slug 至少 2 个字符')
  .max(64, '空间 slug 最多 64 个字符')
  .regex(/^[a-z0-9-][a-z0-9_-]*$/, 'slug 仅允许小写字母、数字、-、_，且不能以 _ 开头');

/** 空间实体（一级业务隔离容器） */
export const SpaceSchema = z.object({
  id: IdSchema,
  slug: SpaceSlugSchema,
  name: z.string().min(1).max(100),
  description: z.string().default(''),
  icon: z.string().default('layers'),
  accessPreset: AccessPresetSchema.default('team_collab'),
  deletionState: DeletionStateSchema.default('active'),
  deletedAt: IsoDateTimeSchema.optional(),
  createdBy: IdSchema,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Space = z.infer<typeof SpaceSchema>;

/** 工作项类型实体（与具体行业完全解耦） */
export const WorkItemTypeSchema = z.object({
  id: IdSchema,
  spaceId: IdSchema,
  typeKey: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9][a-z0-9_-]*$/, 'typeKey 仅允许小写字母、数字、-、_'),
  codePrefix: z.string().min(1).max(12).default('ITEM'),
  name: z.string().min(1).max(80),
  description: z.string().default(''),
  icon: z.string().default('workflow'),
  flowMode: FlowModeSchema,
  enabled: z.boolean().default(true),
  defaultTableColumns: z.array(z.string()).default([]),
  copyWhitelistKeys: z.array(z.string()).default([]),
  codeSeq: z.number().int().min(1).default(1),
  sortOrder: z.number().int().default(0),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type WorkItemType = z.infer<typeof WorkItemTypeSchema>;
