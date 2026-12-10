// 钱包“代”：重置钱包时加一。内存里的缓存和还在途中的查询据此判断自己是否属于已被清除的旧钱包，
// 属于就作废，不把旧钱包的地址和余额带给新钱包。后台重启会清零，但那时内存缓存和在途查询也都没了。
let epoch = 0;
export const walletEpoch = (): number => epoch;
export function bumpWalletEpoch(): void {
  epoch++;
}
