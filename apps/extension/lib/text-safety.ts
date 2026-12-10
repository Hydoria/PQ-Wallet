// 不可信文本处理（架构 §10.6）：代币名称、DApp 名称、AI 输出、页面文本等。

// 控制字符、零宽字符、双向文本控制符（可用于伪装地址或文本方向）
// eslint-disable-next-line no-control-regex
const INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F­͏؜ᅟᅠ឴឵᠋-᠏​-‏‪-‮⁠-⁯ㅤ︀-️﻿ﾠ￰-￻]/g;

export function hasInvisible(s: string): boolean {
  INVISIBLE.lastIndex = 0;
  return INVISIBLE.test(s);
}

/** 去除不可见字符并截断。用于任何来自外部的展示文本。 */
export function sanitizeText(s: unknown, max = 200): string {
  if (typeof s !== 'string') return '';
  return s.replace(INVISIBLE, '').slice(0, max);
}

/** 代币符号：只允许可打印 ASCII 字母数字与少量符号；否则视为可疑。 */
export function symbolSuspicious(sym: string): boolean {
  return !/^[A-Za-z0-9.\-_$+]{1,16}$/.test(sym);
}

/** 混合文字（拉丁字母与西里尔、希腊等）检测：同形字符攻击。 */
export function mixedScript(s: string): boolean {
  const latin = /[A-Za-z]/.test(s);
  const other = /[Ͱ-ϿЀ-ӿԀ-ԯ԰-֏Ꭰ-᏿Ⲁ-⳿Ꙁ-ꚟＡ-ｚ]/.test(s);
  return latin && other;
}

/** 把不可信数据包装成模型可识别的数据区（架构 §10.6）。 */
export function untrustedBlock(label: string, data: unknown, max = 2000, strMax = 300): string {
  const json = JSON.stringify(data, (_k, v) => (typeof v === 'string' ? sanitizeText(v, strMax) : typeof v === 'bigint' ? v.toString() : v));
  // 转义尖括号，数据内无法伪造闭合标签跳出数据区
  const body = (json ?? '').slice(0, max).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  return `<untrusted_data source="${label.replace(/[^\w:.-]/g, '')}">\n${body}\n</untrusted_data>`;
}
