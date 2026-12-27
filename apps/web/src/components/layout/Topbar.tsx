import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Button, Dialog } from '../ui';

export interface TopbarProps {
  title: string;
  subtitle?: string;
}

export function Topbar({ title, subtitle }: TopbarProps) {
  const { resetDemoData } = useApp();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  const handleReset = async () => {
    setResetting(true);
    try {
      await resetDemoData();
      setConfirmOpen(false);
    } finally {
      setResetting(false);
    }
  };

  return (
    <>
      <header className="h-[52px] bg-surface border-b border-border px-5 flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0 flex items-center gap-2.5">
          <h1 className="text-sm font-semibold text-ink-0 tracking-[-0.01em] truncate">{title}</h1>
          {subtitle && (
            <>
              <span aria-hidden="true" className="hidden md:inline-block w-px h-3 bg-border-control shrink-0" />
              <span className="hidden md:inline text-xs text-ink-2 truncate">
                {subtitle}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="ghost"
            size="md"
            onClick={() => setConfirmOpen(true)}
            className="text-ink-2 hover:text-ink-0 rounded-[8px]"
            title="清空本地修改并恢复默认演示数据"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">重置演示数据</span>
          </Button>
        </div>
      </header>

      <Dialog
        open={confirmOpen}
        onClose={() => !resetting && setConfirmOpen(false)}
        title="确认重置演示数据？"
        description="此操作将清空当前浏览器 IndexedDB 中的所有本地修改，并重新恢复为默认通用演示种子数据（节点流 12 节点 + 6 实例，状态流 4 状态 + 4 实例）。"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setConfirmOpen(false)}
              disabled={resetting}
            >
              取消
            </Button>
            <Button variant="danger" onClick={handleReset} disabled={resetting}>
              {resetting ? '重置中…' : '确认重置'}
            </Button>
          </>
        }
      />
    </>
  );
}
