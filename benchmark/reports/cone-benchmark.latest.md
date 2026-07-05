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
| dataset-load | 361 | **270** | 294 | 280 |
| static-precompute | **210** | n/a | n/a | n/a |
| dynamic-precompute | **2** | n/a | n/a | n/a |
| raw-cones | **41** | n/a | n/a | n/a |
| intersections | **23079** | n/a | n/a | n/a |
| final-cones | **9** | n/a | n/a | n/a |
| raw-prepare | n/a | **26** | n/a | n/a |
| raw-dispatch-readback | n/a | **37** | n/a | n/a |
| intersections-prepare | n/a | **21** | n/a | n/a |
| intersections-dispatch-readback | n/a | **99** | n/a | n/a |
| final-prepare | n/a | **15** | 21 | n/a |
| final-dispatch-readback | n/a | **49** | 57 | n/a |
| combined-raw-intersections-prepare | n/a | n/a | **23** | n/a |
| combined-raw-intersections-dispatch-readback | n/a | n/a | **68** | n/a |
| combined-raw-final-prepare | n/a | n/a | n/a | **11** |
| combined-raw-final-dispatch-readback | n/a | n/a | n/a | **46** |

Smallest duration per row is bold.

## Timing Details

| Profile | Dataset | Cities | Samples | Step | Duration (ms) |
| --- | --- | ---: | ---: | --- | ---: |
| cpu | World_1M | 498 | 72 | dataset-load | 361 |
| cpu | World_1M | 498 | 72 | static-precompute | 210 |
| cpu | World_1M | 498 | 72 | dynamic-precompute | 2 |
| cpu | World_1M | 498 | 72 | raw-cones | 41 |
| cpu | World_1M | 498 | 72 | intersections | 23079 |
| cpu | World_1M | 498 | 72 | final-cones | 9 |
| webgl2-fast | World_1M | 498 | 72 | dataset-load | 270 |
| webgl2-fast | World_1M | 498 | 72 | raw-prepare | 26 |
| webgl2-fast | World_1M | 498 | 72 | raw-dispatch-readback | 37 |
| webgl2-fast | World_1M | 498 | 72 | intersections-prepare | 21 |
| webgl2-fast | World_1M | 498 | 72 | intersections-dispatch-readback | 99 |
| webgl2-fast | World_1M | 498 | 72 | final-prepare | 15 |
| webgl2-fast | World_1M | 498 | 72 | final-dispatch-readback | 49 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | dataset-load | 294 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-prepare | 23 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-dispatch-readback | 68 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-prepare | 21 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-dispatch-readback | 57 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | dataset-load | 280 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-prepare | 11 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-dispatch-readback | 46 |

## Summary

- cpu: 23702 ms total
- webgl2-fast: 517 ms total
- webgl2-combined-raw-inter: 463 ms total
- webgl2-combined-raw-final: 337 ms total

### Correctness

| Profile | UV error | Raw rim (m) | Cis rim (m) | Dist (m) | Metadata |
| --- | ---: | ---: | ---: | ---: | ---: |
| webgl2-fast | 5.960e-8 | 0.500 | 0.063 | 0.063 | ✓ |
| webgl2-combined-raw-inter | 5.960e-8 | 0.500 | 0.063 | 0.063 | ✓ |
| webgl2-combined-raw-final | 5.960e-8 | 0.000 | 0.000 | 0.000 | n/a |