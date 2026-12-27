import { useMemo, useState } from 'react';
import {
  Crosshair,
  Info,
  MessageSquare,
  Save,
  ScrollText,
  Search,
  X,
} from 'lucide-react';
import {
  evaluateFieldState,
  isValueEmpty,
  type AuditLog,
  type Comment,
  type FieldDef,
  type SubtaskInstance,
  type TemplateVersion,
  type User,
  type WorkItemInstance,
} from '@nodeflow/domain';
import { FieldRenderer } from '../forms/FieldRenderer';
import {
  Alert,
  Badge,
  Button,
  Input,
  Select,
  Tabs,
  type TabItem,
} from '../ui';
import { cn, formatDateTime, formatShortDate } from '../../lib/utils';

export type BusinessTab = 'fields' | 'schedule' | 'audit' | 'comments';

const DETAIL_AVATAR_PALETTE = [
  '#3250EB',
  '#0F766E',
  '#2563EB',
  '#4F46E5',
  '#0891B2',
  '#059669',
  '#D97706',
  '#475569',
];

export function getDetailAvatarBg(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return DETAIL_AVATAR_PALETTE[Math.abs(hash) % DETAIL_AVATAR_PALETTE.length]!;
}

function fmtMmDd(dateStr?: string): string {
  if (!dateStr) return '';
  const s = formatShortDate(dateStr);
  return s.length >= 10 ? s.slice(5) : s;
}

function inferAuditModule(log: AuditLog): string {
  const s = `${log.action ?? ''} ${log.summary}`;
  if (s.includes('子任务')) return '子任务';
  if (s.includes('节点') || s.includes('阶段门') || s.includes('回滚') || s.includes('裁剪')) return '节点';
  if (s.includes('字段') || s.includes('开关') || s.includes('交付物') || s.includes('排期')) return '字段';
  if (s.includes('评论')) return '评论';
  return '工作项';
}

function extractDiffParts(summary: string): { prefix: string; before?: string; after?: string; suffix?: string } {
  // 匹配 "旧值 → 新值" 或 "旧值 修改为 新值"
  const arrowMatch = summary.match(/^(.*?)([^\s：:]+)\s*(?:→|->)\s*([^\s。]+)(.*)$/);
  if (arrowMatch) {
    return {
      prefix: arrowMatch[1] ?? '',
      before: arrowMatch[2],
      after: arrowMatch[3],
      suffix: arrowMatch[4] ?? '',
    };
  }
  const modMatch = summary.match(/^(.*?)([^\s：:，,]+)\s*修改为\s*([^\s。，,]+)(.*)$/);
  if (modMatch) {
    return {
      prefix: modMatch[1] ?? '',
      before: modMatch[2],
      after: modMatch[3],
      suffix: modMatch[4] ?? '',
    };
  }
  return { prefix: summary };
}

function formatAuditTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export interface InstanceDetailTabsProps {
  instance: WorkItemInstance;
  templateVersion: TemplateVersion;
  fieldDefs: FieldDef[];
  subtasks: SubtaskInstance[];
  allInstances: WorkItemInstance[];
  comments: Comment[];
  auditLogs: AuditLog[];
  users: User[];
  isNodeFlow: boolean;
  isFrozen: boolean;
  isTerminated: boolean;
  activeTab: BusinessTab;
  onTabChange: (tab: BusinessTab) => void;
  baseFieldsDraft: Record<string, unknown>;
  onBaseFieldsDraftChange: (updater: (prev: Record<string, unknown>) => Record<string, unknown>) => void;
  baseFieldNotice: string | null;
  onDismissBaseFieldNotice: () => void;
  onSaveBaseFields: () => void;
  onLocateNode: (nodeDefId: string) => void;
}

/**
 * 工作项详情底部业务页签区：基本信息 / 节点排期总览 / 操作记录 / 评论与备注
 */
export function InstanceDetailTabs({
  instance,
  templateVersion,
  fieldDefs,
  subtasks,
  allInstances,
  comments,
  auditLogs,
  users,
  isNodeFlow,
  isFrozen,
  isTerminated,
  activeTab,
  onTabChange,
  baseFieldsDraft,
  onBaseFieldsDraftChange,
  baseFieldNotice,
  onDismissBaseFieldNotice,
  onSaveBaseFields,
  onLocateNode,
}: InstanceDetailTabsProps) {
  const [auditKeyword, setAuditKeyword] = useState('');
  const [scheduleKeyword, setScheduleKeyword] = useState('');
  const [scheduleStatusFilter, setScheduleStatusFilter] = useState('all');

  const userName = (uid: string) =>
    users.find((u) => u.id === uid)?.displayName ?? uid;

  const subtaskEstimateByNode = useMemo(() => {
    const map = new Map<string, { total: number; done: number; estimate: number }>();
    for (const s of subtasks) {
      if (s.deletionState !== 'active') continue;
      const prev = map.get(s.nodeInstanceId) ?? { total: 0, done: 0, estimate: 0 };
      prev.total += 1;
      if (s.status === 'done') prev.done += 1;
      if (typeof s.estimateDays === 'number') prev.estimate += s.estimateDays;
      map.set(s.nodeInstanceId, prev);
    }
    return map;
  }, [subtasks]);

  const scheduleRows = useMemo(() => {
    if (!isNodeFlow) return [];
    const kw = scheduleKeyword.trim().toLowerCase();
    const today = new Date().toISOString().slice(0, 10);
    return [...templateVersion.nodes]
      .sort((a, b) => a.sortOrder - b.sortOrder || a.columnIndex - b.columnIndex)
      .map((def) => {
        const ni = instance.nodeInstances.find((x) => x.nodeDefId === def.id);
        const pruned = !ni || ni.activationState !== 'active';
        const overdue =
          !pruned &&
          (ni.runStatus === 'overdue_completed' ||
            (ni.runStatus === 'in_progress' && Boolean(ni.plannedEnd) && ni.plannedEnd!.slice(0, 10) < today));
        const subStats = ni ? subtaskEstimateByNode.get(ni.id) : undefined;
        const pct =
          pruned
            ? 0
            : ni.runStatus === 'completed' || ni.runStatus === 'overdue_completed'
            ? 100
            : subStats && subStats.total > 0
            ? Math.round((subStats.done / subStats.total) * 100)
            : ni.runStatus === 'in_progress'
            ? 50
            : 0;
        const est = ni?.estimateDays ?? (subStats && subStats.estimate > 0 ? subStats.estimate : undefined);
        return { def, ni, pruned, overdue, pct, est };
      })
      .filter(({ def, ni, pruned, overdue }) => {
        if (kw && !def.name.toLowerCase().includes(kw) && !def.nodeCode.toLowerCase().includes(kw)) {
          return false;
        }
        if (scheduleStatusFilter === 'all') return true;
        if (scheduleStatusFilter === 'pruned') return pruned;
        if (pruned || !ni) return false;
        if (scheduleStatusFilter === 'overdue') return overdue;
        if (scheduleStatusFilter === 'done') {
          return ni.runStatus === 'completed' || ni.runStatus === 'overdue_completed';
        }
        return ni.runStatus === scheduleStatusFilter;
      });
  }, [isNodeFlow, instance, templateVersion, scheduleKeyword, scheduleStatusFilter, subtaskEstimateByNode]);

  const filteredAuditLogs = useMemo(() => {
    const kw = auditKeyword.trim().toLowerCase();
    if (!kw) return auditLogs;
    return auditLogs.filter((log) => {
      const actor = userName(log.actorId).toLowerCase();
      const mod = inferAuditModule(log).toLowerCase();
      return (
        actor.includes(kw) ||
        mod.includes(kw) ||
        log.summary.toLowerCase().includes(kw)
      );
    });
  }, [auditLogs, auditKeyword]); // eslint-disable-line react-hooks/exhaustive-deps

  const baseEvaluated = evaluateFieldState(
    fieldDefs,
    undefined,
    baseFieldsDraft,
    new Set(Object.keys(baseFieldsDraft)),
    {
      isCreate: false,
      lockedFieldKeys: instance.lockedFieldKeys,
    },
  );

  const tabItems: Array<TabItem<BusinessTab>> = isNodeFlow
    ? [
        { value: 'fields', label: '基本信息' },
        { value: 'schedule', label: '节点排期总览' },
        { value: 'audit', label: `操作记录 (${auditLogs.length})` },
        { value: 'comments', label: `评论与备注 (${comments.length})` },
      ]
    : [
        { value: 'fields', label: '基本信息' },
        { value: 'audit', label: `操作记录 (${auditLogs.length})` },
        { value: 'comments', label: `评论与备注 (${comments.length})` },
      ];

  return (
    <section className="rounded-[6px] border border-border-card bg-surface overflow-hidden">
      <div className="px-4 h-[42px] flex items-center border-b border-border bg-surface overflow-x-auto">
        <Tabs
          ariaLabel="工作项业务页签"
          variant="line"
          value={activeTab}
          onChange={onTabChange}
          items={tabItems}
          className="h-[42px] items-stretch"
        />
      </div>

      <div className="p-4">
        {activeTab === 'fields' && (
          <div className="space-y-4">
            {/* #EEF2FD 柔蓝说明提示框 */}
            <div className="rounded-[6px] bg-[#EEF2FD] border border-[#D3DDFB] px-3 py-2 flex items-start gap-2 text-xs text-[#1E3CC7]">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#3250EB]" />
              <div className="leading-5">
                此处展示工作项全局基础信息字段；节点交付物请在上方节点工作台中填报。按{' '}
                <kbd className="px-1 py-0.5 rounded-[3px] bg-white/80 border border-[#A9BAF7] font-mono text-[11px]">
                  Cmd/Ctrl + Shift + S
                </kbd>{' '}
                可在全屏与半屏抽屉之间无缝切换并保留草稿。
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <h3 className="nf-sec-heading">基本信息与字段</h3>
              <Button
                variant="primary-soft"
                disabled={isFrozen || isTerminated}
                onClick={onSaveBaseFields}
              >
                <Save className="w-3.5 h-3.5" />
                <span>保存字段变更</span>
              </Button>
            </div>

            {baseFieldNotice && (
              <Alert tone="success">
                <div className="flex items-center justify-between gap-2">
                  <span>{baseFieldNotice}</span>
                  <button
                    type="button"
                    onClick={onDismissBaseFieldNotice}
                    className="opacity-70 hover:opacity-100"
                    aria-label="关闭提示"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </Alert>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {fieldDefs.map((field) => {
                const st = baseEvaluated[field.fieldKey];
                const disabledWithHistory =
                  field.status === 'disabled' && !isValueEmpty(instance.fields[field.fieldKey]);
                if (st && !st.visible && !disabledWithHistory) return null;
                const locked = instance.lockedFieldKeys.includes(field.fieldKey);
                const archived =
                  instance.archivedFieldKeys.includes(field.fieldKey) || disabledWithHistory;
                return (
                  <div
                    key={field.id}
                    className={cn(
                      field.dataType === 'textarea' || field.dataType === 'richtext'
                        ? 'md:col-span-2'
                        : '',
                    )}
                  >
                    <FieldRenderer
                      field={field}
                      value={baseFieldsDraft[field.fieldKey]}
                      onChange={(val) =>
                        onBaseFieldsDraftChange((prev) => ({
                          ...prev,
                          [field.fieldKey]: val,
                        }))
                      }
                      readOnly={
                        isFrozen ||
                        isTerminated ||
                        Boolean(st?.readOnly) ||
                        disabledWithHistory
                      }
                      locked={locked}
                      archived={archived}
                      required={Boolean(st?.required)}
                      users={users}
                      instances={allInstances}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'schedule' && isNodeFlow && (
          <div className="space-y-3">
            {/* 筛选条 */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-56">
                  <Search className="w-3.5 h-3.5 text-ink-faint absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    value={scheduleKeyword}
                    onChange={(e) => setScheduleKeyword(e.target.value)}
                    placeholder="搜索节点名称或编码"
                    className="pl-8"
                  />
                </div>
                <Select
                  value={scheduleStatusFilter}
                  onChange={(e) => setScheduleStatusFilter(e.target.value)}
                  aria-label="按节点状态筛选"
                >
                  <option value="all">全部状态</option>
                  <option value="in_progress">进行中</option>
                  <option value="overdue">延期 / 超期</option>
                  <option value="done">已完成</option>
                  <option value="not_started">未开始</option>
                  <option value="pruned">已裁剪</option>
                </Select>
              </div>
              <span className="text-xs text-ink-2 tabular-nums">
                共 <b className="text-ink-0 font-semibold">{scheduleRows.length}</b> 个节点
              </span>
            </div>

            {/* 对齐参考图：节点名称 / 状态 / 负责人(头像+姓名) / 工期 / 排期(MM-DD ~ MM-DD) / 绿色进度条 + % */}
            <div className="rounded-[6px] border border-border overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-sm">
                <thead>
                  <tr className="h-9 bg-[var(--nf-surface-subtle)] border-b border-border text-xs font-medium text-ink-2 text-left">
                    <th className="px-3">节点名称</th>
                    <th className="px-3 w-[124px]">状态</th>
                    <th className="px-3 w-[132px]">负责人</th>
                    <th className="px-3 w-[88px]">工期</th>
                    <th className="px-3 w-[150px]">排期</th>
                    <th className="px-3 w-[160px]">进度</th>
                    <th className="px-3 w-[72px] text-right">定位</th>
                  </tr>
                </thead>
                <tbody>
                  {scheduleRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-xs text-ink-2">
                        没有匹配的节点
                      </td>
                    </tr>
                  ) : (
                    scheduleRows.map(({ def, ni, pruned, overdue, pct, est }) => {
                      const done =
                        !pruned &&
                        Boolean(ni) &&
                        (ni?.runStatus === 'completed' || ni?.runStatus === 'overdue_completed');
                      const active = !pruned && ni?.runStatus === 'in_progress';
                      const ownerName = ni?.assigneeIds[0] ? userName(ni.assigneeIds[0]) : '';
                      const extraOwners = Math.max(0, (ni?.assigneeIds.length ?? 0) - 1);
                      const dateRange =
                        ni?.plannedStart || ni?.plannedEnd
                          ? `${fmtMmDd(ni.plannedStart) || '-'} ~ ${fmtMmDd(ni.plannedEnd) || '-'}`
                          : '-';

                      return (
                        <tr
                          key={def.id}
                          className={cn(
                            'h-11 border-b border-border last:border-b-0 hover:bg-fill-0 transition-colors',
                            pruned && 'opacity-60',
                          )}
                        >
                          <td className="px-3">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={cn(
                                  'w-2 h-2 rounded-full shrink-0',
                                  pruned
                                    ? 'bg-[#8F959E]'
                                    : overdue
                                    ? 'bg-[#F93920]'
                                    : done
                                    ? 'bg-[#3BB346]'
                                    : active
                                    ? 'bg-[#F2B705]'
                                    : 'bg-[#C9CDD4]',
                                )}
                              />
                              <button
                                type="button"
                                onClick={() => onLocateNode(def.id)}
                                className="font-medium text-ink-0 hover:text-primary truncate text-left"
                              >
                                {def.name}
                              </button>
                              {def.nodeKind === 'gate' && <Badge tone="amber">门</Badge>}
                            </div>
                          </td>
                          <td className="px-3">
                            <div className="flex items-center gap-1 flex-nowrap">
                              {pruned ? (
                                <Badge tone="neutral">已裁剪</Badge>
                              ) : done ? (
                                <Badge tone={overdue ? 'red' : 'green'}>
                                  {overdue ? '超期完成' : '已完成'}
                                </Badge>
                              ) : active ? (
                                <>
                                  <Badge tone="amber">进行中</Badge>
                                  {overdue && <Badge tone="red">延期</Badge>}
                                </>
                              ) : (
                                <Badge tone="neutral">未开始</Badge>
                              )}
                            </div>
                          </td>
                          <td className="px-3">
                            {ownerName ? (
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className="w-5 h-5 rounded-full text-white text-[10px] font-medium inline-flex items-center justify-center shrink-0"
                                  style={{ backgroundColor: getDetailAvatarBg(ownerName) }}
                                >
                                  {ownerName.slice(0, 1)}
                                </span>
                                <span className="text-xs text-ink-1 truncate">
                                  {ownerName}
                                  {extraOwners > 0 ? ` +${extraOwners}` : ''}
                                </span>
                              </div>
                            ) : (
                              <span className="text-xs text-ink-2">-</span>
                            )}
                          </td>
                          <td className="px-3 text-xs text-ink-1 tabular-nums whitespace-nowrap">
                            {est !== undefined ? `${est} 人天` : '-'}
                          </td>
                          <td className="px-3 text-xs text-ink-1 tabular-nums whitespace-nowrap">
                            {dateRange}
                          </td>
                          <td className="px-3">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-2 rounded-full bg-black/[0.06] overflow-hidden max-w-[100px]">
                                <div
                                  className="h-full rounded-full transition-all"
                                  style={{
                                    width: `${pct}%`,
                                    backgroundColor: overdue && !done ? '#F93920' : '#3BB346',
                                  }}
                                />
                              </div>
                              <span className="text-xs text-ink-1 tabular-nums w-9 text-right">
                                {pct} %
                              </span>
                            </div>
                          </td>
                          <td className="px-3 text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs"
                              onClick={() => onLocateNode(def.id)}
                            >
                              <Crosshair className="w-3.5 h-3.5" />
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'audit' && (
          <div className="space-y-3">
            {/* 搜索条 */}
            <div className="flex items-center justify-between gap-2">
              <div className="relative w-72 max-w-full">
                <Search className="w-3.5 h-3.5 text-ink-faint absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={auditKeyword}
                  onChange={(e) => setAuditKeyword(e.target.value)}
                  placeholder="搜索操作人、模块或详情…"
                  className="pl-8"
                />
              </div>
              <span className="text-xs text-ink-2 tabular-nums shrink-0">
                共 <b className="text-ink-0 font-semibold">{filteredAuditLogs.length}</b> 条留痕
              </span>
            </div>

            {/* 对齐参考图：操作人 / 操作模块 / 操作详情（旧值 → 新值对比高亮）/ 操作时间 */}
            <div className="rounded-[6px] border border-border overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-xs">
                <thead>
                  <tr className="h-9 bg-[var(--nf-surface-subtle)] border-b border-border font-medium text-ink-2 text-left">
                    <th className="px-3 w-[132px]">操作人</th>
                    <th className="px-3 w-[96px]">操作模块</th>
                    <th className="px-3">操作详情</th>
                    <th className="px-3 w-[164px] text-right">操作时间</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAuditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-10 text-center text-ink-2">
                        <ScrollText className="w-5 h-5 mx-auto mb-1.5 text-ink-faint" />
                        暂无匹配的操作记录
                      </td>
                    </tr>
                  ) : (
                    filteredAuditLogs.map((log) => {
                      const actor = userName(log.actorId);
                      const mod = inferAuditModule(log);
                      const diff = extractDiffParts(log.summary);
                      return (
                        <tr
                          key={log.id}
                          className="border-b border-border last:border-b-0 hover:bg-fill-0 transition-colors"
                        >
                          <td className="px-3 py-2.5 align-top">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className="w-5 h-5 rounded-full text-white text-[10px] font-medium inline-flex items-center justify-center shrink-0"
                                style={{ backgroundColor: getDetailAvatarBg(actor) }}
                              >
                                {actor.slice(0, 1)}
                              </span>
                              <span className="text-ink-0 font-medium truncate">{actor}</span>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <Badge tone="neutral">{mod}</Badge>
                          </td>
                          <td className="px-3 py-2.5 align-top text-ink-1 leading-5">
                            {diff.before !== undefined && diff.after !== undefined ? (
                              <div className="space-y-1">
                                <div>{diff.prefix}{diff.suffix}</div>
                                <div className="inline-flex flex-wrap items-center gap-1.5 px-2 py-0.5 rounded-[3px] bg-[var(--nf-surface-subtle)] border border-border">
                                  <span className="line-through text-ink-2">{diff.before}</span>
                                  <span className="text-ink-faint">→</span>
                                  <span className="font-medium text-ink-0">{diff.after}</span>
                                </div>
                              </div>
                            ) : (
                              <span>{log.summary}</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 align-top text-right text-ink-2 tabular-nums whitespace-nowrap">
                            {formatAuditTimestamp(log.createdAt)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'comments' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="nf-sec-heading">
                <MessageSquare className="w-3.5 h-3.5 text-primary" />
                <span>评论与备注 ({comments.length})</span>
              </h3>
              <span className="text-xs text-ink-2">在底部评论栏输入，Cmd/Ctrl + Enter 快速发送</span>
            </div>

            {comments.length === 0 ? (
              <p className="text-xs text-ink-2 py-8 text-center">暂无评论，可在下方粘性评论栏发表第一条评论</p>
            ) : (
              <div className="space-y-2.5">
                {comments.map((c) => {
                  const author = userName(c.authorId);
                  return (
                    <div
                      key={c.id}
                      className="rounded-[6px] bg-[var(--nf-surface-subtle)] border border-border p-3 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-5 h-5 rounded-full text-white text-[10px] font-medium inline-flex items-center justify-center shrink-0"
                            style={{ backgroundColor: getDetailAvatarBg(author) }}
                          >
                            {author.slice(0, 1)}
                          </span>
                          <b className="text-ink-0 font-medium">{author}</b>
                        </div>
                        <span className="text-ink-2 tabular-nums">{formatDateTime(c.createdAt)}</span>
                      </div>
                      <p className="text-ink-1 leading-5 whitespace-pre-wrap pl-6">{c.content}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
