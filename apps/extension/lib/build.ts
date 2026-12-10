// 构建编号，构建时写入（见 wxt.config.ts）。单元测试里没有，取 'dev'。
declare const __BUILD_ID__: string | undefined;
export const BUILD_ID: string = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';
