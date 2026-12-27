/**
 * FlowMinimap.tsx — 移植自 template.html L615–L770
 * 左下角等高色块缩略图（支持视口框直写 ref 更新、选中标记、折叠与拖拽定位）
 */

import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { NODE_H, type FlowScene } from '@nodeflow/domain';
import type { ViewportTransformState } from './useViewportTransform';

export interface FlowMinimapHandle {
  updateViewport: (vp: ViewportTransformState, stageW: number, stageH: number) => void;
}

export interface FlowMinimapProps {
  scene: FlowScene;
  selectedNodeId?: string;
  onCenterWorld: (wx: number, wy: number) => void;
  wrapRef?: React.RefObject<HTMLDivElement | null>;
  compact?: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export const FlowMinimap = forwardRef<FlowMinimapHandle, FlowMinimapProps>(function FlowMinimap(
  { scene, selectedNodeId, onCenterWorld, wrapRef, compact = false },
  ref,
) {
  const [collapsed, setCollapsed] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const vpRectRef = useRef<SVGRectElement | null>(null);
  const draggingRef = useRef(false);

  const map = useMemo(() => {
    const W = Math.max(1, scene.w);
    const H = Math.max(1, scene.h);
    const mw = compact ? 180 : 280;
    const mh = compact ? 90 : H < 140 ? 38 : clamp(Math.round(H / 7), 60, 108);
    const ox = 6;
    const oy = 5;
    const pw = mw - 12;
    const ph = mh - 10;
    const nh = H > 400 ? 3 : 4;

    // 列重心干线
    const byLayer = new Map<number, { sx: number; sy: number; c: number }>();
    for (const n of scene.nodes) {
      const entry = byLayer.get(n.layer) ?? { sx: 0, sy: 0, c: 0 };
      entry.sx += n.x + n.width / 2;
      entry.sy += n.y + NODE_H / 2;
      entry.c++;
      byLayer.set(n.layer, entry);
    }
    const spinePoints = [...byLayer.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, b]) => `${(ox + (b.sx / b.c / W) * pw).toFixed(2)},${(oy + (b.sy / b.c / H) * ph).toFixed(2)}`)
      .join(' ');

    const nodes = scene.nodes.map((n) => {
      const cx = n.x + n.width / 2;
      const cy = n.y + NODE_H / 2;
      const nw = clamp((n.width / W) * pw, 2.4, 14);
      let cls = 'fc-mm-n';
      if (n.kind === 'gate') cls += ' fc-mm-gate';
      else if (n.kind === 'ext') cls += ' fc-mm-ext';
      else if (n.kind === 'entry') cls += ' fc-mm-entry';
      return {
        key: n.key,
        x: ox + (cx / W) * pw - nw / 2,
        y: oy + (cy / H) * ph - nh / 2,
        w: nw,
        h: nh,
        cls,
      };
    });

    const groups = scene.boxes
      .filter((b) => b.kind === 'par')
      .map((g) => ({
        key: g.code,
        x: ox + (g.x / W) * pw,
        y: oy + (g.y / H) * ph,
        w: Math.max(3, (g.w / W) * pw),
        h: Math.max(5, (g.h / H) * ph),
      }));

    return { mw, mh, ox, oy, pw, ph, W, H, spinePoints, nodes, groups };
  }, [scene]);

  useImperativeHandle(
    ref,
    () => ({
      updateViewport(vp, stageW, stageH) {
        const rect = vpRectRef.current;
        if (!rect) return;
        const vw = stageW || 1;
        const vh = stageH || 1;
        const wx0 = -vp.tx / vp.s;
        const wy0 = -vp.ty / vp.s;
        const ww = vw / vp.s;
        const wh = vh / vp.s;
        const x0 = clamp(wx0, 0, map.W);
        const x1 = clamp(wx0 + ww, 0, map.W);
        const y0 = clamp(wy0, 0, map.H);
        const y1 = clamp(wy0 + wh, 0, map.H);
        rect.setAttribute('x', (map.ox + (x0 / map.W) * map.pw).toFixed(2));
        rect.setAttribute('y', (map.oy + (y0 / map.H) * map.ph).toFixed(2));
        rect.setAttribute('width', Math.max(2, ((x1 - x0) / map.W) * map.pw).toFixed(2));
        rect.setAttribute('height', Math.max(2, ((y1 - y0) / map.H) * map.ph).toFixed(2));
      },
    }),
    [map],
  );

  const selectedMm = selectedNodeId ? map.nodes.find((n) => n.key === selectedNodeId) : undefined;

  const centerFromEvent = (e: React.PointerEvent) => {
    if (collapsed) return;
    const svg = svgRef.current;
    if (!svg) return;
    const r = svg.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const px = ((e.clientX - r.left) / r.width) * map.mw;
    const py = ((e.clientY - r.top) / r.height) * map.mh;
    const wx = clamp((px - map.ox) / map.pw, 0, 1) * map.W;
    const wy = clamp((py - map.oy) / map.ph, 0, 1) * map.H;
    onCenterWorld(wx, wy);
  };

  return (
    <div
      ref={wrapRef}
      className={`fc-minimap${collapsed ? ' is-collapsed' : ''}`}
      onPointerDown={(e) => {
        if ((e.target as Element).closest?.('.fc-mm-tgl')) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        draggingRef.current = true;
        centerFromEvent(e);
        try {
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        } catch {
          // ignore
        }
      }}
      onPointerMove={(e) => {
        if (draggingRef.current) centerFromEvent(e);
      }}
      onPointerUp={() => {
        draggingRef.current = false;
      }}
      onPointerCancel={() => {
        draggingRef.current = false;
      }}
    >
      <div className="fc-mm-bar">
        <span>全图导航</span>
        <button
          type="button"
          className="fc-mm-tgl"
          aria-expanded={!collapsed}
          title={collapsed ? '展开全图导航' : '收起全图导航'}
          onClick={(e) => {
            e.stopPropagation();
            setCollapsed((v) => !v);
          }}
        >
          <ChevronDown className="fc-ic w-3.5 h-3.5" />
        </button>
      </div>

      <svg
        ref={svgRef}
        className="fc-mm"
        width={map.mw}
        height={map.mh}
        viewBox={`0 0 ${map.mw} ${map.mh}`}
        style={{ width: map.mw, height: map.mh }}
      >
        {map.groups.map((g) => (
          <rect
            key={g.key}
            x={g.x}
            y={g.y}
            width={g.w}
            height={g.h}
            rx={2}
            className="fc-mm-box"
          />
        ))}
        {map.spinePoints && <polyline points={map.spinePoints} className="fc-mm-spine" />}
        {map.nodes.map((n) => (
          <rect
            key={n.key}
            x={n.x}
            y={n.y}
            width={n.w}
            height={n.h}
            rx={1}
            className={n.cls}
          />
        ))}
        {selectedMm && (
          <rect
            x={selectedMm.x - 0.8}
            y={selectedMm.y - 0.8}
            width={selectedMm.w + 1.6}
            height={selectedMm.h + 1.6}
            rx={1.5}
            className="fc-mm-sel"
          />
        )}
        <rect ref={vpRectRef} className="fc-mm-vp" rx={2} x={0} y={0} width={20} height={10} />
      </svg>
    </div>
  );
});
