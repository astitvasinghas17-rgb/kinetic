# kinetic-motion-render-canvas

Canvas2D renderer for sampled Kinetic scenes.

```sh
npm install kinetic-motion kinetic-motion-render-canvas
```

```js
import { compileScene, createSceneSampler } from "kinetic-motion";
import { createCanvasRenderer } from "kinetic-motion-render-canvas";

const ir = compileScene(source);
const sampler = createSceneSampler(ir, "main");
const canvas = document.querySelector("canvas");
if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Canvas is missing.");
const renderer = createCanvasRenderer(canvas, ir);
renderer.render(sampler.sample(0.5));
```

Supports rectangles, rounded rectangles, text, images, device-pixel-ratio
scaling, resize observation, and OffscreenCanvas. An image is transparent while
loading unless it has a fill placeholder. See the [renderer guide](https://github.com/astitvasinghas17-rgb/kinetic/blob/main/docs/canvas-renderer.md).

Node.js 20+ is required for tooling; rendering itself requires a browser canvas.
