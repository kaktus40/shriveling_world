# Phase 2 Synthetic Cone Benchmark

Measures the total delay from dynamic alpha computation to Babylon-ready cone vertices/UVs on the 5000-city synthetic dataset.

Dataset: synthetic-5000
Cities: 5000
Edges: 175065
Years: 2000, 2004, 2008, 2012, 2016
Cone lengths: 1000 km, 3000 km, 6000 km
Profiles: heuristic SL32, heuristic SL50, heuristic SL360, exhaustive SL360
Angular precision: 1° (360 rays/city)
Neighbor limit: 100
Shape: complex
Restriction mode: country-and-cones
Attenuation radians: 0.2617993878

## Cone Length 1000 km

| Step | heuristic SL32 | heuristic SL50 | heuristic SL360 | exhaustive SL360 |
| --- | ---: | ---: | ---: | ---: |
| alpha-precompute | 17.8 ± 1.6 ms [16..20] | 7.4 ± 0.5 ms [7..8] | 7.0 ± 0.0 ms [7..7] | 6.8 ± 0.4 ms [6..7] |
| raw-cones | 3514.8 ± 104.2 ms [3346..3672] | 3288.6 ± 124.6 ms [3099..3412] | 3359.6 ± 93.7 ms [3233..3470] | 3318.2 ± 90.4 ms [3212..3438] |
| intersections | 109.0 ± 31.3 ms [75..157] | 97.0 ± 16.0 ms [82..119] | 112.0 ± 11.4 ms [90..123] | 98.4 ± 23.2 ms [76..128] |
| final-vertices | 516.8 ± 21.9 ms [488..547] | 475.4 ± 23.4 ms [454..518] | 495.4 ± 32.9 ms [437..534] | 494.6 ± 14.5 ms [483..523] |
| total | 4158.4 ± 99.7 ms [4022..4300] | 3868.4 ± 114.1 ms [3732..4003] | 3974.0 ± 94.8 ms [3842..4110] | 3918.0 ± 89.5 ms [3818..4028] |

## Cone Length 3000 km

| Step | heuristic SL32 | heuristic SL50 | heuristic SL360 | exhaustive SL360 |
| --- | ---: | ---: | ---: | ---: |
| alpha-precompute | 7.0 ± 0.0 ms [7..7] | 7.2 ± 0.4 ms [7..8] | 7.0 ± 0.0 ms [7..7] | 7.0 ± 0.0 ms [7..7] |
| raw-cones | 3371.6 ± 112.3 ms [3240..3516] | 3355.0 ± 116.6 ms [3211..3527] | 3345.8 ± 121.2 ms [3244..3561] | 3377.0 ± 126.5 ms [3255..3574] |
| intersections | 95.8 ± 17.1 ms [75..119] | 106.2 ± 17.6 ms [82..125] | 97.4 ± 22.0 ms [73..127] | 108.4 ± 21.5 ms [76..130] |
| final-vertices | 499.2 ± 20.2 ms [477..537] | 498.2 ± 27.4 ms [472..550] | 505.2 ± 39.1 ms [440..538] | 504.0 ± 28.3 ms [480..546] |
| total | 3973.6 ± 90.0 ms [3864..4102] | 3966.6 ± 127.2 ms [3789..4124] | 3955.4 ± 148.6 ms [3785..4179] | 3996.4 ± 108.7 ms [3876..4152] |

## Cone Length 6000 km

| Step | heuristic SL32 | heuristic SL50 | heuristic SL360 | exhaustive SL360 |
| --- | ---: | ---: | ---: | ---: |
| alpha-precompute | 7.2 ± 0.4 ms [7..8] | 7.2 ± 0.4 ms [7..8] | 7.0 ± 0.0 ms [7..7] | 7.2 ± 0.4 ms [7..8] |
| raw-cones | 3410.0 ± 73.0 ms [3270..3481] | 3325.2 ± 93.5 ms [3235..3445] | 3353.2 ± 87.9 ms [3274..3468] | 3332.8 ± 83.2 ms [3237..3449] |
| intersections | 97.8 ± 17.1 ms [80..120] | 116.0 ± 20.9 ms [75..131] | 95.0 ± 20.7 ms [74..125] | 91.6 ± 17.9 ms [76..114] |
| final-vertices | 521.4 ± 34.5 ms [457..559] | 494.6 ± 38.3 ms [444..539] | 501.6 ± 32.5 ms [473..565] | 500.8 ± 6.6 ms [490..510] |
| total | 4036.4 ± 86.3 ms [3878..4133] | 3943.0 ± 103.9 ms [3836..4108] | 3956.8 ± 73.3 ms [3846..4055] | 3932.4 ± 105.5 ms [3820..4080] |


## Notes

- Heuristic treatment runs are swept at stabilityLimit=32, 50, and 360.
- Exhaustive treatment runs use stabilityLimit=360.
- The timing window starts at dynamic alpha computation and ends after final Babylon-ready cone buffers are read back.
- Dataset loading and static-town setup are excluded from the measured window.
- Cone length affects raw-cones, intersections, and final-vertices. It is swept explicitly to expose scaling.

