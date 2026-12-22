import {
  cp,
  mkdir,
  readdir,
  readFile,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { deflateSync } from "node:zlib";

const root = process.cwd();
const sourceDir = path.join(root, "datasets");
const outDir = path.join(root, "public", "datasets");
const rawOutDir = path.join(outDir, "raw");

async function listDatasetDirs(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  return entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
}

async function listFilesRecursive(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await listFilesRecursive(full)));
    else files.push(full);
  }
  return files.sort();
}

async function buildLegacyZipBlob(datasetName) {
  const datasetPath = path.join(sourceDir, datasetName);
  const files = (await readdir(datasetPath, { withFileTypes: true }))
    .filter((e) => e.isFile())
    .map((e) => e.name)
    .sort();
  const payload = [];
  for (const name of files) {
    const text = await readFile(path.join(datasetPath, name), "utf8");
    payload.push({ name, text });
  }
  const json = JSON.stringify(payload);
  return deflateSync(Buffer.from(json, "utf8"), { level: 9 });
}

async function main() {
  const info = await stat(sourceDir).catch(() => null);
  if (!info?.isDirectory()) {
    throw new Error(`Missing datasets directory: ${sourceDir}`);
  }

  await mkdir(outDir, { recursive: true });
  await mkdir(rawOutDir, { recursive: true });

  // Preserve source datasets; publish raw copy for Vite/GitHub Pages static serving.
  await cp(sourceDir, rawOutDir, { recursive: true });

  const datasets = await listDatasetDirs(sourceDir);
  const filesByDataset = {};
  for (const ds of datasets) {
    const dsPath = path.join(sourceDir, ds);
    const entries = await readdir(dsPath, { withFileTypes: true });
    filesByDataset[ds] = entries
      .filter((e) => e.isFile())
      .map((e) => e.name)
      .sort();
  }
  const manifest = {
    datasets,
    filesByDataset,
    format: "both",
    rawPath: "datasets/raw",
    legacyPath: "datasets/legacy",
  };
  await writeFile(
    path.join(outDir, "datasets.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );

  // Legacy compatibility (master): zipped blob per dataset folder + dataset name list.
  const legacyDir = path.join(outDir, "legacy");
  await mkdir(legacyDir, { recursive: true });
  await writeFile(
    path.join(legacyDir, "datasets.json"),
    `${JSON.stringify(datasets)}\n`,
  );
  for (const name of datasets) {
    const blob = await buildLegacyZipBlob(name);
    await writeFile(path.join(legacyDir, name), blob);
  }

  const rawFiles = await listFilesRecursive(rawOutDir);
  console.log(
    `Prepared datasets: ${datasets.length} datasets, ${rawFiles.length} raw files.`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
