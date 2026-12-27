/**
 * edgeRouting.ts — 端口锚定的全局统一跨度五次缓动 S 布线纯函数模块
 *
 * 严格遵循《节点连线布线几何规格_专项补丁_v1.0.0_20261227.md》§2–§4 公式、常量与碰撞修复逻辑。
 * 零 React / DOM 依赖，可供 NodeFlowCanvas、HorizontalFlowStrip 与 Vitest 直接复用。
 */

export const NODE_H = 34;
export const VGAP = 10;
export const STEP_Y = 44;
export const HGAP = 120;
export const OUT_STRAIGHT = 22;
export const DST_STRAIGHT = 26;
export const FAN_RUN = 61;
export const SMOOTH_N = 6;
export const PORT_GAP = 11;

export type Pt = [number, number];
export type CubicSeg = [Pt, Pt, Pt, Pt];

export interface RoutingRect {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RoutingEdgeInput {
  id: string;
  from: string;
  to: string;
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  anchorX: number;
}

export interface BuiltEdgePath {
  d: string;
  x1: number;
  x2: number;
  run: number;
  pts: Pt[];
}

export interface RoutingConflictStats {
  nodeHits: number;
  nonSharedCrossings: number;
  sharedCrossings: number;
  penalty: number;
  conflictEdgeIndices: number[];
}

export interface EdgeRepairResult {
  globalRun: number;
  runs: number[];
  paths: BuiltEdgePath[];
  conflicts: RoutingConflictStats;
}

const RUN_COMPRESS_STEPS = [0, 10, 20, 32, 44, 56, 68] as const;

const fnum = (v: number): string => {
  const n = Math.round(v * 100) / 100;
  return Math.abs(n - Math.round(n)) < 1e-6 ? String(Math.round(n)) : n.toFixed(2);
};

const smootherstep = (t: number): number => t * t * t * (10 - 15 * t + 6 * t * t);
const dSmoother = (t: number): number => 30 * t * t * (1 - t) * (1 - t);

/** 五次缓动 S 曲线按 n 段精确导数三次 Hermite 逼近，输出 SVG C 段控制点 */
export function ssCubicSegs(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  n = SMOOTH_N,
): CubicSeg[] {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const ts = Array.from({ length: n + 1 }, (_, i) => i / n);
  const pts: Pt[] = ts.map((t) => [x1 + dx * t, y1 + dy * smootherstep(t)]);
  const segs: CubicSeg[] = [];
  const h3 = (1 / n) / 3;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const c1: Pt = [a[0] + h3 * dx, a[1] + h3 * dy * dSmoother(ts[i]!)];
    const c2: Pt = [b[0] - h3 * dx, b[1] - h3 * dy * dSmoother(ts[i + 1]!)];
    segs.push([a, c1, c2, b]);
  }
  return segs;
}

/** 生成单条统一跨度平滑连线：水平引出 H → 6 段 C → 水平回平 H，并输出碰撞检测采样点 */
export function buildEdgePath(
  sx: number,
  sy: number,
  ex: number,
  ey: number,
  anchorX: number,
  globalRun: number,
): BuiltEdgePath {
  if (Math.abs(ey - sy) < 1) {
    return {
      d: `M${fnum(sx)} ${fnum(sy)} H${fnum(ex)}`,
      x1: sx,
      x2: ex,
      run: 0,
      pts: [
        [sx, sy],
        [ex, ey],
      ],
    };
  }
  const x2 = anchorX - DST_STRAIGHT;
  const run = Math.max(8, Math.min(globalRun, x2 - sx - OUT_STRAIGHT));
  const x1 = x2 - run;
  const parts = [`M${fnum(sx)} ${fnum(sy)}`];
  const pts: Pt[] = [[sx, sy]];
  if (x1 > sx + 0.05) {
    parts.push(`H${fnum(x1)}`);
    pts.push([x1, sy]);
  }
  for (const [p0, c1, c2, b] of ssCubicSegs(x1, sy, x2, ey)) {
    parts.push(
      `C${fnum(c1[0])} ${fnum(c1[1])} ${fnum(c2[0])} ${fnum(c2[1])} ${fnum(b[0])} ${fnum(b[1])}`,
    );
    for (let k = 1; k <= 12; k++) {
      const t = k / 12;
      const mt = 1 - t;
      pts.push([
        mt * mt * mt * p0[0] +
          3 * mt * mt * t * c1[0] +
          3 * mt * t * t * c2[0] +
          t * t * t * b[0],
        mt * mt * mt * p0[1] +
          3 * mt * mt * t * c1[1] +
          3 * mt * t * t * c2[1] +
          t * t * t * b[1],
      ]);
    }
  }
  if (ex > x2 + 0.05) {
    parts.push(`H${fnum(ex)}`);
    pts.push([ex, ey]);
  }
  return { d: parts.join(' '), x1, x2, run, pts };
}

/** 计算全图统一跨度 globalRun：输入所有非水平边的 (sx, sy, ex, ey, anchorX) */
export function computeGlobalRun(
  edges: ReadonlyArray<{ sx: number; sy: number; ex: number; ey: number; anchorX: number }>,
): number {
  const avails = edges
    .filter((e) => Math.abs(e.ey - e.sy) >= 1)
    .map((e) => e.anchorX - DST_STRAIGHT - e.sx - OUT_STRAIGHT);
  if (!avails.length) return FAN_RUN;
  const minAvail = Math.min(...avails);
  return Math.max(0.8 * FAN_RUN, Math.min(minAvail, FAN_RUN));
}

/**
 * colsNodes: 按列分组的节点 key 列表（每列内部已按输入原始顺序排好，不得换位）
 * preds: 每个节点的直接前驱 key 列表（仅含已在前序列的合法前驱）
 * stepY: 相邻行中心步长，默认 STEP_Y = 44（节点高 34 + VGAP 10）；
 *        大卡片横向流程带可传入 cardH + VGAP 以保持五次缓动公式不变。
 * 返回每个节点的中心 y 坐标映射
 */
export function assignCenterY(
  colsNodes: string[][],
  preds: Record<string, string[]>,
  stepY = STEP_Y,
): Record<string, number> {
  const y: Record<string, number> = {};
  for (const col of colsNodes) {
    const des = col.map((key) => {
      const ps = (preds[key] ?? [])
        .filter((pk) => y[pk] !== undefined)
        .map((pk) => y[pk]!);
      return ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : 0;
    });
    const ys = [...des];
    for (let i = 1; i < ys.length; i++) {
      if (ys[i]! < ys[i - 1]! + stepY) ys[i] = ys[i - 1]! + stepY;
    }
    for (let i = ys.length - 2; i >= 0; i--) {
      if (ys[i]! > ys[i + 1]! - stepY) ys[i] = ys[i + 1]! - stepY;
    }
    const mean = (arr: number[]) =>
      arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
    const shift = mean(des) - mean(ys);
    col.forEach((key, i) => {
      y[key] = ys[i]! + shift;
    });
  }
  return y;
}

export interface CrossLayerEdge {
  from: string;
  to: string;
}

/**
 * 跨列水平干线走廊让位（纯函数，零副作用保护）：
 * 检查所有跨列边（col(to) - col(from) >= 2）的水平干线 y = centerY[from]
 * 是否落入任意中间列（col(from) < m < col(to)）中任何节点的垂直区间
 * [y_w - nodeH/2 - clearance, y_w + nodeH/2 + clearance]。
 *
 * - 若全图无冲突（如 21 节点技术流与精简 APQP 44 节点），原样返回传入的 centerY 对象引用，
 *   保证 flowkitGolden.test.ts 100% 字节级兼容。
 * - 若存在冲突，严格保持同列节点上下顺序不变：
 *   - 中间列单节点：比较 sy - stepY 与 sy + stepY，选冲突更少、位移更小的方向，平局取 sy - stepY；
 *   - 中间列多节点：对阻挡节点 k，比较「0..k 向上推至 y[k] <= sy - halfH - clearance」与
 *     「k..end 向下推至 y[k] >= sy + halfH + clearance」（维持相邻间距 >= stepY），
 *     选冲突更少、位移更小的方案。
 * - 最多迭代 4 轮。
 */
export function clearCrossLayerCorridors(
  colsNodes: ReadonlyArray<ReadonlyArray<string>>,
  edges: ReadonlyArray<CrossLayerEdge>,
  centerY: Record<string, number>,
  nodeH = NODE_H,
  stepY = STEP_Y,
  clearance = Math.max(8, Math.ceil(VGAP / 2) + 3),
): Record<string, number> {
  const colOf = new Map<string, number>();
  for (let ci = 0; ci < colsNodes.length; ci++) {
    for (const key of colsNodes[ci]!) {
      colOf.set(key, ci);
    }
  }

  const crossEdges: Array<{ from: string; to: string; fromCol: number; toCol: number }> = [];
  for (const e of edges) {
    const fc = colOf.get(e.from);
    const tc = colOf.get(e.to);
    if (fc !== undefined && tc !== undefined && tc - fc >= 2) {
      crossEdges.push({ from: e.from, to: e.to, fromCol: fc, toCol: tc });
    }
  }
  if (!crossEdges.length) return centerY;

  const halfClear = nodeH / 2 + clearance;
  const eps = 1e-6;

  // 记录每一列需要避让的跨列干线起点 key
  const linesPassingCol = new Map<number, string[]>();
  for (const ce of crossEdges) {
    for (let m = ce.fromCol + 1; m < ce.toCol; m++) {
      let arr = linesPassingCol.get(m);
      if (!arr) {
        arr = [];
        linesPassingCol.set(m, arr);
      }
      arr.push(ce.from);
    }
  }

  const countColConflicts = (colIdx: number, colYs: readonly number[], yMap: Record<string, number>): number => {
    const passing = linesPassingCol.get(colIdx);
    if (!passing || !passing.length) return 0;
    let hits = 0;
    for (const src of passing) {
      const sy = yMap[src];
      if (sy === undefined) continue;
      for (const wy of colYs) {
        if (Math.abs(wy - sy) < halfClear - eps) hits++;
      }
    }
    return hits;
  };

  // 先做零副作用预检：若全图无冲突，直接原样返回 centerY 引用
  let hasInitialConflict = false;
  for (const ce of crossEdges) {
    const sy = centerY[ce.from];
    if (sy === undefined) continue;
    for (let m = ce.fromCol + 1; m < ce.toCol; m++) {
      for (const key of colsNodes[m]!) {
        const wy = centerY[key];
        if (wy !== undefined && Math.abs(wy - sy) < halfClear - eps) {
          hasInitialConflict = true;
          break;
        }
      }
      if (hasInitialConflict) break;
    }
    if (hasInitialConflict) break;
  }
  if (!hasInitialConflict) return centerY;

  const nextY: Record<string, number> = { ...centerY };

  for (let round = 0; round < 4; round++) {
    let changed = false;

    for (const [m, passing] of linesPassingCol) {
      const col = colsNodes[m]!;
      if (!col.length) continue;

      for (const src of passing) {
        const sy = nextY[src];
        if (sy === undefined) continue;

        const origYs = col.map((k) => nextY[k] ?? 0);
        const blockerIdx = origYs.findIndex((wy) => Math.abs(wy - sy) < halfClear - eps);
        if (blockerIdx < 0) continue;

        if (col.length === 1) {
          const upY = sy - stepY;
          const dnY = sy + stepY;
          const upHits = countColConflicts(m, [upY], nextY);
          const dnHits = countColConflicts(m, [dnY], nextY);
          const upDisp = Math.abs(upY - origYs[0]!);
          const dnDisp = Math.abs(dnY - origYs[0]!);
          const pickY =
            upHits < dnHits
              ? upY
              : dnHits < upHits
                ? dnY
                : upDisp <= dnDisp
                  ? upY
                  : dnY;
          if (Math.abs(pickY - origYs[0]!) > eps) {
            nextY[col[0]!] = pickY;
            changed = true;
          }
          continue;
        }

        // 多节点中间列：比较「0..blockerIdx 向上推」与「blockerIdx..end 向下推」，维持间距 >= stepY
        const upCand = origYs.slice();
        upCand[blockerIdx] = Math.min(upCand[blockerIdx]!, sy - halfClear);
        for (let i = blockerIdx - 1; i >= 0; i--) {
          if (upCand[i]! > upCand[i + 1]! - stepY) {
            upCand[i] = upCand[i + 1]! - stepY;
          }
        }

        const dnCand = origYs.slice();
        dnCand[blockerIdx] = Math.max(dnCand[blockerIdx]!, sy + halfClear);
        for (let i = blockerIdx + 1; i < dnCand.length; i++) {
          if (dnCand[i]! < dnCand[i - 1]! + stepY) {
            dnCand[i] = dnCand[i - 1]! + stepY;
          }
        }

        const upHits = countColConflicts(m, upCand, nextY);
        const dnHits = countColConflicts(m, dnCand, nextY);
        const upDisp = upCand.reduce((acc, v, i) => acc + Math.abs(v - origYs[i]!), 0);
        const dnDisp = dnCand.reduce((acc, v, i) => acc + Math.abs(v - origYs[i]!), 0);

        const chosen =
          upHits < dnHits
            ? upCand
            : dnHits < upHits
              ? dnCand
              : upDisp <= dnDisp
                ? upCand
                : dnCand;

        for (let i = 0; i < col.length; i++) {
          if (Math.abs(chosen[i]! - origYs[i]!) > eps) {
            nextY[col[i]!] = chosen[i]!;
            changed = true;
          }
        }
      }
    }

    if (!changed) break;
  }

  return nextY;
}

/** Liang-Barsky 线段裁剪算法判定线段 (p0, p1) 是否与矩形（可选外扩 padding px）相交 */
export function segmentIntersectsRect(
  p0: Pt,
  p1: Pt,
  rect: Pick<RoutingRect, 'x' | 'y' | 'width' | 'height'>,
  padding = 3,
): boolean {
  const minX = rect.x - padding;
  const maxX = rect.x + rect.width + padding;
  const minY = rect.y - padding;
  const maxY = rect.y + rect.height + padding;

  // 包围盒快速预筛
  const sxMin = Math.min(p0[0], p1[0]);
  const sxMax = Math.max(p0[0], p1[0]);
  const syMin = Math.min(p0[1], p1[1]);
  const syMax = Math.max(p0[1], p1[1]);
  if (sxMax < minX || sxMin > maxX || syMax < minY || syMin > maxY) {
    return false;
  }

  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  let t0 = 0;
  let t1 = 1;

  const p = [-dx, dx, -dy, dy];
  const q = [p0[0] - minX, maxX - p0[0], p0[1] - minY, maxY - p0[1]];

  for (let i = 0; i < 4; i++) {
    const pi = p[i]!;
    const qi = q[i]!;
    if (Math.abs(pi) < 1e-12) {
      if (qi < 0) return false;
    } else {
      const t = qi / pi;
      if (pi < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0 <= t1;
}

function samePt(a: Pt, b: Pt, eps = 1e-3): boolean {
  return Math.abs(a[0] - b[0]) < eps && Math.abs(a[1] - b[1]) < eps;
}

/** 精确线段相交判定（排除端点自身接触） */
export function segmentsCross(a0: Pt, a1: Pt, b0: Pt, b1: Pt): boolean {
  // 包围盒快速预筛
  if (
    Math.max(a0[0], a1[0]) < Math.min(b0[0], b1[0]) - 1e-6 ||
    Math.max(b0[0], b1[0]) < Math.min(a0[0], a1[0]) - 1e-6 ||
    Math.max(a0[1], a1[1]) < Math.min(b0[1], b1[1]) - 1e-6 ||
    Math.max(b0[1], b1[1]) < Math.min(a0[1], a1[1]) - 1e-6
  ) {
    return false;
  }

  // 排除共享端点本身接触
  if (samePt(a0, b0) || samePt(a0, b1) || samePt(a1, b0) || samePt(a1, b1)) {
    return false;
  }

  const rX = a1[0] - a0[0];
  const rY = a1[1] - a0[1];
  const sX = b1[0] - b0[0];
  const sY = b1[1] - b0[1];
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-9) {
    return false;
  }

  const qpx = b0[0] - a0[0];
  const qpy = b0[1] - a0[1];
  const t = (qpx * sY - qpy * sX) / denom;
  const u = (qpx * rY - qpy * rX) / denom;
  const eps = 1e-3;
  return t > eps && t < 1 - eps && u > eps && u < 1 - eps;
}

function polylineHitsRect(pts: readonly Pt[], rect: RoutingRect, padding = 3): boolean {
  for (let i = 0; i < pts.length - 1; i++) {
    if (segmentIntersectsRect(pts[i]!, pts[i + 1]!, rect, padding)) {
      return true;
    }
  }
  return false;
}

function polylinesCross(a: readonly Pt[], b: readonly Pt[]): boolean {
  // 整条折线包围盒快速预筛
  let aMinX = Infinity;
  let aMaxX = -Infinity;
  let aMinY = Infinity;
  let aMaxY = -Infinity;
  for (const [x, y] of a) {
    if (x < aMinX) aMinX = x;
    if (x > aMaxX) aMaxX = x;
    if (y < aMinY) aMinY = y;
    if (y > aMaxY) aMaxY = y;
  }
  let bMinX = Infinity;
  let bMaxX = -Infinity;
  let bMinY = Infinity;
  let bMaxY = -Infinity;
  for (const [x, y] of b) {
    if (x < bMinX) bMinX = x;
    if (x > bMaxX) bMaxX = x;
    if (y < bMinY) bMinY = y;
    if (y > bMaxY) bMaxY = y;
  }
  if (aMaxX < bMinX - 1e-6 || bMaxX < aMinX - 1e-6 || aMaxY < bMinY - 1e-6 || bMaxY < aMinY - 1e-6) {
    return false;
  }

  for (let i = 0; i < a.length - 1; i++) {
    const a0 = a[i]!;
    const a1 = a[i + 1]!;
    for (let j = 0; j < b.length - 1; j++) {
      if (segmentsCross(a0, a1, b[j]!, b[j + 1]!)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * 几何冲突检测：
 * - 穿节点：折线不得穿过任何非自身起点、非自身终点节点矩形（默认外扩 3px）
 * - 交叉：区分非共端交叉与共端交叉（共享源节点或目标节点）
 * - 惩罚分 = 100 * 穿节点数 + 10 * 非共端交叉数 + 4 * 共端交叉数
 */
export function detectEdgeConflicts(
  edges: readonly RoutingEdgeInput[],
  paths: readonly BuiltEdgePath[],
  nodes: readonly RoutingRect[],
  padding = 3,
): RoutingConflictStats {
  let nodeHits = 0;
  let nonSharedCrossings = 0;
  let sharedCrossings = 0;
  const conflictSet = new Set<number>();

  for (let i = 0; i < edges.length; i++) {
    const e = edges[i]!;
    const pts = paths[i]!.pts;
    for (const rect of nodes) {
      if (rect.key === e.from || rect.key === e.to) continue;
      if (polylineHitsRect(pts, rect, padding)) {
        nodeHits++;
        conflictSet.add(i);
      }
    }
  }

  for (let i = 0; i < edges.length; i++) {
    const ei = edges[i]!;
    const pi = paths[i]!.pts;
    for (let j = i + 1; j < edges.length; j++) {
      const ej = edges[j]!;
      const pj = paths[j]!.pts;
      if (polylinesCross(pi, pj)) {
        const shared = ei.from === ej.from || ei.to === ej.to;
        if (shared) {
          sharedCrossings++;
        } else {
          nonSharedCrossings++;
        }
        conflictSet.add(i);
        conflictSet.add(j);
      }
    }
  }

  const penalty = 100 * nodeHits + 10 * nonSharedCrossings + 4 * sharedCrossings;
  return {
    nodeHits,
    nonSharedCrossings,
    sharedCrossings,
    penalty,
    conflictEdgeIndices: [...conflictSet].sort((a, b) => a - b),
  };
}

function buildRunCandidates(globalRun: number): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  for (const dr of RUN_COMPRESS_STEPS) {
    const cand = Math.max(8, globalRun - dr);
    const key = Math.round(cand * 100);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cand);
    }
  }
  return out;
}

/**
 * 冲突修复策略（规格 §4.3）：
 * - 保持回平线 x2 不动，只压缩该边曲线跨度 run（globalRun 依次减 10/20/32/44/56/68，最小 8px）
 * - 最多 4 轮贪心选择 + 最多 2 轮冲突边两两联合搜索
 * - 平局时按压缩偏离值 dev 从小到大排序，同源/同目标兄弟边优先保持相同跨度对称
 */
export function repairEdgeRuns(
  edges: readonly RoutingEdgeInput[],
  nodes: readonly RoutingRect[],
  padding = 3,
): EdgeRepairResult {
  const globalRun = computeGlobalRun(edges);
  const runs = edges.map(() => globalRun);
  const paths = edges.map((e, i) => buildEdgePath(e.sx, e.sy, e.ex, e.ey, e.anchorX, runs[i]!));
  let conflicts = detectEdgeConflicts(edges, paths, nodes, padding);

  if (conflicts.penalty === 0) {
    return { globalRun, runs, paths, conflicts };
  }

  const candidates = buildRunCandidates(globalRun);

  const edgePenalty = (idx: number, candPath: BuiltEdgePath): number => {
    const e = edges[idx]!;
    let p = 0;
    for (const rect of nodes) {
      if (rect.key === e.from || rect.key === e.to) continue;
      if (polylineHitsRect(candPath.pts, rect, padding)) p += 100;
    }
    for (let j = 0; j < edges.length; j++) {
      if (j === idx) continue;
      if (polylinesCross(candPath.pts, paths[j]!.pts)) {
        const ej = edges[j]!;
        p += e.from === ej.from || e.to === ej.to ? 4 : 10;
      }
    }
    return p;
  };

  // 最多 4 轮贪心压缩修复
  for (let round = 0; round < 4 && conflicts.penalty > 0; round++) {
    let improved = false;
    for (const idx of conflicts.conflictEdgeIndices) {
      const e = edges[idx]!;
      if (Math.abs(e.ey - e.sy) < 1) continue;
      const curRun = runs[idx]!;
      let bestRun = curRun;
      let bestPath = paths[idx]!;
      let bestPen = edgePenalty(idx, bestPath);
      let bestDev = Math.max(0, globalRun - curRun);

      for (const cand of candidates) {
        const candPath = buildEdgePath(e.sx, e.sy, e.ex, e.ey, e.anchorX, cand);
        const pen = edgePenalty(idx, candPath);
        const dev = Math.max(0, globalRun - cand);
        if (
          pen < bestPen ||
          (pen === bestPen && dev < bestDev - 1e-6)
        ) {
          bestPen = pen;
          bestDev = dev;
          bestRun = cand;
          bestPath = candPath;
        }
      }

      if (bestRun !== curRun) {
        runs[idx] = bestRun;
        paths[idx] = bestPath;
        improved = true;
      }
    }
    conflicts = detectEdgeConflicts(edges, paths, nodes, padding);
    if (!improved) break;
  }

  // 最多 2 轮冲突边两两联合搜索（同源或同目标兄弟边优先保持相同跨度）
  for (let round = 0; round < 2 && conflicts.penalty > 0; round++) {
    const indices = conflicts.conflictEdgeIndices.filter(
      (idx) => Math.abs(edges[idx]!.ey - edges[idx]!.sy) >= 1,
    );
    let improved = false;

    for (let a = 0; a < indices.length && conflicts.penalty > 0; a++) {
      for (let b = a + 1; b < indices.length && conflicts.penalty > 0; b++) {
        const i = indices[a]!;
        const j = indices[b]!;
        const ei = edges[i]!;
        const ej = edges[j]!;
        const isSibling = ei.from === ej.from || ei.to === ej.to;

        let bestPair: [number, number] = [runs[i]!, runs[j]!];
        let bestPaths: [BuiltEdgePath, BuiltEdgePath] = [paths[i]!, paths[j]!];
        let bestTotalPen = conflicts.penalty;
        let bestDev = Math.max(0, globalRun - runs[i]!) + Math.max(0, globalRun - runs[j]!);
        let bestSym = isSibling ? Math.abs(runs[i]! - runs[j]!) : 0;

        for (const ri of candidates) {
          const pi = buildEdgePath(ei.sx, ei.sy, ei.ex, ei.ey, ei.anchorX, ri);
          for (const rj of candidates) {
            const pj = buildEdgePath(ej.sx, ej.sy, ej.ex, ej.ey, ej.anchorX, rj);
            const savedPi = paths[i]!;
            const savedPj = paths[j]!;
            paths[i] = pi;
            paths[j] = pj;
            const pen = detectEdgeConflicts(edges, paths, nodes, padding).penalty;
            paths[i] = savedPi;
            paths[j] = savedPj;

            const dev = Math.max(0, globalRun - ri) + Math.max(0, globalRun - rj);
            const sym = isSibling ? Math.abs(ri - rj) : 0;
            if (
              pen < bestTotalPen ||
              (pen === bestTotalPen && dev < bestDev - 1e-6) ||
              (pen === bestTotalPen && Math.abs(dev - bestDev) < 1e-6 && sym < bestSym - 1e-6)
            ) {
              bestTotalPen = pen;
              bestDev = dev;
              bestSym = sym;
              bestPair = [ri, rj];
              bestPaths = [pi, pj];
            }
          }
        }

        if (bestPair[0] !== runs[i] || bestPair[1] !== runs[j]) {
          runs[i] = bestPair[0];
          runs[j] = bestPair[1];
          paths[i] = bestPaths[0];
          paths[j] = bestPaths[1];
          conflicts = detectEdgeConflicts(edges, paths, nodes, padding);
          improved = true;
        }
      }
    }
    if (!improved) break;
  }

  return { globalRun, runs, paths, conflicts };
}
