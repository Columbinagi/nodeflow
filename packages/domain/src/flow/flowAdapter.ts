/**
 * flowAdapter.ts — 将 NodeFlow 领域对象（TemplateVersion + 可选 WorkItemInstance）转换为 flowkitLayout 的声明式 FlowSpec。
 *
 * 职责边界：
 * - 自动计算 1 基列号 `layer`（若所有边的源/目标 columnIndex 严格递增则优先尊重模板 columnIndex，否则按最长路径拓扑分层保证 layer(to) > layer(frm)）。
 * - 仅将 `NodeGroupDef` 中 `kind === 'parallel'` 的并行组转换为 `par` 虚线框（StageDef 绝不转换为画布容器框）。
 * - 保留每个节点对应的运行时状态元数据（`nodeRuntimeByKey`），供画布视图叠加 NodeFlow 运行态语义色圆点/角标。
 */

import type {
  EdgeDef,
  NodeDef,
  TemplateVersion,
} from '../types/workflow.js';
import type {
  NodeInstance,
  WorkItemInstance,
} from '../types/instance.js';
import {
  type FlowEdge,
  type FlowNode,
  type FlowNodeKind,
  type FlowSpec,
  type FrameSpec,
} from './flowkitLayout.js';

/** L32 飞书式统一等宽节点（px）：与原长档一致，避免窄节点文字截断 */
export const UNIFORM_NODE_WIDTH = 198;

export interface NodeRuntimeMeta {
  nodeDef: NodeDef;
  nodeInstance?: NodeInstance;
  stageCode?: string;
  stageName?: string;
  stageColor?: string;
  searchText: string;
}

export interface AdaptedFlowResult {
  spec: FlowSpec;
  runtimeByKey: Record<string, NodeRuntimeMeta>;
}

/** 判断边是否属于画布拓扑流转边 */
function isFlowEdge(e: EdgeDef): boolean {
  return e.edgeKind === 'sequence' || e.edgeKind === 'conditional' || e.edgeKind === 'dependency';
}

/** 计算节点 1 基拓扑列号，确保所有有效边满足 layer(to) > layer(frm) 且无空列 */
function computeLayers(nodes: readonly NodeDef[], edges: readonly EdgeDef[]): Map<string, number> {
  const byId = new Map<string, NodeDef>();
  for (const n of nodes) byId.set(n.id, n);

  const flowEdges = edges.filter(
    (e) => isFlowEdge(e) && byId.has(e.sourceNodeId) && byId.has(e.targetNodeId) && e.sourceNodeId !== e.targetNodeId,
  );

  // 检查模板自带的 columnIndex 是否已经严格满足所有边递增且无空列
  const hasExplicitCols = nodes.some((n) => n.columnIndex > 0);
  if (hasExplicitCols) {
    const rawCol = new Map<string, number>();
    for (const n of nodes) rawCol.set(n.id, n.columnIndex);
    const validOrder = flowEdges.every((e) => rawCol.get(e.targetNodeId)! > rawCol.get(e.sourceNodeId)!);
    if (validOrder) {
      const sortedUnique = [...new Set(rawCol.values())].sort((a, b) => a - b);
      const remap = new Map<number, number>();
      sortedUnique.forEach((v, idx) => remap.set(v, idx + 1));
      const out = new Map<string, number>();
      for (const n of nodes) out.set(n.id, remap.get(rawCol.get(n.id)!)!);
      return out;
    }
  }

  // 回退：基于 Kahn 拓扑排序的最长路径分层
  const indeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const n of nodes) {
    indeg.set(n.id, 0);
    adj.set(n.id, []);
  }
  for (const e of flowEdges) {
    adj.get(e.sourceNodeId)!.push(e.targetNodeId);
    indeg.set(e.targetNodeId, (indeg.get(e.targetNodeId) ?? 0) + 1);
  }

  const level = new Map<string, number>();
  const queue: string[] = [];
  for (const n of nodes) {
    if ((indeg.get(n.id) ?? 0) === 0) {
      level.set(n.id, 0);
      queue.push(n.id);
    }
  }

  const processed = new Set<string>();
  while (queue.length > 0) {
    const u = queue.shift()!;
    processed.add(u);
    const lu = level.get(u) ?? 0;
    for (const v of adj.get(u) ?? []) {
      const lv = level.get(v) ?? 0;
      if (lu + 1 > lv) level.set(v, lu + 1);
      const nextIn = (indeg.get(v) ?? 1) - 1;
      indeg.set(v, nextIn);
      if (nextIn === 0) queue.push(v);
    }
  }

  // 若存在环，补齐未处理节点
  for (const n of nodes) {
    if (!level.has(n.id)) {
      level.set(n.id, n.columnIndex || 0);
    }
  }

  const sortedUnique = [...new Set(level.values())].sort((a, b) => a - b);
  const remap = new Map<number, number>();
  sortedUnique.forEach((v, idx) => remap.set(v, idx + 1));

  const out = new Map<string, number>();
  for (const n of nodes) out.set(n.id, remap.get(level.get(n.id)!)!);
  return out;
}

function toFlowNodeKind(node: NodeDef): FlowNodeKind {
  if (node.nodeKind === 'gate' || node.nodeKind === 'milestone') return 'gate';
  return 'exec';
}

export function buildFlowSpecFromTemplate(
  templateVersion: TemplateVersion,
  instance?: WorkItemInstance,
  specName?: string,
): AdaptedFlowResult {
  const allNodes = templateVersion.nodes;
  const stageById = new Map(templateVersion.stages.map((s) => [s.id, s]));
  const niByDefId = new Map<string, NodeInstance>();
  if (instance) {
    for (const ni of instance.nodeInstances) {
      niByDefId.set(ni.nodeDefId, ni);
    }
  }

  // L31 运行态自动隐藏非激活节点（inactive_by_condition / deleted_by_user），编辑态保留全部节点
  const isRuntime = Boolean(instance);
  const activeIdSet = new Set<string>();
  const nodes: NodeDef[] = [];
  for (const n of allNodes) {
    if (isRuntime) {
      const ni = niByDefId.get(n.id);
      if (ni && ni.activationState !== 'active') continue;
    }
    activeIdSet.add(n.id);
    nodes.push(n);
  }

  // 构建待计算的流转边：运行态通过 BFS 传递穿透隐藏/裁剪节点并桥接收拢连线
  let effectiveEdges: EdgeDef[];
  if (isRuntime && nodes.length < allNodes.length) {
    const rawAdj = new Map<string, string[]>();
    for (const e of templateVersion.edges) {
      if (!isFlowEdge(e)) continue;
      if (e.sourceNodeId === e.targetNodeId) continue;
      const list = rawAdj.get(e.sourceNodeId) ?? [];
      if (!list.includes(e.targetNodeId)) list.push(e.targetNodeId);
      rawAdj.set(e.sourceNodeId, list);
    }

    const bridged: EdgeDef[] = [];
    const seenPair = new Set<string>();
    for (const u of nodes) {
      const visited = new Set<string>([u.id]);
      const queue = [...(rawAdj.get(u.id) ?? [])];
      while (queue.length > 0) {
        const v = queue.shift()!;
        if (visited.has(v)) continue;
        visited.add(v);
        if (activeIdSet.has(v)) {
          if (v !== u.id) {
            const pk = `${u.id}\0${v}`;
            if (!seenPair.has(pk)) {
              seenPair.add(pk);
              bridged.push({
                id: `bridge_${u.id}_${v}`,
                versionId: templateVersion.id,
                edgeKind: 'sequence',
                sourceNodeId: u.id,
                targetNodeId: v,
                label: '',
                transitionFormFields: [],
                sortOrder: 0,
              });
            }
          }
        } else {
          for (const next of rawAdj.get(v) ?? []) {
            if (!visited.has(next)) queue.push(next);
          }
        }
      }
    }
    effectiveEdges = bridged;
  } else {
    effectiveEdges = templateVersion.edges.filter(
      (e) => isFlowEdge(e) && activeIdSet.has(e.sourceNodeId) && activeIdSet.has(e.targetNodeId),
    );
  }

  const layerMap = computeLayers(nodes, effectiveEdges);

  // 同列节点严格按 rowIndex → sortOrder → nodeCode 排序，保证列内顺序锁定
  const orderedNodes = [...nodes].sort((a, b) => {
    const la = layerMap.get(a.id) ?? 1;
    const lb = layerMap.get(b.id) ?? 1;
    if (la !== lb) return la - lb;
    if (a.rowIndex !== b.rowIndex) return a.rowIndex - b.rowIndex;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.nodeCode.localeCompare(b.nodeCode);
  });

  const flowNodes: FlowNode[] = [];
  const runtimeByKey: Record<string, NodeRuntimeMeta> = {};

  for (const n of orderedNodes) {
    const layer = layerMap.get(n.id) ?? 1;
    const kind = toFlowNodeKind(n);
    const chip = n.nodeCode;
    const stage = n.stageId ? stageById.get(n.stageId) : undefined;
    const ni = niByDefId.get(n.id);

    flowNodes.push({
      key: n.id,
      kind,
      chip,
      name: n.name,
      layer,
      width: UNIFORM_NODE_WIDTH,
      grp: n.groupId ?? '',
    });

    const searchParts = [
      n.nodeCode,
      n.name,
      n.description,
      n.nodeSpec?.action ?? '',
      n.nodeSpec?.platformTag ?? '',
      n.nodeSpec?.roleSummary ?? '',
      stage?.code ?? '',
      stage?.name ?? '',
      ...(n.nodeSpec?.inputs.map((i) => i.label) ?? []),
      ...(n.nodeSpec?.outputs.map((o) => o.label) ?? []),
    ];
    runtimeByKey[n.id] = {
      nodeDef: n,
      nodeInstance: ni,
      stageCode: stage?.code,
      stageName: stage?.name,
      stageColor: stage?.colorToken,
      searchText: searchParts.join(' ').toLowerCase(),
    };
  }

  const seenEdge = new Set<string>();
  const flowEdges: FlowEdge[] = [];
  for (const e of effectiveEdges) {
    if (!isFlowEdge(e)) continue;
    const sl = layerMap.get(e.sourceNodeId);
    const tl = layerMap.get(e.targetNodeId);
    if (sl == null || tl == null || tl <= sl) continue;
    const pk = `${e.sourceNodeId}\0${e.targetNodeId}`;
    if (seenEdge.has(pk)) continue;
    seenEdge.add(pk);
    flowEdges.push({ frm: e.sourceNodeId, to: e.targetNodeId });
  }

  // 仅将 parallel 组转化为 par 虚线框（不将 Stage 转为画布容器框）
  const frames: FrameSpec[] = [];
  for (const grp of templateVersion.groups) {
    if (grp.kind !== 'parallel') continue;
    const members = orderedNodes.filter((n) => n.groupId === grp.id);
    if (!members.length) continue;
    const cols = members.map((m) => (layerMap.get(m.id) ?? 1) - 1);
    const first = Math.min(...cols);
    const last = Math.max(...cols);
    frames.push({
      kind: 'par',
      first,
      last,
      code: grp.id,
      title: grp.title,
      sub: grp.description ?? '',
      cls: 'par',
    });
  }

  const spec: FlowSpec = {
    name: specName ?? instance?.code ?? templateVersion.id,
    title: instance ? `${instance.code} ${instance.title}` : templateVersion.id,
    nodes: flowNodes,
    edges: flowEdges,
    frames,
  };

  return { spec, runtimeByKey };
}
