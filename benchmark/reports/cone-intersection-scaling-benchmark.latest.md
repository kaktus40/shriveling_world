# Cone Intersection Scaling Benchmark (Oracle)

Measures oracle CPU intersection time across city count, sample count (angular resolution), and neighbor limit.


## Inputs

| Dataset | Year | Cone length (m) | Sector count | Shape |
| --- | ---: | ---: | ---: | --- |
| World_1M | 2020 | 400000 | 4 | road |

## Parameter Grid

| City counts | 250 |
| Sample counts | 36, 72, 180, 360 |
| Neighbor limits | 32, 100 |

## Results

| Cities | Samples | Neighbor limit | Oracle (ms) |
| ---: | ---: | ---: | ---: |
| 250 | 36 | 32 | 308 ms |
| 250 | 72 | 32 | 997 ms |
| 250 | 180 | 32 | 5,927 ms |
| 250 | 360 | 32 | 25,957 ms |
| 250 | 36 | 100 | 801 ms |
| 250 | 72 | 100 | 3,228 ms |
| 250 | 180 | 100 | 19,664 ms |
| 250 | 360 | 100 | 76,752 ms |
