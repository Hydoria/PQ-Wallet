// 内置 EVM 网络（以太坊、BNB Smart Chain 与主流 L2）。RPC 为公共端点，用户可在设置中替换。
import type { Network } from './types';
import type { HydoriaNetwork } from './hydoria';
import { tr } from '@/lib/i18n';

export const BUILTIN_NETWORKS: Network[] = [
  {
    id: 'eip155:1',
    chainId: 1,
    name: 'Ethereum',
    rpcUrls: ['https://ethereum-rpc.publicnode.com', 'https://eth.llamarpc.com'],
    nativeSymbol: 'ETH',
    explorerUrl: 'https://etherscan.io',
    testnet: false,
  },
  {
    id: 'eip155:56',
    chainId: 56,
    name: 'BNB Smart Chain',
    rpcUrls: ['https://bsc-dataseed.bnbchain.org', 'https://bsc-rpc.publicnode.com'],
    nativeSymbol: 'BNB',
    explorerUrl: 'https://bscscan.com',
    testnet: false,
  },
  {
    id: 'eip155:97',
    chainId: 97,
    name: 'BNB Smart Chain Testnet',
    rpcUrls: ['https://bsc-testnet-dataseed.bnbchain.org', 'https://bsc-testnet-rpc.publicnode.com'],
    nativeSymbol: 'tBNB',
    explorerUrl: 'https://testnet.bscscan.com',
    testnet: true,
  },
  {
    id: 'eip155:8453',
    chainId: 8453,
    name: 'Base',
    rpcUrls: ['https://mainnet.base.org', 'https://base-rpc.publicnode.com'],
    nativeSymbol: 'ETH',
    explorerUrl: 'https://basescan.org',
    testnet: false,
  },
  {
    id: 'eip155:42161',
    chainId: 42161,
    name: 'Arbitrum One',
    rpcUrls: ['https://arb1.arbitrum.io/rpc', 'https://arbitrum-one-rpc.publicnode.com'],
    nativeSymbol: 'ETH',
    explorerUrl: 'https://arbiscan.io',
    testnet: false,
  },
  {
    id: 'eip155:10',
    chainId: 10,
    name: 'OP Mainnet',
    rpcUrls: ['https://mainnet.optimism.io', 'https://optimism-rpc.publicnode.com'],
    nativeSymbol: 'ETH',
    explorerUrl: 'https://optimistic.etherscan.io',
    testnet: false,
  },
  {
    id: 'eip155:11155111',
    chainId: 11155111,
    name: 'Sepolia',
    rpcUrls: ['https://ethereum-sepolia-rpc.publicnode.com', 'https://sepolia.gateway.tenderly.co'],
    nativeSymbol: 'SepoliaETH',
    explorerUrl: 'https://sepolia.etherscan.io',
    testnet: true,
  },
  {
    id: 'eip155:84532',
    chainId: 84532,
    name: 'Base Sepolia',
    rpcUrls: ['https://sepolia.base.org', 'https://base-sepolia-rpc.publicnode.com'],
    nativeSymbol: 'ETH',
    explorerUrl: 'https://sepolia.basescan.org',
    testnet: true,
  },
  {
    // 本机测试链（anvil / hardhat 默认端口）。`pnpm manual` 会启动它并部署保险箱合约。
    id: 'eip155:31337',
    chainId: 31337,
    // 取词推迟到读取时：后台加载本模块时语言还没确定
    get name() {
      return tr('本地测试链');
    },
    rpcUrls: ['http://127.0.0.1:8545'],
    nativeSymbol: 'ETH',
    testnet: true,
  },
];

export const DEFAULT_NETWORK_ID = 'eip155:1';

/** 自定义 RPC 可以覆盖同一链 ID。仅在仍使用关联的 Hydoria EVM 配置时显示其标志。 */
export function evmLogoId(net: Network, hydoria: HydoriaNetwork[] = []): string {
  const linked = net.custom && net.nativeSymbol === 'HYDO' && net.rpcUrls.length === 1 &&
    hydoria.some(h => h.evmNetworkId === net.id && h.evmChainId === net.chainId && h.evmRpc === net.rpcUrls[0]);
  return linked ? 'hyd:' : net.id;
}

/** 自定义网络的 RPC 只允许 https，或本机开发地址。 */
export function rpcUrlAllowed(u: string): boolean {
  try {
    const url = new URL(u);
    if (url.username || url.password) return false;
    if (url.protocol === 'https:') return true;
    return url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}
