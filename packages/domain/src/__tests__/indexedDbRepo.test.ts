import { describe, expect, it } from 'vitest';
import {
  IndexedDbRepository,
  MemoryStorageBackend,
} from '../repository/indexedDbRepo.js';
import { parseWorkspaceSnapshot, safeParseWorkspaceSnapshot } from '../repository/snapshotSchema.js';
import { createDefaultSeed } from '../seed/defaultSeed.js';

const NOW = new Date('2026-12-25T10:00:00+08:00');

describe('IndexedDbRepository · 内存适配器持久化与重置', () => {
  it('初始化自动灌入通用种子数据，且含 12 节点 + 6 实例与 4 状态 + 4 实例', async () => {
    const repo = new IndexedDbRepository({
      backend: new MemoryStorageBackend(),
      seedFactory: () => createDefaultSeed(NOW),
    });
    await repo.init();

    const users = await repo.listUsers();
    const delVer = await repo.getTemplateVersion('tv_delivery_v1');
    const issVer = await repo.getTemplateVersion('tv_issue_v1');
    const delInstances = await repo.listInstances('sp_general', 'type_delivery');
    const issInstances = await repo.listInstances('sp_general', 'type_issue');

    expect(users).toHaveLength(3);
    expect(delVer?.nodes).toHaveLength(12);
    expect(delInstances).toHaveLength(6);
    expect(issVer?.nodes).toHaveLength(4);
    expect(issInstances).toHaveLength(4);
  });

  it('支持写入持久化、审计追加、软删除恢复、快照导出导入与一键重置', async () => {
    const backend = new MemoryStorageBackend();
    const repo = new IndexedDbRepository({
      backend,
      seedFactory: () => createDefaultSeed(NOW),
    });
    await repo.init();

    const inst = await repo.getInstance('inst_del_1');
    expect(inst).toBeDefined();

    await repo.saveInstance(
      { ...inst!, title: '已修改标题-持久化验证' },
      'u_owner',
      '更新标题',
    );

    // 用新实例读取同一 backend 验证持久化
    const repo2 = new IndexedDbRepository({
      backend,
      seedFactory: () => createDefaultSeed(NOW),
    });
    const reloaded = await repo2.getInstance('inst_del_1');
    expect(reloaded?.title).toBe('已修改标题-持久化验证');

    const logs = await repo2.listAuditLogs('sp_general', 'inst_del_1');
    expect(logs.some((l) => l.summary === '更新标题')).toBe(true);

    // 软删除与恢复
    await repo2.softDeleteInstance('inst_del_1', 'u_owner');
    const qAfterDelete = await repo2.queryInstances(
      {
        spaceId: 'sp_general',
        typeId: 'type_delivery',
        viewKind: 'condition',
        projections: [],
        includeTerminated: false,
        includeDeleted: false,
        pagination: { pageSize: 50 },
      },
      NOW,
    );
    expect(qAfterDelete.rows.some((r) => r.instance.id === 'inst_del_1')).toBe(false);

    await repo2.restoreInstance('inst_del_1', 'u_owner');
    const qAfterRestore = await repo2.queryInstances(
      {
        spaceId: 'sp_general',
        typeId: 'type_delivery',
        viewKind: 'condition',
        projections: [],
        includeTerminated: false,
        includeDeleted: false,
        pagination: { pageSize: 50 },
      },
      NOW,
    );
    expect(qAfterRestore.rows.some((r) => r.instance.id === 'inst_del_1')).toBe(true);

    // 重置演示数据
    await repo2.resetToSeed();
    const afterReset = await repo2.getInstance('inst_del_1');
    expect(afterReset?.title).toBe('工作台多视图查询底座建设');
  });
});

function createRepo(backend = new MemoryStorageBackend()) {
  const repo = new IndexedDbRepository({
    backend,
    seedFactory: () => createDefaultSeed(NOW),
  });
  return { repo, backend };
}

describe('IndexedDbRepository · 流程角色持久化', () => {
  it('saveRole 新增与更新角色均落盘并写入审计日志', async () => {
    const { repo, backend } = createRepo();
    const baseRole = {
      id: 'role_tech_qa',
      typeId: 'type_tech',
      roleKey: 'tech_qa',
      name: '质量评审人',
      isOwner: false,
      visibilityMode: 'on_demand' as const,
      singleOnly: true,
      defaultUserIds: ['u_bob'],
      sortOrder: 4,
    };

    await repo.saveRole(baseRole, 'u_owner');
    await repo.saveRole({ ...baseRole, name: '质量评审长', defaultUserIds: ['u_bob', 'u_alice'] }, 'u_owner');

    // 用新仓储实例读取同一 backend，验证真实落盘而非内存缓存
    const repo2 = createRepo(backend).repo;
    const roles = await repo2.listRoles('type_tech');
    const saved = roles.find((r) => r.id === 'role_tech_qa');
    expect(saved?.name).toBe('质量评审长');
    expect(saved?.defaultUserIds).toEqual(['u_bob', 'u_alice']);
    expect(saved?.sortOrder).toBe(4);
    // 未污染其他类型的角色列表
    expect((await repo2.listRoles('type_issue')).some((r) => r.id === 'role_tech_qa')).toBe(false);

    const logs = await repo2.listAuditLogs('sp_general');
    const roleLogs = logs.filter((l) => l.objectType === 'role' && l.objectId === 'role_tech_qa');
    expect(roleLogs.map((l) => l.action).sort()).toEqual(['role.create', 'role.update']);
    const updateLog = roleLogs.find((l) => l.action === 'role.update');
    expect(updateLog?.actorId).toBe('u_owner');
    expect(updateLog?.beforeJson).toMatchObject({ name: '质量评审人' });
    expect(updateLog?.afterJson).toMatchObject({ name: '质量评审长' });
  });
});

describe('IndexedDbRepository · 回收站彻底删除', () => {
  it('活动实例禁止彻底删除，且不会产生任何数据变更', async () => {
    const { repo } = createRepo();

    await expect(repo.permanentlyDeleteInstance('inst_del_2', 'u_owner')).rejects.toThrow(/回收站/);

    expect((await repo.getInstance('inst_del_2'))?.deletionState).toBe('active');
    const logs = await repo.listAuditLogs('sp_general', 'inst_del_2');
    expect(logs.some((l) => l.action === 'instance.permanent_delete')).toBe(false);
    // 目标不存在时与 softDelete / restore 一致：静默返回
    await expect(repo.permanentlyDeleteInstance('inst_ghost', 'u_owner')).resolves.toBeUndefined();
  });

  it('软删后可彻底删除：实例移除、依赖数据级联清理、审计日志保留', async () => {
    const { repo, backend } = createRepo();
    expect((await repo.listSubtasks('inst_del_1')).length).toBeGreaterThan(0);

    await repo.softDeleteInstance('inst_del_1', 'u_owner');
    await repo.permanentlyDeleteInstance('inst_del_1', 'u_owner');

    const repo2 = createRepo(backend).repo;
    expect(await repo2.getInstance('inst_del_1')).toBeUndefined();
    expect(await repo2.listSubtasks('inst_del_1')).toEqual([]);
    expect(await repo2.listComments('inst_del_1')).toEqual([]);
    expect(await repo2.listInstanceRoleMembers('inst_del_1')).toEqual([]);
    // 其他实例不受影响
    expect((await repo2.getInstance('inst_del_2'))?.deletionState).toBe('active');

    // 审计日志 append-only：软删与彻底删除的留痕都还在
    const logs = await repo2.listAuditLogs('sp_general', 'inst_del_1');
    expect(logs.map((l) => l.action)).toContain('instance.permanent_delete');
    expect(logs.map((l) => l.action)).toContain('instance.soft_delete');
  });

  it('彻底删除关联目标后，其他实例 relation 字段中的悬挂引用被清理', async () => {
    const { repo } = createRepo();
    const before = await repo.getInstance('inst_del_1');
    expect(before?.fields.related_issue_ids).toEqual(['inst_iss_1', 'inst_iss_2']);

    await repo.softDeleteInstance('inst_iss_1', 'u_owner');
    await repo.permanentlyDeleteInstance('inst_iss_1', 'u_owner');

    const after = await repo.getInstance('inst_del_1');
    expect(after?.fields.related_issue_ids).toEqual(['inst_iss_2']);
    const logs = await repo.listAuditLogs('sp_general', 'inst_iss_1');
    expect(logs.some((l) => l.summary.includes('清理 1 处'))).toBe(true);
  });
});

describe('IndexedDbRepository · 快照边界 Schema', () => {
  it('导出的完整快照可通过 Zod 边界校验并原样导入', async () => {
    const { repo } = createRepo();
    const exported = await repo.exportSnapshot();

    const parsed = parseWorkspaceSnapshot(JSON.parse(JSON.stringify(exported)));
    expect(parsed.schemaVersion).toBe(exported.schemaVersion);
    expect(parsed.spaces[0]?.id).toBe('sp_general');
    expect(parsed.instances.length).toBe(exported.instances.length);
    expect(parsed.fields.length).toBe(exported.fields.length);

    // 解析结果可直接回灌
    await repo.importSnapshot(parsed);
    expect((await repo.getInstance('inst_del_1'))?.title).toBe('工作台多视图查询底座建设');
  });

  it('结构非法或字段类型不合法的快照被拒绝，不会进入仓储', async () => {
    const { repo } = createRepo();
    const exported = await repo.exportSnapshot();

    // 缺少整表字段
    expect(() => parseWorkspaceSnapshot({ ...exported, fields: undefined })).toThrow();
    // 字段 fieldKey 不符合小写下划线契约
    const badField = { ...exported.fields[0], fieldKey: 'Bad-Key' };
    expect(() =>
      parseWorkspaceSnapshot({ ...exported, fields: [badField, ...exported.fields.slice(1)] }),
    ).toThrow();
    // 非对象输入
    expect(() => parseWorkspaceSnapshot('not-a-snapshot')).toThrow();
    expect(() => parseWorkspaceSnapshot(null)).toThrow();

    // UI 导入入口使用安全解析：返回可读错误而非抛出
    const safe = safeParseWorkspaceSnapshot({ ...exported, fields: undefined });
    expect(safe.ok).toBe(false);
    if (!safe.ok) expect(safe.errors[0]).toContain('fields');
    expect(safeParseWorkspaceSnapshot(exported).ok).toBe(true);

    // 仓储内容保持不变
    expect((await repo.listSpaces()).length).toBe(1);
  });
});
