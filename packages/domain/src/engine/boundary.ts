import { z } from 'zod';

/**
 * 把 ZodError 压平为「路径：信息」的可读字符串列表，供 UI 直接展示。
 * max 限制条数，避免整份快照校验失败时刷屏。
 */
export function formatZodError(error: z.ZodError, max = 6): string[] {
  const shown = error.issues.slice(0, max).map((issue) => {
    const path = issue.path.length > 0 ? `${issue.path.join('.')}：` : '';
    return `${path}${issue.message}`;
  });
  if (error.issues.length > max) shown.push(`…另有 ${error.issues.length - max} 处问题`);
  return shown;
}

/**
 * 边界解析：外部输入（表单提交、JSON 导入）进入内部逻辑前的统一入口。
 * 失败时抛出带可读原因的 Error，绝不静默放行非法数据。
 * 返回值类型取 Schema 的输出类型（已补齐默认值），与领域类型一致。
 */
export function parseAtBoundary<S extends z.ZodTypeAny>(
  schema: S,
  value: unknown,
  subject: string,
): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new Error(`${subject}未通过边界校验：${formatZodError(result.error).join('；')}`);
  }
  return result.data;
}
