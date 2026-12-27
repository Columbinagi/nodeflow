import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Trash2,
  X,
} from 'lucide-react';
import {
  applyBatchInstanceUpdate,
  buildCsvString,
  deriveInstanceStatus,
  initializeNodeInstancesForTemplate,
  type ConditionGroup,
  type FieldDef,
  type GroupSpec,
  type SortSpec,
  type SubtaskInstance,
  type TemplateVersion,
  type ViewDef,
  type ViewQueryResult,
  type ViewQueryRow,
  type WorkItemInstance,
} from '@nodeflow/domain';
import { useApp } from '../context/AppContext';
import { Button, Dialog, Input } from '../components/ui';
import { NodeJobDrawer } from '../components/flow/NodeJobDrawer';
import {
  InstanceDetailView,
  getDetailOpenMode,
  setDetailOpenMode,
} from '../components/flow/InstanceDetailView';
import { ViewTabsBar, type SupportedViewMode } from '../components/table/ViewTabsBar';
import { TableToolbar } from '../components/table/TableToolbar';
import { MultiDimTable } from '../components/table/MultiDimTable';
import { BatchActionBar } from '../components/table/BatchActionBar';
import {
  KanbanBoardView,
  type KanbanQuickCreatePatch,
} from '../components/views/KanbanBoardView';
import { GanttTimelineView } from '../components/views/GanttTimelineView';
import {
  BatchActionParamsSchema,
  DEFAULT_PERSONAL_PREFS,
  SaveViewConfigSchema,
  buildColumnCatalog,
  clearPersonalPrefs,
  getCsvCellValue,
  isPublicConfigDirty,
  loadPersonalPrefs,
  sanitizeCsvFilename,
  savePersonalPrefs,
  type PersonalTablePrefs,
  type RowHeightMode,
} from '../components/table/tableUtils';
import { cn } from '../lib/utils';

interface ToastState {
  tone: 'ok' | 'err' | 'warn';
  message: string;
}

interface ActiveDrawerState {
  instanceId: string;
  nodeDefId: string;
  templateVersion: TemplateVersion;
  subtasks: SubtaskInstance[];
}

export function SpaceWorkItemPage() {
  const { spaceId = 'sp_general', typeId = 'type_tech' } = useParams();
  const navigate = useNavigate();
  const { repo, users, workItemTypes, currentUser, dataVersion, refreshWorkspace } = useApp();

  const currentType = workItemTypes.find((t) => t.id === typeId);

  const [views, setViews] = useState<ViewDef[]>([]);
  const [activeViewId, setActiveViewId] = useState<string>('');
  const [fieldDefs, setFieldDefs] = useState<FieldDef[]>([]);
  const [allInstances, setAllInstances] = useState<WorkItemInstance[]>([]);
  const [activeTemplateVersion, setActiveTemplateVersion] = useState<TemplateVersion | null>(null);

  // 当前视图的公共配置草稿（筛选/排序/分组/终止开关）
  const [draftFilterTree, setDraftFilterTree] = useState<ConditionGroup | undefined>(undefined);
  const [draftSorts, setDraftSorts] = useState<SortSpec[]>([]);
  const [draftGroupBy, setDraftGroupBy] = useState<GroupSpec[]>([]);
  const [draftIncludeTerminated, setDraftIncludeTerminated] = useState(false);

  // 个人临时调整（存 localStorage，不污染公共视图）
  const [personalPrefs, setPersonalPrefs] = useState<PersonalTablePrefs>(DEFAULT_PERSONAL_PREFS);
  const [searchQuery, setSearchQuery] = useState('');

  const [queryResult, setQueryResult] = useState<ViewQueryResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);

  // 快捷新建 / 回收站 / 反馈提示 / 节点抽屉 / 详情半屏预览抽屉
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [recycleTarget, setRecycleTarget] = useState<WorkItemInstance | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawerState | null>(null);
  const [previewInstanceId, setPreviewInstanceId] = useState<string | null>(null);
  const [kpiCollapsed, setKpiCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('nf_kpi_strip_collapsed') === '1';
    } catch {
      return false;
    }
  });

  const toggleKpiCollapsed = useCallback(() => {
    setKpiCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('nf_kpi_strip_collapsed', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const notify = useCallback((tone: 'ok' | 'err' | 'warn', message: string) => {
    setToast({ tone, message });
  }, []);

  const activeView = useMemo(
    () => views.find((v) => v.id === activeViewId),
    [views, activeViewId],
  );

  // 列目录（系统列 + 6 流程投影控件 + 当前类型自定义字段）
  const columns = useMemo(
    () => buildColumnCatalog(fieldDefs, currentType?.flowMode ?? 'node_flow'),
    [fieldDefs, currentType?.flowMode],
  );

  // 加载视图列表、字段定义、当前模板版本与全量实例（供抽屉关系引用、看板/甘特与批量更新）
  useEffect(() => {
    let active = true;
    const loadMeta = async () => {
      const [list, fields, insts, tpls] = await Promise.all([
        repo.listViews(spaceId, typeId),
        repo.listFields(typeId),
        repo.listInstances(spaceId),
        repo.listTemplates(spaceId, typeId),
      ]);
      const latestTpl = tpls[0];
      const latestVer = latestTpl ? await repo.getTemplateVersion(latestTpl.latestVersionId) : null;
      if (!active) return;
      setViews(list);
      setFieldDefs(fields);
      setAllInstances(insts);
      setActiveTemplateVersion(latestVer ?? null);
      setActiveViewId((prev) => {
        if (prev && list.some((v) => v.id === prev)) return prev;
        return (list.find((v) => v.isDefault) ?? list[0])?.id ?? '';
      });
    };
    void loadMeta();
    return () => {
      active = false;
    };
  }, [repo, spaceId, typeId, dataVersion]);

  // 切换视图时同步公共草稿与个人偏好
  useEffect(() => {
    if (!activeView) return;
    setDraftFilterTree(activeView.filterTree);
    setDraftSorts(activeView.sorts ?? []);
    setDraftGroupBy(activeView.groupBy ?? []);
    setDraftIncludeTerminated(Boolean(activeView.includeTerminated));
    setPersonalPrefs(loadPersonalPrefs(activeView.id));
    setSelectedIds([]);
  }, [activeView?.id, activeView?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  // 执行统一 ViewQuery 查询
  useEffect(() => {
    let active = true;
    const runQuery = async () => {
      setLoading(true);
      const res = await repo.queryInstances({
        spaceId,
        typeId,
        viewKind: activeView?.viewKind ?? 'condition',
        fixedInstanceIds: activeView?.fixedInstanceIds,
        filterTree: draftFilterTree,
        sorts: draftSorts,
        groupBy: draftGroupBy,
        projections: activeView?.projections ?? [],
        includeTerminated: draftIncludeTerminated,
        includeDeleted: false,
        pagination: { pageSize: 200 },
      });
      if (!active) return;
      setQueryResult(res);
      setLoading(false);
    };
    void runQuery();
    return () => {
      active = false;
    };
  }, [
    repo,
    spaceId,
    typeId,
    activeView?.id,
    activeView?.viewKind,
    activeView?.fixedInstanceIds,
    activeView?.projections,
    draftFilterTree,
    draftSorts,
    draftGroupBy,
    draftIncludeTerminated,
    dataVersion,
  ]);

  const allRows = queryResult?.rows ?? [];

  const rows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allRows;
    return allRows.filter(
      (r) =>
        r.instance.code.toLowerCase().includes(q) ||
        r.instance.title.toLowerCase().includes(q) ||
        (r.instance.description ?? '').toLowerCase().includes(q),
    );
  }, [allRows, searchQuery]);

  // 顶部轻量 KPI 指标卡统计（总数 / 已完成 / 参与人数 / 我参与的）
  const kpiStats = useMemo(() => {
    const total = rows.length;
    const completed = rows.filter((r) => r.instance.isCompleted).length;
    const participantSet = new Set<string>();
    let mine = 0;
    const myId = currentUser?.id;

    for (const r of rows) {
      let isMine = false;
      for (const uid of r.instance.ownerIds) {
        participantSet.add(uid);
        if (uid === myId) isMine = true;
      }
      for (const uid of r.controls.participants) {
        participantSet.add(uid);
        if (uid === myId) isMine = true;
      }
      if (myId && !isMine && (r.instance.currentAssigneeIds.includes(myId) || r.instance.watchers.includes(myId))) {
        isMine = true;
      }
      if (isMine) mine += 1;
    }

    return {
      total,
      completed,
      participants: participantSet.size,
      mine,
    };
  }, [rows, currentUser?.id]);

  // 单击工作项名称：按 localStorage('nf_detail_open_mode') 默认全屏，'drawer' 时打开右侧半屏抽屉预览
  const handleOpenInstance = useCallback(
    (instance: WorkItemInstance) => {
      if (getDetailOpenMode() === 'drawer') {
        setPreviewInstanceId(instance.id);
      } else {
        navigate(`/instances/${instance.id}`);
      }
    },
    [navigate],
  );

  const previewInstance = useMemo(
    () => (previewInstanceId ? allInstances.find((i) => i.id === previewInstanceId) ?? null : null),
    [previewInstanceId, allInstances],
  );

  // 更新个人偏好并落 localStorage
  const updatePersonalPrefs = useCallback(
    (updater: (prev: PersonalTablePrefs) => PersonalTablePrefs) => {
      setPersonalPrefs((prev) => {
        const next = updater(prev);
        if (activeViewId) savePersonalPrefs(activeViewId, next);
        return next;
      });
    },
    [activeViewId],
  );

  const hasUnsavedPublicChanges = useMemo(
    () =>
      isPublicConfigDirty(activeView, {
        filterTree: draftFilterTree,
        sorts: draftSorts,
        groupBy: draftGroupBy,
        includeTerminated: draftIncludeTerminated,
      }),
    [activeView, draftFilterTree, draftSorts, draftGroupBy, draftIncludeTerminated],
  );

  const hasPersonalTweaks = useMemo(() => {
    return (
      personalPrefs.rowHeight !== 'standard' ||
      !personalPrefs.pinPrimary ||
      Object.keys(personalPrefs.columnWidths).length > 0 ||
      personalPrefs.hiddenColumnIds.length > 0 ||
      personalPrefs.columnOrder.length > 0
    );
  }, [personalPrefs]);

  // ── 视图 CRUD & 公共/个人分离 ───────────────────────────────────────────
  const activeViewMode: SupportedViewMode =
    activeView?.viewMode === 'kanban' || activeView?.viewMode === 'gantt'
      ? activeView.viewMode
      : 'table';

  const handleChangeViewMode = async (mode: SupportedViewMode) => {
    if (!activeView || activeViewMode === mode) return;
    const updated: ViewDef = {
      ...activeView,
      viewMode: mode,
      updatedAt: new Date().toISOString(),
    };
    await repo.saveView(updated);
    setViews((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
    setSelectedIds([]);
  };

  const handleCreateView = async (
    name: string,
    viewKind: 'condition' | 'fixed',
    viewMode: SupportedViewMode,
  ) => {
    const nowIso = new Date().toISOString();
    const newId = `view_${Date.now().toString(36)}`;
    const newView: ViewDef = {
      id: newId,
      spaceId,
      typeId,
      name,
      viewKind,
      viewMode,
      sorts: [],
      groupBy: [],
      projections: [],
      fixedInstanceIds: viewKind === 'fixed' ? rows.map((r) => r.instance.id) : [],
      includeTerminated: false,
      isDefault: false,
      sortOrder: views.length,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await repo.saveView(newView);
    setViews((prev) => [...prev, newView]);
    setActiveViewId(newId);
    notify('ok', `已创建${viewKind === 'fixed' ? '固定' : '条件'}视图「${name}」`);
  };

  const handleSaveAsNewView = async (
    name: string,
    viewKind: 'condition' | 'fixed',
    viewMode: SupportedViewMode,
  ) => {
    const nowIso = new Date().toISOString();
    const newId = `view_${Date.now().toString(36)}`;
    const newView: ViewDef = {
      id: newId,
      spaceId,
      typeId,
      name,
      viewKind,
      viewMode,
      filterTree: viewKind === 'condition' ? draftFilterTree : undefined,
      sorts: draftSorts,
      groupBy: draftGroupBy,
      projections: activeView?.projections ?? [],
      fixedInstanceIds: viewKind === 'fixed' ? rows.map((r) => r.instance.id) : [],
      includeTerminated: draftIncludeTerminated,
      isDefault: false,
      sortOrder: views.length,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await repo.saveView(newView);
    setViews((prev) => [...prev, newView]);
    setActiveViewId(newId);
    notify('ok', `已另存为新视图「${name}」`);
  };

  const handleSavePublicConfig = async () => {
    if (!activeView) return;
    const parsed = SaveViewConfigSchema.safeParse({
      filterTree: draftFilterTree,
      sorts: draftSorts,
      groupBy: draftGroupBy,
      includeTerminated: draftIncludeTerminated,
    });
    if (!parsed.success) {
      notify('err', `视图配置校验未通过：${parsed.error.issues[0]?.message ?? '参数异常'}`);
      return;
    }
    const updated: ViewDef = {
      ...activeView,
      filterTree: parsed.data.filterTree,
      sorts: parsed.data.sorts,
      groupBy: parsed.data.groupBy,
      includeTerminated: parsed.data.includeTerminated,
      updatedAt: new Date().toISOString(),
    };
    await repo.saveView(updated);
    setViews((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
    notify('ok', `已保存视图「${updated.name}」的公共配置`);
  };

  const handleRenameView = async (viewId: string, name: string) => {
    const target = views.find((v) => v.id === viewId);
    if (!target) return;
    const updated: ViewDef = { ...target, name, updatedAt: new Date().toISOString() };
    await repo.saveView(updated);
    setViews((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
    notify('ok', `视图已重命名为「${name}」`);
  };

  const handleDuplicateView = async (viewId: string) => {
    const target = views.find((v) => v.id === viewId);
    if (!target) return;
    const nowIso = new Date().toISOString();
    const copy: ViewDef = {
      ...target,
      id: `view_${Date.now().toString(36)}`,
      name: `${target.name}（副本）`,
      isDefault: false,
      sortOrder: views.length,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await repo.saveView(copy);
    setViews((prev) => [...prev, copy]);
    setActiveViewId(copy.id);
    notify('ok', `已复制视图「${copy.name}」`);
  };

  const handleDeleteView = async (viewId: string) => {
    if (views.length <= 1) return;
    await repo.deleteView(viewId);
    clearPersonalPrefs(viewId);
    const remaining = views.filter((v) => v.id !== viewId);
    setViews(remaining);
    setActiveViewId((remaining.find((v) => v.isDefault) ?? remaining[0])?.id ?? '');
    notify('ok', '已删除视图配置');
  };

  const handleResetToViewDefault = () => {
    if (!activeView) return;
    setDraftFilterTree(activeView.filterTree);
    setDraftSorts(activeView.sorts ?? []);
    setDraftGroupBy(activeView.groupBy ?? []);
    setDraftIncludeTerminated(Boolean(activeView.includeTerminated));
    clearPersonalPrefs(activeView.id);
    setPersonalPrefs(DEFAULT_PERSONAL_PREFS);
    notify('ok', '已重置为当前视图默认配置');
  };

  // ── 列配置 ──────────────────────────────────────────────────────────────
  const handleToggleColumnHidden = (colId: string, hidden: boolean) => {
    updatePersonalPrefs((prev) => {
      const set = new Set(prev.hiddenColumnIds);
      if (hidden) set.add(colId);
      else set.delete(colId);
      return { ...prev, hiddenColumnIds: [...set] };
    });
  };

  const handleMoveColumn = (colId: string, direction: 'up' | 'down') => {
    updatePersonalPrefs((prev) => {
      const base =
        prev.columnOrder.length > 0
          ? [...prev.columnOrder, ...columns.map((c) => c.id).filter((id) => !prev.columnOrder.includes(id))]
          : columns.map((c) => c.id);
      const idx = base.indexOf(colId);
      if (idx <= 0) return prev;
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx <= 0 || swapIdx >= base.length) return prev;
      const temp = base[idx]!;
      base[idx] = base[swapIdx]!;
      base[swapIdx] = temp;
      return { ...prev, columnOrder: base };
    });
  };

  const handleColumnWidthChange = (colId: string, width: number) => {
    const clamped = Math.max(72, Math.min(680, Math.round(width)));
    updatePersonalPrefs((prev) => ({
      ...prev,
      columnWidths: { ...prev.columnWidths, [colId]: clamped },
    }));
  };

  // ── 行内真编辑 ──────────────────────────────────────────────────────────
  const handleInlineEditInstance = async (
    instance: WorkItemInstance,
    patch: {
      title?: string;
      priority?: string;
      ownerIds?: string[];
      plannedEnd?: string;
      fieldKey?: string;
      fieldValue?: unknown;
    },
  ) => {
    if (!currentUser) return;
    const nowIso = new Date().toISOString();
    const next: WorkItemInstance = {
      ...instance,
      title: patch.title ?? instance.title,
      priority: patch.priority ?? instance.priority,
      ownerIds: patch.ownerIds ?? instance.ownerIds,
      plannedEnd: 'plannedEnd' in patch ? patch.plannedEnd : instance.plannedEnd,
      fields:
        patch.fieldKey !== undefined
          ? { ...instance.fields, [patch.fieldKey]: patch.fieldValue }
          : instance.fields,
      updatedBy: currentUser.id,
      updatedAt: nowIso,
    };
    const desc =
      patch.title !== undefined
        ? `行内修改标题为「${patch.title}」`
        : patch.priority !== undefined
        ? `行内修改优先级`
        : patch.ownerIds !== undefined
        ? `行内调整负责人`
        : 'plannedEnd' in patch
        ? `行内修改计划截止日为 ${patch.plannedEnd ?? '空'}`
        : `行内编辑字段 ${patch.fieldKey}`;
    await repo.saveInstance(next, currentUser.id, `${instance.code} ${desc}`);
    await refreshWorkspace();
    notify('ok', `已保存 ${instance.code}（${desc}）`);
  };

  // ── 打开真作业验收抽屉（复用 T1.4 NodeJobDrawer） ─────────────────────────
  const handleOpenNodeDrawer = async (instance: WorkItemInstance, nodeDefId: string) => {
    const [tv, subs] = await Promise.all([
      repo.getTemplateVersion(instance.templateVersionId),
      repo.listSubtasks(instance.id),
    ]);
    if (!tv) {
      notify('err', '未找到该实例对应的流程模板版本');
      return;
    }
    setActiveDrawer({
      instanceId: instance.id,
      nodeDefId,
      templateVersion: tv,
      subtasks: subs,
    });
  };

  const handleDrawerUpdated = async () => {
    await refreshWorkspace();
    if (!activeDrawer) return;
    const subs = await repo.listSubtasks(activeDrawer.instanceId);
    setActiveDrawer((prev) => (prev ? { ...prev, subtasks: subs } : null));
  };

  const drawerInstance = useMemo(
    () =>
      activeDrawer
        ? allInstances.find((i) => i.id === activeDrawer.instanceId) ?? null
        : null,
    [activeDrawer, allInstances],
  );
  const drawerNodeDef = useMemo(
    () =>
      activeDrawer
        ? activeDrawer.templateVersion.nodes.find((n) => n.id === activeDrawer.nodeDefId) ?? null
        : null,
    [activeDrawer],
  );

  // ── 批量操作（共用 batchId + 自动跳过冻结实例） ───────────────────────────
  const runBatchPatch = async (
    actionName: string,
    patch: Parameters<typeof applyBatchInstanceUpdate>[2],
  ) => {
    if (!currentUser || selectedIds.length === 0) return;
    setBatchBusy(true);
    try {
      const result = applyBatchInstanceUpdate(allInstances, selectedIds, patch, {
        actorId: currentUser.id,
        isSpaceAdmin: currentUser.isSpaceAdmin,
      });

      for (const updated of result.updated) {
        await repo.saveInstance(
          updated,
          currentUser.id,
          `[batchId:${result.batchId}] 批量${actionName} ${updated.code}`,
        );
      }

      if (result.updated.length > 0) {
        await repo.appendAuditLog({
          id: `audit_${Date.now().toString(36)}`,
          spaceId,
          actorId: currentUser.id,
          action: 'instance.batch_update',
          objectType: 'instance',
          objectId: result.batchId,
          summary: `[batchId:${result.batchId}] 批量${actionName}：成功 ${result.updated.length} 项${
            result.skippedFrozenIds.length > 0
              ? `，跳过已冻结 ${result.skippedFrozenIds.length} 项`
              : ''
          }`,
          afterJson: {
            batchId: result.batchId,
            updatedIds: result.updated.map((u) => u.id),
            skippedFrozenIds: result.skippedFrozenIds,
          },
          source: 'ui',
          createdAt: new Date().toISOString(),
        });
      }

      setSelectedIds([]);
      await refreshWorkspace();

      if (result.skippedFrozenIds.length > 0) {
        const skippedCodes = result.skippedFrozenIds
          .map((id) => allInstances.find((i) => i.id === id)?.code ?? id)
          .join('、');
        notify(
          'warn',
          `已批量${actionName} ${result.updated.length} 项；自动跳过 ${result.skippedFrozenIds.length} 个已冻结实例：${skippedCodes}`,
        );
      } else {
        notify('ok', `已批量${actionName} ${result.updated.length} 项（批次 ${result.batchId}）`);
      }
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBatchRemoveFromFixedView = async () => {
    if (!activeView || activeView.viewKind !== 'fixed' || selectedIds.length === 0) return;
    const parsed = BatchActionParamsSchema.safeParse({
      targetIds: selectedIds,
      action: 'remove_fixed',
    });
    if (!parsed.success) return;
    const removeSet = new Set(selectedIds);
    const updated: ViewDef = {
      ...activeView,
      fixedInstanceIds: activeView.fixedInstanceIds.filter((id) => !removeSet.has(id)),
      updatedAt: new Date().toISOString(),
    };
    await repo.saveView(updated);
    setViews((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
    setSelectedIds([]);
    notify('ok', `已从固定视图「${activeView.name}」移除 ${removeSet.size} 项`);
  };

  // ── CSV 导出（仅导出勾选行，UTF-8 BOM + 当前可见列） ─────────────────────
  const handleExportCsv = () => {
    const targetRows =
      selectedIds.length > 0
        ? rows.filter((r) => selectedIds.includes(r.instance.id))
        : rows;
    if (targetRows.length === 0) return;

    const hiddenSet = new Set(personalPrefs.hiddenColumnIds);
    const orderedVisible = [...columns]
      .filter((c) => c.isPrimary || !hiddenSet.has(c.id))
      .sort((a, b) => {
        if (a.isPrimary) return -1;
        if (b.isPrimary) return 1;
        const ia = personalPrefs.columnOrder.indexOf(a.id);
        const ib = personalPrefs.columnOrder.indexOf(b.id);
        if (ia === -1 && ib === -1) return 0;
        if (ia === -1) return 1;
        if (ib === -1) return -1;
        return ia - ib;
      });

    const csv = buildCsvString(
      orderedVisible.map((col) => ({
        key: col.id,
        header: col.label,
        accessor: (row: ViewQueryRow) => getCsvCellValue(row, col, users),
      })),
      targetRows,
    );

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = sanitizeCsvFilename(activeView?.name ?? currentType?.name ?? 'nodeflow');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    notify('ok', `已导出 ${targetRows.length} 行（UTF-8 BOM，Excel 中文不乱码）`);
  };

  // ── 快捷新建与软删回收站 ────────────────────────────────────────────────
  const createInstanceWithPatch = async (
    title: string,
    patch?: KanbanQuickCreatePatch,
  ) => {
    const trimmed = title.trim();
    if (!trimmed || !currentType || !currentUser) return;
    const templates = await repo.listTemplates(spaceId, typeId);
    const tpl = templates[0];
    if (!tpl) return;
    const ver = await repo.getTemplateVersion(tpl.latestVersionId);
    if (!ver) return;

    const nowIso = new Date().toISOString();
    const instId = `inst_${Date.now().toString(36)}`;
    const nextCode = `${currentType.codePrefix}-${100 + currentType.codeSeq}`;
    const isNodeFlow = currentType.flowMode === 'node_flow';
    const initialNodeInstances = isNodeFlow
      ? initializeNodeInstancesForTemplate(instId, ver, {
          evalValues: {},
          defaultEntryAssigneeId: currentUser.id,
          nowIso,
        })
      : [];

    const initialFields: Record<string, unknown> = {};
    if (patch?.fieldKey !== undefined && patch.fieldValue !== undefined) {
      initialFields[patch.fieldKey] = patch.fieldValue;
    }

    const draftInstance: WorkItemInstance = {
      id: instId,
      spaceId,
      typeId,
      code: nextCode,
      templateId: tpl.id,
      templateVersionId: ver.id,
      title: trimmed,
      description: patch
        ? '通过看板行内新建（写入本地 IndexedDB）'
        : '通过多维表格快捷新建（写入本地 IndexedDB）',
      status: patch?.status ?? ver.nodes[0]?.name ?? '待处理',
      currentStateId: isNodeFlow ? undefined : patch?.currentStateId ?? ver.nodes[0]?.id,
      isCompleted: false,
      lifecycleState: 'active',
      deletionState: 'active',
      ownerIds: [currentUser.id],
      currentAssigneeIds: [currentUser.id],
      priority: patch?.priority ?? 'opt_pri_p2',
      watchers: [currentUser.id],
      fields: initialFields,
      lockedFieldKeys: [],
      archivedFieldKeys: [],
      nodeInstances: initialNodeInstances,
      createdBy: currentUser.id,
      createdAt: nowIso,
      updatedBy: currentUser.id,
      updatedAt: nowIso,
    };

    const finalInstance = isNodeFlow
      ? deriveInstanceStatus(draftInstance, ver)
      : draftInstance;

    await repo.saveInstance(
      finalInstance,
      currentUser.id,
      `快速新建实例 ${nextCode}「${trimmed}」`,
    );

    await repo.saveWorkItemType(
      { ...currentType, codeSeq: currentType.codeSeq + 1, updatedAt: nowIso },
      currentUser.id,
    );

    await refreshWorkspace();
    notify('ok', `已创建 ${nextCode}「${trimmed}」`);
  };

  const handleQuickCreate = async () => {
    await createInstanceWithPatch(newTitle);
    setNewTitle('');
    setCreateOpen(false);
  };

  const handleMoveToRecycle = async () => {
    if (!recycleTarget || !currentUser) return;
    const target = recycleTarget;
    setRecycleTarget(null);
    await repo.softDeleteInstance(target.id, currentUser.id);
    setSelectedIds((prev) => prev.filter((id) => id !== target.id));
    await refreshWorkspace();
    notify('ok', '已移入回收站（30 天内可恢复）');
  };

  return (
    <div className="w-full min-w-0 pb-16 bg-surface rounded-[10px] border border-border overflow-visible">
      {/* 反馈提示条 */}
      {toast && (
        <div
          role={toast.tone === 'err' ? 'alert' : 'status'}
          className={cn(
            'mx-4 mt-3 rounded-[6px] border px-3 py-2 text-xs flex items-center justify-between gap-2',
            toast.tone === 'ok' && 'bg-success-bg border-transparent text-[#25772F]',
            toast.tone === 'warn' && 'bg-warning-bg border-transparent text-[#D26700]',
            toast.tone === 'err' && 'bg-danger-bg border-transparent text-[#D52515]',
          )}
        >
          <div className="flex items-center gap-2">
            {toast.tone === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : toast.tone === 'warn' ? (
              <Info className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="font-medium">{toast.message}</span>
          </div>
          <button
            type="button"
            aria-label="关闭提示"
            onClick={() => setToast(null)}
            className="opacity-60 hover:opacity-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 顶部轻量可折叠 KPI 指标条（直接呼吸于白底，发丝底线分隔，无双层闭合框） */}
      <section
        aria-label="视图指标概览"
        className="w-full bg-surface border-b border-border overflow-hidden rounded-t-[10px]"
      >
        {kpiCollapsed ? (
          <div className="h-9 px-4 flex items-center justify-between gap-4 text-xs text-ink-2">
            <div className="flex items-center gap-5 tabular-nums">
              <span>
                总数 <b className="font-semibold text-ink-0 ml-1">{kpiStats.total}</b>
              </span>
              <span>
                已完成 <b className="font-semibold text-ink-0 ml-1">{kpiStats.completed}</b>
              </span>
              <span>
                参与人数 <b className="font-semibold text-ink-0 ml-1">{kpiStats.participants}</b>
              </span>
              <span>
                我参与的 <b className="font-semibold text-ink-0 ml-1">{kpiStats.mine}</b>
              </span>
            </div>
            <button
              type="button"
              onClick={toggleKpiCollapsed}
              className="inline-flex items-center gap-1 text-xs text-ink-2 hover:text-primary transition-colors whitespace-nowrap"
              aria-label="展开指标概览"
            >
              <span>展开</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="relative h-[68px] grid grid-cols-4 items-center">
            {[
              { label: '总数', value: kpiStats.total },
              { label: '已完成', value: kpiStats.completed },
              { label: '参与人数', value: kpiStats.participants },
              { label: '我参与的', value: kpiStats.mine },
            ].map((item, idx) => (
              <div
                key={item.label}
                className="relative flex flex-col items-center justify-center h-full px-3 min-w-0"
              >
                {idx > 0 && (
                  <span
                    className="absolute left-0 top-1/2 -translate-y-1/2 w-px h-8 bg-border"
                    aria-hidden="true"
                  />
                )}
                <span className="text-xs font-normal text-ink-2 leading-4 truncate">
                  {item.label}
                </span>
                <span className="text-[20px] font-semibold text-ink-0 leading-[30px] tabular-nums mt-0.5">
                  {item.value}
                </span>
              </div>
            ))}
            <button
              type="button"
              onClick={toggleKpiCollapsed}
              aria-label="折叠指标概览"
              title="折叠指标概览"
              className="absolute top-1.5 right-1.5 h-6 w-6 rounded-[6px] inline-flex items-center justify-center text-ink-faint hover:text-ink-0 hover:bg-fill-0 transition-colors"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </section>

      {/* 飞书项目式统一工作表区：无外层冗余双框，靠留白与发丝线分层 */}
      <div className="w-full min-w-0 bg-surface overflow-visible">
        <ViewTabsBar
          views={views}
          activeViewId={activeViewId}
          activeViewMode={activeViewMode}
          hasUnsavedPublicChanges={hasUnsavedPublicChanges}
          hasPersonalTweaks={hasPersonalTweaks}
          onSelectView={setActiveViewId}
          onChangeViewMode={handleChangeViewMode}
          onCreateView={handleCreateView}
          onRenameView={handleRenameView}
          onDuplicateView={handleDuplicateView}
          onDeleteView={handleDeleteView}
          onSavePublicConfig={handleSavePublicConfig}
          onSaveAsNewView={handleSaveAsNewView}
          onResetToViewDefault={handleResetToViewDefault}
        />

        <TableToolbar
          columns={columns}
          hiddenColumnIds={personalPrefs.hiddenColumnIds}
          columnOrder={personalPrefs.columnOrder}
          pinPrimary={personalPrefs.pinPrimary}
          rowHeight={personalPrefs.rowHeight}
          filterTree={draftFilterTree}
          sorts={draftSorts}
          groupBy={draftGroupBy}
          searchQuery={searchQuery}
          includeTerminated={draftIncludeTerminated}
          fieldDefs={fieldDefs}
          users={users}
          createDisabled={Boolean(currentType && !currentType.enabled)}
          onChangeFilter={setDraftFilterTree}
          onChangeSorts={setDraftSorts}
          onChangeGroupBy={setDraftGroupBy}
          onChangeSearchQuery={setSearchQuery}
          onToggleColumnHidden={handleToggleColumnHidden}
          onMoveColumn={handleMoveColumn}
          onTogglePinPrimary={(pin) => updatePersonalPrefs((p) => ({ ...p, pinPrimary: pin }))}
          onChangeRowHeight={(mode: RowHeightMode) =>
            updatePersonalPrefs((p) => ({ ...p, rowHeight: mode }))
          }
          onChangeIncludeTerminated={setDraftIncludeTerminated}
          onOpenCreate={() => setCreateOpen(true)}
        />

        {/* 核心多视图投影（100% 复用 ViewQuery queryResult.rows） */}
        {loading ? (
          <div className="p-10 text-center text-sm text-ink-2">正在加载数据…</div>
        ) : activeViewMode === 'kanban' ? (
          <KanbanBoardView
            rows={rows}
            flowMode={currentType?.flowMode ?? 'node_flow'}
            templateVersion={activeTemplateVersion}
            fieldDefs={fieldDefs}
            users={users}
            currentUser={currentUser}
            allInstances={allInstances}
            repo={repo}
            onOpenInstance={handleOpenInstance}
            onQuickCreateInGroup={createInstanceWithPatch}
            onInstanceUpdated={refreshWorkspace}
            onNotify={notify}
          />
        ) : activeViewMode === 'gantt' ? (
          rows.length === 0 ? (
            <div className="p-10 text-center text-sm text-ink-2">
              {searchQuery.trim()
                ? '未找到匹配的工作项，请调整查找关键字。'
                : '当前视图筛选条件下暂无实例，可调整筛选条件或点击「+ 新建」。'}
            </div>
          ) : (
            <GanttTimelineView
              rows={rows}
              templateVersion={activeTemplateVersion}
              users={users}
              currentUser={currentUser}
              repo={repo}
              onOpenInstance={handleOpenInstance}
              onInstanceUpdated={refreshWorkspace}
              onNotify={notify}
            />
          )
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-sm text-ink-2">
            {searchQuery.trim()
              ? '未找到匹配的工作项，请调整查找关键字。'
              : '当前视图筛选条件下暂无实例，可调整筛选条件或点击「+ 新建」。'}
          </div>
        ) : (
          <MultiDimTable
            rows={rows}
            groups={searchQuery.trim() ? undefined : queryResult?.groups}
            groupBy={searchQuery.trim() ? [] : draftGroupBy}
            columns={columns}
            hiddenColumnIds={personalPrefs.hiddenColumnIds}
            columnOrder={personalPrefs.columnOrder}
            columnWidths={personalPrefs.columnWidths}
            pinPrimary={personalPrefs.pinPrimary}
            rowHeight={personalPrefs.rowHeight}
            selectedIds={selectedIds}
            users={users}
            currentUser={currentUser}
            fieldDefs={fieldDefs}
            onToggleSelect={(id, checked) =>
              setSelectedIds((prev) =>
                checked ? [...new Set([...prev, id])] : prev.filter((x) => x !== id),
              )
            }
            onToggleSelectAll={(checked) =>
              setSelectedIds(checked ? rows.map((r) => r.instance.id) : [])
            }
            onColumnWidthChange={handleColumnWidthChange}
            onInlineEditInstance={handleInlineEditInstance}
            onOpenInstance={handleOpenInstance}
            onOpenNodeDrawer={(inst, nodeDefId) => void handleOpenNodeDrawer(inst, nodeDefId)}
            onRequestRecycle={(inst) => setRecycleTarget(inst)}
            onNotify={notify}
          />
        )}
      </div>

      {/* 4. 悬浮批量操作条（含导出 CSV） */}
      <BatchActionBar
        selectedCount={selectedIds.length}
        isFixedView={activeView?.viewKind === 'fixed'}
        users={users}
        busy={batchBusy}
        onClearSelection={() => setSelectedIds([])}
        onBatchPriority={(priorityId) => runBatchPatch('改优先级', { priority: priorityId })}
        onBatchOwner={(ownerId) => runBatchPatch('改负责人', { ownerIds: [ownerId] })}
        onBatchPlannedEnd={(plannedEnd) => runBatchPatch('改截止日', { plannedEnd })}
        onBatchTerminate={(reason) => runBatchPatch('终止', { terminate: { reason } })}
        onBatchSoftDelete={() => runBatchPatch('移入回收站', { softDelete: true })}
        onExportSelectedCsv={handleExportCsv}
        onBatchRemoveFromFixedView={handleBatchRemoveFromFixedView}
      />

      {/* 4.5 右侧半屏抽屉预览（~52vw，直接挂载完整 InstanceDetailView） */}
      {previewInstance && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-[var(--nf-overlay-bg)]"
          onClick={() => setPreviewInstanceId(null)}
        >
          <aside
            className="w-[clamp(720px,52vw,960px)] max-w-[100vw] h-full bg-surface border-l border-border rounded-none shadow-panel overflow-hidden flex flex-col transition-transform duration-200 ease-[cubic-bezier(0.2,0,0,1)]"
            aria-label="工作项半屏详情抽屉"
            onClick={(e) => e.stopPropagation()}
          >
            <InstanceDetailView
              instanceId={previewInstance.id}
              layoutMode="drawer"
              onToggleLayoutMode={() => {
                setDetailOpenMode('fullscreen');
                const id = previewInstance.id;
                setPreviewInstanceId(null);
                navigate(`/instances/${id}`);
              }}
              onClose={() => setPreviewInstanceId(null)}
            />
          </aside>
        </div>
      )}

      {/* 5. 右侧作业与验收抽屉（直接复用 T1.4 NodeJobDrawer） */}
      {activeDrawer && drawerInstance && drawerNodeDef && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/20 backdrop-blur-[1px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setActiveDrawer(null);
          }}
        >
          <div className="h-full flex justify-end">
            <NodeJobDrawer
              instance={drawerInstance}
              templateVersion={activeDrawer.templateVersion}
              nodeDef={drawerNodeDef}
              fieldDefs={fieldDefs}
              subtasks={activeDrawer.subtasks}
              allInstances={allInstances}
              users={users}
              currentUser={currentUser}
              repo={repo}
              onClose={() => setActiveDrawer(null)}
              onJumpToNode={(nextNodeDefId) =>
                setActiveDrawer((prev) => (prev ? { ...prev, nodeDefId: nextNodeDefId } : null))
              }
              onHighlightScopeChange={() => {}}
              onUpdated={handleDrawerUpdated}
            />
          </div>
        </div>
      )}

      {/* 回收站二次确认弹窗 */}
      <Dialog
        open={recycleTarget !== null}
        onClose={() => setRecycleTarget(null)}
        title={`将 ${recycleTarget?.code ?? ''} 移入回收站？`}
        description="实例将从默认视图隐藏并进入 30 天回收站，期间可在「空间后台配置 → 空间与回收站」一键恢复或彻底删除。"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRecycleTarget(null)}>
              取消
            </Button>
            <Button variant="danger" onClick={() => void handleMoveToRecycle()}>
              <Trash2 className="w-3.5 h-3.5" /> 确认移入回收站
            </Button>
          </>
        }
      >
        {recycleTarget && (
          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-ink-secondary break-words">
            <span className="font-bold text-ink">{recycleTarget.title}</span>
          </div>
        )}
      </Dialog>

      {/* 快捷新建弹窗 */}
      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={`快速新建 · ${currentType?.name ?? '工作项'}`}
        description="写入本地 IndexedDB 持久化存储，刷新浏览器仍保留。"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              onClick={() => void handleQuickCreate()}
              disabled={!newTitle.trim()}
            >
              创建实例
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <label className="text-xs font-semibold text-ink-secondary block">
            实例标题
          </label>
          <Input
            autoFocus
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="例如：Q1 通用模板梳理"
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleQuickCreate();
            }}
          />
        </div>
      </Dialog>
    </div>
  );
}
