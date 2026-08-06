export const WGL2_CONTRACTS = {
  TPAYS_RAY_CAST: {
    city_data_unit: 0,
    contour_meta_unit: 1,
    contour_nvectors_unit: 2,
  },
  STATIC_TOWN: {
    city_lon_lat_unit: 0,
  },
  RAW_CONES: {
    city_matrices_unit: 0,
    city_links_unit: 1,
    city_prev_link_index_by_sample_unit: 2,
    city_next_link_index_by_sample_unit: 3,
  },
  CONE_INTERSECTIONS: {
    city_matrices_unit: 0,
    raw_rim_ecef_unit: 1,
    overlap_candidates_unit: 2,
    overlap_candidate_counts_unit: 3,
  },
  FINAL_CONES: {
    city_matrices_unit: 0,
    raw_rim_ecef_unit: 1,
  },
  FINAL_CURVES: {
    curve_controls_unit: 0,
  },
  FINAL_COUNTRIES: {
    city_matrices_unit: 0,
    terrain_map_unit: 1,
  }
} as const;
