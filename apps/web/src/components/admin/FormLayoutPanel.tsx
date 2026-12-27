import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  LayoutTemplate,
  Lock,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import {
  buildStarterLayout,
  deriveSyncedCreateLayout,
  moveItem,
  renumberSortOrder,
  validateFormLayout,
  validateLayoutForSave,
  type ConditionExpr,
  type FieldDef,
  type FieldPlacement,
  type FormLayout,
  type GroupDef,
  type LayoutIssue,
  type TabDef,
  type WorkItemType,
} from '@nodeflow/domain';
import { Alert, Badge, Button, Card, Dialog, FormField, Input, Select, Switch, Tabs } from '../ui';
import { ConditionRuleEditor } from './ConditionRuleEditor';
import {
  EmptyState,
  LockNote,
  PanelHeader,
  ReadOnlyValue,
  SectionTitle,
  pickEnum,
} from './AdminShared';
import type { AdminActions } from './useAdminActions';
import { useActionState } from './useActionState';
import { newId } from '../../lib/ids';
import { cn } from '../../lib/utils';

export interface FormLayoutPanelProps {
  type: WorkItemType;
  fields: FieldDef[];
  /** 该类型已保存的布局（detail / create 各至多一份） */
  layouts: FormLayout[];
  actions: Pick<AdminActions, 'saveLayout'>;
}

type LayoutScope = FormLayout['scope'];
type EditableScope = Extract<LayoutScope, 'detail' | 'create'>;

interface Drafts {
  detail: FormLayout;
  create: FormLayout;
}

const TAB_KIND_LABELS: Record<TabDef['builtinKind'], string> = {
  basic: '基本信息',
  flow: '流程画布',
  subtasks: '子任务',
  comments: '评论',
  audit: '操作记录',
  custom: '自定义',
};

/** 运行态自动渲染、不允许挂分组的系统页签 */
const SYSTEM_TAB_KINDS: ReadonlyArray<TabDef['builtinKind']> = ['flow', 'subtasks', 'comments', 'audit'];

function isSystemTab(tab: TabDef): boolean {
  return SYSTEM_TAB_KINDS.includes(tab.builtinKind);
}

function updateTab(layout: FormLayout, tabId: string, fn: (tab: TabDef) => TabDef): FormLayout {
  return { ...layout, tabs: layout.tabs.map((tab) => (tab.id === tabId ? fn(tab) : tab)) };
}

function updateGroup(
  layout: FormLayout,
  tabId: string,
  groupId: string,
  fn: (group: GroupDef) => GroupDef,
): FormLayout {
  return updateTab(layout, tabId, (tab) => ({
    ...tab,
    groups: tab.groups.map((group) => (group.id === groupId ? fn(group) : group)),
  }));
}

/** 把条件渲染成一句可读摘要，用于页签列表上的条件徽标 */
function describeCondition(expr: ConditionExpr | undefined, fields: FieldDef[]): string | null {
  if (!expr) return null;
  if (expr.kind === 'group') return `组合条件（${expr.children.length} 条）`;
  const field = fields.find((f) => f.fieldKey === expr.fieldKey);
  const fieldName = field?.label ?? expr.fieldKey;
  if (expr.operator === 'is_empty') return `${fieldName} 为空`;
  if (expr.operator === 'is_not_empty') return `${fieldName} 不为空`;
  let valueLabel: string;
  if (expr.value === undefined) {
    valueLabel = '（未填值）';
  } else if (field && (field.dataType === 'single_select' || field.dataType === 'multi_select')) {
    valueLabel = field.options.find((o) => o.optionId === expr.value)?.label ?? String(expr.value);
  } else if (typeof expr.value === 'boolean') {
    valueLabel = expr.value ? '是' : '否';
  } else {
    valueLabel = String(expr.value);
  }
  const ops: Record<string, string> = {
    eq: '=',
    neq: '≠',
    contains: '包含',
    in: '属于',
    not_in: '不属于',
    gt: '>',
    lt: '<',
  };
  return `${fieldName} ${ops[expr.operator] ?? expr.operator} ${valueLabel}`;
}

// ---------------------------------------------------------------------------
// 分组编辑器：标题 / 栏数 / 折叠 + 字段放置项编排
// ---------------------------------------------------------------------------

interface GroupEditorProps {
  group: GroupDef;
  index: number;
  total: number;
  fields: FieldDef[];
  /** 保存被拦截时需要高亮的字段 */
  issueFieldKeys: ReadonlySet<string>;
  onPatch: (patch: Partial<GroupDef>) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
  onAddPlacement: (fieldKey: string) => void;
  onPatchPlacement: (placementId: string, patch: Partial<FieldPlacement>) => void;
  onMovePlacement: (from: number, to: number) => void;
  onRemovePlacement: (placementId: string) => void;
}

const COLUMN_VALUES = ['1', '2'] as const;

function GroupEditor({
  group,
  index,
  total,
  fields,
  issueFieldKeys,
  onPatch,
  onMove,
  onRemove,
  onAddPlacement,
  onPatchPlacement,
  onMovePlacement,
  onRemovePlacement,
}: GroupEditorProps) {
  const fieldByKey = new Map(fields.map((f) => [f.fieldKey, f]));
  const placedKeys = new Set(group.placements.map((p) => p.fieldKey));
  const candidates = fields.filter((f) => !placedKeys.has(f.fieldKey));

  return (
    <Card className="p-3 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={group.title}
          aria-label={`分组「${group.title}」标题`}
          className="flex-1 min-w-[140px] max-w-[260px] font-semibold text-ink"
          onChange={(e) => onPatch({ title: e.target.value })}
        />
        <Select
          aria-label={`分组「${group.title}」栏数`}
          value={String(group.columns)}
          onChange={(e) => onPatch({ columns: pickEnum(e.target.value, COLUMN_VALUES, '1') === '2' ? 2 : 1 })}
        >
          <option value="1">单栏</option>
          <option value="2">双栏</option>
        </Select>
        <label className="inline-flex items-center gap-1.5 text-xs text-ink-1 whitespace-nowrap">
          <Switch
            checked={group.collapsible}
            onChange={(collapsible) => onPatch({ collapsible })}
            label={`分组「${group.title}」可折叠`}
          />
          可折叠
        </label>
        {group.collapsible && (
          <label className="inline-flex items-center gap-1.5 text-xs text-ink-1 whitespace-nowrap">
            <Switch
              checked={group.defaultCollapsed}
              onChange={(defaultCollapsed) => onPatch({ defaultCollapsed })}
              label={`分组「${group.title}」默认折叠`}
            />
            默认折叠
          </label>
        )}
        <div className="flex items-center gap-0.5 ml-auto">
          <Button variant="ghost" size="icon" className="h-7 w-7" disabled={index === 0} aria-label={`上移分组「${group.title}」`} onClick={() => onMove(index - 1)}>
            <ChevronUp className="w-3.5 h-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7" disabled={index === total - 1} aria-label={`下移分组「${group.title}」`} onClick={() => onMove(index + 1)}>
            <ChevronDown className="w-3.5 h-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-danger hover:text-danger-hover hover:bg-danger-bg"
            aria-label={`删除分组「${group.title}」`}
            onClick={onRemove}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>

      {group.placements.length === 0 ? (
        <p className="text-xs text-ink-2 rounded-[3px] border border-dashed border-border-control px-3 py-2 text-center">
          该分组还没有字段，从下方选择字段加入。
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[480px]">
            <thead>
              <tr className="text-xs font-semibold text-ink-2 border-b border-border">
                <th className="py-1.5 px-2 whitespace-nowrap">字段</th>
                <th className="py-1.5 px-2 whitespace-nowrap">跨列</th>
                <th className="py-1.5 px-2 whitespace-nowrap">只读</th>
                <th className="py-1.5 px-2 text-right whitespace-nowrap">排序 / 移出</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {group.placements.map((placement, idx) => {
                const field = fieldByKey.get(placement.fieldKey);
                const missing = !field;
                return (
                  <tr
                    key={placement.id}
                    className={cn(
                      issueFieldKeys.has(placement.fieldKey) && 'bg-danger-bg',
                    )}
                  >
                    <td className="py-1.5 px-2 min-w-[160px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={cn('font-medium truncate', missing ? 'text-danger' : 'text-ink-0')}>
                          {missing ? `（字段已不存在）${placement.fieldKey}` : field.label}
                        </span>
                        {field?.status === 'disabled' && <Badge tone="neutral">已停用</Badge>}
                        {issueFieldKeys.has(placement.fieldKey) && <Badge tone="red">自锁引用</Badge>}
                      </div>
                      <code className="text-xs text-ink-faint font-mono">{placement.fieldKey}</code>
                    </td>
                    <td className="py-1.5 px-2 whitespace-nowrap">
                      <Select
                        aria-label={`字段「${field?.label ?? placement.fieldKey}」跨列`}
                        value={String(placement.colSpan)}
                        onChange={(e) =>
                          onPatchPlacement(placement.id, {
                            colSpan: pickEnum(e.target.value, COLUMN_VALUES, '1') === '2' ? 2 : 1,
                          })
                        }
                      >
                        <option value="1">1 栏</option>
                        <option value="2">通栏 2 栏</option>
                      </Select>
                    </td>
                    <td className="py-1.5 px-2">
                      <Switch
                        checked={placement.readOnly}
                        onChange={(readOnly) => onPatchPlacement(placement.id, { readOnly })}
                        label={`字段「${field?.label ?? placement.fieldKey}」在此处只读`}
                      />
                    </td>
                    <td className="py-1.5 px-2">
                      <div className="flex items-center justify-end gap-0.5">
                        <Button variant="ghost" size="icon" className="h-7 w-7" disabled={idx === 0} aria-label={`上移字段「${field?.label ?? placement.fieldKey}」`} onClick={() => onMovePlacement(idx, idx - 1)}>
                          <ChevronUp className="w-3.5 h-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7" disabled={idx === group.placements.length - 1} aria-label={`下移字段「${field?.label ?? placement.fieldKey}」`} onClick={() => onMovePlacement(idx, idx + 1)}>
                          <ChevronDown className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-danger hover:text-danger-hover hover:bg-danger-bg"
                          aria-label={`移出字段「${field?.label ?? placement.fieldKey}」`}
                          onClick={() => onRemovePlacement(placement.id)}
                        >
                          移出
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Select
        allowClear
        placeholder="+ 添加字段到此分组"
        aria-label={`向分组「${group.title}」添加字段`}
        value=""
        className="max-w-[280px]"
        onChange={(e) => {
          if (e.target.value !== '') onAddPlacement(e.target.value);
        }}
      >
        {candidates.map((field) => (
          <option key={field.id} value={field.fieldKey}>
            {field.label}（{field.fieldKey}{field.status === 'disabled' ? '，已停用' : ''}）
          </option>
        ))}
      </Select>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// 布局配置面板
// ---------------------------------------------------------------------------

export function FormLayoutPanel({ type, fields, layouts, actions }: FormLayoutPanelProps) {
  const { busy, notice, execute, clearNotice } = useActionState();
  const [scope, setScope] = useState<EditableScope>('detail');
  const [drafts, setDrafts] = useState<Drafts | null>(null);
  const [syncWithDetail, setSyncWithDetail] = useState(true);
  const [dirty, setDirty] = useState<Record<EditableScope, boolean>>({ detail: false, create: false });
  const [selectedTabId, setSelectedTabId] = useState<string | null>(null);
  const [saveIssues, setSaveIssues] = useState<LayoutIssue[]>([]);
  const [highlightedTabId, setHighlightedTabId] = useState<string | null>(null);
  const [pendingRemoveTab, setPendingRemoveTab] = useState<TabDef | null>(null);
  const tabCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const draftsRef = useRef<Drafts | null>(null);
  draftsRef.current = drafts;

  const savedLayoutVersion = layouts.map((l) => `${l.id}:${l.updatedAt}`).join('|');

  // 草稿初始化：随「类型 + 已保存布局版本」重置；某一作用域若有未保存修改则保留其草稿
  useEffect(() => {
    const nowIso = new Date().toISOString();
    const load = (saved: FormLayout | undefined, target: LayoutScope): FormLayout =>
      saved
        ? structuredClone(saved)
        : buildStarterLayout({ layoutId: newId('lay'), typeId: type.id, scope: target, fields, idFactory: newId, nowIso });
    const savedCreate = layouts.find((l) => l.scope === 'create');
    const detail = load(layouts.find((l) => l.scope === 'detail'), 'detail');
    const create = load(savedCreate, 'create');

    setDrafts((prev) => ({
      detail: dirtyRef.current.detail && prev ? prev.detail : detail,
      create: dirtyRef.current.create && prev ? prev.create : create,
    }));
    if (!dirtyRef.current.create) {
      setSyncWithDetail(savedCreate ? Boolean(savedCreate.syncWithDetail) : true);
    }
    setSelectedTabId((prev) => {
      const next = dirtyRef.current.detail && draftsRef.current ? draftsRef.current.detail : detail;
      return next.tabs.some((tab) => tab.id === prev) ? prev : (next.tabs[0]?.id ?? null);
    });
    setSaveIssues([]);
    setHighlightedTabId(null);
    // 依赖用布局版本串而非对象数组引用：仓储每次读取都会返回新对象
  }, [type.id, savedLayoutVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const current: FormLayout | null = drafts ? drafts[scope] : null;

  const liveIssues = useMemo(() => (current ? validateLayoutForSave(current) : []), [current]);
  const issueTabIds = useMemo(
    () => new Set(saveIssues.flatMap((i) => (i.tabId ? [i.tabId] : []))),
    [saveIssues],
  );
  const issueFieldKeys = useMemo(
    () => new Set(saveIssues.flatMap((i) => (i.fieldKey ? [i.fieldKey] : []))),
    [saveIssues],
  );
  const selfLockErrorCount = liveIssues.filter((i) => i.code === 'TAB_SELF_LOCK').length;

  const selectedTab = current?.tabs.find((tab) => tab.id === selectedTabId) ?? null;
  const selfLockErrorsForSelected = useMemo(
    () => (current && selectedTab ? validateFormLayout(current).errors.filter((e) => e.tabId === selectedTab.id) : []),
    [current, selectedTab],
  );

  const placedFieldKeys = useMemo(
    () => new Set(current?.tabs.flatMap((tab) => tab.groups.flatMap((g) => g.placements.map((p) => p.fieldKey))) ?? []),
    [current],
  );
  const unplacedFields = fields.filter((f) => f.status === 'active' && !placedFieldKeys.has(f.fieldKey));

  const apply = (updater: (layout: FormLayout) => FormLayout) => {
    setDrafts((prev) => {
      if (!prev) return prev;
      if (scope === 'detail') return { detail: updater(prev.detail), create: prev.create };
      return { detail: prev.detail, create: updater(prev.create) };
    });
    setDirty((prev) => ({ ...prev, [scope]: true }));
    setSaveIssues([]);
  };

  // ---- 页签操作 ----
  const handleAddTab = () => {
    const tabId = newId('tab');
    const tabKey = newId('tab');
    apply((layout) => {
      const customCount = layout.tabs.filter((t) => t.builtinKind === 'custom').length;
      const tab: TabDef = {
        id: tabId,
        key: tabKey,
        title: `自定义页签 ${customCount + 1}`,
        builtinKind: 'custom',
        groups: [],
        sortOrder: layout.tabs.length + 1,
      };
      return { ...layout, tabs: [...layout.tabs, tab] };
    });
    setSelectedTabId(tabId);
  };

  const handleMoveTab = (tabId: string, to: number) => {
    apply((layout) => {
      const from = layout.tabs.findIndex((t) => t.id === tabId);
      if (from < 0) return layout;
      return { ...layout, tabs: renumberSortOrder(moveItem(layout.tabs, from, to)) };
    });
  };

  const handleConfirmRemoveTab = () => {
    const target = pendingRemoveTab;
    setPendingRemoveTab(null);
    if (!target) return;
    apply((layout) => ({
      ...layout,
      tabs: renumberSortOrder(layout.tabs.filter((t) => t.id !== target.id)),
    }));
    setSelectedTabId((prev) => (prev === target.id ? null : prev));
  };

  const handleToggleSync = async (next: boolean) => {
    if (!drafts) return;
    if (next) {
      // 开启同步：立即以当前详情页草稿为准落库一份同步的新建页布局
      const nowIso = new Date().toISOString();
      const synced = deriveSyncedCreateLayout({ createLayout: drafts.create, detailLayout: drafts.detail, nowIso });
      const ok = await execute(async () => {
        await actions.saveLayout(synced);
        return '新建页已切换为与详情页同步';
      });
      if (ok) {
        setSyncWithDetail(true);
        setDirty((prev) => ({ ...prev, create: false }));
      }
      return;
    }
    // 关闭同步：以同步态内容为起点进入独立编排
    setSyncWithDetail(false);
    setDrafts((prev) =>
      prev
        ? {
            ...prev,
            create: {
              ...prev.create,
              syncWithDetail: false,
              tabs: prev.detail.tabs.filter((tab) => tab.builtinKind === 'basic' || tab.builtinKind === 'custom'),
            },
          }
        : prev,
    );
    setDirty((prev) => ({ ...prev, create: true }));
    setSelectedTabId((prev) => {
      const tabs = drafts.detail.tabs.filter((tab) => tab.builtinKind === 'basic' || tab.builtinKind === 'custom');
      return tabs.some((tab) => tab.id === prev) ? prev : (tabs[0]?.id ?? null);
    });
  };

  // ---- 分组操作 ----
  const handleAddGroup = (tabId: string) => {
    const groupId = newId('grp');
    apply((layout) =>
      updateTab(layout, tabId, (tab) => ({
        ...tab,
        groups: [
          ...tab.groups,
          {
            id: groupId,
            title: `分组 ${tab.groups.length + 1}`,
            columns: 2,
            collapsible: true,
            defaultCollapsed: false,
            placements: [],
            sortOrder: tab.groups.length + 1,
          },
        ],
      })),
    );
  };

  // ---- 保存：先过引擎自锁检测与结构校验，有问题一律拦截 ----
  const handleSave = async () => {
    if (!drafts || !current) return;
    const issues = validateLayoutForSave(current);
    if (issues.length > 0) {
      setSaveIssues(issues);
      setHighlightedTabId(issues[0]?.tabId ?? null);
      if (issues[0]?.tabId) setSelectedTabId(issues[0].tabId);
      return;
    }
    const target = current;
    const isSynced = syncWithDetail;
    const createDraft = drafts.create;
    const nowIso = new Date().toISOString();
    const ok = await execute(async () => {
      const toSave: FormLayout[] = [{ ...target, updatedAt: nowIso }];
      if (scope === 'detail' && isSynced) {
        // 详情页保存时，已开启同步的新建页随之更新，避免存量副本过期
        toSave.push(deriveSyncedCreateLayout({ createLayout: createDraft, detailLayout: target, nowIso }));
      }
      for (const layout of toSave) await actions.saveLayout(layout);
      return scope === 'detail'
        ? isSynced
          ? '详情页布局已保存，新建页已同步'
          : '详情页布局已保存'
        : '新建页布局已保存';
    });
    if (ok) {
      setSaveIssues([]);
      setHighlightedTabId(null);
    }
  };

  const focusIssue = (tabId: string | undefined) => {
    if (!tabId) return;
    setHighlightedTabId(tabId);
    setSelectedTabId(tabId);
    tabCardRefs.current[tabId]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  if (!drafts || !current) {
    return (
      <div className="space-y-4">
        <PanelHeader title="页面布局" description="正在载入布局草稿…" />
      </div>
    );
  }

  const synced = scope === 'create' && syncWithDetail;
  const inheritedTabs = drafts.detail.tabs.filter((tab) => tab.builtinKind === 'basic' || tab.builtinKind === 'custom');

  return (
    <div className="space-y-4">
      <PanelHeader
        title="页面布局"
        description={
          <>
            编排「{type.name}」的详情页与新建页：增删排序页签、分组（单 / 双栏、可折叠）与字段放置项。
            保存前会执行引擎自锁检测，页签显隐条件引用仅存在于该页签内的字段时将被拦截。
          </>
        }
      >
        {dirty[scope] && !synced && (
          <span className="text-xs text-warning">有未保存的修改</span>
        )}
        {!synced && (
          <Button variant="primary" size="sm" disabled={busy || !dirty[scope]} onClick={() => void handleSave()}>
            <Save className="w-3.5 h-3.5" /> {scope === 'detail' ? '保存详情页布局' : '保存新建页布局'}
          </Button>
        )}
      </PanelHeader>

      {notice && (
        <Alert tone={notice.tone} className="justify-between">
          <span>{notice.text}</span>
          <Button variant="ghost" size="sm" onClick={clearNotice} aria-label="关闭提示">
            知道了
          </Button>
        </Alert>
      )}

      <Card className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <Tabs<EditableScope>
          variant="pill"
          ariaLabel="布局作用域"
          value={scope}
          onChange={setScope}
          items={[
            { value: 'detail', label: '详情页布局' },
            { value: 'create', label: '新建页布局' },
          ]}
        />
        {scope === 'create' && (
          <label className="inline-flex items-center gap-2 text-xs text-ink-secondary">
            <Switch
              checked={syncWithDetail}
              disabled={busy}
              onChange={(next) => void handleToggleSync(next)}
              label="新建页与详情页同步"
            />
            与详情页同步{syncWithDetail ? '（开启：新建页继承详情页的字段页签，不可单独编排）' : '（关闭：新建页独立编排）'}
          </label>
        )}
      </Card>

      {saveIssues.length > 0 && (
        <Alert tone="error" title={`保存已拦截：发现 ${saveIssues.length} 个问题，请修正后重试`}>
          <ul className="list-none space-y-1">
            {saveIssues.map((issue, idx) => (
              <li key={`${issue.code}-${issue.tabId ?? ''}-${idx}`} className="flex items-start gap-2">
                <Badge tone={issue.code === 'TAB_SELF_LOCK' ? 'red' : 'amber'}>
                  {issue.code === 'TAB_SELF_LOCK' ? 'TAB_SELF_LOCK' : '结构问题'}
                </Badge>
                <button
                  type="button"
                  className="text-left hover:underline underline-offset-2"
                  onClick={() => focusIssue(issue.tabId)}
                >
                  {issue.message}
                </button>
              </li>
            ))}
          </ul>
        </Alert>
      )}

      {!synced && selfLockErrorCount > 0 && saveIssues.length === 0 && (
        <Alert tone="warning">
          当前布局存在 {selfLockErrorCount} 处页签自锁风险，点击保存将被拦截。
        </Alert>
      )}

      {unplacedFields.length > 0 && !synced && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-2">
          <span>未放入任何页签的字段：</span>
          {unplacedFields.map((field) => (
            <code key={field.id} className="px-1.5 py-0.5 rounded-[3px] bg-warning-bg border border-[#FAD8A4] text-[#D26700] font-mono">
              {field.fieldKey}
            </code>
          ))}
        </div>
      )}

      {synced ? (
        <Card className="p-4 space-y-3">
          <div className="flex items-center gap-2">
            <LockNote>随详情页同步</LockNote>
            <span className="text-xs text-ink-2">
              新建页当前继承详情页的字段页签。如需单独编排，请关闭上方「与详情页同步」。
            </span>
          </div>
          <div className="space-y-1.5">
            {inheritedTabs.map((tab) => (
              <div key={tab.id} className="flex items-center gap-2 rounded-[6px] border border-border bg-canvas-subtle px-3 py-2 text-sm">
                <Badge tone={tab.builtinKind === 'custom' ? 'violet' : 'navy'}>{TAB_KIND_LABELS[tab.builtinKind]}</Badge>
                <span className="font-semibold text-ink-0">{tab.title}</span>
                <span className="text-xs text-ink-2">
                  {tab.groups.length} 个分组 · {tab.groups.reduce((n, g) => n + g.placements.length, 0)} 个字段
                </span>
                {tab.visibleExpr && (
                  <Badge tone="amber">显隐：{describeCondition(tab.visibleExpr, fields)}</Badge>
                )}
              </div>
            ))}
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-[216px_minmax(0,1fr)] 2xl:grid-cols-[280px_minmax(0,1fr)] gap-4 items-start">
          {/* 左：页签列表 */}
          <Card className="p-3 space-y-2">
            <SectionTitle
              trailing={
                <Badge tone="neutral">{current.tabs.length} 个页签</Badge>
              }
            >
              页签
            </SectionTitle>
            <div className="space-y-1.5">
              {current.tabs.map((tab, idx) => {
                const selected = tab.id === selectedTabId;
                const hasSelfLock = liveIssues.some((i) => i.code === 'TAB_SELF_LOCK' && i.tabId === tab.id);
                const highlighted = highlightedTabId === tab.id || issueTabIds.has(tab.id);
                const placementCount = tab.groups.reduce((n, g) => n + g.placements.length, 0);
                return (
                  <div
                    key={tab.id}
                    ref={(el) => {
                      tabCardRefs.current[tab.id] = el;
                    }}
                    className={cn(
                      'rounded-[6px] border transition-colors',
                      selected ? 'border-primary bg-primary-light' : 'border-border bg-surface hover:bg-fill-0',
                      highlighted && 'ring-2 ring-danger border-danger',
                    )}
                  >
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setSelectedTabId(tab.id)}
                      className="w-full text-left px-2.5 py-2 flex items-start gap-2 min-w-0"
                    >
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-sm font-semibold text-ink-0 truncate">{tab.title}</span>
                          {hasSelfLock && <Badge tone="red">自锁</Badge>}
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge tone={tab.builtinKind === 'custom' ? 'violet' : 'neutral'}>
                            {TAB_KIND_LABELS[tab.builtinKind]}
                          </Badge>
                          {!isSystemTab(tab) && (
                            <span className="text-xs text-ink-2">{tab.groups.length} 组 · {placementCount} 字段</span>
                          )}
                        </div>
                        {tab.visibleExpr && (
                          <div className="text-xs text-[#D26700] bg-warning-bg border border-[#FAD8A4] rounded-[3px] px-1.5 py-0.5 truncate">
                            显隐：{describeCondition(tab.visibleExpr, fields)}
                          </div>
                        )}
                      </div>
                    </button>
                    <div className="flex items-center justify-end gap-0.5 px-1 pb-1">
                      <Button variant="ghost" size="icon" className="h-6 w-6" disabled={idx === 0} aria-label={`上移页签「${tab.title}」`} onClick={() => handleMoveTab(tab.id, idx - 1)}>
                        <ChevronUp className="w-3.5 h-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-6 w-6" disabled={idx === current.tabs.length - 1} aria-label={`下移页签「${tab.title}」`} onClick={() => handleMoveTab(tab.id, idx + 1)}>
                        <ChevronDown className="w-3.5 h-3.5" />
                      </Button>
                      {tab.builtinKind === 'custom' && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 text-danger hover:text-danger-hover hover:bg-danger-bg"
                          aria-label={`删除页签「${tab.title}」`}
                          onClick={() => setPendingRemoveTab(tab)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      )}
                      {tab.builtinKind !== 'custom' && (
                        <span className="h-6 w-6 inline-flex items-center justify-center text-ink-faint" title="系统页签不可删除">
                          <Lock className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <Button variant="secondary" size="sm" className="w-full" onClick={handleAddTab}>
              <Plus className="w-3.5 h-3.5" /> 新增页签
            </Button>
          </Card>

          {/* 右：所选页签编排 */}
          <div className="space-y-4 min-w-0">
            {!selectedTab ? (
              <EmptyState
                icon={LayoutTemplate}
                title="请选择或新增一个页签"
                description="左侧列出了当前布局的全部页签；自定义页签可配置显隐条件并编排分组与字段。"
              />
            ) : (
              <>
                <Card className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={selectedTab.builtinKind === 'custom' ? 'violet' : 'navy'}>
                      {TAB_KIND_LABELS[selectedTab.builtinKind]}
                    </Badge>
                    {selectedTab.builtinKind === 'custom' ? (
                      <Input
                        value={selectedTab.title}
                        aria-label="页签标题"
                        className="max-w-[240px] font-semibold text-ink"
                        onChange={(e) =>
                          apply((layout) =>
                            updateTab(layout, selectedTab.id, (tab) => ({ ...tab, title: e.target.value })),
                          )
                        }
                      />
                    ) : (
                      <ReadOnlyValue mono={false} className="max-w-[240px]">
                        {selectedTab.title}
                      </ReadOnlyValue>
                    )}
                    <span className="text-xs text-ink-2 font-mono">key: {selectedTab.key}</span>
                  </div>

                  {isSystemTab(selectedTab) ? (
                    <p className="text-xs text-ink-muted">
                      系统页签由运行态自动渲染（{TAB_KIND_LABELS[selectedTab.builtinKind]}），不可配置显隐条件，也不承载自定义字段分组。
                    </p>
                  ) : (
                    <FormField
                      label="页签显隐条件（引用 fieldKey）"
                      hint="条件不满足时该页签隐藏。请勿引用仅存在于本页签内的字段，否则用户将无法再修改它（保存时会被引擎拦截）。"
                    >
                      <ConditionRuleEditor
                        value={selectedTab.visibleExpr}
                        fields={fields}
                        label={`页签「${selectedTab.title}」显隐条件`}
                        onChange={(expr) =>
                          apply((layout) =>
                            updateTab(layout, selectedTab.id, (tab) => ({ ...tab, visibleExpr: expr })),
                          )
                        }
                      />
                    </FormField>
                  )}

                  {selfLockErrorsForSelected.map((err) => (
                    <Alert key={err.fieldKey} tone="error" title={`TAB_SELF_LOCK · 引用字段「${err.fieldKey}」`}>
                      {err.message}
                    </Alert>
                  ))}
                </Card>

                {!isSystemTab(selectedTab) && (
                  <>
                    {selectedTab.groups.map((group, idx) => (
                      <GroupEditor
                        key={group.id}
                        group={group}
                        index={idx}
                        total={selectedTab.groups.length}
                        fields={fields}
                        issueFieldKeys={issueFieldKeys}
                        onPatch={(patch) =>
                          apply((layout) =>
                            updateGroup(layout, selectedTab.id, group.id, (g) => ({ ...g, ...patch })),
                          )
                        }
                        onMove={(to) =>
                          apply((layout) =>
                            updateTab(layout, selectedTab.id, (tab) => ({
                              ...tab,
                              groups: renumberSortOrder(moveItem(tab.groups, idx, to)),
                            })),
                          )
                        }
                        onRemove={() =>
                          apply((layout) =>
                            updateTab(layout, selectedTab.id, (tab) => ({
                              ...tab,
                              groups: renumberSortOrder(tab.groups.filter((g) => g.id !== group.id)),
                            })),
                          )
                        }
                        onAddPlacement={(fieldKey) => {
                          const placementId = newId('pl');
                          apply((layout) =>
                            updateGroup(layout, selectedTab.id, group.id, (g) => ({
                              ...g,
                              placements: [
                                ...g.placements,
                                { id: placementId, fieldKey, colSpan: 1, readOnly: false, sortOrder: g.placements.length + 1 },
                              ],
                            })),
                          );
                        }}
                        onPatchPlacement={(placementId, patch) =>
                          apply((layout) =>
                            updateGroup(layout, selectedTab.id, group.id, (g) => ({
                              ...g,
                              placements: g.placements.map((p) => (p.id === placementId ? { ...p, ...patch } : p)),
                            })),
                          )
                        }
                        onMovePlacement={(from, to) =>
                          apply((layout) =>
                            updateGroup(layout, selectedTab.id, group.id, (g) => ({
                              ...g,
                              placements: renumberSortOrder(moveItem(g.placements, from, to)),
                            })),
                          )
                        }
                        onRemovePlacement={(placementId) =>
                          apply((layout) =>
                            updateGroup(layout, selectedTab.id, group.id, (g) => ({
                              ...g,
                              placements: renumberSortOrder(g.placements.filter((p) => p.id !== placementId)),
                            })),
                          )
                        }
                      />
                    ))}
                    <Button variant="secondary" size="sm" onClick={() => handleAddGroup(selectedTab.id)}>
                      <Plus className="w-3.5 h-3.5" /> 新增分组
                    </Button>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <Dialog
        open={pendingRemoveTab !== null}
        onClose={() => setPendingRemoveTab(null)}
        title={`删除页签「${pendingRemoveTab?.title ?? ''}」？`}
        description={
          pendingRemoveTab && pendingRemoveTab.groups.some((g) => g.placements.length > 0)
            ? '该页签内仍有字段放置项，删除后这些放置项会一并移除（字段定义与历史值不受影响）。'
            : '仅移除页签本身，不影响字段定义与历史值。'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setPendingRemoveTab(null)}>取消</Button>
            <Button variant="danger" onClick={handleConfirmRemoveTab}>
              <Trash2 className="w-3.5 h-3.5" /> 删除页签
            </Button>
          </>
        }
      />
    </div>
  );
}
