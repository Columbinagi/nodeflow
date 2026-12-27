import { describe, expect, it } from 'vitest';
import {
  assertLockVersion,
  buildNextTemplateVersion,
  createBlankTemplateAndVersion,
  TemplateVersionSchema,
  validateTemplateVersion,
  WorkflowTemplateSchema,
  type EdgeDef,
  type NodeDef,
  type TemplateVersion,
} from '../index.js';

const NOW = '2026-12-26T00:00:00.000Z';

function makeNode(overrides: Partial<NodeDef> & { id: string; nodeCode: string; apiKey: string }): NodeDef {
  return {
    versionId: 'v1',
    name: overrides.nodeCode,
    description: '',
    nodeKind: 'execution',
    isMilestone: false,
    assigneeRule: { roleIds: [], defaultUserIds: [] },
    completeMode: 'single_confirm',
    allowDelete: false,
    allowDeleteRoleIds: [],
    formFields: [],
    extraDependencyNodeIds: [],
    events: [],
    presetSubtasks: [],
    columnIndex: 0,
    rowIndex: 0,
    sortOrder: 0,
    ...overrides,
  };
}

function makeEdge(overrides: Partial<EdgeDef> & { id: string; sourceNodeId: string; targetNodeId: string }): EdgeDef {
  return {
    versionId: 'v1',
    edgeKind: 'sequence',
    transitionFormFields: [],
    sortOrder: 0,
    ...overrides,
  };
}

function makeVersion(overrides: Partial<TemplateVersion> = {}): TemplateVersion {
  return {
    id: 'v1',
    templateId: 'tpl_1',
    versionNo: 1,
    lockVersion: 1,
    stages: [],
    deliverables: [],
    groups: [],
    nodes: [],
    edges: [],
    statusRules: [],
    disabledFieldKeys: [],
    changelog: '',
    publishedAt: NOW,
    ...overrides,
  };
}

describe('templateValidator · 节点流校验', () => {
  it('空节点列表返回 EMPTY_NODES 错误', () => {
    const res = validateTemplateVersion(makeVersion(), 'node_flow');
    expect(res.valid).toBe(false);
    expect(res.errors.map((e) => e.code)).toContain('EMPTY_NODES');
  });

  it('检测 nodeCode 与 apiKey 重复', () => {
    const v = makeVersion({
      nodes: [
        makeNode({ id: 'n1', nodeCode: 'N01', apiKey: 'k1', name: '节点A' }),
        makeNode({ id: 'n2', nodeCode: 'N01', apiKey: 'k1', name: '节点B' }),
      ],
    });
    const res = validateTemplateVersion(v, 'node_flow');
    expect(res.valid).toBe(false);
    expect(res.errors.map((e) => e.code)).toContain('DUPLICATE_NODE_CODE');
    expect(res.errors.map((e) => e.code)).toContain('DUPLICATE_API_KEY');
  });

  it('检测边端点不存在与自环', () => {
    const v = makeVersion({
      nodes: [makeNode({ id: 'n1', nodeCode: 'N01', apiKey: 'k1' })],
      edges: [
        makeEdge({ id: 'e1', sourceNodeId: 'n1', targetNodeId: 'missing' }),
        makeEdge({ id: 'e2', sourceNodeId: 'n1', targetNodeId: 'n1' }),
      ],
    });
    const res = validateTemplateVersion(v, 'node_flow');
    expect(res.valid).toBe(false);
    expect(res.errors.map((e) => e.code)).toContain('EDGE_NODE_NOT_FOUND');
    expect(res.errors.map((e) => e.code)).toContain('EDGE_SELF_LOOP');
  });

  it('检测主 DAG 有向环并列出环上节点编码', () => {
    const v = makeVersion({
      nodes: [
        makeNode({ id: 'n1', nodeCode: 'N01', apiKey: 'k1' }),
        makeNode({ id: 'n2', nodeCode: 'N02', apiKey: 'k2' }),
        makeNode({ id: 'n3', nodeCode: 'N03', apiKey: 'k3' }),
      ],
      edges: [
        makeEdge({ id: 'e1', sourceNodeId: 'n1', targetNodeId: 'n2' }),
        makeEdge({ id: 'e2', sourceNodeId: 'n2', targetNodeId: 'n3' }),
        makeEdge({ id: 'e3', sourceNodeId: 'n3', targetNodeId: 'n1' }),
      ],
    });
    const res = validateTemplateVersion(v, 'node_flow');
    expect(res.valid).toBe(false);
    const cycleErr = res.errors.find((e) => e.code === 'DAG_CYCLE');
    expect(cycleErr).toBeDefined();
    expect(cycleErr?.relatedNodeCodes).toEqual(['N01', 'N02', 'N03']);
  });

  it('阶段门 rejectRule.returnToNodeId 指向前置节点不计入主 DAG 环', () => {
    const v = makeVersion({
      nodes: [
        makeNode({ id: 'n1', nodeCode: 'N01', apiKey: 'k1' }),
        makeNode({
          id: 'g1',
          nodeCode: 'G01',
          apiKey: 'gate1',
          nodeKind: 'gate',
          isMilestone: true,
          gatePolicy: {
            reviewDeliverableIds: [],
            outputConclusionLabel: '评审签认',
            freezeReviewedFieldsOnPass: true,
            rejectRule: {
              mode: 'return_to_node',
              returnToNodeId: 'n1',
              blockedDownstreamNodeIds: [],
              rejectHint: '退回修改',
              lockAfterPass: true,
            },
          },
        }),
      ],
      edges: [makeEdge({ id: 'e1', sourceNodeId: 'n1', targetNodeId: 'g1' })],
    });
    const res = validateTemplateVersion(v, 'node_flow');
    expect(res.valid).toBe(true);
    expect(res.errors).toHaveLength(0);
  });

  it('拦截阶段门无效退回目标（缺失或指向自身）', () => {
    const v = makeVersion({
      nodes: [
        makeNode({
          id: 'g1',
          nodeCode: 'G01',
          apiKey: 'gate1',
          nodeKind: 'gate',
          gatePolicy: {
            reviewDeliverableIds: [],
            outputConclusionLabel: '结论',
            freezeReviewedFieldsOnPass: false,
            rejectRule: {
              mode: 'return_to_node',
              returnToNodeId: 'g1',
              blockedDownstreamNodeIds: [],
              rejectHint: '退回',
              lockAfterPass: true,
            },
          },
        }),
        makeNode({
          id: 'g2',
          nodeCode: 'G02',
          apiKey: 'gate2',
          nodeKind: 'gate',
          gatePolicy: {
            reviewDeliverableIds: [],
            outputConclusionLabel: '结论',
            freezeReviewedFieldsOnPass: false,
            rejectRule: {
              mode: 'return_to_node',
              returnToNodeId: 'not_exist',
              blockedDownstreamNodeIds: [],
              rejectHint: '退回',
              lockAfterPass: true,
            },
          },
        }),
      ],
    });
    const res = validateTemplateVersion(v, 'node_flow');
    expect(res.valid).toBe(false);
    expect(res.errors.filter((e) => e.code === 'INVALID_GATE_RETURN_TARGET')).toHaveLength(2);
  });
});

describe('templateValidator · 状态流校验', () => {
  it('缺少或存在多个 start 状态时报错 FSM_START_COUNT_INVALID', () => {
    const noStart = makeVersion({
      nodes: [makeNode({ id: 's1', nodeCode: 'ST01', apiKey: 's1', nodeKind: 'process' })],
    });
    expect(validateTemplateVersion(noStart, 'state_flow').errors.map((e) => e.code)).toContain(
      'FSM_START_COUNT_INVALID',
    );

    const twoStarts = makeVersion({
      nodes: [
        makeNode({ id: 's1', nodeCode: 'ST01', apiKey: 's1', nodeKind: 'start' }),
        makeNode({ id: 's2', nodeCode: 'ST02', apiKey: 's2', nodeKind: 'start' }),
      ],
    });
    expect(validateTemplateVersion(twoStarts, 'state_flow').errors.map((e) => e.code)).toContain(
      'FSM_START_COUNT_INVALID',
    );
  });

  it('无 archive 状态给出 FSM_NO_ARCHIVE 警告但不阻断发布', () => {
    const v = makeVersion({
      nodes: [
        makeNode({ id: 's1', nodeCode: 'ST01', apiKey: 's1', nodeKind: 'start' }),
        makeNode({ id: 's2', nodeCode: 'ST02', apiKey: 's2', nodeKind: 'process' }),
      ],
      edges: [
        makeEdge({ id: 'e1', sourceNodeId: 's1', targetNodeId: 's2', edgeKind: 'state_transition' }),
        makeEdge({ id: 'e2', sourceNodeId: 's2', targetNodeId: 's1', edgeKind: 'state_transition' }),
      ],
    });
    const res = validateTemplateVersion(v, 'state_flow');
    expect(res.valid).toBe(true);
    expect(res.warnings.map((w) => w.code)).toContain('FSM_NO_ARCHIVE');
  });

  it('非归档状态无任何出边给出死胡同警告 FSM_DEAD_END_STATE', () => {
    const v = makeVersion({
      nodes: [
        makeNode({ id: 's1', nodeCode: 'ST01', apiKey: 's1', nodeKind: 'start' }),
        makeNode({ id: 's2', nodeCode: 'ST02', apiKey: 's2', nodeKind: 'process', name: '搁置中' }),
        makeNode({ id: 's3', nodeCode: 'ST03', apiKey: 's3', nodeKind: 'archive' }),
      ],
      edges: [
        makeEdge({ id: 'e1', sourceNodeId: 's1', targetNodeId: 's2', edgeKind: 'state_transition' }),
        makeEdge({ id: 'e2', sourceNodeId: 's1', targetNodeId: 's3', edgeKind: 'state_transition' }),
      ],
    });
    const res = validateTemplateVersion(v, 'state_flow');
    expect(res.valid).toBe(true);
    const deadEnds = res.warnings.filter((w) => w.code === 'FSM_DEAD_END_STATE');
    expect(deadEnds).toHaveLength(1);
    expect(deadEnds[0]?.nodeId).toBe('s2');
  });
});

describe('templateValidator · 版本构建 / 乐观锁 / 空白工厂', () => {
  it('assertLockVersion 匹配时放行，不一致时抛可读中文错误', () => {
    expect(() => assertLockVersion(2, 2)).not.toThrow();
    expect(() => assertLockVersion(1, 2)).toThrow(/版本并发冲突/);
  });

  it('buildNextTemplateVersion 生成不可变新版本并同步 versionId', () => {
    const base = makeVersion({
      nodes: [makeNode({ id: 'n1', nodeCode: 'N01', apiKey: 'k1', name: '原名' })],
      edges: [makeEdge({ id: 'e1', sourceNodeId: 'n1', targetNodeId: 'n2' })],
    });
    const draft: TemplateVersion = {
      ...base,
      nodes: [makeNode({ id: 'n1', nodeCode: 'N01', apiKey: 'k1', name: '新名' })],
    };
    const next = buildNextTemplateVersion(base, draft, '调整节点名称', NOW);

    expect(next.id).not.toBe(base.id);
    expect(next.versionNo).toBe(2);
    expect(next.lockVersion).toBe(2);
    expect(next.changelog).toBe('调整节点名称');
    expect(next.publishedAt).toBe(NOW);
    expect(next.nodes[0]?.versionId).toBe(next.id);
    expect(next.edges[0]?.versionId).toBe(next.id);
    // 确认未污染原版本
    expect(base.nodes[0]?.name).toBe('原名');
    expect(base.nodes[0]?.versionId).toBe('v1');
  });

  it('createBlankTemplateAndVersion 生成合法节点流空白模板并通过 Zod 与校验', () => {
    const { template, version } = createBlankTemplateAndVersion({
      spaceId: 'sp_1',
      typeId: 'type_1',
      name: '标准研发流程',
      flowMode: 'node_flow',
      nowIso: NOW,
      idSuffix: 'test_nf',
    });
    expect(() => WorkflowTemplateSchema.parse(template)).not.toThrow();
    expect(() => TemplateVersionSchema.parse(version)).not.toThrow();
    expect(version.nodes).toHaveLength(2);
    expect(version.nodes.some((n) => n.nodeKind === 'execution')).toBe(true);
    expect(version.nodes.some((n) => n.nodeKind === 'gate')).toBe(true);
    expect(validateTemplateVersion(version, 'node_flow').valid).toBe(true);
  });

  it('createBlankTemplateAndVersion 生成合法状态流空白模板并通过 Zod 与校验', () => {
    const { template, version } = createBlankTemplateAndVersion({
      spaceId: 'sp_1',
      typeId: 'type_2',
      name: '缺陷追踪流程',
      flowMode: 'state_flow',
      nowIso: NOW,
      idSuffix: 'test_sf',
    });
    expect(() => WorkflowTemplateSchema.parse(template)).not.toThrow();
    expect(() => TemplateVersionSchema.parse(version)).not.toThrow();
    expect(version.nodes.map((n) => n.nodeKind)).toEqual(['start', 'process', 'archive']);
    const check = validateTemplateVersion(version, 'state_flow');
    expect(check.valid).toBe(true);
    expect(check.warnings).toHaveLength(0);
  });
});
