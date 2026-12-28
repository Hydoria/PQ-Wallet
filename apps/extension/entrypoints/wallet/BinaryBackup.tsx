import { useEffect, useRef } from 'react';
import { call } from '@/lib/client';
import { getLang } from '@/lib/i18n';
import { loadCore } from '@/lib/core';
import { recovery } from '@/ui/recovery';

export function BinaryBackup({ onDone }: { onDone?: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!root.current) return;
    return recovery(root.current, {
      load: loadCore, zh: getLang() === 'zh',
      snapshot: onDone ? undefined : async () => new TextEncoder().encode(JSON.stringify(await call('exportBackup', { binary: true }))),
      restore: onDone ? async (text, password) => {
        const result = await call('importBackup', { text, password });
        if (result.warnings.length) window.alert(result.warnings.join('\n'));
        onDone();
      } : undefined,
    });
  }, [onDone]);
  return <details style={{ marginBlock: 12 }}><summary style={{ cursor: 'pointer' }}>PQ Wallet Backup V3.1</summary>
    <div ref={root} style={{ display: 'grid', gap: 10, minWidth: 0 }} />
  </details>;
}
