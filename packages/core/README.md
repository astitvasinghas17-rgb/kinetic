# kinetic-motion

The dependency-free TypeScript core for Kinetic: a declarative animation DSL,
typed builder, compiler, versioned JSON IR, pure sampler, and playback scheduler.

```sh
npm install kinetic-motion
```

```js
import { compileScene, createSceneSampler } from "kinetic-motion";

const ir = compileScene(`scene demo 320x180 {
  shape card = rect(x: 0, y: 0, w: 80, h: 60, fill: #6246ea)
  timeline main { 0s card : x 0 -> 160 over 1s ease(outCubic) }
}`);
const sampler = createSceneSampler(ir, "main");
const state = sampler.sample(0.5);
console.log(state.numbers);
```

`sampleScene(ir, time)` is pure. Use `createSceneSampler()` and `sampleInto()`
to reuse typed-array state in a frame loop. The package has no runtime
dependencies and supports Node.js 20+.

Full guides: https://github.com/astitvasinghas17-rgb/kinetic/tree/main/docs
