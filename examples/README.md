# Kinetic example scenes

These `.kin` files are compiled by `packages/core/src/examples.test.ts` and can be loaded by the playground's scene selector.

| Scene                          | Status                                                   | Missing language feature                  |
| :----------------------------- | :------------------------------------------------------- | :---------------------------------------- |
| `loading-spinner.kin`          | Faithful                                                 | None                                      |
| `staggered-list-entrance.kin`  | Faithful                                                 | None                                      |
| `card-hover-spring.kin`        | Workaround: timed spring entrance, not interactive hover | Pointer/hover triggers                    |
| `text-reveal.kin`              | Faithful                                                 | None                                      |
| `logo-sting.kin`               | Faithful                                                 | None                                      |
| `number-counter.kin`           | Workaround: fixed text with animated progress bar        | Binding animated numeric values into text |
| `page-transition.kin`          | Faithful                                                 | None                                      |
| `particle-burst.kin`           | Faithful                                                 | None                                      |
| `progress-bar.kin`             | Faithful                                                 | None                                      |
| `product-demo-walkthrough.kin` | Faithful                                                 | None                                      |

Each `.kin` file header records its status and any limitation. The prioritized language gaps are listed in [`docs/roadmap-dsl.md`](../docs/roadmap-dsl.md).
