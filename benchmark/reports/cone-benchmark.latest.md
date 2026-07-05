# Cone Pipeline Benchmark

## Inputs

| Profile | Dataset | Cities | Edges | Dataset years | Tested years | Angular precision | Samples | Cone length (m) | Sector count | Neighbor limit | Shape | Restriction |
| --- | --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| cpu | World_1M | 498 | 2987 | 111 | 2026, 2027, 2028, 2029, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | road | country-and-cones |
| webgl2-fast | World_1M | 498 | 2987 | 111 | 2026, 2027, 2028, 2029, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | complex | country-and-cones |
| webgl2-combined-raw-inter | World_1M | 498 | 2987 | 111 | 2026, 2027, 2028, 2029, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | complex | country-and-cones |
| webgl2-combined-raw-final | World_1M | 498 | 2987 | 111 | 2026, 2027, 2028, 2029, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | complex | country-and-cones |

## Step Matrix

| Step | cpu | webgl2-fast | webgl2-combined-raw-inter | webgl2-combined-raw-final |
| --- | ---: | ---: | ---: | ---: |
| dataset-load | 295 | 248 | 268 | **243** |
| static-precompute | **231** | n/a | n/a | n/a |
| dynamic-precompute | **2** | n/a | n/a | n/a |
| raw-cones | **38** | n/a | n/a | n/a |
| intersections | **18981** | n/a | n/a | n/a |
| final-cones | **20** | n/a | n/a | n/a |
| raw-prepare | n/a | **13** | n/a | n/a |
| raw-dispatch-readback | n/a | **50** | n/a | n/a |
| intersections-prepare | n/a | **16** | n/a | n/a |
| intersections-dispatch-readback | n/a | **32** | n/a | n/a |
| final-prepare | n/a | 16 | **13** | n/a |
| final-dispatch-readback | n/a | **54** | 71 | n/a |
| combined-raw-intersections-prepare | n/a | n/a | **16** | n/a |
| combined-raw-intersections-dispatch-readback | n/a | n/a | **117** | n/a |
| combined-raw-final-prepare | n/a | n/a | n/a | **10** |
| combined-raw-final-dispatch-readback | n/a | n/a | n/a | **31** |

Smallest duration per row is bold.

## Timing Details

| Profile | Dataset | Cities | Samples | Step | Duration (ms) |
| --- | --- | ---: | ---: | --- | ---: |
| cpu | World_1M | 498 | 72 | dataset-load | 295 |
| cpu | World_1M | 498 | 72 | static-precompute | 231 |
| cpu | World_1M | 498 | 72 | dynamic-precompute | 2 |
| cpu | World_1M | 498 | 72 | raw-cones | 38 |
| cpu | World_1M | 498 | 72 | intersections | 18981 |
| cpu | World_1M | 498 | 72 | final-cones | 20 |
| webgl2-fast | World_1M | 498 | 72 | dataset-load | 248 |
| webgl2-fast | World_1M | 498 | 72 | raw-prepare | 13 |
| webgl2-fast | World_1M | 498 | 72 | raw-dispatch-readback | 50 |
| webgl2-fast | World_1M | 498 | 72 | intersections-prepare | 16 |
| webgl2-fast | World_1M | 498 | 72 | intersections-dispatch-readback | 32 |
| webgl2-fast | World_1M | 498 | 72 | final-prepare | 16 |
| webgl2-fast | World_1M | 498 | 72 | final-dispatch-readback | 54 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | dataset-load | 268 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-prepare | 16 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-dispatch-readback | 117 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-prepare | 13 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-dispatch-readback | 71 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | dataset-load | 243 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-prepare | 10 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-dispatch-readback | 31 |

## Summary

- cpu: 19567 ms total
- webgl2-fast: 429 ms total
- webgl2-combined-raw-inter: 485 ms total
- webgl2-combined-raw-final: 284 ms total

### Correctness

| Profile | UV error | Raw rim (m) | Cis rim (m) | Dist (m) | Metadata |
| --- | ---: | ---: | ---: | ---: | ---: |
| webgl2-fast | 6.211e-2 | 0.500 | 400000.344 | 0.000 | ✓ |
| webgl2-combined-raw-inter | 6.211e-2 | 0.500 | 400000.344 | 0.000 | ✓ |
| webgl2-combined-raw-final | 6.211e-2 | 0.000 | 0.000 | 0.000 | n/a |