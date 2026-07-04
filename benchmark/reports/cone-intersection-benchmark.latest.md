# Cone Intersection Algorithm Benchmark

## Inputs

| Dataset | Cities | Edges | Dataset years | Tested years | Angular precision | Samples | Cone length (m) | Sector count | Neighbor limit | Shape |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| World_1M | 498 | 2987 | 17 | 2010, 2015, 2020, 2025, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | road |

## Step Matrix

| Step | oracle | symmetric-order | alpha-aware-order | alpha-aware-block-pruned |
| --- | ---: | ---: | ---: | ---: |
| static-precompute | **139** | **139** | **139** | **139** |
| dynamic-precompute | **2** | **2** | **2** | **2** |
| raw-cones | **39** | **39** | **39** | **39** |
| intersections | **19969** | 46503 | 80511 | 84004 |

Smallest duration per row is bold.

## Summary

| Algorithm | Total intersections (ms) | Avg/year (ms) | Max ciseled rim error (m) |
| --- | ---: | ---: | ---: |
| oracle | 19969 | 3993.8 | 0.000 |
| symmetric-order | 46503 | 9300.6 | 0.000 |
| alpha-aware-order | 80511 | 16102.2 | 0.000 |
| alpha-aware-block-pruned | 84004 | 16800.8 | 0.000 |

## Per Year

| Year | oracle | symmetric-order | alpha-aware-order | alpha-aware-block-pruned |
| ---: | ---: | ---: | ---: | ---: |
| 2010 | **4069** | 9042 | 16494 | 16740 |
| 2015 | **3937** | 9074 | 16149 | 16705 |
| 2020 | **3906** | 9141 | 15959 | 16587 |
| 2025 | **4321** | 10437 | 15883 | 16791 |
| 2030 | **3736** | 8809 | 16026 | 17181 |
