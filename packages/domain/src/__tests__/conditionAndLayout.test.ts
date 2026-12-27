import { describe, expect, it } from 'vitest';
import {
  evaluateCondition,
  evaluateFieldState,
} from '../engine/conditionEvaluator.js';
import { validateFormLayout } from '../engine/layoutValidator.js';
import type { FieldDef } from '../types/field.js';
import type { FormLayout } from '../types/layout.js';

const NOW = new Date('2026-12-25T10:00:00+08:00'); // 周五

describe('conditionEvaluator · 嵌套条件树与动态时间', () => {
  it('支持 AND/OR 递归嵌套求值', () => {
    const expr = {
      kind: 'group' as const,
      logic: 'and' as const,
      children: [
        { kind: 'rule' as const, fieldKey: 'priority', operator: 'in' as const, value: ['p0', 'p1'] },
        {
          kind: 'group' as const,
          logic: 'or' as const,
          children: [
            { kind: 'rule' as const, fieldKey: 'title', operator: 'contains' as const, value: '查询' },
            { kind: 'rule' as const, fieldKey: 'budget', operator: 'gt' as const, value: 10 },
          ],
        },
      ],
    };

    expect(evaluateCondition(expr, { priority: 'p1', title: '视图查询', budget: 2 })).toBe(true);
    expect(evaluateCondition(expr, { priority: 'p0', title: '普通任务', budget: 20 })).toBe(true);
    expect(evaluateCondition(expr, { priority: 'p2', title: '视图查询', budget: 20 })).toBe(false);
    expect(evaluateCondition(expr, { priority: 'p1', title: '普通任务', budget: 5 })).toBe(false);
  });

  it('支持动态时间口径（本周周一至周日 / 近N天含今天 / 未来N天不含今天 / 已超期）', () => {
    // 2026-12-25 是周五：本周为 2026-12-21 ~ 2026-12-27
    expect(
      evaluateCondition(
        { kind: 'rule', fieldKey: 'd', operator: 'eq', dynamicDate: { preset: 'this_week' } },
        { d: '2026-12-21' },
        { now: NOW },
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        { kind: 'rule', fieldKey: 'd', operator: 'eq', dynamicDate: { preset: 'this_week' } },
        { d: '2026-12-28' },
        { now: NOW },
      ),
    ).toBe(false);

    // last_n_days 含今天
    expect(
      evaluateCondition(
        { kind: 'rule', fieldKey: 'd', operator: 'eq', dynamicDate: { preset: 'last_n_days', n: 3 } },
        { d: '2026-12-25' },
        { now: NOW },
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        { kind: 'rule', fieldKey: 'd', operator: 'eq', dynamicDate: { preset: 'last_n_days', n: 3 } },
        { d: '2026-12-23' },
        { now: NOW },
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        { kind: 'rule', fieldKey: 'd', operator: 'eq', dynamicDate: { preset: 'last_n_days', n: 3 } },
        { d: '2026-12-22' },
        { now: NOW },
      ),
    ).toBe(false);

    // next_n_days 不含今天
    expect(
      evaluateCondition(
        { kind: 'rule', fieldKey: 'd', operator: 'eq', dynamicDate: { preset: 'next_n_days', n: 2 } },
        { d: '2026-12-25' },
        { now: NOW },
      ),
    ).toBe(false);
    expect(
      evaluateCondition(
        { kind: 'rule', fieldKey: 'd', operator: 'eq', dynamicDate: { preset: 'next_n_days', n: 2 } },
        { d: '2026-12-26' },
        { now: NOW },
      ),
    ).toBe(true);

    // overdue
    expect(
      evaluateCondition(
        { kind: 'rule', fieldKey: 'd', operator: 'eq', dynamicDate: { preset: 'overdue' } },
        { d: '2026-12-24' },
        { now: NOW },
      ),
    ).toBe(true);
  });
});

describe('conditionEvaluator · 字段规则求值管线', () => {
  const fields: FieldDef[] = [
    {
      id: 'f1',
      typeId: 't1',
      fieldKey: 'mode',
      label: '模式',
      description: '',
      dataType: 'text',
      isSystem: false,
      multiple: false,
      options: [],
      required: false,
      uniqueCheck: false,
      status: 'active',
      sortOrder: 1,
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'f2',
      typeId: 't1',
      fieldKey: 'init_note',
      label: '仅初始化默认值',
      description: '',
      dataType: 'text',
      isSystem: false,
      multiple: false,
      options: [],
      required: false,
      defaultRule: { strategy: 'init_only', value: 'INIT_DEFAULT' },
      uniqueCheck: false,
      status: 'active',
      sortOrder: 2,
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'f3',
      typeId: 't1',
      fieldKey: 'dynamic_note',
      label: '未修改则重算',
      description: '',
      dataType: 'text',
      isSystem: false,
      multiple: false,
      options: [],
      required: true,
      visibleExpr: { kind: 'rule', fieldKey: 'mode', operator: 'eq', value: 'advanced' },
      defaultRule: {
        strategy: 'recompute_if_untouched',
        conditionalValues: [
          {
            when: { kind: 'rule', fieldKey: 'mode', operator: 'eq', value: 'advanced' },
            value: 'ADV_DEFAULT',
          },
        ],
        value: 'BASIC_DEFAULT',
      },
      uniqueCheck: false,
      status: 'active',
      sortOrder: 3,
      createdAt: '',
      updatedAt: '',
    },
  ];

  it('严格执行 有效性 → 可见性 → 默认值(init_only vs recompute_if_untouched) → 必填', () => {
    // 非新建态 + mode=basic：init_only 不生效，hidden 字段 required=false
    const res1 = evaluateFieldState(fields, undefined, { mode: 'basic' }, new Set(), {
      isCreate: false,
      now: NOW,
    });
    expect(res1.init_note!.defaultApplied).toBe(false);
    expect(res1.dynamic_note!.visible).toBe(false);
    expect(res1.dynamic_note!.required).toBe(false);
    expect(res1.dynamic_note!.effectiveValue).toBe('BASIC_DEFAULT');

    // 新建态 + mode=advanced：init_only 生效，visible & required 为 true，未 touched 则重算
    const res2 = evaluateFieldState(fields, undefined, { mode: 'advanced' }, new Set(), {
      isCreate: true,
      now: NOW,
    });
    expect(res2.init_note!.effectiveValue).toBe('INIT_DEFAULT');
    expect(res2.dynamic_note!.visible).toBe(true);
    expect(res2.dynamic_note!.required).toBe(true);
    expect(res2.dynamic_note!.effectiveValue).toBe('ADV_DEFAULT');

    // 用户手动改过 dynamic_note -> recompute_if_untouched 不覆写人工值
    const res3 = evaluateFieldState(
      fields,
      undefined,
      { mode: 'advanced', dynamic_note: 'USER_MANUAL' },
      new Set(['dynamic_note']),
      { isCreate: false, now: NOW },
    );
    expect(res3.dynamic_note!.effectiveValue).toBe('USER_MANUAL');
    expect(res3.dynamic_note!.defaultApplied).toBe(false);
  });
});

describe('layoutValidator · Tab 显隐条件防自锁检测', () => {
  it('检测到 Tab 条件引用仅存在于该 Tab 内的字段时报错拦截', () => {
    const selfLockedLayout: FormLayout = {
      id: 'l1',
      typeId: 't1',
      scope: 'detail',
      labelPosition: 'top',
      updatedAt: '',
      tabs: [
        {
          id: 'tab_main',
          key: 'main',
          title: '主信息',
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
              placements: [{ id: 'p1', fieldKey: 'title', colSpan: 2, readOnly: false, sortOrder: 1 }],
            },
          ],
        },
        {
          id: 'tab_risk',
          key: 'risk',
          title: '风险专页',
          builtinKind: 'custom',
          visibleExpr: { kind: 'rule', fieldKey: 'has_risk', operator: 'eq', value: true },
          sortOrder: 2,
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
      ],
    };

    const result = validateFormLayout(selfLockedLayout);
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]!.code).toBe('TAB_SELF_LOCK');
    expect(result.errors[0]!.fieldKey).toBe('has_risk');
  });

  it('若条件字段同时出现在其他常驻 Tab 中，则校验通过', () => {
    const safeLayout: FormLayout = {
      id: 'l2',
      typeId: 't1',
      scope: 'detail',
      labelPosition: 'top',
      updatedAt: '',
      tabs: [
        {
          id: 'tab_main',
          key: 'main',
          title: '主信息',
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
              placements: [{ id: 'p1', fieldKey: 'has_risk', colSpan: 1, readOnly: false, sortOrder: 1 }],
            },
          ],
        },
        {
          id: 'tab_risk',
          key: 'risk',
          title: '风险专页',
          builtinKind: 'custom',
          visibleExpr: { kind: 'rule', fieldKey: 'has_risk', operator: 'eq', value: true },
          sortOrder: 2,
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
      ],
    };

    const result = validateFormLayout(safeLayout);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });
});
