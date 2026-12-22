import { describe, expect, it } from 'vitest';
import { repair, repairDetailed, RepairError } from '../src/index.js';

const cases: Array<[name: string, input: string, expected: unknown]> = [
  // already valid
  ['valid object', '{"a":1,"b":[true,null]}', { a: 1, b: [true, null] }],
  ['valid array', '[1, 2, 3]', [1, 2, 3]],
  ['valid string', '"hi"', 'hi'],
  ['valid number', '42', 42],
  ['whitespace around', '  \n {"a":1}\n ', { a: 1 }],

  // markdown fences
  ['json fence', '```json\n{"a":1}\n```', { a: 1 }],
  ['plain fence', '```\n[1,2]\n```', [1, 2]],
  ['fence with prose', 'Sure! Here it is:\n```json\n{"ok":true}\n```\nLet me know.', { ok: true }],
  ['unclosed fence', '```json\n{"a":1}', { a: 1 }],
  ['inline fence', '```{"a":1}```', { a: 1 }],
  ['second fence holds json', '```bash\nnpm i\n```\n```json\n{"x":2}\n```', { x: 2 }],
  ['fence + truncated', '```json\n{"a":[1,2', { a: [1, 2] }],

  // extra text
  ['prose before', 'The answer is {"a":1}', { a: 1 }],
  ['prose after', '{"a":1} I hope this helps!', { a: 1 }],
  ['prose both', 'Result:\n[1,2,3]\nDone.', [1, 2, 3]],
  ['brackets in prose', 'Note [important]: {"a":1}', { a: 1 }],
  ['two objects -> first', '{"a":1}\n{"b":2}', { a: 1 }],
  ['xml-ish wrapper', '<json>{"a":1}</json>', { a: 1 }],

  // quotes
  ['single quotes', "{'a': 'b'}", { a: 'b' }],
  ['unquoted keys', '{a: 1, b_c: 2, $d: 3}', { a: 1, b_c: 2, $d: 3 }],
  ['smart quotes', '{\u201Cname\u201D: \u201CAda\u201D}', { name: 'Ada' }],
  ['backtick string', '{"a": `x`}', { a: 'x' }],
  ['apostrophe in single-quoted', "{'msg': 'it's fine'}", { msg: "it's fine" }],
  ['unescaped inner quotes', '{"q": "He said "hi" to me"}', { q: 'He said "hi" to me' }],
  ['escaped single quote', "{'a': 'it\\'s'}", { a: "it's" }],
  ['unquoted string value', '{status: in progress}', { status: 'in progress' }],

  // commas
  ['trailing comma object', '{"a":1,}', { a: 1 }],
  ['trailing comma array', '[1,2,]', [1, 2]],
  ['double commas', '[1,,2]', [1, 2]],
  ['missing comma newline', '{\n"a": 1\n"b": 2\n}', { a: 1, b: 2 }],
  ['missing comma same line', '{"a": "x" "b": "y"}', { a: 'x', b: 'y' }],
  ['missing comma array', '[1 2 3]', [1, 2, 3]],
  ['missing comma between objects', '[{"a":1} {"a":2}]', [{ a: 1 }, { a: 2 }]],

  // comments
  ['hash comment', '{"a": 1, # note\n "b": 2}', { a: 1, b: 2 }],
  ['hash inside string during repair', '[# color\r\n"#fff", "# note"]', ['#fff', '# note']],
  ['hash comment at end', '[1, # unfinished', [1]],
  ['line comment', '{\n"a": 1, // note\n"b": 2\n}', { a: 1, b: 2 }],
  ['block comment', '{"a": /* x */ 1}', { a: 1 }],

  // literals
  ['python literals', '{"a": True, "b": False, "c": None}', { a: true, b: false, c: null }],
  ['NaN/Infinity -> null', '[NaN, Infinity, -Infinity]', [null, null, null]],
  ['undefined -> null', '{"a": undefined}', { a: null }],

  // numbers
  ['leading plus', '[+1]', [1]],
  ['leading dot', '[.5, -.5]', [0.5, -0.5]],
  ['trailing dot', '[1.]', [1]],
  ['exponent', '[1e3, 2E-2]', [1000, 0.02]],
  ['unquoted date stays string', '{"d": 2024-01-01}', { d: '2024-01-01' }],
  ['number with suffix', '{"n": 3px}', { n: '3px' }],

  // strings
  ['raw newline in string', '{"a": "line1\nline2"}', { a: 'line1\nline2' }],
  ['raw tab in string', '{"a": "x\ty"}', { a: 'x\ty' }],
  ['unicode escape', '{"a": "\\u00e7"}', { a: 'ç' }],
  ['escaped slash', '{"a": "a\\/b"}', { a: 'a/b' }],
  ['emoji', '{"e": "🎉"}', { e: '🎉' }],
  ['turkish chars', "{'şehir': 'İstanbul'}", { şehir: 'İstanbul' }],

  // structure
  ['missing value', '{"a": , "b": 1}', { a: null, b: 1 }],
  ['equals as colon', '{a = 1}', { a: 1 }],
  ['missing colon', '{"a" 1}', { a: 1 }],
  ['mismatched closer in object', '{"a": [1, 2}', { a: [1, 2] }],
  ['nested', '{a:{b:{c:[1,{d:2,}]}}}', { a: { b: { c: [1, { d: 2 }] } } }],
  ['empty object', '{}', {}],
  ['empty array', '[]', []],

  // truncation
  ['truncated string', '{"a": "hel', { a: 'hel' }],
  ['truncated after colon', '{"a": 1, "b":', { a: 1 }],
  ['truncated key', '{"a": 1, "b', { a: 1 }],
  ['truncated array', '[1, 2, 3', [1, 2, 3]],
  ['truncated nested', '{"items":[{"id":1},{"id":2,"name":"x', { items: [{ id: 1 }, { id: 2, name: 'x' }] }],
  ['truncated literal true', '{"ok": tr', { ok: true }],
  ['truncated literal false', '[fal', [false]],
  ['truncated literal null', '{"v": nu', { v: null }],
  ['truncated number', '{"n": 12.', { n: 12 }],
  ['truncated escape', '{"a": "x\\', { a: 'x' }],
  ['truncated unicode escape', '{"a": "x\\u00', { a: 'x' }],
  ['only open brace', '{', {}],
  ['truncated after comma', '[1,', [1]],

  // primitives
  ['bare true', 'true', true],
  ['python None', 'None', null],
  ['single-quoted primitive', "'hello'", 'hello'],
];

describe('repair()', () => {
  for (const [name, input, expected] of cases) {
    it(name, () => {
      const out = repair(input);
      expect(() => JSON.parse(out)).not.toThrow();
      expect(JSON.parse(out)).toEqual(expected);
    });
  }

  it('returns valid input unchanged', () => {
    expect(repair('{"color": "#fff"}')).toBe('{"color": "#fff"}');
    const input = '{"a": 1,   "b": 2}';
    expect(repair(input)).toBe(input);
  });

  it('throws RepairError on empty input', () => {
    expect(() => repair('   ')).toThrow(RepairError);
  });

  it('throws RepairError when there is no JSON at all', () => {
    expect(() => repair("Sorry, I can't help with that.")).toThrow(RepairError);
  });

  it('throws TypeError on non-string input', () => {
    // @ts-expect-error testing runtime guard
    expect(() => repair(42)).toThrow(TypeError);
  });

  it('does not allow prototype pollution', () => {
    const r = repairDetailed('{"__proto__": {"polluted": true}, a: 1,}');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(r.value)).toBe(Object.prototype);
    expect(JSON.parse(r.json)).toEqual(JSON.parse('{"__proto__": {"polluted": true}, "a": 1}'));
  });

  it('guards against excessive nesting', () => {
    expect(() => repair('['.repeat(10_000), { maxDepth: 100 })).toThrow(RepairError);
  });

  it('handles deep nesting within the limit', () => {
    expect(JSON.parse(repair('['.repeat(200)))).toBeInstanceOf(Array);
  });
});

describe('repairDetailed()', () => {
  it('reports untouched valid JSON', () => {
    expect(repairDetailed('{"a":1}')).toMatchObject({ repaired: false, truncated: false, value: { a: 1 } });
  });

  it('reports repairs', () => {
    expect(repairDetailed("{'a':1}")).toMatchObject({ repaired: true, truncated: false });
  });

  it('reports truncation', () => {
    expect(repairDetailed('[1, 2')).toMatchObject({ repaired: true, truncated: true, value: [1, 2] });
  });

  it('can refuse truncated output', () => {
    expect(() => repairDetailed('{"a": "x', { truncated: 'error' })).toThrow(/truncated/);
  });

  it('does not flag complete-but-messy output as truncated', () => {
    expect(repairDetailed('{a: 1,}').truncated).toBe(false);
  });
});

describe('robustness', () => {
  it('never hangs or throws unexpected errors on random input', () => {
    const alphabet = '{}[]",:\'abc123 \n\\tfn.-eE/*`\u201C\u201D';
    let seed = 12345;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    for (let n = 0; n < 3000; n++) {
      const len = Math.floor(rand() * 40);
      let str = '';
      for (let i = 0; i < len; i++) str += alphabet[Math.floor(rand() * alphabet.length)];
      try {
        const out = repair(str);
        JSON.parse(out); // output must always be valid JSON
      } catch (e) {
        expect(e).toBeInstanceOf(RepairError);
      }
    }
  });

  it('is fast on large input', () => {
    const big = JSON.stringify(Array.from({ length: 20_000 }, (_, i) => ({ id: i, name: `item ${i}`, tags: ['a', 'b'] })));
    const broken = big.slice(0, -5).replace(/"name"/g, 'name');
    const t = Date.now();
    const out = repairDetailed(broken);
    expect(Date.now() - t).toBeLessThan(2000);
    expect(out.truncated).toBe(true);
    expect((out.value as unknown[]).length).toBe(20_000);
  });
});
