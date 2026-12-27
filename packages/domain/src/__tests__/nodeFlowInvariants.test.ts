import { describe, expect, it } from 'vitest';
import {
  UNIFORM_NODE_WIDTH,
  buildFlowSpecFromTemplate,
  evaluateNodeVisibility,
  initializeNodeInstancesForTemplate,
  layout,
  reconcileNodeFlowStates,
  validateNodeFlowInvariants,
} from '../index.js';
import { createDefaultSeed } from '../seed/defaultSeed.js';
import type { WorkItemInstance } from '../types/instance.js';
import type { NodeDef, TemplateVersion } from '../types/workflow.js';

const NOW = new Date('2026-12-27T10:00:00+08:00');

function getSeedFixture() {
  const seed = createDefaultSeed(NOW);
  const delVer = seed.templateVersions.find((v) => v.id === 'tv_delivery_v1')!;
  const del102 = seed.instances.find((i) => i.id === 'inst_del_2')!;
  return { seed, delVer, del102 };
}

function makeMinimalNode(id: string, code: string, col: number): NodeDef {
  return {
    id,
    versionId: 'tv_multi_entry',
    nodeCode: code,
    apiKey: code.toLowerCase(),
    name: code,
    description: '',
    nodeKind: 'execution',
    isMilestone: false,
    columnIndex: col,
    rowIndex: 0,
    sortOrder: col,
    assigneeRule: { roleIds: [], defaultUserIds: [] },
    scheduleRule: { mode: 'calendar', startOffsetDays: 0, durationDays: 1 },
    completeMode: 'single_confirm',
    formFields: [],
    extraDependencyNodeIds: [],
    events: [],
    presetSubtasks: [],
    allowDelete: true,
    allowDeleteRoleIds: [],
  };
}

describe('L31 · 节点流状态强不变式与运行态桥接收拢', () => {
  it('① defaultSeed 全部内置节点流实例 100% 通过 validateNodeFlowInvariants', () => {
    const { seed } = getSeedFixture();
    const nodeFlowInstances = seed.instances.filter((inst) => inst.nodeInstances.length > 0);
    expect(nodeFlowInstances.length).toBeGreaterThanOrEqual(9);

    for (const inst of nodeFlowInstances) {
      const tv = seed.templateVersions.find((v) => v.id === inst.templateVersionId);
      expect(tv, `missing templateVersion for ${inst.code}`).toBeDefined();
      const check = validateNodeFlowInvariants(inst, tv!);
      expect(check.ok, `${inst.code} violations: ${JSON.stringify(check.violations)}`).toBe(true);
    }
  });

  it('② 条件开关关→开（DEL-102 开启 need_pilot）：n03 进入 in_progress，n04 回退 not_started，不变式通过', () => {
    const { delVer, del102 } = getSeedFixture();
    const nextFields = { ...del102.fields, need_pilot: true };
    const evalValues = {
      id: del102.id,
      code: del102.code,
      title: del102.title,
      status: del102.status,
      priority: del102.priority,
      ...nextFields,
    };

    const toggled: WorkItemInstance = {
      ...del102,
      fields: nextFields,
      nodeInstances: del102.nodeInstances.map((ni) => {
        if (ni.activationState === 'deleted_by_user') return ni;
        const def = delVer.nodes.find((d) => d.id === ni.nodeDefId)!;
        const visible = evaluateNodeVisibility(def, evalValues, []);
        return {
          ...ni,
          activationState: visible ? 'active' : 'inactive_by_condition',
        };
      }),
    };

    const res = reconcileNodeFlowStates(toggled, delVer, { now: NOW });
    expect(res.ok).toBe(true);
    expect(res.activatedNodeDefIds).toContain('n03');
    expect(res.resetNodeDefIds).toContain('n04');

    const n03 = res.updatedInstance.nodeInstances.find((n) => n.nodeDefId === 'n03')!;
    const n04 = res.updatedInstance.nodeInstances.find((n) => n.nodeDefId === 'n04')!;
    expect(n03.activationState).toBe('active');
    expect(n03.runStatus).toBe('in_progress');
    expect(n04.runStatus).toBe('not_started');

    expect(validateNodeFlowInvariants(res.updatedInstance, delVer).ok).toBe(true);
  });

  it('③ 下游已完成时重新激活前置节点：reconcileNodeFlowStates 返回 ok: false 与 blockedByCompletedDownstream', () => {
    const { delVer, del102 } = getSeedFixture();
    // 构造场景：n02 完成、n03 激活但未开始、n04 已完成
    const badCandidate: WorkItemInstance = {
      ...del102,
      nodeInstances: del102.nodeInstances.map((ni) => {
        if (ni.nodeDefId === 'n03') return { ...ni, activationState: 'active', runStatus: 'not_started' };
        if (ni.nodeDefId === 'n04') return { ...ni, activationState: 'active', runStatus: 'completed' };
        return ni;
      }),
    };

    const res = reconcileNodeFlowStates(badCandidate, delVer, { now: NOW });
    expect(res.ok).toBe(false);
    expect(res.blockedByCompletedDownstream).toContain('n04');
    // 原实例不应被静默修改
    expect(res.updatedInstance).toBe(badCandidate);
  });

  it('④ 裁剪当前 in_progress 节点后：该节点重置为 not_started，满足条件的下游自动解锁', () => {
    const { delVer, del102 } = getSeedFixture();
    // DEL-102 初始态：n02 已完成、n03 隐藏、n04 进行中、n05/n06/n07/n08 未开始
    const pruned: WorkItemInstance = {
      ...del102,
      nodeInstances: del102.nodeInstances.map((ni) =>
        ni.nodeDefId === 'n04' ? { ...ni, activationState: 'deleted_by_user' } : ni,
      ),
    };

    const res = reconcileNodeFlowStates(pruned, delVer, { now: NOW });
    expect(res.ok).toBe(true);
    const n04 = res.updatedInstance.nodeInstances.find((n) => n.nodeDefId === 'n04')!;
    expect(n04.activationState).toBe('deleted_by_user');
    expect(n04.runStatus).toBe('not_started');

    // n04 下游分支（如 n05/n06/n07）至少有有效前置全完的节点被自动解锁为 in_progress
    expect(res.activatedNodeDefIds.length).toBeGreaterThan(0);
    expect(validateNodeFlowInvariants(res.updatedInstance, delVer).ok).toBe(true);
  });

  it('⑤ initializeNodeInstancesForTemplate 支持多入口并行与非首项入口，精确点亮有效入度为 0 的节点', () => {
    // 数组顺序故意把下游节点 z 放在第 0 位，把双入口 a、b 放在后面
    const tv: TemplateVersion = {
      id: 'tv_multi_entry',
      templateId: 'tpl_multi',
      versionNo: 1,
      lockVersion: 1,
      stages: [],
      groups: [],
      deliverables: [],
      nodes: [
        makeMinimalNode('z', 'Z', 2),
        makeMinimalNode('a', 'A', 0),
        makeMinimalNode('b', 'B', 0),
        makeMinimalNode('c', 'C', 1),
      ],
      edges: [
        { id: 'e1', versionId: 'tv_multi_entry', edgeKind: 'sequence', sourceNodeId: 'a', targetNodeId: 'c', label: '', transitionFormFields: [], sortOrder: 0 },
        { id: 'e2', versionId: 'tv_multi_entry', edgeKind: 'sequence', sourceNodeId: 'b', targetNodeId: 'c', label: '', transitionFormFields: [], sortOrder: 1 },
        { id: 'e3', versionId: 'tv_multi_entry', edgeKind: 'sequence', sourceNodeId: 'c', targetNodeId: 'z', label: '', transitionFormFields: [], sortOrder: 2 },
      ],
      statusRules: [],
      disabledFieldKeys: [],
      changelog: '',
      publishedAt: NOW.toISOString(),
    };

    const nis = initializeNodeInstancesForTemplate('inst_multi', tv, {
      defaultEntryAssigneeId: 'u_owner',
      nowIso: NOW.toISOString(),
    });
    const byId = new Map(nis.map((n) => [n.nodeDefId, n]));
    expect(byId.get('a')!.runStatus).toBe('in_progress');
    expect(byId.get('b')!.runStatus).toBe('in_progress');
    expect(byId.get('c')!.runStatus).toBe('not_started');
    expect(byId.get('z')!.runStatus).toBe('not_started');
    expect(byId.get('a')!.assigneeIds).toEqual(['u_owner']);
    expect(byId.get('b')!.assigneeIds).toEqual(['u_owner']);

    const mockInst: WorkItemInstance = {
      id: 'inst_multi',
      spaceId: 'sp_general',
      typeId: 'type_delivery',
      code: 'MULTI-1',
      templateId: 'tpl_multi',
      templateVersionId: tv.id,
      title: 'Multi entry test',
      description: '',
      status: '进行中',
      isCompleted: false,
      lifecycleState: 'active',
      deletionState: 'active',
      ownerIds: ['u_owner'],
      currentAssigneeIds: ['u_owner'],
      watchers: [],
      fields: {},
      lockedFieldKeys: [],
      archivedFieldKeys: [],
      nodeInstances: nis,
      createdBy: 'u_owner',
      createdAt: NOW.toISOString(),
      updatedBy: 'u_owner',
      updatedAt: NOW.toISOString(),
    };
    expect(validateNodeFlowInvariants(mockInst, tv).ok).toBe(true);
  });

  it('⑥ buildFlowSpecFromTemplate 运行态过滤 DEL-102 隐藏节点 n03 并桥接 n02 → n04（collisions === 0），编辑态保留全部 12 节点', () => {
    const { delVer, del102 } = getSeedFixture();

    const runtimeAdapted = buildFlowSpecFromTemplate(delVer, del102);
    expect(runtimeAdapted.spec.nodes.length).toBe(11);
    expect(runtimeAdapted.spec.nodes.some((n) => n.key === 'n03')).toBe(false);
    expect(runtimeAdapted.spec.edges.some((e) => e.frm === 'n02' && e.to === 'n04')).toBe(true);

    const scene = layout(runtimeAdapted.spec);
    expect(scene.collisions).toBe(0);

    const editAdapted = buildFlowSpecFromTemplate(delVer);
    expect(editAdapted.spec.nodes.length).toBe(12);
    expect(editAdapted.spec.nodes.some((n) => n.key === 'n03')).toBe(true);
  });

  it('⑦ L32 飞书式统一等宽：buildFlowSpecFromTemplate 产出的全部节点宽度恒为 198px 且 DEL-101 / DEL-102 零碰撞', () => {
    const { seed, delVer, del102 } = getSeedFixture();
    const del101 = seed.instances.find((i) => i.id === 'inst_del_1')!;

    expect(UNIFORM_NODE_WIDTH).toBe(198);

    for (const inst of [del101, del102]) {
      const adapted = buildFlowSpecFromTemplate(delVer, inst);
      expect(adapted.spec.nodes.length).toBeGreaterThan(0);
      for (const node of adapted.spec.nodes) {
        expect(node.width, `${inst.code} ${node.key} width`).toBe(198);
      }
      const scene = layout(adapted.spec);
      expect(scene.collisions, `${inst.code} collisions`).toBe(0);
    }

    const editAdapted = buildFlowSpecFromTemplate(delVer);
    for (const node of editAdapted.spec.nodes) {
      expect(node.width, `edit ${node.key} width`).toBe(198);
    }
    expect(layout(editAdapted.spec).collisions).toBe(0);
  });
});
