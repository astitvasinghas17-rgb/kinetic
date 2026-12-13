# Example scenes

Ten compile-tested `.kin` examples are in [`examples/`](../examples/), and are available in the playground's scene selector. Each source file starts with a faithful/workaround status and explains any missing DSL feature.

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

The two missing features and their priority are documented in [`roadmap-dsl.md`](./roadmap-dsl.md).
