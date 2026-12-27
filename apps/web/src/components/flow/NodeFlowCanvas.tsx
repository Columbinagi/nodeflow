/**
 * NodeFlowCanvas.tsx — 移植自 template.html L1041–L1180 的分层 DOM + SVG 流程画布
 *
 * 10 条避坑铁律全部落地：
 * 1. 中文上沿防裁切：.fc-nname line-height: 1.45，两档宽度省略号截断 + title 全名，禁用 antialiased。
 * 2. 入口箭头唯一：SVG 连线不画箭头，目标节点 [data-in="1"]::before 画唯一一枚，保持柔和灰（hover 可轻强调）。
 * 3. L29 极简选中态：取消连线高亮与并行兄弟/非关联节点淡出，所有常规连线保持 #c9cdd4 1.5px，所有节点保持 opacity: 1，仅选中节点加蓝框。
 * 4. 统一跨度五次缓动曲线：layout() 输出 M → H → 6×C → H（同行纯 H）。
 * 5. CSS zoom + translate(tx/s, ty/s)，MIN_S=0.12、MAX_S=2.4。
 * 6. pointerdown 不提前 setPointerCapture（>5px 才捕获）；拦截 selectstart/dragstart；click 忽略 e.detail > 1。
 * 7. 未选中时 4 个高亮范围按钮全 disabled，外层容器挂 title 提示。
 * 8. 抽屉展开/收起调用 ensureSelectedVisible 避让左下角缩略图；长链首开默认缩放上限 0.8。
 * 9. 可选 #flow-<视图>/<节点key> hash 同步使用 history.replaceState。
 * 10. 单一状态源：高频 pan/zoom 走 ref 直写 DOM，选中/高亮/抽屉纯声明式由 React state 映射类名。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Crosshair, Maximize2, Minus, Plus, Scan } from 'lucide-react';
import {
  buildFlowSpecFromTemplate,
  layout,
  NODE_H,
  PORT_GAP,
  validateTemplateVersion,
  type FlowEdge,
  type FlowScene,
  type SceneEdge,
  type TemplateVersion,
  type User,
  type WorkItemInstance,
} from '@nodeflow/domain';
import { type HighlightScope } from './graphTraversal';
import { FlowMinimap, type FlowMinimapHandle } from './FlowMinimap';
import { FlowToolbar } from './FlowToolbar';
import { useViewportTransform } from './useViewportTransform';

export interface NodeFlowCanvasProps {
  instance?: WorkItemInstance;
  templateVersion: TemplateVersion;
  mode?: 'runtime' | 'edit';
  /** 画布呈现形态：'full' 用于后台编排与前台「展开全图」；'embedded' 用于前台详情页顶部嵌入流程带 */
  variant?: 'full' | 'embedded';
  /** 'embedded' 态是否折叠为 48px 轻量摘要条 */
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  /** 'embedded' 态点击「展开全图」回调 */
  onOpenFullCanvas?: () => void;
  users?: User[];
  currentUserId?: string;
  selectedNodeId?: string;
  onSelectNode: (nodeId: string | undefined) => void;
  /** @deprecated L29 已移除连线与关联节点高亮，保留为可选 prop 以兼容旧调用方 */
  highlightScope?: HighlightScope;
  /** @deprecated L29 已移除连线与关联节点高亮，保留为可选 prop 以兼容旧调用方 */
  onHighlightScopeChange?: (scope: HighlightScope) => void;
  focusSignal?: { nodeDefId: string; seq: number };
  drawerOpen: boolean;
  /** 可选外部自定义 FlowScene（供独立测试/44 节点 fixture 预览） */
  overrideScene?: FlowScene;
  overrideTitle?: string;
  /** 后台编排态：悬停节点右侧 ⊕ 快速插入后续节点 */
  onQuickInsertAfterNode?: (nodeId: string) => void;
  /** 后台编排态：悬停连线中点 ⊕ 快速在连线中间插入节点 */
  onQuickInsertOnEdge?: (fromNodeId: string, toNodeId: string) => void;
}

/** 构造共线跨列捷径边的上方绕行弧线路径（仅在原生 flowkit.layout 因用户模板跨列捷径边报错时兜底） */
function buildBypassScene(
  specName: string,
  specTitle: string,
  nodes: Parameters<typeof layout>[0]['nodes'],
  edges: Parameters<typeof layout>[0]['edges'],
  frames: Parameters<typeof layout>[0]['frames'],
): { scene: FlowScene; bypassKeys: Set<string> } {
  const bypassEdges: FlowEdge[] = [];
  const baseEdges: FlowEdge[] = [];
  const nodeByKey = new Map(nodes.map((n) => [n.key, n]));

  // 按层跨度拆出跨列边（layer(to) - layer(frm) > 1），其余走原版 flowkit.layout()
  for (const e of edges) {
    const a = nodeByKey.get(e.frm);
    const b = nodeByKey.get(e.to);
    if (a && b && b.layer - a.layer > 1) {
      bypassEdges.push(e);
    } else {
      baseEdges.push(e);
    }
  }

  let baseScene: FlowScene;
  try {
    baseScene = layout({
      name: specName,
      title: specTitle,
      nodes,
      edges: baseEdges,
      frames,
    });
  } catch {
    baseScene = layout({
      name: specName,
      title: specTitle,
      nodes,
      edges: [],
      frames,
    });
  }

  const placedByKey = new Map(baseScene.nodes.map((n) => [n.key, n]));
  const bypassKeys = new Set<string>();
  const extraEdges: SceneEdge[] = [];
  const extraIn = new Set<string>();

  for (const e of bypassEdges) {
    const src = placedByKey.get(e.frm);
    const dst = placedByKey.get(e.to);
    if (!src || !dst) continue;
    const sx = src.x + src.width;
    const sy = src.y + NODE_H / 2;
    const ex = dst.x - PORT_GAP;
    const ey = dst.y + NODE_H / 2;
    const minNodeY = Math.min(src.y, dst.y);
    const archY = Math.max(12, minNodeY - 30);
    const dx = ex - sx;
    const d = `M${sx.toFixed(1)} ${sy.toFixed(1)} C${(sx + dx * 0.25).toFixed(1)} ${archY.toFixed(1)} ${(ex - dx * 0.25).toFixed(1)} ${archY.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
    extraEdges.push({ frm: e.frm, to: e.to, d });
    bypassKeys.add(`${e.frm}->${e.to}`);
    extraIn.add(e.to);
  }

  return {
    bypassKeys,
    scene: {
      ...baseScene,
      nodes: baseScene.nodes.map((n) => (extraIn.has(n.key) ? { ...n, hasIn: true } : n)),
      edges: [...baseScene.edges, ...extraEdges],
    },
  };
}

export function NodeFlowCanvas({
  instance,
  templateVersion,
  mode = 'runtime',
  variant = 'full',
  collapsed = false,
  onToggleCollapse,
  onOpenFullCanvas,
  selectedNodeId,
  onSelectNode,
  focusSignal,
  drawerOpen,
  overrideScene,
  overrideTitle,
  onQuickInsertAfterNode,
  onQuickInsertOnEdge,
}: NodeFlowCanvasProps) {
  const isEditMode = mode === 'edit';
  const isEmbedded = variant === 'embedded';
  const [groupsOn, setGroupsOn] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeKey, setHoveredEdgeKey] = useState<string | null>(null);
  const didMountFullscreenRef = useRef(false);

  const minimapRef = useRef<FlowMinimapHandle | null>(null);
  const minimapWrapRef = useRef<HTMLDivElement | null>(null);
  const zoomValRef = useRef<HTMLSpanElement | null>(null);

  // 计算布局（优先直走 100% 原版 flowkit.layout()；若模板含共线跨列捷径边或成环则安全降级不白屏）
  const { scene, runtimeByKey, bypassKeys, layoutError } = useMemo(() => {
    if (overrideScene) {
      return {
        scene: overrideScene,
        runtimeByKey: {} as ReturnType<typeof buildFlowSpecFromTemplate>['runtimeByKey'],
        bypassKeys: new Set<string>(),
        layoutError: null as string | null,
      };
    }
    const specInstance = isEditMode ? undefined : instance;
    const specName = isEditMode ? templateVersion.id : instance?.code ?? templateVersion.id;
    const adapted = buildFlowSpecFromTemplate(templateVersion, specInstance, specName);

    let detectedError: string | null = null;
    if (isEditMode) {
      const check = validateTemplateVersion(templateVersion, 'node_flow');
      const cycleErr = check.errors.find((e) => e.code === 'DAG_CYCLE' || e.code === 'EDGE_SELF_LOOP');
      if (cycleErr) detectedError = cycleErr.message;
    }

    try {
      const sc = layout(adapted.spec);
      return {
        scene: sc,
        runtimeByKey: adapted.runtimeByKey,
        bypassKeys: new Set<string>(),
        layoutError: detectedError,
      };
    } catch (err) {
      const fallbackError =
        detectedError ?? (err instanceof Error ? `拓扑布局已安全降级：${err.message}` : '拓扑布局已安全降级');
      try {
        const fallback = buildBypassScene(
          adapted.spec.name,
          adapted.spec.title ?? instance?.title ?? templateVersion.id,
          adapted.spec.nodes,
          adapted.spec.edges,
          adapted.spec.frames,
        );
        return {
          scene: fallback.scene,
          runtimeByKey: adapted.runtimeByKey,
          bypassKeys: fallback.bypassKeys,
          layoutError: fallbackError,
        };
      } catch {
        const safeScene: FlowScene = {
          name: adapted.spec.name,
          kicker: '',
          title: adapted.spec.title ?? templateVersion.id,
          meta: '',
          printTitle: '',
          printCols: [],
          w: 600,
          h: 220,
          nodes: [],
          edges: [],
          boxes: [],
          bounds: [],
          collisions: 0,
          crossings: 0,
        };
        return {
          scene: safeScene,
          runtimeByKey: adapted.runtimeByKey,
          bypassKeys: new Set<string>(),
          layoutError: fallbackError,
        };
      }
    }
  }, [overrideScene, templateVersion, instance, isEditMode]);

  const searchByKey = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [k, meta] of Object.entries(runtimeByKey)) {
      out[k] = meta.searchText;
    }
    return out;
  }, [runtimeByKey]);

  const {
    stageRef,
    gridRef,
    sceneRef,
    suppressClickRef,
    apply,
    fit,
    resetView,
    zoomCenter,
    zoomToOne,
    centerWorld,
    centerNode,
    focusLeadingNodes,
    ensureSelectedVisible,
  } = useViewportTransform({
    sceneW: scene.w,
    sceneH: scene.h,
    variant,
    minScale: isEmbedded ? 0.6 : 0.4,
    maxScale: isEmbedded ? 1.5 : 1.8,
    zoomValRef,
    minimapWrapRef,
    onViewportChange: (vp) => {
      const stage = stageRef.current;
      minimapRef.current?.updateViewport(vp, stage?.clientWidth ?? 1, stage?.clientHeight ?? 1);
    },
  });

  // 运行态顶部轻量摘要统计（embedded 态使用）
  const embeddedSummary = useMemo(() => {
    let activeTotal = 0;
    let doneCount = 0;
    let inProgressCount = 0;
    let overdueCount = 0;
    const todayIso = new Date().toISOString().slice(0, 10);
    for (const n of scene.nodes) {
      const ni = runtimeByKey[n.key]?.nodeInstance;
      if (ni && ni.activationState !== 'active') continue;
      activeTotal += 1;
      if (ni?.runStatus === 'completed' || ni?.runStatus === 'overdue_completed') {
        doneCount += 1;
      } else if (ni?.runStatus === 'in_progress') {
        inProgressCount += 1;
      }
      if (
        ni &&
        (ni.runStatus === 'overdue_completed' ||
          (ni.runStatus !== 'completed' && ni.plannedEnd && ni.plannedEnd.slice(0, 10) < todayIso))
      ) {
        overdueCount += 1;
      }
    }
    return { activeTotal, doneCount, inProgressCount, overdueCount };
  }, [scene.nodes, runtimeByKey]);

  // 运行态自动识别默认聚焦目标：优先当前 in_progress（最靠左），全完成则取最后节点，否则取首节点
  const currentFocusNodeId = useMemo(() => {
    if (isEditMode || scene.nodes.length === 0) return undefined;
    const ordered = [...scene.nodes].sort((a, b) => a.layer - b.layer || a.y - b.y);
    const activeEntries = ordered.filter((n) => {
      const ni = runtimeByKey[n.key]?.nodeInstance;
      return !ni || ni.activationState === 'active';
    });
    const inProgress = activeEntries.find(
      (n) => runtimeByKey[n.key]?.nodeInstance?.runStatus === 'in_progress',
    );
    if (inProgress) return inProgress.key;
    const allDone =
      activeEntries.length > 0 &&
      activeEntries.every((n) => runtimeByKey[n.key]?.nodeInstance?.runStatus === 'completed');
    if (allDone) return activeEntries[activeEntries.length - 1]!.key;
    return activeEntries[0]?.key ?? ordered[0]?.key;
  }, [isEditMode, scene.nodes, runtimeByKey]);

  // 首次进入实例 / 切换场景 / 展开折叠（不默认 auto-fit）：
  // - 前台嵌入态：固定 0.9（90%），最左 in_progress 节点置于视口偏左 1/3 处
  // - 前台全图态：固定 0.9（90%），聚焦当前选中或进行中节点
  // - 后台编排态：固定 0.85（85%），左侧 32px 留白且垂直居中（整图更窄则水平居中）
  useEffect(() => {
    if (isEmbedded && collapsed) return;
    const raf = requestAnimationFrame(() => {
      if (!isEditMode && sceneRef.current) {
        const targetId = selectedNodeId ?? currentFocusNodeId;
        if (targetId) {
          const el = sceneRef.current.querySelector<HTMLElement>(
            `[data-id="${CSS.escape(targetId)}"]`,
          );
          if (el) {
            centerNode(el, 0.9, 0.9, isEmbedded ? 1 / 3 : 0.5);
            return;
          }
        }
        focusLeadingNodes(0.9, 32);
        return;
      }
      if (isEditMode) {
        focusLeadingNodes(0.85, 32);
        return;
      }
      resetView();
    });
    return () => cancelAnimationFrame(raf);
  }, [scene.name, isEditMode, isEmbedded, collapsed, currentFocusNodeId, centerNode, focusLeadingNodes, resetView, sceneRef]); // eslint-disable-line react-hooks/exhaustive-deps

  // 监听 resize，保留当前缩放与平移并把选中节点保持在可视区
  useEffect(() => {
    const onResize = () => {
      apply();
      if (selectedNodeId && sceneRef.current) {
        const el = sceneRef.current.querySelector<HTMLElement>(`[data-id="${CSS.escape(selectedNodeId)}"]`);
        if (el) ensureSelectedVisible(el);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [apply, ensureSelectedVisible, sceneRef, selectedNodeId]);

  // 选中节点或抽屉开关变化时，避让抽屉与左下角缩略图
  useEffect(() => {
    if (!selectedNodeId || !sceneRef.current) return;
    const raf = requestAnimationFrame(() => {
      const el = sceneRef.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(selectedNodeId)}"]`);
      if (el) ensureSelectedVisible(el);
    });
    return () => cancelAnimationFrame(raf);
  }, [drawerOpen, selectedNodeId, ensureSelectedVisible, sceneRef]);

  // 外部聚焦信号（如左侧大纲点选、流转跳转）：仅做最小平移确保可见，避免把节点强行拉中产生大片空白
  useEffect(() => {
    if (!focusSignal || !sceneRef.current) return;
    const raf = requestAnimationFrame(() => {
      const el = sceneRef.current?.querySelector<HTMLElement>(
        `[data-id="${CSS.escape(focusSignal.nodeDefId)}"]`,
      );
      if (el) ensureSelectedVisible(el);
    });
    return () => cancelAnimationFrame(raf);
  }, [focusSignal, ensureSelectedVisible, sceneRef]);

  // 全屏状态同步 body.fc-lock（跳过首次挂载，避免覆盖默认的 90% / 85% 初始视角）
  useEffect(() => {
    if (!didMountFullscreenRef.current) {
      didMountFullscreenRef.current = true;
      return;
    }
    document.body.classList.toggle('fc-lock', isFullscreen);
    const raf = requestAnimationFrame(() => {
      if (selectedNodeId && sceneRef.current) {
        const el = sceneRef.current.querySelector<HTMLElement>(`[data-id="${CSS.escape(selectedNodeId)}"]`);
        if (el) ensureSelectedVisible(el);
      }
    });
    return () => {
      cancelAnimationFrame(raf);
      document.body.classList.remove('fc-lock');
    };
  }, [isFullscreen]); // eslint-disable-line react-hooks/exhaustive-deps

  // 键盘导航：← → 按列表顺序切换，↑ ↓ 同列切换，Esc 退出全屏或清除选中
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isFullscreen) setIsFullscreen(false);
        else if (selectedNodeId) onSelectNode(undefined);
        return;
      }
      if (!selectedNodeId) return;
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as Element | null;
      if (t?.closest?.('input, textarea, select')) return;

      let nextKey: string | undefined;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const idx = scene.nodes.findIndex((n) => n.key === selectedNodeId);
        const ni = idx + (e.key === 'ArrowRight' ? 1 : -1);
        if (idx >= 0 && ni >= 0 && ni < scene.nodes.length) {
          nextKey = scene.nodes[ni]!.key;
        }
      } else {
        const cur = scene.nodes.find((n) => n.key === selectedNodeId);
        if (cur) {
          const same = scene.nodes
            .filter((n) => n.layer === cur.layer)
            .sort((a, b) => a.y - b.y);
          const si = same.findIndex((n) => n.key === cur.key);
          const sj = si + (e.key === 'ArrowDown' ? 1 : -1);
          if (si >= 0 && sj >= 0 && sj < same.length) {
            nextKey = same[sj]!.key;
          }
        }
      }

      if (nextKey) {
        e.preventDefault();
        onSelectNode(nextKey);
        requestAnimationFrame(() => {
          const el = sceneRef.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(nextKey!)}"]`);
          if (el) ensureSelectedVisible(el);
        });
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [ensureSelectedVisible, isFullscreen, onSelectNode, scene.nodes, sceneRef, selectedNodeId]);

  const handleStageClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (suppressClickRef.current) {
        suppressClickRef.current = false;
        return;
      }
      // [铁律6] 忽略双击第二次 click，防止双击清除选中
      if (e.detail && e.detail > 1) return;
      const target = e.target as Element | null;
      if (target?.closest?.('.fc-minimap')) return;
      const nodeBtn = target?.closest?.('.fc-node') as HTMLElement | null;
      if (nodeBtn) {
        const id = nodeBtn.getAttribute('data-id');
        if (id) onSelectNode(id);
        return;
      }
      onSelectNode(undefined);
    },
    [onSelectNode, suppressClickRef],
  );

  const handleFocusSelected = useCallback(() => {
    const targetId = selectedNodeId ?? currentFocusNodeId;
    if (!targetId || !sceneRef.current) return;
    const el = sceneRef.current.querySelector<HTMLElement>(`[data-id="${CSS.escape(targetId)}"]`);
    if (el) centerNode(el, isEmbedded ? 0.9 : 0.85, isEditMode ? undefined : 0.9, isEmbedded ? 1 / 3 : 0.5);
  }, [centerNode, currentFocusNodeId, isEditMode, isEmbedded, sceneRef, selectedNodeId]);

  const handleJumpToNode = useCallback(
    (nodeId: string) => {
      onSelectNode(nodeId);
      requestAnimationFrame(() => {
        const el = sceneRef.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(nodeId)}"]`);
        if (el) ensureSelectedVisible(el);
      });
    },
    [ensureSelectedVisible, onSelectNode, sceneRef],
  );

  const hasGroups = scene.boxes.some((b) => b.kind === 'par');

  const canvasTitle =
    overrideTitle ??
    (isEditMode
      ? `编排预览 · ${templateVersion.id}`
      : instance
        ? `${instance.code} ${instance.title}`
        : templateVersion.id);

  // 后台编排态：预先计算每条边的中点，供悬停 ⊕ 快速插入节点按钮定位
  const edgeMidpoints = useMemo(() => {
    if (!isEditMode || !onQuickInsertOnEdge) return [];
    const byKey = new Map(scene.nodes.map((n) => [n.key, n]));
    const items: Array<{ key: string; frm: string; to: string; cx: number; cy: number }> = [];
    for (const edge of scene.edges) {
      const src = byKey.get(edge.frm);
      const dst = byKey.get(edge.to);
      if (!src || !dst) continue;
      const sx = src.x + src.width;
      const sy = src.y + NODE_H / 2;
      const ex = dst.x - PORT_GAP;
      const ey = dst.y + NODE_H / 2;
      items.push({
        key: `${edge.frm}->${edge.to}`,
        frm: edge.frm,
        to: edge.to,
        cx: (sx + ex) / 2,
        cy: (sy + ey) / 2,
      });
    }
    return items;
  }, [isEditMode, onQuickInsertOnEdge, scene.edges, scene.nodes]);

  return (
    <div
      className={`fc-shell${isEmbedded ? ' fc-embedded' : ''}${isEmbedded && collapsed ? ' is-collapsed' : ''}${isFullscreen ? ' fc-full' : ''}`}
      data-variant={variant}
    >
      {isEmbedded ? (
        <div className="fc-embedded-bar">
          <div className="fc-embedded-left">
            {onToggleCollapse && (
              <button
                type="button"
                className="fc-tbtn fc-tbtn-sq"
                onClick={onToggleCollapse}
                aria-expanded={!collapsed}
                aria-label={collapsed ? '展开流程图' : '折叠流程图'}
                title={collapsed ? '展开流程图' : '折叠流程图'}
              >
                {collapsed ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            )}
            <span className="fc-embedded-title">流程节点</span>
            <span className="fc-embedded-stat">
              已完成 <b>{embeddedSummary.doneCount}</b> / {embeddedSummary.activeTotal}
            </span>
            {embeddedSummary.inProgressCount > 0 && (
              <span className="fc-embedded-pill is-prog">
                进行中 {embeddedSummary.inProgressCount}
              </span>
            )}
            {embeddedSummary.overdueCount > 0 && (
              <span className="fc-embedded-pill is-overdue">
                延期 {embeddedSummary.overdueCount}
              </span>
            )}
          </div>
          <div className="fc-embedded-right">
            <div className="fc-embedded-ctl-bar" role="toolbar" aria-label="流程图视图控制">
              {!collapsed && (
                <>
                  <button
                    type="button"
                    className="fc-tbtn fc-tbtn-sq"
                    title="缩小"
                    aria-label="缩小画布"
                    onClick={() => zoomCenter(1 / 1.15)}
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span ref={zoomValRef} className="fc-zoom-val">
                    90%
                  </span>
                  <button
                    type="button"
                    className="fc-tbtn fc-tbtn-sq"
                    title="放大"
                    aria-label="放大画布"
                    onClick={() => zoomCenter(1.15)}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  <span className="fc-vsep" />
                  <button
                    type="button"
                    className="fc-tbtn"
                    disabled={!selectedNodeId && !currentFocusNodeId}
                    onClick={handleFocusSelected}
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    <span>定位当前</span>
                  </button>
                </>
              )}
              {onOpenFullCanvas && (
                <>
                  {!collapsed && <span className="fc-vsep" />}
                  <button
                    type="button"
                    className="fc-tbtn"
                    onClick={onOpenFullCanvas}
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>展开全图</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      ) : (
        !isEditMode && (
          <FlowToolbar
            title={canvasTitle}
            nodes={scene.nodes}
            searchByKey={searchByKey}
            selectedNodeId={selectedNodeId}
            groupsOn={groupsOn}
            onToggleGroups={() => setGroupsOn((v) => !v)}
            hasGroups={hasGroups}
            isFullscreen={isFullscreen}
            onToggleFullscreen={() => setIsFullscreen((v) => !v)}
            zoomValRef={zoomValRef}
            onZoomIn={() => zoomCenter(1.2)}
            onZoomOut={() => zoomCenter(1 / 1.2)}
            onFit={() => fit()}
            onZoomOne={() => zoomToOne()}
            onFocusSelected={handleFocusSelected}
            focusLabel={!selectedNodeId ? '聚焦当前节点' : '聚焦节点'}
            canFocus={Boolean(selectedNodeId || currentFocusNodeId)}
            onJumpToNode={handleJumpToNode}
          />
        )
      )}

      {layoutError && !(isEmbedded && collapsed) && (
        <div
          role="alert"
          className="px-3 py-1.5 bg-red-50 border-b border-red-200 text-red-700 text-[12px] font-medium flex items-center gap-2"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{layoutError}</span>
        </div>
      )}

      {!isEditMode && !isEmbedded && (
        <div className="fc-legend">
          <span className="fc-lg">
            <i className="fc-ldot fc-ldot-exec" /> 执行节点
          </span>
          <span className="fc-lg">
            <i className="fc-ldot fc-ldot-gate" /> 阶段门
          </span>
          <span className="fc-lg">
            <i className="fc-ldot fc-ldot-notstarted" /> 未开始
          </span>
          <span className="fc-lg">
            <i className="fc-ldot fc-ldot-prog" /> 进行中
          </span>
          <span className="fc-lg">
            <i className="fc-ldot fc-ldot-done" /> 已完成
          </span>
          <span className="fc-lg">
            <i className="fc-ldot fc-ldot-overdue" /> 超期
          </span>
          <span className="fc-lg">
            <i className="fc-larw" /> 流转方向
          </span>
          {hasGroups && (
            <span className="fc-lg">
              <i className="fc-lgrp" /> 并行组
            </span>
          )}
        </div>
      )}

      {!(isEmbedded && collapsed) && (
      <div className="fc-body">
        <div className="fc-canvas">
          <div
            ref={stageRef}
            className="fc-stage"
            tabIndex={0}
            aria-label="流程节点画布"
            onClick={handleStageClick}
          >
            <div ref={gridRef} className="fc-grid" />
            <div className="fc-view">
              <div
                ref={sceneRef}
                className={`fc-scene${!groupsOn ? ' no-grp' : ''}`}
                data-w={scene.w}
                data-h={scene.h}
                style={{ width: scene.w, height: scene.h }}
              >
                {/* 中层：并行组虚线框（pointer-events: none） */}
                {scene.boxes.map((b) => (
                  <div
                    key={b.code}
                    className="fc-box fc-group"
                    data-grp={b.code}
                    style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
                  >
                    <span className="fc-box-t">
                      {b.title}
                      {b.sub ? <i>{b.sub}</i> : null}
                    </span>
                  </div>
                ))}

                {/* 底层：SVG 统一跨度五次缓动 S 曲线（L29 极简态统一 #c9cdd4 1.5px） */}
                <svg
                  className="fc-edges"
                  width={scene.w}
                  height={scene.h}
                  viewBox={`0 0 ${scene.w} ${scene.h}`}
                  aria-hidden="true"
                >
                  {scene.edges.map((edge) => {
                    const key = `${edge.frm}->${edge.to}`;
                    const cls = ['fc-eg', bypassKeys.has(key) ? 'is-bypass' : '']
                      .filter(Boolean)
                      .join(' ');
                    return (
                      <g key={key} className={cls} data-from={edge.frm} data-to={edge.to}>
                        <path className="fc-ep" d={edge.d} />
                      </g>
                    );
                  })}
                </svg>

                {/* 上层：34px 节点胶囊（唯一入口箭头由 [data-in="1"]::before 绘制；L29 仅选中节点加蓝框） */}
                {scene.nodes.map((n) => {
                  const rt = runtimeByKey[n.key];
                  const ni = isEditMode ? undefined : rt?.nodeInstance;
                  const isSel = selectedNodeId === n.key;

                  let statusCls = '';
                  if (ni) {
                    if (ni.activationState !== 'active') statusCls = 'is-pruned';
                    else if (ni.isFrozen) statusCls = 'is-st-frozen';
                    else if (ni.runStatus === 'completed') statusCls = 'is-st-completed';
                    else if (ni.runStatus === 'in_progress') statusCls = 'is-st-in_progress';
                    else statusCls = 'is-st-not_started';
                  }

                  const todayIso = new Date().toISOString().slice(0, 10);
                  const isOverdue = Boolean(
                    ni &&
                      ni.activationState === 'active' &&
                      (ni.runStatus === 'overdue_completed' ||
                        (ni.runStatus !== 'completed' &&
                          ni.plannedEnd &&
                          ni.plannedEnd.slice(0, 10) < todayIso)),
                  );

                  const hasSchedule = Boolean(!isEditMode && (ni?.plannedStart || ni?.plannedEnd));
                  const shape: 'capsule' | 'box' = hasSchedule ? 'box' : 'capsule';
                  const progressPct = !ni
                    ? 0
                    : ni.runStatus === 'completed' || ni.runStatus === 'overdue_completed'
                      ? 100
                      : Math.max(0, Math.min(100, ni.progress ?? 0));

                  const cls = [
                    'fc-node',
                    n.kind === 'gate' ? 'fc-gate' : '',
                    n.kind === 'ext' ? 'fc-ext' : '',
                    n.kind === 'entry' ? 'fc-entry' : '',
                    statusCls,
                    isOverdue ? 'is-overdue' : '',
                    isSel ? 'is-sel' : '',
                  ]
                    .filter(Boolean)
                    .join(' ');

                  const titleText = [
                    n.chip ? `${n.chip} ` : '',
                    n.name,
                    rt?.stageCode ? `（${rt.stageCode}）` : '',
                    ni?.activationState === 'deleted_by_user'
                      ? ' · 已手动裁剪'
                      : ni?.activationState === 'inactive_by_condition'
                      ? ' · 条件未激活'
                      : '',
                  ].join('');

                  return (
                    <button
                      key={n.key}
                      type="button"
                      className={cls}
                      data-id={n.key}
                      data-layer={n.layer}
                      data-shape={shape}
                      data-in={n.hasIn ? '1' : undefined}
                      data-grp={n.grp || undefined}
                      title={titleText}
                      style={{ left: n.x, top: n.y, width: n.width }}
                      onMouseEnter={() => {
                        if (isEditMode && onQuickInsertAfterNode) setHoveredNodeId(n.key);
                      }}
                      onMouseLeave={() => {
                        if (isEditMode && onQuickInsertAfterNode) {
                          setHoveredNodeId((cur) => (cur === n.key ? null : cur));
                        }
                      }}
                    >
                      <span className="fc-ndot" />
                      {n.chip ? <span className="fc-ncode">{n.chip}</span> : null}
                      <span className="fc-nname">{n.name}</span>
                      {shape === 'box' && isOverdue ? (
                        <span className="fc-overdue-tag">延期</span>
                      ) : null}
                      {shape === 'box' ? (
                        <span className="fc-node-progress" aria-hidden="true">
                          <i style={{ width: `${progressPct}%` }} />
                        </span>
                      ) : null}
                    </button>
                  );
                })}

                {/* 后台编排态：仅悬停节点时平滑淡入右侧 ⊕ 快速插入后续节点（平时完全隐藏防遮挡） */}
                {isEditMode &&
                  onQuickInsertAfterNode &&
                  scene.nodes.map((n) => {
                    const visible = hoveredNodeId === n.key;
                    return (
                      <div
                        key={`ins-node-${n.key}`}
                        className="absolute z-20 flex items-center justify-center"
                        style={{
                          left: n.x + n.width - 2,
                          top: n.y + NODE_H / 2 - 12,
                          width: 24,
                          height: 24,
                        }}
                        onMouseEnter={() => setHoveredNodeId(n.key)}
                        onMouseLeave={() =>
                          setHoveredNodeId((cur) => (cur === n.key ? null : cur))
                        }
                      >
                        <button
                          type="button"
                          data-insert-node={n.key}
                          aria-label={`在 ${n.name} 后插入节点`}
                          title="在此节点后插入新节点"
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickInsertAfterNode(n.key);
                          }}
                          className={`w-5 h-5 rounded-full flex items-center justify-center border border-[#1f4f8f] bg-white text-[#1f4f8f] shadow-sm transition-all duration-150 hover:bg-[#1f4f8f] hover:text-white ${
                            visible ? 'opacity-100 scale-100 pointer-events-auto' : 'opacity-0 scale-90 pointer-events-none'
                          }`}
                        >
                          <Plus className="w-3 h-3" strokeWidth={2.5} />
                        </button>
                      </div>
                    );
                  })}

                {/* 后台编排态：仅悬停连线中点时平滑淡入 ⊕（热区 16px+，平时完全隐藏不压线） */}
                {isEditMode &&
                  onQuickInsertOnEdge &&
                  edgeMidpoints.map((ep) => {
                    const visible = hoveredEdgeKey === ep.key;
                    return (
                      <div
                        key={`ins-edge-${ep.key}`}
                        className="absolute z-20 flex items-center justify-center"
                        style={{
                          left: ep.cx - 14,
                          top: ep.cy - 14,
                          width: 28,
                          height: 28,
                        }}
                        onMouseEnter={() => setHoveredEdgeKey(ep.key)}
                        onMouseLeave={() =>
                          setHoveredEdgeKey((cur) => (cur === ep.key ? null : cur))
                        }
                      >
                        <button
                          type="button"
                          data-insert-edge={ep.key}
                          aria-label="在此连线插入节点"
                          title="在此连线中插入新节点"
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickInsertOnEdge(ep.frm, ep.to);
                          }}
                          className={`w-5 h-5 rounded-full flex items-center justify-center border border-[#1f4f8f] bg-white text-[#1f4f8f] shadow-sm transition-all duration-150 hover:bg-[#1f4f8f] hover:text-white ${
                            visible ? 'opacity-100 scale-100 pointer-events-auto' : 'opacity-0 scale-90 pointer-events-none'
                          }`}
                        >
                          <Plus className="w-3 h-3" strokeWidth={2.5} />
                        </button>
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* 左下角全图导航迷你图（后台编排态 180×90px 紧凑常驻，前台全图态默认展示） */}
            {!isEmbedded && (
              <FlowMinimap
                ref={minimapRef}
                wrapRef={minimapWrapRef}
                scene={scene}
                selectedNodeId={selectedNodeId}
                onCenterWorld={centerWorld}
                compact={isEditMode}
              />
            )}

            {/* 后台编排态：右下角轻量缩放条（避让左下全图导航与底部居中快捷栏） */}
            {isEditMode && (
              <div
                className="absolute right-3 bottom-3 z-30 flex items-center gap-0.5 h-8 px-1 rounded-[6px] bg-white border border-[rgba(28,31,35,0.08)]"
                style={{ boxShadow: '0 2px 8px rgba(31, 35, 41, 0.08)' }}
                aria-label="画布缩放控件"
              >
                <button
                  type="button"
                  title="缩小"
                  aria-label="缩小画布"
                  onClick={() => zoomCenter(1 / 1.2)}
                  className="w-7 h-7 flex items-center justify-center rounded-[3px] text-[rgba(28,28,35,0.8)] hover:bg-[rgba(46,46,56,0.05)]"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span
                  ref={zoomValRef}
                  className="min-w-[40px] text-center text-[12px] font-medium tabular-nums text-[rgba(28,28,35,0.8)] select-none"
                >
                  85%
                </span>
                <button
                  type="button"
                  title="放大"
                  aria-label="放大画布"
                  onClick={() => zoomCenter(1.2)}
                  className="w-7 h-7 flex items-center justify-center rounded-[3px] text-[rgba(28,28,35,0.8)] hover:bg-[rgba(46,46,56,0.05)]"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <span className="w-px h-4 bg-[rgba(28,31,35,0.08)] mx-1" />
                <button
                  type="button"
                  title="适应全图"
                  aria-label="适应全图"
                  onClick={() => fit()}
                  className="h-7 px-2 flex items-center gap-1 rounded-[3px] text-[12px] font-medium text-[rgba(28,28,35,0.8)] hover:bg-[rgba(46,46,56,0.05)]"
                >
                  <Scan className="w-3.5 h-3.5" />
                  <span>适应</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
