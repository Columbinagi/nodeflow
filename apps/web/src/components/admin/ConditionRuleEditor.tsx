import React from 'react';
import { X } from 'lucide-react';
import {
  type ConditionExpr,
  type ConditionLeaf,
  type ConditionOperator,
  type FieldDef,
} from '@nodeflow/domain';
import { Button, Input, Select } from '../ui';
import { pickEnum } from './AdminShared';

export interface ConditionRuleEditorProps {
  value: ConditionExpr | undefined;
  /** 当前类型的字段定义，用于选择引用的 fieldKey 与按类型渲染取值控件 */
  fields: FieldDef[];
  onChange: (expr: ConditionExpr | undefined) => void;
  /** 无障碍名称 */
  label: string;
}

const OPERATOR_LABELS: Record<ConditionOperator, string> = {
  eq: '等于',
  neq: '不等于',
  contains: '包含',
  in: '属于任一',
  not_in: '不属于任一',
  is_empty: '为空',
  is_not_empty: '不为空',
  gt: '大于',
  lt: '小于',
  between: '介于',
};

/** 全部操作符列表（供 pickEnum 做成员校验，避免对 select 字符串值做 as 强转） */
const OPERATOR_LIST: ReadonlyArray<ConditionOperator> = [
  'eq',
  'neq',
  'contains',
  'in',
  'not_in',
  'is_empty',
  'is_not_empty',
  'gt',
  'lt',
  'between',
];

/** 无字段定义但可被条件引用的系统字段（实例顶层属性） */
const SYSTEM_CONDITION_KEYS: ReadonlyArray<string> = ['status', 'is_completed', 'lifecycle_state'];
const SYSTEM_FIELD_LABELS: Record<string, string> = {
  status: '状态（系统）',
  is_completed: '是否已完成（系统）',
  lifecycle_state: '生命周期（系统）',
};

const TEXT_OPERATORS: ConditionOperator[] = ['eq', 'neq', 'contains', 'is_empty', 'is_not_empty'];

/** 不同字段类型支持的操作符集合 */
export function operatorsForFieldType(dataType: FieldDef['dataType'] | undefined): ConditionOperator[] {
  switch (dataType) {
    case 'boolean':
      return ['eq', 'neq', 'is_empty', 'is_not_empty'];
    case 'number':
      return ['eq', 'neq', 'gt', 'lt', 'is_empty', 'is_not_empty'];
    case 'single_select':
      return ['eq', 'neq', 'is_empty', 'is_not_empty'];
    case 'multi_select':
      return ['contains', 'is_empty', 'is_not_empty'];
    case 'text':
    case 'textarea':
    case 'richtext':
    case 'url':
      return TEXT_OPERATORS;
    default:
      return ['is_empty', 'is_not_empty'];
  }
}

function buildLeaf(fieldKey: string, operator: ConditionOperator, value: unknown): ConditionLeaf {
  // value 为 undefined 时不落键，避免条件对象携带无意义的 undefined
  return { kind: 'rule', fieldKey, operator, ...(value !== undefined ? { value } : {}) };
}

/**
 * 单条规则的显隐条件编辑器（引用 fieldKey）。
 * 已有的组合条件（AND/OR 嵌套）在本批次只读展示并允许清除，不做改写。
 */
export function ConditionRuleEditor({ value, fields, onChange, label }: ConditionRuleEditorProps) {
  if (value?.kind === 'group') {
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
        <span className="px-2 py-1 rounded-[3px] bg-[#F5F0FE] border border-[#DDD6FE] text-[#5A45D6]">
          已配置组合条件（{value.logic.toUpperCase()} · {value.children.length} 条规则）
        </span>
        <span className="text-ink-muted">本批次对组合条件只读保留</span>
        <Button variant="ghost" size="sm" onClick={() => onChange(undefined)} aria-label={`${label}：清除条件`}>
          <X className="w-3.5 h-3.5" /> 清除条件
        </Button>
      </div>
    );
  }

  const leaf: ConditionLeaf | undefined = value?.kind === 'rule' ? value : undefined;
  const fieldByKey = new Map(fields.map((f) => [f.fieldKey, f]));
  const currentField = leaf ? fieldByKey.get(leaf.fieldKey) : undefined;
  const operators = operatorsForFieldType(currentField?.dataType);
  // 字段定义已不存在或类型已变化时，回退到该类型允许的第一个操作符
  const operator: ConditionOperator = leaf && operators.includes(leaf.operator) ? leaf.operator : (operators[0] ?? 'is_empty');
  const needsValue = operator !== 'is_empty' && operator !== 'is_not_empty';

  const handleFieldChange = (fieldKey: string) => {
    if (fieldKey === '') {
      onChange(undefined);
      return;
    }
    onChange(buildLeaf(fieldKey, operatorsForFieldType(fieldByKey.get(fieldKey)?.dataType)[0] ?? 'is_empty', undefined));
  };

  const renderValueControl = () => {
    if (!leaf || !needsValue) return null;
    const currentValue = leaf.value;
    switch (currentField?.dataType) {
      case 'boolean':
        return (
          <Select
            aria-label={`${label}：取值`}
            value={currentValue === undefined ? '' : String(Boolean(currentValue))}
            onChange={(e) => onChange(buildLeaf(leaf.fieldKey, operator, e.target.value === 'true'))}
          >
            <option value="true">是 / 已开启</option>
            <option value="false">否 / 未开启</option>
          </Select>
        );
      case 'single_select':
      case 'multi_select':
        return (
          <Select
            allowClear
            placeholder="选择选项"
            aria-label={`${label}：取值`}
            value={typeof currentValue === 'string' ? currentValue : ''}
            onChange={(e) => onChange(buildLeaf(leaf.fieldKey, operator, e.target.value === '' ? undefined : e.target.value))}
          >
            {currentField.options.map((opt) => (
              <option key={opt.optionId} value={opt.optionId}>
                {opt.label}
              </option>
            ))}
          </Select>
        );
      case 'number':
        return (
          <Input
            type="number"
            step="any"
            className="max-w-[140px]"
            aria-label={`${label}：取值`}
            value={typeof currentValue === 'number' ? currentValue : ''}
            onChange={(e) => {
              const parsed = Number(e.target.value);
              onChange(buildLeaf(leaf.fieldKey, operator, e.target.value === '' || Number.isNaN(parsed) ? undefined : parsed));
            }}
          />
        );
      default:
        return (
          <Input
            className="min-w-[140px]"
            aria-label={`${label}：取值`}
            value={typeof currentValue === 'string' ? currentValue : ''}
            placeholder="比较值"
            onChange={(e) => onChange(buildLeaf(leaf.fieldKey, operator, e.target.value))}
          />
        );
    }
  };

  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-2">
      <Select
        allowClear
        placeholder="常显（无条件）"
        aria-label={`${label}：引用字段`}
        className="min-w-[180px]"
        value={leaf?.fieldKey ?? ''}
        onChange={(e) => handleFieldChange(e.target.value)}
      >
        {fields.length > 0 && (
          <optgroup label="自定义字段">
            {fields.map((field) => (
              <option key={field.id} value={field.fieldKey}>
                {field.label}（{field.fieldKey}）
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label="系统字段">
          {SYSTEM_CONDITION_KEYS.map((key) => (
            <option key={key} value={key}>
              {SYSTEM_FIELD_LABELS[key] ?? key}
            </option>
          ))}
        </optgroup>
      </Select>
      {leaf && (
        <>
          <Select
            aria-label={`${label}：操作符`}
            value={operator}
            onChange={(e) =>
              onChange(buildLeaf(leaf.fieldKey, pickEnum(e.target.value, OPERATOR_LIST, 'eq'), leaf.value))
            }
          >
            {operators.map((op) => (
              <option key={op} value={op}>
                {OPERATOR_LABELS[op]}
              </option>
            ))}
          </Select>
          {renderValueControl()}
          <Button variant="ghost" size="sm" onClick={() => onChange(undefined)} aria-label={`${label}：清除条件`}>
            <X className="w-3.5 h-3.5" />
          </Button>
        </>
      )}
    </div>
  );
}

