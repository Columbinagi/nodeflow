import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Lock, Plus, X } from 'lucide-react';
import {
  CONFIGURABLE_FIELD_TYPES,
  createFieldDraft,
  createOption,
  finalizeFieldEdit,
  moveItem,
  validateFieldKey,
  type DefaultValueStrategy,
  type FieldDataType,
  type FieldDef,
  type NumberFormat,
  type OptionDef,
  type WorkItemType,
} from '@nodeflow/domain';
import {
  Alert,
  Button,
  ChipMultiSelect,
  ColorPalette,
  Dialog,
  FormField,
  Input,
  OPTION_COLOR_PALETTE,
  Select,
  Switch,
} from '../ui';
import { formatNumberDisplay } from '../forms/FieldRenderer';
import { FIELD_TYPE_LABELS, LockNote, ReadOnlyValue, SectionTitle, pickEnum } from './AdminShared';
import { newId } from '../../lib/ids';
import { cn } from '../../lib/utils';

export interface FieldEditorDialogProps {
  open: boolean;
  /** undefined = 新建 */
  original: FieldDef | undefined;
  typeId: string;
  /** 同一工作项类型下的全部字段（含 original） */
  siblings: FieldDef[];
  /** 关联字段的目标类型候选 */
  allTypes: WorkItemType[];
  busy: boolean;
  onClose: () => void;
  /** 返回 true 表示保存成功，弹窗随之关闭 */
  onSubmit: (field: FieldDef) => Promise<boolean>;
}

const NUMBER_SCALES: ReadonlyArray<NumberFormat['scale']> = ['none', 'percent', 'thousand', 'ten_thousand'];
const NUMBER_SCALE_LABELS: Record<NumberFormat['scale'], string> = {
  none: '不缩放',
  percent: '百分比（×100）',
  thousand: '千（÷1,000）',
  ten_thousand: '万（÷10,000）',
};

const DEFAULT_STRATEGIES: ReadonlyArray<{
  value: DefaultValueStrategy;
  label: string;
  description: string;
}> = [
  {
    value: 'init_only',
    label: '仅新建生效（init_only）',
    description: '只在新建实例时填充一次默认值，之后不再改动，适合「初始值」。',
  },
  {
    value: 'recompute_if_untouched',
    label: '未修改则重算（recompute_if_untouched）',
    description: '只要用户没有手动改过该字段，每次打开都按规则重算，适合「随其他字段联动的推导值」。',
  },
];
const DEFAULT_STRATEGY_VALUES: ReadonlyArray<DefaultValueStrategy> = DEFAULT_STRATEGIES.map((s) => s.value);

const TYPE_HINTS: Partial<Record<FieldDataType, string>> = {
  text: '单行短文本，适合名称、编号、简短结论。',
  textarea: '多行长文本，适合说明、结论、评审意见。',
  richtext: '富文本，支持结构化排版（M1 以多行文本编辑）。',
  date: '日历日期（年-月-日）。',
  datetime: '日期 + 时间。',
  date_range: '起止日期区间。',
  user: '从空间成员中选择人员。',
  attachment: '挂载本地文件元信息（名称、大小、类型），文件本体不离开本机。',
  url: '外部链接，统一以通用 URL 形式存储。',
};

function groupErrors(errors: ReadonlyArray<{ path: string; message: string }>): Record<string, string[]> {
  const grouped: Record<string, string[]> = {};
  for (const err of errors) {
    grouped[err.path] = [...(grouped[err.path] ?? []), err.message];
  }
  return grouped;
}

// ---------------------------------------------------------------------------
// 选项编辑器：optionId 生成后不可变，仅允许改 label / 颜色 / 排他 / 启停与排序
// ---------------------------------------------------------------------------

interface OptionListEditorProps {
  options: OptionDef[];
  multiple: boolean;
  /** 已落库的选项 id：这些选项不可删除，只能停用 */
  persistedIds: ReadonlySet<string>;
  errors: string[];
  onChange: (options: OptionDef[]) => void;
}

function OptionListEditor({ options, multiple, persistedIds, errors, onChange }: OptionListEditorProps) {
  const [colorEditingId, setColorEditingId] = useState<string | null>(null);

  const patchOption = (optionId: string, patch: Partial<OptionDef>) => {
    onChange(options.map((opt) => (opt.optionId === optionId ? { ...opt, ...patch } : opt)));
  };

  const handleAdd = () => {
    const index = options.length;
    onChange([
      ...options,
      createOption({
        optionId: newId('opt'),
        label: `选项 ${index + 1}`,
        color: OPTION_COLOR_PALETTE[index % OPTION_COLOR_PALETTE.length],
        sortOrder: index + 1,
      }),
    ]);
  };

  return (
    <div className="space-y-2">
      {options.length === 0 && (
        <p className="text-xs text-ink-2 rounded-[6px] border border-dashed border-border-control px-3 py-2.5 text-center">
          还没有选项。每个选项都会自动生成不可变的 optionId 作为值主键，展示名之后可随时修改。
        </p>
      )}
      {options.map((opt, index) => (
        <div key={opt.optionId} className="space-y-1.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              title={`选项颜色 ${opt.color}（点击切换）`}
              aria-label={`选项「${opt.label}」的颜色 ${opt.color}，点击切换`}
              disabled={opt.disabled}
              onClick={() => setColorEditingId(colorEditingId === opt.optionId ? null : opt.optionId)}
              className="h-6 w-6 shrink-0 rounded-[3px] border border-black/10 transition-transform hover:scale-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-light-active disabled:opacity-50"
              style={{ backgroundColor: opt.color }}
            />
            <Input
              value={opt.label}
              spellCheck={false}
              disabled={opt.disabled}
              onChange={(e) => patchOption(opt.optionId, { label: e.target.value })}
              placeholder="选项展示名"
              aria-label={`第 ${index + 1} 个选项的展示名`}
              className="flex-1 min-w-[120px]"
            />
            {multiple && (
              <label className="inline-flex items-center gap-1.5 text-xs text-ink-2 whitespace-nowrap">
                <Switch
                  checked={Boolean(opt.exclusive)}
                  disabled={opt.disabled}
                  onChange={(exclusive) => patchOption(opt.optionId, { exclusive })}
                  label={`选项「${opt.label}」排他（与其他选项互斥）`}
                />
                排他
              </label>
            )}
            <label className="inline-flex items-center gap-1.5 text-xs text-ink-2 whitespace-nowrap">
              <Switch
                checked={!opt.disabled}
                onChange={(enabled) => patchOption(opt.optionId, { disabled: !enabled })}
                label={`选项「${opt.label}」启用`}
              />
              启用
            </label>
            <div className="flex items-center gap-0.5 shrink-0">
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                disabled={index === 0}
                aria-label={`上移选项「${opt.label}」`}
                onClick={() => onChange(moveItem(options, index, index - 1))}
              >
                <ChevronUp className="w-3.5 h-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                disabled={index === options.length - 1}
                aria-label={`下移选项「${opt.label}」`}
                onClick={() => onChange(moveItem(options, index, index + 1))}
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </Button>
              {persistedIds.has(opt.optionId) ? (
                // 已落库选项只读保留，避免历史值失去主键
                <span
                  className="h-7 w-7 inline-flex items-center justify-center text-ink-faint"
                  title="已保存的选项不可删除，可改为停用"
                >
                  <Lock className="w-3.5 h-3.5" />
                </span>
              ) : (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-danger hover:text-danger-hover hover:bg-danger-bg"
                  aria-label={`移除未保存的选项「${opt.label}」`}
                  onClick={() => onChange(options.filter((o) => o.optionId !== opt.optionId))}
                >
                  <X className="w-3.5 h-3.5" />
                </Button>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 pl-1 text-xs text-ink-faint font-mono">
            <span>optionId: {opt.optionId}</span>
            <span className="text-ink-faint">·</span>
            <span>展示名可改，ID 永久不变</span>
          </div>
          {colorEditingId === opt.optionId && (
            <div className="pl-8">
              <ColorPalette
                ariaLabel={`选项「${opt.label}」的颜色`}
                value={opt.color}
                onChange={(color) => patchOption(opt.optionId, { color })}
              />
            </div>
          )}
        </div>
      ))}
      <div className="flex items-center justify-between gap-2 pt-1">
        <Button variant="secondary" size="sm" onClick={handleAdd}>
          <Plus className="w-3.5 h-3.5" /> 添加选项
        </Button>
        <span className="text-xs text-ink-2">
          已保存的选项改名不会影响已选历史值（值存 optionId）
        </span>
      </div>
      {errors.map((message, idx) => (
        <p key={`${idx}-${message}`} className="text-xs font-medium text-danger">
          {message}
        </p>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 默认值输入：按字段类型渲染对应控件，值类型在保存前由规则函数校验
// ---------------------------------------------------------------------------

interface DefaultValueInputProps {
  dataType: FieldDataType;
  value: unknown;
  options: OptionDef[];
  onChange: (value: unknown) => void;
}

function DefaultValueInput({ dataType, value, options, onChange }: DefaultValueInputProps) {
  switch (dataType) {
    case 'text':
    case 'textarea':
    case 'richtext':
    case 'url':
      return (
        <Input
          value={typeof value === 'string' ? value : ''}
          placeholder="默认文本"
          onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
        />
      );
    case 'number':
      return (
        <Input
          type="number"
          step="any"
          className="max-w-[200px]"
          value={typeof value === 'number' ? value : ''}
          placeholder="默认数值"
          onChange={(e) => {
            if (e.target.value === '') {
              onChange(undefined);
              return;
            }
            const parsed = Number(e.target.value);
            onChange(Number.isNaN(parsed) ? undefined : parsed);
          }}
        />
      );
    case 'boolean':
      return (
        <div className="flex items-center gap-2 text-xs text-ink-secondary">
          <Switch checked={value === true} onChange={onChange} label="默认开启" />
          <span>{value === true ? '默认为「是 / 已开启」' : '默认为「否 / 未开启」'}</span>
        </div>
      );
    case 'single_select':
      return (
        <Select
          allowClear
          placeholder="不设默认选项"
          className="max-w-[260px]"
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
        >
          {options
            .filter((opt) => !opt.disabled)
            .map((opt) => (
              <option key={opt.optionId} value={opt.optionId}>
                {opt.label}
              </option>
            ))}
        </Select>
      );
    case 'multi_select': {
      const selected = Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
      return (
        <ChipMultiSelect
          ariaLabel="默认选中的选项"
          value={selected}
          onChange={onChange}
          options={options
            .filter((opt) => !opt.disabled)
            .map((opt) => ({ value: opt.optionId, label: opt.label }))}
        />
      );
    }
    default:
      return (
        <p className="text-xs text-ink-2">
          该字段类型暂不支持配置静态默认值（日期偏移等规则将在后续批次开放）。
        </p>
      );
  }
}

// ---------------------------------------------------------------------------
// 字段编辑弹窗
// ---------------------------------------------------------------------------

export function FieldEditorDialog({
  open,
  original,
  typeId,
  siblings,
  allTypes,
  busy,
  onClose,
  onSubmit,
}: FieldEditorDialogProps) {
  const [draft, setDraft] = useState<FieldDef | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const originalId = original?.id;

  useEffect(() => {
    if (!open) {
      setDraft(null);
      return;
    }
    setErrors({});
    setDraft(
      original
        ? structuredClone(original)
        : createFieldDraft({
            fieldId: newId('field'),
            typeId,
            dataType: 'text',
            sortOrder: siblings.length + 1,
            nowIso: new Date().toISOString(),
          }),
    );
    // 依赖打开状态与原字段 id：仓储每次读取都会返回新对象，不能按对象引用重置草稿
  }, [open, originalId]); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (next: Partial<FieldDef>) => setDraft((prev) => (prev ? { ...prev, ...next } : prev));

  if (!draft) return null;

  const isSelect = draft.dataType === 'single_select' || draft.dataType === 'multi_select';
  const errorText = (path: string) => errors[path]?.join('；');
  const optionErrors = Object.entries(errors)
    .filter(([path]) => path.startsWith('options'))
    .flatMap(([, messages]) => messages);
  const liveFieldKeyError =
    !original && draft.fieldKey.trim() ? validateFieldKey(draft.fieldKey, siblings)[0]?.message : undefined;
  const numberFormat = draft.numberFormat ?? { decimals: 0, thousandSeparator: true, scale: 'none' };
  const selectedStrategy = draft.defaultRule?.strategy;
  const persistedOptionIds = new Set(original?.options.map((o) => o.optionId) ?? []);
  const hasAdvancedDefaultRule = Boolean(original?.defaultRule?.conditionalValues?.length || original?.defaultRule?.dateOffset);

  const handleDataTypeChange = (dataType: FieldDataType) => {
    if (original) return;
    // 切换类型时重置类型专属配置，仅保留已录入的基础信息
    const fresh = createFieldDraft({
      fieldId: draft.id,
      typeId,
      dataType,
      sortOrder: draft.sortOrder,
      nowIso: draft.createdAt,
    });
    setDraft({
      ...fresh,
      fieldKey: draft.fieldKey,
      label: draft.label,
      description: draft.description,
      required: draft.required,
    });
  };

  const handleSubmit = async () => {
    const result = finalizeFieldEdit({ original, draft, siblings, nowIso: new Date().toISOString() });
    if (!result.ok) {
      setErrors(groupErrors(result.errors));
      return;
    }
    const ok = await onSubmit(result.field);
    if (ok) onClose();
  };

  const allErrorMessages = Object.values(errors).flat();

  return (
    <Dialog
      open={open}
      onClose={() => !busy && onClose()}
      size="xl"
      title={original ? `编辑字段 · ${original.label}` : '新建字段'}
      description={
        original
          ? 'fieldKey 与字段类型创建后已锁定；选项改名不会影响已保存的历史值。'
          : 'fieldKey 与字段类型保存后即锁定不可修改，请先确认再保存。'
      }
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void handleSubmit()}>
            {original ? '保存修改' : '创建字段'}
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        {allErrorMessages.length > 0 && (
          <Alert tone="error" title="以下问题需要修正后才能保存">
            <ul className="list-disc pl-4 space-y-0.5">
              {allErrorMessages.map((message, idx) => (
                <li key={`${idx}-${message}`}>{message}</li>
              ))}
            </ul>
          </Alert>
        )}

        {/* 基础信息 */}
        <section className="space-y-4">
          <SectionTitle>基础信息</SectionTitle>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField label="字段名称" required error={errorText('label')} htmlFor="field-editor-label">
              <Input
                id="field-editor-label"
                autoFocus
                value={draft.label}
                maxLength={80}
                onChange={(e) => patch({ label: e.target.value })}
                placeholder="例如：风险等级"
              />
            </FormField>

            <FormField
              label="fieldKey"
              required
              error={errorText('fieldKey') ?? liveFieldKeyError}
              hint="小写字母开头，仅含小写字母 / 数字 / 下划线；同一类型内唯一"
              trailing={original ? <LockNote /> : undefined}
            >
              {original ? (
                <ReadOnlyValue>
                  <LockNote>不可变</LockNote>
                  {original.fieldKey}
                </ReadOnlyValue>
              ) : (
                <Input
                  value={draft.fieldKey}
                  spellCheck={false}
                  className={cn('font-mono text-xs', liveFieldKeyError && 'border-danger focus:border-danger')}
                  onChange={(e) => patch({ fieldKey: e.target.value })}
                  placeholder="例如：risk_level"
                />
              )}
            </FormField>

            <FormField
              label="字段类型"
              required
              hint={TYPE_HINTS[draft.dataType]}
              trailing={original ? <LockNote /> : undefined}
            >
              {original ? (
                <ReadOnlyValue mono={false}>
                  <LockNote>不可变</LockNote>
                  {FIELD_TYPE_LABELS[original.dataType]}
                </ReadOnlyValue>
              ) : (
                <Select
                  aria-label="字段类型"
                  value={draft.dataType}
                  onChange={(e) => handleDataTypeChange(pickEnum(e.target.value, CONFIGURABLE_FIELD_TYPES, 'text'))}
                >
                  {CONFIGURABLE_FIELD_TYPES.map((dataType) => (
                    <option key={dataType} value={dataType}>
                      {FIELD_TYPE_LABELS[dataType]}
                    </option>
                  ))}
                </Select>
              )}
            </FormField>

            <FormField label="字段说明" htmlFor="field-editor-desc">
              <Input
                id="field-editor-desc"
                value={draft.description}
                onChange={(e) => patch({ description: e.target.value })}
                placeholder="选填：告知填写人该填什么"
              />
            </FormField>
          </div>
        </section>

        {/* 类型专属配置 */}
        <section className="space-y-4">
          <SectionTitle>类型专属配置</SectionTitle>

          {draft.dataType === 'number' && (
            <div className="rounded-[6px] border border-border bg-canvas-subtle p-3 space-y-3">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <FormField label="小数位" error={errorText('numberFormat.decimals')} htmlFor="field-editor-decimals">
                  <Input
                    id="field-editor-decimals"
                    type="number"
                    min={0}
                    max={8}
                    value={numberFormat.decimals}
                    onChange={(e) => {
                      const parsed = Number.parseInt(e.target.value, 10);
                      patch({
                        numberFormat: { ...numberFormat, decimals: Number.isNaN(parsed) ? 0 : parsed },
                      });
                    }}
                  />
                </FormField>
                <FormField label="缩放方式" htmlFor="field-editor-scale">
                  <Select
                    id="field-editor-scale"
                    value={numberFormat.scale}
                    onChange={(e) =>
                      patch({
                        numberFormat: {
                          ...numberFormat,
                          scale: pickEnum(e.target.value, NUMBER_SCALES, 'none'),
                        },
                      })
                    }
                  >
                    {NUMBER_SCALES.map((scale) => (
                      <option key={scale} value={scale}>
                        {NUMBER_SCALE_LABELS[scale]}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="前缀" htmlFor="field-editor-prefix">
                  <Input
                    id="field-editor-prefix"
                    value={numberFormat.prefix ?? ''}
                    placeholder="例如 ¥"
                    onChange={(e) => patch({ numberFormat: { ...numberFormat, prefix: e.target.value } })}
                  />
                </FormField>
                <FormField label="后缀" htmlFor="field-editor-suffix">
                  <Input
                    id="field-editor-suffix"
                    value={numberFormat.suffix ?? ''}
                    placeholder="自动后缀可留空"
                    onChange={(e) => patch({ numberFormat: { ...numberFormat, suffix: e.target.value } })}
                  />
                </FormField>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-xs text-ink-secondary">
                  <Switch
                    checked={numberFormat.thousandSeparator}
                    onChange={(thousandSeparator) =>
                      patch({ numberFormat: { ...numberFormat, thousandSeparator } })
                    }
                    label="千分位分隔"
                  />
                  千分位分隔
                </label>
                <span className="text-xs text-ink-muted">
                  预览：原值 <code className="font-mono">12345.6789</code> → 显示{' '}
                  <b className="text-ink tabular-nums">{formatNumberDisplay(12345.6789, numberFormat)}</b>
                </span>
              </div>
              <p className="text-xs text-ink-2">原值始终按输入数值存储，格式化只影响展示。</p>
            </div>
          )}

          {isSelect && (
            <div className="rounded-[6px] border border-border bg-canvas-subtle p-3">
              <OptionListEditor
                options={draft.options}
                multiple={draft.dataType === 'multi_select'}
                persistedIds={persistedOptionIds}
                errors={optionErrors}
                onChange={(options) => patch({ options })}
              />
            </div>
          )}

          {draft.dataType === 'relation' && (
            <div className="rounded-[6px] border border-border bg-canvas-subtle p-3 grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField
                label="关联目标类型"
                required
                error={errorText('relationConfig.targetTypeId')}
                htmlFor="field-editor-relation-target"
              >
                <Select
                  id="field-editor-relation-target"
                  allowClear
                  placeholder="请选择目标工作项类型"
                  value={draft.relationConfig?.targetTypeId ?? ''}
                  onChange={(e) =>
                    patch({
                      relationConfig: {
                        targetTypeId: e.target.value === '' ? undefined : e.target.value,
                        multiple: draft.relationConfig?.multiple ?? true,
                        relationKind: 'normal',
                      },
                    })
                  }
                >
                  {allTypes.map((type) => (
                    <option key={type.id} value={type.id}>
                      {type.name}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="关联方式" hint="一期仅支持同空间单层关联">
                <div className="flex items-center gap-2 h-8">
                  <Switch
                    checked={draft.relationConfig?.multiple ?? true}
                    onChange={(multiple) =>
                      patch({
                        relationConfig: {
                          targetTypeId: draft.relationConfig?.targetTypeId,
                          multiple,
                          relationKind: 'normal',
                        },
                      })
                    }
                    label="允许多选关联"
                  />
                  <span className="text-xs text-ink-secondary">
                    {(draft.relationConfig?.multiple ?? true) ? '多选：可关联多条目标记录' : '单选：仅关联一条目标记录'}
                  </span>
                </div>
              </FormField>
            </div>
          )}

          {draft.dataType === 'user' && (
            <div className="rounded-[6px] border border-border bg-canvas-subtle p-3">
              <label className="inline-flex items-center gap-2 text-xs text-ink-secondary">
                <Switch
                  checked={draft.multiple}
                  onChange={(multiple) => patch({ multiple })}
                  label="允许多选人员"
                />
                {draft.multiple ? '多选：可选择多名成员' : '单选：仅选择一名成员'}
              </label>
            </div>
          )}

          {!isSelect && draft.dataType !== 'number' && draft.dataType !== 'relation' && draft.dataType !== 'user' && (
            <p className="text-xs text-ink-muted">该类型无需额外配置。</p>
          )}
        </section>

        {/* 规则 */}
        <section className="space-y-4">
          <SectionTitle>规则</SectionTitle>
          <div className="flex flex-wrap items-center gap-6">
            <label className="inline-flex items-center gap-2 text-xs text-ink-secondary">
              <Switch checked={draft.required} onChange={(required) => patch({ required })} label="必填" />
              必填
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-ink-secondary">
              <Switch checked={draft.uniqueCheck} onChange={(uniqueCheck) => patch({ uniqueCheck })} label="查重" />
              查重（同类型内值唯一）
            </label>
            <span className="text-xs text-ink-2">开启查重的字段会被自动排除出复制白名单。</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <FormField
              label="默认值策略"
              hint={DEFAULT_STRATEGIES.find((s) => s.value === selectedStrategy)?.description}
              htmlFor="field-editor-default-strategy"
            >
              <Select
                id="field-editor-default-strategy"
                allowClear
                placeholder="不设置默认值"
                value={selectedStrategy ?? ''}
                onChange={(e) => {
                  if (e.target.value === '') {
                    patch({ defaultRule: undefined });
                    return;
                  }
                  patch({
                    defaultRule: {
                      ...draft.defaultRule,
                      strategy: pickEnum(e.target.value, DEFAULT_STRATEGY_VALUES, 'init_only'),
                    },
                  });
                }}
              >
                {DEFAULT_STRATEGIES.map((strategy) => (
                  <option key={strategy.value} value={strategy.value}>
                    {strategy.label}
                  </option>
                ))}
              </Select>
            </FormField>
            {selectedStrategy && (
              <FormField label="默认值" error={errorText('defaultRule.value')}>
                <DefaultValueInput
                  dataType={draft.dataType}
                  value={draft.defaultRule?.value}
                  options={draft.options}
                  onChange={(value) =>
                    // 仅在已选定策略时进入此处，显式带上 strategy 保证规则对象始终合法
                    patch({ defaultRule: { ...draft.defaultRule, strategy: selectedStrategy, value } })
                  }
                />
              </FormField>
            )}
          </div>

          {hasAdvancedDefaultRule && (
            <Alert tone="info">
              该字段已配置条件化默认值或日期偏移规则，本批次原样保留、不做改写。
            </Alert>
          )}
        </section>
      </div>
    </Dialog>
  );
}
