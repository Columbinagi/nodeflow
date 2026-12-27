import type { FormLayout } from '../types/layout.js';
import { collectConditionFieldKeys } from './conditionEvaluator.js';

export interface LayoutValidationError {
  code: 'TAB_SELF_LOCK';
  tabId: string;
  tabTitle: string;
  fieldKey: string;
  message: string;
}

export interface LayoutValidationResult {
  valid: boolean;
  errors: LayoutValidationError[];
}

/**
 * 静态检测页面布局自锁问题：
 * 若某 Tab 的显隐条件引用了「仅存在于该 Tab 内」的字段 fieldKey，
 * 一旦条件不满足隐藏 Tab，用户将无法再看到并修改该字段，导致永久自锁。
 */
export function validateFormLayout(layout: FormLayout): LayoutValidationResult {
  const fieldToTabIds = new Map<string, Set<string>>();

  for (const tab of layout.tabs) {
    for (const group of tab.groups) {
      for (const placement of group.placements) {
        const tabs = fieldToTabIds.get(placement.fieldKey) ?? new Set<string>();
        tabs.add(tab.id);
        fieldToTabIds.set(placement.fieldKey, tabs);
      }
    }
  }

  const errors: LayoutValidationError[] = [];

  for (const tab of layout.tabs) {
    if (!tab.visibleExpr) continue;
    const referencedKeys = collectConditionFieldKeys(tab.visibleExpr);
    for (const fieldKey of referencedKeys) {
      const ownerTabs = fieldToTabIds.get(fieldKey);
      if (ownerTabs && ownerTabs.size === 1 && ownerTabs.has(tab.id)) {
        errors.push({
          code: 'TAB_SELF_LOCK',
          tabId: tab.id,
          tabTitle: tab.title,
          fieldKey,
          message: `页签「${tab.title}」的显隐条件引用了仅存在于该页签内的字段「${fieldKey}」，可能导致永久自锁。请将该字段同时放入其他常驻页签，或移除该条件依赖。`,
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
