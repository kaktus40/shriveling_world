#!/usr/bin/env node
/**
 * Generate flow diagrams from the catalog table in data-dictionary.md.
 *
 * ⚠️  IMPORTANT : pour que ce script fonctionne, le tableau « Catalogue
 * centralisé (graph source) » de `data-dictionary.md` doit être maintenu à
 * jour (colonnes : Buffer / Kernel | Scope | Family | Sources).
 * Toute modification du graphe de dépendances (ajout, renommage, suppression
 * d'un buffer ou d'un kernel) doit être reportée dans ce tableau,
 * sinon les diagrammes PNG seront désynchronisés du code.
 *
 * The table starts at the line after the header:
 * | Buffer / Kernel | Scope | Family | Sources |
 */

import { execSync } from 'child_process';
import { readFileSync, writeFileSync, statSync, unlinkSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, '..');
const mdPath = join(rootDir, 'docs', 'data-dictionary', 'data-dictionary.md');
const outDir = join(rootDir, 'docs', 'data-dictionary');

// Read catalog table from markdown
const content = readFileSync(mdPath, 'utf-8');
const lines = content.split('\n');
let inTable = false;
let headerSeen = false;
const entries = [];

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  if (line.includes('Buffer / Kernel | Scope | Family | Sources')) {
    headerSeen = true;
    inTable = true;
    continue;
  }
  if (!inTable) continue;
  if (line.startsWith('|---') || line.trim() === '') continue;
  if (!line.startsWith('|')) {
    inTable = false;
    continue;
  }
  // Parse table row: | Buffer | Scope | Family | Sources |
  const parts = line.split('|').map(s => s.trim()).filter(Boolean);
  if (parts.length >= 4) {
    const [name, scope, family, sourcesStr] = parts;
    // Skip separator lines
    if (name === 'Buffer / Kernel') continue;
    entries.push({
      name,
      scope: scope.toLowerCase(),
      family: family.toLowerCase(),
      sources: sourcesStr === '-' || sourcesStr === '' ? [] : sourcesStr.split(',').map(s => s.trim()),
    });
  }
}

console.log(`Parsed ${entries.length} entries from catalog table.`);

const C = {
  source: '#f3f4f6', dataset: '#dbeafe', topology: '#dcfce7',
  'per-year': '#ffedd5', dispatch: '#fef9c3', ondemand: '#fce7f3',
};
const FONT = '"Inter,Helvetica,Arial,sans-serif"';

const nodeIds = {};
function nid(name) {
  if (!nodeIds[name]) nodeIds[name] = name.replace(/[^a-zA-Z0-9]/g, '_');
  return nodeIds[name];
}

function buildGraph(familyFilter) {
  const nodes = new Map();
  const edges = [];
  for (const e of entries) {
    if (familyFilter === 'all' || e.family === familyFilter || (familyFilter === 'shared' && ['cone', 'courbe', 'pays', 'shared'].includes(e.family))) {
      nodes.set(e.name, { scope: e.scope, family: e.family });
      for (const s of e.sources) {
        if (s && !s.startsWith('—')) {
          // Ensure source exists
          if (!nodes.has(s)) nodes.set(s, { scope: 'source', family: 'shared' });
          const key = `${s}->${e.name}`;
          // avoid duplicates
          const exists = edges.find(x => x[0] === s && x[1] === e.name);
          if (!exists) edges.push([s, e.name]);
        }
      }
    }
  }
  return { nodes, edges };
}

function generateDot(graph, title) {
  let body = `  labelloc=t;\n  fontsize=16;\n  fontname=${FONT};\n  label="${title.replace(/"/g, '\\"')}";\n\n`;
  for (const [name, info] of graph.nodes) {
    const id = nid(name);
    const fill = info.scope === 'kernel' ? '#c7d2fe' : (C[info.scope] || '#fff');
    const shape = info.scope === 'kernel' ? 'box3d' : 'box';
    body += `  "${id}" [label="${name}" fontname=${FONT} fontsize=9 fillcolor="${fill}" shape=${shape} style="filled,rounded" penwidth="1" fontcolor="#374151"];\n`;
  }
  body += '\n';
  for (const [from, to] of graph.edges) {
    body += `  "${nid(from)}" -> "${nid(to)}" [color="#64748b" arrowsize=0.65 penwidth=1.2];\n`;
  }
  return `digraph G {\n  rankdir=LR;\n  splines=polyline;\n  overlap=false;\n  nodesep=0.35;\n  ranksep=0.65;\n  bgcolor="white";\n  fontname=${FONT};\n  node [margin="0.15,0.1"];\n  edge [color="#64748b"];\n${body}\n}`;
}

const diagrams = [
  { filter: 'all', title: 'Data Dictionary — Complete Data Flow (WebGPU)', file: 'data-dictionary-flow.png' },
  { filter: 'cone', title: 'Family: Cones — raw → fused → final (WebGPU)', file: 'flow-cones.png' },
  { filter: 'courbe', title: 'Family: Courbes — edge-alpha → curves → final (WebGPU)', file: 'flow-courbes.png' },
  { filter: 'pays', title: 'Family: Pays — country-ray-cast → final-countries (WebGPU)', file: 'flow-pays.png' },
];

console.log('Generating from catalog...\n');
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
  // Remove the temporary .dot file
  try { unlinkSync(dotFile); } catch {}
  const stats = statSync(outFile);
  console.log(`  ${d.file.padEnd(30)} ${(stats.size / 1024).toFixed(1).padStart(6)} KB  (${graph.nodes.size} nodes, ${graph.edges.length} edges)`);
}
console.log('\n✅ All diagrams regenerated from data-dictionary.md catalog');
