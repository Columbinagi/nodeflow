import { useEffect, useState } from 'react';
import {
  transitionState,
  type EdgeDef,
  type FieldDef,
  type IRepository,
  type TemplateVersion,
  type User,
  type WorkItemInstance,
} from '@nodeflow/domain';
import { FieldRenderer } from '../forms/FieldRenderer';
import { Alert, Button, Dialog } from '../ui';

export interface StateTransitionDialogProps {
  open: boolean;
  onClose: () => void;
  instance: WorkItemInstance;
  templateVersion: TemplateVersion;
  edge: EdgeDef | null;
  fieldDefs: FieldDef[];
  users: User[];
  allInstances: WorkItemInstance[];
  currentUser: User | null;
  repo: IRepository;
  onSuccess: () => Promise<void>;
}

/**
 * 状态流（FSM）流转表单弹窗（对齐飞书项目状态变更为 XXX 确认弹窗）
 */
export function StateTransitionDialog({
  open,
  onClose,
  instance,
  templateVersion,
  edge,
  fieldDefs,
  users,
  allInstances,
  currentUser,
  repo,
  onSuccess,
}: StateTransitionDialogProps) {
  const [formDraft, setFormDraft] = useState<Record<string, unknown>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open && edge) {
      setFormDraft({ ...instance.fields });
      setError(null);
    }
  }, [open, edge?.id, instance.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const targetNode = edge
    ? templateVersion.nodes.find((n) => n.id === edge.targetNodeId)
    : undefined;

  const handleSubmit = async () => {
    if (!edge || !currentUser) return;
    setBusy(true);
    try {
      const res = transitionState({
        instance,
        templateVersion,
        targetStateId: edge.targetNodeId,
        actor: currentUser,
        formValues: formDraft,
      });
      if (!res.ok) {
        setError(res.error ?? '状态流转失败');
        return;
      }
      const targetName = targetNode?.name ?? edge.targetNodeId;
      await repo.saveInstance(
        res.updatedInstance,
        currentUser.id,
        `状态流转：${instance.status} → ${targetName}`,
      );
      setError(null);
      onClose();
      await onSuccess();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open && Boolean(edge)}
      onClose={onClose}
      size="md"
      title={
        edge
          ? edge.label || `状态变更为：${targetNode?.name ?? edge.targetNodeId}`
          : '状态流转'
      }
      description="按模板流转表单校验必填项，提交后记录操作留痕。"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button variant="primary" onClick={() => void handleSubmit()} disabled={busy}>
            确认变更
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        {edge && edge.transitionFormFields.length > 0 ? (
          edge.transitionFormFields.map((ref) => {
            const fDef = fieldDefs.find((f) => f.fieldKey === ref.fieldKey);
            if (!fDef) return null;
            return (
              <FieldRenderer
                key={ref.fieldKey}
                field={fDef}
                value={formDraft[ref.fieldKey]}
                onChange={(val) =>
                  setFormDraft((prev) => ({ ...prev, [ref.fieldKey]: val }))
                }
                required={ref.required}
                readOnly={ref.readOnly}
                users={users}
                instances={allInstances}
              />
            );
          })
        ) : (
          <p className="text-sm text-ink-2">
            当前流转无需填写额外字段，点击「确认变更」即可推进状态。
          </p>
        )}
      </div>
    </Dialog>
  );
}
