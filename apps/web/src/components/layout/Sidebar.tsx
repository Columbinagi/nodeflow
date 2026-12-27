import { NavLink } from 'react-router-dom';
import { Layers, PanelLeftClose, PanelLeftOpen, Search } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { cn } from '../../lib/utils';
import { Select } from '../ui';
import {
  BrandLogoIcon,
  MyWorkIcon,
  NodeFlowTypeIcon,
  NotificationIcon,
  PinStarIcon,
  SpaceConfigIcon,
  StateFlowTypeIcon,
} from '../ui/NavIcons';
import { UserSwitcher } from './UserSwitcher';

export interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  onOpenSearch: () => void;
}

export function Sidebar({
  collapsed,
  onToggleCollapse,
  onOpenSearch,
}: SidebarProps) {
  const {
    spaces,
    currentSpace,
    setCurrentSpaceId,
    currentUser,
    workItemTypes,
    unreadCount,
  } = useApp();

  // 仅空间管理员展示「空间配置」入口；初始化未就绪时保留可见避免闪烁
  const canConfigureSpace = !currentUser || currentUser.isSpaceAdmin;
  const pinnedTypes = workItemTypes.filter((t) => t.enabled).slice(0, 2);

  const navItemClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      'flex items-center gap-2.5 h-9 px-2 rounded-[8px] text-sm transition-colors',
      isActive
        ? 'bg-primary-light text-primary font-semibold'
        : 'text-ink-1 font-normal hover:bg-fill-0 hover:text-ink-0',
      collapsed && 'justify-center px-0',
    );

  return (
    <aside
      className={cn(
        'h-full bg-nav border-r border-border flex flex-col shrink-0 transition-[width] duration-200',
        collapsed ? 'w-[60px]' : 'w-[232px]',
      )}
    >
      {/* 顶部空间切换器 */}
      <div className="h-[52px] px-2.5 border-b border-border flex items-center gap-2 shrink-0">
        {collapsed ? (
          <button
            type="button"
            onClick={onToggleCollapse}
            className="mx-auto rounded-[8px] flex items-center justify-center shrink-0 transition-transform hover:scale-[1.04]"
            title={currentSpace ? `${currentSpace.name}（点击展开侧栏）` : '展开侧栏'}
            aria-label="展开侧栏"
          >
            <BrandLogoIcon size={30} />
          </button>
        ) : (
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <BrandLogoIcon size={28} />
            <div className="relative flex items-center min-w-0 flex-1">
              <Layers className="w-3.5 h-3.5 text-ink-2 absolute left-2 pointer-events-none" />
              <Select
                aria-label="切换空间"
                value={currentSpace?.id ?? ''}
                onChange={(e) => setCurrentSpaceId(e.target.value)}
                className="w-full h-8 pl-7 pr-6 text-sm font-semibold text-ink-0 bg-transparent border-transparent hover:bg-fill-0 rounded-[6px]"
              >
                {spaces.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        )}
      </div>

      {/* 全局搜索触发按钮（无框轻填充栏） */}
      <div className="px-2.5 pt-2.5 pb-2 shrink-0">
        <button
          type="button"
          onClick={onOpenSearch}
          className={cn(
            'group w-full h-8 rounded-[8px] border border-transparent bg-fill-0 hover:bg-surface hover:border-border-control hover:shadow-[0_1px_2px_rgba(28,31,35,0.05)] text-ink-2 hover:text-ink-1 flex items-center gap-2 px-2.5 text-xs transition-all',
            collapsed && 'justify-center px-0',
          )}
          title="全局搜索 (Cmd+K)"
        >
          <Search className="w-3.5 h-3.5 shrink-0" />
          {!collapsed && (
            <>
              <span className="flex-1 text-left truncate">全局搜索…</span>
              <span className="inline-flex items-center gap-[3px] shrink-0" aria-hidden="true">
                {['⌘', 'K'].map((k) => (
                  <kbd
                    key={k}
                    className="min-w-[18px] h-[18px] px-1 inline-flex items-center justify-center rounded-[5px] bg-surface border border-border-control shadow-[0_1px_0_rgba(28,31,35,0.08)] text-[10.5px] font-semibold leading-none text-ink-1 font-sans"
                  >
                    {k}
                  </kbd>
                ))}
              </span>
            </>
          )}
        </button>
      </div>

      {/* 主导航 */}
      <nav className="flex-1 min-h-0 overflow-auto px-2.5 py-1 space-y-4">
        {/* 功能区 */}
        <div className="space-y-0.5">
          {!collapsed && (
            <div className="px-2 pb-1.5 text-[11px] font-medium tracking-[0.02em] text-ink-faint truncate">
              功能区
            </div>
          )}

          <NavLink to="/" end className={navItemClass} title="我的工作">
            {({ isActive }) => (
              <>
                <MyWorkIcon active={isActive} />
                {!collapsed && <span className="truncate">我的工作</span>}
              </>
            )}
          </NavLink>

          <NavLink to="/notifications" className={navItemClass} title="通知中心">
            {({ isActive }) => (
              <>
                <div className="relative shrink-0">
                  <NotificationIcon active={isActive} />
                  {unreadCount > 0 && collapsed && (
                    <span className="absolute -top-[3px] -right-[3px] w-2 h-2 rounded-full bg-danger ring-2 ring-nav" />
                  )}
                </div>
                {!collapsed && (
                  <>
                    <span className="flex-1 truncate">通知中心</span>
                    {unreadCount > 0 && (
                      <span className="min-w-[18px] h-[18px] px-[5px] inline-flex items-center justify-center rounded-full text-[11px] font-semibold bg-danger text-white leading-none tabular-nums shadow-[0_1px_2px_rgba(249,57,32,0.3)]">
                        {unreadCount}
                      </span>
                    )}
                  </>
                )}
              </>
            )}
          </NavLink>

          {workItemTypes.map((type) => (
            <NavLink
              key={type.id}
              to={`/spaces/${type.spaceId}/types/${type.id}`}
              className={navItemClass}
              title={type.name}
            >
              {({ isActive }) => (
                <>
                  {type.flowMode === 'node_flow' ? (
                    <NodeFlowTypeIcon active={isActive} />
                  ) : (
                    <StateFlowTypeIcon active={isActive} />
                  )}
                  {!collapsed && (
                    <div className="flex-1 min-w-0 flex items-center justify-between gap-1.5">
                      <span className="truncate">{type.name}</span>
                      <span
                        className={cn(
                          'text-[10.5px] font-normal leading-none shrink-0 px-1.5 h-[18px] inline-flex items-center rounded-full transition-colors',
                          isActive ? 'bg-surface/80 text-primary/80' : 'text-ink-faint',
                        )}
                      >
                        {type.flowMode === 'node_flow' ? '节点流' : '状态流'}
                      </span>
                    </div>
                  )}
                </>
              )}
            </NavLink>
          ))}

          {/* 空间配置紧放在功能区下方 */}
          {canConfigureSpace && (
            <NavLink to="/admin" className={navItemClass} title="空间配置">
              {({ isActive }) => (
                <>
                  <SpaceConfigIcon active={isActive} />
                  {!collapsed && <span className="truncate">空间配置</span>}
                </>
              )}
            </NavLink>
          )}
        </div>

        {/* 空间置顶 / 个人常用 */}
        {!collapsed && (
          <div className="space-y-0.5 pt-3 border-t border-border">
            <div className="px-2 pb-1.5 text-[11px] font-medium tracking-[0.02em] text-ink-faint truncate">
              空间置顶
            </div>
            {pinnedTypes.length > 0 ? (
              pinnedTypes.map((type) => (
                <NavLink
                  key={`pin-${type.id}`}
                  to={`/spaces/${type.spaceId}/types/${type.id}`}
                  className={() =>
                    'flex items-center gap-2.5 h-8 px-2 rounded-[8px] text-[13px] font-normal text-ink-1 hover:bg-fill-0 hover:text-ink-0 transition-colors'
                  }
                  title={`置顶：${type.name}`}
                >
                  <span className="w-5 h-5 inline-flex items-center justify-center shrink-0">
                    <PinStarIcon className="w-[15px] h-[15px]" />
                  </span>
                  <span className="truncate">{type.name}</span>
                </NavLink>
              ))
            ) : (
              <div className="px-2 py-2 text-xs text-ink-faint">
                暂无置顶入口
              </div>
            )}
          </div>
        )}
      </nav>

      {/* 左下角：当前用户切换 + 折叠/展开按钮 */}
      <div className="p-2.5 border-t border-border shrink-0">
        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            <UserSwitcher collapsed />
            <button
              type="button"
              onClick={onToggleCollapse}
              className="w-8 h-8 rounded-[8px] flex items-center justify-center text-ink-2 hover:bg-fill-0 hover:text-ink-0 transition-colors"
              title="展开侧栏"
              aria-label="展开侧栏"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            <UserSwitcher />
            <button
              type="button"
              onClick={onToggleCollapse}
              className="w-8 h-8 rounded-[8px] flex items-center justify-center text-ink-2 hover:bg-fill-0 hover:text-ink-0 transition-colors shrink-0"
              title="收起侧栏"
              aria-label="收起侧栏"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
