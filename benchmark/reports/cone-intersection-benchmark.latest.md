# Cone Intersection Algorithm Benchmark

Neighbor limit range: 36 (1 neighbor per 10°) to 100+ (dense urban cluster). Current benchmark uses 64 (neighbor per ~5.6°).

## Inputs

| Dataset | Cities | Edges | Dataset years | Tested years | Angular precision | Samples | Cone length (m) | Sector count | Neighbor limit | Shape |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| World_1M | 498 | 2987 | 111 | 2026, 2027, 2028, 2029, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | road |

## Step Matrix

| Step | oracle | symmetric-order | alpha-aware-order | alpha-aware-block-pruned |
| --- | ---: | ---: | ---: | ---: |
| static-precompute | **213** | **213** | **213** | **213** |
| dynamic-precompute | **3** | **3** | **3** | **3** |
| raw-cones | **35** | **35** | **35** | **35** |
| intersections | **18371** | 43483 | 74837 | 74058 |

Smallest duration per row is bold.

## Summary

| Algorithm | Total intersections (ms) | Avg/year (ms) | Max ciseled rim error (m) |
| --- | ---: | ---: | ---: |
| oracle | 18371 | 3674.2 | 0.000 |
| symmetric-order | 43483 | 8696.6 | 0.000 |
| alpha-aware-order | 74837 | 14967.4 | 0.000 |
| alpha-aware-block-pruned | 74058 | 14811.6 | 0.000 |

## Per Year

| Year | oracle | symmetric-order | alpha-aware-order | alpha-aware-block-pruned |
| ---: | ---: | ---: | ---: | ---: |
| 2026 | **3604** | 8268 | 14858 | 15086 |
| 2027 | **3620** | 8292 | 15024 | 15375 |
| 2028 | **3603** | 8438 | 14355 | 14865 |
| 2029 | **4127** | 10076 | 14719 | 14452 |
| 2030 | **3417** | 8409 | 15881 | 14280 |
