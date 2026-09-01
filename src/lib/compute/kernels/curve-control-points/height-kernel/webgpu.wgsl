// height-kernel.wgsl
// Fusionné S2+S3 : calcule speedRatio, recherche binaire de h, écrit P/Q élevés
// Optimisé : L_target calculé une fois, directions normalisées pré-calculées, arrêt à 10m

const f32 R_M    = 6371000.0;       // rayon Earth m (SI)
const f32 DISTANCE_THRESHOLD_M = 2000000.0; // 2000 km in meters (SI)
const i32 MAX_ITER = 100;           // sécurité boucle
const f32 TOLERANCE_M = 10.0;       // 10 mètres

// Bindings
@group(0) @binding(0) var<storage, read> curve_controls: array<vec4<f32>>; // A,P0,Q0,B (16 f32/edge)
@group(0) @binding(1) var<uniform> u_Vmax: f32;                         // vitesse max année (m/s)
@group(0) @binding(2) var<uniform> u_theta: f32;                        // distance angulaire θ (rad)
@group(0) @binding(3) var<storage, read> vmodeBuffer: array<f32>;       // Vmode par edge (m/s)
@group(0) @binding(4) var<storage, read_write> hBuffer: array<vec4<f32>>; // sortie 16 f32 (A,P_final,Q_final,B)

// Gauss-Legendre 5 points nodes and weights (exact values)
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
        // Dérivée B'(t) = 3(1-t)²(P-A) + 6(1-t)t(Q-P) + 3t²(B-Q) - CORRECTED
        let deriv = 3.0 * u * u * (P - A) + 6.0 * u * t * (Q - P) + 3.0 * t * t * (B - Q);
        length = length + w * length(deriv);
    }
    return length;
}

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    let N = u32(curve_controls.length() / 4u); // 4 vec4 par edge
    if (i >= N) return;

    // Lecture invariants
    let base = i * 4u;
    let A  = vec3<f32>(curve_controls[base + 0u].xyz);
    let P0 = vec3<f32>(curve_controls[base + 1u].xyz);
    let Q0 = vec3<f32>(curve_controls[base + 2u].xyz);
    let B  = vec3<f32>(curve_controls[base + 3u].xyz);

    // Vmode spécifique à l'edge
    let Vmode = vmodeBuffer[i];

    // Calculs préliminaires (une seule fois)
    let Vmax = u_Vmax;
    let theta = u_theta;
    let dist_m = R_M * theta;

    // Vmodel selon règle section 3.9 (distinction < / > 2000 km en unités SI)
    let Vmodel: f32;
    if (dist_m <= DISTANCE_THRESHOLD_M) {
        Vmodel = (R_M * theta * Vmode) / DISTANCE_THRESHOLD_M;
    } else {
        Vmodel = Vmode;
    }

    // speedRatio et L_target (calculés une seule fois)
    let speedRatio = (Vmax * theta) / (2.0 * Vmodel);
    let L_target = theta * R_M * speedRatio;

    // Pré-calc directions normalisées
    let len_P0 = length(P0);
    let len_Q0 = length(Q0);
    let P_dir = P0 / len_P0;
    let Q_dir = Q0 / len_Q0;

    // Bornes recherche binaire
    let h_max = theta * R_M * (speedRatio - 1.0);
    var lo = 0.0;
    var hi = h_max;
    var h = 0.0;
    var found = false;

    // Boucle binaire avec critère d'arrêt sur tolérance
    for (var iter = 0; iter < MAX_ITER; iter = iter + 1) {
        let mid = (lo + hi) * 0.5;

        // Points élevés à hauteur mid
        let P_mid = P_dir * (R_M + mid);
        let Q_mid = Q_dir * (R_M + mid);

        // Longueur d'arc
        let Lmid = bezierArcLength(A, P_mid, Q_mid, B);

        // Test tolérance : si on est à moins de 10 m, on sort
        if (abs(Lmid - L_target) < TOLERANCE_M) {
            h = mid;
            found = true;
            break;
        }

        // Ajustement intervalle
        if (Lmid < L_target) {
            lo = mid;
        } else {
            hi = mid;
        }
    }

    // Si la tolérance n'a pas été atteinte, on prend le milieu final
    if (!found) {
        h = (lo + hi) * 0.5;
    }

    // Construction points de contrôle finaux élevés
    let P_final = P_dir * (R_M + h);
    let Q_final = Q_dir * (R_M + h);

    // Écriture dans hBuffer (16 f32 / edge)
    let outBase = i * 4u;
    hBuffer[outBase + 0u] = vec4<f32>(A, 1.0);
    hBuffer[outBase + 1u] = vec4<f32>(P_final, 1.0);
    hBuffer[outBase + 2u] = vec4<f32>(Q_final, 1.0);
    hBuffer[outBase + 3u] = vec4<f32>(B, 1.0);
}
