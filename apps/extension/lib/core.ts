// 加载 Rust 核心（crates/bindings-wasm，wasm-bindgen --target web 生成）。
// .wasm 文件随扩展打包（public/core.wasm），不从网络加载（架构 §13：不执行远程代码）。
import init, * as core from '../wasm-pkg/bindings_wasm.js';

let ready: Promise<typeof core> | null = null;

export function loadCore(): Promise<typeof core> {
  ready ??= (async () => {
    const url = typeof chrome !== 'undefined' && chrome.runtime?.getURL ? chrome.runtime.getURL('/core.wasm') : '/core.wasm';
    await init({ module_or_path: url });
    return core;
  })();
  return ready;
}

/** 把 wasm-bindgen 抛出的 JsError 转成错误码字符串。 */
export function coreError(e: unknown): string {
  const m = (e as Error)?.message ?? String(e);
  return m.slice(0, 200);
}

export type Core = typeof core;
