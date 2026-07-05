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
| dataset-load | 302 | 298 | **234** | 281 |
| static-precompute | **227** | n/a | n/a | n/a |
| dynamic-precompute | **2** | n/a | n/a | n/a |
| raw-cones | **45** | n/a | n/a | n/a |
| intersections | **18730** | n/a | n/a | n/a |
| final-cones | **23** | n/a | n/a | n/a |
| raw-prepare | n/a | **17** | n/a | n/a |
| raw-dispatch-readback | n/a | **44** | n/a | n/a |
| intersections-prepare | n/a | **11** | n/a | n/a |
| intersections-dispatch-readback | n/a | **45** | n/a | n/a |
| final-prepare | n/a | **11** | 12 | n/a |
| final-dispatch-readback | n/a | **46** | 57 | n/a |
| combined-raw-intersections-prepare | n/a | n/a | **13** | n/a |
| combined-raw-intersections-dispatch-readback | n/a | n/a | **60** | n/a |
| combined-raw-final-prepare | n/a | n/a | n/a | **17** |
| combined-raw-final-dispatch-readback | n/a | n/a | n/a | **42** |

Smallest duration per row is bold.

## Timing Details

| Profile | Dataset | Cities | Samples | Step | Duration (ms) |
| --- | --- | ---: | ---: | --- | ---: |
| cpu | World_1M | 498 | 72 | dataset-load | 302 |
| cpu | World_1M | 498 | 72 | static-precompute | 227 |
| cpu | World_1M | 498 | 72 | dynamic-precompute | 2 |
| cpu | World_1M | 498 | 72 | raw-cones | 45 |
| cpu | World_1M | 498 | 72 | intersections | 18730 |
| cpu | World_1M | 498 | 72 | final-cones | 23 |
| webgl2-fast | World_1M | 498 | 72 | dataset-load | 298 |
| webgl2-fast | World_1M | 498 | 72 | raw-prepare | 17 |
| webgl2-fast | World_1M | 498 | 72 | raw-dispatch-readback | 44 |
| webgl2-fast | World_1M | 498 | 72 | intersections-prepare | 11 |
| webgl2-fast | World_1M | 498 | 72 | intersections-dispatch-readback | 45 |
| webgl2-fast | World_1M | 498 | 72 | final-prepare | 11 |
| webgl2-fast | World_1M | 498 | 72 | final-dispatch-readback | 46 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | dataset-load | 234 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-prepare | 13 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-dispatch-readback | 60 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-prepare | 12 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-dispatch-readback | 57 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | dataset-load | 281 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-prepare | 17 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-dispatch-readback | 42 |

## Summary

- cpu: 19329 ms total
- webgl2-fast: 472 ms total
- webgl2-combined-raw-inter: 376 ms total
- webgl2-combined-raw-final: 340 ms total

### Correctness

| Profile | UV error | Raw rim (m) | Cis rim (m) | Dist (m) | Metadata |
| --- | ---: | ---: | ---: | ---: | ---: |
| webgl2-fast | 9.585e-1 | 0.500 | 400000.344 | 0.000 | ✓ |
| webgl2-combined-raw-inter | 9.585e-1 | 0.500 | 400000.344 | 0.000 | ✓ |
| webgl2-combined-raw-final | 9.585e-1 | 0.000 | 0.000 | 0.000 | n/a |