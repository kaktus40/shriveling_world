#!/usr/bin/env node
import { chromium } from 'playwright';

async function testDebugPage() {
    console.log('🧪 Automated debug page test starting...');
    
    const browser = await chromium.launch({ headless: false });
    const page = await browser.newPage();
    
    try {
        // Navigate to debug page
        console.log('1. Navigating to debug page with WebGPU...');
        await page.goto('http://localhost:5173/debug?profile=webgpu');
        
        // Check initial state
        const statusText = await page.locator('.status').textContent();
        console.log('📍 Initial status:', statusText);
        
        // Check if webgpu failed and fallback to webgl2
        if (statusText.includes('webgl2')) {
            console.log('⚠️ WebGPU not available, using WebGL2 fallback');
        }
        
        // Wait for buttons to be enabled (core should be initialized)
        console.log('2. Waiting for core initialization...');
        await page.waitForSelector('button:not([disabled])', { timeout: 10000 });
        console.log('✅ Core initialized, buttons enabled');
        
        // Load 500 cities dataset (synthetic files exist)
        console.log('3. Loading 500 cities dataset...');
        await page.click('button:has-text("Charger 500 villes")');
        
        // Wait for dataset to load
        await page.waitForFunction(() => {
            const status = document.querySelector('.status')?.textContent;
            return status?.includes('Dataset prêt') || status?.includes('Échec');
        }, { timeout: 30000 });
        
        const loadStatus = await page.locator('.status').textContent();
        console.log('📍 Load status:', loadStatus);
        
        if (loadStatus?.includes('Dataset prêt')) {
            console.log('✅ Dataset loaded successfully');
            
            // Check step chronos
            console.log('4. Checking step chronos...');
            const steps = await page.locator('.step-row').all();
            console.log(`📊 Found ${steps.length} step entries`);
            
            for (const step of steps.slice(0, 10)) {
                const stepName = await step.locator('.step-name').textContent();
                const stepMs = await step.locator('.step-ms').textContent();
                console.log(`   - ${stepName}: ${stepMs}`);
            }
            
            // Try changing year
            console.log('5. Changing year...');
            const yearButtons = await page.locator('.years button').all();
            if (yearButtons.length > 1) {
                await yearButtons[1].click();
                await page.waitForTimeout(2000);
                console.log('✅ Year changed');
                
                // Check for new steps
                const newSteps = await page.locator('.step-row').all();
                console.log(`📊 After year change: ${newSteps.length} step entries`);
            }
            
            // Try changing projection
            console.log('6. Changing projection...');
            await page.selectOption('select', 'Mercator');
            await page.waitForTimeout(2000);
            console.log('✅ Projection changed');
            
            const projectionSteps = await page.locator('.step-row').all();
            console.log(`📊 After projection change: ${projectionSteps.length} step entries`);
            
            // Check for errors
            const errors = await page.locator('.step-error').all();
            if (errors.length > 0) {
                console.log('❌ Found errors:');
                for (const error of errors) {
                    const errorText = await error.textContent();
                    console.log(`   - ${errorText}`);
                }
            } else {
                console.log('✅ No errors found');
            }
            
            // Test profile switching
            console.log('7. Testing profile switch WebGPU → WebGL2...');
            await page.click('button:has-text("WebGL2")');
            await page.waitForTimeout(3000);
            
            const switchStatus = await page.locator('.status').textContent();
            console.log('📍 After profile switch:', switchStatus);
            
            const finalSteps = await page.locator('.step-row').all();
            console.log(`📊 After profile switch: ${finalSteps.length} step entries`);
            
            // Check for errors after switch
            const finalErrors = await page.locator('.step-error').all();
            if (finalErrors.length > 0) {
                console.log('❌ Found errors after profile switch:');
                for (const error of finalErrors) {
                    const errorText = await error.textContent();
                    console.log(`   - ${errorText}`);
                }
            } else {
                console.log('✅ No errors after profile switch');
            }
            
        } else {
            console.log('❌ Dataset load failed');
            const errorText = await page.locator('.error').textContent();
            console.log('Error:', errorText);
        }
        
    } catch (error) {
        console.log('❌ Test failed:', error.message);
    } finally {
        await browser.close();
    }
    
    console.log('🏁 Test completed');
}

testDebugPage().catch(console.error);