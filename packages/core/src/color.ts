/** Straight-alpha sRGB color channels stored by the compiled IR. */
export interface IRColor {
  /** sRGB red channel in the range [0, 1]. */
  readonly r: number;
  /** sRGB green channel in the range [0, 1]. */
  readonly g: number;
  /** sRGB blue channel in the range [0, 1]. */
  readonly b: number;
  /** Alpha channel in the range [0, 1]. */
  readonly a: number;
}

const NAMED_COLORS: Readonly<Record<string, string>> = {
  aliceblue: "f0f8ff",
  antiquewhite: "faebd7",
  aqua: "00ffff",
  aquamarine: "7fffd4",
  azure: "f0ffff",
  beige: "f5f5dc",
  bisque: "ffe4c4",
  black: "000000",
  blanchedalmond: "ffebcd",
  blue: "0000ff",
  blueviolet: "8a2be2",
  brown: "a52a2a",
  burlywood: "deb887",
  cadetblue: "5f9ea0",
  chartreuse: "7fff00",
  chocolate: "d2691e",
  coral: "ff7f50",
  cornflowerblue: "6495ed",
  cornsilk: "fff8dc",
  crimson: "dc143c",
  cyan: "00ffff",
  darkblue: "00008b",
  darkcyan: "008b8b",
  darkgoldenrod: "b8860b",
  darkgray: "a9a9a9",
  darkgreen: "006400",
  darkgrey: "a9a9a9",
  darkkhaki: "bdb76b",
  darkmagenta: "8b008b",
  darkolivegreen: "556b2f",
  darkorange: "ff8c00",
  darkorchid: "9932cc",
  darkred: "8b0000",
  darksalmon: "e9967a",
  darkseagreen: "8fbc8f",
  darkslateblue: "483d8b",
  darkslategray: "2f4f4f",
  darkslategrey: "2f4f4f",
  darkturquoise: "00ced1",
  darkviolet: "9400d3",
  deeppink: "ff1493",
  deepskyblue: "00bfff",
  dimgray: "696969",
  dimgrey: "696969",
  dodgerblue: "1e90ff",
  firebrick: "b22222",
  floralwhite: "fffaf0",
  forestgreen: "228b22",
  fuchsia: "ff00ff",
  gainsboro: "dcdcdc",
  ghostwhite: "f8f8ff",
  gold: "ffd700",
  goldenrod: "daa520",
  gray: "808080",
  green: "008000",
  greenyellow: "adff2f",
  grey: "808080",
  honeydew: "f0fff0",
  hotpink: "ff69b4",
  indianred: "cd5c5c",
  indigo: "4b0082",
  ivory: "fffff0",
  khaki: "f0e68c",
  lavender: "e6e6fa",
  lavenderblush: "fff0f5",
  lawngreen: "7cfc00",
  lemonchiffon: "fffacd",
  lightblue: "add8e6",
  lightcoral: "f08080",
  lightcyan: "e0ffff",
  lightgoldenrodyellow: "fafad2",
  lightgray: "d3d3d3",
  lightgreen: "90ee90",
  lightgrey: "d3d3d3",
  lightpink: "ffb6c1",
  lightsalmon: "ffa07a",
  lightseagreen: "20b2aa",
  lightskyblue: "87cefa",
  lightslategray: "778899",
  lightslategrey: "778899",
  lightsteelblue: "b0c4de",
  lightyellow: "ffffe0",
  lime: "00ff00",
  limegreen: "32cd32",
  linen: "faf0e6",
  magenta: "ff00ff",
  maroon: "800000",
  mediumaquamarine: "66cdaa",
  mediumblue: "0000cd",
  mediumorchid: "ba55d3",
  mediumpurple: "9370db",
  mediumseagreen: "3cb371",
  mediumslateblue: "7b68ee",
  mediumspringgreen: "00fa9a",
  mediumturquoise: "48d1cc",
  mediumvioletred: "c71585",
  midnightblue: "191970",
  mintcream: "f5fffa",
  mistyrose: "ffe4e1",
  moccasin: "ffe4b5",
  navajowhite: "ffdead",
  navy: "000080",
  oldlace: "fdf5e6",
  olive: "808000",
  olivedrab: "6b8e23",
  orange: "ffa500",
  orangered: "ff4500",
  orchid: "da70d6",
  palegoldenrod: "eee8aa",
  palegreen: "98fb98",
  paleturquoise: "afeeee",
  palevioletred: "db7093",
  papayawhip: "ffefd5",
  peachpuff: "ffdab9",
  peru: "cd853f",
  pink: "ffc0cb",
  plum: "dda0dd",
  powderblue: "b0e0e6",
  purple: "800080",
  rebeccapurple: "663399",
  red: "ff0000",
  rosybrown: "bc8f8f",
  royalblue: "4169e1",
  saddlebrown: "8b4513",
  salmon: "fa8072",
  sandybrown: "f4a460",
  seagreen: "2e8b57",
  seashell: "fff5ee",
  sienna: "a0522d",
  silver: "c0c0c0",
  skyblue: "87ceeb",
  slateblue: "6a5acd",
  slategray: "708090",
  slategrey: "708090",
  snow: "fffafa",
  springgreen: "00ff7f",
  steelblue: "4682b4",
  tan: "d2b48c",
  teal: "008080",
  thistle: "d8bfd8",
  tomato: "ff6347",
  turquoise: "40e0d0",
  violet: "ee82ee",
  wheat: "f5deb3",
  white: "ffffff",
  whitesmoke: "f5f5f5",
  yellow: "ffff00",
  yellowgreen: "9acd32",
};

/** Parse a supported CSS color string into straight-alpha sRGB channels. */
export function parseColor(value: string): IRColor | undefined {
  const source = value.trim().toLowerCase();
  if (source === "transparent") return { r: 0, g: 0, b: 0, a: 0 };

  const named = NAMED_COLORS[source];
  if (named !== undefined) return parseHex(named);

  if (source.startsWith("#")) return parseHex(source.slice(1));

  const rgb =
    /^rgba?\(\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)%?)\s*,\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)%?)\s*,\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)%?)(?:\s*,\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)%?))?\s*\)$/.exec(
      source,
    );
  if (rgb === null) return undefined;
  const hasAlpha = source.startsWith("rgba(");
  if (hasAlpha !== (rgb[4] !== undefined)) return undefined;
  const red = parseRgbChannel(rgb[1]!);
  const green = parseRgbChannel(rgb[2]!);
  const blue = parseRgbChannel(rgb[3]!);
  const alpha = rgb[4] === undefined ? 1 : parseAlpha(rgb[4]);
  if (red === undefined || green === undefined || blue === undefined || alpha === undefined)
    return undefined;
  return {
    r: red,
    g: green,
    b: blue,
    a: alpha,
  };
}

function parseHex(hex: string): IRColor | undefined {
  if (!/^(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(hex)) return undefined;
  const expanded = hex.length <= 4 ? [...hex].map((digit) => `${digit}${digit}`).join("") : hex;
  const red = Number.parseInt(expanded.slice(0, 2), 16) / 255;
  const green = Number.parseInt(expanded.slice(2, 4), 16) / 255;
  const blue = Number.parseInt(expanded.slice(4, 6), 16) / 255;
  const alpha = expanded.length === 8 ? Number.parseInt(expanded.slice(6, 8), 16) / 255 : 1;
  return { r: red, g: green, b: blue, a: alpha };
}

function parseRgbChannel(value: string): number | undefined {
  const percent = value.endsWith("%");
  const number = Number(percent ? value.slice(0, -1) : value);
  if (!Number.isFinite(number) || number < 0 || number > (percent ? 100 : 255)) return undefined;
  return percent ? number / 100 : number / 255;
}

function parseAlpha(value: string): number | undefined {
  const percent = value.endsWith("%");
  const number = Number(percent ? value.slice(0, -1) : value);
  if (!Number.isFinite(number) || number < 0 || number > (percent ? 100 : 1)) return undefined;
  return percent ? number / 100 : number;
}

/** Interpolate colors into reusable output storage without allocating. */
export function interpolateColorInto(
  from: IRColor,
  to: IRColor,
  progress: number,
  colorSpace: "srgb" | "linear-srgb",
  output: Float64Array,
  offset: number,
): void {
  if (progress === 0) {
    output[offset] = from.r;
    output[offset + 1] = from.g;
    output[offset + 2] = from.b;
    output[offset + 3] = from.a;
    return;
  }
  if (progress === 1) {
    output[offset] = to.r;
    output[offset + 1] = to.g;
    output[offset + 2] = to.b;
    output[offset + 3] = to.a;
    return;
  }
  const sourceAlpha = from.a;
  const targetAlpha = to.a;
  const alpha = sourceAlpha + (targetAlpha - sourceAlpha) * progress;
  output[offset] =
    alpha <= 0
      ? 0
      : interpolateColorChannel(
          from.r,
          to.r,
          sourceAlpha,
          targetAlpha,
          alpha,
          progress,
          colorSpace,
        );
  output[offset + 1] =
    alpha <= 0
      ? 0
      : interpolateColorChannel(
          from.g,
          to.g,
          sourceAlpha,
          targetAlpha,
          alpha,
          progress,
          colorSpace,
        );
  output[offset + 2] =
    alpha <= 0
      ? 0
      : interpolateColorChannel(
          from.b,
          to.b,
          sourceAlpha,
          targetAlpha,
          alpha,
          progress,
          colorSpace,
        );
  output[offset + 3] = alpha;
}

function interpolateColorChannel(
  from: number,
  to: number,
  fromAlpha: number,
  toAlpha: number,
  alpha: number,
  progress: number,
  colorSpace: "srgb" | "linear-srgb",
): number {
  const first = colorSpace === "linear-srgb" ? srgbToLinear(from) : from;
  const second = colorSpace === "linear-srgb" ? srgbToLinear(to) : to;
  const premultiplied = first * fromAlpha + (second * toAlpha - first * fromAlpha) * progress;
  const channel = premultiplied / alpha;
  return colorSpace === "linear-srgb" ? linearToSrgb(channel) : channel;
}

function srgbToLinear(channel: number): number {
  const clamped = Math.min(1, Math.max(0, channel));
  return clamped <= 0.04045 ? clamped / 12.92 : ((clamped + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(channel: number): number {
  const clamped = Math.min(1, Math.max(0, channel));
  return clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055;
}
