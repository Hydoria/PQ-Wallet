// 构建工具的 Worker 地址导入（vite：?worker&url）
declare module '*?worker&url' {
  const src: string;
  export default src;
}
