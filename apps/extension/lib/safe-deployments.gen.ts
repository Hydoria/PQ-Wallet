// 由 contracts/export-deployments.mjs 生成，勿手改。保险箱基础合约（CREATE2 确定性部署）按链 ID 列出。
import type { SafeDeployment } from './types';

export const SAFE_DEPLOYMENTS: Record<number, SafeDeployment> = {
  "31337": {
    "chainId": 31337,
    "f1600Helper": "0xdaAE6Be34C73328A9ABE808D18Adf967B5aFD004",
    "ownerFactory": "0xc09a24982396826E5B5981cB069a5Cb9De19a12f",
    "proxyFactory": "0x33bc892d6D85F7E1F4A18AB98715306d18A20657",
    "singleton": "0x5Df70de3E8f0C34B8177fe75F29c28D0095de420",
    "singletonCodeHash": "0xfb037229b41ba7f5f57fc072de1d21e14358870002aa91bd3cb36ecf855f87b9",
    "verifier": "0xC74E2450E9dd825B7cA5a27005fd38180f3051f5",
    "verifierCodeHash": "0x049cd74b88365eb55defc3b93511d161fccb7692c5224f3d476a71e5d80ac283"
  },
  "11155111": {
    "chainId": 11155111,
    "f1600Helper": "0xdaAE6Be34C73328A9ABE808D18Adf967B5aFD004",
    "ownerFactory": "0xc09a24982396826E5B5981cB069a5Cb9De19a12f",
    "proxyFactory": "0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67",
    "singleton": "0x29fcB43b46531BcA003ddC8FCB67FFE91900C762",
    "singletonCodeHash": "0xb1f926978a0f44a2c0ec8fe822418ae969bd8c3f18d61e5103100339894f81ff",
    "verifier": "0xC74E2450E9dd825B7cA5a27005fd38180f3051f5",
    "verifierCodeHash": "0x049cd74b88365eb55defc3b93511d161fccb7692c5224f3d476a71e5d80ac283"
  }
};
