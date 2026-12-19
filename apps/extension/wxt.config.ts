import { defineConfig } from 'wxt';
import { buildId } from './scripts/build-id.mjs';

// 构建编号：由源码内容算出，页面和后台各带一份（见 ui/stale.ts）
const BUILD_ID = buildId();

// PQ Wallet 浏览器扩展（Chromium MV3）。安全相关配置见架构 §3、ADR-004。
export default defineConfig({
  manifestVersion: 3,
  browser: 'chrome',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'PQ Wallet',
    // 名称旁的说明随浏览器语言（public/_locales）
    default_locale: 'zh_CN',
    description: '__MSG_extDescription__',
    version: '0.1.0',
    minimum_chrome_version: '120',
    permissions: ['offscreen', 'alarms', 'idle'],
    // Hydoria 网关不发 CORS 头：添加 Hydoria 网络时，由用户在钱包页按网关地址逐个授权访问（不申请全部网站权限）
    optional_host_permissions: ['https://*/*', 'http://127.0.0.1/*', 'http://localhost/*'],
    action: { default_popup: 'popup.html', default_title: 'PQ Wallet' },
    content_security_policy: {
      // Trusted Types：禁止通过 innerHTML 等注入点写入字符串（TM-08；ADR-004 第一道防线）。
      // connect-src 不限制：RPC、Esplora 与用户配置的 AI 服务由用户指定。
      extension_pages:
        "script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types signer-worker",
      // 沙箱页面（AI 生成的自定义页面）：不透明来源、禁止一切网络请求与外部资源
      sandbox: "sandbox allow-scripts; default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:",
    },
    sandbox: { pages: ['sandbox.html'] },
  },
  vite: () => ({
    build: { target: 'es2022', sourcemap: false },
    define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  }),
});
