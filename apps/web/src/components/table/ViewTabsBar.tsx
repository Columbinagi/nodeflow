import { useState } from 'react';
import {
  Columns3,
  Copy,
  CopyPlus,
  GanttChart,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Table2,
  Trash2,
} from 'lucide-react';
import type { ViewDef } from '@nodeflow/domain';
import { Button, Dialog, Input, Select } from '../ui';
import { cn } from '../../lib/utils';

export type SupportedViewMode = 'table' | 'kanban' | 'gantt';

function ViewModeIcon({ mode, className }: { mode: ViewDef['viewMode']; className?: string }) {
  if (mode === 'kanban') return <Columns3 className={className} />;
  if (mode === 'gantt') return <GanttChart className={className} />;
  return <Table2 className={className} />;
}

export interface ViewTabsBarProps {
  views: ViewDef[];
  activeViewId: string;
  activeViewMode: SupportedViewMode;
  hasUnsavedPublicChanges: boolean;
  hasPersonalTweaks: boolean;
  onSelectView: (viewId: string) => void;
  onChangeViewMode: (mode: SupportedViewMode) => Promise<void>;
  onCreateView: (
    name: string,
    viewKind: 'condition' | 'fixed',
    viewMode: SupportedViewMode,
  ) => Promise<void>;
  onRenameView: (viewId: string, name: string) => Promise<void>;
  onDuplicateView: (viewId: string) => Promise<void>;
  onDeleteView: (viewId: string) => Promise<void>;
  onSavePublicConfig: () => Promise<void>;
  onSaveAsNewView: (
    name: string,
    viewKind: 'condition' | 'fixed',
    viewMode: SupportedViewMode,
  ) => Promise<void>;
  onResetToViewDefault: () => void;
}

export function ViewTabsBar({
  views,
  activeViewId,
  activeViewMode,
  hasUnsavedPublicChanges,
  hasPersonalTweaks,
  onSelectView,
  onChangeViewMode,
  onCreateView,
  onRenameView,
  onDuplicateView,
  onDeleteView,
  onSavePublicConfig,
  onSaveAsNewView,
  onResetToViewDefault,
}: ViewTabsBarProps) {
  const activeView = views.find((v) => v.id === activeViewId);

  const [createOpen, setCreateOpen] = useState(false);
  const [createMode, setCreateMode] = useState<'new' | 'save_as'>('new');
  const [draftName, setDraftName] = useState('');
  const [draftKind, setDraftKind] = useState<'condition' | 'fixed'>('condition');
  const [draftViewMode, setDraftViewMode] = useState<SupportedViewMode>('table');

  const [renameOpen, setRenameOpen] = useState(false);
  const [renameName, setRenameName] = useState('');

  const [deleteOpen, setDeleteOpen] = useState(false);

  const showDirtyActions = hasUnsavedPublicChanges || hasPersonalTweaks;

  const openCreate = (mode: 'new' | 'save_as') => {
    setCreateMode(mode);
    setDraftName(mode === 'save_as' && activeView ? `${activeView.name}（副本）` : '');
    setDraftKind(mode === 'save_as' && activeView ? activeView.viewKind : 'condition');
    setDraftViewMode(mode === 'save_as' ? activeViewMode : 'table');
    setCreateOpen(true);
  };

  const handleConfirmCreate = async () => {
    const trimmed = draftName.trim();
    if (!trimmed) return;
    if (createMode === 'save_as') {
      await onSaveAsNewView(trimmed, draftKind, draftViewMode);
    } else {
      await onCreateView(trimmed, draftKind, draftViewMode);
    }
    setCreateOpen(false);
  };

  const handleConfirmRename = async () => {
    const trimmed = renameName.trim();
    if (!trimmed || !activeView) return;
    await onRenameView(activeView.id, trimmed);
    setRenameOpen(false);
  };

  const handleConfirmDelete = async () => {
    if (!activeView) return;
    await onDeleteView(activeView.id);
    setDeleteOpen(false);
  };

  return (
    <>
      <div className="group/tabbar bg-surface border-b border-border px-4 flex flex-wrap items-center justify-between gap-2 min-h-[42px]">
        {/* 左侧线条式视图页签（line 型：40px 高 + 底部 2px #3250EB 指示线） */}
        <div className="flex flex-wrap items-center gap-1 min-w-0 -mb-px">
          {views.map((view) => {
            const active = view.id === activeViewId;
            return (
              <button
                key={view.id}
                type="button"
                onClick={() => onSelectView(view.id)}
                className={cn(
                  'relative h-10 px-3 text-sm transition-colors duration-150 inline-flex items-center gap-1.5 bg-transparent border-0 whitespace-nowrap',
                  'after:absolute after:left-2.5 after:right-2.5 after:bottom-0 after:h-[2px] after:rounded-full after:transition-all after:duration-200',
                  active
                    ? 'text-primary font-semibold after:bg-primary after:opacity-100'
                    : 'text-ink-2 font-medium hover:text-ink-0 after:bg-ink-faint/40 after:opacity-0 hover:after:opacity-100 after:scale-x-50 hover:after:scale-x-100',
                )}
              >
                {view.viewKind === 'fixed' ? (
                  <Lock
                    strokeWidth={1.8}
                    className={cn('w-3.5 h-3.5 shrink-0 transition-colors', active ? 'text-primary' : 'text-ink-faint')}
                  />
                ) : (
                  <ViewModeIcon
                    mode={view.viewMode}
                    className={cn('w-3.5 h-3.5 shrink-0 transition-colors', active ? 'text-primary' : 'text-ink-faint')}
                  />
                )}
                <span className="truncate max-w-[160px]">{view.name}</span>
                {active && showDirtyActions && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-primary shrink-0"
                    title="存在未保存的视图调整"
                  />
                )}
              </button>
            );
          })}

          <Button
            variant="ghost"
            size="md"
            onClick={() => openCreate('new')}
            className="h-7 px-2 rounded-[6px] text-xs text-ink-2 hover:text-primary ml-1"
            title="新建视图"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新建视图</span>
          </Button>
        </div>

        {/* 右侧：视图形态轻切换（表格/看板/甘特）+ 公共配置保存区 */}
        <div className="flex flex-wrap items-center gap-1.5 py-1">
          <div
            role="tablist"
            aria-label="视图形态切换"
            className="inline-flex items-center gap-px p-[3px] rounded-[8px] bg-fill-0 ring-1 ring-inset ring-[rgba(31,35,41,0.04)] mr-1"
          >
            {(
              [
                { mode: 'table', label: '表格', Icon: Table2 },
                { mode: 'kanban', label: '看板', Icon: Columns3 },
                { mode: 'gantt', label: '甘特', Icon: GanttChart },
              ] as const
            ).map(({ mode, label, Icon }) => {
              const selected = activeViewMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-view-mode-btn={mode}
                  onClick={() => void onChangeViewMode(mode)}
                  className={cn(
                    'h-6 pl-1.5 pr-2 rounded-[6px] text-xs font-medium inline-flex items-center gap-1 transition-[color,background-color,box-shadow] duration-150 whitespace-nowrap select-none',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30',
                    selected
                      ? 'bg-surface text-primary shadow-[0_1px_2px_rgba(31,35,41,0.08),0_0_0_0.5px_rgba(31,35,41,0.06)]'
                      : 'text-ink-2 hover:text-ink-0 hover:bg-surface/60 active:bg-surface/80',
                  )}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={selected ? 2 : 1.7} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {showDirtyActions && (
            <div className="flex items-center gap-1 pr-2 mr-1 border-r border-border">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary bg-primary-light px-2 h-6 rounded-[6px]">
                <span className="w-1.5 h-1.5 rounded-full bg-primary" />
                未保存
              </span>
              {hasUnsavedPublicChanges && (
                <Button
                  variant="primary-soft"
                  size="md"
                  className="h-7 px-2.5 rounded-[6px] text-xs"
                  onClick={() => void onSavePublicConfig()}
                  title="将筛选、排序、分组与终止开关保存为当前视图公共配置"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>保存</span>
                </Button>
              )}
              <Button
                variant="ghost"
                size="md"
                className="h-7 px-2.5 rounded-[6px] text-xs"
                onClick={() => openCreate('save_as')}
                title="将当前筛选/排序/分组另存为新视图"
              >
                <CopyPlus className="w-3.5 h-3.5" />
                <span>另存为</span>
              </Button>
              <Button
                variant="ghost"
                size="md"
                className="h-7 px-2.5 rounded-[6px] text-xs"
                onClick={onResetToViewDefault}
                title="放弃未保存的公共调整并重置个人列宽/行高"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>重置</span>
              </Button>
            </div>
          )}

          {activeView && (
            <div className="flex items-center gap-0.5 opacity-0 group-hover/tabbar:opacity-100 focus-within:opacity-100 transition-opacity duration-150">
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 rounded-[6px] text-ink-2 hover:text-ink-0"
                aria-label="重命名当前视图"
                title="重命名当前视图"
                onClick={() => {
                  setRenameName(activeView.name);
                  setRenameOpen(true);
                }}
              >
                <Pencil className="w-3.5 h-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 rounded-[6px] text-ink-2 hover:text-ink-0"
                aria-label="复制当前视图"
                title="复制当前视图"
                onClick={() => void onDuplicateView(activeView.id)}
              >
                <Copy className="w-3.5 h-3.5" />
              </Button>
              {views.length > 1 && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 rounded-[6px] text-ink-2 hover:text-danger hover:bg-danger-bg"
                  aria-label="删除当前视图"
                  title="删除当前视图"
                  onClick={() => setDeleteOpen(true)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 新建 / 另存为新视图弹窗 */}
      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={createMode === 'save_as' ? '另存为新视图' : '新建视图'}
        description="条件视图随数据变化自动匹配筛选规则；固定视图锁定实例集合，仅支持手动增删。"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={!draftName.trim()}
              onClick={() => void handleConfirmCreate()}
            >
              {createMode === 'save_as' ? '确认另存' : '创建视图'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="view-name-input" className="text-xs font-semibold text-ink-secondary block">
              视图名称
            </label>
            <Input
              id="view-name-input"
              autoFocus
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder="例如：高优先级待办 / 重点盯防清单"
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleConfirmCreate();
              }}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="view-kind-select" className="text-xs font-semibold text-ink-secondary block">
              视图类型
            </label>
            <Select
              id="view-kind-select"
              value={draftKind}
              onChange={(e) =>
                setDraftKind(e.target.value === 'fixed' ? 'fixed' : 'condition')
              }
              className="w-full"
            >
              <option value="condition">条件视图（动态规则筛选）</option>
              <option value="fixed">固定视图（锁定当前实例集合）</option>
            </Select>
          </div>
          <div className="space-y-1">
            <label htmlFor="view-mode-select" className="text-xs font-semibold text-ink-secondary block">
              展示形态
            </label>
            <Select
              id="view-mode-select"
              value={draftViewMode}
              onChange={(e) => {
                const v = e.target.value;
                setDraftViewMode(v === 'kanban' || v === 'gantt' ? v : 'table');
              }}
              className="w-full"
            >
              <option value="table">多维表格（高密度行内编辑）</option>
              <option value="kanban">看板视图（按状态/字段分列拖拽）</option>
              <option value="gantt">甘特视图（双层时间轴与排期拖拽）</option>
            </Select>
          </div>
        </div>
      </Dialog>

      {/* 重命名视图弹窗 */}
      <Dialog
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        title="重命名视图"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRenameOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={!renameName.trim()}
              onClick={() => void handleConfirmRename()}
            >
              保存名称
            </Button>
          </>
        }
      >
        <div className="space-y-1">
          <label htmlFor="view-rename-input" className="text-xs font-semibold text-ink-secondary block">
            新名称
          </label>
          <Input
            id="view-rename-input"
            autoFocus
            value={renameName}
            onChange={(e) => setRenameName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleConfirmRename();
            }}
          />
        </div>
      </Dialog>

      {/* 删除视图确认弹窗 */}
      <Dialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title={`删除视图「${activeView?.name ?? ''}」？`}
        description="仅删除视图配置，不会影响工作项实例数据。"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
              取消
            </Button>
            <Button variant="danger" onClick={() => void handleConfirmDelete()}>
              确认删除
            </Button>
          </>
        }
      >
        <div className="text-xs text-ink-secondary">
          删除后将自动切换至剩余视图。
        </div>
      </Dialog>
    </>
  );
}
