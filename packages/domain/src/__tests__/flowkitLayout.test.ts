import { describe, expect, it } from 'vitest';
import {
  buildFlowSpecFromTemplate,
  dPolyPoints,
  DST_STRAIGHT,
  FAN_RUN,
  layout,
  NODE_H,
  nodeWidth,
  OUT_STRAIGHT,
  polyCross,
  segBoxHit,
  SMOOTH_N,
  type FlowEdge,
  type FlowNode,
  type FlowScene,
  type FlowSpec,
} from '../index.js';
import { createDefaultSeed } from '../seed/defaultSeed.js';

/** 独立几何校验：每段 C 采样 ≥20 点，断言 0 穿非端点矩形（3px 净空）、0 非共端交叉、0 共端交叉、0 竖直 V 段 */
function assertSceneGeometryClean(scene: FlowScene, stepsPerCubic = 24) {
  expect(scene.collisions).toBe(0);
  expect(scene.crossings).toBe(0);

  const byKey = new Map(scene.nodes.map((n) => [n.key, n]));

  // 节点两两不重叠
  for (let i = 0; i < scene.nodes.length; i++) {
    const a = scene.nodes[i]!;
    for (let j = i + 1; j < scene.nodes.length; j++) {
      const b = scene.nodes[j]!;
      const overlapX = a.x < b.x + b.width && b.x < a.x + a.width;
      const overlapY = a.y < b.y + NODE_H && b.y < a.y + NODE_H;
      expect(overlapX && overlapY, `节点重叠: ${a.key} vs ${b.key}`).toBe(false);
    }
  }

  // 每条连线 path.d 校验
  const polys = scene.edges.map((e) => {
    expect(e.d, `连线 ${e.frm}->${e.to} 不应包含竖直 V 段`).not.toMatch(/\sV[-\d.]/);
    return dPolyPoints(e.d, stepsPerCubic);
  });

  // 0 穿非两端矩形（3px 净空）
  for (let i = 0; i < scene.edges.length; i++) {
    const e = scene.edges[i]!;
    const pts = polys[i]!;
    for (const [k, nd] of byKey) {
      if (k === e.frm || k === e.to) continue;
      const bx0 = nd.x - 3;
      const by0 = nd.y - 3;
      const bx1 = nd.x + nd.width + 3;
      const by1 = nd.y + NODE_H + 3;
      for (let s = 0; s < pts.length - 1; s++) {
        const p = pts[s]!;
        const q = pts[s + 1]!;
        const hit = segBoxHit(p[0], p[1], q[0], q[1], bx0, by0, bx1, by1);
        expect(hit, `连线 ${e.frm}->${e.to} 穿过节点 ${k}（3px 净空）`).toBe(false);
      }
    }
  }

  // 0 交叉（含非共端与共端）
  for (let i = 0; i < scene.edges.length; i++) {
    for (let j = i + 1; j < scene.edges.length; j++) {
      const cross = polyCross(polys[i]!, polys[j]!);
      expect(
        cross,
        `连线相交: ${scene.edges[i]!.frm}->${scene.edges[i]!.to} vs ${scene.edges[j]!.frm}->${scene.edges[j]!.to}`,
      ).toBe(false);
    }
  }
}

/** 构造精简 APQP 44 节点拓扑 fixture（含多扇出、并行组、多汇入与阶段门） */
function buildApqp44Fixture(): FlowSpec {
  const mk = (key: string, chip: string, name: string, layer: number, kind: FlowNode['kind'] = 'exec'): FlowNode => ({
    key,
    chip,
    name,
    layer,
    kind,
    width: nodeWidth(chip, name),
  });

  const nodes: FlowNode[] = [
    mk('n01', 'A-01', '需求受理', 1),
    mk('n02', 'A-02', '立项评估', 2),
    mk('g01', 'G1', '立项评审门', 3, 'gate'),
    mk('n04', 'A-04', '项目启动会', 4),
    // 第一组并行扇出（3 路）
    mk('n05', 'A-05', '产品结构设计', 5),
    mk('n06', 'A-06', '电气原理设计', 5),
    mk('n07', 'A-07', '包装方案设计', 5),
    // 并行延续（3 路）
    mk('n08', 'A-08', '结构DFMEA', 6),
    mk('n09', 'A-09', '电气BOM编制', 6),
    mk('n10', 'A-10', '包材成本核定', 6),
    // 汇入阶段门
    mk('g02', 'G2', '设计评审门', 7, 'gate'),
    // 第二组并行扇出（4 路）
    mk('n12', 'A-12', '模具开发', 8),
    mk('n13', 'A-13', '工装夹具设计', 8),
    mk('n14', 'A-14', '供应商寻源', 8),
    mk('n15', 'A-15', '测试大纲编制', 8),
    mk('n16', 'A-16', '试模验证', 9),
    mk('n17', 'A-17', '夹具调试', 9),
    mk('n18', 'A-18', '供应商定点', 9),
    mk('n19', 'A-19', '测试台架准备', 9),
    mk('g03', 'G3', '工装就绪门', 10, 'gate'),
    // 样件阶段（2 路）
    mk('n21', 'A-21', '手工样件制作', 11),
    mk('n22', 'A-22', '软件联调', 11),
    mk('n23', 'A-23', 'DV试验验证', 12),
    mk('n24', 'A-24', '合规安规认证', 12),
    mk('g04', 'G4', '设计验证门', 13, 'gate'),
    // 小批量准备（多上下游重点测试节点）
    mk('n26', 'A-26', '小批量准备会', 14),
    mk('n27', 'A-27', '试产控制计划', 15),
    mk('n28', 'A-28', '标准工时测定', 15),
    mk('n29', 'A-29', '作业指导书编制', 15),
    mk('n30', 'A-30', '物料齐套确认', 15),
    mk('n31', 'A-31', '小批量生产', 16),
    mk('n32', 'A-32', 'PV可靠性试验', 17),
    mk('n33', 'A-33', '过程能力CPK分析', 17),
    mk('n34', 'A-34', '包装跌落测试', 17),
    mk('g05', 'G5', 'PPAP签核门', 18, 'gate'),
    // 量产移交（3 路并行后收束）
    mk('n36', 'A-36', '量产工艺固化', 19),
    mk('n37', 'A-37', '产线人员培训', 19),
    mk('n38', 'A-38', '售后备件清单', 19),
    mk('n39', 'A-39', '首次量产放行', 20),
    mk('n40', 'A-40', '首批次质量追踪', 21),
    mk('n41', 'A-41', '客户反馈收集', 21),
    mk('n42', 'A-42', '成本达成复盘', 22),
    mk('n43', 'A-43', '经验教训归档', 23),
    mk('n44', 'A-44', '项目结项', 24),
  ];

  const edges: FlowEdge[] = [
    { frm: 'n01', to: 'n02' },
    { frm: 'n02', to: 'g01' },
    { frm: 'g01', to: 'n04' },
    { frm: 'n04', to: 'n05' },
    { frm: 'n04', to: 'n06' },
    { frm: 'n04', to: 'n07' },
    { frm: 'n05', to: 'n08' },
    { frm: 'n06', to: 'n09' },
    { frm: 'n07', to: 'n10' },
    { frm: 'n08', to: 'g02' },
    { frm: 'n09', to: 'g02' },
    { frm: 'n10', to: 'g02' },
    { frm: 'g02', to: 'n12' },
    { frm: 'g02', to: 'n13' },
    { frm: 'g02', to: 'n14' },
    { frm: 'g02', to: 'n15' },
    { frm: 'n12', to: 'n16' },
    { frm: 'n13', to: 'n17' },
    { frm: 'n14', to: 'n18' },
    { frm: 'n15', to: 'n19' },
    { frm: 'n16', to: 'g03' },
    { frm: 'n17', to: 'g03' },
    { frm: 'n18', to: 'g03' },
    { frm: 'n19', to: 'g03' },
    { frm: 'g03', to: 'n21' },
    { frm: 'g03', to: 'n22' },
    { frm: 'n21', to: 'n23' },
    { frm: 'n22', to: 'n24' },
    { frm: 'n23', to: 'g04' },
    { frm: 'n24', to: 'g04' },
    { frm: 'g04', to: 'n26' },
    { frm: 'n26', to: 'n27' },
    { frm: 'n26', to: 'n28' },
    { frm: 'n26', to: 'n29' },
    { frm: 'n26', to: 'n30' },
    { frm: 'n27', to: 'n31' },
    { frm: 'n28', to: 'n31' },
    { frm: 'n29', to: 'n31' },
    { frm: 'n30', to: 'n31' },
    { frm: 'n31', to: 'n32' },
    { frm: 'n31', to: 'n33' },
    { frm: 'n31', to: 'n34' },
    { frm: 'n32', to: 'g05' },
    { frm: 'n33', to: 'g05' },
    { frm: 'n34', to: 'g05' },
    { frm: 'g05', to: 'n36' },
    { frm: 'g05', to: 'n37' },
    { frm: 'g05', to: 'n38' },
    { frm: 'n36', to: 'n39' },
    { frm: 'n37', to: 'n39' },
    { frm: 'n38', to: 'n39' },
    { frm: 'n39', to: 'n40' },
    { frm: 'n39', to: 'n41' },
    { frm: 'n40', to: 'n42' },
    { frm: 'n41', to: 'n42' },
    { frm: 'n42', to: 'n43' },
    { frm: 'n43', to: 'n44' },
  ];

  return {
    name: 'apqp-44',
    title: 'APQP 44 节点拓扑 fixture',
    nodes,
    edges,
    frames: [
      { kind: 'par', first: 4, last: 5, code: 'grp_design', title: '并行设计', sub: '3 路并行' },
      { kind: 'par', first: 7, last: 8, code: 'grp_tooling', title: '工装与寻源', sub: '4 路并行' },
      { kind: 'par', first: 14, last: 14, code: 'grp_pilot', title: '小批量准备并行组', sub: '4 路并行' },
    ],
  };
}

describe('flowkitLayout 几何与动态布局断言', () => {
  it('暴露统一跨度五次缓动常量（与 flowkit.py 严格一致）', () => {
    expect(NODE_H).toBe(34);
    expect(OUT_STRAIGHT).toBe(22);
    expect(DST_STRAIGHT).toBe(26);
    expect(FAN_RUN).toBe(61);
    expect(SMOOTH_N).toBe(6);
  });

  it('21 节点技术工作流（defaultSeed）0 穿节点 / 0 交叉 / 0 V 段', () => {
    const seed = createDefaultSeed();
    const tv = seed.templateVersions.find((v) => v.nodes.length === 21);
    expect(tv).toBeDefined();
    const { spec } = buildFlowSpecFromTemplate(tv!, undefined, 'tech-21');
    const scene = layout(spec);

    expect(scene.nodes.length).toBe(21);
    assertSceneGeometryClean(scene, 24);
    // 有入边节点才有 hasIn=true
    const inTargets = new Set(scene.edges.map((e) => e.to));
    for (const nd of scene.nodes) {
      expect(nd.hasIn).toBe(inTargets.has(nd.key));
    }
  });

  it('12 节点并行分支模板（defaultSeed，保留 n02→n04）：0 穿节点 / 0 交叉 / 0 V 段，par 框完整', () => {
    const seed = createDefaultSeed();
    const tv = seed.templateVersions.find((v) => v.nodes.length === 12);
    expect(tv).toBeDefined();
    const { spec } = buildFlowSpecFromTemplate(tv!, undefined, 'parallel-12');

    // 确认保留了跨列捷径边 n02 → n04
    expect(spec.edges.some((e) => e.frm === 'n02' && e.to === 'n04')).toBe(true);

    // clearCrossLayerCorridors 自动让位中间列，12 节点并行分支与 par 框必须完全干净
    const scene = layout(spec);
    expect(scene.nodes.length).toBe(12);
    expect(scene.boxes.some((b) => b.kind === 'par')).toBe(true);
    assertSceneGeometryClean(scene, 24);
  });

  it('精简 APQP 44 节点拓扑 fixture 0 穿节点 / 0 交叉 / 0 V 段，且异行曲线含 6 段 C', () => {
    const spec = buildApqp44Fixture();
    const scene = layout(spec);
    expect(scene.nodes.length).toBe(44);
    assertSceneGeometryClean(scene, 24);

    // 任意异行分支必须恰好包含 SMOOTH_N=6 段 C；同行线为纯 M ... H ...
    for (const e of scene.edges) {
      const cCount = (e.d.match(/\bC/g) ?? []).length;
      if (cCount === 0) {
        expect(e.d).toMatch(/^M[\d.-]+\s[\d.-]+\sH[\d.-]+$/);
      } else {
        expect(cCount).toBe(SMOOTH_N);
      }
    }
  });

  it('动态插入 1 个并行分支节点与 1 个条件分支节点：不重叠、原同列相对顺序不变、净空通过', () => {
    const baseSpec = buildApqp44Fixture();
    const baseScene = layout(baseSpec);

    const col15Before = baseScene.nodes
      .filter((n) => n.layer === 15)
      .sort((a, b) => a.y - b.y)
      .map((n) => n.key);

    // 动态追加：1 个同列并行分支节点（layer 15）+ 1 个条件分支节点（layer 16）
    const extraPar: FlowNode = {
      key: 'n30b',
      chip: 'A-30B',
      name: '工装首件校验',
      layer: 15,
      kind: 'exec',
      width: nodeWidth('A-30B', '工装首件校验'),
    };
    const extraCond: FlowNode = {
      key: 'n31b',
      chip: 'A-31B',
      name: '异常返工复测',
      layer: 16,
      kind: 'exec',
      width: nodeWidth('A-31B', '异常返工复测'),
    };

    const mutatedSpec: FlowSpec = {
      ...baseSpec,
      name: 'apqp-44-dynamic',
      nodes: [...baseSpec.nodes, extraPar, extraCond],
      edges: [
        ...baseSpec.edges,
        { frm: 'n26', to: 'n30b' },
        { frm: 'n30b', to: 'n31' },
        { frm: 'n30b', to: 'n31b' },
        { frm: 'n31b', to: 'n34' },
      ],
    };

    const nextScene = layout(mutatedSpec);
    expect(nextScene.nodes.length).toBe(46);
    assertSceneGeometryClean(nextScene, 24);

    // 同列原有节点相对顺序严格不变
    const col15AfterOriginal = nextScene.nodes
      .filter((n) => n.layer === 15 && col15Before.includes(n.key))
      .sort((a, b) => a.y - b.y)
      .map((n) => n.key);
    expect(col15AfterOriginal).toEqual(col15Before);
  });
});
