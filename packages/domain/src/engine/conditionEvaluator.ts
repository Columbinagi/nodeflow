import type {
  ConditionExpr,
  DynamicDateValue,
  FieldDef,
} from '../types/field.js';
import type { FormLayout } from '../types/layout.js';

/** 提取 YYYY-MM-DD 本地日历日期字符串（避免 UTC 时区跨日偏移坑） */
export function toCalendarDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 将 YYYY-MM-DD 或 ISO 字符串解析为本地日历午夜 Date */
export function parseCalendarDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (Number.isNaN(d.getTime())) return null;
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
    return null;
  }
  return d;
}

/** 计算两个日历日期的天数差：a - b（自然日） */
export function diffCalendarDays(a: string, b: string): number {
  const da = parseCalendarDate(a);
  const db = parseCalendarDate(b);
  if (!da || !db) return 0;
  const utcA = Date.UTC(da.getFullYear(), da.getMonth(), da.getDate());
  const utcB = Date.UTC(db.getFullYear(), db.getMonth(), db.getDate());
  return Math.round((utcA - utcB) / 86_400_000);
}

/** 日历加减天数（+0 = 当天，+1 = 次日） */
export function addCalendarDays(dateStr: string, days: number): string {
  const d = parseCalendarDate(dateStr);
  if (!d) return dateStr;
  d.setDate(d.getDate() + days);
  return toCalendarDateString(d);
}

/** 判断值是否为空 */
export function isValueEmpty(val: unknown): boolean {
  if (val === undefined || val === null) return true;
  if (typeof val === 'string') return val.trim().length === 0;
  if (Array.isArray(val)) return val.length === 0;
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if ('start' in obj && 'end' in obj) {
      return isValueEmpty(obj.start) && isValueEmpty(obj.end);
    }
    return Object.keys(obj).length === 0;
  }
  return false;
}

/** 计算动态时间口径对应的日期区间 [start, end]（闭区间） */
export function resolveDynamicDateRange(
  preset: DynamicDateValue,
  now: Date = new Date(),
): { start?: string; end?: string; overdueBefore?: string } {
  const todayStr = toCalendarDateString(now);
  const todayDate = parseCalendarDate(todayStr)!;

  switch (preset.preset) {
    case 'today':
      return { start: todayStr, end: todayStr };
    case 'this_week': {
      // 周一至周日
      const dayOfWeek = todayDate.getDay(); // 0=周日, 1=周一...6=周六
      const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      const start = addCalendarDays(todayStr, diffToMonday);
      const end = addCalendarDays(start, 6);
      return { start, end };
    }
    case 'this_month': {
      const start = toCalendarDateString(
        new Date(todayDate.getFullYear(), todayDate.getMonth(), 1),
      );
      const end = toCalendarDateString(
        new Date(todayDate.getFullYear(), todayDate.getMonth() + 1, 0),
      );
      return { start, end };
    }
    case 'last_n_days': {
      // 含今天：n=7 表示 [今天-6, 今天]
      const n = Math.max(1, preset.n ?? 7);
      return { start: addCalendarDays(todayStr, -(n - 1)), end: todayStr };
    }
    case 'next_n_days': {
      // 不含今天：n=7 表示 [今天+1, 今天+7]
      const n = Math.max(1, preset.n ?? 7);
      return { start: addCalendarDays(todayStr, 1), end: addCalendarDays(todayStr, n) };
    }
    case 'overdue': {
      // 截止日 < 今天
      return { overdueBefore: todayStr };
    }
  }
}

/** 求值动态时间条件 */
export function evaluateDynamicDate(
  rawVal: unknown,
  preset: DynamicDateValue,
  now: Date = new Date(),
): boolean {
  if (typeof rawVal !== 'string' || !rawVal.trim()) return false;
  const parsed = parseCalendarDate(rawVal);
  if (!parsed) return false;
  const dateStr = toCalendarDateString(parsed);
  const range = resolveDynamicDateRange(preset, now);

  if (range.overdueBefore) {
    return dateStr < range.overdueBefore;
  }
  if (range.start && range.end) {
    return dateStr >= range.start && dateStr <= range.end;
  }
  return false;
}

/** 条件求值上下文 */
export interface ConditionEvalContext {
  now?: Date;
}

/** 求值递归嵌套 AND/OR 条件树 */
export function evaluateCondition(
  expr: ConditionExpr | undefined,
  values: Record<string, unknown>,
  ctx: ConditionEvalContext = {},
): boolean {
  if (!expr) return true;
  if (expr.kind === 'group') {
    if (expr.children.length === 0) return true;
    return expr.logic === 'and'
      ? expr.children.every((child) => evaluateCondition(child, values, ctx))
      : expr.children.some((child) => evaluateCondition(child, values, ctx));
  }

  const actual = values[expr.fieldKey];

  // 动态时间口径优先处理
  if (expr.dynamicDate) {
    return evaluateDynamicDate(actual, expr.dynamicDate, ctx.now);
  }

  const expected = expr.value;

  switch (expr.operator) {
    case 'is_empty':
      return isValueEmpty(actual);
    case 'is_not_empty':
      return !isValueEmpty(actual);
    case 'eq':
      if (Array.isArray(actual) && !Array.isArray(expected)) {
        return actual.includes(expected);
      }
      return actual === expected;
    case 'neq':
      if (Array.isArray(actual) && !Array.isArray(expected)) {
        return !actual.includes(expected);
      }
      return actual !== expected;
    case 'contains':
      if (typeof actual === 'string' && typeof expected === 'string') {
        return actual.toLowerCase().includes(expected.toLowerCase());
      }
      if (Array.isArray(actual)) {
        if (Array.isArray(expected)) {
          return expected.every((item) => actual.includes(item));
        }
        return actual.includes(expected);
      }
      return false;
    case 'in': {
      if (!Array.isArray(expected)) return false;
      if (Array.isArray(actual)) {
        return actual.some((item) => expected.includes(item));
      }
      return expected.includes(actual);
    }
    case 'not_in': {
      if (!Array.isArray(expected)) return true;
      if (Array.isArray(actual)) {
        return actual.every((item) => !expected.includes(item));
      }
      return !expected.includes(actual);
    }
    case 'gt': {
      if (typeof actual === 'number' && typeof expected === 'number') {
        return actual > expected;
      }
      if (typeof actual === 'string' && typeof expected === 'string') {
        return actual > expected;
      }
      return false;
    }
    case 'lt': {
      if (typeof actual === 'number' && typeof expected === 'number') {
        return actual < expected;
      }
      if (typeof actual === 'string' && typeof expected === 'string') {
        return actual < expected;
      }
      return false;
    }
    case 'between': {
      if (!Array.isArray(expected) || expected.length !== 2) return false;
      const [min, max] = expected;
      if (typeof actual === 'number' && typeof min === 'number' && typeof max === 'number') {
        return actual >= min && actual <= max;
      }
      if (typeof actual === 'string' && typeof min === 'string' && typeof max === 'string') {
        const d = parseCalendarDate(actual);
        const dateStr = d ? toCalendarDateString(d) : actual;
        return dateStr >= min && dateStr <= max;
      }
      return false;
    }
  }
}

/** 收集条件树中引用的全部 fieldKey */
export function collectConditionFieldKeys(expr: ConditionExpr | undefined): string[] {
  if (!expr) return [];
  if (expr.kind === 'group') {
    const keys = new Set<string>();
    for (const child of expr.children) {
      for (const key of collectConditionFieldKeys(child)) {
        keys.add(key);
      }
    }
    return [...keys];
  }
  return [expr.fieldKey];
}

/** 单字段求值结果 */
export interface EvaluatedFieldState {
  fieldKey: string;
  valid: boolean;
  visible: boolean;
  tabVisible: boolean;
  required: boolean;
  effectiveValue: unknown;
  defaultApplied: boolean;
  defaultStrategy?: 'init_only' | 'recompute_if_untouched';
  readOnly: boolean;
}

export interface EvaluateFieldStateOptions {
  /** 是否处于新建态（决定 init_only 默认值是否触发） */
  isCreate?: boolean;
  /** 被节点事件锁定只读的字段集合 */
  lockedFieldKeys?: string[];
  now?: Date;
}

/**
 * 统一字段规则求值管线
 * 严格顺序：有效性 → 可见性（字段且 Tab）→ 默认值（显式 init_only vs recompute_if_untouched）→ 必填（仅有效且可见）
 */
export function evaluateFieldState(
  fieldDefs: FieldDef[],
  layout: FormLayout | undefined,
  instanceValues: Record<string, unknown>,
  touchedKeys: Set<string> = new Set(),
  options: EvaluateFieldStateOptions = {},
): Record<string, EvaluatedFieldState> {
  const ctx: ConditionEvalContext = { now: options.now };
  const lockedSet = new Set(options.lockedFieldKeys ?? []);
  const isCreate = options.isCreate ?? false;

  // 预计算每个字段所属 Tab 与放置项覆盖规则
  const fieldPlacements = new Map<
    string,
    Array<{
      tabVisible: boolean;
      placementVisible: boolean;
      readOnly: boolean;
      requiredOverride?: boolean;
    }>
  >();

  if (layout) {
    for (const tab of layout.tabs) {
      const tabVisible = evaluateCondition(tab.visibleExpr, instanceValues, ctx);
      for (const group of tab.groups) {
        for (const placement of group.placements) {
          const placementVisible = evaluateCondition(
            placement.visibleExpr,
            instanceValues,
            ctx,
          );
          const arr = fieldPlacements.get(placement.fieldKey) ?? [];
          arr.push({
            tabVisible,
            placementVisible,
            readOnly: placement.readOnly,
            requiredOverride: placement.requiredOverride,
          });
          fieldPlacements.set(placement.fieldKey, arr);
        }
      }
    }
  }

  // 先复制一份值快照，供默认值逐个计算
  const workingValues: Record<string, unknown> = { ...instanceValues };
  const result: Record<string, EvaluatedFieldState> = {};

  for (const field of fieldDefs) {
    // 1. 有效性（最高优先）
    const valid =
      field.status === 'active' &&
      evaluateCondition(field.validityExpr, workingValues, ctx);

    // 2. 可见性（字段自身 visibleExpr AND 至少一个所在 Tab & 放置项可见）
    const placements = fieldPlacements.get(field.fieldKey);
    const hasLayout = Boolean(layout && placements && placements.length > 0);
    const tabVisible = hasLayout
      ? placements!.some((p) => p.tabVisible)
      : true;
    const anyPlacementVisible = hasLayout
      ? placements!.some((p) => p.tabVisible && p.placementVisible)
      : true;
    const selfVisible = evaluateCondition(field.visibleExpr, workingValues, ctx);
    const visible = valid && selfVisible && tabVisible && anyPlacementVisible;

    // 3. 默认值（仅有效时计算；显式区分 init_only vs recompute_if_untouched）
    let effectiveValue = workingValues[field.fieldKey];
    let defaultApplied = false;
    const defaultStrategy = field.defaultRule?.strategy;

    if (valid && field.defaultRule) {
      const touched = touchedKeys.has(field.fieldKey);
      const shouldApply =
        field.defaultRule.strategy === 'init_only'
          ? isCreate && !touched && isValueEmpty(effectiveValue)
          : !touched; // recompute_if_untouched

      if (shouldApply) {
        let computed: unknown = undefined;
        let matched = false;

        if (field.defaultRule.conditionalValues?.length) {
          for (const branch of field.defaultRule.conditionalValues) {
            if (evaluateCondition(branch.when, workingValues, ctx)) {
              computed = branch.value;
              matched = true;
              break;
            }
          }
        }
        if (!matched && field.defaultRule.dateOffset) {
          const baseVal = workingValues[field.defaultRule.dateOffset.baseFieldKey];
          if (typeof baseVal === 'string' && parseCalendarDate(baseVal)) {
            computed = addCalendarDays(
              baseVal,
              field.defaultRule.dateOffset.offsetDays,
            );
            matched = true;
          }
        }
        if (!matched && field.defaultRule.value !== undefined) {
          computed = field.defaultRule.value;
          matched = true;
        }

        if (matched) {
          effectiveValue = computed;
          workingValues[field.fieldKey] = computed;
          defaultApplied = true;
        }
      }
    }

    // 4. 必填（仅对当前有效且可见的字段生效，避免隐藏字段死锁）
    const placementReq = placements?.find((p) => p.requiredOverride !== undefined)?.requiredOverride;
    const rawRequired =
      placementReq ??
      (field.required ||
        (field.requiredExpr
          ? evaluateCondition(field.requiredExpr, workingValues, ctx)
          : false));
    const required = valid && visible && rawRequired;

    // 5. 只读（无效、被节点事件锁或布局设为只读）
    const placementReadOnly = hasLayout
      ? placements!.every((p) => p.readOnly)
      : false;
    const readOnly = !valid || lockedSet.has(field.fieldKey) || placementReadOnly;

    result[field.fieldKey] = {
      fieldKey: field.fieldKey,
      valid,
      visible,
      tabVisible,
      required,
      effectiveValue,
      defaultApplied,
      defaultStrategy,
      readOnly,
    };
  }

  return result;
}
