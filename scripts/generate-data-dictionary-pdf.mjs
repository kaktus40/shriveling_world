#!/usr/bin/env node
/**
 * Generate PDF from data-dictionary.md using pandoc
 * Produces a clean, printable PDF document
 */

import { execSync } from 'child_process';
import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const rootDir = join(__dirname, '..');
const mdPath = join(rootDir, 'docs', 'data-dictionary', 'data-dictionary.md');
const pdfPath = join(rootDir, 'docs', 'data-dictionary', 'data-dictionary.pdf');

console.log('Generating PDF from Markdown using pandoc...');
console.log(`Input: ${mdPath}`);
console.log(`Output: ${pdfPath}`);

try {
  // Use pandoc to convert markdown to PDF
  // --toc = table of contents
  // --pdf-engine=xelatex = better font support
  // -V geometry:margin=2.5cm = page margins
  // -V fontsize=10pt = font size
  // --highlight-style=tango = code highlighting
  const cmd = [
    'pandoc',
    '"' + mdPath + '"',
    '-o',
    '"' + pdfPath + '"',
    '--toc',
    '--toc-depth=3',
    '--pdf-engine=xelatex',
    '-V geometry:margin=2.5cm',
    '-V fontsize=10pt',
    '-V documentclass=article',
    '--highlight-style=tango',
    '-f markdown+grid_tables+pipe_tables',
    '--metadata=title:"Shriveling World - Data Dictionary"',
    '--metadata=author:"Fluidity Team"',
    '--metadata=date:"' + new Date().toISOString().split('T')[0] + '"'
  ].join(' ');

  console.log('\nExecuting: pandoc...');
  execSync(cmd, { stdio: 'inherit', cwd: rootDir });

  console.log('\n✅ PDF generated successfully!');
  console.log(`Output: ${pdfPath}`);

  // Get file size
  const stats = readFileSync(pdfPath);
  console.log(`Size: ${(stats.length / 1024).toFixed(1)} KB`);

} catch (error) {
  console.error('\n❌ Error generating PDF:', error.message);
  console.error('\nMake sure pandoc and xelatex are installed:');
  console.error('\n  Debian/Ubuntu:');
  console.error('    sudo apt-get install pandoc texlive-xetex texlive-fonts-recommended');
  console.error('\n  Arch Linux (with paru):');
  console.error('    paru -S pandoc texlive-xetex texlive-basic texlive-fonts-recommended texlive-latexrecommended');
  console.error('    # or with pacman:');
  console.error('    sudo pacman -S pandoc texlive-xetex texlive-basic texlive-fonts-recommended texlive-latexrecommended');
  process.exit(1);
}
