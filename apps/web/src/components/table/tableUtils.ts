import {
  PersonalTablePrefsSchema,
  SaveViewConfigSchema,
  BatchActionParamsSchema,
  type ColumnSource,
  type ConditionExpr,
  type ConditionGroup,
  type ConditionOperator,
  type ControlKey,
  type DelayFlag,
  type DynamicDatePreset,
  type FieldDef,
  type GroupSpec,
  type SortSpec,
  type User,
  type ViewDef,
  type ViewQueryRow,
} from '@nodeflow/domain';

export { SaveViewConfigSchema, BatchActionParamsSchema };

/** 飞书项目官方 4 档行高：紧凑 40 / 适中 48 / 高 56 / 超高 72 */
export type RowHeightMode = 'compact' | 'standard' | 'high' | 'extra_high';

export interface PersonalTablePrefs {
  rowHeight: RowHeightMode;
  pinPrimary: boolean;
  columnWidths: Record<string, number>;
  hiddenColumnIds: string[];
  columnOrder: string[];
}

export const ROW_HEIGHT_OPTIONS: ReadonlyArray<{
  value: RowHeightMode;
  label: string;
  cellPadClass: string;
  minRowHeight: number;
}> = [
  { value: 'compact', label: '紧凑', cellPadClass: 'py-1.5 px-3', minRowHeight: 40 },
  { value: 'standard', label: '适中', cellPadClass: 'py-2 px-3', minRowHeight: 48 },
  { value: 'high', label: '高', cellPadClass: 'py-3 px-3', minRowHeight: 56 },
  { value: 'extra_high', label: '超高', cellPadClass: 'py-4 px-3', minRowHeight: 72 },
];

/** 飞书项目官方 5 种延期标识文案 */
export function getDelayFlagLabel(flag: DelayFlag): string {
  switch (flag.state) {
    case 'overdue':
      return flag.label;
    case 'due_today':
      return '今日到期';
    case 'incomplete_schedule':
      return '排期信息不全';
    case 'normal':
      return '正常';
    case 'none':
      return '-';
  }
}

export const PRIORITY_OPTIONS: ReadonlyArray<{
  optionId: string;
  label: string;
  tone: 'red' | 'amber' | 'blue' | 'neutral';
  dotColor: string;
}> = [
  { optionId: 'opt_pri_p0', label: 'P0 紧急', tone: 'red', dotColor: '#DC2626' },
  { optionId: 'opt_pri_p1', label: 'P1 高', tone: 'amber', dotColor: '#D97706' },
  { optionId: 'opt_pri_p2', label: 'P2 中', tone: 'blue', dotColor: '#2563EB' },
  { optionId: 'opt_pri_p3', label: 'P3 低', tone: 'neutral', dotColor: '#64748B' },
];

export function getPriorityMeta(priorityId?: string) {
  return (
    PRIORITY_OPTIONS.find((p) => p.optionId === priorityId) ?? {
      optionId: priorityId ?? 'opt_pri_p2',
      label: priorityId || '未设置',
      tone: 'neutral' as const,
      dotColor: '#94A3B8',
    }
  );
}

export const OPERATOR_LABELS: ReadonlyArray<{
  value: ConditionOperator;
  label: string;
  needsValue: boolean;
}> = [
  { value: 'eq', label: '等于', needsValue: true },
  { value: 'neq', label: '不等于', needsValue: true },
  { value: 'contains', label: '包含', needsValue: true },
  { value: 'in', label: '属于任一', needsValue: true },
  { value: 'not_in', label: '不属于', needsValue: true },
  { value: 'gt', label: '大于', needsValue: true },
  { value: 'lt', label: '小于', needsValue: true },
  { value: 'is_empty', label: '为空', needsValue: false },
  { value: 'is_not_empty', label: '不为空', needsValue: false },
];

export const DYNAMIC_DATE_PRESETS: ReadonlyArray<{
  value: DynamicDatePreset;
  label: string;
  needsN: boolean;
}> = [
  { value: 'today', label: '今天', needsN: false },
  { value: 'this_week', label: '本周', needsN: false },
  { value: 'this_month', label: '本月', needsN: false },
  { value: 'last_n_days', label: '最近 N 天', needsN: true },
  { value: 'next_n_days', label: '未来 N 天', needsN: true },
  { value: 'overdue', label: '已逾期（截止早于今天）', needsN: false },
];

export interface TableColumnMeta {
  id: string;
  label: string;
  kind: 'system' | 'control' | 'custom';
  fieldKey?: string;
  controlKey?: ControlKey;
  source: ColumnSource;
  defaultWidth: number;
  minWidth: number;
  editable: boolean;
  sortable: boolean;
  groupable: boolean;
  fieldDef?: FieldDef;
  isPrimary?: boolean;
}

/** 根据系统列、6 个核心流程投影控件与类型自定义字段构建完整列目录 */
export function buildColumnCatalog(
  fieldDefs: readonly FieldDef[],
  flowMode: 'node_flow' | 'state_flow' = 'node_flow',
): TableColumnMeta[] {
  const catalog: TableColumnMeta[] = [
    {
      id: 'primary',
      label: '编号 / 标题',
      kind: 'system',
      fieldKey: 'title',
      source: { kind: 'field', fieldKey: 'title' },
      defaultWidth: 300,
      minWidth: 220,
      editable: true,
      sortable: true,
      groupable: false,
      isPrimary: true,
    },
    {
      id: 'status',
      label: '状态',
      kind: 'system',
      fieldKey: 'status',
      source: { kind: 'field', fieldKey: 'status' },
      defaultWidth: 150,
      minWidth: 110,
      editable: false,
      sortable: true,
      groupable: true,
    },
    {
      id: 'priority',
      label: '优先级',
      kind: 'system',
      fieldKey: 'priority',
      source: { kind: 'field', fieldKey: 'priority' },
      defaultWidth: 110,
      minWidth: 92,
      editable: true,
      sortable: true,
      groupable: true,
    },
    {
      id: 'ctrl_active_nodes',
      label: flowMode === 'node_flow' ? '进行中节点' : '当前状态节点',
      kind: 'control',
      controlKey: 'active_nodes',
      source: { kind: 'control', controlKey: 'active_nodes' },
      defaultWidth: 220,
      minWidth: 150,
      editable: false,
      sortable: true,
      groupable: false,
    },
    {
      id: 'ctrl_delay_flag',
      label: '延期标识',
      kind: 'control',
      controlKey: 'delay_flag',
      source: { kind: 'control', controlKey: 'delay_flag' },
      defaultWidth: 120,
      minWidth: 96,
      editable: false,
      sortable: true,
      groupable: true,
    },
    {
      id: 'ctrl_node_schedule',
      label: '流程节点排期',
      kind: 'control',
      controlKey: 'node_schedule',
      source: { kind: 'control', controlKey: 'node_schedule' },
      defaultWidth: 190,
      minWidth: 150,
      editable: false,
      sortable: true,
      groupable: false,
    },
    {
      id: 'owner_ids',
      label: '负责人',
      kind: 'system',
      fieldKey: 'owner_ids',
      source: { kind: 'field', fieldKey: 'owner_ids' },
      defaultWidth: 130,
      minWidth: 100,
      editable: true,
      sortable: false,
      groupable: false,
    },
    {
      id: 'planned_end',
      label: '计划截止日',
      kind: 'system',
      fieldKey: 'planned_end',
      source: { kind: 'field', fieldKey: 'planned_end' },
      defaultWidth: 128,
      minWidth: 112,
      editable: true,
      sortable: true,
      groupable: false,
    },
    {
      id: 'ctrl_participants',
      label: '参与人员',
      kind: 'control',
      controlKey: 'participants',
      source: { kind: 'control', controlKey: 'participants' },
      defaultWidth: 156,
      minWidth: 120,
      editable: false,
      sortable: false,
      groupable: false,
    },
    {
      id: 'ctrl_latest_comment',
      label: '最新评论',
      kind: 'control',
      controlKey: 'latest_comment',
      source: { kind: 'control', controlKey: 'latest_comment' },
      defaultWidth: 210,
      minWidth: 150,
      editable: false,
      sortable: true,
      groupable: false,
    },
    {
      id: 'ctrl_node_completed_at',
      label: '节点完成时间',
      kind: 'control',
      controlKey: 'node_completed_at',
      source: { kind: 'control', controlKey: 'node_completed_at' },
      defaultWidth: 146,
      minWidth: 120,
      editable: false,
      sortable: false,
      groupable: false,
    },
  ];

  // 追加非系统自定义字段（按 sortOrder 排序）
  const reservedKeys = new Set(['title', 'status', 'priority', 'owner_ids', 'planned_end', 'planned_start']);
  const customFields = fieldDefs
    .filter((f) => !f.isSystem && f.status === 'active' && !reservedKeys.has(f.fieldKey))
    .sort((a, b) => a.sortOrder - b.sortOrder);

  for (const field of customFields) {
    const editable =
      field.dataType === 'text' ||
      field.dataType === 'textarea' ||
      field.dataType === 'number' ||
      field.dataType === 'single_select' ||
      field.dataType === 'multi_select' ||
      field.dataType === 'boolean' ||
      field.dataType === 'date' ||
      field.dataType === 'url';

    const groupable = field.dataType === 'single_select' || field.dataType === 'boolean';
    catalog.push({
      id: `field_${field.fieldKey}`,
      label: field.label,
      kind: 'custom',
      fieldKey: field.fieldKey,
      source: { kind: 'field', fieldKey: field.fieldKey },
      defaultWidth: field.dataType === 'boolean' ? 104 : field.dataType === 'number' ? 120 : 156,
      minWidth: 96,
      editable,
      sortable: field.dataType !== 'multi_select' && field.dataType !== 'attachment',
      groupable,
      fieldDef: field,
    });
  }

  return catalog;
}

export interface FilterFieldOption {
  fieldKey: string;
  label: string;
  dataType: 'text' | 'number' | 'date' | 'single_select' | 'multi_select' | 'boolean' | 'user';
  options?: ReadonlyArray<{ optionId: string; label: string }>;
}

export function buildFilterFields(
  fieldDefs: readonly FieldDef[],
  users: readonly User[],
): FilterFieldOption[] {
  const base: FilterFieldOption[] = [
    { fieldKey: 'title', label: '标题', dataType: 'text' },
    { fieldKey: 'code', label: '编号', dataType: 'text' },
    { fieldKey: 'status', label: '状态', dataType: 'text' },
    {
      fieldKey: 'priority',
      label: '优先级',
      dataType: 'single_select',
      options: PRIORITY_OPTIONS.map((p) => ({ optionId: p.optionId, label: p.label })),
    },
    {
      fieldKey: 'lifecycle_state',
      label: '生命周期',
      dataType: 'single_select',
      options: [
        { optionId: 'active', label: '进行中' },
        { optionId: 'frozen', label: '已冻结' },
        { optionId: 'terminated', label: '已终止' },
      ],
    },
    {
      fieldKey: 'is_completed',
      label: '是否完成',
      dataType: 'boolean',
    },
    {
      fieldKey: 'owner_ids',
      label: '负责人',
      dataType: 'user',
      options: users.map((u) => ({ optionId: u.id, label: u.displayName })),
    },
    { fieldKey: 'planned_end', label: '计划截止日', dataType: 'date' },
    { fieldKey: 'planned_start', label: '计划开始日', dataType: 'date' },
  ];

  const existingKeys = new Set(base.map((b) => b.fieldKey));
  for (const f of fieldDefs) {
    if (f.status !== 'active' || existingKeys.has(f.fieldKey)) continue;
    if (f.dataType === 'single_select' || f.dataType === 'multi_select') {
      base.push({
        fieldKey: f.fieldKey,
        label: f.label,
        dataType: f.dataType,
        options: f.options.map((o) => ({ optionId: o.optionId, label: o.label })),
      });
    } else if (f.dataType === 'number') {
      base.push({ fieldKey: f.fieldKey, label: f.label, dataType: 'number' });
    } else if (f.dataType === 'boolean') {
      base.push({ fieldKey: f.fieldKey, label: f.label, dataType: 'boolean' });
    } else if (f.dataType === 'date' || f.dataType === 'datetime') {
      base.push({ fieldKey: f.fieldKey, label: f.label, dataType: 'date' });
    } else if (f.dataType === 'user') {
      base.push({
        fieldKey: f.fieldKey,
        label: f.label,
        dataType: 'user',
        options: users.map((u) => ({ optionId: u.id, label: u.displayName })),
      });
    } else {
      base.push({ fieldKey: f.fieldKey, label: f.label, dataType: 'text' });
    }
  }
  return base;
}

/** 统计条件树中的叶子规则数量 */
export function countConditionRules(expr: ConditionExpr | undefined): number {
  if (!expr) return 0;
  if (expr.kind === 'rule') return 1;
  return expr.children.reduce((sum, child) => sum + countConditionRules(child), 0);
}

/** 格式化数字字段展示 */
export function formatFieldNumber(value: unknown, fieldDef?: FieldDef): string {
  if (value === undefined || value === null || value === '') return '-';
  const num = typeof value === 'number' ? value : Number(value);
  if (Number.isNaN(num)) return String(value);
  const fmt = fieldDef?.numberFormat;
  if (!fmt) return num.toLocaleString('zh-CN');
  let scaled = num;
  if (fmt.scale === 'percent') scaled = num * 100;
  else if (fmt.scale === 'thousand') scaled = num / 1_000;
  else if (fmt.scale === 'ten_thousand') scaled = num / 10_000;
  const fixed = scaled.toFixed(fmt.decimals);
  const formatted = fmt.thousandSeparator
    ? Number(fixed).toLocaleString('zh-CN', {
        minimumFractionDigits: fmt.decimals,
        maximumFractionDigits: fmt.decimals,
      })
    : fixed;
  return `${fmt.prefix ?? ''}${formatted}${fmt.suffix ?? ''}`;
}

/** 格式化分组头展示标签（将 optionId / boolean / delay_flag 转为友好中文） */
export function formatGroupLabel(
  rawKey: string,
  fallbackLabel: string,
  source: ColumnSource,
  fieldDefs: readonly FieldDef[],
): string {
  if (rawKey === '__empty__') return '未填写';
  if (source.kind === 'field') {
    if (source.fieldKey === 'priority') {
      return getPriorityMeta(rawKey).label;
    }
    const fieldDef = fieldDefs.find((f) => f.fieldKey === source.fieldKey);
    if (fieldDef?.dataType === 'single_select') {
      const opt = fieldDef.options.find((o) => o.optionId === rawKey);
      if (opt) return opt.label;
    }
    if (fieldDef?.dataType === 'boolean') {
      return rawKey === 'true' ? '是' : '否';
    }
  }
  if (source.kind === 'control' && source.controlKey === 'delay_flag') {
    const num = Number(rawKey);
    if (!Number.isNaN(num)) {
      if (num < 0) return `延期 ${Math.abs(num)} 天`;
      if (num === 1) return '今日到期';
      if (num === 2) return '排期信息不全';
      if (num === 3) return '正常';
      if (num === 4) return '-';
    }
  }
  return fallbackLabel;
}

/** 读取单行中某列用于 CSV 导出的可读文本值 */
export function getCsvCellValue(
  row: ViewQueryRow,
  col: TableColumnMeta,
  users: readonly User[],
): unknown {
  const userName = (uid: string) => users.find((u) => u.id === uid)?.displayName ?? uid;
  if (col.id === 'primary') return `${row.instance.code} ${row.instance.title}`;
  if (col.id === 'status') return row.instance.status;
  if (col.id === 'priority') return getPriorityMeta(row.instance.priority).label;
  if (col.id === 'owner_ids') return row.instance.ownerIds.map(userName).join('、');
  if (col.id === 'planned_end') return row.instance.plannedEnd ?? '';
  if (col.kind === 'control') {
    switch (col.controlKey) {
      case 'active_nodes':
        return row.controls.activeNodes.map((n) => `${n.nodeCode} ${n.name}`).join(' / ');
      case 'delay_flag':
        return getDelayFlagLabel(row.controls.delayFlag);
      case 'node_schedule': {
        const s = row.controls.nodeSchedule;
        const progress = s.totalActiveCount > 0 ? `${s.completedCount}/${s.totalActiveCount}` : '-';
        return `${s.start ?? ''} ~ ${s.end ?? ''} (${progress})`;
      }
      case 'participants':
        return row.controls.participants.map(userName).join('、');
      case 'latest_comment':
        return row.controls.latestComment
          ? `${userName(row.controls.latestComment.authorId)}: ${row.controls.latestComment.content}`
          : '';
      case 'node_completed_at': {
        const vals = Object.values(row.controls.nodeCompletedAt ?? {}).filter(
          (v): v is string => Boolean(v),
        );
        vals.sort();
        return vals[vals.length - 1]?.slice(0, 16).replace('T', ' ') ?? '';
      }
      default:
        return '';
    }
  }
  const fieldDef = col.fieldDef;
  const raw = col.fieldKey ? row.instance.fields[col.fieldKey] : undefined;
  if (!fieldDef) return raw;
  if (fieldDef.dataType === 'single_select') {
    const opt = fieldDef.options.find((o) => o.optionId === raw);
    return opt?.label ?? raw ?? '';
  }
  if (fieldDef.dataType === 'multi_select' && Array.isArray(raw)) {
    return raw
      .map((id) => fieldDef.options.find((o) => o.optionId === id)?.label ?? String(id))
      .join('、');
  }
  if (fieldDef.dataType === 'number') {
    return formatFieldNumber(raw, fieldDef);
  }
  return raw;
}

export const DEFAULT_PERSONAL_PREFS: PersonalTablePrefs = {
  rowHeight: 'standard',
  pinPrimary: true,
  columnWidths: {},
  hiddenColumnIds: [],
  columnOrder: [],
};

function prefsStorageKey(viewId: string): string {
  return `nodeflow_table_prefs_${viewId}`;
}

function isRowHeightMode(val: unknown): val is RowHeightMode {
  return val === 'compact' || val === 'standard' || val === 'high' || val === 'extra_high';
}

export function loadPersonalPrefs(viewId: string): PersonalTablePrefs {
  if (!viewId) return DEFAULT_PERSONAL_PREFS;
  try {
    const raw = localStorage.getItem(prefsStorageKey(viewId));
    if (!raw) return DEFAULT_PERSONAL_PREFS;
    const rawObj = JSON.parse(raw) as Record<string, unknown> | null;
    if (!rawObj || typeof rawObj !== 'object') return DEFAULT_PERSONAL_PREFS;
    // 兼容旧档位 'comfortable' -> 'high'，以及新档位 'high' / 'extra_high'
    const rawRowHeight = rawObj.rowHeight;
    const migratedRowHeight: RowHeightMode =
      rawRowHeight === 'comfortable'
        ? 'high'
        : isRowHeightMode(rawRowHeight)
        ? rawRowHeight
        : 'standard';
    const domainCompatible = { ...rawObj, rowHeight: 'standard' as const };
    const parsed = PersonalTablePrefsSchema.safeParse(domainCompatible);
    if (!parsed.success) return DEFAULT_PERSONAL_PREFS;
    return {
      ...parsed.data,
      rowHeight: migratedRowHeight,
    };
  } catch {
    return DEFAULT_PERSONAL_PREFS;
  }
}

export function savePersonalPrefs(viewId: string, prefs: PersonalTablePrefs): void {
  if (!viewId) return;
  try {
    localStorage.setItem(prefsStorageKey(viewId), JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export function clearPersonalPrefs(viewId: string): void {
  if (!viewId) return;
  try {
    localStorage.removeItem(prefsStorageKey(viewId));
  } catch {
    // ignore
  }
}

/** 比较公共配置是否产生未保存修改 */
export function isPublicConfigDirty(
  view: ViewDef | undefined,
  draft: {
    filterTree: ConditionGroup | undefined;
    sorts: SortSpec[];
    groupBy: GroupSpec[];
    includeTerminated: boolean;
  },
): boolean {
  if (!view) return false;
  const normalize = (v: unknown) => JSON.stringify(v ?? null);
  return (
    normalize(view.filterTree) !== normalize(draft.filterTree) ||
    normalize(view.sorts ?? []) !== normalize(draft.sorts) ||
    normalize(view.groupBy ?? []) !== normalize(draft.groupBy) ||
    Boolean(view.includeTerminated) !== draft.includeTerminated
  );
}

/** 生成安全的文件名 */
export function sanitizeCsvFilename(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'nodeflow_export';
  const dateStr = new Date().toISOString().slice(0, 10);
  return `${cleaned}_${dateStr}.csv`;
}

/** 获取最新节点完成时间字符串 */
export function getLatestNodeCompletedAt(row: ViewQueryRow): string | undefined {
  const map = row.controls.nodeCompletedAt;
  if (!map) return undefined;
  let latest: string | undefined;
  for (const val of Object.values(map)) {
    if (!val) continue;
    if (!latest || val > latest) latest = val;
  }
  return latest;
}
