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
| dataset-load | 240 | 168 | 165 | 272 | **149** |
| static-precompute | **142** | n/a | n/a | n/a | n/a |
| dynamic-precompute | **2** | n/a | n/a | n/a | n/a |
| raw-cones | **41** | n/a | n/a | n/a | n/a |
| intersections | **18382** | n/a | n/a | n/a | n/a |
| final-cones | **14** | n/a | n/a | n/a | n/a |
| raw-prepare | n/a | 18 | n/a | n/a | **8** |
| raw-dispatch-readback | n/a | **36** | n/a | n/a | 171 |
| intersections-prepare | n/a | 10 | n/a | n/a | **2** |
| intersections-dispatch-readback | n/a | 58 | n/a | n/a | **52** |
| final-prepare | n/a | **12** | 23 | n/a | 15 |
| final-dispatch-readback | n/a | **56** | 82 | n/a | 65 |
| combined-raw-intersections-prepare | n/a | n/a | **17** | n/a | n/a |
| combined-raw-intersections-dispatch-readback | n/a | n/a | **50** | n/a | n/a |
| combined-raw-final-prepare | n/a | n/a | n/a | **25** | n/a |
| combined-raw-final-dispatch-readback | n/a | n/a | n/a | **53** | n/a |

Smallest duration per row is bold.

## Timing Details

| Profile | Dataset | Cities | Samples | Step | Duration (ms) |
| --- | --- | ---: | ---: | --- | ---: |
| cpu | World_1M | 498 | 72 | dataset-load | 240 |
| cpu | World_1M | 498 | 72 | static-precompute | 142 |
| cpu | World_1M | 498 | 72 | dynamic-precompute | 2 |
| cpu | World_1M | 498 | 72 | raw-cones | 41 |
| cpu | World_1M | 498 | 72 | intersections | 18382 |
| cpu | World_1M | 498 | 72 | final-cones | 14 |
| webgl2-fast | World_1M | 498 | 72 | dataset-load | 168 |
| webgl2-fast | World_1M | 498 | 72 | raw-prepare | 18 |
| webgl2-fast | World_1M | 498 | 72 | raw-dispatch-readback | 36 |
| webgl2-fast | World_1M | 498 | 72 | intersections-prepare | 10 |
| webgl2-fast | World_1M | 498 | 72 | intersections-dispatch-readback | 58 |
| webgl2-fast | World_1M | 498 | 72 | final-prepare | 12 |
| webgl2-fast | World_1M | 498 | 72 | final-dispatch-readback | 56 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | dataset-load | 165 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-prepare | 17 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-dispatch-readback | 50 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-prepare | 23 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-dispatch-readback | 82 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | dataset-load | 272 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-prepare | 25 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-dispatch-readback | 53 |
| webgpu | World_1M | 498 | 72 | dataset-load | 149 |
| webgpu | World_1M | 498 | 72 | raw-prepare | 8 |
| webgpu | World_1M | 498 | 72 | raw-dispatch-readback | 171 |
| webgpu | World_1M | 498 | 72 | intersections-prepare | 2 |
| webgpu | World_1M | 498 | 72 | intersections-dispatch-readback | 52 |
| webgpu | World_1M | 498 | 72 | final-prepare | 15 |
| webgpu | World_1M | 498 | 72 | final-dispatch-readback | 65 |

## Summary

- cpu: 18821 ms total
- webgl2-fast: 358 ms total
- webgl2-combined-raw-inter: 337 ms total
- webgl2-combined-raw-final: 350 ms total
- webgpu: 462 ms total

### Correctness

| Profile | UV error | Raw rim (m) | Cis rim (m) | Dist (m) | Metadata |
| --- | ---: | ---: | ---: | ---: | ---: |
| webgl2-fast | 4.828e-6 | 0.500 | 14.375 | 20.563 | ✓ |
| webgl2-combined-raw-inter | 4.828e-6 | 0.500 | 14.375 | 20.563 | ✓ |
| webgl2-combined-raw-final | 4.828e-6 | 0.000 | 0.000 | 0.000 | n/a |
| webgpu | 2.027e-6 | 0.500 | 12.750 | 15.969 | ✓ |