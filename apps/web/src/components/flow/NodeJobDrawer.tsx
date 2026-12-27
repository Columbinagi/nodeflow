import { X } from 'lucide-react';
import type {
  FieldDef,
  IRepository,
  NodeDef,
  SubtaskInstance,
  TemplateVersion,
  User,
  WorkItemInstance,
} from '@nodeflow/domain';
import type { HighlightScope } from './graphTraversal';
import { InlineNodeDetailCard } from './InlineNodeDetailCard';
import { Badge, Button } from '../ui';

export interface NodeJobDrawerProps {
  instance: WorkItemInstance;
  templateVersion: TemplateVersion;
  nodeDef: NodeDef;
  fieldDefs: FieldDef[];
  subtasks: SubtaskInstance[];
  allInstances: WorkItemInstance[];
  users: User[];
  currentUser: User | null;
  repo: IRepository;
  onClose: () => void;
  onJumpToNode: (nodeDefId: string) => void;
  onHighlightScopeChange: (scope: HighlightScope) => void;
  onUpdated: () => Promise<void>;
}

/**
 * NodeJobDrawer — 薄壳右侧抽屉（L28 减法去重）
 * 直接复用 InlineNodeDetailCard，避免重复维护表单、阶段门与子任务两套实现。
 */
export function NodeJobDrawer({
  instance,
  templateVersion,
  nodeDef,
  fieldDefs,
  subtasks,
  allInstances,
  users,
  currentUser,
  repo,
  onClose,
  onJumpToNode,
  onUpdated,
}: NodeJobDrawerProps) {
  const isGate = nodeDef.nodeKind === 'gate';

  return (
    <aside
      className="fc-detail w-[min(640px,92vw)] max-w-full shadow-xl"
      style={{ flexBasis: 'min(640px, 92vw)', width: 'min(640px, 92vw)' }}
      aria-label={`节点作业抽屉：${nodeDef.name}`}
    >
      <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border bg-surface shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Badge tone={isGate ? 'amber' : 'blue'}>{nodeDef.nodeCode}</Badge>
          <span className="text-sm font-semibold text-ink-0 truncate">{nodeDef.name}</span>
          <span className="text-xs text-ink-2 shrink-0">· {instance.code}</span>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 w-7 p-0 shrink-0"
          aria-label="关闭抽屉"
          onClick={onClose}
        >
          <X className="w-4 h-4" />
        </Button>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 bg-canvas-subtle">
        <InlineNodeDetailCard
          instance={instance}
          templateVersion={templateVersion}
          nodeDef={nodeDef}
          fieldDefs={fieldDefs}
          subtasks={subtasks}
          allInstances={allInstances}
          users={users}
          currentUser={currentUser}
          repo={repo}
          collapsed={false}
          onToggleCollapse={() => {}}
          onJumpToNode={onJumpToNode}
          onUpdated={onUpdated}
        />
      </div>
    </aside>
  );
}
