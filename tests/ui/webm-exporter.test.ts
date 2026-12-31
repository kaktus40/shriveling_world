/**
 * @module tests/ui/webm-exporter.test
 * RED/GREEN tests for LOT-19 (`webm-exporter`):
 * WebM MediaRecorder codec selection, year-stepping frame capture, and
 * clean fallback when MediaRecorder is unsupported.
 */

import { describe, expect, it } from "vitest";
import {
  createWebmTimelineRecorder,
  selectSupportedWebmMimeType,
} from "../../src/ui/webm-exporter.js";

describe("LOT-19: webm-exporter", () => {
  it("selects the best supported WebM MIME type or returns null if unsupported", () => {
    expect(selectSupportedWebmMimeType(undefined)).toBeNull();
    const mockRec = {
      isTypeSupported: (mime: string) => mime === "video/webm;codecs=vp8",
    };
    expect(selectSupportedWebmMimeType(mockRec)).toBe("video/webm;codecs=vp8");
  });

  it("throws a clear error when MediaRecorder is unavailable", async () => {
    await expect(
      createWebmTimelineRecorder({
        canvas: {} as HTMLCanvasElement,
        startYear: 1990,
        endYear: 2020,
        fps: 24,
        onStepYear: () => {},
      }),
    ).rejects.toThrow(/MediaRecorder/i);
  });
});
