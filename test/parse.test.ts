import { describe, expect, expectTypeOf, it } from 'vitest';
import { parse, parseAsync, safeParse, s, ParseError, type Infer, type StandardSchemaV1 } from '../src/index.js';

const User = s.object({
  name: s.string({ min: 1 }),
  age: s.integer({ min: 0 }),
  role: s.enum(['admin', 'user']),
  email: s.string().optional(),
  tags: s.array(s.string()).default([]),
  manager: s.string().nullable(),
});

describe('parse()', () => {
  it('repairs and validates', () => {
    const user = parse(
      '```json\n{name: "Ada", age: 36, role: "admin", manager: null, extra: 1,}\n```',
      User,
    );
    expect(user).toEqual({ name: 'Ada', age: 36, role: 'admin', tags: [], manager: null });
  });

  it('infers types', () => {
    const user = parse('{"a": 1}', s.object({ a: s.number() }).optional());
    expectTypeOf(user).toEqualTypeOf<{ a: number } | undefined>();
    type U = Infer<typeof User>;
    expectTypeOf<U>().toEqualTypeOf<{
      name: string;
      age: number;
      role: 'admin' | 'user';
      email?: string | undefined;
      tags: string[];
      manager: string | null;
    }>();
  });

  it('returns unknown without a schema', () => {
    const v = parse("{'a': 1}");
    expectTypeOf(v).toEqualTypeOf<unknown>();
    expect(v).toEqual({ a: 1 });
  });

  it('throws ParseError(stage=validate) with clear paths', () => {
    try {
      parse('{"name": "", "age": "x", "role": "root", "manager": null, "tags": ["a", 2]}', User);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ParseError);
      const err = e as ParseError;
      expect(err.stage).toBe('validate');
      expect(err.issues.map((i) => i.path)).toEqual([['name'], ['age'], ['role'], ['tags', 1]]);
      expect(err.message).toContain('$.age: expected number, received string');
      expect(err.message).toContain('$.tags[1]: expected string, received number');
      expect(err.message).toContain('expected one of "admin" | "user"');
      expect(err.toFeedback()).toContain('- $.role:');
    }
  });

  it('reports missing required fields', () => {
    const r = safeParse('{"age": 1, "role": "user", "manager": null}', User);
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0]).toEqual({ path: ['name'], message: 'required field is missing' });
  });

  it('throws ParseError(stage=repair) when there is no JSON', () => {
    try {
      parse('I am sorry, I cannot do that.', User);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ParseError);
      expect((e as ParseError).stage).toBe('repair');
      expect((e as ParseError).toFeedback()).toMatch(/did not contain valid JSON/);
    }
  });

  it('passes truncated option through', () => {
    expect(() => parse('{"a": [1, 2', undefined, { truncated: 'error' })).toThrow(ParseError);
  });
});

describe('coercion', () => {
  const Schema = s.object({
    n: s.number(),
    b: s.boolean(),
    e: s.enum(['low', 'high']),
    list: s.array(s.string()),
    str: s.string(),
  });
  const input = '{"n": "42", "b": "Yes", "e": " HIGH ", "list": "one", "str": 7}';

  it('is off by default', () => {
    expect(safeParse(input, Schema).success).toBe(false);
  });

  it('fixes common LLM type slips when enabled', () => {
    expect(parse(input, Schema, { coerce: true })).toEqual({ n: 42, b: true, e: 'high', list: ['one'], str: '7' });
  });

  it('prefers exact union matches before coercing', () => {
    const U = s.union([s.string(), s.number()]);
    expect(parse('"42"', U, { coerce: true })).toBe('42');
    expect(parse('42', U, { coerce: true })).toBe(42);
  });

  it('does not coerce garbage', () => {
    expect(safeParse('{"x": "abc"}', s.object({ x: s.number() }), { coerce: true }).success).toBe(false);
    expect(safeParse('{"x": "maybe"}', s.object({ x: s.boolean() }), { coerce: true }).success).toBe(false);
  });
});

describe('Standard Schema interop', () => {
  // A tiny hand-written Standard Schema, like zod / valibot / arktype expose.
  const evenNumber: StandardSchemaV1<unknown, number> = {
    '~standard': {
      version: 1,
      vendor: 'test',
      validate: (v) =>
        typeof v === 'number' && v % 2 === 0
          ? { value: v }
          : { issues: [{ message: 'must be even', path: [{ key: 'value' }] }] },
    },
  };

  it('accepts third-party schemas', () => {
    const n = parse('```\n4\n```', evenNumber);
    expectTypeOf(n).toEqualTypeOf<number>();
    expect(n).toBe(4);
  });

  it('maps third-party issues', () => {
    const r = safeParse('3', evenNumber);
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues).toEqual([{ path: ['value'], message: 'must be even' }]);
  });

  it('supports async schemas with parseAsync', async () => {
    const asyncSchema: StandardSchemaV1<unknown, string> = {
      '~standard': { version: 1, vendor: 'test', validate: async (v) => ({ value: String(v) }) },
    };
    await expect(parseAsync('{a:1}', asyncSchema)).resolves.toBe('[object Object]');
    expect(() => parse('1', asyncSchema)).toThrow(/parseAsync/);
  });

  it('exposes its own schemas as Standard Schemas', () => {
    const r = s.number()['~standard'].validate('x');
    expect(r).toEqual({ issues: [{ path: [], message: 'expected number, received string' }] });
  });
});
