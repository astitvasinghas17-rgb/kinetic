/** A source position using one-based line and column numbers. */
export interface SourceLocation {
  readonly offset: number;
  readonly line: number;
  readonly column: number;
}

/** A syntax or compilation error with a source position and repair hint. */
export class KineticError extends Error {
  /** Source position associated with this error. */
  readonly location: SourceLocation;

  /** A concise suggestion for correcting the input. */
  readonly suggestion: string;

  /**
   * Create a located Kinetic error.
   * @param message The human-readable problem.
   * @param location The one-based source location.
   * @param suggestion A suggested repair.
   */
  constructor(message: string, location: SourceLocation, suggestion: string) {
    super(
      `${message} (line ${location.line}, column ${location.column}). Suggested fix: ${suggestion}`,
    );
    this.name = "KineticError";
    this.location = location;
    this.suggestion = suggestion;
  }
}
