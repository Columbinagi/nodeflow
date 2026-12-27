import { describe, expect, it } from 'vitest';
import { authorize } from '../engine/authz.js';
import { computeDelayFlag, executeViewQuery } from '../engine/viewQueryEngine.js';
import { createDefaultSeed } from '../seed/defaultSeed.js';
import type { PermissionPolicy } from '../types/role.js';
import type { TemplateVersion } from '../types/workflow.js';

const NOW = new Date('2026-12-25T10:00:00+08:00');

describe('authz · 统一鉴权与避坑守卫', () => {
  it('无字段查看权时严禁编辑该字段（防 API 越权漏洞）', () => {
    const seed = createDefaultSeed(NOW);
    const alice = seed.users.find((u) => u.id === 'u_alice')!;
    const inst = seed.instances.find((i) => i.id === 'inst_del_1')!;

    const policies: PermissionPolicy[] = [
      {
        id: 'pol_deny_view',
        spaceId: 'sp_general',
        subjectType: 'user',
        subjectId: 'u_alice',
        effect: 'deny',
        actions: ['field.view'],
        scope: 'field',
        fieldKey: 'budget_amount',
        createdAt: NOW.toISOString(),
      },
      {
        id: 'pol_allow_edit',
        spaceId: 'sp_general',
        subjectType: 'user',
        subjectId: 'u_alice',
        effect: 'allow',
        actions: ['field.edit'],
        scope: 'field',
        fieldKey: 'budget_amount',
        createdAt: NOW.toISOString(),
      },
    ];

    const decision = authorize(
      alice,
      'field.edit',
      { spaceId: 'sp_general', instance: inst, fieldKey: 'budget_amount' },
      { policies },
    );
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('NO_FIELD_VIEW');
  });

  it('冻结实例禁止一切普通写操作', () => {
    const seed = createDefaultSeed(NOW);
    const owner = seed.users.find((u) => u.id === 'u_owner')!;
    const frozenInst = seed.instances.find((i) => i.id === 'inst_del_5')!;

    const decision = authorize(owner, 'field.edit', {
      spaceId: 'sp_general',
      instance: frozenInst,
      fieldKey: 'goal_summary',
    });
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('FROZEN');
  });
});

describe('viewQueryEngine · 筛选、排序、分组与延期 5 态', () => {
  it('正确计算延期 5 态（延期N天 / 今日到期 / 排期不全 / 正常 / -）', () => {
    const seed = createDefaultSeed(NOW);
    const del2 = seed.instances.find((i) => i.id === 'inst_del_2')!; // N04 截止 -3天
    const del3 = seed.instances.find((i) => i.id === 'inst_del_3')!; // N02 截止 0天
    const del1 = seed.instances.find((i) => i.id === 'inst_del_1')!; // 并行分支未过期
    const del4 = seed.instances.find((i) => i.id === 'inst_del_4')!; // 已完成
    const issIncomplete = {
      ...seed.instances.find((i) => i.id === 'inst_iss_1')!,
      plannedEnd: undefined,
    };

    expect(computeDelayFlag(del2, NOW)).toEqual({ state: 'overdue', overdueDays: 3, label: '延期 3 天' });
    expect(computeDelayFlag(del3, NOW)).toEqual({ state: 'due_today', overdueDays: 0, label: '今日到期' });
    expect(computeDelayFlag(del1, NOW)).toEqual({ state: 'normal', label: '正常' });
    expect(computeDelayFlag(del4, NOW)).toEqual({ state: 'none', label: '-' });
    expect(computeDelayFlag(issIncomplete, NOW)).toEqual({ state: 'incomplete_schedule', label: '排期不全' });
  });

  it('支持嵌套 AND/OR 筛选、排序、分组与默认过滤已终止实例', () => {
    const seed = createDefaultSeed(NOW);
    const templateVersions: Record<string, TemplateVersion> = {};
    for (const tv of seed.templateVersions) templateVersions[tv.id] = tv;

    const allActive = executeViewQuery(
      seed.instances,
      { templateVersions, comments: seed.comments, now: NOW },
      {
        spaceId: 'sp_general',
        typeId: 'type_delivery',
        viewKind: 'condition',
        includeTerminated: false,
        includeDeleted: false,
        sorts: [{ source: { kind: 'control', controlKey: 'delay_flag' }, direction: 'asc' }],
        groupBy: [{ source: { kind: 'field', fieldKey: 'priority' }, showEmpty: true }],
        projections: [
          { kind: 'field', fieldKey: 'code' },
          { kind: 'control', controlKey: 'delay_flag' },
          { kind: 'control', controlKey: 'active_nodes' },
          { kind: 'control', controlKey: 'latest_comment' },
        ],
        pagination: { pageSize: 50 },
      },
    );

    // 6 条中 1 条已终止默认隐藏 -> 5 条
    expect(allActive.total).toBe(5);
    // 延期排序第一位应是 DEL-102（延期 3 天）
    expect(allActive.rows[0]!.instance.code).toBe('DEL-102');
    expect(allActive.rows[0]!.controls.latestComment?.authorId).toBe('u_owner');
    expect(allActive.groups && allActive.groups.length).toBeGreaterThan(0);

    // 固定视图锁定
    const fixed = executeViewQuery(
      seed.instances,
      { templateVersions, comments: seed.comments, now: NOW },
      {
        spaceId: 'sp_general',
        typeId: 'type_delivery',
        viewKind: 'fixed',
        fixedInstanceIds: ['inst_del_1', 'inst_del_3'],
        projections: [],
        includeTerminated: false,
        includeDeleted: false,
        pagination: { pageSize: 50 },
      },
    );
    expect(fixed.total).toBe(2);
    expect(fixed.rows.map((r) => r.instance.code).sort()).toEqual(['DEL-101', 'DEL-103']);
  });
});
