# Phase 2 Synthetic Cone Benchmark

Cone-only benchmark on the synthetic 5000-city dataset. Dataset key is intentionally omitted from the report.

Cities: 5000
Edges: 175065
Years: 2000, 2004, 2008, 2012, 2016
Azimuth samples: 360
Sector count: 36
Neighbor limit: 100
Cone lengths: 2000000, 4000000, 7000000
Attenuation radians: 0.2617993877991494
Restriction mode: country-and-cones
Profiles: webgl2, webgpu
Treatments: bidirectional SL32/50/180, exhaustive SL360

Note: each measured run is preceded by an unmeasured warmup pass; readbacks are executed for validation only and excluded from the timings.

## Raw Samples

| Year | Cone length | Profile | Algorithm | SL | Prep | Alpha | Raw cones | Intersections | Final cones | Total |
| ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2000 | 2,000,000 | webgl2 | bidirectional | 32 | 0 ms | 118 ms | 1,686 ms | 0 ms | 16 ms | 1,820 ms |
| 2000 | 2,000,000 | webgl2 | bidirectional | 50 | 0 ms | 122 ms | 1,574 ms | 0 ms | 16 ms | 1,712 ms |
| 2000 | 2,000,000 | webgl2 | bidirectional | 180 | 0 ms | 119 ms | 1,676 ms | 0 ms | 16 ms | 1,811 ms |
| 2000 | 2,000,000 | webgl2 | exhaustive | 360 | 0 ms | 119 ms | 1,626 ms | 0 ms | 18 ms | 1,763 ms |
| 2000 | 4,000,000 | webgl2 | bidirectional | 32 | 0 ms | 114 ms | 1,616 ms | 0 ms | 15 ms | 1,745 ms |
| 2000 | 4,000,000 | webgl2 | bidirectional | 50 | 0 ms | 113 ms | 1,718 ms | 0 ms | 16 ms | 1,847 ms |
| 2000 | 4,000,000 | webgl2 | bidirectional | 180 | 0 ms | 119 ms | 1,562 ms | 0 ms | 17 ms | 1,698 ms |
| 2000 | 4,000,000 | webgl2 | exhaustive | 360 | 0 ms | 120 ms | 1,571 ms | 0 ms | 12 ms | 1,703 ms |
| 2000 | 7,000,000 | webgl2 | bidirectional | 32 | 0 ms | 99 ms | 1,233 ms | 0 ms | 12 ms | 1,344 ms |
| 2000 | 7,000,000 | webgl2 | bidirectional | 50 | 0 ms | 98 ms | 1,230 ms | 0 ms | 14 ms | 1,342 ms |
| 2000 | 7,000,000 | webgl2 | bidirectional | 180 | 0 ms | 103 ms | 1,205 ms | 0 ms | 15 ms | 1,323 ms |
| 2000 | 7,000,000 | webgl2 | exhaustive | 360 | 0 ms | 99 ms | 1,269 ms | 0 ms | 15 ms | 1,383 ms |
| 2004 | 2,000,000 | webgl2 | bidirectional | 32 | 0 ms | 99 ms | 1,208 ms | 0 ms | 13 ms | 1,320 ms |
| 2004 | 2,000,000 | webgl2 | bidirectional | 50 | 0 ms | 95 ms | 1,278 ms | 0 ms | 12 ms | 1,385 ms |
| 2004 | 2,000,000 | webgl2 | bidirectional | 180 | 0 ms | 103 ms | 1,207 ms | 0 ms | 15 ms | 1,325 ms |
| 2004 | 2,000,000 | webgl2 | exhaustive | 360 | 0 ms | 99 ms | 1,232 ms | 0 ms | 14 ms | 1,345 ms |
| 2004 | 4,000,000 | webgl2 | bidirectional | 32 | 0 ms | 98 ms | 1,243 ms | 0 ms | 14 ms | 1,355 ms |
| 2004 | 4,000,000 | webgl2 | bidirectional | 50 | 0 ms | 96 ms | 1,201 ms | 0 ms | 15 ms | 1,312 ms |
| 2004 | 4,000,000 | webgl2 | bidirectional | 180 | 0 ms | 109 ms | 1,239 ms | 0 ms | 12 ms | 1,360 ms |
| 2004 | 4,000,000 | webgl2 | exhaustive | 360 | 0 ms | 98 ms | 1,253 ms | 0 ms | 15 ms | 1,366 ms |
| 2004 | 7,000,000 | webgl2 | bidirectional | 32 | 0 ms | 99 ms | 1,257 ms | 0 ms | 12 ms | 1,368 ms |
| 2004 | 7,000,000 | webgl2 | bidirectional | 50 | 0 ms | 97 ms | 1,259 ms | 0 ms | 15 ms | 1,371 ms |
| 2004 | 7,000,000 | webgl2 | bidirectional | 180 | 0 ms | 97 ms | 1,281 ms | 0 ms | 14 ms | 1,392 ms |
| 2004 | 7,000,000 | webgl2 | exhaustive | 360 | 0 ms | 108 ms | 1,250 ms | 0 ms | 14 ms | 1,372 ms |
| 2008 | 2,000,000 | webgl2 | bidirectional | 32 | 0 ms | 96 ms | 1,191 ms | 0 ms | 14 ms | 1,301 ms |
| 2008 | 2,000,000 | webgl2 | bidirectional | 50 | 0 ms | 100 ms | 1,260 ms | 0 ms | 13 ms | 1,373 ms |
| 2008 | 2,000,000 | webgl2 | bidirectional | 180 | 0 ms | 96 ms | 1,183 ms | 0 ms | 14 ms | 1,293 ms |
| 2008 | 2,000,000 | webgl2 | exhaustive | 360 | 0 ms | 94 ms | 1,265 ms | 0 ms | 14 ms | 1,373 ms |
| 2008 | 4,000,000 | webgl2 | bidirectional | 32 | 0 ms | 101 ms | 1,266 ms | 0 ms | 14 ms | 1,381 ms |
| 2008 | 4,000,000 | webgl2 | bidirectional | 50 | 0 ms | 105 ms | 1,266 ms | 0 ms | 14 ms | 1,385 ms |
| 2008 | 4,000,000 | webgl2 | bidirectional | 180 | 0 ms | 92 ms | 1,224 ms | 0 ms | 15 ms | 1,331 ms |
| 2008 | 4,000,000 | webgl2 | exhaustive | 360 | 0 ms | 93 ms | 1,176 ms | 0 ms | 15 ms | 1,284 ms |
| 2008 | 7,000,000 | webgl2 | bidirectional | 32 | 0 ms | 95 ms | 1,181 ms | 0 ms | 11 ms | 1,287 ms |
| 2008 | 7,000,000 | webgl2 | bidirectional | 50 | 0 ms | 96 ms | 1,235 ms | 0 ms | 14 ms | 1,345 ms |
| 2008 | 7,000,000 | webgl2 | bidirectional | 180 | 0 ms | 97 ms | 1,282 ms | 0 ms | 16 ms | 1,395 ms |
| 2008 | 7,000,000 | webgl2 | exhaustive | 360 | 0 ms | 99 ms | 1,242 ms | 0 ms | 12 ms | 1,353 ms |
| 2012 | 2,000,000 | webgl2 | bidirectional | 32 | 0 ms | 94 ms | 1,221 ms | 0 ms | 12 ms | 1,327 ms |
| 2012 | 2,000,000 | webgl2 | bidirectional | 50 | 0 ms | 89 ms | 1,231 ms | 0 ms | 12 ms | 1,332 ms |
| 2012 | 2,000,000 | webgl2 | bidirectional | 180 | 0 ms | 100 ms | 1,160 ms | 0 ms | 15 ms | 1,275 ms |
| 2012 | 2,000,000 | webgl2 | exhaustive | 360 | 0 ms | 96 ms | 1,240 ms | 0 ms | 12 ms | 1,348 ms |
| 2012 | 4,000,000 | webgl2 | bidirectional | 32 | 0 ms | 98 ms | 1,228 ms | 0 ms | 14 ms | 1,340 ms |
| 2012 | 4,000,000 | webgl2 | bidirectional | 50 | 0 ms | 90 ms | 1,219 ms | 0 ms | 14 ms | 1,323 ms |
| 2012 | 4,000,000 | webgl2 | bidirectional | 180 | 0 ms | 107 ms | 1,260 ms | 0 ms | 15 ms | 1,382 ms |
| 2012 | 4,000,000 | webgl2 | exhaustive | 360 | 0 ms | 91 ms | 1,221 ms | 0 ms | 12 ms | 1,324 ms |
| 2012 | 7,000,000 | webgl2 | bidirectional | 32 | 0 ms | 102 ms | 1,307 ms | 0 ms | 15 ms | 1,424 ms |
| 2012 | 7,000,000 | webgl2 | bidirectional | 50 | 0 ms | 88 ms | 1,238 ms | 0 ms | 15 ms | 1,341 ms |
| 2012 | 7,000,000 | webgl2 | bidirectional | 180 | 0 ms | 99 ms | 1,258 ms | 0 ms | 15 ms | 1,372 ms |
| 2012 | 7,000,000 | webgl2 | exhaustive | 360 | 0 ms | 98 ms | 1,158 ms | 0 ms | 14 ms | 1,270 ms |
| 2016 | 2,000,000 | webgl2 | bidirectional | 32 | 0 ms | 109 ms | 1,168 ms | 0 ms | 14 ms | 1,291 ms |
| 2016 | 2,000,000 | webgl2 | bidirectional | 50 | 0 ms | 91 ms | 1,270 ms | 0 ms | 11 ms | 1,372 ms |
| 2016 | 2,000,000 | webgl2 | bidirectional | 180 | 0 ms | 108 ms | 1,219 ms | 0 ms | 16 ms | 1,343 ms |
| 2016 | 2,000,000 | webgl2 | exhaustive | 360 | 0 ms | 102 ms | 1,271 ms | 0 ms | 15 ms | 1,388 ms |
| 2016 | 4,000,000 | webgl2 | bidirectional | 32 | 0 ms | 105 ms | 1,267 ms | 0 ms | 14 ms | 1,386 ms |
| 2016 | 4,000,000 | webgl2 | bidirectional | 50 | 0 ms | 92 ms | 1,254 ms | 0 ms | 12 ms | 1,358 ms |
| 2016 | 4,000,000 | webgl2 | bidirectional | 180 | 0 ms | 94 ms | 1,241 ms | 0 ms | 14 ms | 1,349 ms |
| 2016 | 4,000,000 | webgl2 | exhaustive | 360 | 0 ms | 95 ms | 1,261 ms | 0 ms | 12 ms | 1,368 ms |
| 2016 | 7,000,000 | webgl2 | bidirectional | 32 | 0 ms | 93 ms | 1,236 ms | 0 ms | 13 ms | 1,342 ms |
| 2016 | 7,000,000 | webgl2 | bidirectional | 50 | 0 ms | 92 ms | 1,297 ms | 0 ms | 15 ms | 1,404 ms |
| 2016 | 7,000,000 | webgl2 | bidirectional | 180 | 0 ms | 97 ms | 1,251 ms | 0 ms | 13 ms | 1,361 ms |
| 2016 | 7,000,000 | webgl2 | exhaustive | 360 | 0 ms | 99 ms | 1,244 ms | 0 ms | 12 ms | 1,355 ms |

## Duration Summary

| Profile | Algorithm | SL | Stage | Cone length | Min | Max | Mean | Std dev | Samples |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| webgl2 | bidirectional | 32 | pipelinePrepareMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | alphaPrecomputeMs | 2,000,000 | 94 ms | 118 ms | 103.2 ms | 9.02 ms | 5 |
| webgl2 | bidirectional | 32 | rawConesMs | 2,000,000 | 1,168 ms | 1,686 ms | 1,294.8 ms | 196.403 ms | 5 |
| webgl2 | bidirectional | 32 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | finalConesMs | 2,000,000 | 12 ms | 16 ms | 13.8 ms | 1.327 ms | 5 |
| webgl2 | bidirectional | 32 | totalMs | 2,000,000 | 1,291 ms | 1,820 ms | 1,411.8 ms | 204.507 ms | 5 |
| webgl2 | bidirectional | 50 | pipelinePrepareMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | alphaPrecomputeMs | 2,000,000 | 89 ms | 122 ms | 99.4 ms | 11.91 ms | 5 |
| webgl2 | bidirectional | 50 | rawConesMs | 2,000,000 | 1,231 ms | 1,574 ms | 1,322.6 ms | 126.702 ms | 5 |
| webgl2 | bidirectional | 50 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | finalConesMs | 2,000,000 | 11 ms | 16 ms | 12.8 ms | 1.72 ms | 5 |
| webgl2 | bidirectional | 50 | totalMs | 2,000,000 | 1,332 ms | 1,712 ms | 1,434.8 ms | 139.75 ms | 5 |
| webgl2 | bidirectional | 180 | pipelinePrepareMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | alphaPrecomputeMs | 2,000,000 | 96 ms | 119 ms | 105.2 ms | 7.935 ms | 5 |
| webgl2 | bidirectional | 180 | rawConesMs | 2,000,000 | 1,160 ms | 1,676 ms | 1,289 ms | 194.561 ms | 5 |
| webgl2 | bidirectional | 180 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | finalConesMs | 2,000,000 | 14 ms | 16 ms | 15.2 ms | 0.748 ms | 5 |
| webgl2 | bidirectional | 180 | totalMs | 2,000,000 | 1,275 ms | 1,811 ms | 1,409.4 ms | 202.201 ms | 5 |
| webgl2 | exhaustive | 360 | pipelinePrepareMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | alphaPrecomputeMs | 2,000,000 | 94 ms | 119 ms | 102 ms | 8.922 ms | 5 |
| webgl2 | exhaustive | 360 | rawConesMs | 2,000,000 | 1,232 ms | 1,626 ms | 1,326.8 ms | 150.316 ms | 5 |
| webgl2 | exhaustive | 360 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | finalConesMs | 2,000,000 | 12 ms | 18 ms | 14.6 ms | 1.96 ms | 5 |
| webgl2 | exhaustive | 360 | totalMs | 2,000,000 | 1,345 ms | 1,763 ms | 1,443.4 ms | 160.595 ms | 5 |
| webgl2 | bidirectional | 32 | pipelinePrepareMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | alphaPrecomputeMs | 4,000,000 | 98 ms | 114 ms | 103.2 ms | 5.98 ms | 5 |
| webgl2 | bidirectional | 32 | rawConesMs | 4,000,000 | 1,228 ms | 1,616 ms | 1,324 ms | 146.734 ms | 5 |
| webgl2 | bidirectional | 32 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | finalConesMs | 4,000,000 | 14 ms | 15 ms | 14.2 ms | 0.4 ms | 5 |
| webgl2 | bidirectional | 32 | totalMs | 4,000,000 | 1,340 ms | 1,745 ms | 1,441.4 ms | 152.733 ms | 5 |
| webgl2 | bidirectional | 50 | pipelinePrepareMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | alphaPrecomputeMs | 4,000,000 | 90 ms | 113 ms | 99.2 ms | 8.612 ms | 5 |
| webgl2 | bidirectional | 50 | rawConesMs | 4,000,000 | 1,201 ms | 1,718 ms | 1,331.6 ms | 194.61 ms | 5 |
| webgl2 | bidirectional | 50 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | finalConesMs | 4,000,000 | 12 ms | 16 ms | 14.2 ms | 1.327 ms | 5 |
| webgl2 | bidirectional | 50 | totalMs | 4,000,000 | 1,312 ms | 1,847 ms | 1,445 ms | 202.655 ms | 5 |
| webgl2 | bidirectional | 180 | pipelinePrepareMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | alphaPrecomputeMs | 4,000,000 | 92 ms | 119 ms | 104.2 ms | 10.028 ms | 5 |
| webgl2 | bidirectional | 180 | rawConesMs | 4,000,000 | 1,224 ms | 1,562 ms | 1,305.2 ms | 128.908 ms | 5 |
| webgl2 | bidirectional | 180 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | finalConesMs | 4,000,000 | 12 ms | 17 ms | 14.6 ms | 1.625 ms | 5 |
| webgl2 | bidirectional | 180 | totalMs | 4,000,000 | 1,331 ms | 1,698 ms | 1,424 ms | 137.993 ms | 5 |
| webgl2 | exhaustive | 360 | pipelinePrepareMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | alphaPrecomputeMs | 4,000,000 | 91 ms | 120 ms | 99.4 ms | 10.557 ms | 5 |
| webgl2 | exhaustive | 360 | rawConesMs | 4,000,000 | 1,176 ms | 1,571 ms | 1,296.4 ms | 140.516 ms | 5 |
| webgl2 | exhaustive | 360 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | finalConesMs | 4,000,000 | 12 ms | 15 ms | 13.2 ms | 1.47 ms | 5 |
| webgl2 | exhaustive | 360 | totalMs | 4,000,000 | 1,284 ms | 1,703 ms | 1,409 ms | 150.211 ms | 5 |
| webgl2 | bidirectional | 32 | pipelinePrepareMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | alphaPrecomputeMs | 7,000,000 | 93 ms | 102 ms | 97.6 ms | 3.2 ms | 5 |
| webgl2 | bidirectional | 32 | rawConesMs | 7,000,000 | 1,181 ms | 1,307 ms | 1,242.8 ms | 40.706 ms | 5 |
| webgl2 | bidirectional | 32 | intersectionsMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | finalConesMs | 7,000,000 | 11 ms | 15 ms | 12.6 ms | 1.356 ms | 5 |
| webgl2 | bidirectional | 32 | totalMs | 7,000,000 | 1,287 ms | 1,424 ms | 1,353 ms | 44.326 ms | 5 |
| webgl2 | bidirectional | 50 | pipelinePrepareMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | alphaPrecomputeMs | 7,000,000 | 88 ms | 98 ms | 94.2 ms | 3.709 ms | 5 |
| webgl2 | bidirectional | 50 | rawConesMs | 7,000,000 | 1,230 ms | 1,297 ms | 1,251.8 ms | 24.669 ms | 5 |
| webgl2 | bidirectional | 50 | intersectionsMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | finalConesMs | 7,000,000 | 14 ms | 15 ms | 14.6 ms | 0.49 ms | 5 |
| webgl2 | bidirectional | 50 | totalMs | 7,000,000 | 1,341 ms | 1,404 ms | 1,360.6 ms | 24.352 ms | 5 |
| webgl2 | bidirectional | 180 | pipelinePrepareMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | alphaPrecomputeMs | 7,000,000 | 97 ms | 103 ms | 98.6 ms | 2.332 ms | 5 |
| webgl2 | bidirectional | 180 | rawConesMs | 7,000,000 | 1,205 ms | 1,282 ms | 1,255.4 ms | 28.033 ms | 5 |
| webgl2 | bidirectional | 180 | intersectionsMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | finalConesMs | 7,000,000 | 13 ms | 16 ms | 14.6 ms | 1.02 ms | 5 |
| webgl2 | bidirectional | 180 | totalMs | 7,000,000 | 1,323 ms | 1,395 ms | 1,368.6 ms | 26.051 ms | 5 |
| webgl2 | exhaustive | 360 | pipelinePrepareMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | alphaPrecomputeMs | 7,000,000 | 98 ms | 108 ms | 100.6 ms | 3.72 ms | 5 |
| webgl2 | exhaustive | 360 | rawConesMs | 7,000,000 | 1,158 ms | 1,269 ms | 1,232.6 ms | 38.5 ms | 5 |
| webgl2 | exhaustive | 360 | intersectionsMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | finalConesMs | 7,000,000 | 12 ms | 15 ms | 13.4 ms | 1.2 ms | 5 |
| webgl2 | exhaustive | 360 | totalMs | 7,000,000 | 1,270 ms | 1,383 ms | 1,346.6 ms | 39.873 ms | 5 |

## Incoherence Summary

| Kind | Stage | Profile | Other profile | Algorithm | Other algorithm | SL | Other SL | Cone length | Min abs | Max abs | Mean abs | Std dev | Samples |
| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 32 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 32 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 50 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 50 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 180 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 180 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 32 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 32 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 50 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 50 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 180 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 180 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 32 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 32 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 50 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 50 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 180 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 180 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |

## Worst Comparisons

- algorithm/intersections year=2000 cone=2,000,000 profile=webgl2 vs webgl2 algo=bidirectional(32) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2000 cone=2,000,000 profile=webgl2 vs webgl2 algo=bidirectional(32) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
- algorithm/intersections year=2000 cone=2,000,000 profile=webgl2 vs webgl2 algo=bidirectional(50) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2000 cone=2,000,000 profile=webgl2 vs webgl2 algo=bidirectional(50) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
- algorithm/intersections year=2000 cone=2,000,000 profile=webgl2 vs webgl2 algo=bidirectional(180) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2000 cone=2,000,000 profile=webgl2 vs webgl2 algo=bidirectional(180) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
- algorithm/intersections year=2000 cone=4,000,000 profile=webgl2 vs webgl2 algo=bidirectional(32) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2000 cone=4,000,000 profile=webgl2 vs webgl2 algo=bidirectional(32) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
- algorithm/intersections year=2000 cone=4,000,000 profile=webgl2 vs webgl2 algo=bidirectional(50) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2000 cone=4,000,000 profile=webgl2 vs webgl2 algo=bidirectional(50) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
- algorithm/intersections year=2000 cone=4,000,000 profile=webgl2 vs webgl2 algo=bidirectional(180) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2000 cone=4,000,000 profile=webgl2 vs webgl2 algo=bidirectional(180) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
- algorithm/intersections year=2000 cone=7,000,000 profile=webgl2 vs webgl2 algo=bidirectional(32) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2000 cone=7,000,000 profile=webgl2 vs webgl2 algo=bidirectional(32) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
- algorithm/intersections year=2000 cone=7,000,000 profile=webgl2 vs webgl2 algo=bidirectional(50) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2000 cone=7,000,000 profile=webgl2 vs webgl2 algo=bidirectional(50) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
- algorithm/intersections year=2000 cone=7,000,000 profile=webgl2 vs webgl2 algo=bidirectional(180) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2000 cone=7,000,000 profile=webgl2 vs webgl2 algo=bidirectional(180) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
- algorithm/intersections year=2004 cone=2,000,000 profile=webgl2 vs webgl2 algo=bidirectional(32) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2004 cone=2,000,000 profile=webgl2 vs webgl2 algo=bidirectional(32) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
