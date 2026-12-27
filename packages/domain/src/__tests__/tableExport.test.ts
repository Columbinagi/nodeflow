import { describe, expect, it } from 'vitest';
import {
  CSV_UTF8_BOM,
  applyBatchInstanceUpdate,
  buildCsvString,
  escapeCsvCell,
} from '../engine/tableExport.js';
import type { WorkItemInstance } from '../types/instance.js';

function makeInstance(overrides: Partial<WorkItemInstance> = {}): WorkItemInstance {
  return {
    id: 'inst_1',
    spaceId: 'sp_1',
    typeId: 'type_1',
    code: 'DEL-101',
    templateId: 'tpl_1',
    templateVersionId: 'tv_1',
    title: '示例工作项',
    description: '',
    status: '进行中',
    isCompleted: false,
    lifecycleState: 'active',
    deletionState: 'active',
    ownerIds: ['u_1'],
    currentAssigneeIds: ['u_1'],
    priority: 'opt_pri_p2',
    watchers: ['u_1'],
    fields: {},
    lockedFieldKeys: [],
    archivedFieldKeys: [],
    nodeInstances: [],
    createdBy: 'u_1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedBy: 'u_1',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('tableExport pure functions', () => {
  it('escapeCsvCell handles plain text, quotes, commas, newlines, booleans and arrays', () => {
    expect(escapeCsvCell('普通中文')).toBe('普通中文');
    expect(escapeCsvCell('含,逗号')).toBe('"含,逗号"');
    expect(escapeCsvCell('含"引号"文本')).toBe('"含""引号""文本"');
    expect(escapeCsvCell('第一行\n第二行')).toBe('"第一行\n第二行"');
    expect(escapeCsvCell(true)).toBe('是');
    expect(escapeCsvCell(false)).toBe('否');
    expect(escapeCsvCell(['林默', '陈明'])).toBe('林默、陈明');
    expect(escapeCsvCell(undefined)).toBe('');
    expect(escapeCsvCell(null)).toBe('');
  });

  it('buildCsvString prepends UTF-8 BOM and preserves Chinese text cleanly', () => {
    const csv = buildCsvString(
      [
        { key: 'code', header: '编号', accessor: (r: { code: string; title: string; done: boolean }) => r.code },
        { key: 'title', header: '标题,说明', accessor: (r) => r.title },
        { key: 'done', header: '是否完成', accessor: (r) => r.done },
      ],
      [
        { code: 'TECH-101', title: '跨部门"联调",\n第一阶段', done: false },
        { code: 'TECH-102', title: '结项归档', done: true },
      ],
    );

    expect(csv.startsWith(CSV_UTF8_BOM)).toBe(true);
    const body = csv.slice(CSV_UTF8_BOM.length);
    expect(body).toBe(
      [
        '编号,"标题,说明",是否完成',
        'TECH-101,"跨部门""联调"",\n第一阶段",否',
        'TECH-102,结项归档,是',
      ].join('\n'),
    );
  });

  it('applyBatchInstanceUpdate skips frozen instances and shares batchId', () => {
    const active = makeInstance({ id: 'inst_a', code: 'DEL-1', lifecycleState: 'active' });
    const frozen = makeInstance({ id: 'inst_b', code: 'DEL-2', lifecycleState: 'frozen' });
    const other = makeInstance({ id: 'inst_c', code: 'DEL-3', lifecycleState: 'active' });

    const res = applyBatchInstanceUpdate(
      [active, frozen, other],
      ['inst_a', 'inst_b'],
      { priority: 'opt_pri_p0', ownerIds: ['u_2'], plannedEnd: '2026-06-30' },
      { actorId: 'u_owner', batchId: 'batch_test_1', nowIso: '2026-05-01T00:00:00.000Z' },
    );

    expect(res.batchId).toBe('batch_test_1');
    expect(res.skippedFrozenIds).toEqual(['inst_b']);
    expect(res.updated).toHaveLength(1);
    expect(res.updated[0]?.id).toBe('inst_a');
    expect(res.updated[0]?.priority).toBe('opt_pri_p0');
    expect(res.updated[0]?.ownerIds).toEqual(['u_2']);
    expect(res.updated[0]?.plannedEnd).toBe('2026-06-30');
    expect(res.updated[0]?.updatedBy).toBe('u_owner');
    expect(res.updated[0]?.updatedAt).toBe('2026-05-01T00:00:00.000Z');
    // 原对象不被原地修改（纯函数不变性）
    expect(active.priority).toBe('opt_pri_p2');
  });

  it('applyBatchInstanceUpdate respects lockedFieldKeys for non-admin users', () => {
    const inst = makeInstance({
      id: 'inst_locked',
      fields: { budget: 100, note: '旧备注' },
      lockedFieldKeys: ['budget'],
    });

    const nonAdmin = applyBatchInstanceUpdate(
      [inst],
      ['inst_locked'],
      { fields: { budget: 999, note: '新备注' } },
      { actorId: 'u_alice', isSpaceAdmin: false },
    );
    expect(nonAdmin.updated[0]?.fields.budget).toBe(100);
    expect(nonAdmin.updated[0]?.fields.note).toBe('新备注');
    expect(nonAdmin.skippedLockedFieldKeys.inst_locked).toEqual(['budget']);

    const admin = applyBatchInstanceUpdate(
      [inst],
      ['inst_locked'],
      { fields: { budget: 999 } },
      { actorId: 'u_owner', isSpaceAdmin: true },
    );
    expect(admin.updated[0]?.fields.budget).toBe(999);
    expect(admin.skippedLockedFieldKeys.inst_locked).toBeUndefined();
  });

  it('applyBatchInstanceUpdate supports batch terminate with reason and soft delete', () => {
    const inst1 = makeInstance({ id: 'inst_t1' });
    const inst2 = makeInstance({ id: 'inst_t2', lifecycleState: 'frozen' });

    const terminated = applyBatchInstanceUpdate(
      [inst1, inst2],
      ['inst_t1', 'inst_t2'],
      { terminate: { reason: '需求取消' } },
      { actorId: 'u_owner', nowIso: '2026-05-02T00:00:00.000Z' },
    );
    expect(terminated.skippedFrozenIds).toEqual(['inst_t2']);
    expect(terminated.updated[0]?.lifecycleState).toBe('terminated');
    expect(terminated.updated[0]?.terminationReason).toBe('需求取消');
    expect(terminated.updated[0]?.status).toBe('已终止');

    const deleted = applyBatchInstanceUpdate(
      [inst1],
      ['inst_t1'],
      { softDelete: true },
      { actorId: 'u_owner', nowIso: '2026-05-03T00:00:00.000Z' },
    );
    expect(deleted.updated[0]?.deletionState).toBe('soft_deleted');
    expect(deleted.updated[0]?.deletedAt).toBe('2026-05-03T00:00:00.000Z');
  });

  it('applyBatchInstanceUpdate generates unique batchId when omitted', () => {
    const inst = makeInstance({ id: 'inst_g' });
    const r1 = applyBatchInstanceUpdate([inst], ['inst_g'], { priority: 'opt_pri_p1' }, { actorId: 'u_owner' });
    const r2 = applyBatchInstanceUpdate([inst], ['inst_g'], { priority: 'opt_pri_p1' }, { actorId: 'u_owner' });
    expect(r1.batchId).toMatch(/^batch_/);
    expect(r2.batchId).toMatch(/^batch_/);
  });
});
