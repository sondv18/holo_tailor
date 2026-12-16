// SPDX-License-Identifier: GPL-3.0-or-later
// Chạy một thao tác gọi API: khóa nút khi đang gửi, báo lỗi bằng toast, làm mới dữ liệu liên quan.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { errMsg } from './api.ts';
import { toast } from './store.ts';

export function useAct(keys: string[][] = [['jobs'], ['job-counts'], ['materials']]) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async <T>(name: string, fn: () => Promise<T>, okText?: string): Promise<T | undefined> => {
    if (busy) return undefined;
    setBusy(name);
    try {
      const r = await fn();
      if (okText) toast(okText);
      for (const k of keys) void qc.invalidateQueries({ queryKey: k });
      return r;
    } catch (e) {
      toast(errMsg(e), 'error');
      return undefined;
    } finally {
      setBusy(null);
    }
  };
  return { busy, run };
}
