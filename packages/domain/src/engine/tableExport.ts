import { z } from 'zod';
import { ConditionGroupSchema } from '../types/field.js';
import type { WorkItemInstance } from '../types/instance.js';
import { GroupSpecSchema, SortSpecSchema } from '../types/view.js';

/** UTF-8 BOM，确保 Excel 打开 CSV 时中文不乱码 */
export const CSV_UTF8_BOM = '\uFEFF';

export interface CsvColumnDef<TRow> {
  key: string;
  header: string;
  accessor: (row: TRow) => unknown;
}

/** 将单个单元格值安全序列化为 CSV 字符串（转义双引号、逗号与换行） */
export function escapeCsvCell(value: unknown): string {
  if (value === undefined || value === null) return '';
  let text: string;
  if (Array.isArray(value)) {
    text = value
      .map((item) => (item === undefined || item === null ? '' : String(item)))
      .filter(Boolean)
      .join('、');
  } else if (typeof value === 'boolean') {
    text = value ? '是' : '否';
  } else if (typeof value === 'object') {
    text = JSON.stringify(value);
  } else {
    text = String(value);
  }
  const needsQuote = /[",\r\n]/.test(text);
  if (!needsQuote) return text;
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * 纯函数：将可见列与筛选后行生成带 UTF-8 BOM 的 CSV 文本
 * 零 DOM 依赖，可在 Node 与浏览器环境直接复用
 */
export function buildCsvString<TRow>(
  columns: readonly CsvColumnDef<TRow>[],
  rows: readonly TRow[],
): string {
  const headerLine = columns.map((col) => escapeCsvCell(col.header)).join(',');
  const dataLines = rows.map((row) =>
    columns.map((col) => escapeCsvCell(col.accessor(row))).join(','),
  );
  return `${CSV_UTF8_BOM}${[headerLine, ...dataLines].join('\n')}`;
}

export interface BatchInstancePatch {
  priority?: string;
  ownerIds?: string[];
  plannedEnd?: string | undefined;
  fields?: Record<string, unknown>;
  terminate?: { reason: string };
  softDelete?: boolean;
}

export interface BatchUpdateOptions {
  actorId: string;
  batchId?: string;
  nowIso?: string;
  isSpaceAdmin?: boolean;
}

export interface BatchUpdateResult {
  updated: WorkItemInstance[];
  skippedFrozenIds: string[];
  skippedLockedFieldKeys: Record<string, string[]>;
  batchId: string;
}

/**
 * 纯函数：对目标实例执行批量更新合并
 * - 自动跳过已冻结实例（lifecycleState === 'frozen'），返回 skippedFrozenIds
 * - 非管理员自动跳过被 lockedFieldKeys 锁定的字段
 * - 统一生成/透传 batchId 供审计留痕共用
 */
export function applyBatchInstanceUpdate(
  instances: readonly WorkItemInstance[],
  targetIds: readonly string[],
  patch: BatchInstancePatch,
  options: BatchUpdateOptions,
): BatchUpdateResult {
  const targetSet = new Set(targetIds);
  const nowIso = options.nowIso ?? new Date().toISOString();
  const batchId =
    options.batchId ??
    `batch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  const updated: WorkItemInstance[] = [];
  const skippedFrozenIds: string[] = [];
  const skippedLockedFieldKeys: Record<string, string[]> = {};

  for (const inst of instances) {
    if (!targetSet.has(inst.id)) continue;

    // 冻结实例禁止批量写操作，自动跳过并记录
    if (inst.lifecycleState === 'frozen') {
      skippedFrozenIds.push(inst.id);
      continue;
    }

    let next: WorkItemInstance = {
      ...inst,
      fields: { ...inst.fields },
      ownerIds: [...inst.ownerIds],
      currentAssigneeIds: [...inst.currentAssigneeIds],
      lockedFieldKeys: [...inst.lockedFieldKeys],
      updatedBy: options.actorId,
      updatedAt: nowIso,
    };

    if (patch.priority !== undefined) {
      next.priority = patch.priority;
    }

    if (patch.ownerIds !== undefined) {
      next.ownerIds = [...patch.ownerIds];
      if (next.currentAssigneeIds.length === 0) {
        next.currentAssigneeIds = [...patch.ownerIds];
      }
    }

    if ('plannedEnd' in patch) {
      next.plannedEnd = patch.plannedEnd || undefined;
    }

    if (patch.fields) {
      const skippedKeys: string[] = [];
      for (const [key, val] of Object.entries(patch.fields)) {
        if (next.lockedFieldKeys.includes(key) && !options.isSpaceAdmin) {
          skippedKeys.push(key);
          continue;
        }
        next.fields[key] = val;
      }
      if (skippedKeys.length > 0) {
        skippedLockedFieldKeys[inst.id] = skippedKeys;
      }
    }

    if (patch.terminate) {
      next = {
        ...next,
        lifecycleState: 'terminated',
        terminationReason: patch.terminate.reason.trim() || '批量终止',
        status: '已终止',
      };
    }

    if (patch.softDelete) {
      next = {
        ...next,
        deletionState: 'soft_deleted',
        deletedAt: nowIso,
      };
    }

    updated.push(next);
  }

  return {
    updated,
    skippedFrozenIds,
    skippedLockedFieldKeys,
    batchId,
  };
}

/** 个人视图偏好 schema（存 localStorage，不污染公共视图定义） */
export const PersonalTablePrefsSchema = z.object({
  rowHeight: z.enum(['compact', 'standard', 'comfortable']).default('standard'),
  pinPrimary: z.boolean().default(true),
  columnWidths: z.record(z.string(), z.number().min(72).max(680)).default({}),
  hiddenColumnIds: z.array(z.string()).default([]),
  columnOrder: z.array(z.string()).default([]),
});
export type PersonalTablePrefs = z.infer<typeof PersonalTablePrefsSchema>;

/** 视图公共配置持久化校验 schema */
export const SaveViewConfigSchema = z.object({
  filterTree: ConditionGroupSchema.optional(),
  sorts: z.array(SortSpecSchema).max(3),
  groupBy: z.array(GroupSpecSchema).max(2),
  includeTerminated: z.boolean(),
});

/** 批量操作参数校验 schema */
export const BatchActionParamsSchema = z.object({
  targetIds: z.array(z.string().min(1)).min(1),
  action: z.enum(['priority', 'owner', 'planned_end', 'terminate', 'soft_delete', 'remove_fixed']),
  priority: z.string().optional(),
  ownerId: z.string().optional(),
  plannedEnd: z.string().optional(),
  reason: z.string().optional(),
});
