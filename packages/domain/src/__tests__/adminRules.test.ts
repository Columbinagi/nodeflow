import { describe, expect, it } from 'vitest';
import {
  buildStarterLayout,
  createFieldDraft,
  deriveSyncedCreateLayout,
  finalizeFieldEdit,
  finalizeRoleEdit,
  finalizeTypeEdit,
  getRecycleRemainingDays,
  moveItem,
  reconcileOptions,
  renumberSortOrder,
  sanitizeCopyWhitelist,
  sortRecycleInstances,
  validateFieldKey,
  validateLayoutForSave,
  validateRoleKey,
  validateTypeKey,
} from '../engine/adminRules.js';
import { validateFormLayout } from '../engine/layoutValidator.js';
import { FieldDefSchema, type FieldDef } from '../types/field.js';
import { FormLayoutSchema, type FormLayout } from '../types/layout.js';
import type { WorkItemInstance } from '../types/instance.js';
import { WorkItemInstanceSchema } from '../types/instance.js';

const NOW_ISO = new Date('2026-12-25T10:00:00+08:00').toISOString();

/** 直接构造领域对象（不经 Schema 补默认值），确保被测函数自身能产出合法结构 */
function makeField(overrides: Partial<FieldDef> = {}): FieldDef {
  return {
    id: 'f_x',
    typeId: 'type_t1',
    fieldKey: 'x',
    label: 'X',
    description: '',
    dataType: 'text',
    isSystem: false,
    multiple: false,
    options: [],
    required: false,
    uniqueCheck: false,
    status: 'active',
    sortOrder: 1,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeIdFactory(): (prefix: string) => string {
  let seq = 0;
  return (prefix: string) => `${prefix}_${++seq}`;
}

describe('adminRules · 标识键校验（fieldKey / typeKey / roleKey）', () => {
  it('fieldKey 校验小写下划线格式、系统保留与同类型唯一', () => {
    const sibling = makeField({ id: 'f_owner', fieldKey: 'owner_name' });

    expect(validateFieldKey('customer_level', [sibling])).toEqual([]);
    expect(validateFieldKey('owner_name', [sibling]).map((e) => e.path)).toEqual(['fieldKey']);
    // 编辑自身时排除自己，不算重复
    expect(validateFieldKey('owner_name', [sibling], sibling.id)).toEqual([]);
    // 格式：大写 / 数字开头 / 中划线 / 空
    expect(validateFieldKey('CustomerLevel', []).length).toBe(1);
    expect(validateFieldKey('2nd_level', []).length).toBe(1);
    expect(validateFieldKey('customer-level', []).length).toBe(1);
    expect(validateFieldKey('   ', []).length).toBe(1);
    // 系统保留键不可被自定义字段占用
    const reserved = validateFieldKey('title', []);
    expect(reserved[0]?.message).toContain('系统保留');
  });

  it('typeKey 与 roleKey 校验格式与同级唯一', () => {
    const typeSibling = {
      id: 't_a',
      spaceId: 'sp_1',
      typeKey: 'risk_review',
      codePrefix: 'RSK',
      name: '风险评审',
      description: '',
      icon: 'workflow',
      flowMode: 'node_flow' as const,
      enabled: true,
      defaultTableColumns: [],
      copyWhitelistKeys: [],
      codeSeq: 1,
      sortOrder: 1,
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    };
    expect(validateTypeKey('change_request', [typeSibling])).toEqual([]);
    expect(validateTypeKey('risk_review', [typeSibling])[0]?.message).toContain('已存在');
    expect(validateTypeKey('r', [typeSibling])[0]?.message).toContain('至少 2 个字符');
    expect(validateTypeKey('Change Request', [typeSibling]).length).toBe(1);

    const roleSibling = {
      id: 'r_pm',
      typeId: 't_a',
      roleKey: 'project_manager',
      name: '项目经理',
      isOwner: true,
      visibilityMode: 'always' as const,
      singleOnly: false,
      defaultUserIds: [],
      sortOrder: 1,
    };
    expect(validateRoleKey('qa_reviewer', [roleSibling])).toEqual([]);
    expect(validateRoleKey('project_manager', [roleSibling])[0]?.message).toContain('已存在');
    expect(validateRoleKey('QA Reviewer', [roleSibling]).length).toBe(1);
  });
});

describe('adminRules · 选项不可变 optionId', () => {
  const original: FieldDef['options'] = [
    { optionId: 'opt_low', label: '低', color: '#64748B', disabled: false, sortOrder: 1 },
    { optionId: 'opt_high', label: '高', color: '#DC2626', disabled: false, sortOrder: 2 },
  ];

  it('改名 / 调序 / 停用均保持 optionId 不变，并重排序号', () => {
    const res = reconcileOptions(
      original,
      [
        { optionId: 'opt_high', label: '  高风险  ', color: '#DC2626', disabled: false, sortOrder: 2 },
        { optionId: 'opt_low', label: '低', color: '#64748B', disabled: true, sortOrder: 1 },
        { optionId: 'opt_new', label: '中', color: '#2563EB', disabled: false, sortOrder: 3 },
      ],
      'single_select',
    );
    expect(res.errors).toEqual([]);
    // 展示名 label 独立可改，值主键 optionId 原样保留 → 存量实例值不丢
    expect(res.options.map((o) => [o.optionId, o.label, o.sortOrder])).toEqual([
      ['opt_high', '高风险', 1],
      ['opt_low', '低', 2],
      ['opt_new', '中', 3],
    ]);
    expect(res.options[1]?.disabled).toBe(true);
    // 单选字段不保留排他属性
    expect(res.options[0]?.exclusive).toBeUndefined();
  });

  it('拦截改写/删除既有 optionId、重复 optionId、空名称与全部停用', () => {
    // 删除既有选项（相当于改写/丢失 optionId）
    const removed = reconcileOptions(
      original,
      [{ optionId: 'opt_high', label: '高', color: '#DC2626', disabled: false, sortOrder: 1 }],
      'single_select',
    );
    expect(removed.errors.some((e) => e.path === 'options' && e.message.includes('不可删除'))).toBe(true);

    // optionId 重复
    const duplicated = reconcileOptions(
      [],
      [
        { optionId: 'opt_dup', label: 'A', color: '#111111', disabled: false, sortOrder: 1 },
        { optionId: 'opt_dup', label: 'B', color: '#222222', disabled: false, sortOrder: 2 },
      ],
      'multi_select',
    );
    expect(duplicated.errors.some((e) => e.message.includes('optionId 重复'))).toBe(true);

    // label 为空
    const emptyLabel = reconcileOptions(
      [],
      [{ optionId: 'opt_a', label: '   ', color: '#111111', disabled: false, sortOrder: 1 }],
      'multi_select',
    );
    expect(emptyLabel.errors.some((e) => e.path === 'options[0].label')).toBe(true);

    // 全部停用 → 没有可选的启用项
    const allDisabled = reconcileOptions(
      original,
      original.map((o) => ({ ...o, disabled: true })),
      'single_select',
    );
    expect(allDisabled.errors.some((e) => e.message.includes('至少需要保留 1 个启用'))).toBe(true);
  });
});

describe('adminRules · 字段保存归一化 finalizeFieldEdit', () => {
  it('编辑态锁定 fieldKey / dataType，改名保留 optionId，未触碰的表达式规则原样保留', () => {
    const original = makeField({
      id: 'f_priority',
      fieldKey: 'priority',
      label: '优先级',
      dataType: 'single_select',
      isSystem: true,
      sortOrder: 20,
      options: [
        { optionId: 'opt_p0', label: 'P0 紧急', color: '#DC2626', disabled: false, sortOrder: 1 },
        { optionId: 'opt_p1', label: 'P1 高', color: '#D97706', disabled: false, sortOrder: 2 },
      ],
      visibleExpr: { kind: 'rule', fieldKey: 'mode', operator: 'eq', value: 'advanced' },
    });
    // 草稿里试图改 fieldKey / dataType，并给选项改名、调序、加排他标记
    const draft: FieldDef = {
      ...original,
      fieldKey: 'priority_renamed',
      dataType: 'multi_select',
      label: '  优先级（改）  ',
      options: [
        { optionId: 'opt_p1', label: 'P1 较高', color: '#D97706', disabled: false, exclusive: true, sortOrder: 2 },
        { optionId: 'opt_p0', label: 'P0 紧急', color: '#DC2626', disabled: false, sortOrder: 1 },
      ],
    };

    const res = finalizeFieldEdit({ original, draft, siblings: [original], nowIso: NOW_ISO });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.field.fieldKey).toBe('priority');
    expect(res.field.dataType).toBe('single_select');
    expect(res.field.label).toBe('优先级（改）');
    expect(res.field.isSystem).toBe(true);
    expect(res.field.sortOrder).toBe(20);
    expect(res.field.multiple).toBe(false);
    expect(res.field.options.map((o) => [o.optionId, o.label, o.sortOrder])).toEqual([
      ['opt_p1', 'P1 较高', 1],
      ['opt_p0', 'P0 紧急', 2],
    ]);
    expect(res.field.options[0]?.exclusive).toBeUndefined();
    expect(res.field.visibleExpr).toEqual(original.visibleExpr);
    expect(FieldDefSchema.safeParse(res.field).success).toBe(true);
  });

  it('新建：校验 fieldKey 唯一、追加排序号、归一化数字格式并校验关联目标与默认值类型', () => {
    const siblings = [makeField({ id: 'f_a', fieldKey: 'a', sortOrder: 3 }), makeField({ id: 'f_b', fieldKey: 'b', sortOrder: 7 })];
    const numberField = makeField({
      id: 'f_budget',
      fieldKey: 'budget',
      label: '预算',
      dataType: 'number',
      sortOrder: 999,
      required: true,
      uniqueCheck: true,
      numberFormat: { decimals: 2, thousandSeparator: true, scale: 'ten_thousand', prefix: '  ¥  ', suffix: '   ' },
      defaultRule: { strategy: 'init_only', value: 12.5 },
    });

    const ok = finalizeFieldEdit({ original: undefined, draft: numberField, siblings, nowIso: NOW_ISO });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.field.sortOrder).toBe(8);
    expect(ok.field.numberFormat).toEqual({
      decimals: 2,
      thousandSeparator: true,
      scale: 'ten_thousand',
      prefix: '¥',
    });
    expect(ok.field.defaultRule?.strategy).toBe('init_only');

    // fieldKey 与同级重复
    const dup = finalizeFieldEdit({ original: undefined, draft: { ...numberField, fieldKey: 'a' }, siblings, nowIso: NOW_ISO });
    expect(dup.ok).toBe(false);
    if (dup.ok) return;
    expect(dup.errors.map((e) => e.path)).toEqual(['fieldKey']);

    // 关联字段未选目标类型
    const relation = finalizeFieldEdit({
      original: undefined,
      draft: { ...numberField, fieldKey: 'rel', dataType: 'relation', relationConfig: { multiple: false, relationKind: 'normal' } },
      siblings,
      nowIso: NOW_ISO,
    });
    expect(relation.ok).toBe(false);
    if (relation.ok) return;
    expect(relation.errors[0]?.path).toBe('relationConfig.targetTypeId');

    // 默认值类型与字段类型不匹配 / 小数位越界
    const badDefault = finalizeFieldEdit({
      original: undefined,
      draft: { ...numberField, defaultRule: { strategy: 'recompute_if_untouched', value: '十二' } },
      siblings,
      nowIso: NOW_ISO,
    });
    expect(badDefault.ok ? [] : badDefault.errors.map((e) => e.path)).toEqual(['defaultRule.value']);

    const badDecimals = finalizeFieldEdit({
      original: undefined,
      draft: { ...numberField, numberFormat: { decimals: 9, thousandSeparator: true, scale: 'none' } },
      siblings,
      nowIso: NOW_ISO,
    });
    expect(badDecimals.ok ? [] : badDecimals.errors.map((e) => e.path)).toEqual(['numberFormat.decimals']);
  });

  it('createFieldDraft 按类型给出安全默认值，且停用字段不会丢定义上的必填配置', () => {
    const numberDraft = createFieldDraft({ fieldId: 'f1', typeId: 't1', dataType: 'number', sortOrder: 1, nowIso: NOW_ISO });
    expect(numberDraft.numberFormat).toEqual({ decimals: 0, thousandSeparator: true, scale: 'none' });
    const relationDraft = createFieldDraft({ fieldId: 'f2', typeId: 't1', dataType: 'relation', sortOrder: 2, nowIso: NOW_ISO });
    expect(relationDraft.relationConfig?.targetTypeId).toBeUndefined();
    expect(relationDraft.multiple).toBe(true);

    const original = makeField({ id: 'f_req', fieldKey: 'deadline', label: '截止日', dataType: 'date', required: true });
    const res = finalizeFieldEdit({
      original,
      draft: { ...original, status: 'disabled' },
      siblings: [original],
      nowIso: NOW_ISO,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.field.status).toBe('disabled');
    // 停用只切 status：必填配置保留，运行态由 status 解除必填并只读保留历史值
    expect(res.field.required).toBe(true);
  });
});

describe('adminRules · 工作项类型与角色', () => {
  const baseType = {
    id: 'type_a',
    spaceId: 'sp_1',
    typeKey: 'risk_review',
    codePrefix: 'RSK',
    name: '风险评审',
    description: '',
    icon: 'workflow',
    flowMode: 'node_flow' as const,
    enabled: true,
    defaultTableColumns: [],
    copyWhitelistKeys: [],
    codeSeq: 1,
    sortOrder: 1,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  };

  it('finalizeTypeEdit 锁定 typeKey / flowMode，并保留启停与编号序列', () => {
    const res = finalizeTypeEdit({
      original: baseType,
      draft: { ...baseType, typeKey: 'renamed', flowMode: 'state_flow', name: '  风险评审（V2）  ' },
      siblings: [baseType],
      nowIso: '2026-12-26T09:00:00.000Z',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.type.typeKey).toBe('risk_review');
    expect(res.type.flowMode).toBe('node_flow');
    expect(res.type.name).toBe('风险评审（V2）');
    expect(res.type.updatedAt).toBe('2026-12-26T09:00:00.000Z');
    expect(res.type.codeSeq).toBe(1);
  });

  it('finalizeRoleEdit 锁定 roleKey 并对默认成员去重', () => {
    const original = {
      id: 'r_1',
      typeId: 'type_a',
      roleKey: 'qa_reviewer',
      name: '质量评审',
      isOwner: false,
      visibilityMode: 'always' as const,
      singleOnly: true,
      defaultUserIds: ['u_bob'],
      sortOrder: 2,
    };
    const res = finalizeRoleEdit({
      original,
      draft: { ...original, roleKey: 'qa_lead', name: '质量评审长', defaultUserIds: ['u_bob', 'u_bob', 'u_alice'] },
      siblings: [original],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.role.roleKey).toBe('qa_reviewer');
    expect(res.role.name).toBe('质量评审长');
    expect(res.role.defaultUserIds).toEqual(['u_bob', 'u_alice']);
  });

  it('复制白名单自动排除 uniqueCheck 字段并剔除失效 fieldKey', () => {
    const fields = [
      makeField({ id: 'f1', fieldKey: 'title_text' }),
      makeField({ id: 'f2', fieldKey: 'ticket_no', uniqueCheck: true }),
      makeField({ id: 'f3', fieldKey: 'tags' }),
    ];
    expect(sanitizeCopyWhitelist(['title_text', 'ticket_no', 'ghost', 'title_text'], fields)).toEqual(['title_text']);
  });
});

describe('adminRules · 页面布局', () => {
  it('buildStarterLayout 产出合法布局：启用字段入基本信息页签，富文本独占整行，系统页签仅详情页', () => {
    const fields = [
      makeField({ id: 'f1', fieldKey: 'goal', label: '目标', sortOrder: 2 }),
      makeField({ id: 'f2', fieldKey: 'notes', label: '备注', dataType: 'textarea', sortOrder: 1 }),
      makeField({ id: 'f3', fieldKey: 'legacy', label: '历史', sortOrder: 3, status: 'disabled' }),
    ];
    const detail = buildStarterLayout({
      layoutId: 'lay_detail',
      typeId: 'type_t1',
      scope: 'detail',
      fields,
      idFactory: makeIdFactory(),
      nowIso: NOW_ISO,
    });
    expect(FormLayoutSchema.safeParse(detail).success).toBe(true);
    expect(validateFormLayout(detail).valid).toBe(true);
    expect(detail.tabs.map((t) => t.builtinKind)).toEqual(['basic', 'flow', 'subtasks', 'comments', 'audit']);
    const placements = detail.tabs[0]?.groups[0]?.placements ?? [];
    // 停用字段不进起始布局，其余按 sortOrder 排列
    expect(placements.map((p) => [p.fieldKey, p.colSpan])).toEqual([
      ['notes', 2],
      ['goal', 1],
    ]);

    const create = buildStarterLayout({
      layoutId: 'lay_create',
      typeId: 'type_t1',
      scope: 'create',
      fields,
      idFactory: makeIdFactory(),
      nowIso: NOW_ISO,
    });
    expect(create.tabs.map((t) => t.builtinKind)).toEqual(['basic']);
  });

  it('deriveSyncedCreateLayout 继承字段页签并剔除系统页签', () => {
    const idFactory = makeIdFactory();
    const detail = buildStarterLayout({
      layoutId: 'lay_d',
      typeId: 'type_t1',
      scope: 'detail',
      fields: [makeField({ id: 'f1', fieldKey: 'goal' })],
      idFactory,
      nowIso: NOW_ISO,
    });
    const customTab: FormLayout['tabs'][number] = {
      id: 'tab_risk',
      key: 'risk',
      title: '风险专页',
      builtinKind: 'custom',
      groups: [],
      sortOrder: 6,
    };
    const staleCreate = buildStarterLayout({
      layoutId: 'lay_c',
      typeId: 'type_t1',
      scope: 'create',
      fields: [],
      idFactory,
      nowIso: NOW_ISO,
    });

    const synced = deriveSyncedCreateLayout({
      createLayout: staleCreate,
      detailLayout: { ...detail, tabs: [...detail.tabs, customTab] },
      nowIso: '2026-12-26T00:00:00.000Z',
    });
    expect(synced.syncWithDetail).toBe(true);
    expect(synced.id).toBe('lay_c'); // 保留新建页布局自身身份，仅内容随详情页
    expect(synced.tabs.map((t) => t.key)).toEqual(['basic', 'risk']);
    expect(FormLayoutSchema.safeParse(synced).success).toBe(true);
  });

  it('validateLayoutForSave 汇总引擎 TAB_SELF_LOCK 与结构问题（页签标识重复、同分组重复放置）', () => {
    const selfLocked: FormLayout = {
      id: 'lay_1',
      typeId: 'type_t1',
      scope: 'detail',
      labelPosition: 'top',
      updatedAt: NOW_ISO,
      tabs: [
        {
          id: 'tab_main',
          key: 'basic',
          title: '基本信息',
          builtinKind: 'basic',
          sortOrder: 1,
          groups: [
            {
              id: 'g1',
              title: '基础',
              columns: 2,
              collapsible: true,
              defaultCollapsed: false,
              sortOrder: 1,
              placements: [
                { id: 'p1', fieldKey: 'title_text', colSpan: 1, readOnly: false, sortOrder: 1 },
                { id: 'p1b', fieldKey: 'title_text', colSpan: 1, readOnly: false, sortOrder: 2 },
              ],
            },
          ],
        },
        {
          id: 'tab_risk',
          key: 'risk',
          title: '风险专页',
          builtinKind: 'custom',
          sortOrder: 2,
          visibleExpr: { kind: 'rule', fieldKey: 'has_risk', operator: 'eq', value: true },
          groups: [
            {
              id: 'g2',
              title: '风险',
              columns: 2,
              collapsible: true,
              defaultCollapsed: false,
              sortOrder: 1,
              placements: [{ id: 'p2', fieldKey: 'has_risk', colSpan: 1, readOnly: false, sortOrder: 1 }],
            },
          ],
        },
        { id: 'tab_dup', key: 'risk', title: '重复标识页签', builtinKind: 'custom', sortOrder: 3, groups: [] },
      ],
    };

    const issues = validateLayoutForSave(selfLocked);
    expect(issues.find((i) => i.code === 'TAB_SELF_LOCK')).toMatchObject({
      tabId: 'tab_risk',
      fieldKey: 'has_risk',
    });
    expect(
      issues.some((i) => i.code === 'STRUCTURE' && i.tabId === 'tab_dup' && i.message.includes('重复')),
    ).toBe(true);
    expect(
      issues.some((i) => i.code === 'STRUCTURE' && i.tabId === 'tab_main' && i.fieldKey === 'title_text'),
    ).toBe(true);

    // 起始布局本身应无任何问题
    const starter = buildStarterLayout({
      layoutId: 'lay_ok',
      typeId: 'type_t1',
      scope: 'detail',
      fields: [makeField({ id: 'f1', fieldKey: 'goal' })],
      idFactory: makeIdFactory(),
      nowIso: NOW_ISO,
    });
    expect(validateLayoutForSave(starter)).toEqual([]);
  });
});

describe('adminRules · 通用工具与回收站', () => {
  it('moveItem 越界不移动，renumberSortOrder 按顺序重编', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 3)).toEqual(['b', 'c', 'd', 'a']);
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveItem(['a', 'b'], 1, 5)).toEqual(['a', 'b']);
    expect(moveItem(['a'], -1, 0)).toEqual(['a']);
    expect(renumberSortOrder([{ sortOrder: 9 }, { sortOrder: 2 }]).map((x) => x.sortOrder)).toEqual([1, 2]);
  });

  it('回收站剩余天数向上取整且不为负，列表按删除时间倒序', () => {
    const deletedAt = '2026-12-25T10:00:00+08:00';
    expect(getRecycleRemainingDays(deletedAt, new Date('2026-12-25T10:00:00+08:00'))).toBe(30);
    expect(getRecycleRemainingDays(deletedAt, new Date('2026-12-26T10:00:00+08:00'))).toBe(29);
    // 满 30 天前 1 小时 → 仍剩 1 天；过期后归零
    expect(getRecycleRemainingDays(deletedAt, new Date('2027-01-24T09:00:00+08:00'))).toBe(1);
    expect(getRecycleRemainingDays(deletedAt, new Date('2027-01-24T10:00:01+08:00'))).toBe(0);
    expect(getRecycleRemainingDays('not-a-date')).toBe(0);

    const softDeleted = (id: string, deletedAt: string | undefined): WorkItemInstance =>
      WorkItemInstanceSchema.parse({
        id,
        spaceId: 'sp_1',
        typeId: 'type_t1',
        code: `X-${id}`,
        templateId: 'tpl',
        templateVersionId: 'tv',
        title: id,
        deletionState: 'soft_deleted',
        deletedAt,
        createdBy: 'u_owner',
        createdAt: NOW_ISO,
        updatedBy: 'u_owner',
        updatedAt: NOW_ISO,
      });
    const list = sortRecycleInstances([
      softDeleted('a', '2026-12-20T00:00:00Z'),
      softDeleted('b', '2026-12-24T00:00:00Z'),
      softDeleted('c', undefined),
    ]);
    expect(list.map((i) => i.id)).toEqual(['b', 'a', 'c']);
  });
});
