import { tr, trKey } from './i18n';

/**
 * 保险箱备份文件里写明的恢复步骤（界面上也显示同一份）。
 *
 * 恢复需要两样东西：恢复助记词（成员密钥由它派生）和这份备份文件（保险箱地址与各成员公钥，全是公开信息）。
 * 导入时钱包会：① 由文件里的公钥重新推算每个成员的验证合约地址；② 与链上 getOwners 逐一核对；
 * ③ 用助记词在成员序号 0–255 内找回本机的成员密钥。任何一步对不上都不会登记。
 */
const STEPS: string[] = [
  trKey('1. 在新设备安装钱包，选择“恢复钱包”，输入你的恢复助记词。'),
  trKey('2. 打开“保险箱”→“加入 / 打开已有的保险箱”，选择这个文件导入。'),
  trKey('3. 钱包会与链上成员逐一核对，并用助记词自动找回你的成员密钥。'),
  trKey('4. 显示“非成员，只能查看”说明助记词不是这个保险箱成员的那一套，请换用正确的助记词。'),
  trKey('5. 恢复后即可照常签名；动用资产仍需达到门限的成员数。'),
  trKey('注意：本文件只含地址和公钥，不含私钥，单独泄露不会丢钱；但没有助记词无法签名。'),
  trKey('注意：换成员或轮换密钥后，本文件作废，请重新备份。'),
];

/** 按当前界面语言给出恢复步骤。 */
export function vaultRecoverySteps(): string[] {
  return STEPS.map((s) => tr(s));
}

/** 成员集合的标识：成员变了，旧备份就不能用来恢复。 */
export function vaultBackupKey(v: { threshold?: number; members: { adapter: string }[] }): string {
  return (v.threshold === undefined ? '' : v.threshold + ':') + v.members.map((m) => m.adapter.toLowerCase()).sort().join(',');
}

export function vaultNeedsBackup(v: { threshold?: number; members: { adapter: string }[]; backup?: { key: string } }): boolean {
  return !v.backup || v.backup.key !== vaultBackupKey(v);
}
