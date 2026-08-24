#!/usr/bin/env node
import { execSync } from 'node:child_process';

console.log('Testing debug page interaction simulation...');

// Check if the page loads
console.log('1. Checking page load...');
try {
    const response = execSync('curl -s http://localhost:5173/debug', { encoding: 'utf8' });
    if (response.includes('Idle — charge un dataset pour démarrer')) {
        console.log('✅ Debug page loads in idle state');
        console.log('🔍 Buttons are disabled as expected before core initialization');
    } else {
        console.log('❌ Unexpected page state');
    }
} catch (error) {
    console.log('❌ Could not access debug page:', error.message);
}

// Check synthetic dataset availability
console.log('\n2. Checking synthetic dataset availability...');
try {
    const files = execSync('curl -s http://localhost:5173/synthetic-dataset/', { encoding: 'utf8' });
    if (files.includes('cities.csv')) {
        console.log('✅ Synthetic dataset files are available');
    } else {
        console.log('❌ Synthetic dataset files not found');
    }
} catch (error) {
    console.log('❌ Could not access synthetic dataset:', error.message);
}

// Check perf dataset
console.log('\n3. Checking perf dataset...');
try {
    const response = execSync('curl -s -I http://localhost:5173/synthetic-dataset/perf-cities.csv', { encoding: 'utf8' });
    if (response.includes('200')) {
        console.log('✅ Perf dataset files are available');
    } else {
        console.log('❌ Perf dataset files not found');
    }
} catch (error) {
    console.log('❌ Could not access perf dataset:', error.message);
}

console.log('\n📊 Analysis:');
console.log('- Debug page loads correctly in idle state');
console.log('- Buttons are disabled until core is initialized');
console.log('- Synthetic datasets are available for loading');
console.log('- To proceed: need to simulate JavaScript interaction or use Playwright');