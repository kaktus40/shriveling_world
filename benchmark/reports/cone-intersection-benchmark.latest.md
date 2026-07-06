# Cone Intersection Algorithm Benchmark

Neighbor limit range: 36 (1 neighbor per 10°) to 100+ (dense urban cluster). Current benchmark uses 64 (neighbor per ~5.6°).

## Inputs

| Dataset | Cities | Edges | Dataset years | Tested years | Angular precision | Samples | Cone length (m) | Sector count | Neighbor limit | Shape |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| World_1M | 498 | 2987 | 111 | 2026, 2027, 2028, 2029, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | road |

## Step Matrix

| Step | oracle |
| --- | ---: |
| static-precompute | **220** |
| dynamic-precompute | **3** |
| raw-cones | **39** |
| intersections | **19814** |

Smallest duration per row is bold.

## Summary

| Algorithm | Total intersections (ms) | Avg/year (ms) | Max ciseled rim error (m) |
| --- | ---: | ---: | ---: |
| oracle | 19814 | 3962.8 | 0.000 |

## Per Year

| Year | oracle |
| ---: | ---: |
| 2026 | **3926** |
| 2027 | **3816** |
| 2028 | **3966** |
| 2029 | **4353** |
| 2030 | **3753** |
