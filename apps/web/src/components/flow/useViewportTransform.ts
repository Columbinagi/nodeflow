/**
 * useViewportTransform.ts — 移植自 template.html L517–L613 & L1206–L1258
 *
 * 铁律注释：
 * - [铁律5] CSS zoom + 平移补偿：平移量必须除以缩放倍率（translate(tx/s, ty/s)）；
 *           全局唯一 MIN_S = 0.12、MAX_S = 2.4；普通点选只平移不改缩放，聚焦选中才提到 ≥ 0.85。
 * - [铁律6] 指针捕获与双击防护：pointerdown 不提前 setPointerCapture，位移 > 5px 才捕获；
 *           拦截 selectstart / dragstart；stage 点击忽略 e.detail > 1。
 * - [铁律8] 抽屉展开/收起调用 ensureSelectedVisible 拉回可视区并避让左下角缩略图；
 *           长链首开默认缩放上限 0.8。
 * - [铁律10] 高频 pan / zoom 变换走 ref 直写 DOM style.zoom / style.transform（零每帧 React re-render）。
 */

import { useCallback, useEffect, useRef } from 'react';
import { NODE_H } from '@nodeflow/domain';

export const MIN_S = 0.12;
export const MAX_S = 2.4;

export interface ViewportTransformState {
  s: number;
  tx: number;
  ty: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export interface UseViewportTransformOptions {
  sceneW: number;
  sceneH: number;
  variant?: 'full' | 'embedded';
  minScale?: number;
  maxScale?: number;
  onViewportChange?: (vp: ViewportTransformState) => void;
  zoomValRef?: React.RefObject<HTMLSpanElement | null>;
  minimapWrapRef?: React.RefObject<HTMLDivElement | null>;
}

export function useViewportTransform({
  sceneW,
  sceneH,
  variant = 'full',
  minScale = MIN_S,
  maxScale = MAX_S,
  onViewportChange,
  zoomValRef,
  minimapWrapRef,
}: UseViewportTransformOptions) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<ViewportTransformState>({ s: 0.9, tx: 32, ty: 18 });
  const suppressClickRef = useRef(false);

  const dimsRef = useRef({ sceneW, sceneH });
  dimsRef.current = { sceneW, sceneH };

  const minScaleRef = useRef(minScale);
  minScaleRef.current = minScale;

  const maxScaleRef = useRef(maxScale);
  maxScaleRef.current = maxScale;

  const variantRef = useRef(variant);
  variantRef.current = variant;

  const onVpChangeRef = useRef(onViewportChange);
  onVpChangeRef.current = onViewportChange;

  const updateGrid = useCallback(() => {
    // 已移除点阵背景纹理，保持纯净白底画布
  }, []);

  const apply = useCallback(() => {
    const sc = sceneRef.current;
    const st = stateRef.current;
    if (sc) {
      // [铁律5] 平移用 transform（除以 zoom 抵消缩放）；缩放用 CSS zoom 触发布局重排，放大后文字/边框矢量清晰
      sc.style.transform = `translate(${(st.tx / st.s).toFixed(2)}px,${(st.ty / st.s).toFixed(2)}px)`;
      sc.style.zoom = String(st.s);
    }
    if (zoomValRef?.current) {
      zoomValRef.current.textContent = `${Math.round(st.s * 100)}%`;
    }
    updateGrid();
    onVpChangeRef.current?.({ s: st.s, tx: st.tx, ty: st.ty });
  }, [updateGrid, zoomValRef]);

  const fit = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return false;
    const vw = stage.clientWidth;
    const vh = stage.clientHeight;
    const { sceneW: W, sceneH: H } = dimsRef.current;
    if (!vw || !vh || !W || !H) return false;
    const pad = 18;
    const s = clamp(Math.min((vw - pad * 2) / W, (vh - pad * 2) / H), minScaleRef.current, 1);
    stateRef.current = {
      s,
      tx: Math.round((vw - W * s) / 2),
      ty: Math.round((vh - H * s) / 2),
    };
    apply();
    return true;
  }, [apply]);

  const resetView = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return false;
    const vw = stage.clientWidth;
    const vh = stage.clientHeight;
    const { sceneW: W, sceneH: H } = dimsRef.current;
    if (!vw || !vh || !W || !H) return false;
    const pad = 18;
    const sFit = Math.min((vw - pad * 2) / W, (vh - pad * 2) / H);
    if (sFit >= 0.72) return fit();
    // [铁律8] 长单行链初始打开倍率上限 0.8，保持文字清晰可读
    const s = clamp(Math.min((vh - pad * 2) / H, 0.8), minScaleRef.current, 1);
    stateRef.current = {
      s,
      tx: pad,
      ty: Math.round((vh - H * s) / 2),
    };
    apply();
    return true;
  }, [apply, fit]);

  const zoomToAt = useCallback(
    (mx: number, my: number, targetS: number) => {
      const st = stateRef.current;
      const ns = clamp(targetS, minScaleRef.current, maxScaleRef.current);
      const k = ns / st.s;
      stateRef.current = {
        s: ns,
        tx: mx - (mx - st.tx) * k,
        ty: my - (my - st.ty) * k,
      };
      apply();
    },
    [apply],
  );

  const zoomAt = useCallback(
    (mx: number, my: number, factor: number) => {
      zoomToAt(mx, my, stateRef.current.s * factor);
    },
    [zoomToAt],
  );

  const zoomCenter = useCallback(
    (factor: number) => {
      const stage = stageRef.current;
      if (!stage) return;
      zoomAt(stage.clientWidth / 2, stage.clientHeight / 2, factor);
    },
    [zoomAt],
  );

  const zoomToOne = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    zoomToAt(stage.clientWidth / 2, stage.clientHeight / 2, 1);
  }, [zoomToAt]);

  const centerWorld = useCallback(
    (wx: number, wy: number) => {
      const stage = stageRef.current;
      if (!stage) return;
      const st = stateRef.current;
      stateRef.current = {
        s: st.s,
        tx: Math.round(stage.clientWidth / 2 - wx * st.s),
        ty: Math.round(stage.clientHeight / 2 - wy * st.s),
      };
      apply();
    },
    [apply],
  );

  const centerNode = useCallback(
    (nodeEl: HTMLElement | null, minZoom = 0, exactZoom?: number, anchorXFraction = 0.5) => {
      const stage = stageRef.current;
      if (!nodeEl || !stage) return;
      const st = stateRef.current;
      const floor = minScaleRef.current;
      const ceil = maxScaleRef.current;
      const s =
        exactZoom !== undefined
          ? clamp(exactZoom, floor, ceil)
          : minZoom && st.s < minZoom
            ? clamp(minZoom, floor, ceil)
            : st.s;
      const w = parseFloat(nodeEl.style.width) || 100;
      const wx = (parseFloat(nodeEl.style.left) || 0) + w / 2;
      const wy = (parseFloat(nodeEl.style.top) || 0) + NODE_H / 2;
      stateRef.current = {
        s,
        tx: Math.round(stage.clientWidth * anchorXFraction - wx * s),
        ty: Math.round(stage.clientHeight / 2 - wy * s),
      };
      apply();
    },
    [apply],
  );

  /** 将画布左上方首批节点以固定初始倍率定位：整图放得下则水平居中，否则从左侧留白开始展示 */
  const focusLeadingNodes = useCallback(
    (targetScale = 0.85, leftPad = 32) => {
      const stage = stageRef.current;
      if (!stage) return false;
      const vw = stage.clientWidth;
      const vh = stage.clientHeight;
      const { sceneW: W, sceneH: H } = dimsRef.current;
      if (!vw || !vh || !W || !H) return false;
      const s = clamp(targetScale, minScaleRef.current, maxScaleRef.current);
      const tx = W * s + leftPad * 2 <= vw ? Math.round((vw - W * s) / 2) : leftPad;
      const ty = Math.round((vh - H * s) / 2);
      stateRef.current = { s, tx, ty };
      apply();
      return true;
    },
    [apply],
  );

  /** [铁律8] 抽屉展开 / 收起会改变可见宽度：把选中节点拉回可视区（不改缩放，并避开左下角缩略图） */
  const ensureSelectedVisible = useCallback(
    (nodeEl: HTMLElement | null) => {
      const stage = stageRef.current;
      if (!nodeEl || !stage) return;
      const sr = stage.getBoundingClientRect();
      const nr = nodeEl.getBoundingClientRect();
      const pad = 24;
      let dx = 0;
      let dy = 0;
      if (nr.right > sr.right - pad) dx = Math.round(sr.right - pad - nr.right);
      else if (nr.left < sr.left + pad) dx = Math.round(sr.left + pad - nr.left);
      if (nr.bottom > sr.bottom - pad) dy = Math.round(sr.bottom - pad - nr.bottom);
      else if (nr.top < sr.top + pad) dy = Math.round(sr.top + pad - nr.top);

      const st = stateRef.current;
      let nextTx = st.tx + dx;
      let nextTy = st.ty + dy;

      const mmWrap = minimapWrapRef?.current;
      if (
        mmWrap &&
        !mmWrap.classList.contains('is-collapsed') &&
        window.getComputedStyle(mmWrap).display !== 'none'
      ) {
        const mr = mmWrap.getBoundingClientRect();
        const nx = nr.left + dx;
        const ny = nr.top + dy;
        if (
          nx < mr.right + 10 &&
          nx + nr.width > mr.left - 10 &&
          ny + nr.height > mr.top - 10 &&
          ny < mr.bottom + 10
        ) {
          nextTy += Math.round(mr.top - 16 - (ny + nr.height));
        }
      }

      if (nextTx !== st.tx || nextTy !== st.ty) {
        stateRef.current = { ...st, tx: nextTx, ty: nextTy };
      }
      apply();
    },
    [apply, minimapWrapRef],
  );

  // [铁律6] 绑定指针拖拽（>5px 阈值后才捕获指针）、滚轮缩放、禁止文本选中与原生拖放
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    let drag: {
      x: number;
      y: number;
      tx: number;
      ty: number;
      moved: boolean;
      pid: number;
    } | null = null;

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const target = e.target as Element | null;
      if (target?.closest?.('.fc-minimap')) return;
      suppressClickRef.current = false;
      drag = {
        x: e.clientX,
        y: e.clientY,
        tx: stateRef.current.tx,
        ty: stateRef.current.ty,
        moved: false,
        pid: e.pointerId,
      };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 5) {
        drag.moved = true;
        stage.classList.add('is-drag');
        // 只在真正开始拖动后才捕获指针，避免 click 目标变成 stage 而点不中节点
        try {
          stage.setPointerCapture?.(drag.pid);
        } catch {
          // ignore
        }
      }
      if (drag.moved) {
        stateRef.current = {
          ...stateRef.current,
          tx: drag.tx + dx,
          ty: drag.ty + dy,
        };
        apply();
      }
    };

    const endDrag = () => {
      if (!drag) return;
      if (drag.moved) suppressClickRef.current = true;
      stage.classList.remove('is-drag');
      drag = null;
    };

    const onWheel = (e: WheelEvent) => {
      // Ctrl/Cmd + 滚轮（或 Mac 触控板双指捏合）：以指针为中心连续缩放
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const r = stage.getBoundingClientRect();
        const factor = clamp(Math.exp(-e.deltaY * 0.01), 0.8, 1.25);
        zoomAt(e.clientX - r.left, e.clientY - r.top, factor);
        return;
      }

      if (variantRef.current === 'embedded') {
        // 前台嵌入式流程带：仅横向滚动或 Shift+滚轮时拦截并水平平移，纯竖向滚轮透传给详情页表单
        const isHorizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
        if (isHorizontal || e.shiftKey) {
          e.preventDefault();
          const dx = e.shiftKey ? e.deltaX || e.deltaY : e.deltaX;
          stateRef.current = {
            ...stateRef.current,
            tx: stateRef.current.tx - dx,
          };
          apply();
        }
        return;
      }

      // 全屏/后台编排模式：普通滚轮直接二维平移
      e.preventDefault();
      stateRef.current = {
        ...stateRef.current,
        tx: stateRef.current.tx - e.deltaX,
        ty: stateRef.current.ty - e.deltaY,
      };
      apply();
    };

    const preventDefault = (e: Event) => e.preventDefault();

    stage.addEventListener('pointerdown', onPointerDown);
    stage.addEventListener('pointermove', onPointerMove);
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);
    stage.addEventListener('wheel', onWheel, { passive: false });
    stage.addEventListener('selectstart', preventDefault);
    stage.addEventListener('dragstart', preventDefault);

    return () => {
      stage.removeEventListener('pointerdown', onPointerDown);
      stage.removeEventListener('pointermove', onPointerMove);
      stage.removeEventListener('pointerup', endDrag);
      stage.removeEventListener('pointercancel', endDrag);
      stage.removeEventListener('wheel', onWheel);
      stage.removeEventListener('selectstart', preventDefault);
      stage.removeEventListener('dragstart', preventDefault);
    };
  }, [apply, zoomAt]);

  return {
    stageRef,
    gridRef,
    sceneRef,
    stateRef,
    suppressClickRef,
    apply,
    fit,
    resetView,
    zoomAt,
    zoomToAt,
    zoomCenter,
    zoomToOne,
    centerWorld,
    centerNode,
    focusLeadingNodes,
    ensureSelectedVisible,
  };
}
