
import fs from "node:fs/promises";

const stations = JSON.parse(
  await fs.readFile("data/metro-estaciones.geojson", "utf8")
);

const sections = JSON.parse(
  await fs.readFile("data/metro-tramos.geojson", "utf8")
);

// Agrupación de códigos internos en las líneas que verá el usuario.
function normalizeLine(code) {
  const value = String(code || "").trim();

  if (value === "R") return "R";

  const match = value.match(/^(\d+)/);
  return match ? match[1] : null;
}

// Colores cartográficos para diferenciar las líneas.
// Son colores de representación, no una certificación
// de los valores cromáticos oficiales del CRTM.
const lineColors = {
  "1": "#00AEEF",
  "2": "#E30613",
  "3": "#FFDD00",
  "4": "#A05DA5",
  "5": "#79B82A",
  "6": "#8B8B8B",
  "7": "#F58220",
  "8": "#E5007D",
  "9": "#9B1C72",
  "10": "#005B9A",
  "11": "#009B3A",
  "12": "#A78B65",
  "R": "#FFFFFF"
};

// Preparar estaciones y normalizar sus líneas.
const stationFeatures = stations.features.map(feature => {
  const rawLines = String(feature.properties.LINEAS || "")
    .split(",")
    .map(value => value.trim())
    .filter(Boolean);

  const lines = [...new Set(rawLines)]
    .filter(value => value === "R" || /^\d+$/.test(value))
    .sort((a, b) => a.localeCompare(b, "es", { numeric: true }));

  return {
    ...feature,
    properties: {
      ...feature.properties,
      lines,
      stationName: feature.properties.DENOMINACION
    }
  };
});

// Agrupar los tramos sin unir físicamente sus segmentos.
const grouped = new Map();

for (const feature of sections.features) {
  const rawCode = feature.properties.NUMEROLINEAUSUARIO;
  const line = normalizeLine(rawCode);

  if (!line || !lineColors[line]) continue;

  const geometry = feature.geometry;
  if (!geometry) continue;

  const parts = geometry.type === "LineString"
    ? [geometry.coordinates]
    : geometry.type === "MultiLineString"
      ? geometry.coordinates
      : [];

  if (!grouped.has(line)) {
    grouped.set(line, []);
  }

  for (const part of parts) {
    if (part.length >= 2) {
      grouped.get(line).push(part);
    }
  }
}

const lineFeatures = [...grouped.entries()].map(([line, parts]) => ({
  type: "Feature",
  properties: {
    line,
    label: line === "R" ? "Ramal" : `L${line}`,
    color: lineColors[line],
    segmentCount: parts.length
  },
  geometry: {
    type: "MultiLineString",
    coordinates: parts
  }
}));

const lineCollection = {
  type: "FeatureCollection",
  features: lineFeatures
};

const stationCollection = {
  type: "FeatureCollection",
  features: stationFeatures
};

await fs.writeFile(
  "data/metro-lineas.geojson",
  JSON.stringify(lineCollection),
  "utf8"
);

await fs.writeFile(
  "data/metro-estaciones-preparadas.geojson",
  JSON.stringify(stationCollection),
  "utf8"
);

console.log("\nPreparación terminada.");
console.log("Estaciones:", stationFeatures.length);
console.log("\nLíneas y segmentos:");

for (const feature of lineFeatures) {
  console.log(
    feature.properties.label,
    "-",
    feature.properties.segmentCount,
    "segmentos"
  );
}

console.log("\nArchivos creados:");
console.log("data/metro-lineas.geojson");
console.log("data/metro-estaciones-preparadas.geojson");
