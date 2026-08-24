#!/usr/bin/env node
import { execSync } from 'node:child_process';

// Simple test to check if debug page loads
console.log('Testing debug page load...');
try {
    const response = execSync('curl -s http://localhost:5173/debug', { encoding: 'utf8' });
    if (response.includes('Debug — shrivelingCore')) {
        console.log('✅ Debug page loads successfully');
        console.log('🔍 Status check:', response.includes('Core initialisé') ? 'Core initialized' : 'Core not initialized');
    } else {
        console.log('❌ Debug page did not load correctly');
    }
} catch (error) {
    console.log('❌ Could not access debug page:', error.message);
}
