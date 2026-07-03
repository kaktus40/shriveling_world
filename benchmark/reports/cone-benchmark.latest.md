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
| dataset-load | 210 | **161** | 200 | 266 | 173 |
| static-precompute | **143** | n/a | n/a | n/a | n/a |
| dynamic-precompute | **2** | n/a | n/a | n/a | n/a |
| raw-cones | **49** | n/a | n/a | n/a | n/a |
| intersections | **19289** | n/a | n/a | n/a | n/a |
| final-cones | **19** | n/a | n/a | n/a | n/a |
| raw-prepare | n/a | 26 | n/a | n/a | **6** |
| raw-dispatch-readback | n/a | 62 | n/a | n/a | **49** |
| intersections-prepare | n/a | 16 | n/a | n/a | **5** |
| intersections-dispatch-readback | n/a | **86** | n/a | n/a | 144 |
| final-prepare | n/a | 19 | **15** | n/a | 18 |
| final-dispatch-readback | n/a | 77 | **52** | n/a | 65 |
| combined-raw-intersections-prepare | n/a | n/a | **12** | n/a | n/a |
| combined-raw-intersections-dispatch-readback | n/a | n/a | **53** | n/a | n/a |
| combined-raw-final-prepare | n/a | n/a | n/a | **11** | n/a |
| combined-raw-final-dispatch-readback | n/a | n/a | n/a | **30** | n/a |

Smallest duration per row is bold.

## Timing Details

| Profile | Dataset | Cities | Samples | Step | Duration (ms) |
| --- | --- | ---: | ---: | --- | ---: |
| cpu | World_1M | 498 | 72 | dataset-load | 210 |
| cpu | World_1M | 498 | 72 | static-precompute | 143 |
| cpu | World_1M | 498 | 72 | dynamic-precompute | 2 |
| cpu | World_1M | 498 | 72 | raw-cones | 49 |
| cpu | World_1M | 498 | 72 | intersections | 19289 |
| cpu | World_1M | 498 | 72 | final-cones | 19 |
| webgl2-fast | World_1M | 498 | 72 | dataset-load | 161 |
| webgl2-fast | World_1M | 498 | 72 | raw-prepare | 26 |
| webgl2-fast | World_1M | 498 | 72 | raw-dispatch-readback | 62 |
| webgl2-fast | World_1M | 498 | 72 | intersections-prepare | 16 |
| webgl2-fast | World_1M | 498 | 72 | intersections-dispatch-readback | 86 |
| webgl2-fast | World_1M | 498 | 72 | final-prepare | 19 |
| webgl2-fast | World_1M | 498 | 72 | final-dispatch-readback | 77 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | dataset-load | 200 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-prepare | 12 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-dispatch-readback | 53 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-prepare | 15 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-dispatch-readback | 52 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | dataset-load | 266 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-prepare | 11 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-dispatch-readback | 30 |
| webgpu | World_1M | 498 | 72 | dataset-load | 173 |
| webgpu | World_1M | 498 | 72 | raw-prepare | 6 |
| webgpu | World_1M | 498 | 72 | raw-dispatch-readback | 49 |
| webgpu | World_1M | 498 | 72 | intersections-prepare | 5 |
| webgpu | World_1M | 498 | 72 | intersections-dispatch-readback | 144 |
| webgpu | World_1M | 498 | 72 | final-prepare | 18 |
| webgpu | World_1M | 498 | 72 | final-dispatch-readback | 65 |

## Summary

- cpu: 19712 ms total
- webgl2-fast: 447 ms total
- webgl2-combined-raw-inter: 332 ms total
- webgl2-combined-raw-final: 307 ms total
- webgpu: 460 ms total

### Correctness

| Profile | UV error | Raw rim (m) | Cis rim (m) | Dist (m) | Metadata |
| --- | ---: | ---: | ---: | ---: | ---: |
| webgl2-fast | 4.828e-6 | 0.500 | 14.375 | 20.563 | ✓ |
| webgl2-combined-raw-inter | 4.828e-6 | 0.500 | 14.375 | 20.563 | ✓ |
| webgl2-combined-raw-final | 4.828e-6 | 0.000 | 0.000 | 0.000 | n/a |
| webgpu | 2.027e-6 | 0.500 | 12.750 | 15.969 | ✓ |