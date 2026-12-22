import { RepairError } from './errors.js';

export interface RepairOptions {
  /**
   * What to do when the input ends before the JSON value is complete
   * (e.g. the model hit `max_tokens`).
   * - `"close"` (default): keep what was received and close open strings, arrays and objects.
   * - `"error"`: throw a `RepairError`.
   */
  truncated?: 'close' | 'error';
  /** Maximum nesting depth before giving up. Default 512. */
  maxDepth?: number;
}

export interface RepairResult {
  /** The recovered value. */
  value: unknown;
  /** The recovered value as a valid JSON string. */
  json: string;
  /** True if the input was not already valid JSON (fences, prose, syntax fixes...). */
  repaired: boolean;
  /** True if the input ended before the value was complete. */
  truncated: boolean;
}

/**
 * Repairs broken JSON produced by an LLM and returns a valid JSON string.
 *
 * Handles markdown fences, leading/trailing prose, single quotes, unquoted keys,
 * trailing/missing commas, comments, Python literals, smart quotes, unescaped
 * newlines/quotes inside strings and truncated output.
 *
 * @throws {RepairError} if no JSON value can be found.
 */
export function repair(text: string, options?: RepairOptions): string {
  return repairDetailed(text, options).json;
}

/** Like `repair()`, but returns the parsed value and what happened. */
export function repairDetailed(text: string, options: RepairOptions = {}): RepairResult {
  if (typeof text !== 'string') {
    throw new TypeError(`repair() expects a string, received ${text === null ? 'null' : typeof text}`);
  }
  const trimmed = text.trim();
  if (trimmed === '') throw new RepairError('Input is empty');

  // Fast path: already valid JSON.
  const direct = tryStrict(trimmed);
  if (direct.ok) return { value: direct.value, json: trimmed, repaired: false, truncated: false };

  const body = stripFences(trimmed);
  if (body !== trimmed) {
    const fenced = tryStrict(body);
    if (fenced.ok) return done(fenced.value, false);
  }

  // Look for a strictly valid top-level JSON object/array embedded in prose.
  // Candidates nested inside an earlier (broken) candidate are ignored, so we never
  // return an inner fragment of a broken or truncated document.
  const starts = findStarts(body, 32);
  let coveredUntil = -1;
  let best = -1;
  let bestLen = -1;
  for (const start of starts) {
    if (start <= coveredUntil) continue;
    const end = findBalancedEnd(body, start);
    if (end !== -1) {
      const seg = tryStrict(body.slice(start, end + 1));
      if (seg.ok) return done(seg.value, false);
    }
    const stop = end === -1 ? body.length : end;
    coveredUntil = stop;
    if (stop - start > bestLen) {
      best = start;
      bestLen = stop - start;
    }
  }

  // Lenient parse, starting at the largest top-level candidate.
  let from = 0;
  if (best !== -1) {
    from = best;
  } else if (!looksLikePrimitive(body)) {
    throw new RepairError('No JSON value found in input');
  }

  const parser = new LenientParser(body, from, options.maxDepth ?? 512);
  const value = parser.parseValue();
  if (value === undefined) throw new RepairError('No JSON value found in input');
  if (parser.truncated && options.truncated === 'error') {
    throw new RepairError('Input ends before the JSON value is complete (truncated output)');
  }
  return done(value, parser.truncated);
}

function done(value: unknown, truncated: boolean): RepairResult {
  return { value, json: JSON.stringify(value), repaired: true, truncated };
}

function tryStrict(s: string): { ok: true; value: unknown } | { ok: false } {
  const c = s[0];
  // Avoid exceptions for obvious non-JSON (cheap check).
  if (c !== '{' && c !== '[' && c !== '"' && c !== '-' && !(c! >= '0' && c! <= '9') && c !== 't' && c !== 'f' && c !== 'n') {
    return { ok: false };
  }
  try {
    return { ok: true, value: JSON.parse(s) };
  } catch {
    return { ok: false };
  }
}

const FENCE = /```[\w+-]*[ \t]*\r?\n?([\s\S]*?)(?:```|$)/g;

/** Returns the content of the first markdown code fence that looks like JSON. */
export function stripFences(s: string): string {
  if (!s.includes('```')) return s;
  let firstNonEmpty: string | undefined;
  for (const m of s.matchAll(FENCE)) {
    const inner = m[1]!.trim();
    if (inner === '') continue;
    if (/[[{]/.test(inner)) return inner;
    firstNonEmpty ??= inner;
  }
  return firstNonEmpty ?? s;
}

function findStarts(s: string, limit: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length && out.length < limit; i++) {
    const c = s[i];
    if (c === '{' || c === '[') out.push(i);
  }
  return out;
}

function findBalancedEnd(s: string, start: number): number {
  let depth = 0;
  let inStr = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function looksLikePrimitive(s: string): boolean {
  return /^(?:["'\u201C\u2018]|[-+.]?\d|(?:true|false|null|True|False|None)\b)/.test(s);
}

const QUOTE_CLOSERS: Record<string, string> = {
  '"': '"',
  "'": "'",
  '`': '`',
  '\u201C': '\u201D"',
  '\u2018': "\u2019'",
};

const WORDS: Record<string, unknown> = {
  true: true,
  True: true,
  TRUE: true,
  false: false,
  False: false,
  FALSE: false,
  null: null,
  Null: null,
  NULL: null,
  None: null,
  nil: null,
  undefined: null,
  NaN: null,
  Infinity: null,
  '+Infinity': null,
  '-Infinity': null,
};

function isWs(c: string | undefined): boolean {
  return c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\uFEFF' || c === '\u00A0';
}

function setOwn(obj: Record<string, unknown>, key: string, value: unknown): void {
  // defineProperty avoids prototype pollution through a "__proto__" key.
  Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
}

class LenientParser {
  truncated = false;
  private i: number;
  private depth = 0;

  constructor(
    private readonly s: string,
    start: number,
    private readonly maxDepth: number,
  ) {
    this.i = start;
  }

  private eof(): boolean {
    return this.i >= this.s.length;
  }

  private skipWs(): void {
    const s = this.s;
    while (this.i < s.length) {
      const c = s[this.i];
      if (isWs(c)) {
        this.i++;
      } else if (c === '#' || (c === '/' && s[this.i + 1] === '/')) {
        const nl = s.indexOf('\n', this.i);
        this.i = nl === -1 ? s.length : nl + 1;
      } else if (c === '/' && s[this.i + 1] === '*') {
        const end = s.indexOf('*/', this.i + 2);
        this.i = end === -1 ? s.length : end + 2;
      } else {
        break;
      }
    }
  }

  private enter(): void {
    if (++this.depth > this.maxDepth) throw new RepairError(`Nesting deeper than ${this.maxDepth} levels`);
  }

  /** Returns `undefined` only when the input ended before any value started. */
  parseValue(): unknown {
    this.skipWs();
    if (this.eof()) {
      this.truncated = true;
      return undefined;
    }
    const c = this.s[this.i]!;
    if (c === '{') return this.parseObject();
    if (c === '[') return this.parseArray();
    if (c in QUOTE_CLOSERS) return this.parseString();
    if (c === '-' || c === '+' || c === '.' || (c >= '0' && c <= '9')) return this.parseNumber();
    return this.parseWord();
  }

  private parseObject(): Record<string, unknown> {
    this.enter();
    this.i++; // {
    const obj: Record<string, unknown> = {};
    for (;;) {
      this.skipWs();
      if (this.eof()) {
        this.truncated = true;
        break;
      }
      const c = this.s[this.i];
      if (c === '}') {
        this.i++;
        break;
      }
      if (c === ']') break; // mismatched closer: let the parent handle it
      if (c === ',') {
        this.i++;
        continue;
      }
      const key = this.parseKey();
      if (key === null) continue;
      this.skipWs();
      if (this.eof()) {
        this.truncated = true;
        break;
      }
      if (this.s[this.i] === ':' || this.s[this.i] === '=') this.i++;
      this.skipWs();
      if (this.eof()) {
        this.truncated = true;
        break;
      }
      const n = this.s[this.i];
      if (n === ',' || n === '}') {
        setOwn(obj, key, null); // `{"a": }` -> null
        continue;
      }
      const value = this.parseValue();
      if (value === undefined) break;
      setOwn(obj, key, value);
    }
    this.depth--;
    return obj;
  }

  private parseKey(): string | null {
    const c = this.s[this.i]!;
    if (c in QUOTE_CLOSERS) return this.parseString(true);
    const start = this.i;
    while (!this.eof()) {
      const ch = this.s[this.i];
      if (ch === ':' || ch === '=' || ch === ',' || ch === '}' || ch === ']' || ch === '{' || ch === '[' || isWs(ch)) break;
      this.i++;
    }
    if (this.i === start) {
      this.i++; // skip a garbage character so we always make progress
      return null;
    }
    return this.s.slice(start, this.i);
  }

  private parseArray(): unknown[] {
    this.enter();
    this.i++; // [
    const arr: unknown[] = [];
    for (;;) {
      this.skipWs();
      if (this.eof()) {
        this.truncated = true;
        break;
      }
      const c = this.s[this.i];
      if (c === ']') {
        this.i++;
        break;
      }
      if (c === '}') break; // mismatched closer: let the parent handle it
      if (c === ',') {
        this.i++;
        continue;
      }
      const value = this.parseValue();
      if (value === undefined) break;
      arr.push(value);
    }
    this.depth--;
    return arr;
  }

  /** In key position the first closing quote always ends the string. */
  private parseString(isKey = false): string {
    const s = this.s;
    const closers = QUOTE_CLOSERS[s[this.i++]!]!;
    let out = '';
    while (this.i < s.length) {
      const ch = s[this.i]!;
      if (ch === '\\') {
        const nx = s[this.i + 1];
        if (nx === undefined) {
          this.i++;
          break;
        }
        this.i += 2;
        switch (nx) {
          case 'n': out += '\n'; break;
          case 't': out += '\t'; break;
          case 'r': out += '\r'; break;
          case 'b': out += '\b'; break;
          case 'f': out += '\f'; break;
          case 'u': {
            const hex = s.slice(this.i, this.i + 4);
            if (/^[0-9a-fA-F]{4}$/.test(hex)) {
              out += String.fromCharCode(parseInt(hex, 16));
              this.i += 4;
            } else if (this.i + 4 > s.length) {
              this.i = s.length; // truncated escape: drop it
            } else {
              out += 'u';
            }
            break;
          }
          default:
            out += nx; // \" \\ \/ \' and unknown escapes
        }
        continue;
      }
      if (closers.includes(ch)) {
        if (isKey || this.looksLikeStringEnd(this.i + 1)) {
          this.i++;
          return out;
        }
        out += ch; // unescaped quote inside the string
        this.i++;
        continue;
      }
      out += ch;
      this.i++;
    }
    this.truncated = true;
    return out;
  }

  /** Decides whether a quote at position j-1 really closes the string. */
  private looksLikeStringEnd(j: number): boolean {
    const s = this.s;
    while (j < s.length && (s[j] === ' ' || s[j] === '\t')) j++;
    if (j >= s.length) return true;
    const c = s[j]!;
    if (c === ',' || c === '}' || c === ']' || c === ':' || c === '\n' || c === '\r' || c === '/') return true;
    // `"a" "b": 1` -> missing comma before the next key
    if (c in QUOTE_CLOSERS) {
      const close = s.indexOf(c === '\u201C' ? '\u201D' : c, j + 1);
      if (close !== -1) {
        let k = close + 1;
        while (k < s.length && isWs(s[k])) k++;
        if (s[k] === ':') return true;
      }
    }
    return false;
  }

  private parseNumber(): unknown {
    const s = this.s;
    const start = this.i;
    while (this.i < s.length && /[0-9eE+\-.]/.test(s[this.i]!)) this.i++;
    if (this.i < s.length && /[A-Za-z_]/.test(s[this.i]!)) {
      this.i = start; // e.g. `-Infinity`, `1st`, `3abc`
      return this.parseWord();
    }
    const raw = s.slice(start, this.i);
    let t = raw.startsWith('+') ? raw.slice(1) : raw;
    if (t.startsWith('.')) t = '0' + t;
    else if (t.startsWith('-.')) t = '-0' + t.slice(1);
    while (t !== '' && !/\d$/.test(t)) t = t.slice(0, -1); // `12.`, `1e`, `5-`
    if (t === '' || t === '-') return raw === '' ? null : raw;
    const n = Number(t);
    if (Number.isNaN(n)) return raw; // e.g. an unquoted date `2024-01-01`
    if (!Number.isFinite(n)) return null;
    return n;
  }

  private parseWord(): unknown {
    const s = this.s;
    const start = this.i;
    while (this.i < s.length) {
      const ch = s[this.i];
      if (ch === ',' || ch === '}' || ch === ']' || ch === '\n' || ch === '\r') break;
      this.i++;
    }
    if (this.i === start) {
      this.i++; // stray delimiter in value position
      return null;
    }
    const raw = s.slice(start, this.i).trim();
    if (Object.prototype.hasOwnProperty.call(WORDS, raw)) return WORDS[raw];
    if (this.i >= s.length && raw !== '') {
      // Truncated literal at the very end: `tr`, `fals`, `nu`
      for (const lit of ['true', 'false', 'null'] as const) {
        if (lit.startsWith(raw)) {
          this.truncated = true;
          return lit === 'true' ? true : lit === 'false' ? false : null;
        }
      }
    }
    return raw;
  }
}
