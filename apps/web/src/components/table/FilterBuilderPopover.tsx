import { useMemo } from 'react';
import { Filter, Plus, Trash2 } from 'lucide-react';
import type {
  ConditionExpr,
  ConditionGroup,
  ConditionLeaf,
  ConditionOperator,
  DynamicDatePreset,
  FieldDef,
  User,
} from '@nodeflow/domain';
import { Button, DatePicker, Input, Popover, Select } from '../ui';
import {
  DYNAMIC_DATE_PRESETS,
  OPERATOR_LABELS,
  buildFilterFields,
  countConditionRules,
  type FilterFieldOption,
} from './tableUtils';
import { cn } from '../../lib/utils';

export interface FilterBuilderPopoverProps {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  filterTree: ConditionGroup | undefined;
  onChange: (next: ConditionGroup | undefined) => void;
  fieldDefs: readonly FieldDef[];
  users: readonly User[];
}

function defaultLeaf(fields: readonly FilterFieldOption[]): ConditionLeaf {
  const first = fields[0] ?? { fieldKey: 'title', label: '标题', dataType: 'text' };
  return {
    kind: 'rule',
    fieldKey: first.fieldKey,
    operator: first.dataType === 'single_select' || first.dataType === 'boolean' ? 'eq' : 'contains',
    value: first.dataType === 'boolean' ? true : '',
  };
}

function normalizeEmptyGroup(group: ConditionGroup): ConditionGroup | undefined {
  return group.children.length === 0 ? undefined : group;
}

interface GroupEditorProps {
  group: ConditionGroup;
  fields: readonly FilterFieldOption[];
  depth: number;
  onChange: (next: ConditionGroup) => void;
  onRemove?: () => void;
}

function GroupEditor({ group, fields, depth, onChange, onRemove }: GroupEditorProps) {
  const updateChild = (idx: number, nextChild: ConditionExpr) => {
    const children = group.children.map((c, i) => (i === idx ? nextChild : c));
    onChange({ ...group, children });
  };

  const removeChild = (idx: number) => {
    const children = group.children.filter((_, i) => i !== idx);
    onChange({ ...group, children });
  };

  const addRule = () => {
    onChange({ ...group, children: [...group.children, defaultLeaf(fields)] });
  };

  const addSubGroup = () => {
    const sub: ConditionGroup = {
      kind: 'group',
      logic: group.logic === 'and' ? 'or' : 'and',
      children: [defaultLeaf(fields)],
    };
    onChange({ ...group, children: [...group.children, sub] });
  };

  return (
    <div
      className={cn(
        'rounded-lg border p-2.5 space-y-2',
        depth === 0 ? 'border-slate-200 bg-slate-50/70' : 'border-blue-200 bg-blue-50/40',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs text-ink-secondary">
          <span>满足以下</span>
          <Select
            aria-label={depth === 0 ? '顶层筛选逻辑' : '嵌套组筛选逻辑'}
            value={group.logic}
            onChange={(e) =>
              onChange({
                ...group,
                logic: e.target.value === 'or' ? 'or' : 'and',
              })
            }
            className="h-7 text-xs font-semibold px-2 pr-6"
          >
            <option value="and">所有条件 (AND)</option>
            <option value="or">任一条件 (OR)</option>
          </Select>
        </div>

        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={addRule}>
            <Plus className="w-3 h-3" /> 条件
          </Button>
          {depth < 2 && (
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-accent" onClick={addSubGroup}>
              <Plus className="w-3 h-3" /> 条件组
            </Button>
          )}
          {onRemove && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-slate-400 hover:text-red-600"
              aria-label="移除嵌套条件组"
              onClick={onRemove}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>
      </div>

      {group.children.length === 0 ? (
        <div className="text-[11.5px] text-ink-faint py-1">
          暂无条件，点击右上角「+ 条件」添加筛选规则。
        </div>
      ) : (
        <div className="space-y-2">
          {group.children.map((child, idx) =>
            child.kind === 'group' ? (
              <GroupEditor
                key={idx}
                group={child}
                fields={fields}
                depth={depth + 1}
                onChange={(nextSub) => updateChild(idx, nextSub)}
                onRemove={() => removeChild(idx)}
              />
            ) : (
              <LeafEditor
                key={idx}
                leaf={child}
                fields={fields}
                onChange={(nextLeaf) => updateChild(idx, nextLeaf)}
                onRemove={() => removeChild(idx)}
              />
            ),
          )}
        </div>
      )}
    </div>
  );
}

interface LeafEditorProps {
  leaf: ConditionLeaf;
  fields: readonly FilterFieldOption[];
  onChange: (next: ConditionLeaf) => void;
  onRemove: () => void;
}

function LeafEditor({ leaf, fields, onChange, onRemove }: LeafEditorProps) {
  const fieldMeta =
    fields.find((f) => f.fieldKey === leaf.fieldKey) ??
    fields[0] ?? { fieldKey: leaf.fieldKey, label: leaf.fieldKey, dataType: 'text' as const };
  const opMeta = OPERATOR_LABELS.find((o) => o.value === leaf.operator) ?? OPERATOR_LABELS[0]!;
  const isDateField = fieldMeta.dataType === 'date';
  const useDynamicDate = Boolean(leaf.dynamicDate);

  const handleFieldChange = (newFieldKey: string) => {
    const nextMeta = fields.find((f) => f.fieldKey === newFieldKey);
    if (!nextMeta) return;
    const defaultOp: ConditionOperator =
      nextMeta.dataType === 'single_select' ||
      nextMeta.dataType === 'boolean' ||
      nextMeta.dataType === 'user'
        ? 'eq'
        : nextMeta.dataType === 'date'
        ? 'eq'
        : 'contains';
    onChange({
      kind: 'rule',
      fieldKey: newFieldKey,
      operator: defaultOp,
      value:
        nextMeta.dataType === 'boolean'
          ? true
          : nextMeta.options?.[0]?.optionId ?? '',
      dynamicDate: undefined,
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5 bg-white border border-slate-200 rounded-lg p-1.5">
      {/* 字段选择 */}
      <Select
        aria-label="筛选字段"
        value={leaf.fieldKey}
        onChange={(e) => handleFieldChange(e.target.value)}
        className="h-7 text-xs w-[132px]"
      >
        {fields.map((f) => (
          <option key={f.fieldKey} value={f.fieldKey}>
            {f.label}
          </option>
        ))}
      </Select>

      {/* 操作符（动态日期时隐藏常规操作符或切回） */}
      {isDateField ? (
        <Select
          aria-label="日期筛选模式"
          value={useDynamicDate ? `dyn:${leaf.dynamicDate!.preset}` : leaf.operator}
          onChange={(e) => {
            const val = e.target.value;
            if (val.startsWith('dyn:')) {
              const preset = val.slice(4) as DynamicDatePreset;
              const pMeta = DYNAMIC_DATE_PRESETS.find((p) => p.value === preset);
              onChange({
                kind: 'rule',
                fieldKey: leaf.fieldKey,
                operator: 'eq',
                value: undefined,
                dynamicDate: pMeta?.needsN ? { preset, n: 7 } : { preset },
              });
            } else {
              onChange({
                kind: 'rule',
                fieldKey: leaf.fieldKey,
                operator: val as ConditionOperator,
                value: typeof leaf.value === 'string' ? leaf.value : '',
                dynamicDate: undefined,
              });
            }
          }}
          className="h-7 text-xs w-[132px]"
        >
          <optgroup label="固定比较">
            {OPERATOR_LABELS.filter((o) =>
              ['eq', 'gt', 'lt', 'is_empty', 'is_not_empty'].includes(o.value),
            ).map((op) => (
              <option key={op.value} value={op.value}>
                {op.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="动态时间">
            {DYNAMIC_DATE_PRESETS.map((p) => (
              <option key={p.value} value={`dyn:${p.value}`}>
                {p.label}
              </option>
            ))}
          </optgroup>
        </Select>
      ) : (
        <Select
          aria-label="筛选操作符"
          value={leaf.operator}
          onChange={(e) =>
            onChange({
              ...leaf,
              operator: e.target.value as ConditionOperator,
              dynamicDate: undefined,
            })
          }
          className="h-7 text-xs w-[96px]"
        >
          {OPERATOR_LABELS.map((op) => (
            <option key={op.value} value={op.value}>
              {op.label}
            </option>
          ))}
        </Select>
      )}

      {/* 取值控件 */}
      {useDynamicDate ? (
        DYNAMIC_DATE_PRESETS.find((p) => p.value === leaf.dynamicDate?.preset)?.needsN ? (
          <div className="flex items-center gap-1 flex-1 min-w-[110px]">
            <Input
              type="number"
              min={1}
              max={365}
              aria-label="动态天数"
              value={leaf.dynamicDate?.n ?? 7}
              onChange={(e) =>
                onChange({
                  ...leaf,
                  dynamicDate: {
                    preset: leaf.dynamicDate!.preset,
                    n: Math.max(1, Number(e.target.value) || 1),
                  },
                })
              }
              className="h-7 text-xs w-16 tabular-nums"
            />
            <span className="text-[11px] text-ink-muted">天</span>
          </div>
        ) : (
          <span className="flex-1 min-w-[80px] text-[11px] text-ink-muted px-1">
            自动按当前自然日求值
          </span>
        )
      ) : opMeta.needsValue ? (
        fieldMeta.options && fieldMeta.options.length > 0 ? (
          <Select
            aria-label="筛选取值"
            value={Array.isArray(leaf.value) ? String(leaf.value[0] ?? '') : String(leaf.value ?? '')}
            onChange={(e) => {
              const v = e.target.value;
              onChange({
                ...leaf,
                value: leaf.operator === 'in' || leaf.operator === 'not_in' ? (v ? [v] : []) : v,
              });
            }}
            allowClear
            placeholder="选择选项…"
            className="h-7 text-xs flex-1 min-w-[130px]"
          >
            {fieldMeta.options.map((opt) => (
              <option key={opt.optionId} value={opt.optionId}>
                {opt.label}
              </option>
            ))}
          </Select>
        ) : fieldMeta.dataType === 'boolean' ? (
          <Select
            aria-label="布尔筛选取值"
            value={String(Boolean(leaf.value))}
            onChange={(e) =>
              onChange({ ...leaf, value: e.target.value === 'true' })
            }
            className="h-7 text-xs flex-1 min-w-[100px]"
          >
            <option value="true">是 (true)</option>
            <option value="false">否 (false)</option>
          </Select>
        ) : fieldMeta.dataType === 'date' ? (
          <DatePicker
            size="sm"
            aria-label="日期取值"
            value={typeof leaf.value === 'string' ? leaf.value : ''}
            onChange={(val) => onChange({ ...leaf, value: val })}
            className="flex-1 min-w-[130px]"
          />
        ) : fieldMeta.dataType === 'number' ? (
          <Input
            type="number"
            aria-label="数字取值"
            value={leaf.value === undefined || leaf.value === null ? '' : String(leaf.value)}
            onChange={(e) =>
              onChange({
                ...leaf,
                value: e.target.value === '' ? '' : Number(e.target.value),
              })
            }
            className="h-7 text-xs flex-1 min-w-[100px] tabular-nums"
          />
        ) : (
          <Input
            aria-label="文本取值"
            value={typeof leaf.value === 'string' ? leaf.value : ''}
            onChange={(e) => onChange({ ...leaf, value: e.target.value })}
            placeholder="输入关键字…"
            className="h-7 text-xs flex-1 min-w-[120px]"
          />
        )
      ) : (
        <span className="flex-1 min-w-[80px] text-[11px] text-ink-muted px-1">
          无需填写取值
        </span>
      )}

      <Button
        variant="ghost"
        size="icon"
        className="h-7 w-7 text-slate-400 hover:text-red-600 shrink-0"
        aria-label="删除此筛选条件"
        onClick={onRemove}
      >
        <Trash2 className="w-3.5 h-3.5" />
      </Button>
    </div>
  );
}

export function FilterBuilderPopover({
  open,
  onToggle,
  onClose,
  filterTree,
  onChange,
  fieldDefs,
  users,
}: FilterBuilderPopoverProps) {
  const fields = useMemo(() => buildFilterFields(fieldDefs, users), [fieldDefs, users]);
  const ruleCount = countConditionRules(filterTree);

  const rootGroup: ConditionGroup = filterTree ?? {
    kind: 'group',
    logic: 'and',
    children: [],
  };

  return (
    <Popover
      open={open}
      onClose={onClose}
      ariaLabel="筛选条件构建器"
      panelClassName="w-[540px] max-w-[calc(100vw-2rem)] p-3.5 space-y-3"
      trigger={
        <Button
          variant="ghost"
          size="md"
          onClick={onToggle}
          className={cn(
            'h-7 px-2 text-xs gap-1 rounded-[6px] border-transparent',
            ruleCount > 0 && 'bg-primary-light text-primary hover:bg-primary-light-hover hover:text-primary',
          )}
        >
          <Filter className="w-3.5 h-3.5" />
          <span>{ruleCount > 0 ? `筛选 · ${ruleCount}` : '筛选'}</span>
        </Button>
      }
    >
      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
        <div>
          <h3 className="text-[13px] font-bold text-ink">嵌套筛选条件</h3>
          <p className="text-[11px] text-ink-muted">
            支持 AND/OR 嵌套条件组与动态时间预设，直接交由统一 ViewQuery 求值
          </p>
        </div>
        {ruleCount > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="text-red-600 hover:bg-red-50 h-7 px-2 text-xs"
            onClick={() => onChange(undefined)}
          >
            清空全部
          </Button>
        )}
      </div>

      <div className="max-h-[340px] overflow-y-auto pr-0.5">
        <GroupEditor
          group={rootGroup}
          fields={fields}
          depth={0}
          onChange={(next) => onChange(normalizeEmptyGroup(next))}
        />
      </div>

      <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
        <Button variant="secondary" size="sm" onClick={onClose}>
          完成
        </Button>
      </div>
    </Popover>
  );
}
