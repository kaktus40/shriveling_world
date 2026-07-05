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
| dataset-load | 316 | **274** | 296 | 278 |
| static-precompute | **265** | n/a | n/a | n/a |
| dynamic-precompute | **1** | n/a | n/a | n/a |
| raw-cones | **37** | n/a | n/a | n/a |
| intersections | **20979** | n/a | n/a | n/a |
| final-cones | **11** | n/a | n/a | n/a |
| raw-prepare | n/a | **61** | n/a | n/a |
| raw-dispatch-readback | n/a | **91** | n/a | n/a |
| intersections-prepare | n/a | **25** | n/a | n/a |
| intersections-dispatch-readback | n/a | **98** | n/a | n/a |
| final-prepare | n/a | **14** | 31 | n/a |
| final-dispatch-readback | n/a | 70 | **56** | n/a |
| combined-raw-intersections-prepare | n/a | n/a | **21** | n/a |
| combined-raw-intersections-dispatch-readback | n/a | n/a | **79** | n/a |
| combined-raw-final-prepare | n/a | n/a | n/a | **21** |
| combined-raw-final-dispatch-readback | n/a | n/a | n/a | **56** |

Smallest duration per row is bold.

## Timing Details

| Profile | Dataset | Cities | Samples | Step | Duration (ms) |
| --- | --- | ---: | ---: | --- | ---: |
| cpu | World_1M | 498 | 72 | dataset-load | 316 |
| cpu | World_1M | 498 | 72 | static-precompute | 265 |
| cpu | World_1M | 498 | 72 | dynamic-precompute | 1 |
| cpu | World_1M | 498 | 72 | raw-cones | 37 |
| cpu | World_1M | 498 | 72 | intersections | 20979 |
| cpu | World_1M | 498 | 72 | final-cones | 11 |
| webgl2-fast | World_1M | 498 | 72 | dataset-load | 274 |
| webgl2-fast | World_1M | 498 | 72 | raw-prepare | 61 |
| webgl2-fast | World_1M | 498 | 72 | raw-dispatch-readback | 91 |
| webgl2-fast | World_1M | 498 | 72 | intersections-prepare | 25 |
| webgl2-fast | World_1M | 498 | 72 | intersections-dispatch-readback | 98 |
| webgl2-fast | World_1M | 498 | 72 | final-prepare | 14 |
| webgl2-fast | World_1M | 498 | 72 | final-dispatch-readback | 70 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | dataset-load | 296 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-prepare | 21 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-dispatch-readback | 79 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-prepare | 31 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-dispatch-readback | 56 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | dataset-load | 278 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-prepare | 21 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-dispatch-readback | 56 |

## Summary

- cpu: 21609 ms total
- webgl2-fast: 633 ms total
- webgl2-combined-raw-inter: 483 ms total
- webgl2-combined-raw-final: 355 ms total

### Correctness

| Profile | UV error | Raw rim (m) | Cis rim (m) | Dist (m) | Metadata |
| --- | ---: | ---: | ---: | ---: | ---: |
| webgl2-fast | 5.960e-8 | 0.500 | 0.063 | 0.063 | ✓ |
| webgl2-combined-raw-inter | 5.960e-8 | 0.500 | 0.063 | 0.063 | ✓ |
| webgl2-combined-raw-final | 5.960e-8 | 0.000 | 0.000 | 0.000 | n/a |