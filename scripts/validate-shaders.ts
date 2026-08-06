import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const KERNELS_DIR = resolve(ROOT, 'src', 'lib', 'compute', 'kernels');
const MANIFESTS_DIR = resolve(ROOT, 'src', 'lib', 'compute', 'gpu', 'manifests');

// ─── Résolution des concaténations de shaders ───────────────────────────────

/** 
 * Résout un nom de fichier WGSL en tenant compte des concaténations.
 * Ex: "final-cones" = "shared/projection/webgpu.wgsl" + "final-cones/webgpu.wgsl"
 */
const WGSL_CONCAT_MAP: Record<string, string[]> = {
  'final-cones': ['shared/projection/webgpu.wgsl', 'final-cones/webgpu.wgsl'],
  'final-countries': ['shared/projection/webgpu.wgsl', 'final-countries/webgpu.wgsl'],
  'final-curves': ['shared/projection/webgpu.wgsl', 'final-curves/webgpu.wgsl'],
};

const PIPELINE_TO_KERNEL_MAP: Record<string, string> = {
  tpays_ray_cast: 'country-ray-cast',
  static_town: 'static-town',
  raw_cones: 'raw-cones',
  cone_intersections: 'cone-intersections',
  final_cones: 'final-cones',
  final_curves: 'final-curves',
  final_countries: 'final-countries',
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

// ─── Parsing WebGL2 (GLSL) ─────────────────────────────────────────────────

function parseGlslTextureUnits(source: string): Map<string, number> {
  const regex = /uniform\s+(?:highp\s+)?(?:sampler2D|usampler2D)\s+(\w+);/g;
  const textures = new Map<string, number>();
  // Les unités de texture en WebGL2 sont assignées via gl.uniform1i, pas dans le shader.
  // On ne peut pas les extraire du GLSL, on les extrait du code TS.
  let match;
  while ((match = regex.exec(source)) !== null) {
    textures.set(match[1], -1); // Marqueur "inconnu", sera résolu par le manifeste
  }
  return textures;
}

// ─── Parsing du manifeste (TS) ──────────────────────────────────────────────

function parseManifestFile(filePath: string): Record<string, Record<string, number>> {
  const source = readFileSync(filePath, 'utf-8');
  const result: Record<string, Record<string, number>> = {};
  
  // Extraire les blocs du manifeste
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
  const errors: ValidationError[] = [];

  // Validation WebGPU uniquement (les bindings WebGL2 sont assignés dans le code TS, pas dans le GLSL)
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