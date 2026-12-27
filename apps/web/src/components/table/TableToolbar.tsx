import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Columns3,
  Layers,
  Lock,
  MoreHorizontal,
  Plus,
  Rows3,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ColumnSource,
  ConditionGroup,
  FieldDef,
  GroupSpec,
  SortSpec,
  User,
} from '@nodeflow/domain';
import { Button, Checkbox, Input, Popover, Select, Switch } from '../ui';
import { FilterBuilderPopover } from './FilterBuilderPopover';
import {
  ROW_HEIGHT_OPTIONS,
  type RowHeightMode,
  type TableColumnMeta,
} from './tableUtils';
import { cn } from '../../lib/utils';

type OpenMenu = 'filter' | 'sort' | 'group' | 'rowHeight' | 'columns' | 'more' | null;

export interface TableToolbarProps {
  columns: TableColumnMeta[];
  hiddenColumnIds: string[];
  columnOrder: string[];
  pinPrimary: boolean;
  rowHeight: RowHeightMode;
  filterTree: ConditionGroup | undefined;
  sorts: SortSpec[];
  groupBy: GroupSpec[];
  searchQuery: string;
  includeTerminated: boolean;
  fieldDefs: readonly FieldDef[];
  users: readonly User[];
  createDisabled: boolean;
  onChangeFilter: (next: ConditionGroup | undefined) => void;
  onChangeSorts: (next: SortSpec[]) => void;
  onChangeGroupBy: (next: GroupSpec[]) => void;
  onChangeSearchQuery: (q: string) => void;
  onToggleColumnHidden: (colId: string, hidden: boolean) => void;
  onMoveColumn: (colId: string, direction: 'up' | 'down') => void;
  onTogglePinPrimary: (pin: boolean) => void;
  onChangeRowHeight: (mode: RowHeightMode) => void;
  onChangeIncludeTerminated: (val: boolean) => void;
  onOpenCreate: () => void;
}

function sourceToId(source: ColumnSource): string {
  if (source.kind === 'field') return `field:${source.fieldKey}`;
  if (source.kind === 'control') return `control:${source.controlKey}`;
  return `relation:${source.fieldKey}:${source.targetFieldKey}`;
}

function idToSource(id: string): ColumnSource | null {
  if (id.startsWith('field:')) {
    return { kind: 'field', fieldKey: id.slice(6) };
  }
  if (id.startsWith('control:')) {
    const key = id.slice(8);
    if (
      key === 'active_nodes' ||
      key === 'node_schedule' ||
      key === 'participants' ||
      key === 'delay_flag' ||
      key === 'latest_comment' ||
      key === 'node_completed_at'
    ) {
      return { kind: 'control', controlKey: key };
    }
  }
  return null;
}

export function TableToolbar({
  columns,
  hiddenColumnIds,
  columnOrder,
  pinPrimary,
  rowHeight,
  filterTree,
  sorts,
  groupBy,
  searchQuery,
  includeTerminated,
  fieldDefs,
  users,
  createDisabled,
  onChangeFilter,
  onChangeSorts,
  onChangeGroupBy,
  onChangeSearchQuery,
  onToggleColumnHidden,
  onMoveColumn,
  onTogglePinPrimary,
  onChangeRowHeight,
  onChangeIncludeTerminated,
  onOpenCreate,
}: TableToolbarProps) {
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [searchOpen, setSearchOpen] = useState(Boolean(searchQuery));

  const toggle = (menu: Exclude<OpenMenu, null>) => {
    setOpenMenu((prev) => (prev === menu ? null : menu));
  };

  const sortableCols = columns.filter((c) => c.sortable);
  const groupableCols = columns.filter((c) => c.groupable);

  // 按当前顺序排列的列（用于列配置面板）
  const orderedColumns = [...columns].sort((a, b) => {
    const ia = columnOrder.indexOf(a.id);
    const ib = columnOrder.indexOf(b.id);
    if (ia === -1 && ib === -1) return 0;
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  const handleAddSort = () => {
    if (sorts.length >= 3) return;
    const first = sortableCols[0];
    if (!first) return;
    onChangeSorts([...sorts, { source: first.source, direction: 'asc' }]);
  };

  const handleAddGroup = () => {
    if (groupBy.length >= 2) return;
    const used = new Set(groupBy.map((g) => sourceToId(g.source)));
    const candidate = groupableCols.find((c) => !used.has(sourceToId(c.source))) ?? groupableCols[0];
    if (!candidate) return;
    onChangeGroupBy([...groupBy, { source: candidate.source, showEmpty: true }]);
  };

  const hiddenSet = new Set(hiddenColumnIds);
  const currentRowHeightLabel =
    ROW_HEIGHT_OPTIONS.find((o) => o.value === rowHeight)?.label ?? '适中';

  return (
    <div className="bg-surface border-b border-border px-4 h-11 min-h-[44px] flex items-center justify-between gap-2 overflow-visible">
      {/* 左侧单行轻量工具按钮（统一 h-7 rounded-[6px] 无框 Ghost 轻按钮，激活态浅蓝底 + 计数角标） */}
      <div className="flex items-center gap-1 min-w-0">
        <FilterBuilderPopover
          open={openMenu === 'filter'}
          onToggle={() => toggle('filter')}
          onClose={() => setOpenMenu((m) => (m === 'filter' ? null : m))}
          filterTree={filterTree}
          onChange={onChangeFilter}
          fieldDefs={fieldDefs}
          users={users}
        />

        {/* 1–3 级排序 */}
        <Popover
          open={openMenu === 'sort'}
          onClose={() => setOpenMenu((m) => (m === 'sort' ? null : m))}
          ariaLabel="多级排序配置"
          panelClassName="w-[360px] max-w-[calc(100vw-2rem)] p-3.5 space-y-3"
          trigger={
            <Button
              variant="ghost"
              size="md"
              onClick={() => toggle('sort')}
              className={cn(
                'h-7 px-2.5 rounded-[6px] text-xs gap-1.5 border-transparent',
                sorts.length > 0 && 'bg-primary-light text-primary hover:bg-primary-light-hover hover:text-primary',
              )}
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span>排序</span>
              {sorts.length > 0 && (
                <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-primary/15 text-primary text-[11px] font-semibold tabular-nums leading-none">
                  {sorts.length}
                </span>
              )}
            </Button>
          }
        >
          <div className="flex items-center justify-between border-b border-border pb-2">
            <div>
              <h3 className="text-sm font-semibold text-ink-0">多级排序（1–3 级）</h3>
              <p className="text-xs text-ink-2">支持系统字段、自定义字段与核心流程控件</p>
            </div>
            {sorts.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="text-xs text-danger hover:bg-danger-bg"
                onClick={() => onChangeSorts([])}
              >
                清空
              </Button>
            )}
          </div>

          <div className="space-y-2">
            {sorts.length === 0 ? (
              <div className="text-xs text-ink-faint py-1">当前未设置排序规则。</div>
            ) : (
              sorts.map((sort, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-ink-2 w-5 shrink-0 tabular-nums">
                    {idx + 1}.
                  </span>
                  <Select
                    aria-label={`第 ${idx + 1} 级排序字段`}
                    value={sourceToId(sort.source)}
                    onChange={(e) => {
                      const nextSource = idToSource(e.target.value);
                      if (!nextSource) return;
                      onChangeSorts(
                        sorts.map((s, i) => (i === idx ? { ...s, source: nextSource } : s)),
                      );
                    }}
                    className="h-8 text-xs flex-1"
                  >
                    {sortableCols.map((col) => (
                      <option key={col.id} value={sourceToId(col.source)}>
                        {col.label}
                      </option>
                    ))}
                  </Select>
                  <Select
                    aria-label={`第 ${idx + 1} 级排序方向`}
                    value={sort.direction}
                    onChange={(e) =>
                      onChangeSorts(
                        sorts.map((s, i) =>
                          i === idx
                            ? { ...s, direction: e.target.value === 'desc' ? 'desc' : 'asc' }
                            : s,
                        ),
                      )
                    }
                    className="h-8 text-xs w-[84px]"
                  >
                    <option value="asc">升序 ↑</option>
                    <option value="desc">降序 ↓</option>
                  </Select>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-ink-faint hover:text-danger"
                    aria-label={`删除第 ${idx + 1} 级排序`}
                    onClick={() => onChangeSorts(sorts.filter((_, i) => i !== idx))}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              ))
            )}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-border">
            <Button
              variant="secondary"
              size="md"
              className="h-8 text-xs"
              disabled={sorts.length >= 3}
              onClick={handleAddSort}
            >
              <Plus className="w-3.5 h-3.5" /> 添加排序
            </Button>
            <Button variant="ghost" size="md" className="h-8 text-xs" onClick={() => setOpenMenu(null)}>
              完成
            </Button>
          </div>
        </Popover>

        {/* 1–2 级分组 */}
        <Popover
          open={openMenu === 'group'}
          onClose={() => setOpenMenu((m) => (m === 'group' ? null : m))}
          ariaLabel="分组配置"
          panelClassName="w-[340px] max-w-[calc(100vw-2rem)] p-3.5 space-y-3"
          trigger={
            <Button
              variant="ghost"
              size="md"
              onClick={() => toggle('group')}
              className={cn(
                'h-7 px-2.5 rounded-[6px] text-xs gap-1.5 border-transparent',
                groupBy.length > 0 && 'bg-primary-light text-primary hover:bg-primary-light-hover hover:text-primary',
              )}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>分组</span>
              {groupBy.length > 0 && (
                <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-primary/15 text-primary text-[11px] font-semibold tabular-nums leading-none">
                  {groupBy.length}
                </span>
              )}
            </Button>
          }
        >
          <div className="flex items-center justify-between border-b border-border pb-2">
            <div>
              <h3 className="text-sm font-semibold text-ink-0">分组汇总（1–2 级）</h3>
              <p className="text-xs text-ink-2">按状态、优先级、单选或延期标识折叠展示</p>
            </div>
            {groupBy.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="text-xs text-danger hover:bg-danger-bg"
                onClick={() => onChangeGroupBy([])}
              >
                取消分组
              </Button>
            )}
          </div>

          <div className="space-y-2">
            {groupBy.length === 0 ? (
              <div className="text-xs text-ink-faint py-1">当前为平铺列表，可添加 1–2 级分组。</div>
            ) : (
              groupBy.map((grp, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-ink-2 w-9 shrink-0">
                    {idx === 0 ? '一级' : '二级'}
                  </span>
                  <Select
                    aria-label={`第 ${idx + 1} 级分组字段`}
                    value={sourceToId(grp.source)}
                    onChange={(e) => {
                      const nextSource = idToSource(e.target.value);
                      if (!nextSource) return;
                      onChangeGroupBy(
                        groupBy.map((g, i) => (i === idx ? { ...g, source: nextSource } : g)),
                      );
                    }}
                    className="h-8 text-xs flex-1"
                  >
                    {groupableCols.map((col) => (
                      <option key={col.id} value={sourceToId(col.source)}>
                        {col.label}
                      </option>
                    ))}
                  </Select>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-ink-faint hover:text-danger"
                    aria-label={`删除第 ${idx + 1} 级分组`}
                    onClick={() => onChangeGroupBy(groupBy.filter((_, i) => i !== idx))}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              ))
            )}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-border">
            <Button
              variant="secondary"
              size="md"
              className="h-8 text-xs"
              disabled={groupBy.length >= 2}
              onClick={handleAddGroup}
            >
              <Plus className="w-3.5 h-3.5" /> 添加分组
            </Button>
            <Button variant="ghost" size="md" className="h-8 text-xs" onClick={() => setOpenMenu(null)}>
              完成
            </Button>
          </div>
        </Popover>

        {/* 查找 */}
        {searchOpen || searchQuery ? (
          <div className="relative flex items-center ml-1">
            <Search className="w-3.5 h-3.5 text-ink-faint absolute left-2 pointer-events-none" />
            <Input
              autoFocus
              aria-label="查找工作项"
              value={searchQuery}
              onChange={(e) => onChangeSearchQuery(e.target.value)}
              placeholder="查找编号或标题…"
              className="h-7 w-[180px] pl-7 pr-7 text-xs rounded-[6px] bg-fill-0 border-transparent focus:bg-surface focus:border-primary"
            />
            <button
              type="button"
              aria-label="清除查找"
              onClick={() => {
                onChangeSearchQuery('');
                setSearchOpen(false);
              }}
              className="absolute right-1.5 w-5 h-5 rounded-[4px] inline-flex items-center justify-center text-ink-faint hover:text-ink-0 hover:bg-fill-1"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        ) : (
          <Button
            variant="ghost"
            size="md"
            onClick={() => setSearchOpen(true)}
            className="h-7 px-2.5 rounded-[6px] text-xs gap-1.5 border-transparent"
          >
            <Search className="w-3.5 h-3.5" />
            <span>查找</span>
          </Button>
        )}
      </div>

      {/* 右侧：行高 / 列设置 / ···（含已终止） / 唯一实心蓝「+ 新建」 */}
      <div className="flex items-center gap-1 shrink-0">
        {/* 行高（4 档：紧凑 40 / 适中 48 / 高 56 / 超高 72） */}
        <Popover
          open={openMenu === 'rowHeight'}
          onClose={() => setOpenMenu((m) => (m === 'rowHeight' ? null : m))}
          align="right"
          ariaLabel="行高设置"
          panelClassName="w-[168px] p-1.5 space-y-0.5"
          trigger={
            <Button
              variant="ghost"
              size="md"
              onClick={() => toggle('rowHeight')}
              className={cn(
                'h-7 px-2.5 rounded-[6px] text-xs gap-1.5 border-transparent',
                rowHeight !== 'standard' && 'bg-primary-light text-primary hover:bg-primary-light-hover hover:text-primary',
              )}
              title={`当前行高：${currentRowHeightLabel}`}
            >
              <Rows3 className="w-3.5 h-3.5" />
              <span>行高</span>
            </Button>
          }
        >
          {ROW_HEIGHT_OPTIONS.map((opt) => {
            const active = rowHeight === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChangeRowHeight(opt.value);
                  setOpenMenu(null);
                }}
                className={cn(
                  'w-full h-8 px-2.5 rounded-[6px] text-xs flex items-center justify-between transition-colors',
                  active
                    ? 'bg-primary-light text-primary font-semibold'
                    : 'text-ink-1 hover:bg-fill-0',
                )}
              >
                <span>{opt.label}</span>
                <span className="text-ink-faint tabular-nums">{opt.minRowHeight}px</span>
              </button>
            );
          })}
        </Popover>

        {/* 列设置 + 冻结首列 */}
        <Popover
          open={openMenu === 'columns'}
          onClose={() => setOpenMenu((m) => (m === 'columns' ? null : m))}
          align="right"
          ariaLabel="列设置"
          panelClassName="w-[288px] max-w-[calc(100vw-2rem)] p-3 space-y-3"
          trigger={
            <Button
              variant="ghost"
              size="md"
              onClick={() => toggle('columns')}
              className={cn(
                'h-7 px-2.5 rounded-[6px] text-xs gap-1.5 border-transparent',
                hiddenColumnIds.length > 0 && 'bg-primary-light text-primary hover:bg-primary-light-hover hover:text-primary',
              )}
            >
              <Columns3 className="w-3.5 h-3.5" />
              <span>列设置</span>
            </Button>
          }
        >
          {/* 冻结首列 */}
          <div className="flex items-center justify-between border-b border-border pb-2.5">
            <div>
              <div className="text-xs font-medium text-ink-0">冻结首列</div>
              <div className="text-xs text-ink-2">横向滚动时固定名称列</div>
            </div>
            <Switch
              checked={pinPrimary}
              onChange={onTogglePinPrimary}
              label="冻结首列"
            />
          </div>

          {/* 列显隐与排序 */}
          <div className="space-y-1 max-h-[260px] overflow-y-auto pr-0.5">
            <div className="text-xs font-medium text-ink-2 pb-1">
              列显隐与顺序
            </div>
            {orderedColumns.map((col, idx) => {
              const hidden = hiddenSet.has(col.id);
              const isPrimary = Boolean(col.isPrimary);
              return (
                  <div
                  key={col.id}
                  className="flex items-center justify-between gap-2 px-1.5 py-1 rounded-[6px] hover:bg-fill-0"
                >
                  <Checkbox
                    checked={!hidden}
                    disabled={isPrimary}
                    onChange={(checked) => onToggleColumnHidden(col.id, !checked)}
                    label={col.label}
                  >
                    <span className={cn('text-xs', isPrimary && 'font-medium')}>
                      {col.label}
                    </span>
                  </Checkbox>
                  {!isPrimary && (
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={idx <= 1}
                        aria-label={`上移列 ${col.label}`}
                        onClick={() => onMoveColumn(col.id, 'up')}
                        className="h-6 w-6 rounded-[6px] hover:bg-fill-1 inline-flex items-center justify-center text-ink-2 disabled:opacity-30"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx >= orderedColumns.length - 1}
                        aria-label={`下移列 ${col.label}`}
                        onClick={() => onMoveColumn(col.id, 'down')}
                        className="h-6 w-6 rounded-[6px] hover:bg-fill-1 inline-flex items-center justify-center text-ink-2 disabled:opacity-30"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Popover>

        {/* 更多（收纳「含已终止」等低频开关，避免挤占工具栏） */}
        <Popover
          open={openMenu === 'more'}
          onClose={() => setOpenMenu((m) => (m === 'more' ? null : m))}
          align="right"
          ariaLabel="更多表格选项"
          panelClassName="w-[216px] p-2.5 space-y-2"
          trigger={
            <Button
              variant="ghost"
              size="icon"
              onClick={() => toggle('more')}
              aria-label="更多操作"
              title="更多操作（含已终止等）"
              className={cn(
                'h-7 w-7 rounded-[6px] text-ink-2 hover:text-ink-0 border-transparent',
                includeTerminated && 'bg-primary-light text-primary hover:bg-primary-light-hover hover:text-primary',
              )}
            >
              <MoreHorizontal className="w-4 h-4" />
            </Button>
          }
        >
          <div className="flex items-center justify-between gap-2 px-1 py-0.5">
            <Checkbox
              checked={includeTerminated}
              onChange={onChangeIncludeTerminated}
              label="含已终止"
            >
              <span className="text-xs text-ink-1">包含已终止实例</span>
            </Checkbox>
          </div>
        </Popover>

        <span className="h-4 w-px bg-border mx-1" aria-hidden="true" />

        {createDisabled ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium px-2.5 h-7 rounded-[6px] bg-fill-0 text-ink-2">
            <Lock className="w-3 h-3" /> 已停用
          </span>
        ) : (
          <Button variant="primary" size="md" onClick={onOpenCreate} className="h-7 px-3 rounded-[6px] text-xs gap-1.5">
            <Plus className="w-3.5 h-3.5" />
            <span>新建</span>
          </Button>
        )}
      </div>
    </div>
  );
}
