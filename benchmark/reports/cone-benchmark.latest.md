# Cone Pipeline Benchmark

## Inputs

| Profile | Dataset | Cities | Edges | Dataset years | Tested years | Angular precision | Samples | Cone length (m) | Sector count | Neighbor limit | Shape | Restriction |
| --- | --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| cpu | World_1M | 498 | 2987 | 17 | 2010, 2015, 2020, 2025, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | road | country-and-cones |
| webgl2-fast | World_1M | 498 | 2987 | 17 | 2010, 2015, 2020, 2025, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | road | country-and-cones |
| webgl2-combined-raw-inter | World_1M | 498 | 2987 | 17 | 2010, 2015, 2020, 2025, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | road | country-and-cones |
| webgl2-combined-raw-final | World_1M | 498 | 2987 | 17 | 2010, 2015, 2020, 2025, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | road | country-and-cones |
| webgpu | World_1M | 498 | 2987 | 17 | 2010, 2015, 2020, 2025, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | road | country-and-cones |

## Step Matrix

| Step | cpu | webgl2-fast | webgl2-combined-raw-inter | webgl2-combined-raw-final | webgpu |
| --- | ---: | ---: | ---: | ---: | ---: |
| dataset-load | 199 | 146 | **140** | 173 | 160 |
| static-precompute | **146** | n/a | n/a | n/a | n/a |
| dynamic-precompute | **1** | n/a | n/a | n/a | n/a |
| raw-cones | **36** | n/a | n/a | n/a | n/a |
| intersections | **20529** | n/a | n/a | n/a | n/a |
| final-cones | **21** | n/a | n/a | n/a | n/a |
| raw-prepare | n/a | 32 | n/a | n/a | **9** |
| raw-dispatch-readback | n/a | 48 | n/a | n/a | **45** |
| intersections-prepare | n/a | 14 | n/a | n/a | **7** |
| intersections-dispatch-readback | n/a | 109 | n/a | n/a | **75** |
| final-prepare | n/a | 14 | 16 | n/a | **12** |
| final-dispatch-readback | n/a | **68** | **68** | n/a | 84 |
| combined-raw-intersections-prepare | n/a | n/a | **11** | n/a | n/a |
| combined-raw-intersections-dispatch-readback | n/a | n/a | **75** | n/a | n/a |
| combined-raw-final-prepare | n/a | n/a | n/a | **18** | n/a |
| combined-raw-final-dispatch-readback | n/a | n/a | n/a | **49** | n/a |

Smallest duration per row is bold.

## Timing Details

| Profile | Dataset | Cities | Samples | Step | Duration (ms) |
| --- | --- | ---: | ---: | --- | ---: |
| cpu | World_1M | 498 | 72 | dataset-load | 199 |
| cpu | World_1M | 498 | 72 | static-precompute | 146 |
| cpu | World_1M | 498 | 72 | dynamic-precompute | 1 |
| cpu | World_1M | 498 | 72 | raw-cones | 36 |
| cpu | World_1M | 498 | 72 | intersections | 20529 |
| cpu | World_1M | 498 | 72 | final-cones | 21 |
| webgl2-fast | World_1M | 498 | 72 | dataset-load | 146 |
| webgl2-fast | World_1M | 498 | 72 | raw-prepare | 32 |
| webgl2-fast | World_1M | 498 | 72 | raw-dispatch-readback | 48 |
| webgl2-fast | World_1M | 498 | 72 | intersections-prepare | 14 |
| webgl2-fast | World_1M | 498 | 72 | intersections-dispatch-readback | 109 |
| webgl2-fast | World_1M | 498 | 72 | final-prepare | 14 |
| webgl2-fast | World_1M | 498 | 72 | final-dispatch-readback | 68 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | dataset-load | 140 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-prepare | 11 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-dispatch-readback | 75 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-prepare | 16 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-dispatch-readback | 68 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | dataset-load | 173 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-prepare | 18 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-dispatch-readback | 49 |
| webgpu | World_1M | 498 | 72 | dataset-load | 160 |
| webgpu | World_1M | 498 | 72 | raw-prepare | 9 |
| webgpu | World_1M | 498 | 72 | raw-dispatch-readback | 45 |
| webgpu | World_1M | 498 | 72 | intersections-prepare | 7 |
| webgpu | World_1M | 498 | 72 | intersections-dispatch-readback | 75 |
| webgpu | World_1M | 498 | 72 | final-prepare | 12 |
| webgpu | World_1M | 498 | 72 | final-dispatch-readback | 84 |

## Summary

- cpu: 20932 ms total
- webgl2-fast: 431 ms total
- webgl2-combined-raw-inter: 310 ms total
- webgl2-combined-raw-final: 240 ms total
- webgpu: 392 ms total

### Correctness

| Profile | UV error | Raw rim (m) | Cis rim (m) | Dist (m) | Metadata |
| --- | ---: | ---: | ---: | ---: | ---: |
| webgl2-fast | 4.828e-6 | 0.500 | 14.375 | 20.563 | ✓ |
| webgl2-combined-raw-inter | 4.828e-6 | 0.500 | 14.375 | 20.563 | ✓ |
| webgl2-combined-raw-final | 4.828e-6 | 0.000 | 0.000 | 0.000 | n/a |
| webgpu | 2.027e-6 | 0.500 | 12.750 | 15.969 | ✓ |