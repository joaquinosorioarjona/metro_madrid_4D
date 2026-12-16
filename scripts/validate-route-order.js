import fs from "node:fs";
import { prepareStations, prepareMetroLines } from "../src/components/map/dataPreparation.js";
import { prepareTrainRoutes } from "../src/components/map/trainRouteEngine.js";

const dataDirectory = new URL("../public/data/", import.meta.url);
const read = name => JSON.parse(fs.readFileSync(new URL(name, dataDirectory), "utf8"));

const stations = prepareStations(read("metro-estaciones-preparadas.geojson"));
const lines = prepareMetroLines(read("metro-lineas.geojson"));
const routes = prepareTrainRoutes(
  read("metro-recorridos.geojson"),
  lines,
  stations
);

const errors = [];
for (const route of routes) {
  const names = route.stations.map(station => station.name);
  const distances = route.stations.map(station => station.distanceMeters);
  const monotonic = distances.every((distance, index) =>
    index === 0 || distance >= distances[index - 1]
  );
  if (!monotonic) errors.push(`${route.line} / ${route.itineraryId}: distancias fuera de orden`);
  if (names.some(name => !name)) errors.push(`${route.line} / ${route.itineraryId}: parada sin nombre`);
  console.log(
    `${route.line} sentido ${route.direction} (${route.itineraryId}): ` +
    `${names.length} paradas | ${names[0]} → ${names.at(-1)}`
  );
}

console.log(`\nEstaciones puntuales: ${stations.features.length}`);
console.log(`Itinerarios: ${routes.length}`);
if (errors.length) {
  console.error("\nErrores:", errors.join("\n"));
  process.exitCode = 1;
} else {
  console.log("Validación correcta: todas las secuencias están ordenadas.");
}
