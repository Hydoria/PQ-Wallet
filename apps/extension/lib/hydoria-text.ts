import { lazyTr, trKey } from '@/lib/i18n';
// Hydoria 网关拒绝码的说明（不依赖 SDK，界面各处可直接引用）。
/** 网关拒绝码（见 SDK LaneRefusalV3）。 */
export const REFUSAL_TEXT: Record<string, string> = lazyTr({
  malformed: trKey('请求格式错误'),
  unknown_signer: trKey('链上不认识这个签名者'),
  bad_signature: trKey('签名无效'),
  nonce_out_of_window: trKey('请求序号超出有效窗口，请重新发起'),
  nonce_used: trKey('请求序号已被使用，请重新发起'),
  duplicate: trKey('同一请求已提交过'),
  rate_limited: trKey('请求过于频繁，请稍后再试'),
  account_busy: trKey('账户正在处理上一笔请求，请稍后再试'),
  backpressure: trKey('节点繁忙，请稍后再试'),
  backlogged: trKey('节点积压，请稍后再试'),
  not_authoring: trKey('该节点当前不出块，请换一个网关'),
  submit_to_validator: trKey('请把请求提交给验证者节点的网关'),
  too_large: trKey('请求过大'),
});

/** Native 控制执行时的拒绝码（Hydoria crates/core/control.rs REJECT_*）。被拒绝的请求不改变余额。 */
export const NATIVE_REJECT_TEXT: Record<number, string> = lazyTr({
  1: trKey('请求格式错误'),
  2: trKey('签名者无权操作该账户'),
  3: trKey('请求序号已被使用（重放）'),
  4: trKey('业务条件不满足（余额不足，或账本版本已变化）'),
  5: trKey('链上暂不支持这种操作'),
  6: trKey('区块容量已满，未执行，可重新发起'),
});
