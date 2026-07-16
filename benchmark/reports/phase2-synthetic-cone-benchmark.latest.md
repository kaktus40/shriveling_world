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

## Raw Samples

| Year | Cone length | Profile | Algorithm | SL | Alpha | Raw cones | Intersections | Final cones | Total |
| ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2000 | 2,000,000 | webgl2 | bidirectional | 32 | 164 ms | 1 ms | 1 ms | 11 ms | 177 ms |
| 2000 | 2,000,000 | webgl2 | bidirectional | 50 | 156 ms | 1 ms | 0 ms | 8 ms | 165 ms |
| 2000 | 2,000,000 | webgl2 | bidirectional | 180 | 158 ms | 1 ms | 0 ms | 17 ms | 176 ms |
| 2000 | 2,000,000 | webgl2 | exhaustive | 360 | 156 ms | 0 ms | 0 ms | 13 ms | 169 ms |
| 2000 | 2,000,000 | webgpu | bidirectional | 32 | 128 ms | 1,042 ms | 2,819 ms | 28 ms | 4,017 ms |
| 2000 | 2,000,000 | webgpu | bidirectional | 50 | 141 ms | 20 ms | 11 ms | 22 ms | 194 ms |
| 2000 | 2,000,000 | webgpu | bidirectional | 180 | 139 ms | 20 ms | 9 ms | 17 ms | 185 ms |
| 2000 | 2,000,000 | webgpu | exhaustive | 360 | 140 ms | 21 ms | 9 ms | 17 ms | 187 ms |
| 2000 | 4,000,000 | webgl2 | bidirectional | 32 | 155 ms | 1 ms | 0 ms | 14 ms | 170 ms |
| 2000 | 4,000,000 | webgl2 | bidirectional | 50 | 134 ms | 1 ms | 0 ms | 9 ms | 144 ms |
| 2000 | 4,000,000 | webgl2 | bidirectional | 180 | 147 ms | 1 ms | 1 ms | 9 ms | 158 ms |
| 2000 | 4,000,000 | webgl2 | exhaustive | 360 | 141 ms | 1 ms | 0 ms | 12 ms | 154 ms |
| 2000 | 4,000,000 | webgpu | bidirectional | 32 | 175 ms | 39 ms | 5 ms | 19 ms | 238 ms |
| 2000 | 4,000,000 | webgpu | bidirectional | 50 | 135 ms | 20 ms | 5 ms | 26 ms | 186 ms |
| 2000 | 4,000,000 | webgpu | bidirectional | 180 | 134 ms | 20 ms | 8 ms | 18 ms | 180 ms |
| 2000 | 4,000,000 | webgpu | exhaustive | 360 | 147 ms | 20 ms | 4 ms | 21 ms | 192 ms |
| 2000 | 7,000,000 | webgl2 | bidirectional | 32 | 153 ms | 1 ms | 1 ms | 8 ms | 163 ms |
| 2000 | 7,000,000 | webgl2 | bidirectional | 50 | 135 ms | 1 ms | 0 ms | 15 ms | 151 ms |
| 2000 | 7,000,000 | webgl2 | bidirectional | 180 | 135 ms | 1 ms | 0 ms | 12 ms | 148 ms |
| 2000 | 7,000,000 | webgl2 | exhaustive | 360 | 139 ms | 1 ms | 0 ms | 11 ms | 151 ms |
| 2000 | 7,000,000 | webgpu | bidirectional | 32 | 171 ms | 38 ms | 5 ms | 16 ms | 230 ms |
| 2000 | 7,000,000 | webgpu | bidirectional | 50 | 150 ms | 21 ms | 5 ms | 20 ms | 196 ms |
| 2000 | 7,000,000 | webgpu | bidirectional | 180 | 136 ms | 21 ms | 9 ms | 22 ms | 188 ms |
| 2000 | 7,000,000 | webgpu | exhaustive | 360 | 135 ms | 20 ms | 5 ms | 19 ms | 179 ms |
| 2004 | 2,000,000 | webgl2 | bidirectional | 32 | 150 ms | 1 ms | 0 ms | 9 ms | 160 ms |
| 2004 | 2,000,000 | webgl2 | bidirectional | 50 | 135 ms | 1 ms | 0 ms | 14 ms | 150 ms |
| 2004 | 2,000,000 | webgl2 | bidirectional | 180 | 137 ms | 1 ms | 0 ms | 16 ms | 154 ms |
| 2004 | 2,000,000 | webgl2 | exhaustive | 360 | 135 ms | 1 ms | 0 ms | 8 ms | 144 ms |
| 2004 | 2,000,000 | webgpu | bidirectional | 32 | 138 ms | 36 ms | 5 ms | 23 ms | 202 ms |
| 2004 | 2,000,000 | webgpu | bidirectional | 50 | 159 ms | 20 ms | 10 ms | 20 ms | 209 ms |
| 2004 | 2,000,000 | webgpu | bidirectional | 180 | 154 ms | 33 ms | 10 ms | 21 ms | 218 ms |
| 2004 | 2,000,000 | webgpu | exhaustive | 360 | 148 ms | 20 ms | 8 ms | 22 ms | 198 ms |
| 2004 | 4,000,000 | webgl2 | bidirectional | 32 | 129 ms | 1 ms | 0 ms | 14 ms | 144 ms |
| 2004 | 4,000,000 | webgl2 | bidirectional | 50 | 129 ms | 1 ms | 0 ms | 12 ms | 142 ms |
| 2004 | 4,000,000 | webgl2 | bidirectional | 180 | 130 ms | 1 ms | 0 ms | 12 ms | 143 ms |
| 2004 | 4,000,000 | webgl2 | exhaustive | 360 | 131 ms | 1 ms | 0 ms | 13 ms | 145 ms |
| 2004 | 4,000,000 | webgpu | bidirectional | 32 | 147 ms | 5,647 ms | 1,914 ms | 981 ms | 8,689 ms |
| 2004 | 4,000,000 | webgpu | bidirectional | 50 | 150 ms | 3,657 ms | 913 ms | 983 ms | 5,703 ms |
| 2004 | 4,000,000 | webgpu | bidirectional | 180 | 147 ms | 3,678 ms | 2,928 ms | 1,981 ms | 8,734 ms |
| 2004 | 4,000,000 | webgpu | exhaustive | 360 | 134 ms | 3,654 ms | 1,927 ms | 982 ms | 6,697 ms |
| 2004 | 7,000,000 | webgl2 | bidirectional | 32 | 128 ms | 1 ms | 0 ms | 15 ms | 144 ms |
| 2004 | 7,000,000 | webgl2 | bidirectional | 50 | 149 ms | 1 ms | 0 ms | 15 ms | 165 ms |
| 2004 | 7,000,000 | webgl2 | bidirectional | 180 | 128 ms | 1 ms | 0 ms | 14 ms | 143 ms |
| 2004 | 7,000,000 | webgl2 | exhaustive | 360 | 147 ms | 1 ms | 0 ms | 12 ms | 160 ms |
| 2004 | 7,000,000 | webgpu | bidirectional | 32 | 141 ms | 3,670 ms | 1,921 ms | 978 ms | 6,710 ms |
| 2004 | 7,000,000 | webgpu | bidirectional | 50 | 158 ms | 3,631 ms | 1,917 ms | 981 ms | 6,687 ms |
| 2004 | 7,000,000 | webgpu | bidirectional | 180 | 128 ms | 3,670 ms | 2,927 ms | 985 ms | 7,710 ms |
| 2004 | 7,000,000 | webgpu | exhaustive | 360 | 128 ms | 3,648 ms | 932 ms | 2,986 ms | 7,694 ms |
| 2008 | 2,000,000 | webgl2 | bidirectional | 32 | 149 ms | 1 ms | 0 ms | 12 ms | 162 ms |
| 2008 | 2,000,000 | webgl2 | bidirectional | 50 | 129 ms | 1 ms | 0 ms | 15 ms | 145 ms |
| 2008 | 2,000,000 | webgl2 | bidirectional | 180 | 155 ms | 1 ms | 0 ms | 12 ms | 168 ms |
| 2008 | 2,000,000 | webgl2 | exhaustive | 360 | 129 ms | 1 ms | 0 ms | 11 ms | 141 ms |
| 2008 | 2,000,000 | webgpu | bidirectional | 32 | 130 ms | 3,665 ms | 2,925 ms | 978 ms | 7,698 ms |
| 2008 | 2,000,000 | webgpu | bidirectional | 50 | 141 ms | 2,631 ms | 1,932 ms | 985 ms | 5,689 ms |
| 2008 | 2,000,000 | webgpu | bidirectional | 180 | 147 ms | 3,555 ms | 2,927 ms | 985 ms | 7,614 ms |
| 2008 | 2,000,000 | webgpu | exhaustive | 360 | 131 ms | 3,668 ms | 2,930 ms | 1,980 ms | 8,709 ms |
| 2008 | 4,000,000 | webgl2 | bidirectional | 32 | 126 ms | 1 ms | 0 ms | 15 ms | 142 ms |
| 2008 | 4,000,000 | webgl2 | bidirectional | 50 | 144 ms | 1 ms | 0 ms | 12 ms | 157 ms |
| 2008 | 4,000,000 | webgl2 | bidirectional | 180 | 123 ms | 1 ms | 0 ms | 12 ms | 136 ms |
| 2008 | 4,000,000 | webgl2 | exhaustive | 360 | 127 ms | 1 ms | 0 ms | 13 ms | 141 ms |
| 2008 | 4,000,000 | webgpu | bidirectional | 32 | 137 ms | 5,109 ms | 2,920 ms | 975 ms | 9,141 ms |
| 2008 | 4,000,000 | webgpu | bidirectional | 50 | 146 ms | 3,654 ms | 1,920 ms | 979 ms | 6,699 ms |
| 2008 | 4,000,000 | webgpu | bidirectional | 180 | 140 ms | 3,634 ms | 930 ms | 1,982 ms | 6,686 ms |
| 2008 | 4,000,000 | webgpu | exhaustive | 360 | 128 ms | 3,655 ms | 1,927 ms | 1,983 ms | 7,693 ms |
| 2008 | 7,000,000 | webgl2 | bidirectional | 32 | 140 ms | 1 ms | 0 ms | 15 ms | 156 ms |
| 2008 | 7,000,000 | webgl2 | bidirectional | 50 | 146 ms | 1 ms | 0 ms | 13 ms | 160 ms |
| 2008 | 7,000,000 | webgl2 | bidirectional | 180 | 127 ms | 0 ms | 0 ms | 10 ms | 137 ms |
| 2008 | 7,000,000 | webgl2 | exhaustive | 360 | 132 ms | 1 ms | 0 ms | 15 ms | 148 ms |
| 2008 | 7,000,000 | webgpu | bidirectional | 32 | 128 ms | 2,671 ms | 1,929 ms | 1,983 ms | 6,711 ms |
| 2008 | 7,000,000 | webgpu | bidirectional | 50 | 142 ms | 3,636 ms | 923 ms | 2,985 ms | 7,686 ms |
| 2008 | 7,000,000 | webgpu | bidirectional | 180 | 138 ms | 5,667 ms | 1,928 ms | 981 ms | 8,714 ms |
| 2008 | 7,000,000 | webgpu | exhaustive | 360 | 140 ms | 3,663 ms | 1,921 ms | 982 ms | 6,706 ms |
| 2012 | 2,000,000 | webgl2 | bidirectional | 32 | 133 ms | 1 ms | 0 ms | 13 ms | 147 ms |
| 2012 | 2,000,000 | webgl2 | bidirectional | 50 | 153 ms | 0 ms | 0 ms | 15 ms | 168 ms |
| 2012 | 2,000,000 | webgl2 | bidirectional | 180 | 155 ms | 1 ms | 0 ms | 12 ms | 168 ms |
| 2012 | 2,000,000 | webgl2 | exhaustive | 360 | 128 ms | 1 ms | 0 ms | 14 ms | 143 ms |
| 2012 | 2,000,000 | webgpu | bidirectional | 32 | 133 ms | 3,673 ms | 1,920 ms | 1,979 ms | 7,705 ms |
| 2012 | 2,000,000 | webgpu | bidirectional | 50 | 153 ms | 3,650 ms | 1,923 ms | 1,983 ms | 7,709 ms |
| 2012 | 2,000,000 | webgpu | bidirectional | 180 | 133 ms | 3,665 ms | 922 ms | 1,985 ms | 6,705 ms |
| 2012 | 2,000,000 | webgpu | exhaustive | 360 | 138 ms | 3,655 ms | 929 ms | 1,984 ms | 6,706 ms |
| 2012 | 4,000,000 | webgl2 | bidirectional | 32 | 129 ms | 1 ms | 0 ms | 14 ms | 144 ms |
| 2012 | 4,000,000 | webgl2 | bidirectional | 50 | 126 ms | 1 ms | 0 ms | 14 ms | 141 ms |
| 2012 | 4,000,000 | webgl2 | bidirectional | 180 | 153 ms | 1 ms | 0 ms | 14 ms | 168 ms |
| 2012 | 4,000,000 | webgl2 | exhaustive | 360 | 151 ms | 1 ms | 0 ms | 10 ms | 162 ms |
| 2012 | 4,000,000 | webgpu | bidirectional | 32 | 129 ms | 3,669 ms | 2,925 ms | 1,985 ms | 8,708 ms |
| 2012 | 4,000,000 | webgpu | bidirectional | 50 | 138 ms | 4,661 ms | 2,916 ms | 980 ms | 8,695 ms |
| 2012 | 4,000,000 | webgpu | bidirectional | 180 | 135 ms | 5,646 ms | 1,928 ms | 979 ms | 8,688 ms |
| 2012 | 4,000,000 | webgpu | exhaustive | 360 | 140 ms | 3,651 ms | 1,924 ms | 981 ms | 6,696 ms |
| 2012 | 7,000,000 | webgl2 | bidirectional | 32 | 130 ms | 1 ms | 0 ms | 13 ms | 144 ms |
| 2012 | 7,000,000 | webgl2 | bidirectional | 50 | 143 ms | 1 ms | 0 ms | 13 ms | 157 ms |
| 2012 | 7,000,000 | webgl2 | bidirectional | 180 | 156 ms | 1 ms | 0 ms | 12 ms | 169 ms |
| 2012 | 7,000,000 | webgl2 | exhaustive | 360 | 131 ms | 1 ms | 0 ms | 12 ms | 144 ms |
| 2012 | 7,000,000 | webgpu | bidirectional | 32 | 131 ms | 3,670 ms | 2,935 ms | 1,977 ms | 8,713 ms |
| 2012 | 7,000,000 | webgpu | bidirectional | 50 | 159 ms | 3,665 ms | 2,922 ms | 980 ms | 7,726 ms |
| 2012 | 7,000,000 | webgpu | bidirectional | 180 | 139 ms | 2,680 ms | 1,920 ms | 977 ms | 5,716 ms |
| 2012 | 7,000,000 | webgpu | exhaustive | 360 | 148 ms | 3,639 ms | 1,925 ms | 981 ms | 6,693 ms |
| 2016 | 2,000,000 | webgl2 | bidirectional | 32 | 129 ms | 1 ms | 0 ms | 15 ms | 145 ms |
| 2016 | 2,000,000 | webgl2 | bidirectional | 50 | 145 ms | 1 ms | 0 ms | 11 ms | 157 ms |
| 2016 | 2,000,000 | webgl2 | bidirectional | 180 | 129 ms | 1 ms | 0 ms | 14 ms | 144 ms |
| 2016 | 2,000,000 | webgl2 | exhaustive | 360 | 128 ms | 1 ms | 0 ms | 13 ms | 142 ms |
| 2016 | 2,000,000 | webgpu | bidirectional | 32 | 133 ms | 3,659 ms | 1,919 ms | 1,979 ms | 7,690 ms |
| 2016 | 2,000,000 | webgpu | bidirectional | 50 | 152 ms | 2,666 ms | 1,916 ms | 980 ms | 5,714 ms |
| 2016 | 2,000,000 | webgpu | bidirectional | 180 | 132 ms | 2,662 ms | 920 ms | 2,979 ms | 6,693 ms |
| 2016 | 2,000,000 | webgpu | exhaustive | 360 | 144 ms | 3,646 ms | 1,919 ms | 984 ms | 6,693 ms |
| 2016 | 4,000,000 | webgl2 | bidirectional | 32 | 124 ms | 1 ms | 0 ms | 8 ms | 133 ms |
| 2016 | 4,000,000 | webgl2 | bidirectional | 50 | 149 ms | 1 ms | 0 ms | 13 ms | 163 ms |
| 2016 | 4,000,000 | webgl2 | bidirectional | 180 | 133 ms | 1 ms | 0 ms | 10 ms | 144 ms |
| 2016 | 4,000,000 | webgl2 | exhaustive | 360 | 150 ms | 1 ms | 0 ms | 13 ms | 164 ms |
| 2016 | 4,000,000 | webgpu | bidirectional | 32 | 131 ms | 2,663 ms | 2,928 ms | 979 ms | 6,701 ms |
| 2016 | 4,000,000 | webgpu | bidirectional | 50 | 140 ms | 3,652 ms | 918 ms | 1,984 ms | 6,694 ms |
| 2016 | 4,000,000 | webgpu | bidirectional | 180 | 131 ms | 3,656 ms | 1,921 ms | 981 ms | 6,689 ms |
| 2016 | 4,000,000 | webgpu | exhaustive | 360 | 133 ms | 3,676 ms | 1,920 ms | 988 ms | 6,717 ms |
| 2016 | 7,000,000 | webgl2 | bidirectional | 32 | 146 ms | 1 ms | 0 ms | 16 ms | 163 ms |
| 2016 | 7,000,000 | webgl2 | bidirectional | 50 | 132 ms | 1 ms | 0 ms | 14 ms | 147 ms |
| 2016 | 7,000,000 | webgl2 | bidirectional | 180 | 153 ms | 1 ms | 0 ms | 12 ms | 166 ms |
| 2016 | 7,000,000 | webgl2 | exhaustive | 360 | 132 ms | 1 ms | 0 ms | 14 ms | 147 ms |
| 2016 | 7,000,000 | webgpu | bidirectional | 32 | 131 ms | 2,654 ms | 1,923 ms | 1,982 ms | 6,690 ms |
| 2016 | 7,000,000 | webgpu | bidirectional | 50 | 142 ms | 3,658 ms | 2,920 ms | 985 ms | 7,705 ms |
| 2016 | 7,000,000 | webgpu | bidirectional | 180 | 132 ms | 3,663 ms | 1,927 ms | 984 ms | 6,706 ms |
| 2016 | 7,000,000 | webgpu | exhaustive | 360 | 133 ms | 3,672 ms | 2,930 ms | 984 ms | 7,719 ms |

## Duration Summary

| Profile | Algorithm | SL | Stage | Cone length | Min | Max | Mean | Std dev | Samples |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| webgl2 | bidirectional | 32 | alphaPrecomputeMs | 2,000,000 | 129 ms | 164 ms | 145 ms | 12.665 ms | 5 |
| webgl2 | bidirectional | 32 | rawConesMs | 2,000,000 | 1 ms | 1 ms | 1 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | intersectionsMs | 2,000,000 | 0 ms | 1 ms | 0.2 ms | 0.4 ms | 5 |
| webgl2 | bidirectional | 32 | finalConesMs | 2,000,000 | 9 ms | 15 ms | 12 ms | 2 ms | 5 |
| webgl2 | bidirectional | 32 | totalMs | 2,000,000 | 145 ms | 177 ms | 158.2 ms | 11.583 ms | 5 |
| webgl2 | bidirectional | 50 | alphaPrecomputeMs | 2,000,000 | 129 ms | 156 ms | 143.6 ms | 10.307 ms | 5 |
| webgl2 | bidirectional | 50 | rawConesMs | 2,000,000 | 0 ms | 1 ms | 0.8 ms | 0.4 ms | 5 |
| webgl2 | bidirectional | 50 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | finalConesMs | 2,000,000 | 8 ms | 15 ms | 12.6 ms | 2.728 ms | 5 |
| webgl2 | bidirectional | 50 | totalMs | 2,000,000 | 145 ms | 168 ms | 157 ms | 8.695 ms | 5 |
| webgl2 | bidirectional | 180 | alphaPrecomputeMs | 2,000,000 | 129 ms | 158 ms | 146.8 ms | 11.6 ms | 5 |
| webgl2 | bidirectional | 180 | rawConesMs | 2,000,000 | 1 ms | 1 ms | 1 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | finalConesMs | 2,000,000 | 12 ms | 17 ms | 14.2 ms | 2.04 ms | 5 |
| webgl2 | bidirectional | 180 | totalMs | 2,000,000 | 144 ms | 176 ms | 162 ms | 11.454 ms | 5 |
| webgl2 | exhaustive | 360 | alphaPrecomputeMs | 2,000,000 | 128 ms | 156 ms | 135.2 ms | 10.722 ms | 5 |
| webgl2 | exhaustive | 360 | rawConesMs | 2,000,000 | 0 ms | 1 ms | 0.8 ms | 0.4 ms | 5 |
| webgl2 | exhaustive | 360 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | finalConesMs | 2,000,000 | 8 ms | 14 ms | 11.8 ms | 2.135 ms | 5 |
| webgl2 | exhaustive | 360 | totalMs | 2,000,000 | 141 ms | 169 ms | 147.8 ms | 10.647 ms | 5 |
| webgpu | bidirectional | 32 | alphaPrecomputeMs | 2,000,000 | 128 ms | 138 ms | 132.4 ms | 3.382 ms | 5 |
| webgpu | bidirectional | 32 | rawConesMs | 2,000,000 | 36 ms | 3,673 ms | 2,415 ms | 1,564.44 ms | 5 |
| webgpu | bidirectional | 32 | intersectionsMs | 2,000,000 | 5 ms | 2,925 ms | 1,917.6 ms | 1,047.418 ms | 5 |
| webgpu | bidirectional | 32 | finalConesMs | 2,000,000 | 23 ms | 1,979 ms | 997.4 ms | 873.687 ms | 5 |
| webgpu | bidirectional | 32 | totalMs | 2,000,000 | 202 ms | 7,705 ms | 5,462.4 ms | 2,991.667 ms | 5 |
| webgpu | bidirectional | 50 | alphaPrecomputeMs | 2,000,000 | 141 ms | 159 ms | 149.2 ms | 7.111 ms | 5 |
| webgpu | bidirectional | 50 | rawConesMs | 2,000,000 | 20 ms | 3,650 ms | 1,797.4 ms | 1,496.648 ms | 5 |
| webgpu | bidirectional | 50 | intersectionsMs | 2,000,000 | 10 ms | 1,932 ms | 1,158.4 ms | 937.27 ms | 5 |
| webgpu | bidirectional | 50 | finalConesMs | 2,000,000 | 20 ms | 1,983 ms | 798 ms | 732.09 ms | 5 |
| webgpu | bidirectional | 50 | totalMs | 2,000,000 | 194 ms | 7,709 ms | 3,903 ms | 3,109.903 ms | 5 |
| webgpu | bidirectional | 180 | alphaPrecomputeMs | 2,000,000 | 132 ms | 154 ms | 141 ms | 8.414 ms | 5 |
| webgpu | bidirectional | 180 | rawConesMs | 2,000,000 | 20 ms | 3,665 ms | 1,987 ms | 1,638.117 ms | 5 |
| webgpu | bidirectional | 180 | intersectionsMs | 2,000,000 | 9 ms | 2,927 ms | 957.6 ms | 1,065.74 ms | 5 |
| webgpu | bidirectional | 180 | finalConesMs | 2,000,000 | 17 ms | 2,979 ms | 1,197.4 ms | 1,150.373 ms | 5 |
| webgpu | bidirectional | 180 | totalMs | 2,000,000 | 185 ms | 7,614 ms | 4,283 ms | 3,349.256 ms | 5 |
| webgpu | exhaustive | 360 | alphaPrecomputeMs | 2,000,000 | 131 ms | 148 ms | 140.2 ms | 5.741 ms | 5 |
| webgpu | exhaustive | 360 | rawConesMs | 2,000,000 | 20 ms | 3,668 ms | 2,202 ms | 1,781.201 ms | 5 |
| webgpu | exhaustive | 360 | intersectionsMs | 2,000,000 | 8 ms | 2,930 ms | 1,159 ms | 1,132.629 ms | 5 |
| webgpu | exhaustive | 360 | finalConesMs | 2,000,000 | 17 ms | 1,984 ms | 997.4 ms | 877.685 ms | 5 |
| webgpu | exhaustive | 360 | totalMs | 2,000,000 | 187 ms | 8,709 ms | 4,498.6 ms | 3,591.672 ms | 5 |
| webgl2 | bidirectional | 32 | alphaPrecomputeMs | 4,000,000 | 124 ms | 155 ms | 132.6 ms | 11.36 ms | 5 |
| webgl2 | bidirectional | 32 | rawConesMs | 4,000,000 | 1 ms | 1 ms | 1 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | finalConesMs | 4,000,000 | 8 ms | 15 ms | 13 ms | 2.53 ms | 5 |
| webgl2 | bidirectional | 32 | totalMs | 4,000,000 | 133 ms | 170 ms | 146.6 ms | 12.387 ms | 5 |
| webgl2 | bidirectional | 50 | alphaPrecomputeMs | 4,000,000 | 126 ms | 149 ms | 136.4 ms | 8.777 ms | 5 |
| webgl2 | bidirectional | 50 | rawConesMs | 4,000,000 | 1 ms | 1 ms | 1 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | finalConesMs | 4,000,000 | 9 ms | 14 ms | 12 ms | 1.673 ms | 5 |
| webgl2 | bidirectional | 50 | totalMs | 4,000,000 | 141 ms | 163 ms | 149.4 ms | 8.913 ms | 5 |
| webgl2 | bidirectional | 180 | alphaPrecomputeMs | 4,000,000 | 123 ms | 153 ms | 137.2 ms | 11.107 ms | 5 |
| webgl2 | bidirectional | 180 | rawConesMs | 4,000,000 | 1 ms | 1 ms | 1 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | intersectionsMs | 4,000,000 | 0 ms | 1 ms | 0.2 ms | 0.4 ms | 5 |
| webgl2 | bidirectional | 180 | finalConesMs | 4,000,000 | 9 ms | 14 ms | 11.4 ms | 1.744 ms | 5 |
| webgl2 | bidirectional | 180 | totalMs | 4,000,000 | 136 ms | 168 ms | 149.8 ms | 11.565 ms | 5 |
| webgl2 | exhaustive | 360 | alphaPrecomputeMs | 4,000,000 | 127 ms | 151 ms | 140 ms | 9.716 ms | 5 |
| webgl2 | exhaustive | 360 | rawConesMs | 4,000,000 | 1 ms | 1 ms | 1 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | finalConesMs | 4,000,000 | 10 ms | 13 ms | 12.2 ms | 1.166 ms | 5 |
| webgl2 | exhaustive | 360 | totalMs | 4,000,000 | 141 ms | 164 ms | 153.2 ms | 9.064 ms | 5 |
| webgpu | bidirectional | 32 | alphaPrecomputeMs | 4,000,000 | 129 ms | 175 ms | 143.8 ms | 16.81 ms | 5 |
| webgpu | bidirectional | 32 | rawConesMs | 4,000,000 | 39 ms | 5,647 ms | 3,425.4 ms | 1,993.906 ms | 5 |
| webgpu | bidirectional | 32 | intersectionsMs | 4,000,000 | 5 ms | 2,928 ms | 2,138.4 ms | 1,136.209 ms | 5 |
| webgpu | bidirectional | 32 | finalConesMs | 4,000,000 | 19 ms | 1,985 ms | 987.8 ms | 621.815 ms | 5 |
| webgpu | bidirectional | 32 | totalMs | 4,000,000 | 238 ms | 9,141 ms | 6,695.4 ms | 3,337.784 ms | 5 |
| webgpu | bidirectional | 50 | alphaPrecomputeMs | 4,000,000 | 135 ms | 150 ms | 141.8 ms | 5.455 ms | 5 |
| webgpu | bidirectional | 50 | rawConesMs | 4,000,000 | 20 ms | 4,661 ms | 3,128.8 ms | 1,602.551 ms | 5 |
| webgpu | bidirectional | 50 | intersectionsMs | 4,000,000 | 5 ms | 2,916 ms | 1,334.4 ms | 996.259 ms | 5 |
| webgpu | bidirectional | 50 | finalConesMs | 4,000,000 | 26 ms | 1,984 ms | 990.4 ms | 619.29 ms | 5 |
| webgpu | bidirectional | 50 | totalMs | 4,000,000 | 186 ms | 8,695 ms | 5,595.4 ms | 2,874.215 ms | 5 |
| webgpu | bidirectional | 180 | alphaPrecomputeMs | 4,000,000 | 131 ms | 147 ms | 137.4 ms | 5.607 ms | 5 |
| webgpu | bidirectional | 180 | rawConesMs | 4,000,000 | 20 ms | 5,646 ms | 3,326.8 ms | 1,824.264 ms | 5 |
| webgpu | bidirectional | 180 | intersectionsMs | 4,000,000 | 8 ms | 2,928 ms | 1,543 ms | 994.115 ms | 5 |
| webgpu | bidirectional | 180 | finalConesMs | 4,000,000 | 18 ms | 1,982 ms | 1,188.2 ms | 736.847 ms | 5 |
| webgpu | bidirectional | 180 | totalMs | 4,000,000 | 180 ms | 8,734 ms | 6,195.4 ms | 3,140.921 ms | 5 |
| webgpu | exhaustive | 360 | alphaPrecomputeMs | 4,000,000 | 128 ms | 147 ms | 136.4 ms | 6.53 ms | 5 |
| webgpu | exhaustive | 360 | rawConesMs | 4,000,000 | 20 ms | 3,676 ms | 2,931.2 ms | 1,455.627 ms | 5 |
| webgpu | exhaustive | 360 | intersectionsMs | 4,000,000 | 4 ms | 1,927 ms | 1,540.4 ms | 768.204 ms | 5 |
| webgpu | exhaustive | 360 | finalConesMs | 4,000,000 | 21 ms | 1,983 ms | 991 ms | 620.509 ms | 5 |
| webgpu | exhaustive | 360 | totalMs | 4,000,000 | 192 ms | 7,693 ms | 5,599 ms | 2,730.547 ms | 5 |
| webgl2 | bidirectional | 32 | alphaPrecomputeMs | 7,000,000 | 128 ms | 153 ms | 139.4 ms | 9.457 ms | 5 |
| webgl2 | bidirectional | 32 | rawConesMs | 7,000,000 | 1 ms | 1 ms | 1 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | intersectionsMs | 7,000,000 | 0 ms | 1 ms | 0.2 ms | 0.4 ms | 5 |
| webgl2 | bidirectional | 32 | finalConesMs | 7,000,000 | 8 ms | 16 ms | 13.4 ms | 2.871 ms | 5 |
| webgl2 | bidirectional | 32 | totalMs | 7,000,000 | 144 ms | 163 ms | 154 ms | 8.556 ms | 5 |
| webgl2 | bidirectional | 50 | alphaPrecomputeMs | 7,000,000 | 132 ms | 149 ms | 141 ms | 6.481 ms | 5 |
| webgl2 | bidirectional | 50 | rawConesMs | 7,000,000 | 1 ms | 1 ms | 1 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | intersectionsMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | finalConesMs | 7,000,000 | 13 ms | 15 ms | 14 ms | 0.894 ms | 5 |
| webgl2 | bidirectional | 50 | totalMs | 7,000,000 | 147 ms | 165 ms | 156 ms | 6.387 ms | 5 |
| webgl2 | bidirectional | 180 | alphaPrecomputeMs | 7,000,000 | 127 ms | 156 ms | 139.8 ms | 12.352 ms | 5 |
| webgl2 | bidirectional | 180 | rawConesMs | 7,000,000 | 0 ms | 1 ms | 0.8 ms | 0.4 ms | 5 |
| webgl2 | bidirectional | 180 | intersectionsMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | finalConesMs | 7,000,000 | 10 ms | 14 ms | 12 ms | 1.265 ms | 5 |
| webgl2 | bidirectional | 180 | totalMs | 7,000,000 | 137 ms | 169 ms | 152.6 ms | 12.69 ms | 5 |
| webgl2 | exhaustive | 360 | alphaPrecomputeMs | 7,000,000 | 131 ms | 147 ms | 136.2 ms | 6.112 ms | 5 |
| webgl2 | exhaustive | 360 | rawConesMs | 7,000,000 | 1 ms | 1 ms | 1 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | intersectionsMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | finalConesMs | 7,000,000 | 11 ms | 15 ms | 12.8 ms | 1.47 ms | 5 |
| webgl2 | exhaustive | 360 | totalMs | 7,000,000 | 144 ms | 160 ms | 150 ms | 5.477 ms | 5 |
| webgpu | bidirectional | 32 | alphaPrecomputeMs | 7,000,000 | 128 ms | 171 ms | 140.4 ms | 15.92 ms | 5 |
| webgpu | bidirectional | 32 | rawConesMs | 7,000,000 | 38 ms | 3,670 ms | 2,540.6 ms | 1,329.959 ms | 5 |
| webgpu | bidirectional | 32 | intersectionsMs | 7,000,000 | 5 ms | 2,935 ms | 1,742.6 ms | 952.91 ms | 5 |
| webgpu | bidirectional | 32 | finalConesMs | 7,000,000 | 16 ms | 1,983 ms | 1,387.2 ms | 787.942 ms | 5 |
| webgpu | bidirectional | 32 | totalMs | 7,000,000 | 230 ms | 8,713 ms | 5,810.8 ms | 2,896.895 ms | 5 |
| webgpu | bidirectional | 50 | alphaPrecomputeMs | 7,000,000 | 142 ms | 159 ms | 150.2 ms | 7.386 ms | 5 |
| webgpu | bidirectional | 50 | rawConesMs | 7,000,000 | 21 ms | 3,665 ms | 2,922.2 ms | 1,450.657 ms | 5 |
| webgpu | bidirectional | 50 | intersectionsMs | 7,000,000 | 5 ms | 2,922 ms | 1,737.4 ms | 1,140.047 ms | 5 |
| webgpu | bidirectional | 50 | finalConesMs | 7,000,000 | 20 ms | 2,985 ms | 1,190.2 ms | 971.672 ms | 5 |
| webgpu | bidirectional | 50 | totalMs | 7,000,000 | 196 ms | 7,726 ms | 6,000 ms | 2,928.723 ms | 5 |
| webgpu | bidirectional | 180 | alphaPrecomputeMs | 7,000,000 | 128 ms | 139 ms | 134.6 ms | 4.079 ms | 5 |
| webgpu | bidirectional | 180 | rawConesMs | 7,000,000 | 21 ms | 5,667 ms | 3,140.2 ms | 1,837.385 ms | 5 |
| webgpu | bidirectional | 180 | intersectionsMs | 7,000,000 | 9 ms | 2,927 ms | 1,742.2 ms | 949.528 ms | 5 |
| webgpu | bidirectional | 180 | finalConesMs | 7,000,000 | 22 ms | 985 ms | 789.8 ms | 383.91 ms | 5 |
| webgpu | bidirectional | 180 | totalMs | 7,000,000 | 188 ms | 8,714 ms | 5,806.8 ms | 2,982.003 ms | 5 |
| webgpu | exhaustive | 360 | alphaPrecomputeMs | 7,000,000 | 128 ms | 148 ms | 136.8 ms | 6.794 ms | 5 |
| webgpu | exhaustive | 360 | rawConesMs | 7,000,000 | 20 ms | 3,672 ms | 2,928.4 ms | 1,454.245 ms | 5 |
| webgpu | exhaustive | 360 | intersectionsMs | 7,000,000 | 5 ms | 2,930 ms | 1,542.6 ms | 995.122 ms | 5 |
| webgpu | exhaustive | 360 | finalConesMs | 7,000,000 | 19 ms | 2,986 ms | 1,190.4 ms | 972.238 ms | 5 |
| webgpu | exhaustive | 360 | totalMs | 7,000,000 | 179 ms | 7,719 ms | 5,798.2 ms | 2,845.477 ms | 5 |

## Incoherence Summary

| Kind | Stage | Profile | Other profile | Algorithm | Other algorithm | SL | Other SL | Cone length | Min abs | Max abs | Mean abs | Std dev | Samples |
| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 32 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 32 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 50 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 50 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 180 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 180 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgpu | webgpu | bidirectional | exhaustive | 32 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgpu | webgpu | bidirectional | exhaustive | 32 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgpu | webgpu | bidirectional | exhaustive | 50 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgpu | webgpu | bidirectional | exhaustive | 50 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgpu | webgpu | bidirectional | exhaustive | 180 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgpu | webgpu | bidirectional | exhaustive | 180 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| profile | raw-cones | webgl2 | webgpu | bidirectional | bidirectional | 32 | 32 | 2,000,000 | 2.550e+2 | 2.550e+2 | 2.550e+2 | 0.000e+0 | 5 |
| profile | intersections | webgl2 | webgpu | bidirectional | bidirectional | 32 | 32 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| profile | final-cones | webgl2 | webgpu | bidirectional | bidirectional | 32 | 32 | 2,000,000 | 1.710e+2 | 1.710e+2 | 1.710e+2 | 0.000e+0 | 5 |
| profile | intersections | webgl2 | webgpu | bidirectional | bidirectional | 50 | 50 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| profile | final-cones | webgl2 | webgpu | bidirectional | bidirectional | 50 | 50 | 2,000,000 | 1.710e+2 | 1.710e+2 | 1.710e+2 | 0.000e+0 | 5 |
| profile | intersections | webgl2 | webgpu | bidirectional | bidirectional | 180 | 180 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| profile | final-cones | webgl2 | webgpu | bidirectional | bidirectional | 180 | 180 | 2,000,000 | 1.710e+2 | 1.710e+2 | 1.710e+2 | 0.000e+0 | 5 |
| profile | intersections | webgl2 | webgpu | exhaustive | exhaustive | 360 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| profile | final-cones | webgl2 | webgpu | exhaustive | exhaustive | 360 | 360 | 2,000,000 | 1.710e+2 | 1.710e+2 | 1.710e+2 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 32 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 32 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 50 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 50 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 180 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 180 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgpu | webgpu | bidirectional | exhaustive | 32 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgpu | webgpu | bidirectional | exhaustive | 32 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgpu | webgpu | bidirectional | exhaustive | 50 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgpu | webgpu | bidirectional | exhaustive | 50 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgpu | webgpu | bidirectional | exhaustive | 180 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgpu | webgpu | bidirectional | exhaustive | 180 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| profile | raw-cones | webgl2 | webgpu | bidirectional | bidirectional | 32 | 32 | 4,000,000 | 2.550e+2 | 2.550e+2 | 2.550e+2 | 0.000e+0 | 5 |
| profile | intersections | webgl2 | webgpu | bidirectional | bidirectional | 32 | 32 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| profile | final-cones | webgl2 | webgpu | bidirectional | bidirectional | 32 | 32 | 4,000,000 | 1.710e+2 | 1.710e+2 | 1.710e+2 | 0.000e+0 | 5 |
| profile | intersections | webgl2 | webgpu | bidirectional | bidirectional | 50 | 50 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| profile | final-cones | webgl2 | webgpu | bidirectional | bidirectional | 50 | 50 | 4,000,000 | 1.710e+2 | 1.710e+2 | 1.710e+2 | 0.000e+0 | 5 |
| profile | intersections | webgl2 | webgpu | bidirectional | bidirectional | 180 | 180 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| profile | final-cones | webgl2 | webgpu | bidirectional | bidirectional | 180 | 180 | 4,000,000 | 1.710e+2 | 1.710e+2 | 1.710e+2 | 0.000e+0 | 5 |
| profile | intersections | webgl2 | webgpu | exhaustive | exhaustive | 360 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| profile | final-cones | webgl2 | webgpu | exhaustive | exhaustive | 360 | 360 | 4,000,000 | 1.710e+2 | 1.710e+2 | 1.710e+2 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 32 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 32 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 50 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 50 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 180 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 180 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgpu | webgpu | bidirectional | exhaustive | 32 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgpu | webgpu | bidirectional | exhaustive | 32 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgpu | webgpu | bidirectional | exhaustive | 50 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgpu | webgpu | bidirectional | exhaustive | 50 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgpu | webgpu | bidirectional | exhaustive | 180 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgpu | webgpu | bidirectional | exhaustive | 180 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| profile | raw-cones | webgl2 | webgpu | bidirectional | bidirectional | 32 | 32 | 7,000,000 | 2.550e+2 | 2.550e+2 | 2.550e+2 | 0.000e+0 | 5 |
| profile | intersections | webgl2 | webgpu | bidirectional | bidirectional | 32 | 32 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| profile | final-cones | webgl2 | webgpu | bidirectional | bidirectional | 32 | 32 | 7,000,000 | 1.710e+2 | 1.710e+2 | 1.710e+2 | 0.000e+0 | 5 |
| profile | intersections | webgl2 | webgpu | bidirectional | bidirectional | 50 | 50 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| profile | final-cones | webgl2 | webgpu | bidirectional | bidirectional | 50 | 50 | 7,000,000 | 1.710e+2 | 1.710e+2 | 1.710e+2 | 0.000e+0 | 5 |
| profile | intersections | webgl2 | webgpu | bidirectional | bidirectional | 180 | 180 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| profile | final-cones | webgl2 | webgpu | bidirectional | bidirectional | 180 | 180 | 7,000,000 | 1.710e+2 | 1.710e+2 | 1.710e+2 | 0.000e+0 | 5 |
| profile | intersections | webgl2 | webgpu | exhaustive | exhaustive | 360 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| profile | final-cones | webgl2 | webgpu | exhaustive | exhaustive | 360 | 360 | 7,000,000 | 1.710e+2 | 1.710e+2 | 1.710e+2 | 0.000e+0 | 5 |

## Worst Comparisons

- profile/raw-cones year=2000 cone=2,000,000 profile=webgl2 vs webgpu algo=bidirectional(32) vs bidirectional(32) maxAbs=2.550e+2 meanAbs=1.078e+2 mismatches=6279685
- profile/raw-cones year=2000 cone=4,000,000 profile=webgl2 vs webgpu algo=bidirectional(32) vs bidirectional(32) maxAbs=2.550e+2 meanAbs=1.113e+2 mismatches=6276383
- profile/raw-cones year=2000 cone=7,000,000 profile=webgl2 vs webgpu algo=bidirectional(32) vs bidirectional(32) maxAbs=2.550e+2 meanAbs=1.098e+2 mismatches=6247828
- profile/raw-cones year=2004 cone=2,000,000 profile=webgl2 vs webgpu algo=bidirectional(32) vs bidirectional(32) maxAbs=2.550e+2 meanAbs=1.078e+2 mismatches=6279875
- profile/raw-cones year=2004 cone=4,000,000 profile=webgl2 vs webgpu algo=bidirectional(32) vs bidirectional(32) maxAbs=2.550e+2 meanAbs=1.113e+2 mismatches=6276124
- profile/raw-cones year=2004 cone=7,000,000 profile=webgl2 vs webgpu algo=bidirectional(32) vs bidirectional(32) maxAbs=2.550e+2 meanAbs=1.099e+2 mismatches=6248099
- profile/raw-cones year=2008 cone=2,000,000 profile=webgl2 vs webgpu algo=bidirectional(32) vs bidirectional(32) maxAbs=2.550e+2 meanAbs=1.078e+2 mismatches=6279761
- profile/raw-cones year=2008 cone=4,000,000 profile=webgl2 vs webgpu algo=bidirectional(32) vs bidirectional(32) maxAbs=2.550e+2 meanAbs=1.113e+2 mismatches=6276301
- profile/raw-cones year=2008 cone=7,000,000 profile=webgl2 vs webgpu algo=bidirectional(32) vs bidirectional(32) maxAbs=2.550e+2 meanAbs=1.099e+2 mismatches=6247828
- profile/raw-cones year=2012 cone=2,000,000 profile=webgl2 vs webgpu algo=bidirectional(32) vs bidirectional(32) maxAbs=2.550e+2 meanAbs=1.078e+2 mismatches=6279671
- profile/raw-cones year=2012 cone=4,000,000 profile=webgl2 vs webgpu algo=bidirectional(32) vs bidirectional(32) maxAbs=2.550e+2 meanAbs=1.113e+2 mismatches=6276340
- profile/raw-cones year=2012 cone=7,000,000 profile=webgl2 vs webgpu algo=bidirectional(32) vs bidirectional(32) maxAbs=2.550e+2 meanAbs=1.098e+2 mismatches=6248351
- profile/raw-cones year=2016 cone=2,000,000 profile=webgl2 vs webgpu algo=bidirectional(32) vs bidirectional(32) maxAbs=2.550e+2 meanAbs=1.078e+2 mismatches=6279903
- profile/raw-cones year=2016 cone=4,000,000 profile=webgl2 vs webgpu algo=bidirectional(32) vs bidirectional(32) maxAbs=2.550e+2 meanAbs=1.113e+2 mismatches=6276539
- profile/raw-cones year=2016 cone=7,000,000 profile=webgl2 vs webgpu algo=bidirectional(32) vs bidirectional(32) maxAbs=2.550e+2 meanAbs=1.098e+2 mismatches=6247915
- profile/final-cones year=2000 cone=2,000,000 profile=webgl2 vs webgpu algo=bidirectional(32) vs bidirectional(32) maxAbs=1.710e+2 meanAbs=3.675e+1 mismatches=3600000
- profile/final-cones year=2000 cone=2,000,000 profile=webgl2 vs webgpu algo=bidirectional(50) vs bidirectional(50) maxAbs=1.710e+2 meanAbs=3.675e+1 mismatches=3600000
- profile/final-cones year=2000 cone=2,000,000 profile=webgl2 vs webgpu algo=bidirectional(180) vs bidirectional(180) maxAbs=1.710e+2 meanAbs=3.675e+1 mismatches=3600000
- profile/final-cones year=2000 cone=2,000,000 profile=webgl2 vs webgpu algo=exhaustive(360) vs exhaustive(360) maxAbs=1.710e+2 meanAbs=3.675e+1 mismatches=3600000
- profile/final-cones year=2000 cone=4,000,000 profile=webgl2 vs webgpu algo=bidirectional(32) vs bidirectional(32) maxAbs=1.710e+2 meanAbs=3.675e+1 mismatches=3600000
