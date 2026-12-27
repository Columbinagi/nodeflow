/**
 * flowkitLayout.ts — 纯 TypeScript 移植自原版 `flowkit.py`
 *（L26–L51 常量、L207–L242 胶囊宽度估算、L244–L571 曲线几何与 Liang-Barsky 碰撞/交叉检测、L572–L1083 分层布局与净空修复）
 *
 * 铁律约束：
 * - 零 React / DOM 依赖，可直接在 Node / Vitest 中运行并与原版 Python `flowkit.py` 做 Golden Reference 对拍。
 * - 统一跨度五次缓动曲线：OUT_STRAIGHT=22 → 6 段五次缓动 Hermite C（FAN_RUN=61） → DST_STRAIGHT=26（同行纯 H）。
 * - 0 穿非端点节点（3px 净空）、0 非共端交叉、0 共端交叉（惩罚权重 100 / 10 / 4），不含竖直 V 段，并执行扇对齐。
 */

import { clearCrossLayerCorridors } from './edgeRouting.js';

// ===== 样式令牌（尺寸；与 flowkit.css 的 .fc-* 样式一一对应） =====
export const NODE_H = 34;          // 节点胶囊高
export const HGAP = 120;           // 相邻两列间距（放得下「22 水平引出 + 61 跨度 + 26 回平」）
export const OUT_STRAIGHT = 22;    // 固定规则 A：出节点端口水平直走最小距离（px）
export const DST_STRAIGHT = 26;    // 固定规则 B：目标列端口基准线前固定回平距离（px）
export const FAN_RUN = 61;         // 全局统一水平跨度：所有分支共用同一把尺子，平均角 atan(|dy|/61) 上下对称分档
export const SMOOTH_N = 6;         // 五次缓动 S 曲线输出的三次 Hermite 段数（最大偏差 < 0.1px）
export const VGAP = 10;            // 同列并行节点间距
export const PAD = 20;             // 画布内边距
export const GLABEL_H = 24;        // 虚线框标题行高
export const GPAD = 11;            // 分组列左右 / 底部留白
export const GROUP_PAD = 18;       // 分组虚线框左右固定净空（相对列边界外扩，左侧不压入口箭头）
export const GROUP_VPAD = 24;      // 分组虚线框上下固定净空（比左右更宽松，上下不贴合节点）
export const SPAN_PAD = 12;        // 阶段跨度框左右外扩
export const BOUNDARY_GAP = 40;    // 平台边界所在的额外列间距
export const PORT_GAP = 11;        // 节点入口端口占位：连线止于节点左缘 − PORT_GAP
export const EDGE_PAD = 14;        // 连线在源列右侧 / 目标列左侧的直线段（> PORT_GAP）
export const CURVE_SAMPLES = 32;   // 三次贝塞尔碰撞 / 交叉检测采样分段数
export const BUS_GAP = 14;         // 槽内曲线左端距目标列最左节点的最小距离
export const NODE_NAME_FONT = 12.5; // 节点名称字号（与 flowkit.css 的 .fc-node 字号一致）
export const NAME_CAP_SHORT = 4;   // 短节点：名称容量 4 个汉字宽
export const NAME_CAP_LONG = 8;    // 长节点：名称容量 8 个汉字宽；再长由 CSS 省略号（…）截断
export const CHIP_SLOT_W = 48;     // 编号徽标统一槽宽（按 S1-N01 量；G1 等短编号也占同一槽，同档节点因此等宽）

export const STEP_Y = NODE_H + VGAP;

export type FlowNodeKind = 'exec' | 'gate' | 'ext' | 'entry';

export const KIND_LABEL: Record<FlowNodeKind, string> = {
  exec: '执行节点',
  gate: '阶段门节点',
  ext: '发货之后节点',
  entry: '主线入口',
};

export class FlowError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FlowError';
  }
}

// ===== 只读配置字段模型（与 flowkit.py FieldSpec / FieldGroup 对齐） =====
export interface FieldSpec {
  label: string;
  value?: string;
  kind?: 'text' | 'tags' | 'platform' | 'checks' | 'select';
  items?: readonly string[];
  hint?: string;
  flags?: readonly boolean[];
  search?: boolean;
}

export interface FieldGroup {
  title: string;
  fields?: readonly FieldSpec[];
  cls?: string;
}

// ===== 领域模型：声明式 FlowSpec =====
export interface FlowNode {
  key: string;
  kind: FlowNodeKind;
  chip: string;
  name: string;
  layer: number; // 1 基列号；同列上下排开 = 并行
  width: number;
  chipDetail?: string;
  detail?: readonly (readonly [string, string])[];
  detailText?: string;
  goto?: string;
  grp?: string;
  printCells?: readonly string[];
  groups?: readonly FieldGroup[];
}

export interface FlowEdge {
  frm: string;
  to: string;
}

export interface FrameSpec {
  kind: 'stage' | 'par';
  first: number; // 起始列（0 基）
  last: number;  // 结束列（0 基）；par 单列 first === last
  code: string;
  title: string;
  sub: string;
  cls?: string;
}

export interface BoundarySpec {
  after: number; // 放在这一列（0 基）之后
  first: number; // 所在框列范围（0 基）
  last: number;
  title: string;
  sub: string;
}

export interface FlowSpec {
  name: string;
  kicker?: string;
  title?: string;
  meta?: string;
  printTitle?: string;
  nodes: readonly FlowNode[];
  edges: readonly FlowEdge[];
  frames?: readonly FrameSpec[];
  boundary?: BoundarySpec | null;
  gapAfter?: Record<number, number>;
  printCols?: readonly string[];
}

// ===== 布局结果（只读） =====
export interface SceneNode {
  key: string;
  kind: FlowNodeKind;
  chip: string;
  name: string;
  width: number;
  layer: number;
  chipDetail: string;
  detail: readonly (readonly [string, string])[];
  detailText: string;
  goto: string;
  grp: string;
  printCells: readonly string[];
  x: number;
  y: number;
  hasIn: boolean;
  upKeys: readonly string[];
  downKeys: readonly string[];
  grpTitle: string;
  grpMembers: readonly string[];
  groups: readonly FieldGroup[];
}

export interface SceneBox {
  kind: 'stage' | 'par';
  x: number;
  y: number;
  w: number;
  h: number;
  code: string;
  title: string;
  sub: string;
  cls: string;
}

export interface SceneBoundary {
  x: number;
  y0: number;
  y1: number;
  title: string;
  sub: string;
}

export interface SceneEdge {
  frm: string;
  to: string;
  d: string;
}

export interface FlowScene {
  name: string;
  kicker: string;
  title: string;
  meta: string;
  printTitle: string;
  printCols: readonly string[];
  w: number;
  h: number;
  nodes: readonly SceneNode[];
  boxes: readonly SceneBox[];
  bounds: readonly SceneBoundary[];
  edges: readonly SceneEdge[];
  collisions: number;
  crossings: number;
}

// ===== 数值与 Python 舍入对齐工具 =====
function pyRound(v: number): number {
  const fl = Math.floor(v);
  const diff = v - fl;
  if (Math.abs(diff - 0.5) < 1e-12) {
    return fl % 2 === 0 ? fl : fl + 1;
  }
  return Math.round(v);
}

function fmtNum(v: number): string {
  const n = Math.round(v * 100) / 100;
  if (Math.abs(n - Math.round(n)) < 1e-6) {
    return String(Math.round(n));
  }
  return n.toFixed(2);
}

function pyFloorDiv(a: number, b: number): number {
  return Math.floor(a / b);
}

// ===== 文字宽度估算（节点胶囊宽度；布局与端点共用同一把尺） =====
export function textPx(s: string, fs: number): number {
  let w = 0;
  for (const ch of s) {
    const o = ch.codePointAt(0) ?? 0;
    if (o >= 0x2e80) {
      w += fs;
    } else if (ch === ' ') {
      w += fs * 0.34;
    } else if ((o >= 48 && o <= 57) || (o >= 65 && o <= 90)) {
      w += fs * 0.66;
    } else {
      w += fs * 0.58;
    }
  }
  return w;
}

/** 节点名称分两档：short（≤ 4 字宽）/ long（> 4 字宽，容量 8 字宽，超出的由 CSS 省略号截断） */
export function nameClass(name: string): 'short' | 'long' {
  return textPx(name, NODE_NAME_FONT) <= NAME_CAP_SHORT * NODE_NAME_FONT ? 'short' : 'long';
}

/**
 * 节点胶囊宽度：只有长短两档（同档等宽，便于对齐）。
 * 固定占位：左右 padding 22 + 圆点 8 + 圆点后间距 6 + 右边框 / 余量 8 = 44；
 * 有编号时统一加编号槽 CHIP_SLOT_W + 间距 6；
 * 名称槽 = 短 4 字宽（50px）或长 8 字宽（100px），超出由 .fc-nname 的省略号截断，悬停看全名。
 */
export function nodeWidth(chip: string, name: string, extra = 0): number {
  const cap = nameClass(name) === 'short' ? NAME_CAP_SHORT : NAME_CAP_LONG;
  const w = 44 + (chip ? CHIP_SLOT_W + 6 : 0) + cap * NODE_NAME_FONT + extra;
  return pyRound(w);
}

// ===== 曲线几何（五次缓动 S 曲线 + 固定水平引出/回平） =====
export type Pt = readonly [number, number];
type BBox = readonly [number, number, number, number];
type SegTuple = readonly [number, number, number, number, number, number, number, number];
type BasisEntry = readonly [number, number, number, number];
type SsNodeEntry = readonly [number, number, number, number];

const bezierBasisCache = new Map<number, BasisEntry[]>();

function bezierBasis(steps: number): BasisEntry[] {
  let w = bezierBasisCache.get(steps);
  if (!w) {
    w = [];
    for (let k = 1; k <= steps; k++) {
      const u = k / steps;
      const mt = 1 - u;
      const mt2 = mt * mt;
      const u2 = u * u;
      w.push([mt2 * mt, 3 * mt2 * u, 3 * mt * u2, u2 * u]);
    }
    bezierBasisCache.set(steps, w);
  }
  return w;
}

export function fanAngle(dy: number, run: number = FAN_RUN): number {
  return Math.atan2(Math.abs(dy), Math.max(run, 1e-9));
}

export function fanAngleDeg(dy: number, run: number = FAN_RUN): number {
  return (fanAngle(dy, run) * 180) / Math.PI;
}

const ssNodeCache = new Map<number, SsNodeEntry[]>();

function ssNodes(n: number): SsNodeEntry[] {
  let nd = ssNodeCache.get(n);
  if (!nd) {
    nd = [];
    for (let i = 0; i <= n; i++) {
      const ti = i / n;
      const ti2 = ti * ti;
      const sTi = ti2 * ti * (10 - 15 * ti + 6 * ti2);
      const dsTi = 30 * ti2 * (1 - ti) * (1 - ti);
      nd.push([ti, sTi, dsTi, 1 / n]);
    }
    ssNodeCache.set(n, nd);
  }
  return nd;
}

/** 把五次缓动 S 曲线按 n 段做精确导数的三次 Hermite 逼近（最大偏差 < 0.1px；两端切线严格水平、曲率趋 0） */
export function ssCubicSegs(
  p0: Pt,
  p3: Pt,
  n: number = SMOOTH_N,
): Array<[Pt, Pt, Pt, Pt]> {
  const [x0, y0] = p0;
  const dx = p3[0] - x0;
  const dy = p3[1] - y0;
  const nd = ssNodes(n);
  const pts: Pt[] = nd.map(([ti, sTi]) => [x0 + dx * ti, y0 + dy * sTi]);
  const segs: Array<[Pt, Pt, Pt, Pt]> = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const h3 = nd[i]![3] / 3;
    const c1: Pt = [a[0] + h3 * dx, a[1] + h3 * dy * nd[i]![2]];
    const c2: Pt = [b[0] - h3 * dx, b[1] - h3 * dy * nd[i + 1]![2]];
    segs.push([a, c1, c2, b]);
  }
  return segs;
}

/**
 * 规则族候选 [(x2, run, dev)]：默认唯一候选 —— 统一回平线 x2 = anchorX − DST_STRAIGHT，
 * 全局统一水平跨度 run = min(cap, x2 − sx − OUT_STRAIGHT)。
 * 冲突时才懒加载扩展档（只压缩跨度、不平移回平线）。
 */
export function fanRuns(
  sx: number,
  _ex: number,
  anchorX: number,
  full = true,
  cap?: number,
): Array<[number, number, number]> {
  const x20 = anchorX - DST_STRAIGHT;
  const runMax = x20 - sx - OUT_STRAIGHT;
  const base = Math.min(cap ?? FAN_RUN, Math.max(8, runMax));
  const out: Array<[number, number, number]> = [[x20, base, 0]];
  if (!full) return out;
  const seen = new Set<number>([Math.round(base * 100) / 100]);
  const steps: Array<[number, number]> = [
    [10, 1],
    [20, 2],
    [32, 3],
    [44, 4],
    [56, 5],
    [68, 6],
  ];
  for (const [dr, lvl] of steps) {
    const rr = base - dr;
    const key = Math.round(rr * 100) / 100;
    if (rr >= 8 && !seen.has(key)) {
      seen.add(key);
      out.push([x20, rr, lvl]);
    }
  }
  return out;
}

export interface EdgeGeom {
  horizontal: boolean;
  x1: number | null;
  x2: number | null;
  run: number;
  dy: number;
  angle: number;
}

export function edgeGeom(
  sx: number,
  sy: number,
  ex: number,
  ey: number,
  anchorX?: number,
  x2?: number | null,
  run?: number | null,
): EdgeGeom {
  if (Math.abs(ey - sy) < 1) {
    return { horizontal: true, x1: null, x2: null, run: 0, dy: 0, angle: 0 };
  }
  const ax = anchorX ?? ex;
  const x2v = x2 != null ? x2 : ax - DST_STRAIGHT;
  const runv = Math.max(
    8,
    run != null ? run : Math.min(FAN_RUN, Math.max(8, x2v - sx - OUT_STRAIGHT)),
  );
  const x1 = x2v - runv;
  const dy = ey - sy;
  return {
    horizontal: false,
    x1,
    x2: x2v,
    run: runv,
    dy,
    angle: Math.atan2(Math.abs(dy), runv),
  };
}

/**
 * 统一跨度平滑连线（无竖直段 V、无箭头，箭头统一由目标节点 ::before 绘制）：
 * - 同行：M sx sy H ex
 * - 异行：M sx sy → H x1 → 6×C（五次缓动 Hermite）→ H ex
 */
export function edgePath(
  sx: number,
  sy: number,
  ex: number,
  ey: number,
  anchorX?: number,
  x2?: number | null,
  run?: number | null,
): string {
  const g = edgeGeom(sx, sy, ex, ey, anchorX, x2, run);
  if (g.horizontal) {
    return `M${fmtNum(sx)} ${fmtNum(sy)} H${fmtNum(ex)}`;
  }
  const x1 = g.x1!;
  const x2v = g.x2!;
  const parts: string[] = [`M${fmtNum(sx)} ${fmtNum(sy)}`];
  if (x1 > sx + 0.05) {
    parts.push(`H${fmtNum(x1)}`);
  }
  for (const [, c1, c2, b] of ssCubicSegs([x1, sy], [x2v, ey])) {
    parts.push(`C${fmtNum(c1[0])} ${fmtNum(c1[1])} ${fmtNum(c2[0])} ${fmtNum(c2[1])} ${fmtNum(b[0])} ${fmtNum(b[1])}`);
  }
  if (ex > x2v + 0.05) {
    parts.push(`H${fmtNum(ex)}`);
  }
  return parts.join(' ');
}

export function edgeCurvePoints(
  sx: number,
  sy: number,
  ex: number,
  ey: number,
  anchorX?: number,
  x2?: number | null,
  run?: number | null,
  steps = 12,
): Pt[] {
  const g = edgeGeom(sx, sy, ex, ey, anchorX, x2, run);
  if (g.horizontal) {
    return [
      [sx, sy],
      [ex, ey],
    ];
  }
  const x1 = g.x1!;
  const x2v = g.x2!;
  const pts: Pt[] = [[sx, sy]];
  if (x1 > sx + 0.05) {
    pts.push([x1, sy]);
  }
  const basis = bezierBasis(steps);
  for (const [p0, c1, c2, p3] of ssCubicSegs([x1, sy], [x2v, ey])) {
    const flatY = p0[1] === c1[1] && c1[1] === c2[1] && c2[1] === p3[1];
    for (const [b0, b1, b2, b3] of basis) {
      pts.push([
        b0 * p0[0] + b1 * c1[0] + b2 * c2[0] + b3 * p3[0],
        flatY ? p0[1] : b0 * p0[1] + b1 * c1[1] + b2 * c2[1] + b3 * p3[1],
      ]);
    }
  }
  if (ex > x2v + 0.05) {
    pts.push([ex, ey]);
  }
  return pts;
}

// ===== 碰撞与交叉检测（Liang-Barsky 精确裁剪） =====
export function segBoxHit(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  bx0: number,
  by0: number,
  bx1: number,
  by1: number,
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  const checks: Array<[number, number]> = [
    [-dx, x1 - bx0],
    [dx, bx1 - x1],
    [-dy, y1 - by0],
    [dy, by1 - y1],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return true;
}

export function segCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const orient = (p: Pt, q: Pt, r: Pt): number => {
    const v = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    return Math.abs(v) < 1e-7 ? 0 : v;
  };
  const d1 = orient(a, b, c);
  const d2 = orient(a, b, d);
  const d3 = orient(c, d, a);
  const d4 = orient(c, d, b);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function bboxOf(pts: readonly Pt[]): BBox {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

function bboxOverlap(b1: BBox, b2: BBox): boolean {
  return !(b1[2] < b2[0] || b2[2] < b1[0] || b1[3] < b2[1] || b2[3] < b1[1]);
}

const D_TOK_RE = /[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)/g;

/** 把最终 SVG path.d（M/H/C/L）解析为与浏览器渲染同几何的折线点（每段 C / L 采样 steps 点） */
export function dPolyPoints(d: string, steps = 20): Pt[] {
  const toks = d.match(D_TOK_RE) ?? [];
  let i = 0;
  let cx = 0;
  let cy = 0;
  const pts: Pt[] = [];
  const basis = bezierBasis(steps);
  while (i < toks.length) {
    const cmd = toks[i++];
    if (cmd === 'M') {
      cx = Number(toks[i]);
      cy = Number(toks[i + 1]);
      i += 2;
      pts.push([cx, cy]);
    } else if (cmd === 'H') {
      cx = Number(toks[i]);
      i += 1;
      pts.push([cx, cy]);
    } else if (cmd === 'L') {
      const nx = Number(toks[i]);
      const ny = Number(toks[i + 1]);
      i += 2;
      const x0 = cx;
      const y0 = cy;
      for (let k = 1; k <= steps; k++) {
        const u = k / steps;
        pts.push([x0 + (nx - x0) * u, y0 + (ny - y0) * u]);
      }
      cx = nx;
      cy = ny;
    } else if (cmd === 'C') {
      const x1 = Number(toks[i]);
      const y1 = Number(toks[i + 1]);
      const x2 = Number(toks[i + 2]);
      const y2 = Number(toks[i + 3]);
      const x3 = Number(toks[i + 4]);
      const y3 = Number(toks[i + 5]);
      i += 6;
      const p0x = cx;
      const p0y = cy;
      const flatY = p0y === y1 && y1 === y2 && y2 === y3;
      for (const [b0, b1, b2, b3] of basis) {
        pts.push([
          b0 * p0x + b1 * x1 + b2 * x2 + b3 * x3,
          flatY ? p0y : b0 * p0y + b1 * y1 + b2 * y2 + b3 * y3,
        ]);
      }
      cx = x3;
      cy = y3;
    } else {
      throw new FlowError(`连线 path.d 出现未支持指令 ${cmd}: ${d}`);
    }
  }
  return pts;
}

function segsOf(pts: readonly Pt[]): SegTuple[] {
  const out: SegTuple[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a1 = pts[i]!;
    const a2 = pts[i + 1]!;
    out.push([
      a1[0],
      a1[1],
      a2[0],
      a2[1],
      a1[0] <= a2[0] ? a1[0] : a2[0],
      a1[0] <= a2[0] ? a2[0] : a1[0],
      a1[1] <= a2[1] ? a1[1] : a2[1],
      a1[1] <= a2[1] ? a2[1] : a1[1],
    ]);
  }
  return out;
}

function segsCross(sa: readonly SegTuple[], sb: readonly SegTuple[]): boolean {
  for (const [x1, y1, x2, y2, ax0, ax1, ay0, ay1] of sa) {
    for (const [ux1, uy1, ux2, uy2, bx0, bx1, by0, by1] of sb) {
      if (bx1 < ax0 || ax1 < bx0 || by1 < ay0 || ay1 < by0) continue;
      if (segCross([x1, y1], [x2, y2], [ux1, uy1], [ux2, uy2])) {
        return true;
      }
    }
  }
  return false;
}

export function polyCross(ptsA: readonly Pt[], ptsB: readonly Pt[]): boolean {
  if (!ptsA.length || !ptsB.length) return false;
  const ba = bboxOf(ptsA);
  const bb = bboxOf(ptsB);
  if (!bboxOverlap(ba, bb)) return false;
  return segsCross(segsOf(ptsA), segsOf(ptsB));
}

export function routeCrossings(routes: readonly { from: string; to: string; pts: readonly Pt[] }[]): number {
  let n = 0;
  const boxes = routes.map((r) => bboxOf(r.pts));
  for (let i = 0; i < routes.length; i++) {
    const r1 = routes[i]!;
    for (let j = i + 1; j < routes.length; j++) {
      const r2 = routes[j]!;
      if (r1.from === r2.from || r1.from === r2.to || r1.to === r2.from || r1.to === r2.to) {
        continue;
      }
      if (!bboxOverlap(boxes[i]!, boxes[j]!)) continue;
      if (polyCross(r1.pts, r2.pts)) n++;
    }
  }
  return n;
}

function cmpTuple4(a: readonly [number, number, number, number], b: readonly [number, number, number, number]): number {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  if (a[2] !== b[2]) return a[2] - b[2];
  return a[3] - b[3];
}

function cmpTuple3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

// ===== 核心分层布局引擎（严格移植 flowkit.py layout()） =====
interface CurveCand {
  x2: number;
  run: number;
  dev: number;
  pts: Pt[];
  bb: BBox;
  segs: SegTuple[];
  hits: number;
}

interface RouteWork {
  from: string;
  to: string;
  cands: CurveCand[];
  pick: number;
  expanded: boolean;
}

interface CurveItem {
  from: string;
  to: string;
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  anchorX: number;
  x2: number | null;
  run: number | null;
  pts: Pt[];
}

export function layout(spec: FlowSpec): FlowScene {
  if (!spec.nodes.length) {
    throw new FlowError(`视图 ${spec.name} 没有节点`);
  }
  const keys = spec.nodes.map((n) => n.key);
  if (new Set(keys).size !== keys.length) {
    throw new FlowError(`视图 ${spec.name} 节点 key 重复`);
  }
  let ncol = 0;
  let minLayer = Infinity;
  for (const n of spec.nodes) {
    if (n.layer > ncol) ncol = n.layer;
    if (n.layer < minLayer) minLayer = n.layer;
  }
  if (minLayer < 1) {
    throw new FlowError(`视图 ${spec.name} 列号必须从 1 起`);
  }

  const byKey = new Map<string, FlowNode>();
  const layerOf = new Map<string, number>();
  const cols: FlowNode[][] = Array.from({ length: ncol }, () => []);
  for (const n of spec.nodes) {
    byKey.set(n.key, n);
    layerOf.set(n.key, n.layer);
    cols[n.layer - 1]!.push(n);
  }
  for (let li = 0; li < cols.length; li++) {
    if (!cols[li]!.length) {
      throw new FlowError(`视图 ${spec.name} 第 ${li + 1} 列没有节点`);
    }
  }

  const frames = spec.frames ?? [];
  const gapAfter = spec.gapAfter ?? {};
  const parCols = new Set<number>();
  for (const f of frames) {
    if (f.kind === 'par') parCols.add(f.first);
  }

  const colW = cols.map((ns, ci) => {
    const maxW = Math.max(...ns.map((nd) => nd.width));
    return maxW + (parCols.has(ci) ? 2 * GPAD : 0);
  });

  const seenPairs = new Set<string>();
  const pairs: Array<[string, string]> = [];
  for (const e of spec.edges) {
    if (!byKey.has(e.frm) || !byKey.has(e.to)) {
      throw new FlowError(`视图 ${spec.name} 连线引用了不存在的节点：${e.frm} → ${e.to}`);
    }
    if (layerOf.get(e.to)! <= layerOf.get(e.frm)!) {
      throw new FlowError(`视图 ${spec.name} 连线必须从左到右（列号递增）：${e.frm} → ${e.to}`);
    }
    const pk = `${e.frm}\0${e.to}`;
    if (seenPairs.has(pk)) continue;
    seenPairs.add(pk);
    pairs.push([e.frm, e.to]);
  }

  const preds = new Map<string, string[]>();
  const succs = new Map<string, string[]>();
  for (const k of keys) {
    preds.set(k, []);
    succs.set(k, []);
  }
  for (const [a, b] of pairs) {
    preds.get(b)!.push(a);
    succs.get(a)!.push(b);
  }

  // 并行组归属：按 par 框覆盖的列范围推导成员（0 基列号 ↔ layer − 1）
  const grpOf = new Map<string, [string, string, readonly string[]]>();
  for (const f of frames) {
    if (f.kind !== 'par') continue;
    const lo = Math.max(0, f.first);
    const hi = Math.min(ncol - 1, f.last);
    if (lo > hi) continue;
    const members: string[] = [];
    for (let ci = lo; ci <= hi; ci++) {
      for (const nd of cols[ci]!) members.push(nd.key);
    }
    for (const mk of members) {
      grpOf.set(mk, [f.code, f.title, members]);
    }
  }

  const colLeft: number[] = [];
  let x = PAD;
  for (let ci = 0; ci < ncol; ci++) {
    colLeft.push(x);
    x += colW[ci]!;
    if (ci < ncol - 1) {
      x += HGAP + (gapAfter[ci] ?? 0);
    }
  }
  const contentW = x - PAD;
  const colRight = colLeft.map((lx, ci) => lx + colW[ci]!);

  function assignY(cols_: FlowNode[][]): Map<string, number> {
    const y = new Map<string, number>();
    for (const ns of cols_) {
      const des: number[] = ns.map((nd) => {
        const ps = preds.get(nd.key)!;
        if (!ps.length) return 0;
        let sum = 0;
        for (const pk of ps) sum += y.get(pk)!;
        return sum / ps.length;
      });
      const ys = des.slice();
      for (let i = 1; i < ys.length; i++) {
        if (ys[i]! < ys[i - 1]! + STEP_Y) {
          ys[i] = ys[i - 1]! + STEP_Y;
        }
      }
      for (let i = ys.length - 2; i >= 0; i--) {
        if (ys[i]! > ys[i + 1]! - STEP_Y) {
          ys[i] = ys[i + 1]! - STEP_Y;
        }
      }
      let sumDes = 0;
      let sumYs = 0;
      for (let i = 0; i < des.length; i++) {
        sumDes += des[i]!;
        sumYs += ys[i]!;
      }
      const shift = sumDes / des.length - sumYs / ys.length;
      for (let i = 0; i < ns.length; i++) {
        y.set(ns[i]!.key, ys[i]! + shift);
      }
    }
    return y;
  }

  function place(cols_: FlowNode[][], y: Map<string, number>): Map<string, [number, number]> {
    const pos = new Map<string, [number, number]>();
    for (let ci = 0; ci < cols_.length; ci++) {
      const ns = cols_[ci]!;
      const left = colLeft[ci]! + (parCols.has(ci) ? GPAD : 0);
      const inner = Math.max(...ns.map((nd) => nd.width));
      for (const nd of ns) {
        pos.set(nd.key, [left + pyFloorDiv(inner - nd.width, 2), pyRound(y.get(nd.key)!) - Math.floor(NODE_H / 2)]);
      }
    }
    return pos;
  }

  function curvesFor(pos: Map<string, [number, number]>): CurveItem[] {
    const colEx = new Map<number, number>();
    for (const nd of spec.nodes) {
      const [nx] = pos.get(nd.key)!;
      const prev = colEx.get(nd.layer) ?? Infinity;
      if (nx - PORT_GAP < prev) colEx.set(nd.layer, nx - PORT_GAP);
    }
    const nodeRects = new Map<string, BBox>();
    for (const [k, nd] of byKey) {
      const [px, py] = pos.get(k)!;
      nodeRects.set(k, [px - 3, py - 3, px + nd.width + 3, py + NODE_H + 3]);
    }

    const edgeEnds = (a: string, b: string): [number, number, number, number, number] => {
      const [ax, ay] = pos.get(a)!;
      const [bx, by] = pos.get(b)!;
      const an = byKey.get(a)!;
      const sx = ax + an.width;
      const sy = ay + NODE_H / 2;
      const ex = bx - PORT_GAP;
      const ey = by + NODE_H / 2;
      return [sx, sy, ex, ey, colEx.get(byKey.get(b)!.layer)!];
    };

    const hitsPts = (pts: readonly Pt[], exclA: string, exclB: string): number => {
      const cb = bboxOf(pts);
      let nh = 0;
      for (const [k, nb] of nodeRects) {
        if (k === exclA || k === exclB || !bboxOverlap(cb, nb)) continue;
        let hit = false;
        for (let i = 0; i < pts.length - 1; i++) {
          const p = pts[i]!;
          const q = pts[i + 1]!;
          if (
            Math.max(p[0], q[0]) < nb[0] ||
            Math.min(p[0], q[0]) > nb[2] ||
            Math.max(p[1], q[1]) < nb[1] ||
            Math.min(p[1], q[1]) > nb[3]
          ) {
            continue;
          }
          if (segBoxHit(p[0], p[1], q[0], q[1], nb[0], nb[1], nb[2], nb[3])) {
            hit = true;
            break;
          }
        }
        if (hit) nh++;
      }
      return nh;
    };

    // 全局统一跨度：取全视图所有斜边可用跨度的最小值（不低于 0.8×FAN_RUN）
    const avails: number[] = [];
    for (const [a, b] of pairs) {
      const [sx, sy, , ey, ax] = edgeEnds(a, b);
      if (Math.abs(ey - sy) >= 1) {
        avails.push(ax - DST_STRAIGHT - sx - OUT_STRAIGHT);
      }
    }
    const gmin = avails.length
      ? Math.max(0.8 * FAN_RUN, Math.min(Math.min(...avails), FAN_RUN))
      : FAN_RUN;

    const buildCands = (a: string, b: string, full = false): CurveCand[] => {
      const [sx, sy, ex, ey, ax] = edgeEnds(a, b);
      const outC: CurveCand[] = [];
      for (const [x2v, runv, dev] of fanRuns(sx, ex, ax, full && Math.abs(ey - sy) >= 1, gmin)) {
        const pts = edgeCurvePoints(sx, sy, ex, ey, ax, x2v, runv, 12);
        outC.push({
          x2: x2v,
          run: runv,
          dev,
          pts,
          bb: bboxOf(pts),
          segs: segsOf(pts),
          hits: hitsPts(pts, a, b),
        });
      }
      return outC;
    };

    const routes: RouteWork[] = pairs.map(([a, b]) => ({
      from: a,
      to: b,
      cands: buildCands(a, b, false),
      pick: 0,
      expanded: false,
    }));

    const ensureFull = (r: RouteWork) => {
      if (r.expanded) return;
      r.cands = buildCands(r.from, r.to, true);
      r.expanded = true;
    };

    const fastCross = (c1: CurveCand, c2: CurveCand): boolean => {
      if (!bboxOverlap(c1.bb, c2.bb)) return false;
      return segsCross(c1.segs, c2.segs);
    };

    const shared = (ri: RouteWork, rj: RouteWork): boolean =>
      ri.from === rj.from || ri.from === rj.to || ri.to === rj.from || ri.to === rj.to;

    const selfBad = (rIdx: number): number => {
      const r = routes[rIdx]!;
      const curC = r.cands[r.pick]!;
      let s = 100 * curC.hits;
      for (let k = 0; k < routes.length; k++) {
        if (k === rIdx) continue;
        const ot = routes[k]!;
        if (fastCross(curC, ot.cands[ot.pick]!)) {
          s += shared(r, ot) ? 4 : 10;
        }
      }
      return s;
    };

    const totalBad = (): number => {
      let s = 0;
      for (let k = 0; k < routes.length; k++) {
        const rk = routes[k]!;
        s += 100 * rk.cands[rk.pick]!.hits;
      }
      for (let i = 0; i < routes.length; i++) {
        const ri = routes[i]!;
        for (let j = i + 1; j < routes.length; j++) {
          const rj = routes[j]!;
          if (fastCross(ri.cands[ri.pick]!, rj.cands[rj.pick]!)) {
            s += shared(ri, rj) ? 4 : 10;
          }
        }
      }
      return s;
    };

    const pairCost = (i: number, ciC: CurveCand, j: number, cjC: CurveCand): number => {
      if (!fastCross(ciC, cjC)) return 0;
      return shared(routes[i]!, routes[j]!) ? 4 : 10;
    };

    if (totalBad() > 0) {
      for (let round = 0; round < 4; round++) {
        let changed = false;
        for (let i = 0; i < routes.length; i++) {
          const r = routes[i]!;
          const curS = selfBad(i);
          const curDev = r.cands[r.pick]!.dev;
          if (curS === 0 && curDev === 0) continue;
          if (curS > 0 && !r.expanded) ensureFull(r);
          const curP = r.pick;
          let bestP = curP;
          let bestVal: [number, number, number, number] = [curS, curDev, 0, curP];
          for (let ci = 0; ci < r.cands.length; ci++) {
            r.pick = ci;
            const s = selfBad(i);
            const val: [number, number, number, number] = [s, r.cands[ci]!.dev, ci === curP ? 0 : 1, ci];
            if (cmpTuple4(val, bestVal) < 0) {
              bestVal = val;
              bestP = ci;
            }
          }
          r.pick = bestP;
          if (bestP !== curP) changed = true;
        }
        if (!changed || totalBad() === 0) break;
      }
    }

    for (let round = 0; round < 2; round++) {
      if (totalBad() === 0) break;
      const bad: number[] = [];
      for (let i = 0; i < routes.length; i++) {
        if (selfBad(i) > 0) bad.push(i);
      }
      let improved = false;
      for (let ii = 0; ii < bad.length; ii++) {
        for (let jj = ii + 1; jj < bad.length; jj++) {
          const i = bad[ii]!;
          const j = bad[jj]!;
          const ri = routes[i]!;
          const rj = routes[j]!;
          if (!ri.expanded) ensureFull(ri);
          if (!rj.expanded) ensureFull(rj);
          const ci0 = ri.pick;
          const cj0 = rj.pick;
          const others: number[] = [];
          for (let k = 0; k < routes.length; k++) {
            if (k !== i && k !== j) others.push(k);
          }
          const jBase: Array<[number, number]> = rj.cands.map((cjC) => {
            let cjS = 100 * cjC.hits;
            for (const k of others) {
              const rk = routes[k]!;
              cjS += pairCost(j, cjC, k, rk.cands[rk.pick]!);
            }
            return [cjS, cjC.dev];
          });
          let bestKey: [number, number, number] | null = null;
          let bestC: [number, number] = [ci0, cj0];
          for (let ci = 0; ci < ri.cands.length; ci++) {
            const ciC = ri.cands[ci]!;
            let si = 100 * ciC.hits;
            for (const k of others) {
              const rk = routes[k]!;
              si += pairCost(i, ciC, k, rk.cands[rk.pick]!);
            }
            for (let cj = 0; cj < rj.cands.length; cj++) {
              const cjC = rj.cands[cj]!;
              const s = si + jBase[cj]![0] + pairCost(i, ciC, j, cjC);
              const key: [number, number, number] = [
                s,
                ciC.dev + cjC.dev,
                ci === ci0 && cj === cj0 ? 0 : 1,
              ];
              if (!bestKey || cmpTuple3(key, bestKey) < 0) {
                bestKey = key;
                bestC = [ci, cj];
              }
            }
          }
          if (bestC[0] !== ci0 || bestC[1] !== cj0) {
            ri.pick = bestC[0];
            rj.pick = bestC[1];
            improved = true;
          }
        }
      }
      if (!improved) break;
    }

    return routes.map((r) => {
      const pick = r.cands[r.pick]!;
      const [sx, sy, ex, ey, ax] = edgeEnds(r.from, r.to);
      return {
        from: r.from,
        to: r.to,
        sx,
        sy,
        ex,
        ey,
        anchorX: ax,
        x2: pick.x2,
        run: pick.run,
        pts: pick.pts,
      };
    });
  }

  // 严格保持输入同列节点顺序（不做任何列内换位）
  const yMap = assignY(cols);
  const colsNodeKeys = cols.map((ns) => ns.map((nd) => nd.key));
  const crossEdges = pairs.map(([from, to]) => ({ from, to }));
  const yObj = Object.fromEntries(yMap);
  const clearedY = clearCrossLayerCorridors(colsNodeKeys, crossEdges, yObj, NODE_H, STEP_Y);
  if (clearedY !== yObj) {
    for (const [k, v] of Object.entries(clearedY)) {
      yMap.set(k, v);
    }
  }
  const pos = place(cols, yMap);
  const curves = curvesFor(pos);

  const boxesRaw: Array<['stage' | 'par', number, number, number, number, string, string, string, string]> = [];
  for (const f of frames) {
    if (!(0 <= f.first && f.first <= f.last && f.last < ncol)) {
      throw new FlowError(`视图 ${spec.name} 框 ${f.code} 列范围越界`);
    }
    const spanNodes: FlowNode[] = [];
    for (let ci = f.first; ci <= f.last; ci++) spanNodes.push(...cols[ci]!);
    const top = Math.min(...spanNodes.map((nd) => pos.get(nd.key)![1])) - GLABEL_H - GROUP_VPAD;
    const bot = Math.max(...spanNodes.map((nd) => pos.get(nd.key)![1])) + NODE_H + GROUP_VPAD;
    let bx: number;
    let bw: number;
    if (f.kind === 'par') {
      bx = colLeft[f.first]! - GROUP_PAD;
      bw = colRight[f.last]! + GROUP_PAD - bx;
    } else if (f.kind === 'stage') {
      bx = colLeft[f.first]! - SPAN_PAD;
      bw = colRight[f.last]! + SPAN_PAD - bx;
    } else {
      throw new FlowError(`视图 ${spec.name} 未知框类型：${String(f.kind)}`);
    }
    boxesRaw.push([f.kind, bx, top, bw, bot - top, f.code, f.title, f.sub, f.cls || f.kind]);
  }

  let boundaryRaw: [number, number, number, string, string] | null = null;
  if (spec.boundary) {
    const b = spec.boundary;
    if (!(0 <= b.first && b.first <= b.last && b.last < ncol && 0 <= b.after && b.after < ncol - 1)) {
      throw new FlowError(`视图 ${spec.name} 平台边界列范围越界`);
    }
    const spanNodes: FlowNode[] = [];
    for (let ci = b.first; ci <= b.last; ci++) spanNodes.push(...cols[ci]!);
    const top = Math.min(...spanNodes.map((nd) => pos.get(nd.key)![1])) - GLABEL_H;
    const bot = Math.max(...spanNodes.map((nd) => pos.get(nd.key)![1])) + NODE_H + GPAD;
    const dx = pyFloorDiv(colRight[b.after]! + colLeft[b.after + 1]!, 2);
    boundaryRaw = [dx, top, bot, b.title, b.sub];
  }

  let minTop = Math.min(...[...pos.values()].map((p) => p[1]));
  let maxBot = Math.max(...[...pos.values()].map((p) => p[1] + NODE_H));
  if (boxesRaw.length) {
    minTop = Math.min(minTop, ...boxesRaw.map((b) => b[2]));
    maxBot = Math.max(maxBot, ...boxesRaw.map((b) => b[2] + b[4]));
  }
  if (boundaryRaw) {
    minTop = Math.min(minTop, boundaryRaw[1] - 27);
  }
  const dy = PAD - minTop;

  const inKeys = new Set<string>(pairs.map(([, b]) => b));
  const placed: SceneNode[] = [];
  for (const ns of cols) {
    for (const nd of ns) {
      const [px, py] = pos.get(nd.key)!;
      const gi = grpOf.get(nd.key);
      placed.push({
        key: nd.key,
        kind: nd.kind,
        chip: nd.chip,
        name: nd.name,
        width: nd.width,
        layer: nd.layer,
        chipDetail: nd.chipDetail ?? '',
        detail: nd.detail ?? [],
        detailText: nd.detailText ?? '',
        goto: nd.goto ?? '',
        grp: nd.grp || (gi ? gi[0] : ''),
        printCells: nd.printCells ?? [],
        x: px,
        y: py + dy,
        hasIn: inKeys.has(nd.key),
        upKeys: preds.get(nd.key) ?? [],
        downKeys: succs.get(nd.key) ?? [],
        grpTitle: gi ? gi[1] : '',
        grpMembers: gi ? gi[2] : [],
        groups: nd.groups ?? [],
      });
    }
  }

  const boxes: SceneBox[] = boxesRaw.map((b) => ({
    kind: b[0],
    x: b[1],
    y: b[2] + dy,
    w: b[3],
    h: b[4],
    code: b[5],
    title: b[6],
    sub: b[7],
    cls: b[8],
  }));

  const bounds: SceneBoundary[] = boundaryRaw
    ? [
        {
          x: boundaryRaw[0],
          y0: boundaryRaw[1] + dy,
          y1: boundaryRaw[2] + dy,
          title: boundaryRaw[3],
          sub: boundaryRaw[4],
        },
      ]
    : [];

  const getEdgeD = (c: CurveItem): string =>
    edgePath(c.sx, c.sy + dy, c.ex, c.ey + dy, c.anchorX, c.x2, c.run);

  const placedBoxes: Array<[string, number, number, number, number]> = placed.map((n) => [
    n.key,
    n.x - 3,
    n.y - 3,
    n.x + n.width + 3,
    n.y + NODE_H + 3,
  ]);
  const edgeKeys: Array<[string, string]> = curves.map((c) => [c.from, c.to]);

  const exactDsFor = (cs: readonly CurveItem[]): string[] => cs.map(getEdgeD);

  const exactBadCount = (ds: readonly string[]): [number, number, number] => {
    const polys = ds.map((d) => dPolyPoints(d));
    let nh = 0;
    for (let i = 0; i < polys.length; i++) {
      const [ka, kb] = edgeKeys[i]!;
      const ptsE = polys[i]!;
      for (const [kB, bx0, by0, bx1, by1] of placedBoxes) {
        if (kB === ka || kB === kb) continue;
        let hit = false;
        for (let s = 0; s < ptsE.length - 1; s++) {
          const p = ptsE[s]!;
          const q = ptsE[s + 1]!;
          if (segBoxHit(p[0], p[1], q[0], q[1], bx0, by0, bx1, by1)) {
            hit = true;
            break;
          }
        }
        if (hit) {
          nh++;
          break;
        }
      }
    }
    let nc = 0;
    for (let i = 0; i < polys.length; i++) {
      for (let j = i + 1; j < polys.length; j++) {
        if (polyCross(polys[i]!, polys[j]!)) nc++;
      }
    }
    let nv = 0;
    for (const d of ds) {
      if (d.includes(' V')) nv++;
    }
    return [nh, nc, nv];
  };

  function repairExactD(cs: CurveItem[]): void {
    const dCur = exactDsFor(cs);
    const bad0 = exactBadCount(dCur);
    if (bad0[0] === 0 && bad0[1] === 0 && bad0[2] === 0) return;

    type Packed = { pts: Pt[]; segs: SegTuple[]; bb: BBox };
    const pack = (dS: string): Packed => {
      const ptsE = dPolyPoints(dS);
      return { pts: ptsE, segs: segsOf(ptsE), bb: bboxOf(ptsE) };
    };
    const packed = dCur.map(pack);

    const hitsPoly = (ptsE: readonly Pt[], ka: string, kb: string): number => {
      for (const [kB, bx0, by0, bx1, by1] of placedBoxes) {
        if (kB === ka || kB === kb) continue;
        for (let s = 0; s < ptsE.length - 1; s++) {
          const p = ptsE[s]!;
          const q = ptsE[s + 1]!;
          if (segBoxHit(p[0], p[1], q[0], q[1], bx0, by0, bx1, by1)) {
            return 1;
          }
        }
      }
      return 0;
    };

    const hits0 = packed.map((p, idx) => hitsPoly(p.pts, edgeKeys[idx]![0], edgeKeys[idx]![1]));
    const store = new Map<number, Array<{ x2: number; run: number; segs: SegTuple[]; bb: BBox; nh: number }>>();
    const cur = new Map<number, number>();

    const ensure = (bi: number) => {
      if (store.has(bi)) return;
      const c0 = cs[bi]!;
      const lst: Array<{ x2: number; run: number; segs: SegTuple[]; bb: BBox; nh: number }> = [];
      for (const [x2v, runv] of fanRuns(c0.sx, c0.ex, c0.anchorX, Math.abs(c0.ey - c0.sy) >= 1)) {
        const dTry = getEdgeD({ ...c0, x2: x2v, run: runv });
        const pk = pack(dTry);
        lst.push({
          x2: x2v,
          run: runv,
          segs: pk.segs,
          bb: pk.bb,
          nh: hitsPoly(pk.pts, edgeKeys[bi]![0], edgeKeys[bi]![1]),
        });
      }
      store.set(bi, lst);
    };

    const stateOf = (i: number): { segs: SegTuple[]; bb: BBox; nh: number } => {
      const ci = cur.get(i);
      if (ci != null) {
        const entry = store.get(i)![ci]!;
        return { segs: entry.segs, bb: entry.bb, nh: entry.nh };
      }
      const pk = packed[i]!;
      return { segs: pk.segs, bb: pk.bb, nh: hits0[i]! };
    };

    const involved = (): number[] => {
      const st = cs.map((_, i) => stateOf(i));
      const res = new Set<number>();
      for (let ii = 0; ii < st.length; ii++) {
        if (st[ii]!.nh) {
          res.add(ii);
          continue;
        }
        for (let jj = ii + 1; jj < st.length; jj++) {
          if (bboxOverlap(st[ii]!.bb, st[jj]!.bb) && segsCross(st[ii]!.segs, st[jj]!.segs)) {
            res.add(ii);
            res.add(jj);
          }
        }
      }
      return [...res].sort((a, b) => a - b);
    };

    const total = (): number => {
      const st = cs.map((_, i) => stateOf(i));
      let s = 0;
      for (let i = 0; i < st.length; i++) s += 100 * st[i]!.nh;
      for (let ii = 0; ii < st.length; ii++) {
        for (let jj = ii + 1; jj < st.length; jj++) {
          if (bboxOverlap(st[ii]!.bb, st[jj]!.bb) && segsCross(st[ii]!.segs, st[jj]!.segs)) {
            const [a1, a2] = edgeKeys[ii]!;
            const [b1, b2] = edgeKeys[jj]!;
            const sh = a1 === b1 || a1 === b2 || a2 === b1 || a2 === b2;
            s += sh ? 4 : 10;
          }
        }
      }
      return s;
    };

    for (let r = 0; r < 2; r++) {
      const bad = involved();
      if (!bad.length) return;
      for (const bi of bad) {
        ensure(bi);
        if (!cur.has(bi)) cur.set(bi, 0);
      }
      for (let iter = 0; iter < 4; iter++) {
        let changed = false;
        for (const bi of bad) {
          const prev = cur.get(bi)!;
          let bestK = prev;
          let bestS = Infinity;
          const opts = store.get(bi)!;
          for (let k = 0; k < opts.length; k++) {
            cur.set(bi, k);
            const sc = total();
            if (sc < bestS) {
              bestS = sc;
              bestK = k;
            }
          }
          cur.set(bi, bestK);
          if (bestK !== prev) changed = true;
        }
        if (!changed || total() === 0) break;
      }
      if (total() !== 0) {
        for (let ai = 0; ai < bad.length; ai++) {
          for (let bj = ai + 1; bj < bad.length; bj++) {
            const i1 = bad[ai]!;
            const j1 = bad[bj]!;
            let bestSc = Infinity;
            let bestPair: [number, number] = [cur.get(i1)!, cur.get(j1)!];
            const optsI = store.get(i1)!;
            const optsJ = store.get(j1)!;
            for (let ki = 0; ki < optsI.length; ki++) {
              cur.set(i1, ki);
              for (let kj = 0; kj < optsJ.length; kj++) {
                cur.set(j1, kj);
                const sc = total();
                if (sc < bestSc) {
                  bestSc = sc;
                  bestPair = [ki, kj];
                }
              }
            }
            cur.set(i1, bestPair[0]);
            cur.set(j1, bestPair[1]);
          }
        }
      }
      if (total() === 0) {
        for (const [bi, pickIdx] of cur) {
          const chosen = store.get(bi)![pickIdx]!;
          cs[bi] = { ...cs[bi]!, x2: chosen.x2, run: chosen.run };
        }
        return;
      }
    }
  }

  repairExactD(curves);

  // 扇对齐：同一源 / 同一目标的分支必须共用同一跨度
  function alignFans(cs: CurveItem[]): void {
    const groups = new Map<string, number[]>();
    for (let i = 0; i < cs.length; i++) {
      const c = cs[i]!;
      if (c.x2 == null || c.run == null) continue;
      const ks = `s\0${c.from}`;
      const kt = `t\0${c.to}`;
      if (!groups.has(ks)) groups.set(ks, []);
      if (!groups.has(kt)) groups.set(kt, []);
      groups.get(ks)!.push(i);
      groups.get(kt)!.push(i);
    }
    for (const idxs of groups.values()) {
      if (idxs.length < 2) continue;
      const runSet = new Set(idxs.map((i) => Math.round((cs[i]!.run ?? 0) * 1000) / 1000));
      if (runSet.size === 1) continue;
      const rmin = Math.min(...idxs.map((i) => cs[i]!.run ?? 0));
      const snap = idxs.map((i) => ({ ...cs[i]! }));
      for (const i of idxs) {
        const curItem = cs[i]!;
        if ((curItem.run ?? 0) - rmin > 0.01) {
          cs[i] = { ...curItem, run: rmin };
        }
      }
      const res = exactBadCount(exactDsFor(cs));
      if (res[0] !== 0 || res[1] !== 0 || res[2] !== 0) {
        for (let k = 0; k < idxs.length; k++) {
          cs[idxs[k]!] = snap[k]!;
        }
      }
    }
  }

  alignFans(curves);

  const [finalColl, finalCross, nV] = exactBadCount(exactDsFor(curves));
  if (finalColl || finalCross || nV) {
    throw new FlowError(
      `视图 ${spec.name} 最终输出 path.d 精确复核未通过：穿节点 ${finalColl}、交叉 ${finalCross}、V 段 ${nV}`,
    );
  }

  const edges: SceneEdge[] = curves.map((c) => ({
    frm: c.from,
    to: c.to,
    d: getEdgeD(c),
  }));

  return {
    name: spec.name,
    kicker: spec.kicker ?? '',
    title: spec.title ?? spec.name,
    meta: spec.meta ?? '',
    printTitle: spec.printTitle ?? spec.title ?? spec.name,
    printCols: spec.printCols ?? [],
    w: contentW + 2 * PAD,
    h: maxBot - minTop + 2 * PAD,
    nodes: placed,
    boxes,
    bounds,
    edges,
    collisions: finalColl,
    crossings: finalCross,
  };
}
