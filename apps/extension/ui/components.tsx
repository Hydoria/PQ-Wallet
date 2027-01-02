import { useCallback, useEffect, useRef, useState } from 'react';
import { onEvent } from '../lib/client';
import { formatUnits } from '../lib/units';
import { REFUSAL_TEXT } from '../lib/hydoria-text';
import { tr } from '@/lib/i18n';

/** 完整地址，高亮首尾（架构 §10.3：完整地址，高亮首尾）。 */
export function Address({ value, full = true }: { value: string; full?: boolean }) {
  if (!full) return <span className="mono">{value.slice(0, 6)}…{value.slice(-4)}</span>;
  return (
    <span className="mono" data-testid="address">
      <span className="hl">{value.slice(0, 6)}</span>
      {value.slice(6, -4)}
      <span className="hl">{value.slice(-4)}</span>
    </span>
  );
}

export function Amount({ value, decimals, symbol }: { value: string | bigint; decimals: number; symbol: string }) {
  return (
    <span className="mono">
      {formatUnits(BigInt(value), decimals)} {symbol}
    </span>
  );
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return <p className="err small" role="alert">{describeError(error)}</p>;
}

const errorMessages = (): Record<string, string> => ({
  WRONG_PASSWORD: tr('密码错误'),
  CURRENT_PASSWORD_WRONG: tr('本机当前钱包的密码错误'),
  NO_WALLET: tr('本机还没有钱包'),
  KEYSTORE_FORMAT: tr('这不是本钱包导出的 keystore 文件'),
  KEYSTORE_VERSION_UNSUPPORTED: tr('keystore 文件版本过新，请先升级钱包'),
  KEYSTORE_INTEGRITY: tr('keystore 文件被改动过或已损坏，没有导入'),
  AI_KEY_CHANGED: tr('更换服务地址会清除旧密钥，请重新输入。'),
  BACKUP_TOO_LARGE: tr('备份过大，无法安全导出。'),
  BACKUP_CHANGED: tr('保险箱已变化，请重新备份。'),
  KEYSTORE_WRITE_FAILED: tr('钱包保存失败，原数据未更改。'),
  BACKUP_FORMAT: tr('备份文件格式不对'),
  BACKUP_VERSION_UNSUPPORTED: tr('备份文件版本过新，请先升级钱包'),
  BACKUP_INTEGRITY: tr('备份文件被改动过或已损坏，没有恢复'),
  WEB_DENIED: tr('你没有允许这次访问'),
  ADDRESS_DENIED: tr('你没有允许 AI 看完整地址'),
  ALL_WALLETS_DENIED: tr('你没有允许 AI 查看全部钱包'),
  UNKNOWN_TRANSACTION: tr('没有这笔交易记录'),
  NO_TRANSACTIONS: tr('还没有交易记录'),
  WEB_DISABLED: tr('AI 联网已在设置里关闭'),
  WEB_POST_DISABLED: tr('向网站提交内容（POST）已在设置里关闭'),
  WEB_HTTPS_ONLY: tr('只能访问 https 网站'),
  WEB_HOST_NOT_ALLOWED: tr('不能访问本机、内网或 IP 地址'),
  WEB_URL_INVALID: tr('网址无效'),
  WEB_URL_CREDENTIALS: tr('网址里不能带账号密码'),
  WEB_BODY_TOO_LARGE: tr('提交的内容太长'),
  WEB_TIMEOUT: tr('网站响应超时'),
  WEB_NETWORK: tr('连不上该网站，或浏览器拦下了这次访问'),
  WEB_REDIRECT_BLOCKED: tr('网站跳转到了不允许访问的地址'),
  WEB_REDIRECT_OTHER_SITE: tr('网站跳转到了另一个网站，没有读取'),
  WEB_NOT_TEXT: tr('不是文字内容，没有读取'),
  WEB_NO_PENDING: tr('这次访问已经处理过了'),
  WEB_EXPIRED: tr('请求放太久了，没有发出。需要的话让 AI 再试一次'),
  WEB_NO_PAGE: tr('读过网页的对话不能生成功能页面，请另开一个对话'),
  ACCOUNT_NAME: tr('账户名称需为 1–24 个字符'),
  TOO_MANY_ACCOUNTS: tr('最多 20 个账户'),
  PASSWORD_TOO_SHORT: tr('密码至少 12 个字符'),
  PASSWORD_TOO_WEAK: tr('密码太容易被猜中：避免常见词、重复或连续的字符，可以用几个不相关的词加数字和符号'),
  INVALID_MNEMONIC: tr('助记词无效（请检查单词与顺序，只支持 12 或 24 词）'),
  LOCKED: tr('钱包已锁定，请先解锁'),
  LOCK_UNCONFIRMED: tr('无法确认钱包已锁定。请完全退出浏览器后重试。'),
  HYDORIA_NETWORK_CHANGED: tr('Hydoria 网络已变更，请核对后重新确认。'),
  CONNECTION_CHANGED: tr('网站授权已变更，请重新发起请求。'),
  BAD_AUTH_RECORD: tr('认证器登记失败，请重新解锁后重试。'),
  WALLET_CHANGED: tr('钱包已重置，这次查询已作废，请重试'),
  BAD_ADDRESS: tr('地址格式不正确'),
  AMOUNT_FORMAT: tr('金额格式不正确'),
  AMOUNT_PRECISION: tr('金额小数位超过该资产精度'),
  AMOUNT_ZERO: tr('金额必须大于 0'),
  TOO_MANY_PENDING: tr('待确认请求过多，请先处理已有请求'),
  PLAN_EXPIRED: tr('签名计划已过期，请重新发起'),
  DIGEST_MISMATCH: tr('计划摘要不一致，已拒绝'),
  NONCE_CONFLICT: tr('期间已有另一笔交易使用了相同的 nonce，请重新发起'),
  WEBAUTHN_CANCELLED: tr('系统验证已取消'),
  NotAllowedError: tr('系统验证未完成或被取消'),
  ALREADY_REGISTERED: tr('已登记系统验证'),
  RPC_TIMEOUT: tr('RPC 请求超时'),
  RPC_NETWORK: tr('无法连接 RPC 节点'),
  INSUFFICIENT_FUNDS: tr('余额不足以支付金额与手续费（只计已确认的 UTXO）'),
  BTC_NETWORK_CHANGED: tr('请切回签名时的比特币网络后重新广播。'),
  BTC_TXID_MISMATCH: tr('节点返回的交易编号不匹配，请核对链上状态。'),
  BTC_ADDRESS_NETWORK: tr('地址属于其他比特币网络'),
  PSBT_BASE64: tr('PSBT 不是有效的 base64 文本'),
  PSBT_FOREIGN_INPUT: tr('PSBT 含有不属于本钱包（或不属于当前网络）的输入，暂不支持多签与部分签名'),
  PSBT_ALREADY_SIGNED: tr('PSBT 的输入已带签名，本钱包只签全新的待签交易'),
  PSBT_UNSUPPORTED: tr('PSBT 含有不支持的字段（脚本路径、非默认签名类型，或非 RBF 序列号）'),
  PSBT_OUTPUT_SCRIPT: tr('PSBT 含有无法显示为地址的输出'),
  PSBT_ACCOUNT_MISMATCH: tr('PSBT 的输入来自多个账户'),
  PSBT_INPUT_MISMATCH: tr('PSBT 中的输入金额或脚本与索引服务不一致，已拒绝'),
  PSBT_INPUT_SPENT: tr('PSBT 引用的输入已被花费'),
  PSBT: tr('PSBT 格式错误或版本不支持'),
  AMOUNT_DUST: tr('金额低于粉尘线（546 聪）'),
  // 添加代币与网络、交易进度
  NOT_A_CONTRACT: tr('这个地址上没有合约，请核对代币地址和网络'),
  TOKEN_EXISTS: tr('这个代币已经添加过'),
  BAD_DECIMALS: tr('读不到有效的代币精度，可能不是代币合约'),
  ABI_: tr('合约返回的内容无法识别'),
  CHAIN_ID_MISMATCH: tr('节点的链 ID 与填写的不一致'),
  RPC_URL_NOT_ALLOWED: tr('RPC 地址不可用（需要 https，或本机 http://127.0.0.1）'),
  NAME_REQUIRED: tr('请填写网络名称'),
  RPC_MALFORMED: tr('RPC 节点返回的内容无法识别'),
  RPC_BEHIND: tr('RPC 节点落后，请稍后再试'),
  UNKNOWN_ACCOUNT: tr('找不到该账户'),
  UNKNOWN_NETWORK: tr('找不到该网络，可能已被删除'),
  UNKNOWN_CONNECTION: tr('找不到该网站连接，可能已被断开'),
  VAULT_OTHER_NETWORK: tr('已连接的保险箱不在这个网络上，请先换成其他账户'),
  UNKNOWN_PLAN: tr('这笔请求已不存在，请重新发起'),
  PLAN_NOT_AWAITING: tr('这笔请求已处理过'),
  INSUFFICIENT_BALANCE: tr('余额不足'),
  BACKGROUND_RESTARTED: tr('钱包后台重启过，请重新发起'),
  BROADCAST_: tr('交易未能确认已广播，请核对链上状态'),
  CHAIN_REORG: tr('链上区块有变动，正在重新核对'),
  HASH_MISMATCH: tr('节点返回的交易哈希不一致，请核对链上状态'),
  NONCE_USED_BY_OTHER_TX: tr('同一序号已被另一笔交易使用'),
  SUPERSEDED: tr('已被另一笔交易取代'),
  INSUFFICIENT_CONFIRMATIONS: tr('确认数还不够，请稍后再看'),
  INVALID_RECEIPT: tr('节点返回的回执无效'),
  INVALID_BLOCK: tr('节点返回的区块无效'),
  UNVERIFIED_REPLACEMENT: tr('无法核实取代它的交易'),
  STALE_PROPOSAL: tr('提案内容已变化，请重新核对'),
  // 抗量子保险箱
  ADAPTER_MISMATCH: tr('成员适配器地址与公钥推算的地址不一致，已拒绝'),
  ALREADY_PURE: tr('该成员已经是纯 ML-DSA'),
  DUPLICATE_PROPOSAL: tr('同样的提案已经存在'),
  ALREADY_REJECTION: tr('这笔本身就是作废用的空交易'),
  PROPOSAL_NOT_PENDING: tr('这笔提案已不在待签状态'),
  ALREADY_SIGNED: tr('本机成员已经签过这个提案'),
  DUPLICATE_MEMBER: tr('成员重复：两位成员的 ECDSA 地址或 ML-DSA 公钥相同（一人不能占两席）'),
  UNKNOWN_TOKEN: tr('这个代币不在钱包的代币列表里，请先在“资产”里添加'),
  BAD_TOKEN: tr('代币地址格式不对'),
  OWNER_INDEX_EXHAUSTED: tr('成员密钥序号已用完（上限 256）'),
  MEMBER_WEAK_KEY: tr('这个成员公钥是退化的弱密钥（任何人都能替它签名），不能使用。请让对方重新导出成员公钥'),
  MEMBER_FORMAT: tr('成员公钥格式错误'),
  NOT_A_MEMBER: tr('本钱包不是该保险箱的成员'),
  NOT_ENOUGH_SIGNATURES: tr('签名数量未达到门限'),
  OWNERS_MISMATCH: tr('链上成员与本机记录不一致，已拒绝'),
  PACKAGE_FORMAT: tr('待签包格式错误或版本不支持'),
  PROPOSAL_NOT_OPEN: tr('提案已执行或已失效'),
  SAFE_NONCE_MISMATCH: tr('提案的 nonce 与链上不一致（已被其他交易取代）'),
  SAFE_UNSUPPORTED_NETWORK: tr('当前网络尚未部署保险箱基础合约'),
  SIGNATURE_INVALID: tr('签名在链上验证失败（交易内容被改动或签名不属于该成员），已拒绝'),
  UNKNOWN_PROPOSAL: tr('找不到该提案'),
  UNKNOWN_VAULT: tr('找不到该保险箱'),
  VAULT_NOT_DEPLOYED: tr('保险箱尚未部署完成'),
  DEPLOY_TIMEOUT: tr('等待部署上链超时'),
  TESTNET_ONLY: tr('“本机兼任成员”只能在测试网使用'),
  BAD_THRESHOLD: tr('只支持 2/3、2/4、3/4 三种门限（全员签名会因一把钥匙丢失而永久锁死）'),
  PURE_DISABLED_MAINNET: tr('验签合约审计完成前，正式网络暂不开放升级为纯 ML-DSA（混合模式已抗量子）'),
  THRESHOLD_UNCHANGED: tr('新门限与当前相同'),
  // Hydoria
  HYDORIA_GAS_POLICY: tr('Native Gas 策略不可用、已变化或超出钱包上限，请刷新后重试'),
  HYDORIA_BAD_FACILITY: tr('未能验证 Hydoria 回转接口，已停止操作'),
  HYDORIA_OWNER_REQUIRED: tr('当前账户不支持单钥签名，请检查账户状态'),
  HYDORIA_ACCOUNT_VIEW: tr('读不到这个账户的链上记录，请刷新后重试'),
  HYDORIA_NOT_MEMBER: tr('本钱包没有这个多签账户的成员，或签名者不是成员'),
  HYDORIA_NOT_MULTISIG: tr('这个地址在链上不是多签账户'),
  HYDORIA_BAD_MEMBERS: tr('成员须为 1 到 16 个不同的地址，门限不能超过成员数'),
  HYDORIA_COSIGN_BAD: tr('这不是有效的待签请求'),
  HYDORIA_COSIGN_CHAIN: tr('这个请求属于另一条链，请先切换网络'),
  HYDORIA_COSIGN_SIGNATURE: tr('请求里有无效签名'),
  HYDORIA_COSIGN_DUPLICATE: tr('请求里有重复签名'),
  HYDORIA_COSIGN_EXPIRED: tr('这个请求已过期，请重新发起'),
  HYDORIA_COSIGN_STALE: tr('账户状态已变化，这个请求不能再用，请重新发起'),
  HYDORIA_COSIGN_GONE: tr('待签请求已不存在，请刷新'),
  HYDORIA_SWITCH_NETWORK: tr('请先在钱包切换到本对话绑定的 Hydoria 网络'),
  MEMBERS_NOT_FROM_USER: tr('多签成员的完整地址必须由你在对话里亲自写出'),
  HYDORIA_COSIGN_MORE: tr('签名还不够'),
  HYDORIA_BAD_SUB: tr('找不到这个子账户，请刷新后重试'),
  HYDORIA_SUBS_FULL: tr('子账户已达到 32 个的上限'),
  HYDORIA_BAD_NAME: tr('名称不能为空，最长 32 字节（约 10 个汉字）'),
  HYDORIA_PIN_MISMATCH: tr('网关返回的链身份与网络配置不一致（可能连到了另一条链），已拒绝'),
  HYDORIA_CHAIN_ID_MISMATCH: tr('EVM 链 ID 与网络配置不一致，已拒绝'),
  HYDORIA_UNREACHABLE: tr('连不上 Hydoria 网关：服务未启动，或尚未授权钱包访问该地址'),
  HYDORIA_NO_NETWORK: tr('还没有添加 Hydoria 网络'),
  HYDORIA_UNKNOWN_NETWORK: tr('找不到该 Hydoria 网络'),
  HYDORIA_BAD_DOMAIN: tr('目标资金域不正确'),
  HYDORIA_SELF_TRANSFER: tr('不能转给自己（同一账户在各资金域之间请用“划转”）'),
  HYDORIA_INSUFFICIENT_FUNDS: tr('Native 余额不足'),
  HYDORIA_DIGEST_MISMATCH: tr('钱包独立计算的待签摘要与 SDK 不一致，已拒绝'),
  HYDORIA_UNSUPPORTED_INTENT: tr('钱包不认识这种 Hydoria 操作，不能签名'),
  'HYDORIA_CONFIG:gateway': tr('网关地址不正确（需要 https，或本机 http://127.0.0.1）'),
  'HYDORIA_CONFIG:evmRpc': tr('EVM RPC 地址不正确（需要 https，或本机 http://127.0.0.1）'),
  'HYDORIA_CONFIG:evmChainId': tr('EVM 链 ID 不正确'),
  'HYDORIA_CONFIG:chainDomain': tr('chainDomain 必须是 32 字节十六进制'),
  'HYDORIA_CONFIG:protocolDomain': tr('protocolDomain 必须是 32 字节十六进制'),
  'HYDORIA_CONFIG:nativeAsset': tr('nativeAsset 必须是 32 字节十六进制'),
  'HYDORIA_CONFIG:format': tr('网络配置格式不正确'),
});

export function describeError(e: unknown): string {
  const ERRORS = errorMessages();
  const m = (e as Error)?.message ?? String(e);
  const name = (e as Error)?.name;
  if (name && ERRORS[name]) return ERRORS[name]!;
  if (m.startsWith('ESPLORA_HTTP_429')) return tr('比特币索引服务请求过多，请稍后重试或更换索引服务。');
  if (m === 'ESPLORA_TIMEOUT') return tr('比特币索引服务响应超时，请重试或更换索引服务。');
  if (/^ESPLORA_HTTP_5\d\d/.test(m)) return tr('比特币索引服务暂时不可用，请重试或更换索引服务。');
  // 4xx 多半是索引服务地址不对，或它拒绝了这笔交易：把状态码和原话留给用户看，不说成“暂时不可用”
  if (m.startsWith('ESPLORA_HTTP_')) return tr('比特币索引服务拒绝了请求（{0}）', { 0: m.slice(13, 200) });
  if (m.startsWith('HYDORIA_GATEWAY:')) return tr('Hydoria 网关拒绝：{0}', { 0: REFUSAL_TEXT[m.slice(16)] ?? m.slice(16) });
  for (const [k, v] of Object.entries(ERRORS)) if (m.startsWith(k)) return v;
  // RPC 层的错误只带消息、不带代码
  if (/^HTTP \d{3}$/.test(m)) return tr('RPC 节点返回错误（{0}）', { 0: m });
  if (m === 'timeout') return ERRORS.RPC_TIMEOUT!;
  if (m === 'no endpoint') return ERRORS.RPC_NETWORK!;
  if (m === 'no result') return ERRORS.RPC_MALFORMED!;
  if (m === 'Failed to fetch' || m.startsWith('NetworkError')) return tr('无法连接服务（地址不可达或服务未启动）');
  if (m.startsWith('SIGNER:UserVerification')) return tr('系统验证核验失败，已拒绝签名');
  if (m.startsWith('SIGNER:Password')) return tr('密码错误，已拒绝签名');
  if (m.startsWith('SIGNER:Ownership')) return tr('找零或输入地址不属于本钱包，已拒绝签名');
  return m;
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], scope?: string) {
  const [result, setResult] = useState<{ scope?: string; value: T }>();
  const latest = useRef(0);
  // 仅在同一范围内保留刷新前的数据，避免换账户或网络时显示旧地址。
  const data = result?.scope === scope ? result?.value : undefined;
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(true);
  const reload = useCallback(() => {
    const request = ++latest.current;
    setLoading(true);
    fn().then(
      (d) => {
        if (scope !== undefined && request !== latest.current) return;
        setResult({ scope, value: d });
        setError(undefined);
        setLoading(false);
      },
      (e) => {
        if (scope !== undefined && request !== latest.current) return;
        setError(e);
        setLoading(false);
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, scope]);
  useEffect(reload, [reload]);
  return { data, error, loading, reload };
}

/**
 * 让视图保持新鲜：后台事件（批准、拒绝、连接等）、窗口重新获得焦点、页面重新可见时重新加载；
 * 可选定时刷新。确认窗口关闭后回到钱包页时，数据不会停留在旧值。
 */
export function useLive(reload: (() => void) | undefined, intervalMs?: number) {
  useEffect(() => {
    if (!reload) return;
    const off = onEvent(() => reload());
    const onVis = () => { if (document.visibilityState === 'visible') reload(); };
    window.addEventListener('focus', reload);
    document.addEventListener('visibilitychange', onVis);
    const t = intervalMs ? setInterval(reload, intervalMs) : undefined;
    return () => {
      off();
      window.removeEventListener('focus', reload);
      document.removeEventListener('visibilitychange', onVis);
      if (t) clearInterval(t);
    };
  }, [reload, intervalMs]);
}
