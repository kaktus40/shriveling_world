# Cone Intersection Algorithm Benchmark

Neighbor limit range: 36 (1 neighbor per 10°) to 100+ (dense urban cluster). Current benchmark uses 64 (neighbor per ~5.6°).

## Inputs

| Dataset | Cities | Edges | Dataset years | Tested years | Angular precision | Samples | Cone length (m) | Sector count | Neighbor limit | Shape |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| World_1M | 498 | 2987 | 17 | 2010, 2015, 2020, 2025, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | road |

## Step Matrix

| Step | oracle | symmetric-order | alpha-aware-order | alpha-aware-block-pruned |
| --- | ---: | ---: | ---: | ---: |
| static-precompute | **137** | **137** | **137** | **137** |
| dynamic-precompute | **3** | **3** | **3** | **3** |
| raw-cones | **40** | **40** | **40** | **40** |
| intersections | **19603** | 46042 | 79326 | 78486 |

Smallest duration per row is bold.

## Summary

| Algorithm | Total intersections (ms) | Avg/year (ms) | Max ciseled rim error (m) |
| --- | ---: | ---: | ---: |
| oracle | 19603 | 3920.6 | 0.000 |
| symmetric-order | 46042 | 9208.4 | 0.000 |
| alpha-aware-order | 79326 | 15865.2 | 0.000 |
| alpha-aware-block-pruned | 78486 | 15697.2 | 0.000 |

## Per Year

| Year | oracle | symmetric-order | alpha-aware-order | alpha-aware-block-pruned |
| ---: | ---: | ---: | ---: | ---: |
| 2010 | **3892** | 8946 | 15720 | 15751 |
| 2015 | **3937** | 8816 | 15458 | 15926 |
| 2020 | **3799** | 9048 | 15822 | 15668 |
| 2025 | **4121** | 10454 | 16741 | 15818 |
| 2030 | **3854** | 8778 | 15585 | 15323 |
