// 页面接口、内容脚本与后台之间的消息格式。
export const DAPP_PAGE = 'pqw-page';
export const DAPP_EXT = 'pqw-ext';
/** 后台 → 内容脚本：“有变化，来取”。不带地址或来源，由内容脚本以自己的来源去问（TM-01）。 */
export const DAPP_CHANGED = 'pqw-changed';

/** 某个网站当前能看到的状态。未授权时 accounts 为空。 */
export interface DappState {
  accounts: string[];
  /** 0x 十六进制 */
  chainId: string;
}

export interface DappError {
  code: number;
  message: string;
  data?: unknown;
}

export interface ExtMessage {
  channel?: string;
  id?: number;
  result?: unknown;
  error?: DappError;
  state?: DappState;
  /** 扩展已更新或停用，这个页面再也联系不上后台 */
  lost?: boolean;
}
