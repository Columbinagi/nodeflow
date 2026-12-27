import type { FlowMode } from '../types/common.js';
import type {
  EdgeDef,
  NodeDef,
  StageDef,
  TemplateVersion,
  WorkflowTemplate,
} from '../types/workflow.js';

export type TemplateIssueSeverity = 'error' | 'warning';

export type TemplateIssueCode =
  | 'EMPTY_NODES'
  | 'DUPLICATE_NODE_CODE'
  | 'DUPLICATE_API_KEY'
  | 'EDGE_NODE_NOT_FOUND'
  | 'EDGE_SELF_LOOP'
  | 'DAG_CYCLE'
  | 'INVALID_GATE_RETURN_TARGET'
  | 'FSM_START_COUNT_INVALID'
  | 'FSM_NO_ARCHIVE'
  | 'FSM_DEAD_END_STATE';

export interface TemplateIssue {
  code: TemplateIssueCode;
  severity: TemplateIssueSeverity;
  message: string;
  nodeId?: string;
  edgeId?: string;
  relatedNodeCodes?: string[];
}

export interface TemplateValidationResult {
  valid: boolean;
  errors: TemplateIssue[];
  warnings: TemplateIssue[];
}

/** 仅主 DAG 拓扑边参与环检测；gatePolicy.rejectRule.returnToNodeId 绝不计入主 DAG */
function isDagEdge(edge: EdgeDef): boolean {
  return (
    edge.edgeKind === 'sequence' ||
    edge.edgeKind === 'conditional' ||
    edge.edgeKind === 'dependency'
  );
}

/** 使用三色 DFS 检测主 DAG 中是否存在有向环，返回环上节点 ID 列表 */
function findDagCycle(nodes: readonly NodeDef[], edges: readonly EdgeDef[]): string[] | null {
  const nodeIds = new Set(nodes.map((n) => n.id));
  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n.id, []);

  for (const e of edges) {
    if (!isDagEdge(e)) continue;
    if (!nodeIds.has(e.sourceNodeId) || !nodeIds.has(e.targetNodeId)) continue;
    if (e.sourceNodeId === e.targetNodeId) continue;
    adj.get(e.sourceNodeId)?.push(e.targetNodeId);
  }

  // 0 = 未访问, 1 = 访问中(栈内), 2 = 已完成
  const color = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];

  const dfs = (u: string): string[] | null => {
    color.set(u, 1);
    stack.push(u);

    for (const v of adj.get(u) ?? []) {
      const c = color.get(v) ?? 0;
      if (c === 1) {
        const idx = stack.indexOf(v);
        return idx >= 0 ? stack.slice(idx) : [v, u];
      }
      if (c === 0) {
        const found = dfs(v);
        if (found) return found;
      }
    }

    stack.pop();
    color.set(u, 2);
    return null;
  };

  for (const n of nodes) {
    if ((color.get(n.id) ?? 0) === 0) {
      const cycle = dfs(n.id);
      if (cycle) return cycle;
    }
  }
  return null;
}

/**
 * 校验流程模板版本合法性（纯函数，零 DOM/DB 依赖）。
 * - 节点流 (node_flow)：检查非空、编码/apiKey 唯一、边端点有效、禁自环、主 DAG 无环、阶段门退回目标合法。
 * - 状态流 (state_flow)：检查非空、编码/apiKey 唯一、边端点有效、禁自环、唯一 start、无 archive 警告、死胡同状态警告。
 */
export function validateTemplateVersion(
  version: TemplateVersion,
  flowMode: FlowMode,
): TemplateValidationResult {
  const errors: TemplateIssue[] = [];
  const warnings: TemplateIssue[] = [];

  const nodes = version.nodes;
  const edges = version.edges;
  const nodeById = new Map<string, NodeDef>(nodes.map((n) => [n.id, n]));

  if (nodes.length === 0) {
    errors.push({
      code: 'EMPTY_NODES',
      severity: 'error',
      message: flowMode === 'node_flow' ? '模板至少需要包含 1 个节点' : '状态流至少需要包含 1 个状态',
    });
  }

  // nodeCode / apiKey 版本内唯一
  const codeSeen = new Map<string, NodeDef>();
  const apiKeySeen = new Map<string, NodeDef>();
  for (const node of nodes) {
    const trimmedCode = node.nodeCode.trim();
    const prevCode = codeSeen.get(trimmedCode);
    if (prevCode) {
      errors.push({
        code: 'DUPLICATE_NODE_CODE',
        severity: 'error',
        message: `节点编码「${trimmedCode}」重复（${prevCode.name} 与 ${node.name}）`,
        nodeId: node.id,
        relatedNodeCodes: [trimmedCode],
      });
    } else {
      codeSeen.set(trimmedCode, node);
    }

    const trimmedKey = node.apiKey.trim();
    const prevKey = apiKeySeen.get(trimmedKey);
    if (prevKey) {
      errors.push({
        code: 'DUPLICATE_API_KEY',
        severity: 'error',
        message: `节点 API Key「${trimmedKey}」重复（${prevKey.name} 与 ${node.name}）`,
        nodeId: node.id,
        relatedNodeCodes: [prevKey.nodeCode, node.nodeCode],
      });
    } else {
      apiKeySeen.set(trimmedKey, node);
    }
  }

  // 边端点与自环校验
  for (const edge of edges) {
    const src = nodeById.get(edge.sourceNodeId);
    const dst = nodeById.get(edge.targetNodeId);
    if (!src || !dst) {
      errors.push({
        code: 'EDGE_NODE_NOT_FOUND',
        severity: 'error',
        message: `连线「${edge.id}」引用的${!src ? '起点' : '终点'}节点不存在`,
        edgeId: edge.id,
      });
      continue;
    }
    if (edge.sourceNodeId === edge.targetNodeId) {
      errors.push({
        code: 'EDGE_SELF_LOOP',
        severity: 'error',
        message: `节点「${src.nodeCode} ${src.name}」存在指向自身的自环连线`,
        nodeId: src.id,
        edgeId: edge.id,
        relatedNodeCodes: [src.nodeCode],
      });
    }
  }

  if (flowMode === 'node_flow') {
    // 主 DAG 有向无环校验（不包含阶段门 rejectRule.returnToNodeId）
    const cycleNodeIds = findDagCycle(nodes, edges);
    if (cycleNodeIds) {
      const cycleCodes = cycleNodeIds.map((id) => nodeById.get(id)?.nodeCode ?? id);
      errors.push({
        code: 'DAG_CYCLE',
        severity: 'error',
        message: `主流程图存在有向环：${cycleCodes.join(' → ')} → ${cycleCodes[0]}`,
        nodeId: cycleNodeIds[0],
        relatedNodeCodes: cycleCodes,
      });
    }

    // 阶段门退回规则校验
    for (const node of nodes) {
      if (node.nodeKind !== 'gate') continue;
      const rejectRule = node.gatePolicy?.rejectRule;
      if (!rejectRule || rejectRule.mode !== 'return_to_node') continue;
      const targetId = rejectRule.returnToNodeId;
      if (!targetId || !nodeById.has(targetId) || targetId === node.id) {
        errors.push({
          code: 'INVALID_GATE_RETURN_TARGET',
          severity: 'error',
          message: !targetId
            ? `阶段门「${node.nodeCode} ${node.name}」未选择有效的退回目标节点`
            : targetId === node.id
              ? `阶段门「${node.nodeCode} ${node.name}」的退回目标不能是自身`
              : `阶段门「${node.nodeCode} ${node.name}」指定的退回目标节点不存在`,
          nodeId: node.id,
          relatedNodeCodes: [node.nodeCode],
        });
      }
    }
  } else {
    // 状态流 (state_flow) 校验
    const startStates = nodes.filter((n) => n.nodeKind === 'start');
    if (startStates.length !== 1) {
      errors.push({
        code: 'FSM_START_COUNT_INVALID',
        severity: 'error',
        message:
          startStates.length === 0
            ? '状态流必须且只能有 1 个初始状态（start），当前为 0 个'
            : `状态流必须且只能有 1 个初始状态（start），当前为 ${startStates.length} 个（${startStates.map((s) => s.name).join('、')}）`,
        relatedNodeCodes: startStates.map((s) => s.nodeCode),
      });
    }

    const archiveStates = nodes.filter((n) => n.nodeKind === 'archive');
    if (archiveStates.length === 0) {
      warnings.push({
        code: 'FSM_NO_ARCHIVE',
        severity: 'warning',
        message: '当前状态流未设置归档/终止状态（archive），建议至少保留 1 个归档状态',
      });
    }

    const outgoingCount = new Map<string, number>();
    for (const n of nodes) outgoingCount.set(n.id, 0);
    for (const e of edges) {
      if (e.sourceNodeId === e.targetNodeId) continue;
      if (!nodeById.has(e.sourceNodeId) || !nodeById.has(e.targetNodeId)) continue;
      outgoingCount.set(e.sourceNodeId, (outgoingCount.get(e.sourceNodeId) ?? 0) + 1);
    }

    for (const node of nodes) {
      if (node.nodeKind === 'archive') continue;
      if ((outgoingCount.get(node.id) ?? 0) === 0) {
        warnings.push({
          code: 'FSM_DEAD_END_STATE',
          severity: 'warning',
          message: `死胡同状态：非归档状态「${node.nodeCode} ${node.name}」没有任何出边`,
          nodeId: node.id,
          relatedNodeCodes: [node.nodeCode],
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/** 乐观锁断言：期望版本与当前版本不一致时抛错防止并发覆盖 */
export function assertLockVersion(expected: number, actual: number): void {
  if (expected !== actual) {
    throw new Error(
      `版本并发冲突：当前草稿基于锁定版本 v${expected}，但最新已保存版本为 v${actual}，请刷新后重试`,
    );
  }
}

function deepClone<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

/** 生成不可变新版本快照：versionNo + 1、lockVersion + 1，并同步刷新节点/边的 versionId */
export function buildNextTemplateVersion(
  baseVersion: TemplateVersion,
  draft: TemplateVersion,
  changelog: string,
  nowIso: string,
): TemplateVersion {
  const nextVersionNo = baseVersion.versionNo + 1;
  const nextLockVersion = baseVersion.lockVersion + 1;
  const suffix = Math.random().toString(36).slice(2, 6);
  const nextId = `${baseVersion.templateId}_v${nextVersionNo}_${suffix}`;

  const clonedNodes = deepClone(draft.nodes).map((node) => ({
    ...node,
    versionId: nextId,
  }));
  const clonedEdges = deepClone(draft.edges).map((edge) => ({
    ...edge,
    versionId: nextId,
  }));

  return {
    id: nextId,
    templateId: baseVersion.templateId,
    versionNo: nextVersionNo,
    lockVersion: nextLockVersion,
    stages: deepClone(draft.stages),
    deliverables: deepClone(draft.deliverables),
    groups: deepClone(draft.groups),
    nodes: clonedNodes,
    edges: clonedEdges,
    statusRules: deepClone(draft.statusRules),
    disabledFieldKeys: deepClone(draft.disabledFieldKeys),
    changelog: changelog.trim() || `发布版本 v${nextVersionNo}`,
    publishedAt: nowIso,
  };
}

export interface CreateBlankTemplateParams {
  spaceId: string;
  typeId: string;
  name: string;
  description?: string;
  flowMode: FlowMode;
  nowIso: string;
  idSuffix?: string;
}

/** 新建空白流程模板工厂：生成合法初始 WorkflowTemplate + TemplateVersion */
export function createBlankTemplateAndVersion(params: CreateBlankTemplateParams): {
  template: WorkflowTemplate;
  version: TemplateVersion;
} {
  const suffix = params.idSuffix ?? `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const templateId = `tpl_${suffix}`;
  const versionId = `${templateId}_v1`;

  let stages: StageDef[] = [];
  let nodes: NodeDef[] = [];
  let edges: EdgeDef[] = [];

  if (params.flowMode === 'node_flow') {
    const stageId = `stg_${suffix}_1`;
    const execId = `nd_${suffix}_exec1`;
    const gateId = `nd_${suffix}_gate1`;
    stages = [
      {
        id: stageId,
        code: 'S1',
        name: '初始阶段',
        summary: '默认阶段',
        colorToken: '#1E3A5F',
        sortOrder: 0,
      },
    ];
    nodes = [
      {
        id: execId,
        versionId,
        nodeCode: 'N01',
        apiKey: `exec_${suffix}_01`,
        name: '执行节点',
        description: '默认执行节点',
        nodeKind: 'execution',
        stageId,
        isMilestone: false,
        nodeSpec: {
          inputs: [],
          action: '完成基础工作并提交产出',
          outputs: [],
          notes: '',
        },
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
      },
      {
        id: gateId,
        versionId,
        nodeCode: 'G01',
        apiKey: `gate_${suffix}_01`,
        name: '阶段门评审',
        description: '默认阶段门把关节点',
        nodeKind: 'gate',
        stageId,
        isMilestone: true,
        nodeSpec: {
          inputs: [],
          action: '核查产出物并作出放行或退回结论',
          outputs: [],
          notes: '',
        },
        gatePolicy: {
          reviewDeliverableIds: [],
          outputConclusionLabel: '评审签认结论',
          freezeReviewedFieldsOnPass: false,
          rejectRule: {
            mode: 'return_to_node',
            returnToNodeId: execId,
            blockedDownstreamNodeIds: [],
            rejectHint: '评审未通过，请退回修改后重新提交',
            lockAfterPass: true,
          },
        },
        assigneeRule: { roleIds: [], defaultUserIds: [] },
        completeMode: 'single_confirm',
        allowDelete: false,
        allowDeleteRoleIds: [],
        formFields: [],
        extraDependencyNodeIds: [],
        events: [],
        presetSubtasks: [],
        columnIndex: 1,
        rowIndex: 0,
        sortOrder: 1,
      },
    ];
    edges = [
      {
        id: `ed_${suffix}_1`,
        versionId,
        sourceNodeId: execId,
        targetNodeId: gateId,
        edgeKind: 'sequence',
        transitionFormFields: [],
        sortOrder: 0,
      },
    ];
  } else {
    const startId = `st_${suffix}_start`;
    const processId = `st_${suffix}_process`;
    const archiveId = `st_${suffix}_archive`;
    nodes = [
      {
        id: startId,
        versionId,
        nodeCode: 'ST01',
        apiKey: `state_${suffix}_start`,
        name: '待处理',
        description: '初始状态',
        nodeKind: 'start',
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
      },
      {
        id: processId,
        versionId,
        nodeCode: 'ST02',
        apiKey: `state_${suffix}_process`,
        name: '处理中',
        description: '进行中状态',
        nodeKind: 'process',
        isMilestone: false,
        assigneeRule: { roleIds: [], defaultUserIds: [] },
        completeMode: 'single_confirm',
        allowDelete: false,
        allowDeleteRoleIds: [],
        formFields: [],
        extraDependencyNodeIds: [],
        events: [],
        presetSubtasks: [],
        columnIndex: 1,
        rowIndex: 0,
        sortOrder: 1,
      },
      {
        id: archiveId,
        versionId,
        nodeCode: 'ST03',
        apiKey: `state_${suffix}_archive`,
        name: '已完成',
        description: '归档终止状态',
        nodeKind: 'archive',
        isMilestone: false,
        assigneeRule: { roleIds: [], defaultUserIds: [] },
        completeMode: 'single_confirm',
        allowDelete: false,
        allowDeleteRoleIds: [],
        formFields: [],
        extraDependencyNodeIds: [],
        events: [],
        presetSubtasks: [],
        columnIndex: 2,
        rowIndex: 0,
        sortOrder: 2,
      },
    ];
    edges = [
      {
        id: `tr_${suffix}_1`,
        versionId,
        sourceNodeId: startId,
        targetNodeId: processId,
        edgeKind: 'state_transition',
        label: '开始处理',
        transitionFormFields: [],
        sortOrder: 0,
      },
      {
        id: `tr_${suffix}_2`,
        versionId,
        sourceNodeId: processId,
        targetNodeId: archiveId,
        edgeKind: 'state_transition',
        label: '确认完成',
        transitionFormFields: [],
        sortOrder: 1,
      },
    ];
  }

  const version: TemplateVersion = {
    id: versionId,
    templateId,
    versionNo: 1,
    lockVersion: 1,
    stages,
    deliverables: [],
    groups: [],
    nodes,
    edges,
    statusRules: [],
    disabledFieldKeys: [],
    changelog: '初始版本',
    publishedAt: params.nowIso,
  };

  const template: WorkflowTemplate = {
    id: templateId,
    spaceId: params.spaceId,
    typeId: params.typeId,
    name: params.name.trim() || (params.flowMode === 'node_flow' ? '新建节点流模板' : '新建状态流模板'),
    description: params.description?.trim() ?? '',
    flowMode: params.flowMode,
    status: 'active',
    sortOrder: 0,
    latestVersionId: versionId,
    createdAt: params.nowIso,
    updatedAt: params.nowIso,
  };

  return { template, version };
}
