// 极简 JSON Schema 子集校验器（工具调用与页面 DSL 共用）。
// 只支持本项目 Schema 用到的关键字：type、properties、required、additionalProperties:false、enum、const、
// pattern、minLength、maxLength、minimum、maximum、items、minItems、maxItems、oneOf（按 discriminator 字段区分）。
// 不认识的关键字一律视为 Schema 错误（失败即拒绝，不做“尽力猜测”）。

export type Schema = {
  type?: 'object' | 'string' | 'integer' | 'number' | 'boolean' | 'array';
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: false;
  enum?: readonly (string | number)[];
  const?: string | number | boolean;
  pattern?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  items?: Schema;
  minItems?: number;
  maxItems?: number;
  oneOf?: Schema[];
  description?: string;
  $ref?: string;
};

const KNOWN = new Set(['type', 'properties', 'required', 'additionalProperties', 'enum', 'const', 'pattern', 'minLength', 'maxLength', 'minimum', 'maximum', 'items', 'minItems', 'maxItems', 'oneOf', 'description', '$ref']);

export interface ValidationError {
  path: string;
  message: string;
}

export function validate(schema: Schema, value: unknown, defs: Record<string, Schema> = {}, path = '$', depth = 0): ValidationError | null {
  if (depth > 24) return { path, message: 'too deep' };
  for (const k of Object.keys(schema)) if (!KNOWN.has(k)) return { path, message: `schema keyword ${k} unsupported` };
  if (schema.$ref) {
    const name = schema.$ref.replace('#/$defs/', '');
    const s = defs[name];
    if (!s) return { path, message: `unknown ref ${schema.$ref}` };
    return validate(s, value, defs, path, depth + 1);
  }
  if (schema.oneOf) {
    const matches = schema.oneOf.filter((s) => validate(s, value, defs, path, depth + 1) === null);
    if (matches.length === 1) return null;
    if (matches.length > 1) return { path, message: 'ambiguous' };
    // 按 type 字段区分的变体：报告对应变体的具体错误，便于模型据此改正
    const t = typeof value === 'object' && value !== null ? (value as Record<string, unknown>).type : undefined;
    const tagged = schema.oneOf.filter((s) => s.properties?.type?.const !== undefined);
    if (tagged.length > 0 && typeof t === 'string') {
      const v = tagged.find((s) => s.properties!.type!.const === t);
      if (!v) return { path: `${path}.type`, message: `unknown type "${t}", allowed: ${tagged.map((s) => s.properties!.type!.const).join(', ')}` };
      return validate(v, value, defs, path, depth + 1);
    }
    return { path, message: 'no variant matched' };
  }
  if (schema.const !== undefined && value !== schema.const) return { path, message: 'const mismatch' };
  if (schema.enum && !schema.enum.includes(value as string)) return { path, message: 'not in enum' };
  switch (schema.type) {
    case 'string':
      if (typeof value !== 'string') return { path, message: 'expected string' };
      if (schema.minLength !== undefined && value.length < schema.minLength) return { path, message: 'too short' };
      if (schema.maxLength !== undefined && value.length > schema.maxLength) return { path, message: 'too long' };
      if (schema.pattern && !new RegExp(schema.pattern).test(value)) return { path, message: 'pattern mismatch' };
      return null;
    case 'integer':
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) return { path, message: 'expected number' };
      if (schema.type === 'integer' && !Number.isInteger(value)) return { path, message: 'expected integer' };
      if (schema.minimum !== undefined && value < schema.minimum) return { path, message: 'below minimum' };
      if (schema.maximum !== undefined && value > schema.maximum) return { path, message: 'above maximum' };
      return null;
    case 'boolean':
      return typeof value === 'boolean' ? null : { path, message: 'expected boolean' };
    case 'array': {
      if (!Array.isArray(value)) return { path, message: 'expected array' };
      if (schema.minItems !== undefined && value.length < schema.minItems) return { path, message: 'too few items' };
      if (schema.maxItems !== undefined && value.length > schema.maxItems) return { path, message: 'too many items' };
      if (schema.items) {
        for (let i = 0; i < value.length; i++) {
          const e = validate(schema.items, value[i], defs, `${path}[${i}]`, depth + 1);
          if (e) return e;
        }
      }
      return null;
    }
    case 'object': {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return { path, message: 'expected object' };
      const o = value as Record<string, unknown>;
      for (const r of schema.required ?? []) if (!(r in o)) return { path: `${path}.${r}`, message: 'required' };
      for (const [k, v] of Object.entries(o)) {
        const ps = schema.properties?.[k];
        if (!ps) {
          if (schema.additionalProperties === false) return { path: `${path}.${k}`, message: 'unknown property' };
          continue;
        }
        const e = validate(ps, v, defs, `${path}.${k}`, depth + 1);
        if (e) return e;
      }
      return null;
    }
    case undefined:
      return null;
  }
}
