// 声明式页面 DSL v0（架构 §10.4，ADR-009：首批组件精简）。
// 页面是数据不是代码：没有脚本、HTML、外部 URL 或样式表达式；动作只能产生意图。
import { DECIMAL, ADDRESS } from './ai-tools';
import { validate, type Schema } from './validate';

export const PAGE_SCHEMA_VERSION = '0.1';

/** 页面能用的数据源：全部只读。 */
export const PAGE_READ_TOOLS = ['getBalances', 'getHistory', 'listRecipients', 'listAccounts', 'listApprovals', 'getTransaction'] as const;

const text = (max: number): Schema => ({ type: 'string', maxLength: max });
const id: Schema = { type: 'string', pattern: '^[a-zA-Z][a-zA-Z0-9_]{0,31}$' };

/** 条件展示：只能看某个数据源是空、非空还是出错；没有表达式。 */
const when: Schema = {
  type: 'object',
  properties: { source: id, is: { type: 'string', enum: ['empty', 'notEmpty', 'error'] } },
  required: ['source', 'is'],
  additionalProperties: false,
};

const variant = (type: string, properties: Record<string, Schema>, required: string[]): Schema => ({
  type: 'object',
  properties: { type: { const: type }, ...properties, when },
  required: ['type', ...required],
  additionalProperties: false,
});

/** 基本组件（可以放进多列布局）。 */
const LEAVES: Schema[] = [
  variant('heading', { text: text(120) }, ['text']),
  variant('text', { text: text(2000) }, ['text']),
  variant('stat', { label: text(60), source: id, field: { type: 'string', enum: ['nativeBalance', 'tokenCount', 'historyCount', 'rowCount'] } }, ['label', 'source', 'field']),
  variant(
    'table',
    { source: id, columns: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'object', properties: { key: id, label: text(40) }, required: ['key', 'label'], additionalProperties: false } } },
    ['source', 'columns'],
  ),
  // 键值列表：把一条记录（例如一笔交易的详情）逐行列出
  variant(
    'kv',
    { source: id, rows: { type: 'array', minItems: 1, maxItems: 16, items: { type: 'object', properties: { key: id, label: text(40) }, required: ['key', 'label'], additionalProperties: false } } },
    ['source', 'rows'],
  ),
  variant('chart', { source: id, kind: { type: 'string', enum: ['bar'] }, labelKey: id, valueKey: id, title: text(60) }, ['source', 'kind', 'labelKey', 'valueKey']),
  variant(
    'form',
    {
      id, title: text(60),
      fields: {
        type: 'array', minItems: 1, maxItems: 6,
        items: {
          type: 'object',
          properties: { name: id, label: text(40), kind: { type: 'string', enum: ['text', 'amount', 'address', 'asset', 'account'] } },
          required: ['name', 'label', 'kind'],
          additionalProperties: false,
        },
      },
      submitLabel: text(30), action: id,
    },
    ['id', 'fields', 'submitLabel', 'action'],
  ),
  variant('button', { label: text(30), action: id }, ['label', 'action']),
];

export const PAGE_DEFS: Record<string, Schema> = {
  leaf: { oneOf: LEAVES },
  node: {
    oneOf: [
      ...LEAVES,
      // 多列布局：2 到 3 列，每列放基本组件；不能再嵌套多列
      variant('columns', { columns: { type: 'array', minItems: 2, maxItems: 3, items: { type: 'array', minItems: 1, maxItems: 8, items: { $ref: '#/$defs/leaf' } } } }, ['columns']),
    ],
  },
  value: {
    // 动作模板中的值：固定值，或引用表单字段 {"field": "name"}
    oneOf: [
      { type: 'string', maxLength: 120 },
      { type: 'integer', minimum: 0, maximum: 19 },
      { type: 'object', properties: { field: id }, required: ['field'], additionalProperties: false },
    ],
  },
};

export const PAGE_SCHEMA: Schema = {
  type: 'object',
  properties: {
    schemaVersion: { const: PAGE_SCHEMA_VERSION },
    title: text(60),
    layout: { type: 'array', minItems: 1, maxItems: 30, items: { $ref: '#/$defs/node' } },
    dataSources: {
      type: 'array', maxItems: 5,
      items: {
        type: 'object',
        properties: {
          id,
          tool: { type: 'string', enum: [...PAGE_READ_TOOLS] },
          params: { type: 'object', properties: { accountIndex: { type: 'integer', minimum: 0, maximum: 19 }, limit: { type: 'integer', minimum: 1, maximum: 20 }, id: { type: 'string', pattern: '^[0-9a-f-]{6,36}$' } }, additionalProperties: false },
        },
        required: ['id', 'tool'],
        additionalProperties: false,
      },
    },
    actions: {
      type: 'array', maxItems: 5,
      items: {
        type: 'object',
        properties: {
          id,
          tool: { type: 'string', enum: ['createTransferIntent', 'createRevokeApprovalIntent'] },
          template: {
            type: 'object',
            properties: { accountIndex: { $ref: '#/$defs/value' }, to: { $ref: '#/$defs/value' }, amount: { $ref: '#/$defs/value' }, asset: { $ref: '#/$defs/value' }, token: { $ref: '#/$defs/value' }, spender: { $ref: '#/$defs/value' } },
            additionalProperties: false,
          },
        },
        required: ['id', 'tool', 'template'],
        additionalProperties: false,
      },
    },
  },
  required: ['schemaVersion', 'title', 'layout'],
  additionalProperties: false,
};

export type PageWhen = { source: string; is: 'empty' | 'notEmpty' | 'error' };

export type PageLeaf = (
  | { type: 'heading'; text: string }
  | { type: 'text'; text: string }
  | { type: 'stat'; label: string; source: string; field: 'nativeBalance' | 'tokenCount' | 'historyCount' | 'rowCount' }
  | { type: 'table'; source: string; columns: { key: string; label: string }[] }
  | { type: 'kv'; source: string; rows: { key: string; label: string }[] }
  | { type: 'chart'; source: string; kind: 'bar'; labelKey: string; valueKey: string; title?: string }
  | { type: 'form'; id: string; title?: string; fields: { name: string; label: string; kind: 'text' | 'amount' | 'address' | 'asset' | 'account' }[]; submitLabel: string; action: string }
  | { type: 'button'; label: string; action: string }
) & { when?: PageWhen };

export type PageNode = PageLeaf | { type: 'columns'; columns: PageLeaf[][]; when?: PageWhen };

export type TemplateValue = string | number | { field: string };

export interface PageDefinition {
  schemaVersion: typeof PAGE_SCHEMA_VERSION;
  title: string;
  layout: PageNode[];
  dataSources?: { id: string; tool: (typeof PAGE_READ_TOOLS)[number]; params?: { accountIndex?: number; limit?: number; id?: string } }[];
  actions?: { id: string; tool: 'createTransferIntent' | 'createRevokeApprovalIntent'; template: Record<string, TemplateValue> }[];
}

export interface SavedPage {
  id: string;
  definition: PageDefinition;
  /** 定义的 SHA-256（规范 JSON），版本变化需重新授权 */
  digest: string;
  /** DelegationCapability（首版仅 each-operation，架构 §10.2） */
  capability: { accountIds: number[]; allowedOperations: string[]; approvalMode: 'each-operation'; expiresAt: number };
  savedAt: number;
}

/** 结构校验 + 引用一致性（数据源、动作、表单字段必须存在）。 */
export function validatePage(p: unknown): { ok: true; page: PageDefinition } | { ok: false; error: string } {
  const e = validate(PAGE_SCHEMA, p, PAGE_DEFS);
  if (e) return { ok: false, error: `${e.path}: ${e.message}` };
  const page = p as PageDefinition;
  const sources = new Set((page.dataSources ?? []).map((d) => d.id));
  const actions = new Map((page.actions ?? []).map((a) => [a.id, a]));
  if (sources.size !== (page.dataSources ?? []).length) return { ok: false, error: 'duplicate data source id' };
  if (actions.size !== (page.actions ?? []).length) return { ok: false, error: 'duplicate action id' };
  const leaves: PageLeaf[] = [];
  for (const n of page.layout) {
    if (n.when && !sources.has(n.when.source)) return { ok: false, error: `unknown source ${n.when.source}` };
    if (n.type === 'columns') leaves.push(...n.columns.flat());
    else leaves.push(n);
  }
  if (leaves.length > 40) return { ok: false, error: 'too many components' };
  for (const n of leaves) {
    if (n.when && !sources.has(n.when.source)) return { ok: false, error: `unknown source ${n.when.source}` };
    if ('source' in n && !sources.has(n.source)) return { ok: false, error: `unknown source ${n.source}` };
    if ('action' in n) {
      const a = actions.get(n.action);
      if (!a) return { ok: false, error: `unknown action ${n.action}` };
      const fields = new Set(n.type === 'form' ? n.fields.map((f) => f.name) : []);
      for (const v of Object.values(a.template)) {
        if (typeof v === 'object' && !fields.has(v.field)) return { ok: false, error: `action ${a.id} references missing field ${v.field}` };
      }
    }
  }
  return { ok: true, page };
}

/** 用表单值填充动作模板。字段值统一按字符串处理，再交给工具 Schema 校验。 */
export function fillTemplate(t: Record<string, TemplateValue>, values: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(t)) {
    if (typeof v === 'object') {
      const x = values[v.field];
      out[k] = k === 'accountIndex' ? Number(x) : typeof x === 'string' ? x.trim().slice(0, 120) : x;
    } else out[k] = v;
  }
  return out;
}

export { ADDRESS, DECIMAL };
