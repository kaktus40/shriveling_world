#!/usr/bin/env node
import { exec } from 'child_process';
import { promisify } from 'util';
import { mkdirSync, writeFileSync, readFileSync } from 'fs';
import { resolve } from 'path';
const execAsync = promisify(exec);

const reportRoot = resolve(process.cwd(), 'benchmark', 'reports');
const jsonPath = resolve(reportRoot, 'parity-benchmark-200-cities.latest.json');
const mdPath = resolve(reportRoot, 'parity-benchmark-200-cities.latest.md');

async function runServer() {
  return execAsync('node ./node_modules/vite/bin/vite.js dev --host 127.0.0.1 --port 4174 --configLoader runner');
}

async function runPlaywrightBenchmark() {
  const { stdout, stderr } = await execAsync(
    'npx playwright test --config ./playwright.benchmark.config.ts tests/e2e/benchmarks/parity-benchmark-200-cities.spec.ts',
    { 
      cwd: process.cwd(),
      timeout: 300000 
    }
  );
  
  console.log(stdout);
  if (stderr) console.error(stderr);
  
  // Check if reports were generated
  try {
    const jsonContent = readFileSync(jsonPath, 'utf8');
    const mdContent = readFileSync(mdPath, 'utf8');
    
    console.log('\n=== BENCHMARK RESULTS ===');
    console.log('JSON Report:', jsonPath);
    console.log('Markdown Report:', mdPath);
    console.log('\nResults Summary:');
    console.log(mdContent.substring(0, 500));
    
    return JSON.parse(jsonContent);
  } catch (err) {
    console.error('No benchmark reports found, test may have failed');
    return null;
  }
}

async function main() {
  console.log('Starting parity benchmark for 200 cities...');
  
  // Run the benchmark (it will start its own server via the config)
  try {
    const results = await runPlaywrightBenchmark();
    
    if (results && results.length > 0) {
      console.log(`\nBenchmark completed successfully with ${results.length} profiles`);
      
      // Generate summary
      const summary = {
        dataset: 'synthetic-200',
        cityCount: 200,
        profiles: results.map(r => ({
          profile: r.profile,
          maxUvError: r.maxUvError,
          maxRawRimError: r.maxRawRimError,
          steps: r.steps
        })),
        conclusion: results.every(r => 
          r.cityCount === 200 && 
          r.maxUvError < 1e-3 && 
          r.maxRawRimError < 10
        ) ? 'PASS: All parity checks within tolerance' : 'FAIL: Some parity checks exceeded tolerance'
      };
      
      console.log('\n=== SUMMARY ===');
      console.log(JSON.stringify(summary, null, 2));
    } else {
      console.log('\nBenchmark completed but no results were generated');
    }
  } catch (error) {
    console.error('Benchmark failed:', error);
    process.exit(1);
  }
}

main().catch(console.error);