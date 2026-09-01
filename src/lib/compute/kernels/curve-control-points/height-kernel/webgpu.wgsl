// height-kernel.wgsl
// Fusionné S2+S3 : calcule speedRatio, méthode de la sécante pour h, écrit P/Q élevés
// Sécante : 2 points initiaux h0=0, h1=h_init, converge super-linéairement (~ord 1.618)

const f32 R_M    = 6371000.0;
const f32 DISTANCE_THRESHOLD_M = 2000000.0;
const i32 MAX_ITER = 50;
const f32 TOLERANCE_M = 10.0;

@group(0) @binding(0) var<storage, read> curve_controls: array<vec4<f32>>;
@group(0) @binding(1) var<uniform> u_Vmax: f32;
@group(0) @binding(2) var<uniform> u_theta: f32;
@group(0) @binding(3) var<storage, read> vmodeBuffer: array<f32>;
@group(0) @binding(4) var<storage, read_write> hBuffer: array<vec4<f32>>;

const GL_NODES = array<f32, 5>(
    0.0469100770306680036,
    0.230765344947158454,
    0.5,
    0.769234655052841546,
    0.953089922969331997
);

const GL_WEIGHTS = array<f32, 5>(
    0.118463442528094544,
    0.239314335249683234,
    0.284444444444444444,
    0.239314335249683234,
    0.118463442528094544
);

fn bezierArcLength(A: vec3<f32>, P: vec3<f32>, Q: vec3<f32>, B: vec3<f32>) -> f32 {
    var length = 0.0;
    for (var i = 0; i < 5; i = i + 1) {
        let t = GL_NODES[i];
        let w = GL_WEIGHTS[i];
        let u = 1.0 - t;
        let deriv = 3.0 * u * u * (P - A) + 6.0 * u * t * (Q - P) + 3.0 * t * t * (B - Q);
        length = length + w * length(deriv);
    }
    return length;
}

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    let N = u32(curve_controls.length() / 4u);
    if (i >= N) { return; }

    let base = i * 4u;
    let A  = vec3<f32>(curve_controls[base + 0u].xyz);
    let P0 = vec3<f32>(curve_controls[base + 1u].xyz);
    let Q0 = vec3<f32>(curve_controls[base + 2u].xyz);
    let B  = vec3<f32>(curve_controls[base + 3u].xyz);
    let Vmode = vmodeBuffer[i];

    let Vmax = u_Vmax;
    let theta = u_theta;
    let dist_m = R_M * theta;

    let Vmodel: f32;
    if (dist_m <= DISTANCE_THRESHOLD_M) {
        Vmodel = (R_M * theta * Vmode) / DISTANCE_THRESHOLD_M;
    } else {
        Vmodel = Vmode;
    }

    let speedRatio = (Vmax * theta) / (2.0 * Vmodel);
    let L_target = theta * R_M * speedRatio;

    let len_P0 = length(P0);
    let len_Q0 = length(Q0);
    let P_dir = P0 / len_P0;
    let Q_dir = Q0 / len_Q0;

    var h: f32 = 0.0;

    if (speedRatio <= 1.0) {
        h = 0.0;
    } else {
        let h0: f32 = 0.0;
        let h1: f32 = theta * R_M * max(1.0, speedRatio - 1.0) * 0.5;

        let P0_h = P_dir * (R_M + h0);
        let Q0_h = Q_dir * (R_M + h0);
        let L0 = bezierArcLength(A, P0_h, Q0_h, B);

        if (abs(L0 - L_target) < TOLERANCE_M) {
            h = h0;
        } else {
            let P1_h = P_dir * (R_M + h1);
            let Q1_h = Q_dir * (R_M + h1);
            let L1 = bezierArcLength(A, P1_h, Q1_h, B);

            if (abs(L1 - L_target) < TOLERANCE_M) {
                h = h1;
            } else {
                var h_prev = h0;
                var h_curr = h1;
                var L_prev = L0;
                var L_curr = L1;
                var converged = false;

                for (var iter = 0; iter < MAX_ITER; iter = iter + 1) {
                    let slope = (L_curr - L_prev) / (h_curr - h_prev);
                    if (abs(slope) < 1e-6) {
                        h = h_curr;
                        converged = true;
                        break;
                    }
                    let h_next = h_curr - (L_curr - L_target) / slope;
                    if (h_next < 0.0) { h_next = 0.0; }

                    let P_next = P_dir * (R_M + h_next);
                    let Q_next = Q_dir * (R_M + h_next);
                    let L_next = bezierArcLength(A, P_next, Q_next, B);

                    if (abs(L_next - L_target) < TOLERANCE_M) {
                        h = h_next;
                        converged = true;
                        break;
                    }

                    h_prev = h_curr;
                    L_prev = L_curr;
                    h_curr = h_next;
                    L_curr = L_next;
                }

                if (!converged) {
                    h = h_curr;
                }
            }
        }
    }

    let P_final = P_dir * (R_M + h);
    let Q_final = Q_dir * (R_M + h);

    let outBase = i * 4u;
    hBuffer[outBase + 0u] = vec4<f32>(A, 1.0);
    hBuffer[outBase + 1u] = vec4<f32>(P_final, 1.0);
    hBuffer[outBase + 2u] = vec4<f32>(Q_final, 1.0);
    hBuffer[outBase + 3u] = vec4<f32>(B, 1.0);
}
