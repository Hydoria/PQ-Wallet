import type { BusinessOutcome } from './types';
import { tr } from './i18n';

export function businessLabel(result?: BusinessOutcome) {
  if (result?.outerStatus !== 'finalized') return;
  switch (result.businessStatus) {
    case 'executed': return tr('外层已确认，保险箱执行成功');
    case 'failed': return tr('外层已确认，保险箱执行失败');
    case 'pending': return tr('外层已确认，保险箱结果核对中');
  }
}
