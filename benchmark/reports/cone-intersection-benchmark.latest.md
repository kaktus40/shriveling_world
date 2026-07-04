# Cone Intersection Algorithm Benchmark

Neighbor limit range: 36 (1 neighbor per 10°) to 100+ (dense urban cluster). Current benchmark uses 64 (neighbor per ~5.6°).

## Inputs

| Dataset | Cities | Edges | Dataset years | Tested years | Angular precision | Samples | Cone length (m) | Sector count | Neighbor limit | Shape |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| World_1M | 498 | 2987 | 17 | 2010, 2015, 2020, 2025, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | road |

## Step Matrix

| Step | oracle | symmetric-order | alpha-aware-order | alpha-aware-block-pruned |
| --- | ---: | ---: | ---: | ---: |
| static-precompute | **143** | **143** | **143** | **143** |
| dynamic-precompute | **3** | **3** | **3** | **3** |
| raw-cones | **39** | **39** | **39** | **39** |
| intersections | **20692** | 48265 | 83126 | 81505 |

Smallest duration per row is bold.

## Summary

| Algorithm | Total intersections (ms) | Avg/year (ms) | Max ciseled rim error (m) |
| --- | ---: | ---: | ---: |
| oracle | 20692 | 4138.4 | 0.000 |
| symmetric-order | 48265 | 9653.0 | 0.000 |
| alpha-aware-order | 83126 | 16625.2 | 0.000 |
| alpha-aware-block-pruned | 81505 | 16301.0 | 0.000 |

## Per Year

| Year | oracle | symmetric-order | alpha-aware-order | alpha-aware-block-pruned |
| ---: | ---: | ---: | ---: | ---: |
| 2010 | **4320** | 9350 | 16504 | 16459 |
| 2015 | **3998** | 9134 | 16556 | 16022 |
| 2020 | **3985** | 9291 | 16630 | 16506 |
| 2025 | **4457** | 11765 | 16382 | 16185 |
| 2030 | **3932** | 8725 | 17054 | 16333 |
