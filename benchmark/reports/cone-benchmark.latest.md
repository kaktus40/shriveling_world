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
| dataset-load | 213 | **128** | 136 | 146 |
| static-precompute | **153** | n/a | n/a | n/a |
| dynamic-precompute | **3** | n/a | n/a | n/a |
| raw-cones | **50** | n/a | n/a | n/a |
| intersections | **20183** | n/a | n/a | n/a |
| final-cones | **16** | n/a | n/a | n/a |
| raw-prepare | n/a | **16** | n/a | n/a |
| raw-dispatch-readback | n/a | **39** | n/a | n/a |
| intersections-prepare | n/a | **12** | n/a | n/a |
| intersections-dispatch-readback | n/a | **103** | n/a | n/a |
| final-prepare | n/a | **14** | 16 | n/a |
| final-dispatch-readback | n/a | 79 | **71** | n/a |
| combined-raw-intersections-prepare | n/a | n/a | **18** | n/a |
| combined-raw-intersections-dispatch-readback | n/a | n/a | **84** | n/a |
| combined-raw-final-prepare | n/a | n/a | n/a | **20** |
| combined-raw-final-dispatch-readback | n/a | n/a | n/a | **41** |

Smallest duration per row is bold.

## Timing Details

| Profile | Dataset | Cities | Samples | Step | Duration (ms) |
| --- | --- | ---: | ---: | --- | ---: |
| cpu | World_1M | 498 | 72 | dataset-load | 213 |
| cpu | World_1M | 498 | 72 | static-precompute | 153 |
| cpu | World_1M | 498 | 72 | dynamic-precompute | 3 |
| cpu | World_1M | 498 | 72 | raw-cones | 50 |
| cpu | World_1M | 498 | 72 | intersections | 20183 |
| cpu | World_1M | 498 | 72 | final-cones | 16 |
| webgl2-fast | World_1M | 498 | 72 | dataset-load | 128 |
| webgl2-fast | World_1M | 498 | 72 | raw-prepare | 16 |
| webgl2-fast | World_1M | 498 | 72 | raw-dispatch-readback | 39 |
| webgl2-fast | World_1M | 498 | 72 | intersections-prepare | 12 |
| webgl2-fast | World_1M | 498 | 72 | intersections-dispatch-readback | 103 |
| webgl2-fast | World_1M | 498 | 72 | final-prepare | 14 |
| webgl2-fast | World_1M | 498 | 72 | final-dispatch-readback | 79 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | dataset-load | 136 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-prepare | 18 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | combined-raw-intersections-dispatch-readback | 84 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-prepare | 16 |
| webgl2-combined-raw-inter | World_1M | 498 | 72 | final-dispatch-readback | 71 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | dataset-load | 146 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-prepare | 20 |
| webgl2-combined-raw-final | World_1M | 498 | 72 | combined-raw-final-dispatch-readback | 41 |

## Summary

- cpu: 20618 ms total
- webgl2-fast: 391 ms total
- webgl2-combined-raw-inter: 325 ms total
- webgl2-combined-raw-final: 207 ms total

### Correctness

| Profile | UV error | Raw rim (m) | Cis rim (m) | Dist (m) | Metadata |
| --- | ---: | ---: | ---: | ---: | ---: |
| webgl2-fast | 6.437e-6 | 0.500 | 34.250 | 40.188 | ✓ |
| webgl2-combined-raw-inter | 6.437e-6 | 0.500 | 34.250 | 40.188 | ✓ |
| webgl2-combined-raw-final | 6.437e-6 | 0.000 | 0.000 | 0.000 | n/a |