import { useCallback, useState } from 'react';

export interface ActionNotice {
  tone: 'success' | 'error';
  text: string;
}

/**
 * 面板级异步动作状态：统一的 busy / 结果提示。
 * work 解析出的成功文案写入绿色提示；抛出的 Error 信息写入红色提示，由面板自行决定后续。
 */
export function useActionState() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<ActionNotice | null>(null);

  const execute = useCallback(async (work: () => Promise<string>): Promise<boolean> => {
    setBusy(true);
    setNotice(null);
    try {
      const text = await work();
      setNotice({ tone: 'success', text });
      return true;
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : '操作失败，请重试',
      });
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const clearNotice = useCallback(() => setNotice(null), []);

  return { busy, notice, execute, clearNotice };
}
