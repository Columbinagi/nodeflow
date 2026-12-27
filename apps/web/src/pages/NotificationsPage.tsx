import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCheck } from 'lucide-react';
import type { NotificationKind } from '@nodeflow/domain';
import { useApp } from '../context/AppContext';
import { Button } from '../components/ui';
import { NoticeKindIcon, NotificationIcon } from '../components/ui/NavIcons';
import { cn, formatDateTime } from '../lib/utils';

const KIND_META: Record<
  string,
  { label: string; dot: string; bg: string; text: string }
> = {
  overdue: {
    label: '超期提醒',
    dot: '#F93920',
    bg: 'bg-danger-bg',
    text: 'text-danger-text',
  },
  due_soon: {
    label: '临期提醒',
    dot: '#FC8800',
    bg: 'bg-warning-bg',
    text: 'text-warning-text',
  },
  assigned: {
    label: '指派',
    dot: '#3250EB',
    bg: 'bg-primary-light',
    text: 'text-primary',
  },
  unlocked: {
    label: '解锁待办',
    dot: '#3BB346',
    bg: 'bg-success-bg',
    text: 'text-success-text',
  },
  comment_mention: {
    label: '评论 @提及',
    dot: '#3250EB',
    bg: 'bg-primary-light',
    text: 'text-primary',
  },
  template_upgrade: {
    label: '模板升级',
    dot: '#8F959E',
    bg: 'bg-fill-0',
    text: 'text-ink-1',
  },
  system: {
    label: '系统',
    dot: '#8F959E',
    bg: 'bg-fill-0',
    text: 'text-ink-1',
  },
};

const KIND_FILTER_OPTIONS: Array<{ key: 'all' | NotificationKind; label: string }> = [
  { key: 'all', label: '全部类型' },
  { key: 'unlocked', label: '解锁待办' },
  { key: 'comment_mention', label: '评论 @提及' },
  { key: 'assigned', label: '指派' },
  { key: 'overdue', label: '超期提醒' },
  { key: 'due_soon', label: '临期提醒' },
];

export function NotificationsPage() {
  const {
    notifications,
    unreadCount,
    currentUser,
    markNotificationRead,
    markAllNotificationsRead,
  } = useApp();

  const [readFilter, setReadFilter] = useState<'all' | 'unread'>('all');
  const [kindFilter, setKindFilter] = useState<'all' | NotificationKind>('all');

  const filtered = useMemo(() => {
    return notifications.filter((ntf) => {
      if (readFilter === 'unread' && ntf.read) return false;
      if (kindFilter !== 'all' && ntf.kind !== kindFilter) return false;
      return true;
    });
  }, [notifications, readFilter, kindFilter]);

  return (
    <div className="max-w-4xl mx-auto bg-surface rounded-[12px] border border-border overflow-hidden shadow-[0_1px_2px_rgba(28,31,35,0.03)]">
      {/* 头部标题与全部已读 */}
      <div className="px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <NotificationIcon className="w-6 h-6 rounded-[7px]" />
          <h1 className="text-[15px] font-semibold text-ink-0 tracking-[-0.015em]">
            {currentUser?.displayName ?? '当前用户'} 的站内通知
          </h1>
          {unreadCount > 0 && (
            <span className="inline-flex items-center px-2 h-5 rounded-full bg-danger-bg text-danger-text text-[11px] font-medium tabular-nums">
              {unreadCount} 未读
            </span>
          )}
        </div>
        <Button
          variant="ghost"
          size="sm"
          disabled={unreadCount === 0}
          onClick={() => void markAllNotificationsRead()}
          className="text-xs rounded-[8px]"
        >
          <CheckCheck className="w-3.5 h-3.5" />
          <span>全部标为已读</span>
        </Button>
      </div>

      {/* 筛选条：全部/未读 + 类型轻标签 */}
      <div className="px-5 py-2.5 border-b border-border bg-[var(--nf-table-header-bg)] flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="已读状态筛选"
          className="inline-flex items-center p-[3px] rounded-full bg-fill-0"
        >
          {(
            [
              { key: 'all', label: `全部 (${notifications.length})` },
              { key: 'unread', label: `未读 (${unreadCount})` },
            ] as const
          ).map((opt) => (
            <button
              key={opt.key}
              type="button"
              role="tab"
              aria-selected={readFilter === opt.key}
              data-ntf-read-filter={opt.key}
              onClick={() => setReadFilter(opt.key)}
              className={cn(
                'h-6 px-3 rounded-full text-xs font-medium transition-all tabular-nums',
                readFilter === opt.key
                  ? 'bg-surface text-primary shadow-[var(--nf-shadow-card)]'
                  : 'text-ink-2 hover:text-ink-0',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {KIND_FILTER_OPTIONS.map((opt) => {
            const active = kindFilter === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                data-ntf-kind-filter={opt.key}
                onClick={() => setKindFilter(opt.key)}
                className={cn(
                  'h-6 px-2.5 rounded-full text-xs font-medium transition-colors inline-flex items-center gap-1.5',
                  active
                    ? 'bg-primary-light text-primary shadow-[inset_0_0_0_1px_rgba(50,80,235,0.12)]'
                    : 'text-ink-2 hover:text-ink-0 hover:bg-fill-0',
                )}
              >
                {opt.key !== 'all' && (
                  <NoticeKindIcon kind={opt.key} className="w-3.5 h-3.5 rounded-[4px]" />
                )}
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 通知列表（发丝线分隔，无套娃边框） */}
      <div className="divide-y divide-border">
        {filtered.length === 0 ? (
          <div className="px-6 py-14 flex flex-col items-center gap-2.5 text-center">
            <NotificationIcon className="w-10 h-10 rounded-[12px] [&>svg]:w-6 [&>svg]:h-6 opacity-80" />
            <div className="text-[13px] font-medium text-ink-1">暂无站内通知</div>
            <div className="text-xs text-ink-faint">当前筛选条件下暂无站内通知。</div>
          </div>
        ) : (
          filtered.map((ntf) => {
            const meta = KIND_META[ntf.kind] ?? {
              label: ntf.kind,
              dot: '#8F959E',
              bg: 'bg-fill-0',
              text: 'text-ink-1',
            };
            return (
              <div
                key={ntf.id}
                data-ntf-item={ntf.id}
                data-ntf-read={ntf.read ? 'true' : 'false'}
                className={cn(
                  'group px-5 py-3.5 flex items-start justify-between gap-4 transition-colors',
                  ntf.read
                    ? 'bg-surface hover:bg-fill-0/50'
                    : 'bg-primary-light/30 hover:bg-primary-light/45',
                )}
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor: ntf.read ? 'transparent' : meta.dot,
                        border: ntf.read ? '1px solid rgba(28,31,35,0.2)' : 'none',
                      }}
                    />
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 pl-0.5 pr-1.5 h-5 rounded-full text-[11px] font-medium shrink-0',
                        meta.bg,
                        meta.text,
                      )}
                    >
                      <NoticeKindIcon kind={ntf.kind} bare className="w-4 h-4 rounded-full" />
                      {meta.label}
                    </span>
                    <span
                      className={cn(
                        'text-[13px] truncate',
                        ntf.read ? 'font-normal text-ink-1' : 'font-semibold text-ink-0',
                      )}
                    >
                      {ntf.title}
                    </span>
                  </div>
                  {ntf.body && (
                    <p className="text-xs text-ink-2 pl-4 leading-relaxed break-words">
                      {ntf.body}
                    </p>
                  )}
                  <div className="text-[11px] text-ink-faint pl-4 tabular-nums">
                    {formatDateTime(ntf.createdAt)}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 pt-0.5">
                  {!ntf.read && (
                    <button
                      type="button"
                      data-ntf-mark-read={ntf.id}
                      onClick={() => void markNotificationRead(ntf.id)}
                      className="h-6 px-2 rounded-[6px] text-xs font-medium text-ink-2 hover:text-primary hover:bg-fill-0 transition-colors"
                    >
                      标为已读
                    </button>
                  )}
                  {ntf.instanceId && (
                    <Link
                      to={`/instances/${ntf.instanceId}`}
                      onClick={() => {
                        if (!ntf.read) void markNotificationRead(ntf.id);
                      }}
                      className="inline-flex items-center gap-1 h-6 px-2 rounded-[6px] text-xs font-medium text-primary hover:bg-primary-light transition-colors"
                    >
                      <span>前往</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
