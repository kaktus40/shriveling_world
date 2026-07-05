# Cone Intersection Algorithm Benchmark

Neighbor limit range: 36 (1 neighbor per 10°) to 100+ (dense urban cluster). Current benchmark uses 64 (neighbor per ~5.6°).

## Inputs

| Dataset | Cities | Edges | Dataset years | Tested years | Angular precision | Samples | Cone length (m) | Sector count | Neighbor limit | Shape |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| World_1M | 498 | 2987 | 111 | 2026, 2027, 2028, 2029, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | road |

## Step Matrix

| Step | oracle |
| --- | ---: |
| static-precompute | **216** |
| dynamic-precompute | **4** |
| raw-cones | **39** |
| intersections | **19366** |

Smallest duration per row is bold.

## Summary

| Algorithm | Total intersections (ms) | Avg/year (ms) | Max ciseled rim error (m) |
| --- | ---: | ---: | ---: |
| oracle | 19366 | 3873.2 | 0.000 |

## Per Year

| Year | oracle |
| ---: | ---: |
| 2026 | **3771** |
| 2027 | **3885** |
| 2028 | **3940** |
| 2029 | **4089** |
| 2030 | **3681** |
