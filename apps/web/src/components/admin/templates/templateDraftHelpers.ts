import type {
  EdgeDef,
  NodeDef,
  NodeKind,
  TemplateVersion,
} from '@nodeflow/domain';

export function makeTempId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function nextNodeCode(nodes: readonly NodeDef[], prefix: string): string {
  let maxNum = 0;
  const re = new RegExp(`^${prefix}(\\d+)$`, 'i');
  for (const n of nodes) {
    const m = re.exec(n.nodeCode.trim());
    if (m && m[1]) {
      const val = Number.parseInt(m[1], 10);
      if (Number.isFinite(val) && val > maxNum) maxNum = val;
    }
  }
  return `${prefix}${String(maxNum + 1).padStart(2, '0')}`;
}

export function nextUniqueApiKey(nodes: readonly NodeDef[], base: string): string {
  const used = new Set(nodes.map((n) => n.apiKey));
  if (!used.has(base)) return base;
  let i = 2;
  while (used.has(`${base}_${i}`)) i += 1;
  return `${base}_${i}`;
}

export function createNewNode(
  version: TemplateVersion,
  kind: NodeKind,
  options?: { stageId?: string; groupId?: string; columnIndex?: number; rowIndex?: number; name?: string },
): NodeDef {
  const isGate = kind === 'gate';
  const isState = kind === 'start' || kind === 'process' || kind === 'archive';
  const prefix = isGate ? 'G' : isState ? 'ST' : 'N';
  const nodeCode = nextNodeCode(version.nodes, prefix);
  const id = makeTempId(isGate ? 'gate' : isState ? 'st' : 'nd');
  const apiKey = nextUniqueApiKey(version.nodes, `${prefix.toLowerCase()}_${nodeCode.toLowerCase()}`);

  const maxCol = version.nodes.reduce((m, n) => Math.max(m, n.columnIndex), -1);
  const col = options?.columnIndex ?? Math.max(0, maxCol + 1);
  const row = options?.rowIndex ?? 0;

  return {
    id,
    versionId: version.id,
    nodeCode,
    apiKey,
    name: options?.name ?? (isGate ? '新建阶段门' : isState ? '新建状态' : '新建执行节点'),
    description: '',
    nodeKind: kind,
    stageId: options?.stageId ?? version.stages[0]?.id,
    groupId: options?.groupId,
    isMilestone: isGate,
    nodeSpec: isState
      ? undefined
      : {
          inputs: [],
          action: isGate ? '评审关键交付物并作出放行或退回结论' : '执行节点任务并产出交付物',
          outputs: [],
          notes: '',
        },
    gatePolicy: isGate
      ? {
          reviewDeliverableIds: [],
          outputConclusionLabel: '评审签认结论',
          freezeReviewedFieldsOnPass: false,
          rejectRule: {
            mode: 'return_to_node',
            returnToNodeId: version.nodes.find((n) => n.nodeKind !== 'gate')?.id,
            blockedDownstreamNodeIds: [],
            rejectHint: '评审未通过，请退回修改后重新提交',
            lockAfterPass: true,
          },
        }
      : undefined,
    assigneeRule: { roleIds: [], defaultUserIds: [] },
    completeMode: 'single_confirm',
    allowDelete: false,
    allowDeleteRoleIds: [],
    formFields: [],
    extraDependencyNodeIds: [],
    events: [],
    presetSubtasks: [],
    columnIndex: col,
    rowIndex: row,
    sortOrder: version.nodes.length,
  };
}

/** 在选中节点后串行插入新节点：把选中节点原有出边接到新节点后面（无选中则追加到末尾） */
export function insertSerialNode(
  version: TemplateVersion,
  anchorNodeId: string | undefined,
  kind: 'execution' | 'gate',
): { nextVersion: TemplateVersion; createdNodeId: string } {
  const anchor = anchorNodeId ? version.nodes.find((n) => n.id === anchorNodeId) : undefined;
  if (!anchor) {
    const last = [...version.nodes].sort((a, b) => a.columnIndex - b.columnIndex).at(-1);
    const created = createNewNode(version, kind, {
      stageId: last?.stageId ?? version.stages[0]?.id,
      columnIndex: last ? last.columnIndex + 1 : 0,
      rowIndex: 0,
    });
    const newEdge: EdgeDef | undefined = last
      ? {
          id: makeTempId('ed'),
          versionId: version.id,
          sourceNodeId: last.id,
          targetNodeId: created.id,
          edgeKind: 'sequence',
          transitionFormFields: [],
          sortOrder: version.edges.length,
        }
      : undefined;
    return {
      createdNodeId: created.id,
      nextVersion: {
        ...version,
        nodes: [...version.nodes, created],
        edges: newEdge ? [...version.edges, newEdge] : version.edges,
      },
    };
  }

  const targetCol = anchor.columnIndex + 1;
  const shiftedNodes = version.nodes.map((n) =>
    n.columnIndex >= targetCol ? { ...n, columnIndex: n.columnIndex + 1 } : n,
  );
  const created = createNewNode(version, kind, {
    stageId: anchor.stageId,
    columnIndex: targetCol,
    rowIndex: anchor.rowIndex,
  });

  const outgoing = version.edges.filter((e) => e.sourceNodeId === anchor.id && e.edgeKind !== 'state_transition');
  const remainingEdges = version.edges.filter((e) => !(e.sourceNodeId === anchor.id && e.edgeKind !== 'state_transition'));
  const bridgeIn: EdgeDef = {
    id: makeTempId('ed'),
    versionId: version.id,
    sourceNodeId: anchor.id,
    targetNodeId: created.id,
    edgeKind: 'sequence',
    transitionFormFields: [],
    sortOrder: version.edges.length,
  };
  const redirected = outgoing.map((e) => ({
    ...e,
    sourceNodeId: created.id,
  }));

  return {
    createdNodeId: created.id,
    nextVersion: {
      ...version,
      nodes: [...shiftedNodes, created],
      edges: [...remainingEdges, bridgeIn, ...redirected],
    },
  };
}

/** 在指定连线 (from → to) 中间插入一个新执行节点：拆为 from → new → to */
export function insertNodeBetweenEdge(
  version: TemplateVersion,
  fromNodeId: string,
  toNodeId: string,
): { nextVersion: TemplateVersion; createdNodeId: string } {
  const src = version.nodes.find((n) => n.id === fromNodeId);
  const dst = version.nodes.find((n) => n.id === toNodeId);
  if (!src || !dst) {
    return insertSerialNode(version, fromNodeId, 'execution');
  }
  const targetCol = src.columnIndex + 1;
  const shouldShift = dst.columnIndex <= targetCol;
  const nextNodes = version.nodes.map((n) =>
    shouldShift && n.columnIndex >= targetCol ? { ...n, columnIndex: n.columnIndex + 1 } : n,
  );
  const created = createNewNode(version, 'execution', {
    stageId: src.stageId ?? dst.stageId,
    groupId: src.groupId && src.groupId === dst.groupId ? src.groupId : undefined,
    columnIndex: targetCol,
    rowIndex: Math.round((src.rowIndex + dst.rowIndex) / 2),
  });
  let replaced = false;
  const nextEdges: EdgeDef[] = [];
  for (const e of version.edges) {
    if (!replaced && e.sourceNodeId === fromNodeId && e.targetNodeId === toNodeId && e.edgeKind !== 'state_transition') {
      replaced = true;
      nextEdges.push(
        {
          id: makeTempId('ed'),
          versionId: version.id,
          sourceNodeId: fromNodeId,
          targetNodeId: created.id,
          edgeKind: 'sequence',
          transitionFormFields: [],
          sortOrder: e.sortOrder,
        },
        {
          ...e,
          sourceNodeId: created.id,
          targetNodeId: toNodeId,
          sortOrder: version.edges.length,
        },
      );
    } else {
      nextEdges.push(e);
    }
  }
  if (!replaced) {
    nextEdges.push(
      {
        id: makeTempId('ed'),
        versionId: version.id,
        sourceNodeId: fromNodeId,
        targetNodeId: created.id,
        edgeKind: 'sequence',
        transitionFormFields: [],
        sortOrder: version.edges.length,
      },
      {
        id: makeTempId('ed'),
        versionId: version.id,
        sourceNodeId: created.id,
        targetNodeId: toNodeId,
        edgeKind: 'sequence',
        transitionFormFields: [],
        sortOrder: version.edges.length + 1,
      },
    );
  }
  return {
    createdNodeId: created.id,
    nextVersion: {
      ...version,
      nodes: [...nextNodes, created],
      edges: nextEdges,
    },
  };
}

/** 在选中节点同列插入并行分支节点（复制其入边来源，便于立即形成并行分支） */
export function insertParallelBranchNode(
  version: TemplateVersion,
  anchorNodeId: string | undefined,
): { nextVersion: TemplateVersion; createdNodeId: string } {
  const anchor = anchorNodeId ? version.nodes.find((n) => n.id === anchorNodeId) : version.nodes[0];
  const targetCol = anchor?.columnIndex ?? 0;
  const sameCol = version.nodes.filter((n) => n.columnIndex === targetCol);
  const nextRow = sameCol.reduce((m, n) => Math.max(m, n.rowIndex), -1) + 1;

  const created = createNewNode(version, 'execution', {
    stageId: anchor?.stageId ?? version.stages[0]?.id,
    groupId: anchor?.groupId,
    columnIndex: targetCol,
    rowIndex: nextRow,
    name: '并行分支节点',
  });

  const newEdges: EdgeDef[] = [];
  if (anchor) {
    for (const e of version.edges) {
      if (e.targetNodeId === anchor.id && e.edgeKind !== 'state_transition') {
        newEdges.push({
          id: makeTempId('ed'),
          versionId: version.id,
          sourceNodeId: e.sourceNodeId,
          targetNodeId: created.id,
          edgeKind: 'sequence',
          transitionFormFields: [],
          sortOrder: version.edges.length + newEdges.length,
        });
      }
    }
    for (const e of version.edges) {
      if (e.sourceNodeId === anchor.id && e.edgeKind !== 'state_transition') {
        newEdges.push({
          id: makeTempId('ed'),
          versionId: version.id,
          sourceNodeId: created.id,
          targetNodeId: e.targetNodeId,
          edgeKind: 'sequence',
          transitionFormFields: [],
          sortOrder: version.edges.length + newEdges.length,
        });
      }
    }
  }

  return {
    createdNodeId: created.id,
    nextVersion: {
      ...version,
      nodes: [...version.nodes, created],
      edges: [...version.edges, ...newEdges],
    },
  };
}

/** 删除节点并清理所有关联边、交付物 producerNodeId 引用与阶段门退回引用 */
export function removeNodeFromVersion(version: TemplateVersion, nodeId: string): TemplateVersion {
  const nodes = version.nodes
    .filter((n) => n.id !== nodeId)
    .map((n) => {
      if (n.gatePolicy?.rejectRule.returnToNodeId === nodeId) {
        return {
          ...n,
          gatePolicy: {
            ...n.gatePolicy,
            rejectRule: {
              ...n.gatePolicy.rejectRule,
              returnToNodeId: undefined,
            },
          },
        };
      }
      return n;
    });

  const edges = version.edges.filter((e) => e.sourceNodeId !== nodeId && e.targetNodeId !== nodeId);
  const deliverables = version.deliverables.map((d) =>
    d.producerNodeId === nodeId ? { ...d, producerNodeId: undefined } : d,
  );

  return {
    ...version,
    nodes,
    edges,
    deliverables,
  };
}

export function cloneVersion<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * 自动规整节点 DAG 布局：按拓扑深度分配 columnIndex，同列按原顺序分配 rowIndex。
 * 忽略 state_transition 边与可能存在的环。
 */
export function autoAlignNodeFlowVersion(version: TemplateVersion): TemplateVersion {
  const nodes = version.nodes;
  if (nodes.length === 0) return version;

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const n of nodes) {
    inDegree.set(n.id, 0);
    adj.set(n.id, []);
  }

  for (const e of version.edges) {
    if (e.edgeKind === 'state_transition') continue;
    if (!nodeById.has(e.sourceNodeId) || !nodeById.has(e.targetNodeId)) continue;
    if (e.sourceNodeId === e.targetNodeId) continue;
    adj.get(e.sourceNodeId)!.push(e.targetNodeId);
    inDegree.set(e.targetNodeId, (inDegree.get(e.targetNodeId) ?? 0) + 1);
  }

  const depth = new Map<string, number>();
  const queue: string[] = [];
  for (const n of nodes) {
    if ((inDegree.get(n.id) ?? 0) === 0) {
      depth.set(n.id, 0);
      queue.push(n.id);
    }
  }

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++]!;
    const curDepth = depth.get(cur) ?? 0;
    for (const nxt of adj.get(cur) ?? []) {
      const nextDepth = Math.max(depth.get(nxt) ?? 0, curDepth + 1);
      depth.set(nxt, nextDepth);
      const deg = (inDegree.get(nxt) ?? 1) - 1;
      inDegree.set(nxt, deg);
      if (deg === 0) queue.push(nxt);
    }
  }

  // 若存在环导致未访问节点，保留其相对列顺序
  for (const n of nodes) {
    if (!depth.has(n.id)) {
      depth.set(n.id, Math.max(0, n.columnIndex));
    }
  }

  // 按列分组并排序分配 rowIndex
  const cols = new Map<number, NodeDef[]>();
  for (const n of nodes) {
    const col = depth.get(n.id) ?? 0;
    if (!cols.has(col)) cols.set(col, []);
    cols.get(col)!.push(n);
  }

  const updates = new Map<string, { columnIndex: number; rowIndex: number }>();
  const sortedColKeys = [...cols.keys()].sort((a, b) => a - b);
  sortedColKeys.forEach((origCol, compactCol) => {
    const group = cols.get(origCol)!;
    group.sort((a, b) => a.rowIndex - b.rowIndex || a.sortOrder - b.sortOrder);
    group.forEach((n, rowIdx) => {
      updates.set(n.id, { columnIndex: compactCol, rowIndex: rowIdx });
    });
  });

  return {
    ...version,
    nodes: nodes.map((n) => {
      const pos = updates.get(n.id);
      return pos ? { ...n, columnIndex: pos.columnIndex, rowIndex: pos.rowIndex } : n;
    }),
  };
}
