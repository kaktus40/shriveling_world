# Cone Intersection Algorithm Benchmark

Neighbor limit range: 36 (1 neighbor per 10°) to 100+ (dense urban cluster). Current benchmark uses 64 (neighbor per ~5.6°).

## Inputs

| Dataset | Cities | Edges | Dataset years | Tested years | Angular precision | Samples | Cone length (m) | Sector count | Neighbor limit | Shape |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| World_1M | 498 | 2987 | 111 | 2026, 2027, 2028, 2029, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | road |

## Step Matrix

| Step | oracle |
| --- | ---: |
| static-precompute | **234** |
| dynamic-precompute | **2** |
| raw-cones | **39** |
| intersections | **18970** |

Smallest duration per row is bold.

## Summary

| Algorithm | Total intersections (ms) | Avg/year (ms) | Max ciseled rim error (m) |
| --- | ---: | ---: | ---: |
| oracle | 18970 | 3794.0 | 0.000 |

## Per Year

| Year | oracle |
| ---: | ---: |
| 2026 | **3731** |
| 2027 | **3703** |
| 2028 | **3745** |
| 2029 | **4151** |
| 2030 | **3640** |
