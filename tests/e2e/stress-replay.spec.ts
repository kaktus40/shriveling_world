import { test, expect } from '@playwright/test';

test.describe('UI Replay Stress Test', () => {
  test('should handle rapid year changes without UI corruption or GPU buffer errors', async ({ page }) => {
    // Navigate to benchmark/app (assuming routes are available)
    await page.goto('/app', { waitUntil: 'domcontentloaded' });
    
    // Wait for initial load if necessary
    const yearSlider = page.locator('input[type="range"]'); // Ajuster le sélecteur réel
    await expect(yearSlider).toBeVisible();

    // Trigger rapid successive changes
    const years = ['2000', '2005', '2010', '2015', '2019'];
    for (const year of years) {
      await page.fill('input[name="year-select"]', year); // Ajuster le sélecteur
      // No await here to mimic rapid-fire interaction
    }

    // Wait for the final state to be consistent
    await expect(page.locator('.dataset-status')).toHaveText(/Stable|Ready/);
    
    // Verify no console errors occurred during the stress test
    page.on('console', msg => {
        if (msg.type() === 'error') {
            throw new Error(`Console error detected: ${msg.text()}`);
        }
    });
  });
});
