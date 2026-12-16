
import fs from "node:fs/promises";

// ============================================================
// METRO MADRID 4D — GENERADOR DE RECORRIDOS METRO LIGERO
// ============================================================
// Agrupa los tramos oficiales por línea, itinerario y sentido.
// Ordena mediante NUMEROORDEN y concatena las geometrías.
// Solo procesa ML1, ML2 y ML3.
// ============================================================

const INPUT = "data/metro-ligero-lineas.geojson";
const OUTPUT = "data/metro-ligero-recorridos.geojson";

const MAX_GAP_METERS = 20;

const ALLOWED_LINES = new Set(["ML1", "ML2", "ML3"]);

function distanceMeters(a, b) {
  const R = 6371000;
  const toRad = value => value * Math.PI / 180;

  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const dLat = lat2 - lat1;
  const dLon = toRad(b[0] - a[0]);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) *
    Math.sin(dLon / 2) ** 2;

  return 2 * R * Math.asin(Math.sqrt(h));
}

function calculateLength(coordinates) {
  let total = 0;

  for (let i = 1; i < coordinates.length; i++) {
    total += distanceMeters(coordinates[i - 1], coordinates[i]);
  }

  return total;
}

// ============================================================
// 1. LECTURA
// ============================================================

const input = JSON.parse(await fs.readFile(INPUT, "utf8"));

if (!Array.isArray(input.features)) {
  throw new Error("El GeoJSON no contiene una colección de features válida.");
}

// ============================================================
// 2. AGRUPACIÓN POR LÍNEA, ITINERARIO Y SENTIDO
// ============================================================

const groups = new Map();

for (const feature of input.features) {
  const p = feature.properties || {};

  const lineCode = String(p.lineCode ?? "").trim().toUpperCase();
  const itinerary = String(p.CODIGOITINERARIO ?? "").trim();
  const direction = String(p.SENTIDO ?? "").trim();
  const order = Number(p.NUMEROORDEN);

  if (!ALLOWED_LINES.has(lineCode)) continue;

  if (!itinerary || !direction || !Number.isFinite(order)) {
    console.warn("Tramo omitido por falta de datos:", p);
    continue;
  }

  if (feature.geometry?.type !== "LineString") {
    console.warn("Geometría no válida:", feature.id ?? "sin ID");
    continue;
  }

  const coordinates = feature.geometry.coordinates;

  if (!Array.isArray(coordinates) || coordinates.length < 2) {
    console.warn("Tramo sin coordenadas suficientes:", feature.id ?? "sin ID");
    continue;
  }

  const key = `${lineCode}|${itinerary}|${direction}`;

  if (!groups.has(key)) groups.set(key, []);

  groups.get(key).push(feature);
}

// ============================================================
// 3. ORDENACIÓN Y CONCATENACIÓN
// ============================================================

const routeFeatures = [];
const errors = [];

for (const [key, segments] of groups) {
  segments.sort((a, b) =>
    Number(a.properties.NUMEROORDEN) -
    Number(b.properties.NUMEROORDEN)
  );

  const coordinates = [];
  const stations = [];

  let maxGap = 0;
  let continuityOK = true;

  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    const p = segment.properties;
    const part = segment.geometry.coordinates;

    stations.push({
      code: String(p.CODIGOESTACION ?? ""),
      name: p.DENOMINACION ?? "Estación",
      order: Number(p.NUMEROORDEN),
      longitude: part[0][0],
      latitude: part[0][1]
    });

    if (i === 0) {
      coordinates.push(...part);
      continue;
    }

    const previous = coordinates[coordinates.length - 1];
    const next = part[0];

    const gap = distanceMeters(previous, next);
    maxGap = Math.max(maxGap, gap);

    if (gap > MAX_GAP_METERS) {
      continuityOK = false;

      errors.push({
        route: key,
        order: p.NUMEROORDEN,
        gapMeters: Number(gap.toFixed(2))
      });
    }

    coordinates.push(...part.slice(1));
  }

  const first = segments[0].properties;

  const lineCode = String(first.lineCode).toUpperCase();
  const lineName = first.lineName || `Metro Ligero ${lineCode.slice(-1)}`;
  const color = first.color || "#8064A2";

  const lengthMeters = calculateLength(coordinates);

  routeFeatures.push({
    type: "Feature",
    properties: {
      line: lineCode,
      lineCode,
      lineLabel: lineName,
      label: lineCode,
      color,

      itineraryId: key.split("|")[1],
      direction: key.split("|")[2],

      segmentCount: segments.length,
      stationCount: stations.length,
      stations,

      lengthMeters: Number(lengthMeters.toFixed(2)),
      lengthKm: Number((lengthMeters / 1000).toFixed(3)),

      maxConnectionGapMeters: Number(maxGap.toFixed(2)),
      continuityOK
    },
    geometry: {
      type: "LineString",
      coordinates
    }
  });
}

// ============================================================
// 4. RESULTADO Y VALIDACIÓN
// ============================================================

const routeCollection = {
  type: "FeatureCollection",
  features: routeFeatures
};

const invalidRoutes = routeFeatures.filter(
  feature => !feature.properties.continuityOK
);

await fs.writeFile(
  OUTPUT,
  JSON.stringify(routeCollection),
  "utf8"
);

// ============================================================
// 5. INFORME
// ============================================================

console.log("\n======================================");
console.log(" METRO LIGERO — RECORRIDOS");
console.log("======================================");

console.log("Tramos originales:", input.features.length);
console.log("Recorridos generados:", routeFeatures.length);
console.log(
  "Recorridos continuos:",
  routeFeatures.length - invalidRoutes.length
);
console.log("Recorridos con discontinuidades:", invalidRoutes.length);

console.log("\nDetalle de recorridos:");

for (const route of routeFeatures) {
  const p = route.properties;

  console.log(
    `${p.lineCode} | Itinerario ${p.itineraryId} | ` +
    `Sentido ${p.direction} | ` +
    `${p.stationCount} estaciones | ` +
    `${p.lengthKm} km | ` +
    `Continuidad: ${p.continuityOK ? "OK" : "REVISAR"}`
  );
}

if (errors.length > 0) {
  console.log("\nDiscontinuidades detectadas:");

  for (const error of errors) {
    console.log(error);
  }
}

console.log("\nArchivo generado:", OUTPUT);
console.log("======================================\n");
