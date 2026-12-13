import { defaultKeymap, history as historyExtension, historyKeymap } from "@codemirror/commands";
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { lintGutter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { EditorState } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { createCanvasRenderer, type CanvasRenderer } from "kinetic-motion-render-canvas";
import {
  compileScene,
  createTimelineScheduler,
  KineticError,
  type SceneIR,
  type TimelineScheduler,
} from "kinetic-motion";
import "./style.css";

const bundledExamples = import.meta.glob("../../../examples/*.kin", {
  eager: true,
  import: "default",
  query: "?raw",
}) as Record<string, string>;

const exampleSources = Object.entries(bundledExamples)
  .map(([path, source]) => ({
    name: path
      .split("/")
      .pop()!
      .replace(/\.kin$/, ""),
    source,
  }))
  .sort((left, right) => left.name.localeCompare(right.name));

const canvas = document.querySelector<HTMLCanvasElement>("#preview-canvas")!;
const status = document.querySelector<HTMLDivElement>("#status")!;
const sceneName = document.querySelector<HTMLSpanElement>("#scene-name")!;
const playButton = document.querySelector<HTMLButtonElement>("#play-button")!;
const speedSelect = document.querySelector<HTMLSelectElement>("#speed-select")!;
const playhead = document.querySelector<HTMLInputElement>("#playhead")!;
const timeReadout = document.querySelector<HTMLOutputElement>("#time-readout")!;
const labelMarkers = document.querySelector<HTMLDivElement>("#label-markers")!;
const exampleSelect = document.querySelector<HTMLSelectElement>("#example-select")!;
const themeToggle = document.querySelector<HTMLButtonElement>("#theme-toggle")!;
const shareButton = document.querySelector<HTMLButtonElement>("#share-button")!;

const highlighter = syntaxHighlighting(
  HighlightStyle.define([
    { tag: tags.keyword, color: "#7c3aed", fontWeight: "700" },
    { tag: tags.propertyName, color: "#0284c7" },
    { tag: tags.number, color: "#c2410c" },
    { tag: tags.string, color: "#15803d" },
    { tag: tags.color, color: "#be185d" },
    { tag: tags.operator, color: "#64748b" },
  ]),
);

const kineticLanguage = StreamLanguage.define<Record<string, never>>({
  startState: () => ({}),
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.match(/"(?:\\.|[^"\\])*"/)) return "string";
    if (stream.match(/#[\da-fA-F]{3,8}\b/)) return "color";
    if (
      stream.match(
        /\b(?:scene|shape|text|image|timeline|loop|infinite|yoyo|stagger|group|label|at|over|ease)\b/,
      )
    ) {
      return "keyword";
    }
    if (
      stream.match(
        /\b(?:x|y|scale|rotate|opacity|fill|width|height|w|h|radius|blur|size|src|each)\b/,
      )
    ) {
      return "propertyName";
    }
    if (stream.match(/[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:s)?\b/)) return "number";
    if (stream.match(/->|[{}()[\],:=.+-]/)) return "operator";
    stream.next();
    return null;
  },
});

for (const example of exampleSources) {
  const option = document.createElement("option");
  option.value = example.name;
  option.textContent = example.name.replace(/-/g, " ");
  exampleSelect.append(option);
}

let activeRenderer: CanvasRenderer | undefined;
let activeScheduler: TimelineScheduler | undefined;
let compileTimer: ReturnType<typeof setTimeout> | undefined;

const editor = new EditorView({
  parent: document.querySelector<HTMLDivElement>("#editor")!,
  state: EditorState.create({
    doc: exampleSources[0]?.source ?? "",
    extensions: [
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightActiveLine(),
      drawSelection(),
      historyExtension(),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      EditorView.lineWrapping,
      EditorView.theme({
        "&": { height: "100%", fontSize: "13px" },
        ".cm-scroller": { overflow: "auto", fontFamily: "var(--font-mono)" },
        ".cm-gutters": { border: "none" },
        ".cm-diagnostic-error": { borderLeft: "3px solid #ef4444" },
        ".cm-lintRange-error": { textDecoration: "underline wavy #ef4444" },
      }),
      kineticLanguage,
      highlighter,
      lintGutter(),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) scheduleCompile();
      }),
    ],
  }),
});

function scheduleCompile(): void {
  if (compileTimer !== undefined) clearTimeout(compileTimer);
  exampleSelect.value = "";
  status.dataset.kind = "pending";
  status.textContent = "Compiling…";
  compileTimer = setTimeout(compileAndRender, 180);
}

function compileAndRender(): void {
  compileTimer = undefined;
  try {
    const ir = compileScene(editor.state.doc.toString());
    const renderer = createCanvasRenderer(canvas, ir, {
      observeResize: true,
      fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    });
    const scheduler = createTimelineScheduler(ir, { fixedTimestepSeconds: 1 / 60 });
    scheduler.setSpeed(Number(speedSelect.value));
    scheduler.onComplete(() => {
      if (activeScheduler === scheduler) playButton.textContent = "Play";
    });
    scheduler.onUpdate((state) => {
      renderer.render(state);
      updatePlayhead(scheduler.currentTime);
    });
    renderer.render(scheduler.state);
    const previousRenderer = activeRenderer;
    activeScheduler?.pause();
    activeRenderer = renderer;
    activeScheduler = scheduler;
    previousRenderer?.dispose();
    playButton.textContent = "Play";
    canvas.dataset.sceneName = ir.name;
    sceneName.textContent = ir.name;
    editor.dispatch(setDiagnostics(editor.state, []));
    updateTimelineControls(ir, scheduler);
    status.dataset.kind = "valid";
    status.textContent = "Scene compiled";
    void renderer
      .waitForImages()
      .then(() => {
        if (activeRenderer === renderer) renderer.render(scheduler.state);
      })
      .catch((error: unknown) => {
        if (activeRenderer !== renderer) return;
        status.dataset.kind = "error";
        status.textContent = error instanceof Error ? error.message : String(error);
      });
  } catch (error) {
    if (!(error instanceof KineticError)) {
      status.dataset.kind = "error";
      status.textContent = error instanceof Error ? error.message : String(error);
      return;
    }
    const lineNumber = Math.min(error.location.line, editor.state.doc.lines);
    const line = editor.state.doc.line(lineNumber);
    const position = Math.min(line.from + error.location.column - 1, line.to);
    const diagnostic: Diagnostic = {
      from: position,
      to: Math.min(position + 1, editor.state.doc.length),
      severity: "error",
      source: "Kinetic compiler",
      message: error.message,
    };
    editor.dispatch(setDiagnostics(editor.state, [diagnostic]));
    status.dataset.kind = "error";
    status.textContent = `Line ${error.location.line}, column ${error.location.column}: ${error.suggestion}`;
  }
}

function updateTimelineControls(ir: SceneIR, scheduler: TimelineScheduler): void {
  const duration = ir.durationSeconds === "infinite" ? 10 : ir.durationSeconds;
  playhead.max = String(Math.max(duration, 0.01));
  playhead.value = "0";
  timeReadout.textContent = "0.00s";
  labelMarkers.replaceChildren();
  const timeline = ir.timelines[0];
  if (timeline === undefined) return;
  for (const [name, seconds] of Object.entries(timeline.labels)) {
    const marker = document.createElement("button");
    marker.type = "button";
    marker.className = "label-marker";
    marker.textContent = name;
    marker.style.left = `${Math.max(0, Math.min(100, (seconds / duration) * 100))}%`;
    marker.title = `${name} · ${seconds.toFixed(2)}s`;
    marker.addEventListener("click", () => scheduler.seek(seconds));
    labelMarkers.append(marker);
  }
}

function updatePlayhead(timeSeconds: number): void {
  playhead.value = String(timeSeconds);
  timeReadout.textContent = `${timeSeconds.toFixed(2)}s`;
}

playButton.addEventListener("click", () => {
  if (activeScheduler === undefined) return;
  if (activeScheduler.isPlaying) {
    activeScheduler.pause();
    playButton.textContent = "Play";
  } else {
    try {
      activeScheduler.play();
      playButton.textContent = "Pause";
    } catch (error) {
      status.dataset.kind = "error";
      status.textContent = error instanceof Error ? error.message : String(error);
    }
  }
});

speedSelect.addEventListener("change", () => {
  activeScheduler?.setSpeed(Number(speedSelect.value));
});

playhead.addEventListener("input", () => {
  activeScheduler?.seek(Number(playhead.value));
});

exampleSelect.addEventListener("change", () => {
  const example = exampleSources.find((candidate) => candidate.name === exampleSelect.value);
  if (example === undefined) return;
  editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: example.source } });
  exampleSelect.value = example.name;
});

themeToggle.addEventListener("click", () => {
  const dark = document.documentElement.dataset.theme !== "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  themeToggle.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
});

shareButton.addEventListener("click", async () => {
  try {
    const compressed = await compressScene(editor.state.doc.toString());
    window.history.replaceState(null, "", `#${compressed}`);
    status.dataset.kind = "valid";
    status.textContent = "Shareable URL updated";
  } catch (error) {
    status.dataset.kind = "error";
    status.textContent = error instanceof Error ? error.message : String(error);
  }
});

async function compressScene(source: string): Promise<string> {
  const stream = new Blob([source]).stream().pipeThrough(new CompressionStream("gzip"));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  return toBase64Url(compressed);
}

async function decompressScene(encoded: string): Promise<string> {
  const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function restoreSharedScene(): Promise<void> {
  if (location.hash.length <= 1) return;
  try {
    const source = await decompressScene(location.hash.slice(1));
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: source } });
    exampleSelect.value = "";
  } catch (error) {
    status.dataset.kind = "error";
    status.textContent = `Could not decode shared scene: ${error instanceof Error ? error.message : String(error)}`;
  }
}

void restoreSharedScene();
compileAndRender();
