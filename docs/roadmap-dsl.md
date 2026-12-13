# DSL roadmap

The example set is intentionally limited to behavior the language can express. These missing language features are ordered by their impact on common UI-motion use cases:

1. **Bind animated numeric values into text.** Add a typed text-value expression or formatter that samples an existing numeric property without duplicating timeline state. This enables true counters and changing numeric labels; `number-counter.kin` currently keeps its text fixed.
2. **Pointer and hover triggers.** Add explicit interaction-triggered timelines with a host-provided event input, rather than coupling the core sampler to DOM events. This enables real hover and click responses; `card-hover-spring.kin` currently shows only a time-based spring entrance.

These are roadmap items, not supported syntax. The core stays deterministic and DOM-free; future interaction support must preserve that boundary by accepting events or trigger state from the host.

## Renderer follow-up

Adaptive dirty-rectangle rendering is not adopted. Five-run raw, non-overlapping-rectangle medians show sparse gains, but dense medians regress at 100 objects (0.0358 vs. 0.0325 ms) and 1,000 objects (0.3300 vs. 0.3217 ms); 10,000 objects are effectively tied (9.7350 vs. 9.7583 ms). The dirty-only benchmark had no full-redraw fallback, while the adaptive benchmark fell back above 50% dirty area; neither measured the real renderer. Reconsider only after representative renderer benchmarks demonstrate sparse gains without dense regressions. See [renderer-benchmarks.md](./renderer-benchmarks.md) for min/median/max measurements.
