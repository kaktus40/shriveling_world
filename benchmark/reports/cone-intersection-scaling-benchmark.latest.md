# Cone Intersection Scaling Benchmark

Scans city count, sample count (angular resolution) and neighbor limit to find the

crossover point where the block-pruned algorithm becomes faster than the oracle.


## Inputs

| Dataset | Cities tested | Edges | Year | Cone length (m) | Sector count | Shape |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| World_1M | 250 | 2987 | 2020 | 400000 | 4 | road |

## Parameter Grid

| Neighborhood | Samples (angular precision) |	|	

| --- | ---: |

| City counts | 250 |

| Sample counts | 36, 72, 180, 360 |

| Neighbor limits | 32, 100 |


## Results


| Cities | Samples | Neighbor limit | Oracle (ms) | Block-pruned (ms) | Error (m) | Winner |
| ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 250 | 36 | 32 | **305** | 1395 | 0.000 | oracle |
| 250 | 72 | 32 | **1100** | 4267 | 0.000 | oracle |
| 250 | 180 | 32 | **6185** | 19482 | 0.000 | oracle |
| 250 | 360 | 32 | **26320** | 61664 | 0.000 | oracle |
| 250 | 36 | 100 | **809** | 3627 | 0.000 | oracle |
| 250 | 72 | 100 | **3011** | 12427 | 0.000 | oracle |
| 250 | 180 | 100 | **18239** | 56223 | 0.000 | oracle |
| 250 | 360 | 100 | **71218** | 193011 | 0.000 | oracle |
