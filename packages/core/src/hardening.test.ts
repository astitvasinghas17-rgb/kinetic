import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  absoluteTime,
  animateAt,
  compileScene,
  KineticError,
  loop,
  parseScene,
  stagger,
} from "./index.js";
import type { TimelineStatement } from "./index.js";

const errorCases = [
  ["empty input", "", false],
  ["wrong scene keyword", "stage demo 10x10 {}", false],
  ["missing scene name", "scene 10x10 {}", false],
  ["missing width", "scene demo x10 {}", false],
  ["missing dimension separator", "scene demo 10 10 {}", false],
  ["zero scene width", "scene demo 0x10 { timeline main {} }", false],
  [
    "duplicate scene object",
    "scene demo 10x10 { shape card = rect(w: 1) shape card = rect(w: 2) timeline main {} }",
    false,
  ],
  ["duplicate timeline", "scene demo 10x10 { timeline main {} timeline main {} }", false],
  ["missing opening scene brace", "scene demo 10x10 timeline main {}", false],
  ["missing scene closing brace", "scene demo 10x10 { timeline main {}", false],
  ["missing timeline closing brace", "scene demo 10x10 { timeline main {", false],
  [
    "missing group closing brace",
    "scene demo 10x10 { timeline main { group enter { 0s card : x 0 -> 1 over 1s } }",
    false,
  ],
  [
    "unsupported shape kind",
    "scene demo 10x10 { shape card = circle(w: 1) timeline main {} }",
    false,
  ],
  [
    "unterminated text string",
    'scene demo 10x10 { text title = "hello (size: 12) timeline main {} }',
    false,
  ],
  [
    "invalid hex color",
    "scene demo 10x10 { shape card = rect(fill: #12) timeline main {} }",
    false,
  ],
  [
    "unknown rectangle property",
    "scene demo 10x10 { shape card = rect(w: 1, mystery: 2) timeline main {} }",
    false,
  ],
  [
    "unknown text property",
    'scene demo 10x10 { text title = "hi" (fontz: 10) timeline main {} }',
    false,
  ],
  [
    "duplicate rectangle property",
    "scene demo 10x10 { shape card = rect(w: 1, w: 2) timeline main {} }",
    false,
  ],
  [
    "missing object argument separator",
    "scene demo 10x10 { shape card = rect(w: 1 h: 2) timeline main {} }",
    false,
  ],
  ["missing timeline declaration", "scene demo 10x10 {}", false],
  [
    "unsupported animated property",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { 0s card : color 0 -> 1 over 1s } }",
    false,
  ],
  [
    "missing animation arrow",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { 0s card : x 0 1 over 1s } }",
    false,
  ],
  [
    "missing animation duration",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { 0s card : x 0 -> 1 } }",
    false,
  ],
  [
    "missing seconds suffix",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { 0s card : x 0 -> 1 over 1 } }",
    false,
  ],
  [
    "negative duration",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { 0s card : x 0 -> 1 over -1s } }",
    false,
  ],
  [
    "duplicate animated property",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { 0s card : x 0 -> 1, x 1 -> 2 over 1s } }",
    false,
  ],
  [
    "unknown easing",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { 0s card : x 0 -> 1 over 1s ease(fast) } }",
    false,
  ],
  [
    "missing spring damping",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { 0s card : x 0 -> 1 over 1s ease(spring(stiffness: 10)) } }",
    false,
  ],
  [
    "unknown spring parameter",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { 0s card : x 0 -> 1 over 1s ease(spring(stiffness: 10, damping: 2, mass: 1)) } }",
    false,
  ],
  [
    "duplicate spring parameter",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { 0s card : x 0 -> 1 over 1s ease(spring(stiffness: 10, stiffness: 20, damping: 2)) } }",
    false,
  ],
  [
    "nonpositive spring stiffness",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { 0s card : x 0 -> 1 over 1s ease(spring(stiffness: 0, damping: 10)) } }",
    false,
  ],
  [
    "unknown object time boundary",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { at(card.middle) card : x 0 -> 1 over 1s } }",
    false,
  ],
  [
    "duplicate label",
    "scene demo 10x10 { timeline main { label intro = 0s label intro = 1s } }",
    true,
  ],
  [
    "unresolved label",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { missing card : x 0 -> 1 over 1s } }",
    true,
  ],
  [
    "unknown animation object",
    "scene demo 10x10 { timeline main { 0s missing : x 0 -> 1 over 1s } }",
    true,
  ],
  [
    "unknown object time reference",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { at(missing.end) card : x 0 -> 1 over 1s } }",
    true,
  ],
  [
    "self dependency cycle",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { at(card.end) card : x 0 -> 1 over 1s } }",
    true,
  ],
  [
    "invalid loop count",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { loop(0) { 0s card : x 0 -> 1 over 1s } } }",
    false,
  ],
  [
    "unknown loop option",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { loop(2, forever) { 0s card : x 0 -> 1 over 1s } } }",
    false,
  ],
  ["empty loop", "scene demo 10x10 { timeline main { loop(2) {} } }", true],
  [
    "zero-duration loop",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { loop(2) { 0s card : x 0 -> 1 over 0s } } }",
    true,
  ],
  [
    "relative loop reference",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { loop(2) { at(card.end) card : x 0 -> 1 over 1s } } }",
    true,
  ],
  [
    "label inside loop",
    "scene demo 10x10 { timeline main { loop(2) { label inside = 0s } } }",
    true,
  ],
  [
    "malformed stagger list",
    "scene demo 10x10 { timeline main { stagger([], each: 0.1s) {} } }",
    false,
  ],
  [
    "negative stagger interval",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { stagger([card], each: -0.1s) { 0s item : x 0 -> 1 over 1s } } }",
    false,
  ],
  [
    "missing stagger interval",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { stagger([card], each: 0.1) { 0s item : x 0 -> 1 over 1s } } }",
    false,
  ],
  [
    "duplicate stagger object",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { stagger([card, card], each: 0.1s) { 0s item : x 0 -> 1 over 1s } } }",
    true,
  ],
  [
    "unknown stagger object",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { stagger([missing], each: 0.1s) { 0s item : x 0 -> 1 over 1s } } }",
    true,
  ],
  [
    "item outside stagger",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { 0s item : x 0 -> 1 over 1s } }",
    true,
  ],
  [
    "empty stagger block",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { stagger([card], each: 0.1s) {} } }",
    true,
  ],
  [
    "label inside stagger",
    "scene demo 10x10 { timeline main { stagger([card], each: 0.1s) { label inside = 0s } } }",
    true,
  ],
  [
    "invalid fill endpoint type",
    "scene demo 10x10 { shape card = rect(w: 1) timeline main { 0s card : fill 0 -> 1 over 1s } }",
    true,
  ],
  [
    "invalid numeric endpoint type",
    'scene demo 10x10 { shape card = rect(w: 1) timeline main { 0s card : x "left" -> 1 over 1s } }',
    true,
  ],
  [
    "nonfinite numeric literal",
    `scene demo 10x10 { shape card = rect(w: 1) timeline main { 0s card : x ${"9".repeat(400)} -> 1 over 1s } }`,
    false,
  ],
  ["trailing string escape", 'scene demo 10x10 { text title = "hello' + "\\", false],
] as const;

function captureError(source: string, compile: boolean): Readonly<Record<string, unknown>> {
  try {
    if (compile) compileScene(source);
    else parseScene(source);
  } catch (error) {
    if (!(error instanceof KineticError)) throw error;
    return {
      message: error.message,
      line: error.location.line,
      column: error.location.column,
      suggestion: error.suggestion,
    };
  }
  throw new Error("Expected invalid scene input to produce a KineticError.");
}

function captureThrown(action: () => unknown): Readonly<Record<string, unknown>> {
  try {
    action();
  } catch (error) {
    if (!(error instanceof KineticError)) throw error;
    return {
      message: error.message,
      line: error.location.line,
      column: error.location.column,
      suggestion: error.suggestion,
    };
  }
  throw new Error("Expected invalid scene input to produce a KineticError.");
}

describe("located error snapshots", () => {
  it.each(errorCases)("%s", (_name, source, compile) => {
    expect(captureError(source, compile)).toMatchSnapshot();
  });
});

const validDefinition = parseScene(`scene snapshot 10x10 {
  shape card = rect(w: 1, h: 1)
  timeline main { 0s card : x 0 -> 1 over 1s }
}`);
const validAnimation = animateAt(absoluteTime(0), "card", { x: [0, 1] }, 1);
const replaceStatements = (...statements: TimelineStatement[]) => ({
  ...validDefinition,
  timelines: [{ ...validDefinition.timelines[0]!, statements }],
});

const compilerErrorCases = [
  ["invalid builder scene dimensions", () => compileScene({ ...validDefinition, width: 0 })],
  ["missing builder timeline", () => compileScene({ ...validDefinition, timelines: [] })],
  [
    "duplicate builder object",
    () =>
      compileScene({
        ...validDefinition,
        objects: [...validDefinition.objects, validDefinition.objects[0]!],
      }),
  ],
  [
    "duplicate builder timeline",
    () =>
      compileScene({
        ...validDefinition,
        timelines: [...validDefinition.timelines, validDefinition.timelines[0]!],
      }),
  ],
  [
    "unknown builder object property",
    () =>
      compileScene({
        ...validDefinition,
        objects: [{ ...validDefinition.objects[0]!, properties: { mystery: 1 } }],
      }),
  ],
  [
    "invalid builder fill value",
    () =>
      compileScene({
        ...validDefinition,
        objects: [{ ...validDefinition.objects[0]!, properties: { fill: 1 } }],
      }),
  ],
  [
    "negative builder animation duration",
    () => compileScene(replaceStatements({ ...validAnimation, durationSeconds: -1 })),
  ],
  [
    "negative builder absolute start",
    () => compileScene(replaceStatements({ ...validAnimation, time: absoluteTime(-1) })),
  ],
  [
    "empty builder animation",
    () => compileScene(replaceStatements({ ...validAnimation, properties: [] })),
  ],
  [
    "duplicate builder animated property",
    () =>
      compileScene(
        replaceStatements({
          ...validAnimation,
          properties: [...validAnimation.properties, ...validAnimation.properties],
        }),
      ),
  ],
  [
    "unknown builder easing",
    () =>
      compileScene(
        replaceStatements({ ...validAnimation, easing: { type: "named", name: "unknown" } }),
      ),
  ],
  [
    "invalid builder spring values",
    () =>
      compileScene(
        replaceStatements({
          ...validAnimation,
          easing: { type: "spring", stiffness: 0, damping: 1 },
        }),
      ),
  ],
  ["invalid builder loop count", () => compileScene(replaceStatements(loop(0, [validAnimation])))],
  [
    "invalid builder stagger interval",
    () => compileScene(replaceStatements(stagger(["card"], Number.NaN, [validAnimation]))),
  ],
  [
    "empty builder stagger objects",
    () => compileScene(replaceStatements(stagger([], 0.1, [validAnimation]))),
  ],
  [
    "empty builder stagger statements",
    () => compileScene(replaceStatements(stagger(["card"], 0.1, []))),
  ],
  [
    "duplicate resolved nested stagger object",
    () =>
      compileScene(
        replaceStatements(
          stagger(["card"], 0.1, [
            stagger(["item", "card"], 0.1, [animateAt(absoluteTime(0), "item", { x: [0, 1] }, 1)]),
          ]),
        ),
      ),
  ],
  [
    "invalid builder object time offset",
    () =>
      compileScene(
        replaceStatements({
          ...validAnimation,
          time: {
            type: "object-boundary",
            objectId: "card",
            boundary: "end",
            offsetSeconds: Number.NaN,
          },
        }),
      ),
  ],
  [
    "invalid builder stagger offset",
    () => compileScene(replaceStatements({ ...validAnimation, staggerOffsetSeconds: -1 })),
  ],
] as const;

describe("typed input error snapshots", () => {
  it.each(compilerErrorCases)("%s", (_name, run) => {
    expect(captureThrown(run)).toMatchSnapshot();
  });
});

describe("property-based parser and compiler hardening", () => {
  it("never crashes on arbitrary Unicode token streams", () => {
    fc.assert(
      fc.property(fc.fullUnicodeString({ maxLength: 180 }), (source) => {
        try {
          const scene = parseScene(source);
          expect(scene.timelines).toBeDefined();
        } catch (error) {
          expect(error).toBeInstanceOf(KineticError);
          const located = error as KineticError;
          expect(Number.isInteger(located.location.offset)).toBe(true);
          expect(located.location.offset).toBeGreaterThanOrEqual(0);
          expect(located.location.line).toBeGreaterThanOrEqual(1);
          expect(located.location.column).toBeGreaterThanOrEqual(1);
          expect(located.suggestion.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 1000 },
    );
  });

  it("always emits identical IR for repeated generated stagger scenes", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 10 }),
        (start, from, to, eachMillis) => {
          const source = `scene deterministic 100x100 {
            shape card = rect(w: 1, h: 1)
            shape title = rect(w: 1, h: 1)
            timeline main {
              label enter = ${start / 100}s
              stagger([card, title], each: ${eachMillis / 1000}s) {
                enter item : x ${from} -> ${to} over 0.5s ease(outCubic)
              }
            }
          }`;
          const first = compileScene(source);
          const second = compileScene(source);

          expect(JSON.stringify(first)).toBe(JSON.stringify(second));
        },
      ),
      { numRuns: 250 },
    );
  });

  it("parses and compiles deeply nested groups without losing their animation", () => {
    const groups = Array.from({ length: 120 }, (_value, index) => `group g${index} {`).join("");
    const closes = "}".repeat(120);
    const source = `scene deep 10x10 { shape card = rect(w: 1) timeline main { ${groups} 0s card : x 0 -> 1 over 1s ${closes} } }`;

    expect(compileScene(source).timelines[0]?.tracks).toHaveLength(1);
  });

  it("accepts Unicode scene, object, timeline, and label identifiers", () => {
    const ir = compileScene(`scene 動き 10x10 {
      shape 卡片 = rect(w: 1)
      timeline 主線 {
        label 開始 = 0s
        開始 卡片 : x 0 -> 1 over 1s
      }
    }`);

    expect(ir.name).toBe("動き");
    expect(ir.timelines[0]?.tracks[0]?.objectId).toBe("卡片");
    expect(ir.timelines[0]?.labels["開始"]).toBe(0);
  });

  it("accepts supplementary-plane Unicode identifiers", () => {
    const ir = compileScene(`scene 𐐀scene 10x10 {
      shape 𐐀card = rect(w: 1)
      timeline 𐐀timeline { 0s 𐐀card : x 0 -> 1 over 1s }
    }`);
    expect(ir.name).toBe("𐐀scene");
    expect(ir.timelines[0]?.tracks[0]?.objectId).toBe("𐐀card");
  });

  it("allows zero-duration non-loop transitions and rejects negative starts", () => {
    const zeroDuration = `scene zero 10x10 { shape card = rect(w: 1) timeline main {
      0s card : x 0 -> 1 over 0s
    } }`;
    const negativeStart = `scene negative 10x10 { shape card = rect(w: 1) timeline main {
      -1s card : x 0 -> 1 over 1s
    } }`;

    expect(compileScene(zeroDuration).durationSeconds).toBe(0);
    expect(() => parseScene(negativeStart)).toThrowError(KineticError);
  });
});
