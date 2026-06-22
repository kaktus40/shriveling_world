struct FinalConeUniforms {
        values: vec4<f32>, // earthRadius, cityCount, azimuthSampleCount, globeRadius
        projection: vec4<f32>, // startModeIndex, endModeIndex, percent, 0
        projection_settings_start_a: vec4<f32>, // refLon, refLat, refHeight, standardParallel1
        projection_settings_start_b: vec4<f32>, // standardParallel2, zCoeff, 0, 0
        projection_settings_end_a: vec4<f32>, // refLon, refLat, refHeight, standardParallel1
        projection_settings_end_b: vec4<f32>, // standardParallel2, zCoeff, 0, 0
}

@group(0) @binding(0) var<storage, read> ciseled_cone_rim_ecef: array<vec4<f32>>;
@group(0) @binding(1) var<storage, read> town_boundary_angular: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> town_boundary_ecef: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> raw_cone_rim_ecef: array<vec4<f32>>;
@group(0) @binding(4) var<uniform> restriction_mode: vec4<f32>;
@group(0) @binding(5) var<uniform> uniforms: FinalConeUniforms;
@group(0) @binding(6) var<storage, read_write> final_cone_geometry_ecef: array<vec4<f32>>;

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
        let sample_index = global_id.x;
        let city_index = global_id.y;
        let city_count = u32(uniforms.values.y);
        let azimuth_sample_count = u32(uniforms.values.z);
        if (city_index >= city_count || sample_index >= azimuth_sample_count) {
                return;
        }

        let ray_index = city_index * azimuth_sample_count + sample_index;
        let mode = i32(restriction_mode.x);
        let raw_rim = raw_cone_rim_ecef[ray_index];
        let ciseled = ciseled_cone_rim_ecef[ray_index];
        let boundary_angular = town_boundary_angular[ray_index];
        let boundary = town_boundary_ecef[ray_index];

        var final_rim = ciseled;
        if (mode == 0 || mode == 1) {
                final_rim = raw_rim;
        }

        if (mode == 1 || mode == 3) {
                let source_distance = length(final_rim.xyz);
                let boundary_distance = boundary_angular.z * uniforms.values.x;
                if (boundary_angular.w > 0.0 && boundary_distance > 0.0 && boundary_distance < source_distance) {
                        final_rim = vec4<f32>(boundary.xyz, 1.0);
                }
        }

        let projected = project_display_from_ecef(
                final_rim.xyz,
                uniforms.values.w,
                uniforms.values.x,
                uniforms.projection_settings_start_a.xyz,
                uniforms.projection_settings_start_a.w,
                uniforms.projection_settings_start_b.x,
                uniforms.projection_settings_start_b.y,
                uniforms.projection_settings_end_a.xyz,
                uniforms.projection_settings_end_a.w,
                uniforms.projection_settings_end_b.x,
                uniforms.projection_settings_end_b.y,
                i32(uniforms.projection.x),
                i32(uniforms.projection.y),
                uniforms.projection.z,
        );

        // UV Calculation (Equirectangular)
        let geo = ecef_to_geographic(final_rim.xyz, uniforms.values.x);
        let u = geo.x * (1.0 / (2.0 * PI)) + 0.5;
        let v = geo.y * (1.0 / PI) + 0.5;

        // Output stored in pairs of vec4<f32>
        final_cone_geometry_ecef[ray_index * 2u] = vec4<f32>(projected, u);
        final_cone_geometry_ecef[ray_index * 2u + 1u] = vec4<f32>(v, 0.0, 0.0, 0.0);
}
