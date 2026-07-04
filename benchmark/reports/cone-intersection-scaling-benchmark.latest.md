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
| 250 | 36 | 32 | **288** | 1474 | 0.000 | oracle |
| 250 | 72 | 32 | **1004** | 4069 | 0.000 | oracle |
| 250 | 180 | 32 | **5922** | 18258 | 0.000 | oracle |
| 250 | 360 | 32 | **25702** | 62530 | 0.000 | oracle |
| 250 | 36 | 100 | **785** | 3583 | 0.000 | oracle |
| 250 | 72 | 100 | **2918** | 12359 | 0.000 | oracle |
| 250 | 180 | 100 | **18137** | 54294 | 0.000 | oracle |
| 250 | 360 | 100 | **69464** | 187885 | 0.000 | oracle |
