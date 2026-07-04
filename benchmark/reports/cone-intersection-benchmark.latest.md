# Cone Intersection Algorithm Benchmark

Neighbor limit range: 36 (1 neighbor per 10°) to 100+ (dense urban cluster). Current benchmark uses 64 (neighbor per ~5.6°).

## Inputs

| Dataset | Cities | Edges | Dataset years | Tested years | Angular precision | Samples | Cone length (m) | Sector count | Neighbor limit | Shape |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| World_1M | 498 | 2987 | 17 | 2010, 2015, 2020, 2025, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | road |

## Step Matrix

| Step | oracle | symmetric-order | alpha-aware-order | alpha-aware-block-pruned |
| --- | ---: | ---: | ---: | ---: |
| static-precompute | **177** | **177** | **177** | **177** |
| dynamic-precompute | **3** | **3** | **3** | **3** |
| raw-cones | **42** | **42** | **42** | **42** |
| intersections | **19929** | 45996 | 81553 | 80198 |

Smallest duration per row is bold.

## Summary

| Algorithm | Total intersections (ms) | Avg/year (ms) | Max ciseled rim error (m) |
| --- | ---: | ---: | ---: |
| oracle | 19929 | 3985.8 | 0.000 |
| symmetric-order | 45996 | 9199.2 | 0.000 |
| alpha-aware-order | 81553 | 16310.6 | 0.000 |
| alpha-aware-block-pruned | 80198 | 16039.6 | 0.000 |

## Per Year

| Year | oracle | symmetric-order | alpha-aware-order | alpha-aware-block-pruned |
| ---: | ---: | ---: | ---: | ---: |
| 2010 | **3916** | 8971 | 16004 | 16201 |
| 2015 | **3921** | 8852 | 16335 | 16278 |
| 2020 | **3994** | 8999 | 16402 | 15891 |
| 2025 | **4319** | 10309 | 16434 | 15871 |
| 2030 | **3779** | 8865 | 16378 | 15957 |
