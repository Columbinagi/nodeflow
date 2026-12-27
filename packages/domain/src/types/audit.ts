import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema } from './common.js';

/** Append-only 审计日志 */
export const AuditLogSchema = z.object({
  id: IdSchema,
  spaceId: IdSchema,
  actorId: IdSchema,
  action: z.string().min(1),
  objectType: z.enum([
    'space',
    'type',
    'field',
    'layout',
    'role',
    'template',
    'instance',
    'node',
    'subtask',
    'comment',
    'view',
  ]),
  objectId: IdSchema,
  instanceId: IdSchema.optional(),
  summary: z.string().default(''),
  beforeJson: z.unknown().optional(),
  afterJson: z.unknown().optional(),
  source: z.enum(['ui', 'auto_engine', 'api', 'seed']).default('ui'),
  batchId: z.string().optional(),
  createdAt: IsoDateTimeSchema,
});
export type AuditLog = z.infer<typeof AuditLogSchema>;

/** 轻量实例评论 */
export const CommentSchema = z.object({
  id: IdSchema,
  spaceId: IdSchema,
  instanceId: IdSchema,
  authorId: IdSchema,
  parentId: IdSchema.optional(),
  content: z.string().min(1),
  mentions: z.array(IdSchema).default([]),
  isDeleted: z.boolean().default(false),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Comment = z.infer<typeof CommentSchema>;

/** 站内通知 */
export const NotificationKindSchema = z.enum([
  'assigned',
  'unlocked',
  'due_soon',
  'overdue',
  'comment_mention',
  'template_upgrade',
  'system',
]);
export type NotificationKind = z.infer<typeof NotificationKindSchema>;

export const NotificationSchema = z.object({
  id: IdSchema,
  spaceId: IdSchema,
  recipientId: IdSchema,
  kind: NotificationKindSchema,
  title: z.string().min(1),
  body: z.string().default(''),
  instanceId: IdSchema.optional(),
  nodeInstanceId: IdSchema.optional(),
  read: z.boolean().default(false),
  createdAt: IsoDateTimeSchema,
});
export type Notification = z.infer<typeof NotificationSchema>;
