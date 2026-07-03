# Cone Intersection Algorithm Benchmark

## Inputs

| Dataset | Cities | Edges | Dataset years | Tested years | Angular precision | Samples | Cone length (m) | Sector count | Neighbor limit | Shape |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| World_1M | 498 | 2987 | 17 | 2010, 2015, 2020, 2025, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | road |

## Step Matrix

| Step | oracle | symmetric-order | alpha-aware-order | alpha-aware-block-pruned |
| --- | ---: | ---: | ---: | ---: |
| static-precompute | **132** | **132** | **132** | **132** |
| dynamic-precompute | **1** | **1** | **1** | **1** |
| raw-cones | **39** | **39** | **39** | **39** |
| intersections | **18978** | 43883 | 75955 | 78432 |

Smallest duration per row is bold.

## Summary

| Algorithm | Total intersections (ms) | Avg/year (ms) | Max ciseled rim error (m) |
| --- | ---: | ---: | ---: |
| oracle | 18978 | 3795.6 | 0.000 |
| symmetric-order | 43883 | 8776.6 | 0.000 |
| alpha-aware-order | 75955 | 15191.0 | 0.000 |
| alpha-aware-block-pruned | 78432 | 15686.4 | 0.000 |

## Per Year

| Year | oracle | symmetric-order | alpha-aware-order | alpha-aware-block-pruned |
| ---: | ---: | ---: | ---: | ---: |
| 2010 | **3766** | 8580 | 15072 | 15353 |
| 2015 | **3689** | 8532 | 15302 | 15251 |
| 2020 | **3645** | 8448 | 15146 | 15478 |
| 2025 | **4133** | 9839 | 15134 | 16446 |
| 2030 | **3745** | 8484 | 15301 | 15904 |
