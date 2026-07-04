# Cone Pipeline Benchmark

## Inputs

| Profile | Dataset | Cities | Edges | Dataset years | Tested years | Angular precision | Samples | Cone length (m) | Sector count | Neighbor limit | Shape | Restriction |
| --- | --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| cpu | World_1M | 498 | 2987 | 17 | 2010, 2015, 2020, 2025, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | road | country-and-cones |
| webgl2-fast | World_1M | 498 | 2987 | 17 | 2010, 2015, 2020, 2025, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | complex | country-and-cones |
| webgl2-combined-raw-inter | World_1M | 498 | 2987 | 17 | 2010, 2015, 2020, 2025, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | complex | country-and-cones |
| webgl2-combined-raw-final | World_1M | 498 | 2987 | 17 | 2010, 2015, 2020, 2025, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | complex | country-and-cones |

## Step Matrix

| Step | cpu | webgl2-fast | webgl2-combined-raw-inter | webgl2-combined-raw-final |
| --- | ---: | ---: | ---: | ---: |
| dataset-load | 209 | **150** | 192 | 162 |
| static-precompute | **139** | n/a | n/a | n/a |
| dynamic-precompute | **3** | n/a | n/a | n/a |
| raw-cones | **50** | n/a | n/a | n/a |
| intersections | **19920** | n/a | n/a | n/a |
| final-cones | **20** | n/a | n/a | n/a |
| raw-prepare | n/a | **30** | n/a | n/a |
| raw-dispatch-readback | n/a | **56** | n/a | n/a |
| intersections-prepare | n/a | **14** | n/a | n/a |
| intersections-dispatch-readback | n/a | **96** | n/a | n/a |
| final-prepare | n/a | **17** | 19 | n/a |
| final-dispatch-readback | n/a | **57** | 64 | n/a |
| combined-raw-intersections-prepare | n/a | n/a | **15** | n/a |
| combined-raw-intersections-dispatch-readback | n/a | n/a | **74** | n/a |
| combined-raw-final-prepare | n/a | n/a | n/a | **12** |
| combined-raw-final-dispatch-readback | n/a | n/a | n/a | **35** |

Smallest duration per row is bold.

## Timing Details

| Profile | Dataset | Cities | Samples | Step | Duration (ms) |
| --- | --- | ---: | ---: | --- | ---: |
| cpu | World_1M | 498 | 72 | dataset-load | 209 |
| cpu | World_1M | 498 | 72 | static-precompute | 139 |
| cpu | World_1M | 498 | 72 | dynamic-precompute | 3 |
| cpu | World_1M | 498 | 72 | raw-cones | 50 |
| cpu | World_1M | 498 | 72 | intersections | 19920 |
| cpu | World_1M | 498 | 72 | final-cones | 20 |
| webgl2-fast | World_1M | 498 | 72 | dataset-load | 150 |
| webgl2-fast | World_1M | 498 | 72 | raw-prepare | 30 |
| webgl2-fast | World_1M | 498 | 72 | raw-dispatch-readback | 56 |
| webgl2-fast | World_1M | 498 | 72 | intersections-prepare | 14 |
| webgl2-fast | World_1M | 498 | 72 | intersections-dispatch-readback | 96 |
| webgl2-fast | World_1M | 498 | 72 | final-prepare | 17 |
| webgl2-fast | World_1M | 498 | 72 | final-dispatch-readback | 57 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | dataset-load | 192 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-prepare | 15 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-dispatch-readback | 74 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-prepare | 19 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-dispatch-readback | 64 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | dataset-load | 162 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-prepare | 12 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-dispatch-readback | 35 |

## Summary

- cpu: 20341 ms total
- webgl2-fast: 420 ms total
- webgl2-combined-raw-inter: 364 ms total
- webgl2-combined-raw-final: 209 ms total

### Correctness

| Profile | UV error | Raw rim (m) | Cis rim (m) | Dist (m) | Metadata |
| --- | ---: | ---: | ---: | ---: | ---: |
| webgl2-fast | 6.437e-6 | 0.500 | 34.250 | 40.188 | ✓ |
| webgl2-combined-raw-inter | 6.437e-6 | 0.500 | 34.250 | 40.188 | ✓ |
| webgl2-combined-raw-final | 6.437e-6 | 0.000 | 0.000 | 0.000 | n/a |