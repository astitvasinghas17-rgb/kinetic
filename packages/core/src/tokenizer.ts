import { KineticError, type SourceLocation } from "./errors.js";

const IDENTIFIER_START = /[\p{ID_Start}_$]/u;
const IDENTIFIER_CONTINUE = /[\p{ID_Continue}$-]/u;

/** Kinds of lexical tokens used by the Kinetic scene grammar. */
export type TokenKind = "identifier" | "number" | "string" | "color" | "symbol" | "eof";

/** A token and its original source location. */
export interface Token {
  readonly kind: TokenKind;
  readonly value: string;
  readonly location: SourceLocation;
}

/** Convert Kinetic DSL source into located tokens. */
export function tokenize(source: string): readonly Token[] {
  const tokens: Token[] = [];
  let offset = 0;
  let line = 1;
  let column = 1;

  const location = (): SourceLocation => ({ offset, line, column });
  const peek = (): string => {
    const codePoint = source.codePointAt(offset);
    return codePoint === undefined ? "" : String.fromCodePoint(codePoint);
  };
  const advance = (): string => {
    const character = peek();
    offset += character.length;
    if (character === "\n") {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
    return character;
  };
  const fail = (message: string, at: SourceLocation, suggestion: string): never => {
    throw new KineticError(message, at, suggestion);
  };

  while (offset < source.length) {
    const character = peek();
    if (/\s/.test(character)) {
      advance();
      continue;
    }
    if (character === "/" && source[offset + 1] === "/") {
      while (offset < source.length && advance() !== "\n") {
        // Consume a line comment.
      }
      continue;
    }

    const start = location();
    if (IDENTIFIER_START.test(character)) {
      let value = "";
      while (IDENTIFIER_CONTINUE.test(peek())) value += advance();
      tokens.push({ kind: "identifier", value, location: start });
      continue;
    }
    if (/[0-9]/.test(character) || (character === "." && /[0-9]/.test(source[offset + 1] ?? ""))) {
      let value = "";
      while (/[0-9]/.test(source[offset] ?? "")) value += advance();
      if (source[offset] === ".") {
        value += advance();
        while (/[0-9]/.test(source[offset] ?? "")) value += advance();
      }
      const parsed = Number(value);
      if (!Number.isFinite(parsed))
        fail(`Invalid number "${value}"`, start, "Use a finite decimal number.");
      tokens.push({ kind: "number", value, location: start });
      if (source[offset] === "x" && /[0-9]/.test(source[offset + 1] ?? "")) {
        const separator = location();
        advance();
        tokens.push({ kind: "symbol", value: "x", location: separator });
      }
      continue;
    }
    if (character === '"' || character === "'") {
      const quote = advance();
      let value = "";
      while (offset < source.length && source[offset] !== quote) {
        const next = advance();
        if (next === "\\") {
          if (offset >= source.length) break;
          const escaped = advance();
          const escapes: Readonly<Record<string, string>> = {
            n: "\n",
            r: "\r",
            t: "\t",
            "\\": "\\",
            '"': '"',
            "'": "'",
          };
          value += escapes[escaped] ?? escaped;
        } else {
          value += next;
        }
      }
      if (source[offset] !== quote) {
        fail("Unterminated string literal", start, "Close the string with its opening quote.");
      }
      advance();
      tokens.push({ kind: "string", value, location: start });
      continue;
    }
    if (character === "#") {
      let value = advance();
      while (/[A-Fa-f0-9]/.test(source[offset] ?? "")) value += advance();
      if (![4, 5, 7, 9].includes(value.length)) {
        fail(`Invalid color literal "${value}"`, start, "Use #RGB, #RGBA, #RRGGBB, or #RRGGBBAA.");
      }
      tokens.push({ kind: "color", value, location: start });
      continue;
    }
    if (character === "-" && source[offset + 1] === ">") {
      advance();
      advance();
      tokens.push({ kind: "symbol", value: "->", location: start });
      continue;
    }
    if ("{}()[],:=.+-%".includes(character)) {
      tokens.push({ kind: "symbol", value: advance(), location: start });
      continue;
    }
    fail(
      `Unexpected character "${character}"`,
      start,
      "Remove it or replace it with a supported DSL symbol.",
    );
  }

  tokens.push({ kind: "eof", value: "", location: location() });
  return tokens;
}
