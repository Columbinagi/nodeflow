/**
 * 文件读写的命令式外壳：JSON 快照下载 / 读取。
 * 仅此模块触碰 Blob、ObjectURL 与 <a download>，业务组件不直接操作 DOM。
 */

const OBJECT_URL_RELEASE_DELAY_MS = 1000;

/** 把数据序列化为美化 JSON 并触发浏览器下载 */
export function downloadJsonFile(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // 延迟释放，避免部分浏览器在下载启动前就回收 ObjectURL
  window.setTimeout(() => URL.revokeObjectURL(url), OBJECT_URL_RELEASE_DELAY_MS);
}

/** 读取本地 JSON 文件；解析失败或非 JSON 内容抛出可读错误 */
export async function readJsonFile(file: File): Promise<unknown> {
  let text: string;
  try {
    text = await file.text();
  } catch {
    throw new Error('无法读取所选文件，请重试');
  }
  try {
    // JSON.parse 返回 any，此处仅以 unknown 透传，由调用方经 Zod 边界校验后才使用
    return JSON.parse(text);
  } catch {
    throw new Error(`文件「${file.name}」不是合法的 JSON 文本`);
  }
}

/** 生成快照文件名：nodeflow-snapshot-YYYYMMDD-HHmmss.json */
export function buildSnapshotFilename(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `nodeflow-snapshot-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.json`;
}
