import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronRight,
  Database,
  History,
  LogOut,
  Settings2,
} from 'lucide-react';
import type { WorkItemType } from '@nodeflow/domain';
import { useApp } from '../context/AppContext';
import { Alert, Badge, Button, Card, Select, Tabs } from '../components/ui';
import { EmptyState, FLOW_MODE_LABELS, IconByName, LockNote, ReadOnlyValue } from '../components/admin/AdminShared';
import { SpaceAndRecyclePanel } from '../components/admin/SpaceAndRecyclePanel';
import { WorkItemTypePanel } from '../components/admin/WorkItemTypePanel';
import { FieldCenterPanel } from '../components/admin/FieldCenterPanel';
import { FormLayoutPanel } from '../components/admin/FormLayoutPanel';
import { RoleCenterPanel } from '../components/admin/RoleCenterPanel';
import { TemplateEditorPanel } from '../components/admin/templates/TemplateEditorPanel';
import { useAdminActions } from '../components/admin/useAdminActions';
import { useAdminData } from '../components/admin/useAdminData';

type AdminModuleId = 'space' | 'types' | 'fields' | 'layout' | 'roles' | 'templates' | 'audit';
type PrimaryTabId = 'space' | 'types' | 'roles' | 'audit';
type TypeConfigTabId = 'basic' | 'fields' | 'layout' | 'templates' | 'roles';

const MODULE_IDS: ReadonlyArray<AdminModuleId> = [
  'space',
  'types',
  'fields',
  'layout',
  'roles',
  'templates',
  'audit',
];

function isModuleId(value: string | null): value is AdminModuleId {
  return value !== null && MODULE_IDS.some((id) => id === value);
}

const PRIMARY_TABS: ReadonlyArray<{ value: PrimaryTabId; label: string }> = [
  { value: 'space', label: '空间信息' },
  { value: 'types', label: '工作项管理' },
  { value: 'roles', label: '流程角色与权限' },
  { value: 'audit', label: '操作记录' },
];

const TYPE_CONFIG_TABS: ReadonlyArray<{ value: TypeConfigTabId; label: string }> = [
  { value: 'basic', label: '基本信息' },
  { value: 'fields', label: '字段管理' },
  { value: 'layout', label: '页面布局' },
  { value: 'templates', label: '流程规则' },
  { value: 'roles', label: '流程角色' },
];

/** 顶层「流程角色与权限」模块使用的轻量类型切换条 */
function TypeScopeBar({
  types,
  selected,
  onChange,
  onManageTypes,
}: {
  types: WorkItemType[];
  selected: WorkItemType;
  onChange: (typeId: string) => void;
  onManageTypes: () => void;
}) {
  return (
    <Card className="px-4 py-2.5 flex flex-wrap items-center gap-3">
      <span className="text-xs font-semibold text-ink-1">工作项类型</span>
      <Select
        aria-label="选择要配置的工作项类型"
        value={selected.id}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-[200px] max-w-full font-medium"
      >
        {types.map((type) => (
          <option key={type.id} value={type.id}>
            {type.name}
            {type.enabled ? '' : ' · 已停用'}
          </option>
        ))}
      </Select>
      <Badge tone={selected.flowMode === 'node_flow' ? 'blue' : 'green'}>
        {FLOW_MODE_LABELS[selected.flowMode]}
      </Badge>
      {!selected.enabled && <Badge tone="neutral">已停用：仅关闭新建入口，配置仍可编辑</Badge>}
      <Button variant="ghost" size="sm" onClick={onManageTypes} className="ml-auto">
        管理工作项
      </Button>
    </Card>
  );
}

/** 具体工作项类型「基本信息」摘要与快捷编辑入口 */
function TypeBasicInfoPanel({
  type,
  fieldCount,
  roleCount,
  templateCount,
  onOpenManageList,
  onOpenTab,
}: {
  type: WorkItemType;
  fieldCount: number;
  roleCount: number;
  templateCount: number;
  onOpenManageList: () => void;
  onOpenTab: (tab: TypeConfigTabId) => void;
}) {
  return (
    <div className="space-y-4">
      <Card className="p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-[6px] bg-primary-light text-primary flex items-center justify-center shrink-0">
              <IconByName name={type.icon} className="w-5 h-5" />
            </span>
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-base font-semibold text-ink-0 truncate">{type.name}</h2>
                <Badge tone={type.flowMode === 'node_flow' ? 'blue' : 'green'}>
                  {FLOW_MODE_LABELS[type.flowMode]}
                </Badge>
                {!type.enabled && <Badge tone="neutral">已停用</Badge>}
              </div>
              <p className="text-xs text-ink-2">
                {type.description || '暂未填写类型说明，可在工作项列表中点击「编辑」完善名称、编号前缀与复制白名单。'}
              </p>
            </div>
          </div>
          <Button variant="secondary" size="md" onClick={onOpenManageList}>
            <Settings2 className="w-3.5 h-3.5" /> 返回列表编辑属性
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-border">
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-ink-2">typeKey</div>
            <ReadOnlyValue>
              <LockNote>不可变</LockNote>
              {type.typeKey}
            </ReadOnlyValue>
          </div>
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-ink-2">编号前缀</div>
            <ReadOnlyValue>{type.codePrefix}</ReadOnlyValue>
          </div>
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-ink-2">流程模式</div>
            <ReadOnlyValue mono={false}>
              <LockNote>不可变</LockNote>
              {FLOW_MODE_LABELS[type.flowMode]}
            </ReadOnlyValue>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-4 space-y-2">
          <div className="text-xs font-medium text-ink-2">自定义字段</div>
          <div className="text-xl font-semibold text-ink-0 tabular-nums">{fieldCount}</div>
          <Button variant="ghost" size="sm" onClick={() => onOpenTab('fields')} className="-ml-2">
            配置字段管理
          </Button>
        </Card>
        <Card className="p-4 space-y-2">
          <div className="text-xs font-medium text-ink-2">流程模板</div>
          <div className="text-xl font-semibold text-ink-0 tabular-nums">{templateCount}</div>
          <Button variant="ghost" size="sm" onClick={() => onOpenTab('templates')} className="-ml-2">
            编排流程规则
          </Button>
        </Card>
        <Card className="p-4 space-y-2">
          <div className="text-xs font-medium text-ink-2">流程角色</div>
          <div className="text-xl font-semibold text-ink-0 tabular-nums">{roleCount}</div>
          <Button variant="ghost" size="sm" onClick={() => onOpenTab('roles')} className="-ml-2">
            管理流程角色
          </Button>
        </Card>
      </div>
    </div>
  );
}

/** 操作记录占位面板（不改动 packages/domain，仅展示空间配置摘要与审计说明） */
function AuditOverviewPanel({
  spaceName,
  typeCount,
  deletedCount,
}: {
  spaceName: string;
  typeCount: number;
  deletedCount: number;
}) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-4 space-y-1">
          <div className="text-xs font-medium text-ink-2">当前空间</div>
          <div className="text-sm font-semibold text-ink-0 truncate">{spaceName || '未选择'}</div>
        </Card>
        <Card className="p-4 space-y-1">
          <div className="text-xs font-medium text-ink-2">已配置工作项类型</div>
          <div className="text-xl font-semibold text-ink-0 tabular-nums">{typeCount}</div>
        </Card>
        <Card className="p-4 space-y-1">
          <div className="text-xs font-medium text-ink-2">回收站实例数</div>
          <div className="text-xl font-semibold text-ink-0 tabular-nums">{deletedCount}</div>
        </Card>
      </div>

      <EmptyState
        icon={History}
        title="空间级操作记录视图"
        description="单条工作项的流转与变更留痕已实时写入本地审计日志，可在具体实例详情的「操作记录」页签中查看。空间级全局审计检索列表将在后续后端批次接入。"
      />
    </div>
  );
}

export function AdminLayoutPage() {
  const { currentSpace, dataVersion } = useApp();
  const spaceId = currentSpace?.id ?? '';
  const data = useAdminData(spaceId, dataVersion);
  const actions = useAdminActions();
  const [searchParams, setSearchParams] = useSearchParams();

  const requestedModule = searchParams.get('module');
  const activeModule: AdminModuleId = isModuleId(requestedModule) ? requestedModule : 'space';
  const requestedTypeId = searchParams.get('type');
  const isImmersiveTemplateEditor = activeModule === 'templates';

  // 判断当前是否处于「具体工作项类型配置」二级视图
  const isTypeDetailView =
    activeModule === 'fields' ||
    activeModule === 'layout' ||
    activeModule === 'templates' ||
    ((activeModule === 'types' || activeModule === 'roles') && Boolean(requestedTypeId));

  const primaryTab: PrimaryTabId =
    isTypeDetailView || activeModule === 'types'
      ? 'types'
      : activeModule === 'roles'
        ? 'roles'
        : activeModule === 'audit'
          ? 'audit'
          : 'space';

  const typeConfigTab: TypeConfigTabId =
    activeModule === 'fields'
      ? 'fields'
      : activeModule === 'layout'
        ? 'layout'
        : activeModule === 'templates'
          ? 'templates'
          : activeModule === 'roles'
            ? 'roles'
            : 'basic';

  const selectedType: WorkItemType | undefined =
    data.types.find((t) => t.id === requestedTypeId) ??
    data.types.find((t) => t.enabled) ??
    data.types[0];

  const navigatePrimary = useCallback(
    (tab: PrimaryTabId) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          params.set('module', tab);
          // 切到一级 Tab 时清除 type 参数，确保返回工作项列表/顶层角色视图
          params.delete('type');
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const navigateToTypeModule = useCallback(
    (moduleId: Exclude<AdminModuleId, 'space' | 'audit'>, typeId?: string) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          params.set('module', moduleId);
          const target = typeId ?? prev.get('type') ?? selectedType?.id;
          if (target) params.set('type', target);
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams, selectedType?.id],
  );

  const navigateTypeTab = useCallback(
    (tab: TypeConfigTabId) => {
      const targetModule: Exclude<AdminModuleId, 'space' | 'audit'> =
        tab === 'basic' ? 'types' : tab;
      navigateToTypeModule(targetModule, selectedType?.id);
    },
    [navigateToTypeModule, selectedType?.id],
  );

  const exitTypeConfig = useCallback(() => {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        params.set('module', 'types');
        params.delete('type');
        return params;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  const handleSelectType = useCallback(
    (typeId: string) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          params.set('type', typeId);
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  // 加载与错误状态
  if (!data.initialized) {
    return (
      <div className="p-10 text-center text-sm text-ink-2">
        {data.error ? '空间配置加载失败' : '正在加载空间配置…'}
      </div>
    );
  }

  if (data.error) {
    return (
      <div className={isImmersiveTemplateEditor ? 'p-5' : undefined}>
        <Alert tone="error" title="空间配置加载失败">
          {data.error}
        </Alert>
      </div>
    );
  }

  // 二级视图：具体工作项类型配置
  // 流程规则沉浸画布态：压扁至单层 40px 二级 Tab，保证上方总高 ≤ 96px（N-01）
  if (isTypeDetailView) {
    const headerBar = isImmersiveTemplateEditor ? (
      <div className="bg-surface border-b border-border px-4 h-10 flex items-center justify-between gap-3 shrink-0">
        <Tabs<TypeConfigTabId>
          variant="line"
          ariaLabel="工作项配置页签"
          value={typeConfigTab}
          onChange={navigateTypeTab}
          items={TYPE_CONFIG_TABS}
        />
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs shrink-0" onClick={exitTypeConfig}>
          <LogOut className="w-3.5 h-3.5" />
          退出编辑
        </Button>
      </div>
    ) : (
      <div className="bg-surface border-b border-border px-5 shrink-0">
        <div className="h-11 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 min-w-0 text-sm">
            <button
              type="button"
              onClick={exitTypeConfig}
              className="inline-flex items-center gap-1 text-ink-2 hover:text-primary font-normal transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              返回工作项列表
            </button>
            <ChevronRight className="w-3.5 h-3.5 text-ink-faint shrink-0" />
            <span className="font-semibold text-ink-0 truncate">
              {selectedType ? `${selectedType.name} 配置` : '工作项配置'}
            </span>
            {selectedType && (
              <Badge tone={selectedType.flowMode === 'node_flow' ? 'blue' : 'green'} className="ml-1">
                {FLOW_MODE_LABELS[selectedType.flowMode]}
              </Badge>
            )}
          </div>
          <Button variant="secondary" size="sm" onClick={exitTypeConfig}>
            <LogOut className="w-3.5 h-3.5" />
            退出编辑
          </Button>
        </div>
        <div className="border-t border-border">
          <Tabs<TypeConfigTabId>
            variant="line"
            ariaLabel="工作项配置页签"
            value={typeConfigTab}
            onChange={navigateTypeTab}
            items={TYPE_CONFIG_TABS}
          />
        </div>
      </div>
    );

    if (isImmersiveTemplateEditor) {
      return (
        <div key={spaceId} className="h-full min-h-0 flex flex-col bg-canvas">
          {headerBar}
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface">
            {selectedType ? (
              <TemplateEditorPanel
                key={`templates-${selectedType.id}`}
                spaceId={spaceId}
                type={selectedType}
                allTypes={data.types}
                onSelectType={handleSelectType}
                onBackToAdmin={exitTypeConfig}
                templates={data.templatesOf(selectedType.id)}
                versionsOf={data.versionsOf}
                fields={data.fieldsOf(selectedType.id)}
                roles={data.rolesOf(selectedType.id)}
                users={data.users}
                actions={actions}
              />
            ) : (
              <div className="p-8">
                <EmptyState
                  icon={Database}
                  title="当前空间还没有工作项类型"
                  description="请先在工作项管理中新建一个工作项类型，再编排流程规则。"
                >
                  <Button variant="primary" size="sm" onClick={exitTypeConfig}>
                    返回新建工作项类型
                  </Button>
                </EmptyState>
              </div>
            )}
          </div>
        </div>
      );
    }

    return (
      <div key={spaceId} className="space-y-4">
        <div className="-mx-5 -mt-5">{headerBar}</div>

        {data.loading && (
          <div className="text-xs text-ink-2" role="status">
            正在同步最新配置…
          </div>
        )}

        {!selectedType ? (
          <EmptyState
            icon={Database}
            title="当前空间还没有工作项类型"
            description="字段、布局、流程规则与流程角色都挂在具体类型下。请先新建一个工作项类型。"
          >
            <Button variant="primary" size="sm" onClick={exitTypeConfig}>
              去新建工作项类型
            </Button>
          </EmptyState>
        ) : (
          <>
            {typeConfigTab === 'basic' && (
              <TypeBasicInfoPanel
                type={selectedType}
                fieldCount={data.fieldsOf(selectedType.id).length}
                roleCount={data.rolesOf(selectedType.id).length}
                templateCount={data.templatesOf(selectedType.id).length}
                onOpenManageList={exitTypeConfig}
                onOpenTab={navigateTypeTab}
              />
            )}
            {typeConfigTab === 'fields' && (
              <div className="-mx-5 -mb-5 -mt-4">
                <FieldCenterPanel
                  key={`fields-${selectedType.id}`}
                  type={selectedType}
                  fields={data.fieldsOf(selectedType.id)}
                  allTypes={data.types}
                  actions={actions}
                />
              </div>
            )}
            {typeConfigTab === 'layout' && (
              <FormLayoutPanel
                key={`layout-${selectedType.id}`}
                type={selectedType}
                fields={data.fieldsOf(selectedType.id)}
                layouts={data.layoutsOf(selectedType.id)}
                actions={actions}
              />
            )}
            {typeConfigTab === 'roles' && (
              <RoleCenterPanel
                key={`roles-${selectedType.id}`}
                type={selectedType}
                roles={data.rolesOf(selectedType.id)}
                users={data.users}
                actions={actions}
              />
            )}
          </>
        )}
      </div>
    );
  }

  // 一级视图：横向 Tab 壳子（空间信息 | 工作项管理 | 流程角色与权限 | 操作记录）
  return (
    <div key={spaceId} className="space-y-4">
      <div className="-mx-5 -mt-5 bg-surface border-b border-border px-5">
        <Tabs<PrimaryTabId>
          variant="line"
          ariaLabel="空间配置导航"
          value={primaryTab}
          onChange={navigatePrimary}
          items={PRIMARY_TABS}
        />
      </div>

      {data.loading && (
        <div className="text-xs text-ink-2" role="status">
          正在同步最新配置…
        </div>
      )}

      {primaryTab === 'space' && (
        <SpaceAndRecyclePanel
          space={data.space}
          types={data.types}
          deletedInstances={data.deletedInstances}
          actions={actions}
        />
      )}

      {primaryTab === 'types' && (
        <WorkItemTypePanel
          spaceId={spaceId}
          types={data.types}
          fieldsOf={data.fieldsOf}
          actions={actions}
          onConfigureFields={(typeId) => navigateToTypeModule('fields', typeId)}
          onOpenTypeConfig={(typeId) => navigateToTypeModule('fields', typeId)}
        />
      )}

      {primaryTab === 'roles' && (
        selectedType ? (
          <div className="space-y-4">
            <TypeScopeBar
              types={data.types}
              selected={selectedType}
              onChange={handleSelectType}
              onManageTypes={() => navigatePrimary('types')}
            />
            <RoleCenterPanel
              key={`roles-${selectedType.id}`}
              type={selectedType}
              roles={data.rolesOf(selectedType.id)}
              users={data.users}
              actions={actions}
            />
          </div>
        ) : (
          <EmptyState
            icon={Database}
            title="当前空间还没有工作项类型"
            description="流程角色挂在具体工作项类型下，请先新建一个工作项类型。"
          >
            <Button variant="primary" size="sm" onClick={() => navigatePrimary('types')}>
              去新建类型
            </Button>
          </EmptyState>
        )
      )}

      {primaryTab === 'audit' && (
        <AuditOverviewPanel
          spaceName={currentSpace?.name ?? ''}
          typeCount={data.types.length}
          deletedCount={data.deletedInstances.length}
        />
      )}
    </div>
  );
}
