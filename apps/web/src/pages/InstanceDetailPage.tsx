import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  getDetailOpenMode,
  InstanceDetailView,
  setDetailOpenMode,
  type DetailOpenMode,
} from '../components/flow/InstanceDetailView';

/**
 * 前台工作项详情路由壳
 * - 挂载可复用的 InstanceDetailView
 * - 记忆全屏 / 右侧半屏抽屉 (~50vw) 偏好
 */
export function InstanceDetailPage() {
  const { instanceId = '' } = useParams();
  const [layoutMode, setLayoutMode] = useState<DetailOpenMode>(() => getDetailOpenMode());

  useEffect(() => {
    setDetailOpenMode(layoutMode);
  }, [layoutMode]);

  const handleToggleLayoutMode = () => {
    setLayoutMode((prev) => (prev === 'fullscreen' ? 'drawer' : 'fullscreen'));
  };

  if (layoutMode === 'drawer') {
    return (
      <div className="h-full w-full relative bg-canvas overflow-hidden">
        <div className="h-full w-full flex items-center justify-center p-8 text-sm text-ink-2">
          右侧半屏抽屉预览模式（按 Cmd/Ctrl + Shift + S 或点击右上角图标切换全屏）
        </div>
        <aside className="fixed top-0 right-0 bottom-0 z-40 w-[52vw] min-w-[680px] max-w-[100vw] bg-surface border-l border-border shadow-panel">
          <InstanceDetailView
            instanceId={instanceId}
            layoutMode="drawer"
            onToggleLayoutMode={handleToggleLayoutMode}
            onClose={() => setLayoutMode('fullscreen')}
          />
        </aside>
      </div>
    );
  }

  return (
    <InstanceDetailView
      instanceId={instanceId}
      layoutMode="fullscreen"
      onToggleLayoutMode={handleToggleLayoutMode}
    />
  );
}
