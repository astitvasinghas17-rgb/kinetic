import type { IRColor, IRObject, SceneIR, SampledSceneState } from "kinetic-motion";

/** Canvas element accepted by the Canvas2D renderer. */
export type RenderCanvas = HTMLCanvasElement | OffscreenCanvas;

/** Options for creating a Canvas2D renderer. */
export interface CanvasRendererOptions {
  /** Override the browser's devicePixelRatio. Defaults to the current DPR or 1. */
  readonly devicePixelRatio?: number;
  /** Observe HTML canvas layout and window DPR changes. Defaults to true for HTML canvases. */
  readonly observeResize?: boolean;
  /** CSS font-family used for text objects. */
  readonly fontFamily?: string;
  /** Called after an image has loaded successfully. */
  readonly onImageLoad?: (src: string) => void;
  /** Called when an image fails to load. */
  readonly onImageError?: (src: string, error: Error) => void;
  /** @internal Force the unoptimized draw path for pixel-parity tests. */
  readonly testOnlyForceReferencePath?: boolean;
}

/** A state-driven Canvas2D renderer. Supplied sampled state is only read. */
export interface CanvasRenderer {
  /** Current logical canvas width in CSS pixels. */
  readonly width: number;
  /** Current logical canvas height in CSS pixels. */
  readonly height: number;
  /** Render one sampled state using a full-canvas redraw. */
  render(state: SampledSceneState): void;
  /** Resize the backing store and update its logical-pixel transform. */
  resize(width: number, height: number, devicePixelRatio?: number): void;
  /** Resolve when all scene images have loaded, or reject with their failures. */
  waitForImages(): Promise<void>;
  /** Disconnect resize observers and release cached ImageBitmap resources. */
  dispose(): void;
}

interface ChannelLayout {
  readonly byObject: ReadonlyMap<string, ReadonlyMap<string, number>>;
  readonly objectIds: readonly string[];
  readonly channelProperties: readonly string[];
}

interface ImageEntry {
  image: CanvasImageSource | undefined;
  error: Error | undefined;
  readonly promise: Promise<void>;
}

interface RenderObject {
  readonly object: IRObject;
  readonly xChannel: number;
  readonly yChannel: number;
  readonly widthChannel: number;
  readonly heightChannel: number;
  readonly scaleChannel: number;
  readonly rotateChannel: number;
  readonly opacityChannel: number;
  readonly radiusChannel: number;
  readonly blurChannel: number;
  readonly sizeChannel: number;
  readonly fillChannel: number;
  readonly hasFill: boolean;
  readonly staticX: number;
  readonly staticY: number;
  readonly staticWidth: number;
  readonly staticHeight: number;
  readonly staticScale: number;
  readonly staticRotate: number;
  readonly staticOpacity: number;
  readonly staticRadius: number;
  readonly staticBlur: number;
  readonly staticSize: number;
  readonly staticFill: IRColor;
  readonly fastRect: boolean;
  readonly text: string;
  textWidth: number;
  lastMeasuredSize: number;
  lastSize: number;
  fontStyle: string;
  lastRed: number;
  lastGreen: number;
  lastBlue: number;
  lastAlpha: number;
  fillStyle: string | undefined;
  lastBlur: number;
  filter: string;
}

interface RenderCache {
  fillStyle: string | undefined;
  font: string | undefined;
  alpha: number | undefined;
  filter: string | undefined;
  transformIsIdentity: boolean;
  textBaselineTop: boolean;
}

const BLACK: IRColor = { r: 0, g: 0, b: 0, a: 1 };

/** Create a Canvas2D renderer for a compiled scene. */
export function createCanvasRenderer(
  canvas: RenderCanvas,
  ir: SceneIR,
  options: CanvasRendererOptions = {},
): CanvasRenderer {
  const context = getContext(canvas);
  const imageCache = new Map<string, ImageEntry>();
  const fontFamily = options.fontFamily ?? "Arial, sans-serif";
  let logicalWidth = ir.width;
  let logicalHeight = ir.height;
  let pixelRatio = options.devicePixelRatio ?? getDevicePixelRatio();
  let resizeObserver: ResizeObserver | undefined;
  let windowResizeListener: (() => void) | undefined;

  const resize = (width: number, height: number, devicePixelRatio = pixelRatio): void => {
    if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
      throw new RangeError("Canvas logical dimensions must be positive finite numbers.");
    }
    if (!Number.isFinite(devicePixelRatio) || devicePixelRatio <= 0) {
      throw new RangeError("Canvas devicePixelRatio must be a positive finite number.");
    }
    logicalWidth = width;
    logicalHeight = height;
    pixelRatio = devicePixelRatio;
    canvas.width = Math.round(width * devicePixelRatio);
    canvas.height = Math.round(height * devicePixelRatio);
    context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  };

  const onImageLoad = options.onImageLoad;
  const onImageError = options.onImageError;
  let stateObjectIds: readonly string[] | undefined;
  let stateProperties: readonly string[] | undefined;
  let renderObjects: RenderObject[] = [];
  const renderCache = createRenderCache();
  const cacheImage = (src: string): ImageEntry => {
    const existing = imageCache.get(src);
    if (existing !== undefined) return existing;
    let image: CanvasImageSource | undefined;
    let error: Error | undefined;
    const promise = loadImage(src).then(
      (loaded) => {
        image = loaded;
        onImageLoad?.(src);
      },
      (loadError: unknown) => {
        error = loadError instanceof Error ? loadError : new Error(String(loadError));
        onImageError?.(src, error);
      },
    );
    const entry: ImageEntry = {
      get image() {
        return image;
      },
      set image(value: CanvasImageSource | undefined) {
        image = value;
      },
      get error() {
        return error;
      },
      set error(value: Error | undefined) {
        error = value;
      },
      promise,
    };
    imageCache.set(src, entry);
    return entry;
  };

  for (const object of ir.objects) {
    if (object.kind === "image" && object.src !== undefined) cacheImage(object.src);
  }

  const waitForImages = async (): Promise<void> => {
    await Promise.all([...imageCache.values()].map((entry) => entry.promise));
    const failures = [...imageCache.entries()]
      .filter(
        (entry): entry is [string, ImageEntry & { readonly error: Error }] =>
          entry[1].error !== undefined,
      )
      .map(([src, entry]) => new Error(`Failed to load image "${src}": ${entry.error.message}`));
    if (failures.length > 0) {
      throw new AggregateError(
        failures,
        `One or more scene images failed to load: ${failures.map((failure) => failure.message).join("; ")}`,
      );
    }
  };

  const render = (state: SampledSceneState): void => {
    if (stateObjectIds === undefined) {
      stateObjectIds = state.objectIds;
      stateProperties = state.channelProperties;
      const layout = createChannelLayout(state);
      renderObjects = ir.objects.map((object) =>
        createRenderObject(object, layout, context, fontFamily),
      );
    }
    if (
      stateObjectIds !== state.objectIds ||
      stateProperties !== state.channelProperties ||
      state.numbers.length !== state.channelProperties.length ||
      state.colors.length !== state.channelProperties.length * 4
    ) {
      throw new RangeError("Sampled state channel layout changed after renderer initialization.");
    }

    if (options.testOnlyForceReferencePath) {
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      context.clearRect(0, 0, logicalWidth, logicalHeight);
      for (const rendered of renderObjects) {
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        drawObject(
          context,
          rendered,
          state,
          imageCache,
          fontFamily,
          pixelRatio,
          createRenderCache(),
        );
      }
      return;
    }

    ensureBaseTransform(context, pixelRatio, renderCache);
    context.clearRect(0, 0, logicalWidth, logicalHeight);
    for (let index = 0; index < renderObjects.length; index += 1) {
      const rendered = renderObjects[index]!;
      if (rendered.fastRect) {
        if (!renderCache.transformIsIdentity) {
          context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
          renderCache.transformIsIdentity = true;
        }
        const x = getNumber(state, rendered.xChannel, rendered.staticX);
        const y = getNumber(state, rendered.yChannel, rendered.staticY);
        const width = Math.max(0, getNumber(state, rendered.widthChannel, rendered.staticWidth));
        const height = Math.max(0, getNumber(state, rendered.heightChannel, rendered.staticHeight));
        if (renderCache.alpha !== 1) {
          context.globalAlpha = 1;
          renderCache.alpha = 1;
        }
        if (renderCache.filter !== "none") {
          context.filter = "none";
          renderCache.filter = "none";
        }
        setFillStyle(context, getFillStyle(rendered, state), renderCache);
        context.fillRect(x, y, width, height);
      } else {
        drawObject(context, rendered, state, imageCache, fontFamily, pixelRatio, renderCache);
      }
    }
  };

  const renderer: CanvasRenderer = {
    get width() {
      return logicalWidth;
    },
    get height() {
      return logicalHeight;
    },
    render,
    resize,
    waitForImages,
    dispose() {
      resizeObserver?.disconnect();
      if (windowResizeListener !== undefined && typeof window !== "undefined") {
        window.removeEventListener("resize", windowResizeListener);
      }
      for (const entry of imageCache.values()) {
        if (typeof ImageBitmap !== "undefined" && entry.image instanceof ImageBitmap) {
          entry.image.close();
        }
      }
      imageCache.clear();
    },
  };

  resize(
    "clientWidth" in canvas && canvas.clientWidth > 0 ? canvas.clientWidth : ir.width,
    "clientHeight" in canvas && canvas.clientHeight > 0 ? canvas.clientHeight : ir.height,
    pixelRatio,
  );
  const observeResize = options.observeResize ?? "clientWidth" in canvas;
  if (observeResize && "clientWidth" in canvas && typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry !== undefined) {
        resize(
          entry.contentRect.width || ir.width,
          entry.contentRect.height || ir.height,
          getDevicePixelRatio(),
        );
      }
    });
    resizeObserver.observe(canvas);
    if (typeof window !== "undefined") {
      windowResizeListener = () => {
        resize(
          canvas.clientWidth || ir.width,
          canvas.clientHeight || ir.height,
          getDevicePixelRatio(),
        );
      };
      window.addEventListener("resize", windowResizeListener);
    }
  }
  return renderer;
}

function createRenderCache(): RenderCache {
  return {
    fillStyle: undefined,
    font: undefined,
    alpha: undefined,
    filter: undefined,
    transformIsIdentity: true,
    textBaselineTop: false,
  };
}

function getContext(
  canvas: RenderCanvas,
): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D {
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("The provided canvas does not support a 2D context.");
  return context;
}

function createChannelLayout(state: SampledSceneState): ChannelLayout {
  const byObject = new Map<string, Map<string, number>>();
  for (let index = 0; index < state.channelProperties.length; index += 1) {
    const objectId = state.channelObjectIds[index]!;
    let properties = byObject.get(objectId);
    if (properties === undefined) {
      properties = new Map<string, number>();
      byObject.set(objectId, properties);
    }
    properties.set(state.channelProperties[index]!, index);
  }
  return {
    byObject,
    objectIds: state.objectIds,
    channelProperties: state.channelProperties,
  };
}

function createRenderObject(
  object: IRObject,
  layout: ChannelLayout,
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  fontFamily: string,
): RenderObject {
  const properties = layout.byObject.get(object.id);
  const propertyChannel = (name: string): number => properties?.get(name) ?? -1;
  const staticNumber = (name: string, fallback: number): number => {
    const value = object.properties[name];
    return typeof value === "number" ? value : fallback;
  };
  const text = object.text ?? "";
  const staticSize = staticNumber("size", 16);
  let textWidth = 0;
  if (object.kind === "text") {
    context.font = `${Math.max(1, staticSize)}px ${fontFamily}`;
    textWidth = context.measureText(text).width;
  }
  const fillChannel = propertyChannel("fill");
  const fillValue = object.properties.fill;
  const staticFill = typeof fillValue === "object" ? fillValue : BLACK;
  const staticScale = staticNumber("scale", 1);
  const staticRotate = staticNumber("rotate", 0);
  const staticOpacity = staticNumber("opacity", 1);
  const staticRadius = staticNumber("radius", 0);
  const staticBlur = staticNumber("blur", 0);
  return {
    object,
    xChannel: propertyChannel("x"),
    yChannel: propertyChannel("y"),
    widthChannel: propertyChannel("width") >= 0 ? propertyChannel("width") : propertyChannel("w"),
    heightChannel:
      propertyChannel("height") >= 0 ? propertyChannel("height") : propertyChannel("h"),
    scaleChannel: propertyChannel("scale"),
    rotateChannel: propertyChannel("rotate"),
    opacityChannel: propertyChannel("opacity"),
    radiusChannel: propertyChannel("radius"),
    blurChannel: propertyChannel("blur"),
    sizeChannel: propertyChannel("size"),
    fillChannel,
    hasFill: fillValue !== undefined || fillChannel >= 0,
    staticX: staticNumber("x", 0),
    staticY: staticNumber("y", 0),
    staticWidth: staticNumber("width", staticNumber("w", 0)),
    staticHeight: staticNumber("height", staticNumber("h", 0)),
    staticScale,
    staticRotate,
    staticOpacity,
    staticRadius,
    staticBlur,
    staticSize,
    staticFill,
    fastRect:
      object.kind === "shape" &&
      staticScale === 1 &&
      staticRotate === 0 &&
      staticOpacity === 1 &&
      staticRadius === 0 &&
      staticBlur === 0 &&
      propertyChannel("scale") < 0 &&
      propertyChannel("rotate") < 0 &&
      propertyChannel("opacity") < 0 &&
      propertyChannel("radius") < 0 &&
      propertyChannel("blur") < 0,
    text,
    textWidth,
    lastMeasuredSize: staticSize,
    lastSize: staticSize,
    fontStyle: `${Math.max(1, staticSize)}px ${fontFamily}`,
    lastRed: Number.NaN,
    lastGreen: Number.NaN,
    lastBlue: Number.NaN,
    lastAlpha: Number.NaN,
    fillStyle: fillChannel < 0 ? colorToCss(staticFill) : undefined,
    lastBlur: Number.NaN,
    filter: "none",
  };
}

function getNumber(state: SampledSceneState, channel: number, fallback: number): number {
  return channel >= 0 ? state.numbers[channel]! : fallback;
}

function drawObject(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  rendered: RenderObject,
  state: SampledSceneState,
  images: ReadonlyMap<string, ImageEntry>,
  fontFamily: string,
  pixelRatio: number,
  cache: RenderCache,
): void {
  const object = rendered.object;
  const x = getNumber(state, rendered.xChannel, rendered.staticX);
  const y = getNumber(state, rendered.yChannel, rendered.staticY);
  const width = Math.max(0, getNumber(state, rendered.widthChannel, rendered.staticWidth));
  const height = Math.max(0, getNumber(state, rendered.heightChannel, rendered.staticHeight));
  const scale = getNumber(state, rendered.scaleChannel, rendered.staticScale);
  const rotationDegrees = getNumber(state, rendered.rotateChannel, rendered.staticRotate);
  const opacity = Math.min(
    1,
    Math.max(0, getNumber(state, rendered.opacityChannel, rendered.staticOpacity)),
  );
  const radius = Math.max(0, getNumber(state, rendered.radiusChannel, rendered.staticRadius));
  const blur = Math.max(0, getNumber(state, rendered.blurChannel, rendered.staticBlur));
  const textSize = Math.max(1, getNumber(state, rendered.sizeChannel, rendered.staticSize));

  if ((width <= 0 || height <= 0) && object.kind !== "text") return;

  const image =
    object.kind === "image" && object.src !== undefined ? images.get(object.src)?.image : undefined;
  if (object.kind === "image" && image === undefined && !rendered.hasFill) return;

  if (cache.alpha !== opacity) {
    context.globalAlpha = opacity;
    cache.alpha = opacity;
  }
  if (rendered.lastBlur !== blur) {
    rendered.lastBlur = blur;
    rendered.filter = blur > 0 ? `blur(${blur}px)` : "none";
  }
  if (cache.filter !== rendered.filter) {
    context.filter = rendered.filter;
    cache.filter = rendered.filter;
  }

  const hasTransform = scale !== 1 || rotationDegrees !== 0;
  let objectWidth = width;
  let objectHeight = height;
  if (object.kind === "text") {
    if (rendered.lastSize !== textSize) {
      rendered.lastSize = textSize;
      rendered.fontStyle = `${textSize}px ${fontFamily}`;
    }
    if (cache.font !== rendered.fontStyle) {
      cache.font = rendered.fontStyle;
      context.font = cache.font;
    }
    if (!cache.textBaselineTop) {
      context.textBaseline = "top";
      cache.textBaselineTop = true;
    }
    if (hasTransform && width === 0 && rendered.lastMeasuredSize !== textSize) {
      rendered.lastMeasuredSize = textSize;
      rendered.textWidth = context.measureText(rendered.text).width;
    }
    objectWidth = width > 0 ? width : rendered.textWidth;
    objectHeight = height > 0 ? height : textSize * 1.2;
  }

  if (hasTransform) {
    ensureTransform(
      context,
      pixelRatio,
      x,
      y,
      objectWidth,
      objectHeight,
      scale,
      rotationDegrees,
      cache,
    );
  } else {
    ensureBaseTransform(context, pixelRatio, cache);
  }

  const fillStyle = getFillStyle(rendered, state);
  if (object.kind === "text") {
    setFillStyle(context, fillStyle, cache);
    if (hasTransform) context.fillText(rendered.text, -objectWidth / 2, -objectHeight / 2);
    else context.fillText(rendered.text, x, y);
    return;
  }

  const drawX = hasTransform ? -width / 2 : x;
  const drawY = hasTransform ? -height / 2 : y;
  if (object.kind === "image") {
    if (rendered.hasFill) {
      setFillStyle(context, fillStyle, cache);
      fillRect(context, drawX, drawY, width, height, radius);
    }
    if (image !== undefined) {
      if (radius > 0) {
        context.save();
        clipRoundedRect(context, drawX, drawY, width, height, radius);
        context.drawImage(image, drawX, drawY, width, height);
        context.restore();
      } else {
        context.drawImage(image, drawX, drawY, width, height);
      }
    }
    return;
  }

  setFillStyle(context, fillStyle, cache);
  fillRect(context, drawX, drawY, width, height, radius);
}

function getFillStyle(rendered: RenderObject, state: SampledSceneState): string {
  if (rendered.fillChannel < 0) return rendered.fillStyle!;
  const offset = rendered.fillChannel * 4;
  const red = state.colors[offset]!;
  const green = state.colors[offset + 1]!;
  const blue = state.colors[offset + 2]!;
  const alpha = state.colors[offset + 3]!;
  if (
    rendered.lastRed !== red ||
    rendered.lastGreen !== green ||
    rendered.lastBlue !== blue ||
    rendered.lastAlpha !== alpha
  ) {
    rendered.lastRed = red;
    rendered.lastGreen = green;
    rendered.lastBlue = blue;
    rendered.lastAlpha = alpha;
    rendered.fillStyle = colorToCssChannels(red, green, blue, alpha);
  }
  return rendered.fillStyle!;
}

function setFillStyle(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  fillStyle: string,
  cache: RenderCache,
): void {
  if (cache.fillStyle !== fillStyle) {
    context.fillStyle = fillStyle;
    cache.fillStyle = fillStyle;
  }
}

function fillRect(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  if (radius === 0) {
    context.fillRect(x, y, width, height);
  } else {
    fillRoundedRect(context, x, y, width, height, radius);
  }
}

function ensureBaseTransform(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  pixelRatio: number,
  cache: RenderCache,
): void {
  if (cache.transformIsIdentity) return;
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  cache.transformIsIdentity = true;
}

function ensureTransform(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  pixelRatio: number,
  x: number,
  y: number,
  width: number,
  height: number,
  scale: number,
  rotationDegrees: number,
  cache: RenderCache,
): void {
  const radians = (rotationDegrees * Math.PI) / 180;
  const cosine = Math.cos(radians) * scale;
  const sine = Math.sin(radians) * scale;
  const centerX = x + width / 2;
  const centerY = y + height / 2;
  context.setTransform(
    cosine * pixelRatio,
    sine * pixelRatio,
    -sine * pixelRatio,
    cosine * pixelRatio,
    centerX * pixelRatio,
    centerY * pixelRatio,
  );
  cache.transformIsIdentity = false;
}

function fillRoundedRect(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  roundedRectPath(context, x, y, width, height, radius);
  context.fill();
}

function clipRoundedRect(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  roundedRectPath(context, x, y, width, height, radius);
  context.clip();
}

function roundedRectPath(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.lineTo(x + width - r, y);
  context.quadraticCurveTo(x + width, y, x + width, y + r);
  context.lineTo(x + width, y + height - r);
  context.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  context.lineTo(x + r, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - r);
  context.lineTo(x, y + r);
  context.quadraticCurveTo(x, y, x + r, y);
  context.closePath();
}

function colorToCss(color: IRColor): string {
  return colorToCssChannels(color.r, color.g, color.b, color.a);
}

function colorToCssChannels(
  redChannel: number,
  greenChannel: number,
  blueChannel: number,
  alphaChannel: number,
): string {
  const red = Math.round(clampUnit(redChannel) * 255);
  const green = Math.round(clampUnit(greenChannel) * 255);
  const blue = Math.round(clampUnit(blueChannel) * 255);
  return `rgba(${red}, ${green}, ${blue}, ${Math.min(1, Math.max(0, alphaChannel))})`;
}

function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value));
}

async function loadImage(src: string): Promise<CanvasImageSource> {
  if (typeof Image !== "undefined") {
    return new Promise((resolve, reject) => {
      const image = new Image();
      if (!src.startsWith("data:") && !src.startsWith("blob:")) image.crossOrigin = "anonymous";
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(`Image request failed for "${src}".`));
      image.src = src;
    });
  }
  if (typeof fetch !== "undefined" && typeof createImageBitmap !== "undefined") {
    const response = await fetch(src);
    if (!response.ok)
      throw new Error(`Image request failed for "${src}" with status ${response.status}.`);
    return createImageBitmap(await response.blob());
  }
  throw new Error("Image loading requires HTMLImageElement or fetch/createImageBitmap support.");
}

function getDevicePixelRatio(): number {
  return typeof window !== "undefined" && Number.isFinite(window.devicePixelRatio)
    ? window.devicePixelRatio
    : 1;
}
