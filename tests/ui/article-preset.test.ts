import { describe, expect, it } from "vitest";
import {
  CC_BY_ATTRIBUTION,
  parseArticlePreset,
  serializeArticlePreset,
} from "../../src/ui/article-preset.js";
import { createUiShellStore } from "../../src/ui/shell-state.js";

describe("REQ-UI-004: Lot 5B Article Preset JSON & PNG Attribution", () => {
  it("serializes and parses an article preset round-trip", () => {
    const store = createUiShellStore();
    store.setDatasetId("Germany");
    store.updateControls({
      year: 2010,
      projectionStart: "globe",
      projectionEnd: "conicEquidistant",
      projectionPercent: 100,
      coneShapeMode: "deformed",
      corridorProfileMode: "smooth",
      modeCurveShapes: { 31: "ignore" },
    });

    const json = serializeArticlePreset({
      datasetId: "Germany",
      controls: store.state.controls,
      camera: {
        mode: "orthographic",
        position: [100, 200, 300],
        target: [10, 20, 30],
        orthoHalfHeight: 500_000,
      },
      hud: {
        showAngleProtractor: false,
        showTimeScale: true,
        showArcsLegend: true,
        showYearBadge: true,
      },
    });

    const parsed = parseArticlePreset(json);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.datasetId).toBe("Germany");
    expect(parsed.controls.year).toBe(2010);
    expect(parsed.controls.projectionEnd).toBe("conicEquidistant");
    expect(parsed.controls.coneShapeMode).toBe("deformed");
    expect(parsed.controls.modeCurveShapes?.[31]).toBe("ignore");
    expect(parsed.camera?.position).toEqual([100, 200, 300]);
    expect(parsed.hud?.showYearBadge).toBe(true);
  });

  it("rejects malformed or unsupported preset JSON", () => {
    expect(() => parseArticlePreset("{bad")).toThrow();
    expect(() =>
      parseArticlePreset(JSON.stringify({ schemaVersion: 99 })),
    ).toThrow();
  });

  it("exposes exact CC-BY attribution string", () => {
    expect(CC_BY_ATTRIBUTION).toBe(
      "CC-BY — Software: F. Abdou | Data: A. L'Hostis",
    );
  });
});
