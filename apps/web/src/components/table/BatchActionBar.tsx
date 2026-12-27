import { useState } from 'react';
import {
  Ban,
  Calendar,
  Download,
  Flag,
  Trash2,
  Unlink,
  UserCheck,
  X,
} from 'lucide-react';
import type { User } from '@nodeflow/domain';
import { Button, DatePicker, Dialog, Input, Popover, Select } from '../ui';
import { PRIORITY_OPTIONS } from './tableUtils';

export interface BatchActionBarProps {
  selectedCount: number;
  isFixedView: boolean;
  users: readonly User[];
  busy: boolean;
  onClearSelection: () => void;
  onBatchPriority: (priorityId: string) => Promise<void>;
  onBatchOwner: (ownerId: string) => Promise<void>;
  onBatchPlannedEnd: (plannedEnd: string) => Promise<void>;
  onBatchTerminate: (reason: string) => Promise<void>;
  onBatchSoftDelete: () => Promise<void>;
  onExportSelectedCsv: () => void;
  onBatchRemoveFromFixedView?: () => Promise<void>;
}

/** 勾选 ≥1 行后于底部中央轻盈浮现的批量操作条（飞书项目风格：白底轻阴影 + 6px 圆角） */
export function BatchActionBar({
  selectedCount,
  isFixedView,
  users,
  busy,
  onClearSelection,
  onBatchPriority,
  onBatchOwner,
  onBatchPlannedEnd,
  onBatchTerminate,
  onBatchSoftDelete,
  onExportSelectedCsv,
  onBatchRemoveFromFixedView,
}: BatchActionBarProps) {
  const [openMenu, setOpenMenu] = useState<'priority' | 'owner' | 'date' | 'edit' | null>(null);
  const [draftDate, setDraftDate] = useState('');
  const [terminateOpen, setTerminateOpen] = useState(false);
  const [terminateReason, setTerminateReason] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);

  if (selectedCount === 0) return null;

  return (
    <>
      <div
        role="region"
        aria-label="批量操作栏"
        className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-3 h-12 rounded-[6px] bg-surface text-ink-0 border border-border-card shadow-panel whitespace-nowrap"
      >
        <div className="flex items-center gap-2 pr-2.5 mr-1 border-r border-border">
          <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-[3px] bg-primary-light text-primary text-xs font-semibold tabular-nums">
            {selectedCount}
          </span>
          <span className="text-sm font-medium text-ink-0 whitespace-nowrap">
            已选 {selectedCount} 项
          </span>
        </div>

        {/* 批量改优先级 */}
        <Popover
          open={openMenu === 'priority'}
          onClose={() => setOpenMenu(null)}
          panelClassName="bottom-full top-auto mb-2 w-44 p-1.5"
          ariaLabel="批量设置优先级"
          trigger={
            <Button
              variant="ghost"
              size="md"
              disabled={busy}
              onClick={() => setOpenMenu((m) => (m === 'priority' ? null : 'priority'))}
              className="h-8 px-2.5 text-sm gap-1.5"
            >
              <Flag className="w-3.5 h-3.5 text-warning" />
              <span>改优先级</span>
            </Button>
          }
        >
          <div className="space-y-0.5 text-ink-0">
            {PRIORITY_OPTIONS.map((opt) => (
              <button
                key={opt.optionId}
                type="button"
                onClick={async () => {
                  setOpenMenu(null);
                  await onBatchPriority(opt.optionId);
                }}
                className="w-full px-2.5 py-1.5 rounded-[3px] text-left text-xs font-medium hover:bg-fill-0 flex items-center gap-2"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: opt.dotColor }}
                />
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
        </Popover>

        {/* 批量改负责人 */}
        <Popover
          open={openMenu === 'owner'}
          onClose={() => setOpenMenu(null)}
          panelClassName="bottom-full top-auto mb-2 w-48 p-1.5"
          ariaLabel="批量调整负责人"
          trigger={
            <Button
              variant="ghost"
              size="md"
              disabled={busy}
              onClick={() => setOpenMenu((m) => (m === 'owner' ? null : 'owner'))}
              className="h-8 px-2.5 text-sm gap-1.5"
            >
              <UserCheck className="w-3.5 h-3.5 text-primary" />
              <span>改负责人</span>
            </Button>
          }
        >
          <div className="space-y-0.5 text-ink-0">
            {users.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={async () => {
                  setOpenMenu(null);
                  await onBatchOwner(u.id);
                }}
                className="w-full px-2.5 py-1.5 rounded-[3px] text-left text-xs font-medium hover:bg-fill-0 flex items-center gap-2"
              >
                <span
                  className="w-5 h-5 rounded-full text-xs font-semibold text-white inline-flex items-center justify-center shrink-0"
                  style={{ backgroundColor: u.avatarColor }}
                >
                  {u.displayName.slice(0, 1)}
                </span>
                <span>{u.displayName}</span>
              </button>
            ))}
          </div>
        </Popover>

        {/* 批量改计划截止日 */}
        <Popover
          open={openMenu === 'date'}
          onClose={() => setOpenMenu(null)}
          panelClassName="bottom-full top-auto mb-2 w-56 p-3 space-y-2.5"
          ariaLabel="批量修改截止日期"
          trigger={
            <Button
              variant="ghost"
              size="md"
              disabled={busy}
              onClick={() => setOpenMenu((m) => (m === 'date' ? null : 'date'))}
              className="h-8 px-2.5 text-sm gap-1.5"
            >
              <Calendar className="w-3.5 h-3.5 text-success" />
              <span>改截止日</span>
            </Button>
          }
        >
          <div className="text-ink-0 space-y-2">
            <div className="text-xs font-medium text-ink-1">设置统一计划截止日</div>
            <DatePicker
              aria-label="批量截止日期"
              value={draftDate}
              onChange={setDraftDate}
              className="w-full text-xs"
            />
            <div className="flex justify-end gap-1.5">
              <Button variant="ghost" size="sm" onClick={() => setOpenMenu(null)}>
                取消
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={!draftDate}
                onClick={async () => {
                  const val = draftDate;
                  setOpenMenu(null);
                  setDraftDate('');
                  await onBatchPlannedEnd(val);
                }}
              >
                应用
              </Button>
            </div>
          </div>
        </Popover>

        <span className="h-4 w-px bg-border mx-0.5" aria-hidden="true" />

        {/* 导出 CSV（从顶栏移至批量操作栏） */}
        <Button
          variant="ghost"
          size="md"
          disabled={busy}
          onClick={onExportSelectedCsv}
          className="h-8 px-2.5 text-sm gap-1.5"
          title="导出已勾选行（UTF-8 BOM，Excel 中文不乱码）"
        >
          <Download className="w-3.5 h-3.5 text-ink-1" />
          <span>导出 CSV</span>
        </Button>

        {/* 固定视图专属：从固定视图移除 */}
        {isFixedView && onBatchRemoveFromFixedView && (
          <Button
            variant="ghost"
            size="md"
            disabled={busy}
            onClick={() => void onBatchRemoveFromFixedView()}
            className="h-8 px-2.5 text-sm gap-1.5 text-warning-hover hover:bg-warning-bg"
          >
            <Unlink className="w-3.5 h-3.5" />
            <span>移出视图</span>
          </Button>
        )}

        {/* 批量终止 */}
        <Button
          variant="ghost"
          size="md"
          disabled={busy}
          onClick={() => setTerminateOpen(true)}
          className="h-8 px-2.5 text-sm gap-1.5 text-warning-hover hover:bg-warning-bg"
        >
          <Ban className="w-3.5 h-3.5" />
          <span>终止</span>
        </Button>

        {/* 批量软删 */}
        <Button
          variant="ghost"
          size="md"
          disabled={busy}
          onClick={() => setDeleteOpen(true)}
          className="h-8 px-2.5 text-sm gap-1.5 text-danger hover:bg-danger-bg"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>移入回收站</span>
        </Button>

        <span className="h-4 w-px bg-border mx-0.5" aria-hidden="true" />

        <Button
          variant="ghost"
          size="md"
          onClick={onClearSelection}
          aria-label="取消选择"
          className="h-8 px-2 text-xs text-ink-2 hover:text-ink-0 gap-1"
        >
          <X className="w-3.5 h-3.5" />
          <span>取消选择</span>
        </Button>
      </div>

      {/* 批量终止弹窗 */}
      <Dialog
        open={terminateOpen}
        onClose={() => setTerminateOpen(false)}
        title={`批量终止 ${selectedCount} 个实例`}
        description="将自动跳过已冻结实例；同一批次共用 batchId 写入审计日志。"
        footer={
          <>
            <Button variant="secondary" onClick={() => setTerminateOpen(false)}>
              取消
            </Button>
            <Button
              variant="danger"
              disabled={!terminateReason.trim() || busy}
              onClick={async () => {
                const reason = terminateReason.trim();
                setTerminateOpen(false);
                setTerminateReason('');
                await onBatchTerminate(reason);
              }}
            >
              确认终止
            </Button>
          </>
        }
      >
        <div className="space-y-1.5">
          <label htmlFor="batch-terminate-reason" className="text-xs font-semibold text-ink-secondary block">
            终止原因（必填）
          </label>
          <Input
            id="batch-terminate-reason"
            autoFocus
            value={terminateReason}
            onChange={(e) => setTerminateReason(e.target.value)}
            placeholder="例如：范围调整 / 重复立项"
          />
          <Select
            aria-label="快捷选择终止原因"
            value=""
            onChange={(e) => {
              if (e.target.value) setTerminateReason(e.target.value);
            }}
            allowClear
            placeholder="快捷选择常用原因…"
            className="w-full h-7 text-xs"
          >
            <option value="需求取消">需求取消</option>
            <option value="重复立项合并">重复立项合并</option>
            <option value="资源调整暂停">资源调整暂停</option>
          </Select>
        </div>
      </Dialog>

      {/* 批量移入回收站弹窗 */}
      <Dialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title={`将选中的 ${selectedCount} 个实例移入回收站？`}
        description="软删除后可在 30 天内从「空间后台配置 → 空间与回收站」恢复；已冻结实例将被自动跳过。"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
              取消
            </Button>
            <Button
              variant="danger"
              disabled={busy}
              onClick={async () => {
                setDeleteOpen(false);
                await onBatchSoftDelete();
              }}
            >
              确认移入回收站
            </Button>
          </>
        }
      >
        <div className="text-xs text-ink-secondary">
          操作完成后将生成统一批次审计记录（`batchId`）。
        </div>
      </Dialog>
    </>
  );
}
