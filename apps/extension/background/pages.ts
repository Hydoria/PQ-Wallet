import { walletEpoch } from '../lib/wallet-epoch';
// 自定义页面（架构 §10.4、§10.2）：页面定义是经校验的数据；保存时绑定能力范围与定义摘要；
// 读取数据走与 AI 相同的只读工具；动作只能产生意图，每次都进入可信确认窗口。
import { PAGE_READ_TOOLS, fillTemplate, validatePage, type PageDefinition, type SavedPage } from '../lib/page-dsl';
import { STORES, audit, del, get, getAll, put } from '../lib/db';
import { bytesToHex } from '../lib/hex';
import { sanitizeText } from '../lib/text-safety';
import { accounts } from './settings';
import { runTool, ToolError } from './tools';
import { tr } from '@/lib/i18n';

const READ_TOOLS = new Set<string>(PAGE_READ_TOOLS);
const MAX_PAGES = 50;
const CAPABILITY_DAYS = 90;

/** 规范 JSON：对象键排序，用于定义摘要。 */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((v as any)[k])}`)
      .join(',')}}`;
  return JSON.stringify(v);
}

export async function pageDigest(def: PageDefinition): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalJson(def)));
  return bytesToHex(new Uint8Array(h));
}

export async function pageSave(definition: unknown, accountIds: unknown): Promise<SavedPage> {
  const born = walletEpoch();
  const v = validatePage(definition);
  if (!v.ok) throw new Error(`PAGE_INVALID: ${v.error}`);
  const accs = await accounts();
  const ids = Array.isArray(accountIds) ? accountIds.filter((i) => Number.isInteger(i) && accs.some((a) => a.index === i)) : [];
  if (ids.length === 0) throw new Error('PAGE_ACCOUNTS_REQUIRED');
  if ((await getAll(STORES.pages)).length >= MAX_PAGES) throw new Error('PAGE_LIMIT');
  const page: SavedPage = {
    id: crypto.randomUUID(),
    definition: v.page,
    digest: await pageDigest(v.page),
    capability: {
      accountIds: ids,
      allowedOperations: [...new Set((v.page.actions ?? []).map((a) => a.tool))],
      approvalMode: 'each-operation',
      expiresAt: Date.now() + CAPABILITY_DAYS * 86400_000,
    },
    savedAt: Date.now(),
  };
  await put(STORES.pages, page, undefined, born);
  await audit('chat', 'pageSave', `${sanitizeText(v.page.title, 60)} ${page.digest.slice(0, 16)}`);
  return page;
}

export async function pageList() {
  const all = await getAll<SavedPage>(STORES.pages);
  return all.sort((a, b) => b.savedAt - a.savedAt).map((p) => ({ id: p.id, title: p.definition.title, savedAt: p.savedAt, capability: p.capability }));
}

async function load(id: unknown): Promise<SavedPage> {
  if (typeof id !== 'string') throw new Error('UNKNOWN_PAGE');
  const p = await get<SavedPage>(STORES.pages, id);
  if (!p) throw new Error('UNKNOWN_PAGE');
  // 存储被篡改（定义与摘要不符）则拒绝运行
  if ((await pageDigest(p.definition)) !== p.digest) throw new Error('PAGE_DIGEST_MISMATCH');
  return p;
}

export async function pageGet(id: unknown) {
  return load(id);
}

export async function pageDelete(id: unknown) {
  if (typeof id === 'string') await del(STORES.pages, id);
}

/** 运行页面声明的数据源（只读工具），账户限定在能力范围内。 */
export async function pageData(id: unknown): Promise<Record<string, unknown>> {
  const p = await load(id);
  const out: Record<string, unknown> = {};
  const source = { kind: 'custom-page' as const, origin: `page:${p.id}`, label: p.definition.title };
  for (const ds of p.definition.dataSources ?? []) {
    const params: Record<string, unknown> = { ...(ds.params ?? {}) };
    if (ds.tool === 'getBalances' || ds.tool === 'listApprovals') {
      params.accountIndex ??= p.capability.accountIds[0];
      if (!p.capability.accountIds.includes(params.accountIndex as number)) {
        out[ds.id] = { error: 'ACCOUNT_NOT_DELEGATED' };
        continue;
      }
    }
    try {
      const r = await runTool(ds.tool, params, source, READ_TOOLS, undefined, p.capability.accountIds);
      out[ds.id] = r.data;
    } catch (e) {
      out[ds.id] = { error: String((e as Error).message).slice(0, 120) };
    }
  }
  return out;
}

/** 执行页面动作：填模板 → 能力检查 → 工具校验 → 产生计划并打开确认窗口。 */
export async function pageAction(id: unknown, actionId: unknown, values: unknown): Promise<{ planId?: string }> {
  const p = await load(id);
  if (Date.now() > p.capability.expiresAt) throw new Error('CAPABILITY_EXPIRED');
  const action = (p.definition.actions ?? []).find((a) => a.id === actionId);
  if (!action) throw new Error('UNKNOWN_ACTION');
  if (!p.capability.allowedOperations.includes(action.tool)) throw new Error('OPERATION_NOT_DELEGATED');
  const vals = values && typeof values === 'object' ? (values as Record<string, unknown>) : {};
  const args = fillTemplate(action.template, vals);
  if (args.accountIndex === undefined) args.accountIndex = p.capability.accountIds[0];
  if (!p.capability.accountIds.includes(args.accountIndex as number)) throw new Error('ACCOUNT_NOT_DELEGATED');
  const source = { kind: 'custom-page' as const, origin: `page:${p.id}`, label: tr('自定义页面：{0}', { 0: sanitizeText(p.definition.title, 40) }) };
  try {
    const r = await runTool(action.tool, args, source, new Set([action.tool]));
    await audit('custom-page', 'pageAction', `${p.id.slice(0, 8)} ${action.tool}`);
    return { planId: r.planId };
  } catch (e) {
    if (e instanceof ToolError) throw new Error(e.message);
    throw e;
  }
}
