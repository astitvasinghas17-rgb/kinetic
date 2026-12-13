import type {
  AnimatableProperty,
  EasingSpec,
  LabelStatement,
  ObjectDefinition,
  PropertyAnimation,
  SceneDefinition,
  StaggerStatement,
  TimeExpression,
  TimelineDefinition,
  TimelineStatement,
  Value,
} from "./ast.js";
import { ANIMATABLE_PROPERTIES, NAMED_EASINGS } from "./ast.js";
import { KineticError, type SourceLocation } from "./errors.js";
import { tokenize, type Token } from "./tokenizer.js";

const ANIMATABLE_PROPERTY_SET = new Set<string>(ANIMATABLE_PROPERTIES);
const EASINGS = new Set<string>(NAMED_EASINGS);
const SHAPE_PROPERTIES = new Set([
  "x",
  "y",
  "w",
  "h",
  "width",
  "height",
  "radius",
  "fill",
  "opacity",
  "scale",
  "rotate",
  "blur",
]);
const TEXT_PROPERTIES = new Set([
  "x",
  "y",
  "width",
  "height",
  "size",
  "fill",
  "opacity",
  "scale",
  "rotate",
  "blur",
]);
const IMAGE_PROPERTIES = new Set([
  "src",
  "x",
  "y",
  "w",
  "h",
  "width",
  "height",
  "radius",
  "fill",
  "opacity",
  "scale",
  "rotate",
  "blur",
]);

/** Parse a Kinetic DSL scene into a located, serializable syntax tree. */
export function parseScene(source: string): SceneDefinition {
  return new Parser(tokenize(source)).parseScene();
}

class Parser {
  private index = 0;

  constructor(private readonly tokens: readonly Token[]) {}

  parseScene(): SceneDefinition {
    this.expectIdentifier("scene");
    const name = this.expectKind("identifier", "scene name").value;
    const width = this.expectNumber("scene width");
    this.expectSymbol("x");
    const height = this.expectNumber("scene height");
    if (width <= 0 || height <= 0) {
      this.fail(
        this.current(),
        "Scene dimensions must be positive",
        "Use positive width and height values.",
      );
    }
    this.expectSymbol("{");

    const objects: ObjectDefinition[] = [];
    const timelines: TimelineDefinition[] = [];
    const names = new Set<string>();
    while (!this.isSymbol("}") && !this.isKind("eof")) {
      if (this.isIdentifier("shape") || this.isIdentifier("text") || this.isIdentifier("image")) {
        const object = this.parseObject();
        if (names.has(object.id)) {
          this.fail(
            object.location,
            `Duplicate scene object "${object.id}"`,
            "Give each scene object a unique name.",
          );
        }
        names.add(object.id);
        objects.push(object);
      } else if (this.isIdentifier("timeline")) {
        const timeline = this.parseTimeline();
        if (names.has(`timeline:${timeline.name}`)) {
          this.fail(
            timeline.location,
            `Duplicate timeline "${timeline.name}"`,
            "Give each timeline a unique name.",
          );
        }
        names.add(`timeline:${timeline.name}`);
        timelines.push(timeline);
      } else {
        this.fail(
          this.current(),
          `Expected a shape, text, image, or timeline declaration; found ${this.describe(this.current())}`,
          "Declare drawable objects and timelines inside the scene block.",
        );
      }
    }
    this.expectSymbol("}");
    this.expectKind("eof", "end of input");
    if (timelines.length === 0) {
      this.fail(
        this.current(),
        "A scene must contain at least one timeline",
        "Add a timeline block, for example timeline main { }.",
      );
    }
    return { name, width, height, objects, timelines };
  }

  private parseObject(): ObjectDefinition {
    const declaration = this.advance();
    const kind = declaration.value as "shape" | "text" | "image";
    const id = this.expectKind("identifier", "object name").value;
    this.expectSymbol("=");
    let shape: "rect" | undefined;
    let text: string | undefined;
    let properties: Record<string, Value>;
    let src: string | undefined;
    if (kind === "shape") {
      const shapeToken = this.expectKind("identifier", "shape type");
      if (shapeToken.value !== "rect") {
        this.fail(
          shapeToken,
          `Unsupported shape "${shapeToken.value}"`,
          "Use rect(...) in this version.",
        );
      }
      shape = "rect";
      properties = this.parseArguments(SHAPE_PROPERTIES);
    } else if (kind === "text") {
      text = this.expectKind("string", "text content").value;
      properties = this.parseArguments(TEXT_PROPERTIES);
    } else {
      const imageToken = this.expectKind("identifier", "image type");
      if (imageToken.value !== "image") {
        this.fail(
          imageToken,
          `Unsupported image declaration "${imageToken.value}"`,
          'Use image(src: "path", w: width, h: height).',
        );
      }
      properties = this.parseArguments(IMAGE_PROPERTIES);
      const source = properties.src;
      if (typeof source !== "string" || source.length === 0) {
        this.fail(
          declaration,
          "Image src must be a non-empty string",
          "Provide a quoted image URL or path in src.",
        );
      }
      if (
        typeof (properties.w ?? properties.width) !== "number" ||
        typeof (properties.h ?? properties.height) !== "number"
      ) {
        this.fail(
          declaration,
          "Image width and height are required",
          "Set positive w and h values in the image arguments.",
        );
      }
      src = source;
      delete properties.src;
    }
    return {
      id,
      kind,
      ...(shape === undefined ? {} : { shape }),
      ...(text === undefined ? {} : { text }),
      ...(src === undefined ? {} : { src }),
      properties,
      location: declaration.location,
    };
  }

  private parseArguments(allowedProperties: ReadonlySet<string>): Record<string, Value> {
    this.expectSymbol("(");
    const properties: Record<string, Value> = {};
    if (!this.isSymbol(")")) {
      do {
        const key = this.expectKind("identifier", "property name");
        if (!allowedProperties.has(key.value)) {
          this.fail(
            key,
            `Unknown object property "${key.value}"`,
            `Use one of: ${[...allowedProperties].join(", ")}.`,
          );
        }
        this.expectSymbol(":");
        if (Object.hasOwn(properties, key.value)) {
          this.fail(
            key,
            `Duplicate property "${key.value}"`,
            "Keep only one value for this property.",
          );
        }
        properties[key.value] = this.parseValue();
        if (!this.isSymbol(",")) break;
        this.advance();
      } while (!this.isSymbol(")"));
    }
    this.expectSymbol(")");
    return properties;
  }

  private parseValue(): Value {
    const token = this.current();
    if (this.isSymbol("-") || this.isSymbol("+")) {
      const sign = this.advance().value === "-" ? -1 : 1;
      const numeric = this.expectKind("number", "numeric value");
      return sign * Number(numeric.value);
    }
    if (token.kind === "number") {
      this.advance();
      return Number(token.value);
    }
    if (token.kind === "string" || token.kind === "color") {
      this.advance();
      return token.value;
    }
    if (token.kind === "identifier") {
      if (token.value === "rgb" || token.value === "rgba") {
        const functionName = this.advance().value;
        this.expectSymbol("(");
        const channels: string[] = [];
        let moreChannels = true;
        while (moreChannels) {
          const value = this.expectKind("number", "color channel");
          const isPercent = this.isSymbol("%");
          if (isPercent) this.advance();
          channels.push(`${value.value}${isPercent ? "%" : ""}`);
          moreChannels = this.isSymbol(",");
          if (moreChannels) this.advance();
        }
        this.expectSymbol(")");
        const expected = functionName === "rgb" ? 3 : 4;
        if (channels.length !== expected) {
          this.fail(
            token,
            `${functionName}() requires ${expected} numeric channels`,
            `Provide ${expected} comma-separated values.`,
          );
        }
        return `${functionName}(${channels.join(",")})`;
      }
      this.advance();
      return token.value;
    }
    this.fail(
      token,
      `Expected a number, string, or color; found ${this.describe(token)}`,
      "Provide a literal value.",
    );
  }

  private parseTimeline(): TimelineDefinition {
    const declaration = this.expectIdentifier("timeline");
    const name = this.expectKind("identifier", "timeline name").value;
    let durationSeconds: number | undefined;
    let colorSpace: "srgb" | "linear-srgb" | undefined;
    if (this.isSymbol("(")) {
      this.advance();
      do {
        const option = this.expectKind("identifier", "timeline option");
        this.expectSymbol(":");
        if (option.value === "duration") {
          if (durationSeconds !== undefined) {
            this.fail(
              option,
              'Duplicate timeline option "duration"',
              "Keep only one duration option.",
            );
          }
          durationSeconds = this.expectDuration();
          if (durationSeconds <= 0) {
            this.fail(
              this.current(),
              "Timeline duration must be positive",
              "Use a finite duration greater than zero.",
            );
          }
        } else if (option.value === "colorSpace") {
          if (colorSpace !== undefined) {
            this.fail(
              option,
              'Duplicate timeline option "colorSpace"',
              "Keep only one colorSpace option.",
            );
          }
          const value = this.expectKind("identifier", "color space").value;
          if (value !== "srgb" && value !== "linear-srgb") {
            this.fail(
              this.tokens[this.index - 1]!,
              `Unknown color space "${value}"`,
              "Use srgb or linear-srgb.",
            );
          }
          colorSpace = value;
        } else {
          this.fail(
            option,
            `Unknown timeline option "${option.value}"`,
            "Use duration or colorSpace.",
          );
        }
        if (!this.isSymbol(",")) break;
        this.advance();
      } while (!this.isSymbol(")"));
      this.expectSymbol(")");
    }
    this.expectSymbol("{");
    const statements = this.parseStatements();
    this.expectSymbol("}");
    return {
      name,
      statements,
      location: declaration.location,
      ...(durationSeconds === undefined ? {} : { durationSeconds }),
      ...(colorSpace === undefined ? {} : { colorSpace }),
    };
  }

  private parseStatements(): TimelineStatement[] {
    const statements: TimelineStatement[] = [];
    while (!this.isSymbol("}") && !this.isKind("eof")) {
      if (this.isIdentifier("label")) {
        statements.push(this.parseLabel());
      } else if (this.isIdentifier("group")) {
        statements.push(this.parseGroup());
      } else if (this.isIdentifier("loop")) {
        statements.push(this.parseLoop());
      } else if (this.isIdentifier("stagger")) {
        statements.push(this.parseStagger());
      } else {
        statements.push(this.parseAnimation());
      }
    }
    return statements;
  }

  private parseLabel(): LabelStatement {
    const keyword = this.expectIdentifier("label");
    const name = this.expectKind("identifier", "label name").value;
    this.expectSymbol("=");
    return { type: "label", name, time: this.parseTimeExpression(), location: keyword.location };
  }

  private parseGroup(): TimelineStatement {
    const keyword = this.expectIdentifier("group");
    const name = this.expectKind("identifier", "group name").value;
    this.expectSymbol("{");
    const statements = this.parseStatements();
    this.expectSymbol("}");
    return { type: "group", name, statements, location: keyword.location };
  }

  private parseLoop(): TimelineStatement {
    const keyword = this.expectIdentifier("loop");
    this.expectSymbol("(");
    let count: number | "infinite";
    if (this.isIdentifier("infinite")) {
      count = "infinite";
      this.advance();
    } else {
      const countToken = this.expectKind("number", "loop count");
      count = Number(countToken.value);
      if (!Number.isInteger(count) || count < 1) {
        this.fail(
          countToken,
          "Loop count must be a positive integer",
          "Use a whole number greater than zero or infinite.",
        );
      }
    }
    let yoyo = false;
    if (this.isSymbol(",")) {
      this.advance();
      const option = this.expectKind("identifier", "loop option");
      if (option.value !== "yoyo") {
        this.fail(
          option,
          `Unknown loop option "${option.value}"`,
          'Use "yoyo" or omit the option.',
        );
      }
      yoyo = true;
    }
    this.expectSymbol(")");
    this.expectSymbol("{");
    const statements = this.parseStatements();
    this.expectSymbol("}");
    return { type: "loop", count, yoyo, statements, location: keyword.location };
  }

  private parseStagger(): StaggerStatement {
    const keyword = this.expectIdentifier("stagger");
    this.expectSymbol("(");
    this.expectSymbol("[");
    const objectIds = [this.expectKind("identifier", "stagger object name").value];
    while (this.isSymbol(",")) {
      this.advance();
      objectIds.push(this.expectKind("identifier", "stagger object name").value);
    }
    this.expectSymbol("]");
    this.expectSymbol(",");
    this.expectIdentifier("each");
    this.expectSymbol(":");
    const eachSeconds = this.expectDuration();
    this.expectSymbol(")");
    this.expectSymbol("{");
    const statements = this.parseStatements();
    this.expectSymbol("}");
    return { type: "stagger", objectIds, eachSeconds, statements, location: keyword.location };
  }

  private parseAnimation(): TimelineStatement {
    const start = this.current();
    const time = this.isIdentifier("at") ? this.parseAtExpression() : this.parseTimeExpression();
    const target = this.expectKind("identifier", "animation target").value;
    this.expectSymbol(":");
    const properties: PropertyAnimation[] = [];
    while (!this.isIdentifier("over") && !this.isKind("eof") && !this.isSymbol("}")) {
      const property = this.expectKind("identifier", "animated property");
      if (!ANIMATABLE_PROPERTY_SET.has(property.value)) {
        this.fail(
          property,
          `Unsupported animated property "${property.value}"`,
          `Use one of: ${[...ANIMATABLE_PROPERTIES].join(", ")}.`,
        );
      }
      const from = this.parseValue();
      this.expectSymbol("->");
      const to = this.parseValue();
      properties.push({ property: property.value as AnimatableProperty, from, to });
      if (!this.isSymbol(",")) break;
      this.advance();
    }
    if (properties.length === 0) {
      this.fail(
        this.current(),
        "An animation must contain at least one property",
        "Add a property transition before over.",
      );
    }
    const duplicateProperties = new Set<string>();
    for (const property of properties) {
      if (duplicateProperties.has(property.property)) {
        this.fail(
          start,
          `Property "${property.property}" is animated twice in one declaration`,
          "Combine it into a single transition.",
        );
      }
      duplicateProperties.add(property.property);
    }
    this.expectIdentifier("over");
    const durationSeconds = this.expectDuration();
    let easing: EasingSpec = { type: "named", name: "linear" };
    if (this.isIdentifier("ease")) easing = this.parseEasing();
    return {
      type: "animation",
      time,
      target,
      properties,
      durationSeconds,
      easing,
      location: start.location,
    };
  }

  private parseAtExpression(): TimeExpression {
    this.expectIdentifier("at");
    this.expectSymbol("(");
    const time = this.parseTimeExpression();
    this.expectSymbol(")");
    return time;
  }

  private parseTimeExpression(): TimeExpression {
    const token = this.current();
    if (token.kind === "number") {
      return { type: "absolute", seconds: this.expectDuration() };
    }
    const name = this.expectKind("identifier", "time or label");
    if (!this.isSymbol(".")) return { type: "label", name: name.value };
    this.advance();
    const boundary = this.expectKind("identifier", "object boundary");
    if (boundary.value !== "start" && boundary.value !== "end") {
      this.fail(boundary, `Unknown object boundary "${boundary.value}"`, 'Use ".start" or ".end".');
    }
    let offsetSeconds = 0;
    if (this.isSymbol("+") || this.isSymbol("-")) {
      const sign = this.advance().value === "+" ? 1 : -1;
      offsetSeconds = sign * this.expectDuration();
    }
    return {
      type: "object-boundary",
      objectId: name.value,
      boundary: boundary.value,
      offsetSeconds,
    };
  }

  private parseEasing(): EasingSpec {
    this.expectIdentifier("ease");
    this.expectSymbol("(");
    const name = this.expectKind("identifier", "easing name");
    if (name.value === "spring") {
      this.expectSymbol("(");
      const values: Record<string, number> = {};
      do {
        const parameter = this.expectKind("identifier", "spring parameter");
        this.expectSymbol(":");
        const value = this.expectKind("number", "spring parameter value");
        if (Object.hasOwn(values, parameter.value)) {
          this.fail(
            parameter,
            `Duplicate spring parameter "${parameter.value}"`,
            "Specify each spring parameter once.",
          );
        }
        values[parameter.value] = Number(value.value);
        if (!this.isSymbol(",")) break;
        this.advance();
      } while (!this.isSymbol(")"));
      this.expectSymbol(")");
      this.expectSymbol(")");
      const keys = Object.keys(values);
      if (keys.some((key) => key !== "stiffness" && key !== "damping")) {
        this.fail(name, "Unknown spring parameter", "Use stiffness and damping.");
      }
      if (values.stiffness === undefined || values.damping === undefined) {
        this.fail(
          name,
          "Spring stiffness and damping are required",
          "Provide both stiffness and damping.",
        );
      }
      if (!(values.stiffness > 0) || !(values.damping > 0)) {
        this.fail(
          name,
          "Spring stiffness and damping must be positive",
          "Use positive values for both spring parameters.",
        );
      }
      return { type: "spring", stiffness: values.stiffness, damping: values.damping };
    }
    if (!EASINGS.has(name.value)) {
      this.fail(
        name,
        `Unknown easing "${name.value}"`,
        `Use one of: ${[...EASINGS].join(", ")}, or spring(...).`,
      );
    }
    this.expectSymbol(")");
    return { type: "named", name: name.value };
  }

  private expectDuration(): number {
    const value = this.expectKind("number", "duration");
    if (!this.isIdentifier("s")) {
      this.fail(
        this.current(),
        'Expected the seconds unit "s"',
        'Add "s" after the time value, for example 0.5s.',
      );
    }
    this.advance();
    const seconds = Number(value.value);
    if (seconds < 0) {
      this.fail(value, "Duration cannot be negative", "Use a non-negative number of seconds.");
    }
    return seconds;
  }

  private expectNumber(description: string): number {
    const token = this.expectKind("number", description);
    return Number(token.value);
  }

  private expectIdentifier(value: string): Token {
    const token = this.current();
    if (token.kind !== "identifier" || token.value !== value) {
      this.fail(
        token,
        `Expected "${value}"; found ${this.describe(token)}`,
        `Add the "${value}" keyword here.`,
      );
    }
    return this.advance();
  }

  private expectKind(kind: Token["kind"], description: string): Token {
    const token = this.current();
    if (token.kind !== kind) {
      this.fail(
        token,
        `Expected ${description}; found ${this.describe(token)}`,
        `Provide ${description} here.`,
      );
    }
    return this.advance();
  }

  private expectSymbol(symbol: string): Token {
    const token = this.current();
    if (token.kind !== "symbol" || token.value !== symbol) {
      this.fail(
        token,
        `Expected "${symbol}"; found ${this.describe(token)}`,
        `Add "${symbol}" here.`,
      );
    }
    return this.advance();
  }

  private isIdentifier(value: string): boolean {
    return this.current().kind === "identifier" && this.current().value === value;
  }

  private isSymbol(value: string): boolean {
    return this.current().kind === "symbol" && this.current().value === value;
  }

  private isKind(kind: Token["kind"]): boolean {
    return this.current().kind === kind;
  }

  private current(): Token {
    return this.tokens[this.index] ?? this.tokens[this.tokens.length - 1]!;
  }

  private advance(): Token {
    const token = this.current();
    if (token.kind !== "eof") this.index += 1;
    return token;
  }

  private describe(token: Token): string {
    if (token.kind === "eof") return "end of input";
    return `"${token.value}"`;
  }

  private fail(location: Token | SourceLocation, message: string, suggestion: string): never {
    throw new KineticError(
      message,
      "location" in location ? location.location : location,
      suggestion,
    );
  }
}
