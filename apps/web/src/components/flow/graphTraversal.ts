/**
 * graphTraversal.ts — 移植自 template.html L491–L515（adjOf / bfsNext）与 L931–L1035（四档高亮分级类名 + SVG 末尾重排）
 *
 * 铁律注释：
 * - [铁律2] 入口箭头唯一且随高亮入线点亮：hlInIds 只收录高亮边（.is-hl / .is-hl2）的 target（data-to）。
 * - [铁律3] 高亮线置顶：sortedEdges 严格按「未高亮 → 间接 .is-hl2 → 直接 .is-hl」顺序排在 SVG 末尾；
 *           并行组虚线框同步联动 activeGrpIds（.is-nb）。
 */

import type { EdgeDef, NodeDef, SceneEdge, SceneNode } from '@nodeflow/domain';

export type HighlightScope = 'adjacent' | 'both' | 'upstream' | 'downstream';

export interface HighlightSet {
  nodeIds: Set<string>;
  edgeIds: Set<string>;
}

export interface NodeRelations {
  predecessors: NodeDef[];
  successors: NodeDef[];
  siblings: NodeDef[];
}

export interface AdjacencyMap {
  up: Record<string, string[]>;
  down: Record<string, string[]>;
}

export interface HighlightState {
  hasSelection: boolean;
  selectedId: string | null;
  nbIds: Set<string>;
  relIds: Set<string>;
  hlInIds: Set<string>;
  activeGrpIds: Set<string>;
  directEdgeKeys: Set<string>;
  indirectEdgeKeys: Set<string>;
  /** 严格按 normal → indirect (.is-hl2) → direct (.is-hl) 排序，确保高亮线渲染在 SVG 最顶层 */
  sortedEdges: Array<{
    edge: SceneEdge;
    key: string;
    tier: 'normal' | 'indirect' | 'direct';
  }>;
}

export function edgeKey(frm: string, to: string): string {
  return `${frm}->${to}`;
}

/** 移植 template.html adjOf */
export function adjOf(edges: readonly Pick<SceneEdge, 'frm' | 'to'>[]): AdjacencyMap {
  const up: Record<string, string[]> = {};
  const down: Record<string, string[]> = {};
  for (const e of edges) {
    (down[e.frm] ??= []).push(e.to);
    (up[e.to] ??= []).push(e.frm);
  }
  return { up, down };
}

/** 移植 template.html bfsNext */
export function bfsNext(startKey: string, nextMap: Record<string, string[]>): Set<string> {
  const seen = new Set<string>([startKey]);
  const q: string[] = [startKey];
  while (q.length > 0) {
    const cur = q.shift()!;
    const nx = nextMap[cur] ?? [];
    for (let i = 0; i < nx.length; i++) {
      const target = nx[i]!;
      if (!seen.has(target)) {
        seen.add(target);
        q.push(target);
      }
    }
  }
  seen.delete(startKey);
  return seen;
}

/**
 * 移植 template.html applyHighlight + raiseHighlightedEdges（纯函数声明式版本）
 */
export function computeHighlightState(
  selectedId: string | undefined | null,
  nodes: readonly Pick<SceneNode, 'key' | 'grp'>[],
  edges: readonly SceneEdge[],
  scope: HighlightScope,
): HighlightState {
  if (!selectedId) {
    return {
      hasSelection: false,
      selectedId: null,
      nbIds: new Set(),
      relIds: new Set(),
      hlInIds: new Set(),
      activeGrpIds: new Set(),
      directEdgeKeys: new Set(),
      indirectEdgeKeys: new Set(),
      sortedEdges: edges.map((edge) => ({
        edge,
        key: edgeKey(edge.frm, edge.to),
        tier: 'normal' as const,
      })),
    };
  }

  const adj = adjOf(edges);
  const up1 = adj.up[selectedId] ?? [];
  const down1 = adj.down[selectedId] ?? [];

  const nbIds = new Set<string>([selectedId]);
  const relIds = new Set<string>();

  if (scope === 'upstream') {
    const uAll = bfsNext(selectedId, adj.up);
    for (const k of up1) nbIds.add(k);
    for (const k of uAll) if (!nbIds.has(k)) relIds.add(k);
  } else if (scope === 'downstream') {
    const dAll = bfsNext(selectedId, adj.down);
    for (const k of down1) nbIds.add(k);
    for (const k of dAll) if (!nbIds.has(k)) relIds.add(k);
  } else if (scope === 'both') {
    const uAll = bfsNext(selectedId, adj.up);
    const dAll = bfsNext(selectedId, adj.down);
    for (const k of up1) nbIds.add(k);
    for (const k of down1) nbIds.add(k);
    for (const k of uAll) if (!nbIds.has(k)) relIds.add(k);
    for (const k of dAll) if (!nbIds.has(k)) relIds.add(k);
  } else {
    // adjacent
    for (const k of up1) nbIds.add(k);
    for (const k of down1) nbIds.add(k);
  }

  const upNodes = scope === 'upstream' || scope === 'both' ? bfsNext(selectedId, adj.up) : null;
  if (upNodes) upNodes.add(selectedId);
  const downNodes = scope === 'downstream' || scope === 'both' ? bfsNext(selectedId, adj.down) : null;
  if (downNodes) downNodes.add(selectedId);

  const directEdgeKeys = new Set<string>();
  const indirectEdgeKeys = new Set<string>();
  const hlInIds = new Set<string>();

  const normalList: HighlightState['sortedEdges'] = [];
  const indirectList: HighlightState['sortedEdges'] = [];
  const directList: HighlightState['sortedEdges'] = [];

  for (const edge of edges) {
    const key = edgeKey(edge.frm, edge.to);
    const isDirect = edge.frm === selectedId || edge.to === selectedId;
    let relevant = false;
    if (scope === 'adjacent') {
      relevant = isDirect;
    } else if (scope === 'upstream') {
      relevant = Boolean(upNodes && upNodes.has(edge.frm) && upNodes.has(edge.to));
    } else if (scope === 'downstream') {
      relevant = Boolean(downNodes && downNodes.has(edge.frm) && downNodes.has(edge.to));
    } else {
      relevant = Boolean(
        (upNodes && upNodes.has(edge.frm) && upNodes.has(edge.to)) ||
          (downNodes && downNodes.has(edge.frm) && downNodes.has(edge.to)),
      );
    }

    if (!relevant) {
      normalList.push({ edge, key, tier: 'normal' });
    } else if (isDirect) {
      directEdgeKeys.add(key);
      hlInIds.add(edge.to);
      directList.push({ edge, key, tier: 'direct' });
    } else {
      indirectEdgeKeys.add(key);
      hlInIds.add(edge.to);
      indirectList.push({ edge, key, tier: 'indirect' });
    }
  }

  const activeGrpIds = new Set<string>();
  for (const n of nodes) {
    if ((n.key === selectedId || nbIds.has(n.key)) && n.grp) {
      activeGrpIds.add(n.grp);
    }
  }

  return {
    hasSelection: true,
    selectedId,
    nbIds,
    relIds,
    hlInIds,
    activeGrpIds,
    directEdgeKeys,
    indirectEdgeKeys,
    // 顺序不可颠倒：未高亮 → 间接 (.is-hl2) → 直接 (.is-hl)
    sortedEdges: [...normalList, ...indirectList, ...directList],
  };
}

/** 过滤有效流程边（供 NodeJobDrawer / StageCardListView 兼容复用） */
function isFlowEdge(edge: EdgeDef): boolean {
  return (
    edge.edgeKind === 'sequence' ||
    edge.edgeKind === 'conditional' ||
    edge.edgeKind === 'dependency'
  );
}

/** 兼容既有 NodeJobDrawer 的简化集合接口 */
export function computeHighlightSet(
  nodeId: string,
  edges: EdgeDef[],
  scope: HighlightScope,
): HighlightSet {
  const flowEdges = edges
    .filter(isFlowEdge)
    .map((e) => ({ frm: e.sourceNodeId, to: e.targetNodeId, d: '' }));
  const idByPair = new Map<string, string>();
  for (const e of edges) {
    if (isFlowEdge(e)) idByPair.set(edgeKey(e.sourceNodeId, e.targetNodeId), e.id);
  }
  const st = computeHighlightState(nodeId, [], flowEdges, scope);
  const nodeIds = new Set<string>([nodeId, ...st.nbIds, ...st.relIds]);
  const edgeIds = new Set<string>();
  for (const k of st.directEdgeKeys) {
    const id = idByPair.get(k);
    if (id) edgeIds.add(id);
  }
  for (const k of st.indirectEdgeKeys) {
    const id = idByPair.get(k);
    if (id) edgeIds.add(id);
  }
  return { nodeIds, edgeIds };
}

/** 纯函数图关系查询：返回直接上游（前驱）、直接下游（后继）、同组兄弟节点 */
export function getNodeRelations(
  nodeId: string,
  nodes: NodeDef[],
  edges: EdgeDef[],
): NodeRelations {
  const byId = new Map<string, NodeDef>();
  for (const n of nodes) byId.set(n.id, n);

  const flowEdges = edges.filter(isFlowEdge);
  const predIds = new Set<string>();
  const succIds = new Set<string>();

  for (const edge of flowEdges) {
    if (edge.targetNodeId === nodeId && byId.has(edge.sourceNodeId)) {
      predIds.add(edge.sourceNodeId);
    }
    if (edge.sourceNodeId === nodeId && byId.has(edge.targetNodeId)) {
      succIds.add(edge.targetNodeId);
    }
  }

  const current = byId.get(nodeId);
  if (current?.extraDependencyNodeIds?.length) {
    for (const extraId of current.extraDependencyNodeIds) {
      if (byId.has(extraId)) predIds.add(extraId);
    }
  }
  for (const n of nodes) {
    if (n.extraDependencyNodeIds?.includes(nodeId)) {
      succIds.add(n.id);
    }
  }

  const byOrder = (a: NodeDef, b: NodeDef) =>
    a.sortOrder - b.sortOrder ||
    a.columnIndex - b.columnIndex ||
    a.nodeCode.localeCompare(b.nodeCode);

  const predecessors = [...predIds].map((id) => byId.get(id)!).sort(byOrder);
  const successors = [...succIds].map((id) => byId.get(id)!).sort(byOrder);
  const siblings = current?.groupId
    ? nodes
        .filter((n) => n.id !== nodeId && n.groupId === current.groupId)
        .sort(byOrder)
    : [];

  return { predecessors, successors, siblings };
}
