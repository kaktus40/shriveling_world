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
| dataset-load | 288 | **203** | 255 | 296 |
| static-precompute | **226** | n/a | n/a | n/a |
| dynamic-precompute | **3** | n/a | n/a | n/a |
| raw-cones | **45** | n/a | n/a | n/a |
| intersections | **18614** | n/a | n/a | n/a |
| final-cones | **26** | n/a | n/a | n/a |
| raw-prepare | n/a | **11** | n/a | n/a |
| raw-dispatch-readback | n/a | **40** | n/a | n/a |
| intersections-prepare | n/a | **11** | n/a | n/a |
| intersections-dispatch-readback | n/a | **41** | n/a | n/a |
| final-prepare | n/a | 24 | **14** | n/a |
| final-dispatch-readback | n/a | 86 | **74** | n/a |
| combined-raw-intersections-prepare | n/a | n/a | **14** | n/a |
| combined-raw-intersections-dispatch-readback | n/a | n/a | **81** | n/a |
| combined-raw-final-prepare | n/a | n/a | n/a | **9** |
| combined-raw-final-dispatch-readback | n/a | n/a | n/a | **38** |

Smallest duration per row is bold.

## Timing Details

| Profile | Dataset | Cities | Samples | Step | Duration (ms) |
| --- | --- | ---: | ---: | --- | ---: |
| cpu | World_1M | 498 | 72 | dataset-load | 288 |
| cpu | World_1M | 498 | 72 | static-precompute | 226 |
| cpu | World_1M | 498 | 72 | dynamic-precompute | 3 |
| cpu | World_1M | 498 | 72 | raw-cones | 45 |
| cpu | World_1M | 498 | 72 | intersections | 18614 |
| cpu | World_1M | 498 | 72 | final-cones | 26 |
| webgl2-fast | World_1M | 498 | 72 | dataset-load | 203 |
| webgl2-fast | World_1M | 498 | 72 | raw-prepare | 11 |
| webgl2-fast | World_1M | 498 | 72 | raw-dispatch-readback | 40 |
| webgl2-fast | World_1M | 498 | 72 | intersections-prepare | 11 |
| webgl2-fast | World_1M | 498 | 72 | intersections-dispatch-readback | 41 |
| webgl2-fast | World_1M | 498 | 72 | final-prepare | 24 |
| webgl2-fast | World_1M | 498 | 72 | final-dispatch-readback | 86 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | dataset-load | 255 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-prepare | 14 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-dispatch-readback | 81 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-prepare | 14 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-dispatch-readback | 74 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | dataset-load | 296 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-prepare | 9 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-dispatch-readback | 38 |

## Summary

- cpu: 19202 ms total
- webgl2-fast: 416 ms total
- webgl2-combined-raw-inter: 438 ms total
- webgl2-combined-raw-final: 343 ms total

### Correctness

| Profile | UV error | Raw rim (m) | Cis rim (m) | Dist (m) | Metadata |
| --- | ---: | ---: | ---: | ---: | ---: |
| webgl2-fast | 6.211e-2 | 0.500 | 400000.344 | 0.000 | ✓ |
| webgl2-combined-raw-inter | 6.211e-2 | 0.500 | 400000.344 | 0.000 | ✓ |
| webgl2-combined-raw-final | 6.211e-2 | 0.000 | 0.000 | 0.000 | n/a |