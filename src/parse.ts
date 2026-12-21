import { ParseError, RepairError, type Issue } from './errors.js';
import { repairDetailed, type RepairOptions } from './repair.js';
import { Schema, type StandardSchemaV1, type ValidateOptions } from './schema.js';

export interface ParseOptions extends RepairOptions, ValidateOptions {}

/** Any schema accepted by `parse()`: a json-salvage schema or any Standard Schema (zod, valibot, arktype...). */
export type AnySchema = Schema<unknown> | StandardSchemaV1;

export type InferSchema<S> =
  S extends Schema<infer T>
    ? T
    : S extends StandardSchemaV1<unknown, infer O>
      ? O
      : never;

export type SafeParseResult<T> =
  | { success: true; data: T; repaired: boolean; truncated: boolean }
  | { success: false; error: ParseError };

function repairStage(text: string, options: ParseOptions): ReturnType<typeof repairDetailed> {
  try {
    return repairDetailed(text, options);
  } catch (e) {
    if (e instanceof RepairError) throw new ParseError('repair', [{ path: [], message: e.message }]);
    throw e;
  }
}

function standardIssues(issues: ReadonlyArray<StandardSchemaV1.StandardIssue>): Issue[] {
  return issues.map((i) => ({
    message: i.message,
    path: (i.path ?? []).map((p) => {
      const k = typeof p === 'object' && p !== null ? p.key : p;
      return typeof k === 'number' ? k : String(k);
    }),
  }));
}

function validateSync(value: unknown, schema: AnySchema, options: ParseOptions): unknown {
  if (schema instanceof Schema) {
    const r = schema.safeValidate(value, options);
    if (!r.success) throw new ParseError('validate', r.issues, value);
    return r.data;
  }
  const r = schema['~standard'].validate(value);
  if (r instanceof Promise) {
    throw new TypeError('This schema validates asynchronously; use parseAsync() instead of parse().');
  }
  if (r.issues) throw new ParseError('validate', standardIssues(r.issues), value);
  return r.value;
}

/**
 * Repairs `text` and validates the result against `schema`.
 * Without a schema, returns the repaired value as `unknown`.
 *
 * @throws {ParseError} with `stage: "repair"` or `stage: "validate"` and a list of issues.
 */
export function parse(text: string, schema?: undefined, options?: ParseOptions): unknown;
export function parse<S extends AnySchema>(text: string, schema: S, options?: ParseOptions): InferSchema<S>;
export function parse(text: string, schema?: AnySchema, options: ParseOptions = {}): unknown {
  const { value } = repairStage(text, options);
  return schema ? validateSync(value, schema, options) : value;
}

/** Like `parse()`, but never throws a `ParseError`; returns a result object instead. */
export function safeParse<S extends AnySchema>(
  text: string,
  schema: S,
  options: ParseOptions = {},
): SafeParseResult<InferSchema<S>> {
  try {
    const r = repairStage(text, options);
    const data = validateSync(r.value, schema, options) as InferSchema<S>;
    return { success: true, data, repaired: r.repaired, truncated: r.truncated };
  } catch (e) {
    if (e instanceof ParseError) return { success: false, error: e };
    throw e;
  }
}

/** Like `parse()`, but supports Standard Schemas that validate asynchronously. */
export async function parseAsync<S extends AnySchema>(
  text: string,
  schema: S,
  options: ParseOptions = {},
): Promise<InferSchema<S>> {
  const { value } = repairStage(text, options);
  if (schema instanceof Schema) return validateSync(value, schema, options) as InferSchema<S>;
  const r = await schema['~standard'].validate(value);
  if (r.issues) throw new ParseError('validate', standardIssues(r.issues), value);
  return r.value as InferSchema<S>;
}
