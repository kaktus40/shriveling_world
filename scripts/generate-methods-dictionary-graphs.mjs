#!/usr/bin/env node
/**
 * Generate method flow diagrams from the cross-reference table in
 * methods-dictionary.md.
 *
 * ⚠️  IMPORTANT : pour que ce script fonctionne, le tableau « Récapitulatif
 * croisé (fonction → buffers du catalogue) » de `methods-dictionary.md`
 * doit être maintenu à jour (colonnes : Consomme | Fonction | Produit).
 * Toute modification d'une fonction de transformation (ajout, renommage,
 * suppression, changement de buffers consommés/produits) doit être reportée
 * dans ce tableau, sinon les diagrammes PNG seront désynchronisés du code.
 *
 * The table starts at the line after the header:
 * | Fonction | Consomme | Produit (lien data-dictionary.md) |
 */

import { execSync } from 'child_process';
import { readFileSync, writeFileSync, statSync, unlinkSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, '..');
const mdPath = join(rootDir, 'docs', 'data-dictionary', 'methods-dictionary.md');
const outDir = join(rootDir, 'docs', 'data-dictionary');

// Read cross-reference table from markdown
const content = readFileSync(mdPath, 'utf-8');
const lines = content.split('\n');
let inTable = false;
const rows = [];

for (const line of lines) {
  if (line.includes('Fonction | Consomme | Produit')) {
    inTable = true;
    continue;
  }
  if (!inTable) continue;
  if (line.startsWith('|---') || line.trim() === '') continue;
  if (!line.startsWith('|')) {
    inTable = false;
    continue;
  }
  const parts = line.split('|').map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 3) {
    const [functionCell, consumeCell, productCell] = parts;
    if (functionCell.includes('Fonction')) continue;
    rows.push({
      name: functionCell.replace(/[`]/g, ''),
      consume: splitItems(consumeCell),
      produce: splitItems(productCell),
    });
  }
}

function splitItems(cell) {
  return cell
    .replace(/\([^)]*\)/g, '')
    .split(/\s*(?:,|\/|→|\s\+\s)\s*/)
    .map((s) => s.replace(/[`]/g, '').trim())
    .filter((s) => s && s !== 'atlas finale' && s !== 'et timeline');
}

console.log(`Parsed ${rows.length} function rows from cross-reference table.`);

const FUNCTION_COLORS = {
  gpu: '#c7d2fe',
  cpu: '#fef3c7',
  buffer: '#e5e7eb',
};
const SCOPE = {
  source: '#f3f4f6', dataset: '#dbeafe', topology: '#dcfce7',
  'per-year': '#ffedd5', dispatch: '#fef9c3', ondemand: '#fce7f3',
};
const FONT = '"Inter,Helvetica,Arial,sans-serif"';

function isGpuFunction(name) {
  return /WebGpu|GpuRunner|Fused/.test(name);
}

function isBufferNode(name) {
  return !rows.some((r) => r.name === name);
}

function classify(name) {
  const n = name.toLowerCase();
  if (/csv|geojson|world cities|prepareddataset|timeline|modes/.test(n)) return 'dataset';
  if (/phase|annual|annualcone|terrestrial|citylink|links|per-year/.test(n)) return 'per-year';
  if (/matrices|pairwise|atlas|candidate|conelen|edgealpha|alpha|hbuffer|curve|chains|resid/.test(n)) return 'topology';
  return 'source';
}

const nodeIds = {};
function nid(name) {
  if (!nodeIds[name]) nodeIds[name] = name.replace(/[^a-zA-Z0-9]/g, '_');
  return nodeIds[name];
}

function buildGraph(filter) {
  const nodes = new Map();
  const edges = [];
  const addNode = (name, kind) => {
    if (!nodes.has(name)) nodes.set(name, kind);
  };

  for (const r of rows) {
    const gpu = isGpuFunction(r.name);
    const funcKind = gpu ? 'gpu' : 'cpu';
    if (filter === 'all' || (filter === 'gpu' ? gpu : !gpu)) {
      addNode(r.name, funcKind);
      for (const c of r.consume) {
        addNode(c, 'buffer');
        if (!edges.some((e) => e[0] === c && e[1] === r.name)) edges.push([c, r.name]);
      }
      for (const p of r.produce) {
        addNode(p, 'buffer');
        if (!edges.some((e) => e[0] === r.name && e[1] === p)) edges.push([r.name, p]);
      }
    }
  }
  return { nodes, edges };
}

function generateDot(graph, title) {
  let body = `  labelloc=t;\n  fontsize=16;\n  fontname=${FONT};\n  label="${title.replace(/"/g, '\\"')}";\n\n`;
  for (const [name, kind] of graph.nodes) {
    const id = nid(name);
    const isFunc = kind === 'gpu' || kind === 'cpu';
    const fill = isFunc ? FUNCTION_COLORS[kind] : SCOPE[classify(name)] || FUNCTION_COLORS.buffer;
    const shape = kind === 'gpu' ? 'box3d' : 'box';
    const fontColor = isFunc ? '#1f2937' : '#4b5563';
    body += `  "${id}" [label="${name}" fontname=${FONT} fontsize=9 fillcolor="${fill}" shape=${shape} style="filled,rounded" penwidth="1" fontcolor="${fontColor}"];\n`;
  }
  body += '\n';
  for (const [from, to] of graph.edges) {
    body += `  "${nid(from)}" -> "${nid(to)}" [color="#64748b" arrowsize=0.65 penwidth=1.2];\n`;
  }
  return `digraph G {\n  rankdir=LR;\n  splines=polyline;\n  overlap=false;\n  nodesep=0.35;\n  ranksep=0.65;\n  bgcolor="white";\n  fontname=${FONT};\n  node [margin="0.15,0.1"];\n  edge [color="#64748b"];\n${body}\n}`;
}

const diagrams = [
  { filter: 'all', title: 'Methods Dictionary — Complete transformation graph (WebGPU)', file: 'methods-dictionary-flow.png' },
  { filter: 'cpu', title: 'Methods — CPU functions (dataset prep, helpers, atlases)', file: 'methods-flow-cpu.png' },
  { filter: 'gpu', title: 'Methods — GPU functions (kernels, pipelines, readback)', file: 'methods-flow-gpu.png' },
];

console.log('Generating from cross-reference table...\n');
for (const d of diagrams) {
  const graph = buildGraph(d.filter);
  const dot = generateDot(graph, d.title);
  const dotFile = join(outDir, d.file.replace(/\.png$/, '.dot'));
  const outFile = join(outDir, d.file);
  writeFileSync(dotFile, dot);
  try {
    execSync(`dot -Tpng "${dotFile}" -o "${outFile}" -Gdpi=150`, { stdio: 'inherit' });
  } catch (e) {
    console.log('dot error:', e.message);
  }
  try { unlinkSync(dotFile); } catch {}
  const stats = statSync(outFile);
  const funcKinds = [...graph.nodes.values()].filter((k) => k === 'gpu' || k === 'cpu');
  console.log(`  ${d.file.padEnd(30)} ${(stats.size / 1024).toFixed(1).padStart(6)} KB  (${graph.nodes.size} nodes, ${funcKinds.length} functions, ${graph.edges.length} edges)`);
}
console.log('\n✅ All diagrams regenerated from methods-dictionary.md cross-reference table');