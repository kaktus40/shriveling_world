import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const KERNELS_DIR = resolve(ROOT, 'src', 'lib', 'compute', 'kernels');
const BACKENDS_DIR = resolve(ROOT, 'src', 'lib', 'compute', 'backends');
const MANIFESTS_DIR = resolve(ROOT, 'src', 'lib', 'compute', 'gpu', 'manifests');

// ─── Résolution des concaténations de shaders ───────────────────────────────

const WGSL_CONCAT_MAP: Record<string, string[]> = {
  'final-cones': ['shared/projection/webgpu.wgsl', 'final-cones/webgpu.wgsl'],
  'final-countries': ['shared/projection/webgpu.wgsl', 'final-countries/webgpu.wgsl'],
  'final-curves': ['shared/projection/webgpu.wgsl', 'final-curves/webgpu.wgsl'],
};

const PIPELINE_TO_KERNEL_MAP: Record<string, string> = {
  tpays_ray_cast: 'country-ray-cast',
  static_town: 'static-town',
  pairwise_table: 'pairwise-table',
  raw_cones: 'raw-cones',
  cone_intersections: 'cone-intersections',
  final_cones: 'final-cones',
  final_curves: 'final-curves',
  final_countries: 'final-countries',
  neighbor_extraction: 'neighbor-extraction',
  atlas_extraction: 'atlas-extraction',
  edge_alpha_phase: 'edge-alpha-phase',
  edge_alpha_phase_fused: 'edge-alpha-phase-fused',
  curve_control_points: 'curve-control-points',
  curve_height_kernel: 'curve-control-points/height-kernel',
};

const BACKEND_FILE_MAP: Record<string, string> = {
  tpays_ray_cast: 'webgpu-cone-runtime.ts',
  static_town: 'webgpu-cone-runtime.ts',
  raw_cones: 'webgl2-cone-runtime.ts',
  cone_intersections: 'webgl2-cone-runtime.ts',
  final_cones: 'webgl2-cone-runtime.ts',
  final_curves: 'curve-compute-backend.ts',
  final_countries: 'webgl2-backend.ts',
  neighbor_extraction: 'neighbor-extraction-runtime.ts',
  atlas_extraction: 'atlas-extraction-runtime.ts',
  edge_alpha_phase: 'edge-alpha-phase-runtime.ts',
  edge_alpha_phase_fused: 'edge-alpha-phase-runtime.ts',
  curve_control_points: 'curve-control-points-runtime.ts',
  // curve_height_kernel is WebGPU-only (compute shader)
};

/** 
 * Certains backends WebGL2 n'utilisent pas le préfixe "u_" pour les noms d'uniforms.
 * On définit ici un mapping de préfixe par fichier backend.
 */
const BACKEND_UNIFORM_PREFIX: Record<string, string> = {
  'webgl2-backend.ts': '',
  'neighbor-extraction-runtime.ts': '',
  'atlas-extraction-runtime.ts': '',
  'edge-alpha-phase-runtime.ts': '',
};

function resolveWgslSource(pipelineName: string): string {
  const kernelDir = PIPELINE_TO_KERNEL_MAP[pipelineName] ?? pipelineName;
  const parts = WGSL_CONCAT_MAP[pipelineName] ?? [`${kernelDir}/webgpu.wgsl`];
  return parts.map((p) => readFileSync(resolve(KERNELS_DIR, p), 'utf-8')).join('\n');
}

function resolveGlslSource(pipelineName: string): string {
  const kernelDir = PIPELINE_TO_KERNEL_MAP[pipelineName] ?? pipelineName;
  const path = resolve(KERNELS_DIR, kernelDir, 'webgl2.vert');
  if (!existsSync(path)) return '';
  return readFileSync(path, 'utf-8');
}

function resolveBackendSource(pipelineName: string): string {
  const fileName = BACKEND_FILE_MAP[pipelineName];
  if (!fileName) return '';
  const path = resolve(BACKENDS_DIR, fileName);
  if (!existsSync(path)) return '';
  return readFileSync(path, 'utf-8');
}

// ─── Parsing WebGPU (WGSL) ─────────────────────────────────────────────────

function parseWgslBindings(source: string): Map<string, number> {
  const regex = /@binding\((\d+)\)\s+var<[^>]+>\s+(\w+):/g;
  const bindings = new Map<string, number>();
  let match;
  while ((match = regex.exec(source)) !== null) {
    bindings.set(match[2], parseInt(match[1]));
  }
  return bindings;
}

// ─── Parsing WebGL2 (TypeScript) ───────────────────────────────────────────

/**
 * Extrait les assignations d'unités de texture dans le code TypeScript des backends WebGL2.
 * Patterns:
 *   gl.uniform1i(loc.u_XXX, N)
 *   gl.uniform1i(xloc.u_XXX, N)   (rloc, iloc, etc.)
 *   gl.uniform1i(uVariableName, N) (bare variable)
 *   gl.uniform1i(gl.getUniformLocation(program, 'u_XXX'), N)
 *   { unit: CONST.xxx_unit, ... }  (manifest-driven via bindWebGl2TextureSamplers)
 */
function parseWebGl2TextureUnits(source: string): Map<string, number> {
  const units = new Map<string, number>();

  // Pattern 1: gl.uniform1i(loc.u_XXX, N) or gl.uniform1i(xloc.u_XXX, N);
  const pattern1 = /gl\.uniform1i\(\w*loc\.(\w+),\s*(\d+)\);/g;
  let match;
  while ((match = pattern1.exec(source)) !== null) {
    units.set(match[1], parseInt(match[2]));
  }

  // Pattern 2: gl.uniform1i(gl.getUniformLocation(program, 'u_XXX'), N);
  const pattern2 = /gl\.uniform1i\(gl\.getUniformLocation\(program,\s*'(\w+)'\),\s*(\d+)\);/g;
  while ((match = pattern2.exec(source)) !== null) {
    units.set(match[1], parseInt(match[2]));
  }

  // Pattern 3: gl.uniform1i(uVariableName, N); (bare variable without loc. prefix)
  const pattern3 = /gl\.uniform1i\((\w+),\s*(\d+)\);/g;
  while ((match = pattern3.exec(source)) !== null) {
    const varName = match[1];
    if (varName === 'location' || varName.startsWith('gl.') || varName.includes('loc.')) continue;
    units.set(varName, parseInt(match[2]));
  }

  // Pattern 4: manifest-driven — detect `unit: CONST.xxx_unit` in bindWebGl2TextureSamplers arrays.
  // This finds entries like `{ unit: C.records_unit, texture: ..., uniformLocation: uRecords }`
  // and resolves the unit from the manifest constants embedded in the source.
  const manifestConstPattern = /unit:\s*(\w+)\.(\w+_unit)/g;
  while ((match = manifestConstPattern.exec(source)) !== null) {
    // We'll resolve these against the manifest later; store raw ref for now.
    units.set(match[2], -1); // sentinel: "resolved from manifest"
  }

  // Pattern 5: manifest-driven via WGL2_CONTRACTS.* in gl.uniform1i calls.
  // Detects: gl.uniform1i(loc.u_xxx, WGL2_CONTRACTS.PIPELINE.unit_name)
  // We need to convert the unit_name to the expected GLSL variable name for validation lookup.
  const manifestContractPattern = /gl\.uniform1i\([^,]+,\s*WGL2_CONTRACTS\.\w+\.(\w+_unit)\)/g;
  while ((match = manifestContractPattern.exec(source)) !== null) {
    const unitName = match[1]; // e.g., "city_matrices_unit"
    // Convert to GLSL name: city_matrices_unit -> cityMatrices -> uCityMatrices
    const parts = unitName.replace('_unit', '').split('_');
    const camelName = parts[0] + parts.slice(1).map(p => p[0].toUpperCase() + p.slice(1)).join('');
    const glslName = 'u' + camelName.charAt(0).toUpperCase() + camelName.slice(1);
    units.set(glslName, -1); // sentinel: "resolved from manifest"
  }

  return units;
}

// ─── Parsing du manifeste (TS) ──────────────────────────────────────────────

function parseManifestFile(filePath: string): Record<string, Record<string, number>> {
  const source = readFileSync(filePath, 'utf-8');
  const result: Record<string, Record<string, number>> = {};
  
  const blockRegex = /(\w+):\s*\{([^}]+)\}/g;
  let blockMatch;
  while ((blockMatch = blockRegex.exec(source)) !== null) {
    const pipelineName = blockMatch[1];
    const blockContent = blockMatch[2];
    const entries: Record<string, number> = {};
    const entryRegex = /(\w+):\s*(\d+)/g;
    let entryMatch;
    while ((entryMatch = entryRegex.exec(blockContent)) !== null) {
      entries[entryMatch[1]] = parseInt(entryMatch[2]);
    }
    result[pipelineName] = entries;
  }
  return result;
}

// ─── Validation ─────────────────────────────────────────────────────────────

interface ValidationError {
  pipeline: string;
  bindingName: string;
  expected: number;
  actual: number | null;
  backend: 'webgpu' | 'webgl2';
}

function validate(): boolean {
  const wgpuManifest = parseManifestFile(resolve(MANIFESTS_DIR, 'webgpu.manifest.ts'));
  const wgl2Manifest = parseManifestFile(resolve(MANIFESTS_DIR, 'webgl2.manifest.ts'));
  const errors: ValidationError[] = [];

  // Validation WebGPU
  for (const [pipelineName, expectedBindings] of Object.entries(wgpuManifest)) {
    const pipelineKey = pipelineName.toLowerCase();
    const wgslSource = resolveWgslSource(pipelineKey);
    const actualBindings = parseWgslBindings(wgslSource);

    for (const [name, expected] of Object.entries(expectedBindings)) {
      const actual = actualBindings.get(name);
      if (actual === undefined) {
        errors.push({ pipeline: pipelineName, bindingName: name, expected, actual: null, backend: 'webgpu' });
      } else if (actual !== expected) {
        errors.push({ pipeline: pipelineName, bindingName: name, expected, actual, backend: 'webgpu' });
      }
    }
  }

// Validation WebGL2
  for (const [pipelineName, expectedBindings] of Object.entries(wgl2Manifest)) {
    if (pipelineName === 'STATIC_TOWN' || pipelineName === 'TPAYS_RAY_CAST' || pipelineName === 'EDGE_ALPHA_PHASE_FUSED') continue;
    const pipelineKey = pipelineName.toLowerCase();
    const backendSource = resolveBackendSource(pipelineKey);
    if (!backendSource) continue;
    const actualUnits = parseWebGl2TextureUnits(backendSource);

    for (const [name, expected] of Object.entries(expectedBindings)) {
      const parts = name.replace('_unit', '').split('_');
      const camelName = parts[0] + parts.slice(1).map(p => p[0].toUpperCase() + p.slice(1)).join('');
      const prefix = BACKEND_UNIFORM_PREFIX[BACKEND_FILE_MAP[pipelineKey] ?? ''] ?? 'u_';
      const glslName = prefix + camelName;
      const glslNameU = 'u' + camelName[0].toUpperCase() + camelName.slice(1);
      const actual = actualUnits.get(glslName) ?? actualUnits.get(glslNameU) ?? actualUnits.get(camelName);
      if (actual === undefined) {
        // Check if the backend uses manifest-driven bindings (unit: CONST.xxx_unit)
        const manifestRef = actualUnits.get(name); // name is like "records_unit"
        if (manifestRef === -1) {
          // Backend references this manifest constant → binding is driven by manifest, skip.
          continue;
        }
        errors.push({ pipeline: pipelineName, bindingName: name, expected, actual: null, backend: 'webgl2' });
      } else if (actual === -1) {
        // Binding driven by WGL2_CONTRACTS.* manifest constant - validated via manifest, skip.
        continue;
      } else if (actual !== expected) {
        errors.push({ pipeline: pipelineName, bindingName: name, expected, actual, backend: 'webgl2' });
      }
    }
  }

  // Rapport
  if (errors.length === 0) {
    console.log('✅ All GPU bindings are valid.');
    return true;
  }

  console.error(`❌ Found ${errors.length} binding mismatch(es):\n`);
  for (const err of errors) {
    const actualStr = err.actual !== null ? String(err.actual) : 'MISSING';
    console.error(`   [${err.backend.toUpperCase()}] ${err.pipeline}.${err.bindingName}: expected ${err.expected}, got ${actualStr}`);
  }
  return false;
}

// ─── Main ───────────────────────────────────────────────────────────────────

const ok = validate();
process.exit(ok ? 0 : 1);