import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Button, Dialog, Input } from '../ui';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';

export function AppShell({ children }: { children: React.ReactNode }) {
  const { workItemTypes } = useApp();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Cmd+K / Ctrl+K 占位触发
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const isInstanceWorkbench = location.pathname.startsWith('/instances/');
  const isAdmin = location.pathname.startsWith('/admin');
  const isTemplateEditor =
    isAdmin && new URLSearchParams(location.search).get('module') === 'templates';

  // 根据当前路由推导顶栏标题
  let title = '我的工作';
  let subtitle = '跨空间待办与临期聚合';
  if (location.pathname === '/notifications') {
    title = '通知中心';
    subtitle = '站内提醒与 @提及';
  } else if (isAdmin) {
    title = '空间配置';
    subtitle = isTemplateEditor
      ? '流程规则编排 · 节点属性配置 · 版本发布'
      : '空间信息 · 工作项管理 · 流程角色与权限 · 操作记录';
  } else if (isInstanceWorkbench) {
    title = '实例工作台';
    subtitle = '节点流画布 · 作业与验收抽屉 · 状态流转';
  } else if (location.pathname.includes('/types/')) {
    const typeId = location.pathname.split('/types/')[1]?.split('/')[0];
    const matched = workItemTypes.find((t) => t.id === typeId);
    if (matched) {
      title = matched.name;
      subtitle =
        matched.flowMode === 'node_flow'
          ? '节点流 · 多维表格工作台'
          : '状态流 · 多维表格工作台';
    }
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-canvas">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((v) => !v)}
        onOpenSearch={() => setSearchOpen(true)}
      />

      <div className="flex-1 min-w-0 h-full flex flex-col">
        <Topbar title={title} subtitle={subtitle} />
        <main
          className={
            isInstanceWorkbench || isTemplateEditor
              ? 'flex-1 min-h-0 overflow-hidden bg-canvas'
              : 'flex-1 min-h-0 overflow-auto bg-canvas p-5'
          }
        >
          {children}
        </main>
      </div>

      <Dialog
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        title="全局搜索（Cmd+K 占位）"
        description="本批次已预留全局搜索快捷键与弹窗入口；完整权限内全文检索将在后续批次接入。"
        footer={
          <Button variant="primary" onClick={() => setSearchOpen(false)}>
            知道了
          </Button>
        }
      >
        <div className="relative">
          <Search className="w-4 h-4 text-ink-2 absolute left-2.5 top-2" />
          <Input
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="输入编号、标题或节点名称…"
            className="pl-8"
          />
        </div>
      </Dialog>
    </div>
  );
}
