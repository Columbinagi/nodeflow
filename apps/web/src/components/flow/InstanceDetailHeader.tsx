import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  Check,
  ClipboardList,
  Clock,
  Columns2,
  Lock,
  Maximize2,
  MoreHorizontal,
  RotateCcw,
  Share2,
  Snowflake,
  Star,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type { WorkItemInstance } from '@nodeflow/domain';
import { Badge, Button, Input, Popover } from '../ui';
import { cn } from '../../lib/utils';
import type { DetailOpenMode } from './InstanceDetailView';

function formatElapsed(startIso: string, endIso?: string): string {
  const start = new Date(startIso).getTime();
  const end = endIso ? new Date(endIso).getTime() : Date.now();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return '-';
  const hours = Math.floor((end - start) / 3600000);
  if (hours < 1) return '刚刚';
  if (hours < 24) return `${hours} 小时`;
  const days = Math.floor(hours / 24);
  return `${days} 天`;
}

export interface InstanceDetailHeaderProps {
  instance: WorkItemInstance;
  layoutMode: DetailOpenMode;
  editingTitle: string;
  onEditingTitleChange: (val: string) => void;
  onSaveTitle: () => void;
  titleSaved: boolean;
  priorityTag: { label: string; tone: 'red' | 'amber' | 'blue' | 'neutral' } | null;
  isFrozen: boolean;
  isTerminated: boolean;
  isWatching: boolean;
  onToggleWatch: () => void;
  shareCopied: boolean;
  onShare: () => void;
  onToggleLayoutMode?: () => void;
  onToggleModeClick: () => void;
  moreMenuOpen: boolean;
  onMoreMenuOpenChange: (open: boolean) => void;
  onToggleFreeze: () => void;
  onOpenTerminateModal: () => void;
  onOpenRestoreModal: () => void;
  onOpenDeleteConfirm: () => void;
  onClose?: () => void;
}

/**
 * 工作项详情顶部标题栏：返回 + 图标 + 可编辑标题 + 优先级/状态/时长/编号 + 操作菜单
 */
export function InstanceDetailHeader({
  instance,
  layoutMode,
  editingTitle,
  onEditingTitleChange,
  onSaveTitle,
  titleSaved,
  priorityTag,
  isFrozen,
  isTerminated,
  isWatching,
  onToggleWatch,
  shareCopied,
  onShare,
  onToggleLayoutMode,
  onToggleModeClick,
  moreMenuOpen,
  onMoreMenuOpenChange,
  onToggleFreeze,
  onOpenTerminateModal,
  onOpenRestoreModal,
  onOpenDeleteConfirm,
  onClose,
}: InstanceDetailHeaderProps) {
  return (
    <header className="shrink-0 bg-surface border-b border-border px-4 py-2.5 z-20">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* 左侧：返回 + 图标 + 可编辑标题 + 优先级/状态/时长/编号 */}
        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
          {layoutMode === 'fullscreen' && (
            <Link
              to={`/spaces/${instance.spaceId}/types/${instance.typeId}`}
              className="inline-flex items-center gap-1 h-8 px-2 rounded-[6px] text-sm text-ink-1 hover:bg-fill-0 hover:text-ink-0 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>列表</span>
            </Link>
          )}

          <span className="w-7 h-7 rounded-[6px] bg-primary-light text-primary inline-flex items-center justify-center shrink-0">
            <ClipboardList className="w-4 h-4" />
          </span>

          <div className="flex items-center gap-1.5 min-w-[200px] max-w-[460px] flex-1">
            <Input
              value={editingTitle}
              disabled={isFrozen || isTerminated}
              onChange={(e) => onEditingTitleChange(e.target.value)}
              onBlur={onSaveTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onSaveTitle();
              }}
              aria-label="工作项标题"
              className="h-8 text-base font-semibold border-transparent hover:border-border-control focus:border-primary bg-transparent focus:bg-surface px-2"
            />
            {titleSaved && (
              <span className="text-xs text-[#25772F] inline-flex items-center gap-0.5 shrink-0">
                <Check className="w-3.5 h-3.5" /> 已存
              </span>
            )}
          </div>

          {priorityTag && <Badge tone={priorityTag.tone}>{priorityTag.label}</Badge>}

          <Badge
            tone={
              instance.isCompleted
                ? 'green'
                : isFrozen
                ? 'violet'
                : isTerminated
                ? 'neutral'
                : 'blue'
            }
          >
            {instance.status}
          </Badge>

          {isFrozen && (
            <Badge tone="violet">
              <Lock className="w-3 h-3" /> 已冻结
            </Badge>
          )}
          {isTerminated && <Badge tone="neutral">已终止</Badge>}

          <span className="hidden xl:inline-flex items-center gap-1 text-xs text-ink-2 tabular-nums shrink-0">
            <Clock className="w-3.5 h-3.5" />
            已进行 {formatElapsed(instance.createdAt, instance.completedAt)}
          </span>

          <span className="text-xs text-ink-2 tabular-nums shrink-0">#{instance.code}</span>
        </div>

        {/* 右侧：关注 / 分享 / 全屏·半屏切换 / ··· / 关闭 */}
        <div className="flex items-center gap-1 shrink-0">
          <Button
            variant={isWatching ? 'primary-soft' : 'ghost'}
            onClick={onToggleWatch}
            title={isWatching ? '取消关注' : '关注此工作项'}
          >
            <Star className={cn('w-4 h-4', isWatching && 'fill-current')} />
            <span className="hidden sm:inline">{isWatching ? '已关注' : '关注'}</span>
          </Button>

          <Button
            variant="ghost"
            onClick={onShare}
            title="复制链接"
          >
            {shareCopied ? (
              <Check className="w-4 h-4 text-[#3BB346]" />
            ) : (
              <Share2 className="w-4 h-4" />
            )}
            <span className="hidden sm:inline">{shareCopied ? '已复制' : '分享'}</span>
          </Button>

          {onToggleLayoutMode && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onToggleModeClick}
              title={
                layoutMode === 'fullscreen'
                  ? '切换右侧半屏抽屉 (⌘/Ctrl+Shift+S)'
                  : '展开全屏详情 (⌘/Ctrl+Shift+S)'
              }
              aria-label={layoutMode === 'fullscreen' ? '切换为半屏抽屉' : '切换为全屏详情'}
            >
              {layoutMode === 'fullscreen' ? (
                <Columns2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </Button>
          )}

          <Popover
            open={moreMenuOpen}
            onClose={() => onMoreMenuOpenChange(false)}
            align="right"
            ariaLabel="更多操作"
            panelClassName="w-44 p-1"
            trigger={
              <Button
                variant="ghost"
                size="icon"
                onClick={() => onMoreMenuOpenChange(!moreMenuOpen)}
                aria-label="更多操作"
                title="更多操作"
              >
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            }
          >
            <div className="flex flex-col">
              {!isTerminated && (
                <button
                  type="button"
                  onClick={onToggleFreeze}
                  className="h-8 px-2.5 rounded-[6px] text-sm text-ink-1 hover:bg-fill-0 hover:text-ink-0 inline-flex items-center gap-2 text-left"
                >
                  {isFrozen ? (
                    <>
                      <Unlock className="w-3.5 h-3.5" /> 解冻
                    </>
                  ) : (
                    <>
                      <Snowflake className="w-3.5 h-3.5" /> 冻结
                    </>
                  )}
                </button>
              )}
              {!isTerminated ? (
                <button
                  type="button"
                  onClick={() => {
                    onMoreMenuOpenChange(false);
                    onOpenTerminateModal();
                  }}
                  className="h-8 px-2.5 rounded-[6px] text-sm text-ink-1 hover:bg-fill-0 hover:text-ink-0 inline-flex items-center gap-2 text-left"
                >
                  <Ban className="w-3.5 h-3.5" /> 终止工作项
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onMoreMenuOpenChange(false);
                    onOpenRestoreModal();
                  }}
                  className="h-8 px-2.5 rounded-[6px] text-sm text-primary hover:bg-primary-light inline-flex items-center gap-2 text-left"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> 恢复工作项
                </button>
              )}
              <div className="my-1 border-t border-border" />
              <button
                type="button"
                onClick={() => {
                  onMoreMenuOpenChange(false);
                  onOpenDeleteConfirm();
                }}
                className="h-8 px-2.5 rounded-[6px] text-sm text-danger hover:bg-danger-bg inline-flex items-center gap-2 text-left"
              >
                <Trash2 className="w-3.5 h-3.5" /> 删除
              </button>
            </div>
          </Popover>

          {layoutMode === 'drawer' && onClose && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              aria-label="关闭详情抽屉"
              title="关闭"
            >
              <X className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
