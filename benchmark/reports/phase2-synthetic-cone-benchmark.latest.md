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
| 2000 | 2,000,000 | webgl2 | bidirectional | 32 | 89 ms | 860 ms | 1 ms | 9 ms | 959 ms |
| 2000 | 2,000,000 | webgl2 | bidirectional | 50 | 62 ms | 847 ms | 0 ms | 9 ms | 918 ms |
| 2000 | 2,000,000 | webgl2 | bidirectional | 180 | 49 ms | 892 ms | 0 ms | 9 ms | 950 ms |
| 2000 | 2,000,000 | webgl2 | exhaustive | 360 | 59 ms | 955 ms | 0 ms | 9 ms | 1,023 ms |
| 2000 | 4,000,000 | webgl2 | bidirectional | 32 | 67 ms | 867 ms | 0 ms | 9 ms | 943 ms |
| 2000 | 4,000,000 | webgl2 | bidirectional | 50 | 54 ms | 992 ms | 0 ms | 9 ms | 1,055 ms |
| 2000 | 4,000,000 | webgl2 | bidirectional | 180 | 56 ms | 977 ms | 0 ms | 9 ms | 1,042 ms |
| 2000 | 4,000,000 | webgl2 | exhaustive | 360 | 55 ms | 851 ms | 0 ms | 10 ms | 916 ms |
| 2000 | 7,000,000 | webgl2 | bidirectional | 32 | 53 ms | 869 ms | 0 ms | 10 ms | 932 ms |
| 2000 | 7,000,000 | webgl2 | bidirectional | 50 | 57 ms | 807 ms | 0 ms | 10 ms | 874 ms |
| 2000 | 7,000,000 | webgl2 | bidirectional | 180 | 55 ms | 819 ms | 0 ms | 10 ms | 884 ms |
| 2000 | 7,000,000 | webgl2 | exhaustive | 360 | 57 ms | 807 ms | 0 ms | 12 ms | 876 ms |
| 2004 | 2,000,000 | webgl2 | bidirectional | 32 | 47 ms | 808 ms | 0 ms | 9 ms | 864 ms |
| 2004 | 2,000,000 | webgl2 | bidirectional | 50 | 52 ms | 803 ms | 1 ms | 10 ms | 866 ms |
| 2004 | 2,000,000 | webgl2 | bidirectional | 180 | 53 ms | 813 ms | 0 ms | 9 ms | 875 ms |
| 2004 | 2,000,000 | webgl2 | exhaustive | 360 | 51 ms | 810 ms | 0 ms | 9 ms | 870 ms |
| 2004 | 4,000,000 | webgl2 | bidirectional | 32 | 59 ms | 882 ms | 0 ms | 10 ms | 951 ms |
| 2004 | 4,000,000 | webgl2 | bidirectional | 50 | 60 ms | 803 ms | 0 ms | 10 ms | 873 ms |
| 2004 | 4,000,000 | webgl2 | bidirectional | 180 | 53 ms | 832 ms | 0 ms | 9 ms | 894 ms |
| 2004 | 4,000,000 | webgl2 | exhaustive | 360 | 74 ms | 811 ms | 0 ms | 11 ms | 896 ms |
| 2004 | 7,000,000 | webgl2 | bidirectional | 32 | 49 ms | 829 ms | 0 ms | 9 ms | 887 ms |
| 2004 | 7,000,000 | webgl2 | bidirectional | 50 | 58 ms | 887 ms | 0 ms | 10 ms | 955 ms |
| 2004 | 7,000,000 | webgl2 | bidirectional | 180 | 55 ms | 810 ms | 0 ms | 8 ms | 873 ms |
| 2004 | 7,000,000 | webgl2 | exhaustive | 360 | 57 ms | 818 ms | 0 ms | 11 ms | 886 ms |
| 2008 | 2,000,000 | webgl2 | bidirectional | 32 | 94 ms | 814 ms | 0 ms | 8 ms | 916 ms |
| 2008 | 2,000,000 | webgl2 | bidirectional | 50 | 57 ms | 849 ms | 0 ms | 9 ms | 915 ms |
| 2008 | 2,000,000 | webgl2 | bidirectional | 180 | 61 ms | 809 ms | 0 ms | 11 ms | 881 ms |
| 2008 | 2,000,000 | webgl2 | exhaustive | 360 | 60 ms | 822 ms | 0 ms | 9 ms | 891 ms |
| 2008 | 4,000,000 | webgl2 | bidirectional | 32 | 96 ms | 805 ms | 0 ms | 10 ms | 911 ms |
| 2008 | 4,000,000 | webgl2 | bidirectional | 50 | 54 ms | 811 ms | 0 ms | 9 ms | 874 ms |
| 2008 | 4,000,000 | webgl2 | bidirectional | 180 | 57 ms | 823 ms | 0 ms | 9 ms | 889 ms |
| 2008 | 4,000,000 | webgl2 | exhaustive | 360 | 52 ms | 815 ms | 0 ms | 10 ms | 877 ms |
| 2008 | 7,000,000 | webgl2 | bidirectional | 32 | 102 ms | 873 ms | 0 ms | 11 ms | 986 ms |
| 2008 | 7,000,000 | webgl2 | bidirectional | 50 | 60 ms | 807 ms | 0 ms | 10 ms | 877 ms |
| 2008 | 7,000,000 | webgl2 | bidirectional | 180 | 56 ms | 814 ms | 0 ms | 9 ms | 879 ms |
| 2008 | 7,000,000 | webgl2 | exhaustive | 360 | 56 ms | 812 ms | 0 ms | 9 ms | 877 ms |
| 2012 | 2,000,000 | webgl2 | bidirectional | 32 | 56 ms | 811 ms | 0 ms | 8 ms | 875 ms |
| 2012 | 2,000,000 | webgl2 | bidirectional | 50 | 61 ms | 884 ms | 0 ms | 10 ms | 955 ms |
| 2012 | 2,000,000 | webgl2 | bidirectional | 180 | 63 ms | 812 ms | 0 ms | 10 ms | 885 ms |
| 2012 | 2,000,000 | webgl2 | exhaustive | 360 | 53 ms | 944 ms | 0 ms | 9 ms | 1,006 ms |
| 2012 | 4,000,000 | webgl2 | bidirectional | 32 | 102 ms | 804 ms | 0 ms | 8 ms | 914 ms |
| 2012 | 4,000,000 | webgl2 | bidirectional | 50 | 63 ms | 815 ms | 0 ms | 9 ms | 887 ms |
| 2012 | 4,000,000 | webgl2 | bidirectional | 180 | 49 ms | 812 ms | 0 ms | 10 ms | 871 ms |
| 2012 | 4,000,000 | webgl2 | exhaustive | 360 | 60 ms | 818 ms | 0 ms | 9 ms | 887 ms |
| 2012 | 7,000,000 | webgl2 | bidirectional | 32 | 100 ms | 849 ms | 0 ms | 9 ms | 958 ms |
| 2012 | 7,000,000 | webgl2 | bidirectional | 50 | 48 ms | 806 ms | 0 ms | 9 ms | 863 ms |
| 2012 | 7,000,000 | webgl2 | bidirectional | 180 | 57 ms | 818 ms | 0 ms | 23 ms | 898 ms |
| 2012 | 7,000,000 | webgl2 | exhaustive | 360 | 52 ms | 918 ms | 0 ms | 9 ms | 979 ms |
| 2016 | 2,000,000 | webgl2 | bidirectional | 32 | 100 ms | 849 ms | 0 ms | 9 ms | 958 ms |
| 2016 | 2,000,000 | webgl2 | bidirectional | 50 | 57 ms | 826 ms | 0 ms | 10 ms | 893 ms |
| 2016 | 2,000,000 | webgl2 | bidirectional | 180 | 48 ms | 810 ms | 0 ms | 10 ms | 868 ms |
| 2016 | 2,000,000 | webgl2 | exhaustive | 360 | 58 ms | 820 ms | 0 ms | 10 ms | 888 ms |
| 2016 | 4,000,000 | webgl2 | bidirectional | 32 | 95 ms | 837 ms | 0 ms | 9 ms | 941 ms |
| 2016 | 4,000,000 | webgl2 | bidirectional | 50 | 58 ms | 815 ms | 0 ms | 9 ms | 882 ms |
| 2016 | 4,000,000 | webgl2 | bidirectional | 180 | 60 ms | 819 ms | 0 ms | 10 ms | 889 ms |
| 2016 | 4,000,000 | webgl2 | exhaustive | 360 | 50 ms | 806 ms | 0 ms | 10 ms | 866 ms |
| 2016 | 7,000,000 | webgl2 | bidirectional | 32 | 100 ms | 844 ms | 0 ms | 8 ms | 952 ms |
| 2016 | 7,000,000 | webgl2 | bidirectional | 50 | 44 ms | 801 ms | 0 ms | 10 ms | 855 ms |
| 2016 | 7,000,000 | webgl2 | bidirectional | 180 | 57 ms | 817 ms | 0 ms | 9 ms | 883 ms |
| 2016 | 7,000,000 | webgl2 | exhaustive | 360 | 59 ms | 815 ms | 0 ms | 11 ms | 885 ms |

## Duration Summary

| Profile | Algorithm | SL | Stage | Cone length | Min | Max | Mean | Std dev | Samples |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| webgl2 | bidirectional | 32 | alphaPrecomputeMs | 2,000,000 | 47 ms | 100 ms | 77.2 ms | 21.461 ms | 5 |
| webgl2 | bidirectional | 32 | rawConesMs | 2,000,000 | 808 ms | 860 ms | 828.4 ms | 21.676 ms | 5 |
| webgl2 | bidirectional | 32 | intersectionsMs | 2,000,000 | 0 ms | 1 ms | 0.2 ms | 0.4 ms | 5 |
| webgl2 | bidirectional | 32 | finalConesMs | 2,000,000 | 8 ms | 9 ms | 8.6 ms | 0.49 ms | 5 |
| webgl2 | bidirectional | 32 | totalMs | 2,000,000 | 864 ms | 959 ms | 914.4 ms | 39.963 ms | 5 |
| webgl2 | bidirectional | 50 | alphaPrecomputeMs | 2,000,000 | 52 ms | 62 ms | 57.8 ms | 3.544 ms | 5 |
| webgl2 | bidirectional | 50 | rawConesMs | 2,000,000 | 803 ms | 884 ms | 841.8 ms | 26.888 ms | 5 |
| webgl2 | bidirectional | 50 | intersectionsMs | 2,000,000 | 0 ms | 1 ms | 0.2 ms | 0.4 ms | 5 |
| webgl2 | bidirectional | 50 | finalConesMs | 2,000,000 | 9 ms | 10 ms | 9.6 ms | 0.49 ms | 5 |
| webgl2 | bidirectional | 50 | totalMs | 2,000,000 | 866 ms | 955 ms | 909.4 ms | 29.452 ms | 5 |
| webgl2 | bidirectional | 180 | alphaPrecomputeMs | 2,000,000 | 48 ms | 63 ms | 54.8 ms | 6.145 ms | 5 |
| webgl2 | bidirectional | 180 | rawConesMs | 2,000,000 | 809 ms | 892 ms | 827.2 ms | 32.431 ms | 5 |
| webgl2 | bidirectional | 180 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | finalConesMs | 2,000,000 | 9 ms | 11 ms | 9.8 ms | 0.748 ms | 5 |
| webgl2 | bidirectional | 180 | totalMs | 2,000,000 | 868 ms | 950 ms | 891.8 ms | 29.661 ms | 5 |
| webgl2 | exhaustive | 360 | alphaPrecomputeMs | 2,000,000 | 51 ms | 60 ms | 56.2 ms | 3.544 ms | 5 |
| webgl2 | exhaustive | 360 | rawConesMs | 2,000,000 | 810 ms | 955 ms | 870.2 ms | 64.969 ms | 5 |
| webgl2 | exhaustive | 360 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | finalConesMs | 2,000,000 | 9 ms | 10 ms | 9.2 ms | 0.4 ms | 5 |
| webgl2 | exhaustive | 360 | totalMs | 2,000,000 | 870 ms | 1,023 ms | 935.6 ms | 65.043 ms | 5 |
| webgl2 | bidirectional | 32 | alphaPrecomputeMs | 4,000,000 | 59 ms | 102 ms | 83.8 ms | 17.337 ms | 5 |
| webgl2 | bidirectional | 32 | rawConesMs | 4,000,000 | 804 ms | 882 ms | 839 ms | 31.68 ms | 5 |
| webgl2 | bidirectional | 32 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | finalConesMs | 4,000,000 | 8 ms | 10 ms | 9.2 ms | 0.748 ms | 5 |
| webgl2 | bidirectional | 32 | totalMs | 4,000,000 | 911 ms | 951 ms | 932 ms | 16.297 ms | 5 |
| webgl2 | bidirectional | 50 | alphaPrecomputeMs | 4,000,000 | 54 ms | 63 ms | 57.8 ms | 3.487 ms | 5 |
| webgl2 | bidirectional | 50 | rawConesMs | 4,000,000 | 803 ms | 992 ms | 847.2 ms | 72.532 ms | 5 |
| webgl2 | bidirectional | 50 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | finalConesMs | 4,000,000 | 9 ms | 10 ms | 9.2 ms | 0.4 ms | 5 |
| webgl2 | bidirectional | 50 | totalMs | 4,000,000 | 873 ms | 1,055 ms | 914.2 ms | 70.59 ms | 5 |
| webgl2 | bidirectional | 180 | alphaPrecomputeMs | 4,000,000 | 49 ms | 60 ms | 55 ms | 3.742 ms | 5 |
| webgl2 | bidirectional | 180 | rawConesMs | 4,000,000 | 812 ms | 977 ms | 852.6 ms | 62.535 ms | 5 |
| webgl2 | bidirectional | 180 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | finalConesMs | 4,000,000 | 9 ms | 10 ms | 9.4 ms | 0.49 ms | 5 |
| webgl2 | bidirectional | 180 | totalMs | 4,000,000 | 871 ms | 1,042 ms | 917 ms | 62.989 ms | 5 |
| webgl2 | exhaustive | 360 | alphaPrecomputeMs | 4,000,000 | 50 ms | 74 ms | 58.2 ms | 8.588 ms | 5 |
| webgl2 | exhaustive | 360 | rawConesMs | 4,000,000 | 806 ms | 851 ms | 820.2 ms | 15.917 ms | 5 |
| webgl2 | exhaustive | 360 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | finalConesMs | 4,000,000 | 9 ms | 11 ms | 10 ms | 0.632 ms | 5 |
| webgl2 | exhaustive | 360 | totalMs | 4,000,000 | 866 ms | 916 ms | 888.4 ms | 17.048 ms | 5 |
| webgl2 | bidirectional | 32 | alphaPrecomputeMs | 7,000,000 | 49 ms | 102 ms | 80.8 ms | 24.375 ms | 5 |
| webgl2 | bidirectional | 32 | rawConesMs | 7,000,000 | 829 ms | 873 ms | 852.8 ms | 16.302 ms | 5 |
| webgl2 | bidirectional | 32 | intersectionsMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | finalConesMs | 7,000,000 | 8 ms | 11 ms | 9.4 ms | 1.02 ms | 5 |
| webgl2 | bidirectional | 32 | totalMs | 7,000,000 | 887 ms | 986 ms | 943 ms | 32.9 ms | 5 |
| webgl2 | bidirectional | 50 | alphaPrecomputeMs | 7,000,000 | 44 ms | 60 ms | 53.4 ms | 6.248 ms | 5 |
| webgl2 | bidirectional | 50 | rawConesMs | 7,000,000 | 801 ms | 887 ms | 821.6 ms | 32.776 ms | 5 |
| webgl2 | bidirectional | 50 | intersectionsMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | finalConesMs | 7,000,000 | 9 ms | 10 ms | 9.8 ms | 0.4 ms | 5 |
| webgl2 | bidirectional | 50 | totalMs | 7,000,000 | 855 ms | 955 ms | 884.8 ms | 35.969 ms | 5 |
| webgl2 | bidirectional | 180 | alphaPrecomputeMs | 7,000,000 | 55 ms | 57 ms | 56 ms | 0.894 ms | 5 |
| webgl2 | bidirectional | 180 | rawConesMs | 7,000,000 | 810 ms | 819 ms | 815.6 ms | 3.262 ms | 5 |
| webgl2 | bidirectional | 180 | intersectionsMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | finalConesMs | 7,000,000 | 8 ms | 23 ms | 11.8 ms | 5.636 ms | 5 |
| webgl2 | bidirectional | 180 | totalMs | 7,000,000 | 873 ms | 898 ms | 883.4 ms | 8.261 ms | 5 |
| webgl2 | exhaustive | 360 | alphaPrecomputeMs | 7,000,000 | 52 ms | 59 ms | 56.2 ms | 2.315 ms | 5 |
| webgl2 | exhaustive | 360 | rawConesMs | 7,000,000 | 807 ms | 918 ms | 834 ms | 42.157 ms | 5 |
| webgl2 | exhaustive | 360 | intersectionsMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | finalConesMs | 7,000,000 | 9 ms | 12 ms | 10.4 ms | 1.2 ms | 5 |
| webgl2 | exhaustive | 360 | totalMs | 7,000,000 | 876 ms | 979 ms | 900.6 ms | 39.409 ms | 5 |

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
