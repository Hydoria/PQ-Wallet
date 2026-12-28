import type { BusinessOutcome, BroadcastAttempt } from './types';
import { tr } from './i18n';

export function businessLabel(result?: BusinessOutcome) {
  if (result?.outerStatus !== 'finalized') return;
  switch (result.businessStatus) {
    case 'executed': return tr('外层已确认，保险箱执行成功');
    case 'failed': return tr('外层已确认，保险箱执行失败');
    case 'pending': return tr('外层已确认，保险箱结果核对中');
  }
}

export function broadcastLabel(status?: string, phase?: BroadcastAttempt['phase']) {
  if (status === 'failed' && phase === 'superseded') return tr('已取消重复广播');
  if (status === 'signed' && phase === 'prepared') return tr('等待广播');
  if (status !== 'unknown' && status !== 'failed') return;
  if (phase === 'blocked') return tr('广播受阻');
  if (status === 'failed') return;
  if (phase === 'sending') return tr('正在核对广播结果');
  if (phase === 'unknown') return tr('广播结果不明，钱包会再查');
}
