/**
 * L8 TDD tests for the city-contour-index generator (REQ-GEN-005).
 * Verifies spherical point-in-ring membership with first-containing-contour
 * ordering, boundary-inclusive behavior, compact grouping from vec4 contour
 * points, invalid input rejection, and a real 19-dataset check.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  cityLonLatFromPrepared,
  computeCityContourIndex,
} from "../../src/compute/generators/city-contour-index";
import { computeContourNvectors } from "../../src/compute/generators/contour-nvectors";
import { parseCsvFiles } from "../../src/core/data/csv-parse";
import { classifyDatasetFiles } from "../../src/core/data/dataset-files";
import { DataError } from "../../src/core/data/errors";
import { prepareDataset } from "../../src/core/data/prepared-data";

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function cityCoords(entries: readonly [number, number][]): Float64Array {
  const out = new Float64Array(entries.length * 2);
  entries.forEach(([lonDeg, latDeg], index) => {
    out[index * 2] = radians(lonDeg);
    out[index * 2 + 1] = radians(latDeg);
  });
  return out;
}

function squareRing(
  minLon: number,
  minLat: number,
  maxLon: number,
  maxLat: number,
): [number, number][][] {
  return [
    [
      [minLon, minLat],
      [maxLon, minLat],
      [maxLon, maxLat],
      [minLon, maxLat],
      [minLon, minLat],
    ],
  ];
}

describe("REQ-GEN-005 city-contour-index", () => {
  it("T-REQ-GEN-005-U01 returns the first containing contour index or -1, with boundary included", () => {
    const geojson = {
      name: "two-squares.geojson",
      text: JSON.stringify({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {},
            geometry: {
              type: "Polygon",
              coordinates: squareRing(0, 0, 2, 2),
            },
          },
          {
            type: "Feature",
            properties: {},
            geometry: {
              type: "Polygon",
              coordinates: squareRing(10, 0, 12, 2),
            },
          },
        ],
      }),
    };
    const contours = computeContourNvectors({
      geojsonContours: [geojson],
      maxSegmentRad: 0.005,
    });
    const cities = cityCoords([
      [1, 1], // inside first
      [5, 1], // outside all
      [11, 1], // inside second
      [0, 0], // boundary vertex of first
      [1, 0], // boundary edge of first
      [1, 1], // duplicate inside first -> still 0
    ]);
    const result = computeCityContourIndex({
      cityLonLat: cities,
      contourPoints: contours.contourPoints,
    });
    expect(Array.from(result)).toEqual([0, -1, 1, 0, 0, 0]);

    const none = computeCityContourIndex({
      cityLonLat: cityCoords([
        [1, 1],
        [5, 5],
      ]),
      contourPoints: new Float64Array(),
    });
    expect(Array.from(none)).toEqual([-1, -1]);
  });

  it("T-REQ-GEN-005-U02 indexes the real 19-city dataset against its department contour", () => {
    const dir = "datasets/19";
    const files = [
      {
        name: "cities_v02.csv",
        text: readFileSync(`${dir}/cities_v02.csv`, "utf8") as string,
      },
      {
        name: "transport_modes_v01.csv",
        text: readFileSync(`${dir}/transport_modes_v01.csv`, "utf8") as string,
      },
      {
        name: "transport_mode_speed_v01.csv",
        text: readFileSync(
          `${dir}/transport_mode_speed_v01.csv`,
          "utf8",
        ) as string,
      },
      {
        name: "transport_network_v01.csv",
        text: readFileSync(
          `${dir}/transport_network_v01.csv`,
          "utf8",
        ) as string,
      },
    ];
    const classified = classifyDatasetFiles(files);
    const parsed = parseCsvFiles(files);
    const prepared = prepareDataset(classified, parsed.tables);
    const contours = computeContourNvectors({
      geojsonContours: [
        {
          name: "19.geojson",
          text: readFileSync(`${dir}/19.geojson`, "utf8") as string,
        },
      ],
      maxSegmentRad: 0.01,
    });
    const indices = computeCityContourIndex({
      cityLonLat: cityLonLatFromPrepared(prepared.cities),
      contourPoints: contours.contourPoints,
    });
    expect(indices.length).toBe(prepared.cities.count);
    expect(
      Array.from(indices).every((value) => value === 0 || value === -1),
    ).toBe(true);
    // The 19 CSV stores longitude and latitude swapped; check the real contour
    // with Brive coordinates in lon/lat order.
    const realBrive = computeCityContourIndex({
      cityLonLat: cityCoords([[1.52, 45.14]]),
      contourPoints: contours.contourPoints,
    });
    expect(Array.from(realBrive)).toEqual([0]);
  });

  it("T-REQ-GEN-005-U03 rejects malformed contour points and city coordinates", () => {
    const valid = computeContourNvectors({
      geojsonContours: [
        {
          name: "square.geojson",
          text: JSON.stringify({
            type: "Polygon",
            coordinates: squareRing(0, 0, 1, 1),
          }),
        },
      ],
      maxSegmentRad: 0.1,
    }).contourPoints;
    const cities = cityCoords([[0.5, 0.5]]);
    expect(() =>
      computeCityContourIndex({
        cityLonLat: cities,
        contourPoints: new Float64Array([1, 0, 0]),
      }),
    ).toThrow(DataError);
    expect(() =>
      computeCityContourIndex({
        cityLonLat: cities,
        contourPoints: new Float64Array([1, 0, 0, 0.5]),
      }),
    ).toThrow(DataError);
    expect(() =>
      computeCityContourIndex({
        cityLonLat: cities,
        contourPoints: new Float64Array([1, 0, 0, 0, 1, 0, 0, 2]),
      }),
    ).toThrow(DataError);
    expect(() =>
      computeCityContourIndex({
        cityLonLat: cities,
        contourPoints: new Float64Array([1, 0, 0, 0, Number.NaN, 0, 0, 0]),
      }),
    ).toThrow(DataError);
    expect(() =>
      computeCityContourIndex({
        cityLonLat: new Float64Array([radians(1)]),
        contourPoints: valid,
      }),
    ).toThrow(DataError);
    expect(() =>
      computeCityContourIndex({
        cityLonLat: new Float64Array([Number.NaN, radians(1)]),
        contourPoints: valid,
      }),
    ).toThrow(DataError);
  });
});
