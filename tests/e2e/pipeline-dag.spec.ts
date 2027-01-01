import { expect, test } from "@playwright/test";

test("Pipeline / DAG tab is 2nd in rail, displays left-to-right DAG, and switches variants on click", async ({
  page,
}) => {
  await page.goto("/");

  // Verify tab ordering: General -> Pipeline / DAG -> Cones & Borders
  const tabTestIds = await page
    .locator(".sw-tab-rail button[data-testid^='tab-']")
    .evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
  expect(tabTestIds.slice(0, 3)).toEqual([
    "tab-general",
    "tab-pipeline",
    "tab-cones",
  ]);

  // Pipeline / DAG tab must be disabled before a dataset is loaded
  await expect(page.getByTestId("tab-pipeline")).toBeDisabled();

  // Load dataset 19
  await page.getByTestId("dataset-select").selectOption("19");
  await page.getByTestId("load-dataset-btn").click();
  await expect(page.getByTestId("load-phase")).toHaveText("ready", {
    timeout: 20_000,
  });

  // Open Pipeline / DAG tab (full-screen directly, not in narrow column)
  await expect(page.getByTestId("tab-pipeline")).toBeEnabled();
  await page.getByTestId("tab-pipeline").click();
  await expect(page.getByTestId("pipeline-dag-panel")).toBeVisible();
  await expect(page.getByTestId("dag-canvas")).toBeVisible();

  // Hovering a non-variant generator shows its short summary
  const rawConesNode = page.getByTestId("dag-node-raw-cones");
  await rawConesNode.hover();
  await expect(page.getByTestId("dag-hover-summary")).toBeVisible();
  await expect(page.getByTestId("dag-hover-summary")).toContainText(
    "raw-cones",
  );

  // Left-clicking a non-variant generator opens its documentation modal with SVG diagram
  await rawConesNode.click();
  await expect(page.getByTestId("dag-doc-modal")).toBeVisible();
  await expect(page.getByTestId("dag-doc-modal")).toContainText("Objective");
  await expect(page.getByTestId("dag-doc-modal").locator("svg")).toBeVisible();
  await page.getByTestId("dag-doc-modal-close").click();
  await expect(page.getByTestId("dag-doc-modal")).toBeHidden();

  // Left-clicking a variant box opens modal showing ALL variants in that group
  const o7Node = page.getByTestId("dag-node-cone-intersections-o7");
  const exhNode = page.getByTestId("dag-node-cone-intersections-exhaustive");
  await expect(o7Node).toBeVisible();
  await expect(exhNode).toBeVisible();
  await expect(o7Node).toContainText("ACTIVE");
  await expect(exhNode).toContainText("PAUSED");

  await o7Node.click();
  await expect(page.getByTestId("dag-doc-modal")).toBeVisible();
  await expect(page.getByTestId("dag-doc-modal")).toContainText(
    "cone-intersections-o7",
  );
  await expect(page.getByTestId("dag-doc-modal")).toContainText(
    "cone-intersections-exhaustive",
  );
  await page.getByTestId("dag-doc-modal-close").click();

  // Right-clicking a yellow variant box opens the variant context menu
  await o7Node.click({ button: "right" });
  await expect(page.getByTestId("dag-variant-menu")).toBeVisible();
  await page
    .getByTestId("dag-variant-option-cone-intersections-exhaustive")
    .click();
  await expect(exhNode).toContainText("ACTIVE");
  await expect(o7Node).toContainText("PAUSED");

  // Close button dismisses the full-screen DAG overlay
  await page.getByTestId("dag-close-btn").click();
  await expect(page.getByTestId("pipeline-dag-panel")).toBeHidden();
});
