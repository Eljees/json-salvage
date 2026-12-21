export type Path = ReadonlyArray<string | number>;

export interface Issue {
  /** Location of the problem, e.g. `["user", "tags", 2]`. Empty for the root value. */
  path: Path;
  /** Human-readable description of the problem. */
  message: string;
}

/** Formats a path as `$.user.tags[2]`. */
export function formatPath(path: Path): string {
  let out = '$';
  for (const seg of path) {
    if (typeof seg === 'number') out += `[${seg}]`;
    else if (/^[A-Za-z_$][\w$]*$/.test(seg)) out += `.${seg}`;
    else out += `[${JSON.stringify(seg)}]`;
  }
  return out;
}

export function formatIssues(issues: readonly Issue[]): string {
  return issues.map((i) => `${formatPath(i.path)}: ${i.message}`).join('\n');
}

/** Thrown when no JSON value can be recovered from the input. */
export class RepairError extends Error {
  override readonly name = 'RepairError';
  constructor(message: string) {
    super(message);
  }
}

/** Thrown by `parse()` when the input cannot be repaired or does not match the schema. */
export class ParseError extends Error {
  override readonly name = 'ParseError';
  /** `repair`: no JSON could be recovered. `validate`: JSON was recovered but failed the schema. */
  readonly stage: 'repair' | 'validate';
  readonly issues: readonly Issue[];
  /** The repaired (but invalid) value, when stage is `validate`. */
  readonly value: unknown;

  constructor(stage: 'repair' | 'validate', issues: readonly Issue[], value?: unknown) {
    const head =
      stage === 'repair'
        ? 'Could not recover JSON from model output'
        : `Model output does not match schema (${issues.length} issue${issues.length === 1 ? '' : 's'})`;
    super(`${head}:\n${formatIssues(issues)}`);
    this.stage = stage;
    this.issues = issues;
    this.value = value;
  }

  /**
   * A short message you can send back to the model to ask for a corrected answer.
   */
  toFeedback(): string {
    if (this.stage === 'repair') {
      return 'Your previous answer did not contain valid JSON. Reply with only the JSON value, no prose.';
    }
    return (
      'Your previous JSON answer was invalid. Fix these problems and reply with only the corrected JSON:\n' +
      this.issues.map((i) => `- ${formatPath(i.path)}: ${i.message}`).join('\n')
    );
  }
}
