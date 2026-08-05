export const WGPU_CONTRACTS = {
  TPAYS_RAY_CAST: {
    city_data: 0,
    contour_meta: 1,
    contour_nvectors: 2,
    uniforms: 3,
    output_t_pays: 4,
  },
  STATIC_TOWN: {
    city_lon_lat: 0,
    uniforms: 1,
    city_matrices: 2,
  },
  RAW_CONES: {
    uniforms: 0,
    city_matrices: 1,
    city_links: 2,
    city_prev_link_index: 3,
    city_next_link_index: 4,
    raw_rim_ecef: 5,
  },
  CONE_INTERSECTIONS: {
    city_matrices: 0,
    raw_rim_ecef: 1,
    overlap_candidates: 2,
    overlap_candidate_counts: 3,
    uniforms: 4,
    t_cones: 5,
  },
  FINAL_CONES: {
    uniforms: 0,
    raw_rim_ecef: 1,
    t_pays: 2,
    t_cones: 3,
    output_geometry: 4,
    output_uvs: 5,
  },
  FINAL_CURVES: {
    curve_controls: 0,
    uniforms: 1,
    output_positions: 2,
  },
  FINAL_COUNTRIES: {
    city_matrices: 0,
    projection_settings: 1,
    terrain_map: 2,
    output_geometry: 3,
  }
} as const;
