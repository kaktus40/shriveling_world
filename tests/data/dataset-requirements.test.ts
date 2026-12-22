/**
 * @module tests/data/dataset-requirements.test
 * Atomic REQ placeholders for REQ-DATA-001..011.
 */

import { describe, it } from "vitest";

describe("REQ-DATA-001", () => {
  it.todo(
    "parses and validates required CSVs (optional radius, unique road, empty eYearEnd) and optional GeoJSON/enrichment CSVs",
  );
});

describe("REQ-DATA-002", () => {
  it.todo(
    "inspects every CSV and reports structural errors with file, line, column, and value",
  );
});

describe("REQ-DATA-003", () => {
  it.todo("never silently coerces or drops invalid structural rows");
});

describe("REQ-DATA-004", () => {
  it.todo(
    "blocks load on ambiguous CSV dialect and requests explicit configuration",
  );
});

describe("REQ-DATA-005", () => {
  it.todo(
    "enforces unique integer cityCode and resolves network/enrichment references",
  );
});

describe("REQ-DATA-006", () => {
  it.todo(
    "produces deterministic byte-equivalent preparedData sorted by cityCode",
  );
});

describe("REQ-DATA-007", () => {
  it.todo(
    "computes yearly speed series per historical interpolation/extrapolation rules",
  );
});

describe("REQ-DATA-008", () => {
  it.todo(
    "keeps previous published scene visible until structural validation succeeds before clean swap",
  );
});

describe("REQ-DATA-009", () => {
  it.todo(
    "keeps previous scene on structural validation failure and leaves no partial scene on post-validation failure",
  );
});

describe("REQ-DATA-010", () => {
  it.todo("does not allow cancelling an in-progress dataset load");
});

describe("REQ-DATA-011", () => {
  it.todo(
    "releases raw CSV text after successful preparation unless debug retention is enabled",
  );
});
