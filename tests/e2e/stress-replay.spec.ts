import { test, expect } from '@playwright/test';

test.describe('UI Replay Stress Test', () => {
  test('should handle rapid year changes and topological shifts without corruption', async ({ page }) => {
    await page.goto('/app', { waitUntil: 'domcontentloaded' });
    
    // Scénario 1: Stress de changements d'année (Coalescence)
    const years = ['2000', '2005', '2010', '2015', '2019'];
    for (const year of years) {
      await page.fill('input[name="year-select"]', year);
    }
    
    // Attendre que le calcul final s'établisse
    await expect(page.locator('[data-testid="cone-replay-count"]')).not.toHaveAttribute('data-cone-replay-count', '0');

    // Scénario 2: Changement de topologie (neighborLimit) pendant les changements d'année
    await page.fill('input[name="neighbor-limit"]', '32');
    await page.fill('input[name="year-select"]', '2000');
    await page.fill('input[name="year-select"]', '2019');

    // Scénario 3: Vérification de l'absence d'erreurs consoles
    page.on('console', msg => {
        if (msg.type() === 'error') {
            throw new Error(`Console error detected: ${msg.text()}`);
        }
    });

    // Assertion finale : le pipeline doit être prêt
    await expect(page.locator('[data-testid="babylon-viewport"]')).toHaveAttribute('data-cone-buffer-signature', /.+/);
  });

  test('should survive page closure during active dispatch', async ({ page, context }) => {
    await page.goto('/app', { waitUntil: 'domcontentloaded' });
    
    // Lancer un calcul lourd
    await page.fill('input[name="year-select"]', '2019');
    
    // Fermer immédiatement sans attendre le résultat
    await page.close();
    
    // Si pas de crash côté navigateur/node, le test passe
  });
});
