/**
 * FlowToolbar.tsx — 节点流工具栏（L29 已移除冗余「关联范围」分段切换，保留搜索/分组框/缩放/适应全图/1:1/聚焦/全屏）
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Group,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Scan,
  Search,
} from 'lucide-react';
import type { SceneNode } from '@nodeflow/domain';
import type { HighlightScope } from './graphTraversal';

export interface FlowToolbarProps {
  title: string;
  nodes: readonly SceneNode[];
  searchByKey: Record<string, string>;
  selectedNodeId?: string;
  /** @deprecated L29 已移除工具栏关联范围切换，保留为可选 prop 以兼容旧调用方 */
  highlightScope?: HighlightScope;
  /** @deprecated L29 已移除工具栏关联范围切换，保留为可选 prop 以兼容旧调用方 */
  onHighlightScopeChange?: (scope: HighlightScope) => void;
  groupsOn: boolean;
  onToggleGroups: () => void;
  hasGroups: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  zoomValRef: React.RefObject<HTMLSpanElement | null>;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  onZoomOne: () => void;
  onFocusSelected: () => void;
  focusLabel?: string;
  canFocus?: boolean;
  onJumpToNode: (nodeId: string) => void;
}

export function FlowToolbar({
  title,
  nodes,
  searchByKey,
  selectedNodeId,
  groupsOn,
  onToggleGroups,
  hasGroups,
  isFullscreen,
  onToggleFullscreen,
  zoomValRef,
  onZoomIn,
  onZoomOut,
  onFit,
  onZoomOne,
  onFocusSelected,
  focusLabel = '聚焦',
  canFocus,
  onJumpToNode,
}: FlowToolbarProps) {
  const [query, setQuery] = useState('');
  const [popOpen, setPopOpen] = useState(false);
  const [curIdx, setCurIdx] = useState(0);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const selectedIndex = useMemo(
    () => (selectedNodeId ? nodes.findIndex((n) => n.key === selectedNodeId) : -1),
    [nodes, selectedNodeId],
  );
  const selectedNode = selectedIndex >= 0 ? nodes[selectedIndex] : undefined;

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return { total: nodes.length, items: nodes.slice(0, 12) };
    const hits = nodes.filter((n) => {
      const hay = `${n.chip} ${n.name} ${searchByKey[n.key] ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
    const codeFirst = new Set(
      hits
        .filter((n) => {
          const s = `${n.chip} ${n.name}`.toLowerCase();
          return s.startsWith(q) || s.includes(` ${q}`);
        })
        .map((n) => n.key),
    );
    hits.sort((a, b) => (codeFirst.has(a.key) ? 0 : 1) - (codeFirst.has(b.key) ? 0 : 1));
    return { total: hits.length, items: hits.slice(0, 12) };
  }, [nodes, query, searchByKey]);

  useEffect(() => {
    setCurIdx(0);
  }, [query]);

  // 点击搜索框外部收起弹层
  useEffect(() => {
    if (!popOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (boxRef.current && e.target instanceof Node && !boxRef.current.contains(e.target)) {
        setPopOpen(false);
      }
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, [popOpen]);

  const jumpIdx = (idx: number) => {
    const n = matches.items[idx];
    if (!n) return;
    setPopOpen(false);
    onJumpToNode(n.key);
  };

  const hasSel = Boolean(selectedNodeId);

  return (
    <div className="fc-toolbar">
      <div className="fc-cur">
        <b>{title}</b>
        <span>
          {selectedNode
            ? `已选 ${selectedNode.chip ? `${selectedNode.chip} ` : ''}${selectedNode.name} · 第 ${selectedIndex + 1}/${nodes.length} 节点（画布聚焦时 ← → 切换）`
            : '拖拽平移 · 滚轮缩放 · 搜索定位 · 点节点看右侧详情与操作'}
        </span>
      </div>

      <div className="fc-tools">
        {/* 自包含搜索定位 */}
        <div className="fc-searchbox" ref={boxRef}>
          <div className="fc-searchbox-in">
            <Search className="fc-ic-search" />
            <input
              type="text"
              className="fc-search-input"
              placeholder="搜索节点编号 / 名称 / 内容…"
              value={query}
              aria-expanded={popOpen}
              onFocus={() => setPopOpen(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!popOpen) setPopOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!popOpen) setPopOpen(true);
                  if (!matches.items.length) return;
                  const next =
                    (curIdx + (e.key === 'ArrowDown' ? 1 : -1) + matches.items.length) %
                    matches.items.length;
                  setCurIdx(next);
                  const curEl = listRef.current?.querySelectorAll('.fc-sr-item')[next];
                  curEl?.scrollIntoView?.({ block: 'nearest' });
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!popOpen) setPopOpen(true);
                  else jumpIdx(curIdx);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setQuery('');
                  setPopOpen(false);
                }
              }}
            />
          </div>

          <div className="fc-search-pop" hidden={!popOpen}>
            <div className="fc-search-meta">
              <span>
                {!query.trim()
                  ? `当前视图共 ${nodes.length} 个节点（输入关键字过滤）`
                  : matches.total
                  ? `匹配 ${matches.total} 个节点${matches.total > 12 ? '（显示前 12 个）' : ''}`
                  : '无匹配节点'}
              </span>
              <span>↑↓ 选择 · Enter 定位</span>
            </div>
            <div className="fc-search-list" ref={listRef}>
              {matches.items.length === 0 ? (
                <div className="fc-sr-empty">无匹配节点</div>
              ) : (
                matches.items.map((n, i) => (
                  <button
                    key={n.key}
                    type="button"
                    className={`fc-sr-item${i === curIdx ? ' is-cur' : ''}`}
                    onClick={() => jumpIdx(i)}
                  >
                    <span className="fc-sr-code">{n.chip || `第${n.layer}列`}</span>
                    <span className="fc-sr-name">{n.name}</span>
                    <span className="fc-sr-sub">第 {n.layer} 列</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>

        <span className="fc-vsep" />

        {hasGroups && (
          <button
            type="button"
            className={`fc-tbtn fc-tbtn-tgl${groupsOn ? ' is-on' : ''}`}
            aria-pressed={groupsOn}
            title="显示/隐藏并行组虚线框"
            onClick={onToggleGroups}
          >
            <Group className="fc-ic w-3.5 h-3.5" />
            <span>分组框</span>
          </button>
        )}

        <span className="fc-vsep" />

        <button type="button" className="fc-tbtn fc-tbtn-sq" title="缩小" onClick={onZoomOut}>
          <Minus className="fc-ic w-3.5 h-3.5" />
        </button>
        <span className="fc-zoom-val" ref={zoomValRef}>
          80%
        </span>
        <button type="button" className="fc-tbtn fc-tbtn-sq" title="放大" onClick={onZoomIn}>
          <Plus className="fc-ic w-3.5 h-3.5" />
        </button>
        <button type="button" className="fc-tbtn" title="适应全图" onClick={onFit}>
          <Scan className="fc-ic w-3.5 h-3.5" />
          <span>适应全图</span>
        </button>
        <button type="button" className="fc-tbtn" title="1:1 缩放" onClick={onZoomOne}>
          1:1
        </button>
        <button
          type="button"
          className="fc-tbtn"
          title={focusLabel}
          disabled={canFocus !== undefined ? !canFocus : !hasSel}
          onClick={onFocusSelected}
        >
          <Crosshair className="fc-ic w-3.5 h-3.5" />
          <span>{focusLabel}</span>
        </button>
        <button
          type="button"
          className="fc-tbtn"
          title={isFullscreen ? '退出全屏' : '全屏画布'}
          onClick={onToggleFullscreen}
        >
          {isFullscreen ? (
            <Minimize2 className="fc-ic w-3.5 h-3.5" />
          ) : (
            <Maximize2 className="fc-ic w-3.5 h-3.5" />
          )}
          <span>{isFullscreen ? '退出全屏' : '全屏'}</span>
        </button>
      </div>
    </div>
  );
}
