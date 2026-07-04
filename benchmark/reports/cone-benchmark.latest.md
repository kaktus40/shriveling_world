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
| dataset-load | 195 | **125** | 199 | 158 |
| static-precompute | **134** | n/a | n/a | n/a |
| dynamic-precompute | **3** | n/a | n/a | n/a |
| raw-cones | **48** | n/a | n/a | n/a |
| intersections | **20009** | n/a | n/a | n/a |
| final-cones | **19** | n/a | n/a | n/a |
| raw-prepare | n/a | **22** | n/a | n/a |
| raw-dispatch-readback | n/a | **49** | n/a | n/a |
| intersections-prepare | n/a | **14** | n/a | n/a |
| intersections-dispatch-readback | n/a | **101** | n/a | n/a |
| final-prepare | n/a | **12** | 22 | n/a |
| final-dispatch-readback | n/a | **69** | **69** | n/a |
| combined-raw-intersections-prepare | n/a | n/a | **25** | n/a |
| combined-raw-intersections-dispatch-readback | n/a | n/a | **73** | n/a |
| combined-raw-final-prepare | n/a | n/a | n/a | **23** |
| combined-raw-final-dispatch-readback | n/a | n/a | n/a | **48** |

Smallest duration per row is bold.

## Timing Details

| Profile | Dataset | Cities | Samples | Step | Duration (ms) |
| --- | --- | ---: | ---: | --- | ---: |
| cpu | World_1M | 498 | 72 | dataset-load | 195 |
| cpu | World_1M | 498 | 72 | static-precompute | 134 |
| cpu | World_1M | 498 | 72 | dynamic-precompute | 3 |
| cpu | World_1M | 498 | 72 | raw-cones | 48 |
| cpu | World_1M | 498 | 72 | intersections | 20009 |
| cpu | World_1M | 498 | 72 | final-cones | 19 |
| webgl2-fast | World_1M | 498 | 72 | dataset-load | 125 |
| webgl2-fast | World_1M | 498 | 72 | raw-prepare | 22 |
| webgl2-fast | World_1M | 498 | 72 | raw-dispatch-readback | 49 |
| webgl2-fast | World_1M | 498 | 72 | intersections-prepare | 14 |
| webgl2-fast | World_1M | 498 | 72 | intersections-dispatch-readback | 101 |
| webgl2-fast | World_1M | 498 | 72 | final-prepare | 12 |
| webgl2-fast | World_1M | 498 | 72 | final-dispatch-readback | 69 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | dataset-load | 199 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-prepare | 25 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-dispatch-readback | 73 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-prepare | 22 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-dispatch-readback | 69 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | dataset-load | 158 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-prepare | 23 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-dispatch-readback | 48 |

## Summary

- cpu: 20408 ms total
- webgl2-fast: 392 ms total
- webgl2-combined-raw-inter: 388 ms total
- webgl2-combined-raw-final: 229 ms total

### Correctness

| Profile | UV error | Raw rim (m) | Cis rim (m) | Dist (m) | Metadata |
| --- | ---: | ---: | ---: | ---: | ---: |
| webgl2-fast | 2.861e-6 | 0.500 | 14.375 | 20.563 | ✓ |
| webgl2-combined-raw-inter | 2.861e-6 | 0.500 | 14.375 | 20.563 | ✓ |
| webgl2-combined-raw-final | 2.861e-6 | 0.000 | 0.000 | 0.000 | n/a |