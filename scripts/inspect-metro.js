
import fs from "node:fs/promises";

const stations = JSON.parse(
  await fs.readFile("data/metro-estaciones.geojson", "utf8")
);

const sections = JSON.parse(
  await fs.readFile("data/metro-tramos.geojson", "utf8")
);

function summarize(features, field) {
  const counts = {};

  for (const feature of features) {
    const value = feature.properties[field] ?? "(sin dato)";
    counts[value] = (counts[value] || 0) + 1;
  }

  return Object.entries(counts)
    .sort(([a], [b]) => a.localeCompare(b, "es", {
      numeric: true
    }));
}

console.log("\n=== ESTACIONES ===");
console.log("Total:", stations.features.length);
console.log("Líneas (LINEAS):");
console.table(summarize(stations.features, "LINEAS"));

console.log("\n=== TRAMOS ===");
console.log("Total:", sections.features.length);
console.log("Líneas (NUMEROLINEAUSUARIO):");
console.table(
  summarize(sections.features, "NUMEROLINEAUSUARIO")
);

console.log("\nCódigos de gestión:");
console.table(
  summarize(sections.features, "CODIGOGESTIONLINEA")
);
