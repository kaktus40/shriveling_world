import { expect, test } from '@playwright/test';
import { expectNoPageIssues, openRoute, trackPageIssues } from './support';

const reducedDataset = '19 reduced';

test('the app starts inert and loads a reduced dataset on demand', async ({ page }) => {
	const issues = trackPageIssues(page);

	await openRoute(page, '/app');

	await expect(page.getByRole('group', { name: 'Year control' })).toBeVisible();
	await expect(page.getByRole('group', { name: 'Projection control' })).toBeVisible();
	await expect(page.getByRole('navigation', { name: 'Application modules' })).toBeVisible();
	await expect(page.getByRole('status', { name: 'Loading dataset' })).toHaveCount(0);
	await page.waitForFunction(() => Boolean((window as Window & { __appE2e?: unknown }).__appE2e));

	await page.evaluate(() => {
		const api = (window as Window & {
			__appE2e?: {
				setActiveModule?: (module: 'scene' | 'query' | 'measurement' | null) => Promise<void>;
			};
		}).__appE2e;
		return api?.setActiveModule?.('scene') ?? null;
	});
	await expect(page.getByRole('group', { name: 'Application controls' })).toBeVisible();
	await expect(page.getByRole('note')).toContainText('No dataset loaded');

	await page
		.getByRole('group', { name: 'Application controls' })
		.locator('select')
		.first()
		.selectOption(reducedDataset);
	await page.getByRole('button', { name: 'Load dataset' }).click();

	await page.waitForFunction(() => {
		const api = (window as Window & {
			__appE2e?: {
				getSceneStats?: () => {
					hasRenderableDataset: boolean;
				} | null;
			};
		}).__appE2e;
		return Boolean(api?.getSceneStats?.()?.hasRenderableDataset);
	});
	await expect(page.getByRole('status', { name: 'Loading dataset' })).toBeHidden({ timeout: 20_000 });
	await expect(page.getByText(/cities loaded/)).toBeVisible({ timeout: 20_000 });
	await expect(page.getByText(/final cone layer\(s\)/i)).toBeVisible({ timeout: 20_000 });
	await expect(page.getByText('Curve layer ready')).toBeVisible({ timeout: 20_000 });

	const sceneStats = await page.evaluate(() => {
		const stats = (window as Window & {
			__appE2e?: {
				getSceneStats?: () => {
					cityMarkerCount: number;
					countryMeshCount: number;
					coneMeshCount: number;
					businessLayerMeshCount: number;
					hasRenderableDataset: boolean;
				} | null;
			};
		}).__appE2e?.getSceneStats?.();
		return stats;
	});

	expect(sceneStats).not.toBeNull();
	expect(sceneStats?.hasRenderableDataset).toBe(true);
	expect(sceneStats?.cityMarkerCount ?? 0).toBeGreaterThan(0);
	expect(sceneStats?.countryMeshCount ?? 0).toBeGreaterThan(0);
	expect(sceneStats?.coneMeshCount ?? 0).toBeGreaterThan(0);

	const yearRail = page.getByRole('group', { name: 'Year control' });
	const projectionRail = page.getByRole('group', { name: 'Projection control' });
	const yearSlider = yearRail.getByRole('slider');
	const projectionSlider = projectionRail.getByRole('slider');
	const projectionStartSelect = projectionRail.locator('select').nth(0);
	const projectionEndSelect = projectionRail.locator('select').nth(1);

	await expect(yearSlider).toBeVisible();
	await expect(projectionSlider).toBeVisible();
	await expect(yearSlider).toBeEnabled();
	await expect(projectionSlider).toBeEnabled();
	await expect(yearRail.getByRole('slider')).toHaveCount(1);
	await expect(projectionRail.getByRole('slider')).toHaveCount(1);

	const yearBox = await yearSlider.boundingBox();
	const projectionBox = await projectionSlider.boundingBox();
	expect(yearBox).not.toBeNull();
	expect(projectionBox).not.toBeNull();
	if (yearBox && projectionBox) {
		expect(yearBox.x + yearBox.width).toBeLessThan(projectionBox.x);
	}

	await projectionStartSelect.selectOption('Mercator');
	await projectionEndSelect.selectOption('Winkel');
	await expect(projectionStartSelect).toHaveValue('Mercator');
	await expect(projectionEndSelect).toHaveValue('Winkel');

	await page.getByRole('button', { name: 'Query builder and matching cities' }).click();
	await expect(page.getByRole('group', { name: 'Query controls' })).toBeVisible();

	await page.getByRole('button', { name: 'Angle and measurement tools' }).click();
	await expect(page.getByRole('group', { name: 'Measurement tools' })).toBeVisible();

	await expectNoPageIssues(issues);
});
