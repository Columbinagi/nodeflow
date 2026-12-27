import { describe, expect, it } from 'vitest';
import {
  assignCenterY,
  buildEdgePath,
  clearCrossLayerCorridors,
  computeGlobalRun,
  detectEdgeConflicts,
  DST_STRAIGHT,
  FAN_RUN,
  HGAP,
  NODE_H,
  OUT_STRAIGHT,
  PORT_GAP,
  repairEdgeRuns,
  SMOOTH_N,
  ssCubicSegs,
  STEP_Y,
  VGAP,
  type RoutingEdgeInput,
  type RoutingRect,
} from '../flow/edgeRouting.js';
import { createDefaultSeed } from '../seed/defaultSeed.js';

function layoutAndRouteTopology(
  colsNodes: string[][],
  edgesRaw: Array<[string, string]>,
  nodeWidthMap?: Record<string, number>,
  cardH = NODE_H,
  stepY = STEP_Y,
  hgap = HGAP,
) {
  const preds: Record<string, string[]> = {};
  const colIndexOf = new Map<string, number>();
  colsNodes.forEach((col, ci) => {
    for (const k of col) {
      preds[k] = [];
      colIndexOf.set(k, ci);
    }
  });
  for (const [f, t] of edgesRaw) {
    const fc = colIndexOf.get(f);
    const tc = colIndexOf.get(t);
    if (fc !== undefined && tc !== undefined && fc < tc) {
      preds[t]!.push(f);
    }
  }

  const rawCenterY = assignCenterY(colsNodes, preds, stepY);
  const crossEdges = edgesRaw.map(([from, to]) => ({ from, to }));
  const centerY = clearCrossLayerCorridors(colsNodes, crossEdges, rawCenterY, cardH, stepY);
  const PAD = 20;
  const GPAD = 11;
  const rects: RoutingRect[] = [];
  const rectByKey = new Map<string, RoutingRect>();
  const colLefts: number[] = [];

  let cursorX = PAD;
  for (let ci = 0; ci < colsNodes.length; ci++) {
    const col = colsNodes[ci]!;
    const widths = col.map((k) => nodeWidthMap?.[k] ?? 150);
    const maxW = Math.max(...widths, 120);
    let colMinX = Infinity;
    col.forEach((k, idx) => {
      const w = widths[idx]!;
      const x = cursorX + GPAD + Math.floor((maxW - w) / 2);
      const y = Math.round(centerY[k]!) - Math.floor(cardH / 2);
      const r: RoutingRect = { key: k, x, y, width: w, height: cardH };
      rects.push(r);
      rectByKey.set(k, r);
      if (x < colMinX) colMinX = x;
    });
    colLefts.push(colMinX);
    cursorX += maxW + GPAD * 2 + hgap;
  }

  const edgeInputs: RoutingEdgeInput[] = [];
  for (const [f, t] of edgesRaw) {
    const a = rectByKey.get(f);
    const b = rectByKey.get(t);
    const targetCol = colIndexOf.get(t);
    if (!a || !b || targetCol === undefined) continue;
    edgeInputs.push({
      id: `${f}->${t}`,
      from: f,
      to: t,
      sx: a.x + a.width,
      sy: a.y + cardH / 2,
      ex: b.x - PORT_GAP,
      ey: b.y + cardH / 2,
      anchorX: colLefts[targetCol]! - PORT_GAP,
    });
  }

  const result = repairEdgeRuns(edgeInputs, rects, 3);
  return { centerY, rects, rectByKey, colLefts, edgeInputs, ...result };
}

function assertPathCommandsValid(d: string, isHorizontal: boolean) {
  // 只允许 M / H / C 命令，禁止 V / L / Q / S / Z
  expect(d).toMatch(/^[MHC0-9.\s-]+$/);
  expect(d).not.toMatch(/[VLQSZvlqsz]/);
  const cCount = (d.match(/C/g) ?? []).length;
  expect(cCount).toBe(isHorizontal ? 0 : SMOOTH_N);
}

describe('edgeRouting 纯函数几何规格', () => {
  it('ssCubicSegs 输出精确 6 段 Hermite 三次贝塞尔且两端切线水平', () => {
    const segs = ssCubicSegs(100, 50, 161, 138);
    expect(segs).toHaveLength(SMOOTH_N);
    // 起点导数 dSmoother(0) === 0 => c1.y === p0.y
    expect(segs[0]![1][1]).toBeCloseTo(50, 6);
    // 终点导数 dSmoother(1) === 0 => c2.y === p3.y
    expect(segs[SMOOTH_N - 1]![2][1]).toBeCloseTo(138, 6);
  });

  it('buildEdgePath 仅含 M/H/C、非水平边 6 段 C、同目标列 x2 相等、镜像对称分支倾角相等', () => {
    const sx = 100;
    const ex = 220;
    const anchorX = 220;
    const globalRun = computeGlobalRun([
      { sx, sy: 100, ex, ey: 100 - STEP_Y * 2, anchorX },
      { sx, sy: 100, ex, ey: 100 - STEP_Y, anchorX },
      { sx, sy: 100, ex, ey: 100, anchorX },
      { sx, sy: 100, ex, ey: 100 + STEP_Y, anchorX },
      { sx, sy: 100, ex, ey: 100 + STEP_Y * 2, anchorX },
    ]);
    expect(globalRun).toBeGreaterThanOrEqual(0.8 * FAN_RUN - 1e-6);
    expect(globalRun).toBeLessThanOrEqual(FAN_RUN + 1e-6);

    const targets = [-2, -1, 0, 1, 2].map((k) => 100 + k * STEP_Y);
    const built = targets.map((ey) => buildEdgePath(sx, 100, ex, ey, anchorX, globalRun));

    const nonHoriz = built.filter((_, idx) => targets[idx] !== 100);
    for (let i = 0; i < built.length; i++) {
      const isHoriz = targets[i] === 100;
      assertPathCommandsValid(built[i]!.d, isHoriz);
    }

    // 所有汇入同一目标列的非水平边 x2 严格相等
    const expectedX2 = anchorX - DST_STRAIGHT;
    for (const b of nonHoriz) {
      expect(b.x2).toBeCloseTo(expectedX2, 6);
      expect(b.x1).toBeGreaterThanOrEqual(sx - 1e-6);
      // 空间充足时第一段 H 满足 x1 - sx >= OUT_STRAIGHT - 1e-6
      if (anchorX - DST_STRAIGHT - sx >= OUT_STRAIGHT + 8) {
        expect(b.x1 - sx).toBeGreaterThanOrEqual(OUT_STRAIGHT - 1e-6);
      }
    }

    // 镜像对称分支平均倾角 atan(|dy| / run) 相等
    const angle = (dy: number, run: number) => Math.atan(Math.abs(dy) / run);
    expect(angle(-STEP_Y * 2, nonHoriz[0]!.run)).toBeCloseTo(
      angle(STEP_Y * 2, nonHoriz[3]!.run),
      9,
    );
    expect(angle(-STEP_Y, nonHoriz[1]!.run)).toBeCloseTo(
      angle(STEP_Y, nonHoriz[2]!.run),
      9,
    );
  });

  it('21 节点技术工作流主链：0 穿节点 / 0 非共端交叉 / 0 共端交叉且顺序与行距合规', () => {
    const seed = createDefaultSeed();
    const tv = seed.templateVersions.find((v) => v.nodes.length === 21);
    expect(tv).toBeDefined();

    // 按 columnIndex 分组，保持 sortOrder 原顺序
    const colMap = new Map<number, string[]>();
    const sortedNodes = [...tv!.nodes].sort(
      (a, b) => a.columnIndex - b.columnIndex || a.sortOrder - b.sortOrder,
    );
    for (const n of sortedNodes) {
      const list = colMap.get(n.columnIndex) ?? [];
      list.push(n.id);
      colMap.set(n.columnIndex, list);
    }
    const colsNodes = [...colMap.keys()].sort((a, b) => a - b).map((k) => colMap.get(k)!);
    const edgesRaw: Array<[string, string]> = tv!.edges
      .filter((e) => e.edgeKind === 'sequence' || e.edgeKind === 'conditional' || e.edgeKind === 'dependency')
      .map((e) => [e.sourceNodeId, e.targetNodeId]);

    const res = layoutAndRouteTopology(colsNodes, edgesRaw);

    // 同列 Y 间距满足 STEP_Y 且保持输入顺序
    for (const col of colsNodes) {
      for (let i = 1; i < col.length; i++) {
        const prevY = res.centerY[col[i - 1]!]!;
        const curY = res.centerY[col[i]!]!;
        expect(curY - prevY).toBeGreaterThanOrEqual(STEP_Y - 1e-6);
      }
    }

    // 路径命令校验
    for (let i = 0; i < res.paths.length; i++) {
      const e = res.edgeInputs[i]!;
      assertPathCommandsValid(res.paths[i]!.d, Math.abs(e.ey - e.sy) < 1);
    }

    // 冲突归零
    expect(res.conflicts.nodeHits).toBe(0);
    expect(res.conflicts.nonSharedCrossings).toBe(0);
    expect(res.conflicts.sharedCrossings).toBe(0);
    expect(res.conflicts.penalty).toBe(0);
  });

  it('含 5 路并行分叉的模板：严格对称、同目标列统一回平、0 穿线 0 交叉', () => {
    const colsNodes = [
      ['start'],
      ['p1', 'p2', 'p3', 'p4', 'p5'],
      ['merge'],
      ['gate'],
      ['end'],
    ];
    const edgesRaw: Array<[string, string]> = [
      ['start', 'p1'],
      ['start', 'p2'],
      ['start', 'p3'],
      ['start', 'p4'],
      ['start', 'p5'],
      ['p1', 'merge'],
      ['p2', 'merge'],
      ['p3', 'merge'],
      ['p4', 'merge'],
      ['p5', 'merge'],
      ['merge', 'gate'],
      ['gate', 'end'],
    ];

    const res = layoutAndRouteTopology(colsNodes, edgesRaw);

    // 5 路并行节点严格上下对称（p3 居中与 start/merge 同高）
    expect(res.centerY['p3']).toBeCloseTo(res.centerY['start']!, 6);
    expect(res.centerY['p3']).toBeCloseTo(res.centerY['merge']!, 6);
    expect(res.centerY['p3']! - res.centerY['p2']!).toBeCloseTo(res.centerY['p4']! - res.centerY['p3']!, 6);
    expect(res.centerY['p3']! - res.centerY['p1']!).toBeCloseTo(res.centerY['p5']! - res.centerY['p3']!, 6);

    // 汇入 merge 的 4 条非水平边 x2 严格相等
    const mergeNonHoriz = res.edgeInputs
      .map((e, i) => ({ e, p: res.paths[i]! }))
      .filter(({ e }) => e.to === 'merge' && Math.abs(e.ey - e.sy) >= 1);
    expect(mergeNonHoriz).toHaveLength(4);
    const x2Set = new Set(mergeNonHoriz.map(({ p }) => Math.round(p.x2 * 100)));
    expect(x2Set.size).toBe(1);

    expect(res.conflicts.nodeHits).toBe(0);
    expect(res.conflicts.nonSharedCrossings).toBe(0);
    expect(res.conflicts.sharedCrossings).toBe(0);
    expect(res.conflicts.penalty).toBe(0);
  });

  it('动态插入 1 个并行节点和 1 个分支节点后：0 穿节点 / 0 非共端交叉 / 0 共端交叉', () => {
    const colsNodes = [
      ['start'],
      ['p1', 'p2', 'p3', 'p4', 'p5', 'p_inserted'],
      ['merge', 'branch_inserted'],
      ['gate'],
      ['end'],
    ];
    const edgesRaw: Array<[string, string]> = [
      ['start', 'p1'],
      ['start', 'p2'],
      ['start', 'p3'],
      ['start', 'p4'],
      ['start', 'p5'],
      ['start', 'p_inserted'],
      ['p1', 'merge'],
      ['p2', 'merge'],
      ['p3', 'merge'],
      ['p4', 'merge'],
      ['p5', 'merge'],
      ['p_inserted', 'branch_inserted'],
      ['merge', 'gate'],
      ['branch_inserted', 'gate'],
      ['gate', 'end'],
    ];

    const res = layoutAndRouteTopology(colsNodes, edgesRaw);

    // 所有节点两两不重叠
    for (let i = 0; i < res.rects.length; i++) {
      const a = res.rects[i]!;
      for (let j = i + 1; j < res.rects.length; j++) {
        const b = res.rects[j]!;
        const overlapX = a.x < b.x + b.width && b.x < a.x + a.width;
        const overlapY = a.y < b.y + b.height && b.y < a.y + b.height;
        expect(overlapX && overlapY, `节点重叠: ${a.key} vs ${b.key}`).toBe(false);
      }
    }

    // 冲突检测独立验证
    const verify = detectEdgeConflicts(res.edgeInputs, res.paths, res.rects, 3);
    expect(verify.nodeHits).toBe(0);
    expect(verify.nonSharedCrossings).toBe(0);
    expect(verify.sharedCrossings).toBe(0);
    expect(verify.penalty).toBe(0);
  });

  it('跨列走廊让位：跨列非水平边首段为 M sx sy H x1，x1 严格位于中间列右侧，同目标列 x2 与 run 对齐', () => {
    const colsNodes = [
      ['s0'],
      ['m1'],
      ['t_top', 't_mid', 't_bot'],
    ];
    const edgesRaw: Array<[string, string]> = [
      ['s0', 'm1'],
      ['m1', 't_mid'],
      ['s0', 't_top'],
      ['s0', 't_bot'],
    ];

    const res = layoutAndRouteTopology(colsNodes, edgesRaw);
    const colOf = new Map<string, number>();
    colsNodes.forEach((col, ci) => col.forEach((k) => colOf.set(k, ci)));

    const convergingToCol2 = res.edgeInputs
      .map((e, i) => ({ e, p: res.paths[i]! }))
      .filter(({ e }) => colOf.get(e.to) === 2 && Math.abs(e.ey - e.sy) >= 1);

    const crossLayerEdges = convergingToCol2.filter(
      ({ e }) => colOf.get(e.to)! - colOf.get(e.from)! >= 2,
    );
    expect(crossLayerEdges).toHaveLength(2);
    // m1 被跨列走廊让位后，m1→t_mid 也变为非水平曲线，与 2 条跨列边共同汇入 col 2
    expect(convergingToCol2).toHaveLength(3);

    const midColRight = Math.max(
      ...colsNodes[1]!.map((k) => {
        const r = res.rectByKey.get(k)!;
        return r.x + r.width;
      }),
    );

    const x2Set = new Set<number>();
    const runSet = new Set<number>();
    for (const { e, p } of convergingToCol2) {
      assertPathCommandsValid(p.d, false);
      // 首段必须是水平引出 M sx sy H x1
      expect(p.d).toMatch(/^M[-\d.]+\s+[-\d.]+\s+H[-\d.]+/);
      // x1 必须严格大于中间列最右边缘（跨列边与中间列引出边均满足）
      expect(p.x1, `${e.id} x1`).toBeGreaterThan(midColRight);
      x2Set.add(Math.round(p.x2 * 100));
      runSet.add(Math.round(p.run * 100));
    }
    expect(x2Set.size).toBe(1);
    expect(runSet.size).toBe(1);
    expect(res.conflicts.nodeHits).toBe(0);
    expect(res.conflicts.nonSharedCrossings).toBe(0);
    expect(res.conflicts.sharedCrossings).toBe(0);
  });

  it('DEL-101 12 节点模板（含 n02→n04）：NODE_H=34 与 CARD_H=68 下均 0 穿节点 / 0 交叉 / 0 V 段', () => {
    const seed = createDefaultSeed();
    const tv = seed.templateVersions.find((v) => v.nodes.length === 12);
    expect(tv).toBeDefined();

    const colMap = new Map<number, string[]>();
    const sortedNodes = [...tv!.nodes].sort(
      (a, b) => a.columnIndex - b.columnIndex || a.sortOrder - b.sortOrder,
    );
    for (const n of sortedNodes) {
      const list = colMap.get(n.columnIndex) ?? [];
      list.push(n.id);
      colMap.set(n.columnIndex, list);
    }
    const colsNodes = [...colMap.keys()].sort((a, b) => a - b).map((k) => colMap.get(k)!);
    const edgesRaw: Array<[string, string]> = tv!.edges
      .filter((e) => e.edgeKind === 'sequence' || e.edgeKind === 'conditional' || e.edgeKind === 'dependency')
      .map((e) => [e.sourceNodeId, e.targetNodeId]);

    expect(edgesRaw.some(([f, t]) => f === 'n02' && t === 'n04')).toBe(true);

    const sizes: Array<{ label: string; h: number; stepY: number }> = [
      { label: 'NODE_H=34', h: NODE_H, stepY: STEP_Y },
      { label: 'CARD_H=68', h: 68, stepY: 68 + VGAP },
    ];

    for (const sz of sizes) {
      const res = layoutAndRouteTopology(colsNodes, edgesRaw, undefined, sz.h, sz.stepY);
      for (let i = 0; i < res.paths.length; i++) {
        const e = res.edgeInputs[i]!;
        assertPathCommandsValid(res.paths[i]!.d, Math.abs(e.ey - e.sy) < 1);
      }
      expect(res.conflicts.nodeHits, `${sz.label} nodeHits`).toBe(0);
      expect(res.conflicts.nonSharedCrossings, `${sz.label} nonSharedCrossings`).toBe(0);
      expect(res.conflicts.sharedCrossings, `${sz.label} sharedCrossings`).toBe(0);
      expect(res.conflicts.penalty, `${sz.label} penalty`).toBe(0);
    }
  });

  it('动态多节点中间列：跨列长边避让时保持同列顺序与最小 stepY 间距', () => {
    const colsNodes = [
      ['src'],
      ['mid1', 'mid2', 'mid3'],
      ['dst'],
    ];
    const edges = [{ from: 'src', to: 'dst' }];
    // 故意将 src 干线放在 mid2 正中（y=44），制造碰撞
    const initialY: Record<string, number> = {
      src: 44,
      mid1: 0,
      mid2: 44,
      mid3: 88,
      dst: 44,
    };

    const cleared = clearCrossLayerCorridors(colsNodes, edges, initialY, NODE_H, STEP_Y);
    expect(cleared).not.toBe(initialY);

    // 保持同列相对顺序：mid1 < mid2 < mid3，且相邻间距 >= STEP_Y
    expect(cleared['mid2']! - cleared['mid1']!).toBeGreaterThanOrEqual(STEP_Y - 1e-6);
    expect(cleared['mid3']! - cleared['mid2']!).toBeGreaterThanOrEqual(STEP_Y - 1e-6);

    // 所有中间列节点都远离 src 干线（净空 >= NODE_H/2 + clearance）
    const clearance = Math.max(8, Math.ceil(VGAP / 2) + 3);
    const halfClear = NODE_H / 2 + clearance;
    for (const mk of colsNodes[1]!) {
      expect(Math.abs(cleared[mk]! - cleared['src']!)).toBeGreaterThanOrEqual(halfClear - 1e-6);
    }

    // 再次调用应无冲突并原样返回引用（零副作用幂等）
    expect(clearCrossLayerCorridors(colsNodes, edges, cleared, NODE_H, STEP_Y)).toBe(cleared);
  });

  it('跨 3 列拓扑（compact cross-3-layer）：无冲突时原样返回引用，有冲突时净空修复后 0 冲突', () => {
    const colsNodes = [
      ['a0'],
      ['b0'],
      ['c0'],
      ['d0'],
    ];
    const edgesRaw: Array<[string, string]> = [
      ['a0', 'b0'],
      ['b0', 'c0'],
      ['c0', 'd0'],
      ['a0', 'd0'],
    ];

    const res = layoutAndRouteTopology(colsNodes, edgesRaw);
    expect(res.conflicts.nodeHits).toBe(0);
    expect(res.conflicts.nonSharedCrossings).toBe(0);
    expect(res.conflicts.sharedCrossings).toBe(0);
    expect(res.conflicts.penalty).toBe(0);

    for (let i = 0; i < res.paths.length; i++) {
      const e = res.edgeInputs[i]!;
      assertPathCommandsValid(res.paths[i]!.d, Math.abs(e.ey - e.sy) < 1);
    }
  });
});
