/**
 * 后台配置器纯函数规则集（函数式核心）
 * - 零 DOM / 零数据库依赖，可被 Vitest 直接单测
 * - 承载「不可变标识」硬规则：fieldKey / typeKey / roleKey 新建后锁定，optionId 生成后不可变
 * - UI 只负责收集草稿并调用这里的函数完成校验与归一化，再经 Zod 解析入库
 */
import { SYSTEM_FIELD_KEYS } from '../types/common.js';
import {
  DefaultRuleSchema,
  NumberFormatSchema,
  type DefaultRule,
  type FieldDataType,
  type FieldDef,
  type NumberFormat,
  type OptionDef,
  type RelationConfig,
} from '../types/field.js';
import type { WorkItemInstance } from '../types/instance.js';
import type { FormLayout, TabDef } from '../types/layout.js';
import type { RoleDef } from '../types/role.js';
import type { WorkItemType } from '../types/space.js';
import { validateFormLayout } from './layoutValidator.js';

/** 单条校验错误：path 供 UI 定位到具体控件 */
export interface RuleViolation {
  path: string;
  message: string;
}

export const FIELD_KEY_PATTERN = /^[a-z][a-z0-9_]*$/;
export const TYPE_KEY_PATTERN = /^[a-z0-9][a-z0-9_-]*$/;
export const ROLE_KEY_PATTERN = /^[a-z][a-z0-9_]*$/;

/** 一期后台可新建的字段类型：13 核心 + 1 轻量关联（二期预留类型不在配置器开放） */
export const CONFIGURABLE_FIELD_TYPES: readonly FieldDataType[] = [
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
  'relation',
];

const RESERVED_FIELD_KEYS: ReadonlySet<string> = new Set(SYSTEM_FIELD_KEYS);
const SELECT_TYPES: ReadonlySet<FieldDataType> = new Set(['single_select', 'multi_select']);
/** 富文本类字段默认独占整行 */
const FULL_WIDTH_TYPES: ReadonlySet<FieldDataType> = new Set(['textarea', 'richtext']);
/** 系统内置页签（运行态自动渲染，不允许挂分组），仅详情页布局需要 */
const DETAIL_SYSTEM_TABS: ReadonlyArray<Pick<TabDef, 'key' | 'title' | 'builtinKind'>> = [
  { key: 'flow', title: '流程画布', builtinKind: 'flow' },
  { key: 'subtasks', title: '子任务', builtinKind: 'subtasks' },
  { key: 'comments', title: '评论', builtinKind: 'comments' },
  { key: 'audit', title: '操作记录', builtinKind: 'audit' },
];

export const RECYCLE_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// 标识键校验（格式 + 同级唯一）
// ---------------------------------------------------------------------------

/** fieldKey：小写下划线格式、非系统保留、同一工作项类型内唯一 */
export function validateFieldKey(
  fieldKey: string,
  siblings: FieldDef[],
  excludeFieldId?: string,
): RuleViolation[] {
  const key = fieldKey.trim();
  if (!key) return [{ path: 'fieldKey', message: '请填写字段标识 fieldKey' }];
  if (key.length > 64 || !FIELD_KEY_PATTERN.test(key)) {
    return [
      {
        path: 'fieldKey',
        message: 'fieldKey 须以小写字母开头，仅含小写字母、数字、下划线，且不超过 64 个字符',
      },
    ];
  }
  if (RESERVED_FIELD_KEYS.has(key)) {
    return [{ path: 'fieldKey', message: `「${key}」为系统保留字段键，请更换` }];
  }
  if (siblings.some((f) => f.id !== excludeFieldId && f.fieldKey === key)) {
    return [{ path: 'fieldKey', message: `fieldKey「${key}」在同一工作项类型下已存在` }];
  }
  return [];
}

/** typeKey：2–64 位小写字母/数字/-/_，同一空间内唯一 */
export function validateTypeKey(
  typeKey: string,
  siblings: WorkItemType[],
  excludeTypeId?: string,
): RuleViolation[] {
  const key = typeKey.trim();
  if (key.length < 2) return [{ path: 'typeKey', message: 'typeKey 至少 2 个字符' }];
  if (key.length > 64 || !TYPE_KEY_PATTERN.test(key)) {
    return [{ path: 'typeKey', message: 'typeKey 仅允许小写字母、数字、-、_，且不超过 64 个字符' }];
  }
  if (siblings.some((t) => t.id !== excludeTypeId && t.typeKey === key)) {
    return [{ path: 'typeKey', message: `typeKey「${key}」在该空间下已存在` }];
  }
  return [];
}

/** roleKey：小写下划线格式，同一工作项类型内唯一 */
export function validateRoleKey(
  roleKey: string,
  siblings: RoleDef[],
  excludeRoleId?: string,
): RuleViolation[] {
  const key = roleKey.trim();
  if (!key) return [{ path: 'roleKey', message: '请填写角色标识 roleKey' }];
  if (!ROLE_KEY_PATTERN.test(key)) {
    return [{ path: 'roleKey', message: 'roleKey 须以小写字母开头，仅含小写字母、数字、下划线' }];
  }
  if (siblings.some((r) => r.id !== excludeRoleId && r.roleKey === key)) {
    return [{ path: 'roleKey', message: `roleKey「${key}」在该工作项类型下已存在` }];
  }
  return [];
}

// ---------------------------------------------------------------------------
// 选项：不可变 optionId
// ---------------------------------------------------------------------------

/** 新建选项：optionId 由调用方生成后传入，此后永久不可变 */
export function createOption(args: {
  optionId: string;
  label: string;
  color?: string;
  exclusive?: boolean;
  sortOrder: number;
}): OptionDef {
  return {
    optionId: args.optionId,
    label: args.label,
    color: args.color ?? '#64748B',
    disabled: false,
    ...(args.exclusive ? { exclusive: true } : {}),
    sortOrder: args.sortOrder,
  };
}

/**
 * 合并选项编辑结果（严禁用 label 作值主键）：
 * - 既有选项的 optionId 不可改写、不可删除，只能停用；label / 颜色 / 排他可改
 * - optionId 不得重复，label 不得为空；排他 exclusive 仅对多选有意义
 * - 按草稿顺序重编 sortOrder
 */
export function reconcileOptions(
  original: OptionDef[],
  draft: OptionDef[],
  dataType: FieldDataType,
): { options: OptionDef[]; errors: RuleViolation[] } {
  const errors: RuleViolation[] = [];
  const isMulti = dataType === 'multi_select';
  const seen = new Set<string>();
  const firstById = new Map<string, OptionDef>();

  draft.forEach((opt, index) => {
    const label = opt.label.trim();
    if (!label) {
      errors.push({ path: `options[${index}].label`, message: `第 ${index + 1} 个选项的名称不能为空` });
    }
    if (!opt.optionId) {
      errors.push({ path: `options[${index}].optionId`, message: `第 ${index + 1} 个选项缺少 optionId` });
      return;
    }
    if (seen.has(opt.optionId)) {
      errors.push({
        path: `options[${index}].optionId`,
        message: `选项「${label}」的 optionId 重复（${opt.optionId}）`,
      });
    }
    seen.add(opt.optionId);
    if (!firstById.has(opt.optionId)) firstById.set(opt.optionId, opt);
  });

  for (const orig of original) {
    if (!firstById.has(orig.optionId)) {
      errors.push({
        path: 'options',
        message: `既有选项「${orig.label}」不可删除或改写 optionId，如不再使用请改为停用`,
      });
    }
  }

  const options: OptionDef[] = draft
    .filter((opt) => opt.optionId && firstById.get(opt.optionId) === opt)
    .map((opt, index) => ({
      optionId: opt.optionId,
      label: opt.label.trim(),
      color: opt.color || '#64748B',
      disabled: Boolean(opt.disabled),
      ...(isMulti && opt.exclusive ? { exclusive: true } : {}),
      sortOrder: index + 1,
    }));

  if (SELECT_TYPES.has(dataType) && !options.some((o) => !o.disabled)) {
    errors.push({ path: 'options', message: '单选 / 多选字段至少需要保留 1 个启用状态的选项' });
  }

  return { options, errors };
}

// ---------------------------------------------------------------------------
// 字段：草稿工厂与保存前归一化
// ---------------------------------------------------------------------------

export function createFieldDraft(args: {
  fieldId: string;
  typeId: string;
  dataType: FieldDataType;
  sortOrder: number;
  nowIso: string;
}): FieldDef {
  const { dataType } = args;
  return {
    id: args.fieldId,
    typeId: args.typeId,
    fieldKey: '',
    label: '',
    description: '',
    dataType,
    isSystem: false,
    // relation 的单/多选以 relationConfig.multiple 为准，顶层 multiple 与其保持一致
    multiple:
      dataType === 'multi_select' || dataType === 'attachment' || dataType === 'relation',
    options: [],
    ...(dataType === 'number' ? { numberFormat: NumberFormatSchema.parse({}) } : {}),
    ...(dataType === 'relation'
      ? { relationConfig: { multiple: true, relationKind: 'normal' } }
      : {}),
    required: false,
    uniqueCheck: false,
    status: 'active',
    sortOrder: args.sortOrder,
    createdAt: args.nowIso,
    updatedAt: args.nowIso,
  };
}

export type FieldEditResult =
  | { ok: true; field: FieldDef }
  | { ok: false; errors: RuleViolation[] };

export interface FieldEditInput {
  /** 已有字段（编辑态）；undefined 表示新建 */
  original: FieldDef | undefined;
  draft: FieldDef;
  /** 同一工作项类型下的全部字段（含 original） */
  siblings: FieldDef[];
  nowIso: string;
}

function nextSortOrder(items: Array<{ sortOrder: number }>): number {
  return items.length === 0 ? 1 : Math.max(...items.map((i) => i.sortOrder)) + 1;
}

function buildNumberFormat(
  input: NumberFormat | undefined,
  errors: RuleViolation[],
): NumberFormat | undefined {
  const decimals = input?.decimals ?? 0;
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 8) {
    errors.push({ path: 'numberFormat.decimals', message: '小数位须为 0–8 的整数' });
    return undefined;
  }
  const prefix = input?.prefix?.trim() ?? '';
  const suffix = input?.suffix?.trim() ?? '';
  return NumberFormatSchema.parse({
    decimals,
    thousandSeparator: input?.thousandSeparator ?? true,
    scale: input?.scale ?? 'none',
    ...(prefix ? { prefix } : {}),
    ...(suffix ? { suffix } : {}),
  });
}

/** 静态默认值必须与字段类型匹配；选项类必须命中已启用的 optionId */
function validateDefaultValue(
  dataType: FieldDataType,
  rule: DefaultRule,
  options: OptionDef[],
): RuleViolation[] {
  const value = rule.value;
  if (value === undefined) return [];
  const path = 'defaultRule.value';
  const enabledIds = new Set(options.filter((o) => !o.disabled).map((o) => o.optionId));
  switch (dataType) {
    case 'text':
    case 'textarea':
    case 'richtext':
    case 'url':
      return typeof value === 'string' ? [] : [{ path, message: '默认值须为文本' }];
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
        ? []
        : [{ path, message: '默认值须为有效数字' }];
    case 'boolean':
      return typeof value === 'boolean' ? [] : [{ path, message: '默认值须为布尔值' }];
    case 'single_select':
      return typeof value === 'string' && enabledIds.has(value)
        ? []
        : [{ path, message: '默认值须为某个启用选项' }];
    case 'multi_select': {
      if (!Array.isArray(value)) return [{ path, message: '默认值须为选项数组' }];
      const ids: unknown[] = value;
      return ids.every((id) => typeof id === 'string' && enabledIds.has(id))
        ? []
        : [{ path, message: '默认值包含不存在或已停用的选项' }];
    }
    default:
      return [{ path, message: '该字段类型暂不支持配置静态默认值' }];
  }
}

/** 编辑器不维护的表达式规则（有效性/显隐/条件必填）原样保留，避免保存时被静默丢弃 */
function pickUntouchedRules(source: FieldDef | undefined): Partial<FieldDef> {
  if (!source) return {};
  return {
    ...(source.validityExpr ? { validityExpr: source.validityExpr } : {}),
    ...(source.visibleExpr ? { visibleExpr: source.visibleExpr } : {}),
    ...(source.requiredExpr ? { requiredExpr: source.requiredExpr } : {}),
  };
}

/**
 * 字段保存前的归一化与校验：
 * ① fieldKey / dataType 新建后锁定（编辑态草稿里的改动会被忽略）
 * ② 选项 optionId 不可变
 * ③ 类型专属配置（数字格式 / 关联配置）随 dataType 归位
 * ④ 停用仅切换 status，定义上的必填/默认值配置原样保留，由运行态解除必填并只读保留历史值
 */
export function finalizeFieldEdit(input: FieldEditInput): FieldEditResult {
  const { original, draft, siblings, nowIso } = input;
  const errors: RuleViolation[] = [];

  const label = draft.label.trim();
  if (!label) errors.push({ path: 'label', message: '请填写字段名称' });
  else if (label.length > 80) errors.push({ path: 'label', message: '字段名称最多 80 个字符' });

  const fieldKey = original ? original.fieldKey : draft.fieldKey.trim();
  if (!original) errors.push(...validateFieldKey(fieldKey, siblings));

  const dataType = original ? original.dataType : draft.dataType;

  let options: OptionDef[] = [];
  let multiple = false;
  if (SELECT_TYPES.has(dataType)) {
    const reconciled = reconcileOptions(original?.options ?? [], draft.options, dataType);
    options = reconciled.options;
    multiple = dataType === 'multi_select';
    errors.push(...reconciled.errors);
  }

  let numberFormat: NumberFormat | undefined;
  let relationConfig: RelationConfig | undefined;
  if (dataType === 'number') {
    numberFormat = buildNumberFormat(draft.numberFormat, errors);
  } else if (dataType === 'relation') {
    const targetTypeId = draft.relationConfig?.targetTypeId;
    if (!targetTypeId) {
      errors.push({ path: 'relationConfig.targetTypeId', message: '请选择关联的目标工作项类型' });
    } else {
      relationConfig = {
        targetTypeId,
        multiple: draft.relationConfig?.multiple ?? true,
        relationKind: draft.relationConfig?.relationKind ?? 'normal',
      };
      multiple = relationConfig.multiple;
    }
  } else if (dataType === 'user') {
    multiple = Boolean(draft.multiple);
  } else if (dataType === 'attachment') {
    multiple = true;
  }

  // 默认值规则：仅编辑 strategy 与静态 value，条件化默认值 / 日期偏移随原定义保留
  const defaultRuleSource = draft.defaultRule;
  if (defaultRuleSource) {
    const parsed = DefaultRuleSchema.safeParse(defaultRuleSource);
    if (!parsed.success) {
      errors.push({ path: 'defaultRule', message: '默认值规则格式不合法' });
    } else {
      errors.push(...validateDefaultValue(dataType, parsed.data, options));
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  const field: FieldDef = {
    id: original ? original.id : draft.id,
    typeId: original ? original.typeId : draft.typeId,
    fieldKey,
    label,
    description: draft.description.trim(),
    dataType,
    isSystem: original ? original.isSystem : false,
    multiple,
    options,
    ...(numberFormat ? { numberFormat } : {}),
    ...(relationConfig ? { relationConfig } : {}),
    ...pickUntouchedRules(original),
    required: Boolean(draft.required),
    ...(defaultRuleSource ? { defaultRule: defaultRuleSource } : {}),
    uniqueCheck: Boolean(draft.uniqueCheck),
    status: draft.status,
    sortOrder: original ? original.sortOrder : nextSortOrder(siblings),
    createdAt: original ? original.createdAt : nowIso,
    updatedAt: nowIso,
  };
  return { ok: true, field };
}

// ---------------------------------------------------------------------------
// 工作项类型
// ---------------------------------------------------------------------------

export function createTypeDraft(args: {
  typeId: string;
  spaceId: string;
  sortOrder: number;
  nowIso: string;
}): WorkItemType {
  return {
    id: args.typeId,
    spaceId: args.spaceId,
    typeKey: '',
    codePrefix: 'ITEM',
    name: '',
    description: '',
    icon: 'workflow',
    flowMode: 'node_flow',
    enabled: true,
    defaultTableColumns: [],
    copyWhitelistKeys: [],
    codeSeq: 1,
    sortOrder: args.sortOrder,
    createdAt: args.nowIso,
    updatedAt: args.nowIso,
  };
}

export type TypeEditResult =
  | { ok: true; type: WorkItemType }
  | { ok: false; errors: RuleViolation[] };

/** typeKey 与 flowMode 新建后锁定：前者被字段/模板引用，后者决定流程引擎形态 */
export function finalizeTypeEdit(args: {
  original: WorkItemType | undefined;
  draft: WorkItemType;
  siblings: WorkItemType[];
  nowIso: string;
}): TypeEditResult {
  const { original, draft, siblings, nowIso } = args;
  const errors: RuleViolation[] = [];

  const name = draft.name.trim();
  if (!name) errors.push({ path: 'name', message: '请填写类型名称' });
  else if (name.length > 80) errors.push({ path: 'name', message: '类型名称最多 80 个字符' });

  const typeKey = original ? original.typeKey : draft.typeKey.trim();
  if (!original) errors.push(...validateTypeKey(typeKey, siblings));

  const codePrefix = draft.codePrefix.trim();
  if (!codePrefix || codePrefix.length > 12) {
    errors.push({ path: 'codePrefix', message: '编号前缀须为 1–12 个字符' });
  }

  if (errors.length > 0) return { ok: false, errors };

  const type: WorkItemType = {
    ...(original ? original : draft),
    id: original ? original.id : draft.id,
    spaceId: original ? original.spaceId : draft.spaceId,
    typeKey,
    codePrefix,
    name,
    description: draft.description.trim(),
    icon: draft.icon || 'workflow',
    flowMode: original ? original.flowMode : draft.flowMode,
    sortOrder: original ? original.sortOrder : nextSortOrder(siblings),
    createdAt: original ? original.createdAt : nowIso,
    updatedAt: nowIso,
  };
  return { ok: true, type };
}

/** 复制白名单候选：自动排除 uniqueCheck 字段，并剔除已不存在的 fieldKey */
export function sanitizeCopyWhitelist(keys: string[], fields: FieldDef[]): string[] {
  const allowed = new Set(
    fields.filter((f) => !f.uniqueCheck).map((f) => f.fieldKey),
  );
  return keys.filter((key, idx) => allowed.has(key) && keys.indexOf(key) === idx);
}

// ---------------------------------------------------------------------------
// 流程角色
// ---------------------------------------------------------------------------

export function createRoleDraft(args: {
  roleId: string;
  typeId: string;
  sortOrder: number;
}): RoleDef {
  return {
    id: args.roleId,
    typeId: args.typeId,
    roleKey: '',
    name: '',
    isOwner: false,
    visibilityMode: 'always',
    singleOnly: false,
    defaultUserIds: [],
    sortOrder: args.sortOrder,
  };
}

export type RoleEditResult =
  | { ok: true; role: RoleDef }
  | { ok: false; errors: RuleViolation[] };

/** roleKey 新建后锁定（被模板 assigneeRule 引用）；默认成员去重 */
export function finalizeRoleEdit(args: {
  original: RoleDef | undefined;
  draft: RoleDef;
  siblings: RoleDef[];
}): RoleEditResult {
  const { original, draft, siblings } = args;
  const errors: RuleViolation[] = [];

  const name = draft.name.trim();
  if (!name) errors.push({ path: 'name', message: '请填写角色名称' });

  const roleKey = original ? original.roleKey : draft.roleKey.trim();
  if (!original) errors.push(...validateRoleKey(roleKey, siblings));

  if (errors.length > 0) return { ok: false, errors };

  const role: RoleDef = {
    id: original ? original.id : draft.id,
    typeId: original ? original.typeId : draft.typeId,
    roleKey,
    name,
    isOwner: Boolean(draft.isOwner),
    visibilityMode: draft.visibilityMode,
    singleOnly: Boolean(draft.singleOnly),
    defaultUserIds: [...new Set(draft.defaultUserIds.filter(Boolean))],
    sortOrder: original ? original.sortOrder : nextSortOrder(siblings),
  };
  return { ok: true, role };
}

// ---------------------------------------------------------------------------
// 页面布局
// ---------------------------------------------------------------------------

/** 为尚无布局的类型生成起始布局（基本信息页签收纳全部启用字段） */
export function buildStarterLayout(args: {
  layoutId: string;
  typeId: string;
  scope: FormLayout['scope'];
  fields: FieldDef[];
  idFactory: (prefix: string) => string;
  nowIso: string;
}): FormLayout {
  const { scope, idFactory } = args;
  const activeFields = [...args.fields]
    .filter((f) => f.status === 'active')
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const basicTab: TabDef = {
    id: idFactory('tab'),
    key: 'basic',
    title: '基本信息',
    builtinKind: 'basic',
    groups: [
      {
        id: idFactory('grp'),
        title: '基础字段',
        columns: 2,
        collapsible: false,
        defaultCollapsed: false,
        placements: activeFields.map((f, idx) => {
          const colSpan: 1 | 2 = FULL_WIDTH_TYPES.has(f.dataType) ? 2 : 1;
          return {
            id: idFactory('pl'),
            fieldKey: f.fieldKey,
            colSpan,
            readOnly: false,
            sortOrder: idx + 1,
          };
        }),
        sortOrder: 1,
      },
    ],
    sortOrder: 1,
  };

  const systemTabs: TabDef[] =
    scope === 'detail'
      ? DETAIL_SYSTEM_TABS.map((def, idx) => ({
          id: idFactory('tab'),
          key: def.key,
          title: def.title,
          builtinKind: def.builtinKind,
          groups: [],
          sortOrder: idx + 2,
        }))
      : [];

  return {
    id: args.layoutId,
    typeId: args.typeId,
    scope,
    labelPosition: 'top',
    tabs: [basicTab, ...systemTabs],
    updatedAt: args.nowIso,
  };
}

/** 新建页「与详情页同步」：只继承承载字段的页签（基本信息 + 自定义），系统页签不进新建表单 */
export function deriveSyncedCreateLayout(args: {
  createLayout: FormLayout;
  detailLayout: FormLayout;
  nowIso: string;
}): FormLayout {
  return {
    ...args.createLayout,
    scope: 'create',
    typeId: args.detailLayout.typeId,
    syncWithDetail: true,
    labelPosition: args.detailLayout.labelPosition,
    tabs: args.detailLayout.tabs.filter(
      (tab) => tab.builtinKind === 'basic' || tab.builtinKind === 'custom',
    ),
    updatedAt: args.nowIso,
  };
}

export interface LayoutIssue {
  /** TAB_SELF_LOCK 来自引擎静态自锁检测；STRUCTURE 为编排结构问题 */
  code: 'TAB_SELF_LOCK' | 'STRUCTURE';
  tabId?: string;
  fieldKey?: string;
  message: string;
}

/**
 * 布局保存前的完整校验：先执行引擎 validateFormLayout 的 Tab 自锁静态检测，
 * 再补充结构校验（页签标识重复、放置项引用空字段、同分组内重复放置）。
 */
export function validateLayoutForSave(layout: FormLayout): LayoutIssue[] {
  const issues: LayoutIssue[] = validateFormLayout(layout).errors.map((err) => ({
    code: 'TAB_SELF_LOCK',
    tabId: err.tabId,
    fieldKey: err.fieldKey,
    message: err.message,
  }));

  const tabKeys = new Set<string>();
  for (const tab of layout.tabs) {
    if (!tab.key.trim()) {
      issues.push({ code: 'STRUCTURE', tabId: tab.id, message: '页签标识不能为空' });
    } else if (tabKeys.has(tab.key)) {
      issues.push({
        code: 'STRUCTURE',
        tabId: tab.id,
        message: `页签标识「${tab.key}」重复`,
      });
    }
    tabKeys.add(tab.key);

    if (!tab.title.trim()) {
      issues.push({ code: 'STRUCTURE', tabId: tab.id, message: '页签标题不能为空' });
    }

    for (const group of tab.groups) {
      if (!group.title.trim()) {
        issues.push({ code: 'STRUCTURE', tabId: tab.id, message: '分组标题不能为空' });
      }
      const placed = new Set<string>();
      for (const placement of group.placements) {
        if (!placement.fieldKey) {
          issues.push({ code: 'STRUCTURE', tabId: tab.id, message: '存在未选择字段的放置项' });
        } else if (placed.has(placement.fieldKey)) {
          issues.push({
            code: 'STRUCTURE',
            tabId: tab.id,
            fieldKey: placement.fieldKey,
            message: `字段「${placement.fieldKey}」在同一分组内重复放置`,
          });
        }
        placed.add(placement.fieldKey);
      }
    }
  }
  return issues;
}

// ---------------------------------------------------------------------------
// 通用小工具与回收站
// ---------------------------------------------------------------------------

/** 在数组内移动元素（返回新数组，越界时不移动） */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) {
    return [...items];
  }
  const next = [...items];
  const moved = next[from];
  if (moved === undefined) return next;
  next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** 按数组顺序重编 sortOrder（页签 / 分组 / 放置项 / 字段通用） */
export function renumberSortOrder<T extends { sortOrder: number }>(items: readonly T[]): T[] {
  return items.map((item, idx) => ({ ...item, sortOrder: idx + 1 }));
}

/** 距回收站保留期到期还剩多少天（向上取整，最小 0） */
export function getRecycleRemainingDays(deletedAt: string, now: Date = new Date()): number {
  const deletedMs = Date.parse(deletedAt);
  if (Number.isNaN(deletedMs)) return 0;
  const remainMs = deletedMs + RECYCLE_RETENTION_DAYS * DAY_MS - now.getTime();
  return Math.max(0, Math.ceil(remainMs / DAY_MS));
}

/** 回收站列表：最近删除的排在前面 */
export function sortRecycleInstances(instances: readonly WorkItemInstance[]): WorkItemInstance[] {
  return [...instances].sort((a, b) => {
    const ta = Date.parse(a.deletedAt ?? '');
    const tb = Date.parse(b.deletedAt ?? '');
    return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
  });
}
