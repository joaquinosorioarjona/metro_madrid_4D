import fs from "node:fs";
import assert from "node:assert/strict";
import { prepareStations, prepareMetroLines, buildStationCubeFeatures } from "../src/components/map/dataPreparation.js";
import { prepareTrainRoutes } from "../src/components/map/trainRouteEngine.js";
import { generateNetworkDepartures } from "../src/utils/trainScheduleEngine.js";

const read = name => JSON.parse(fs.readFileSync(new URL(`../public/data/${name}`, import.meta.url), "utf8"));
const normalize = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();

const stations = prepareStations(read("metro-estaciones-preparadas.geojson"));
const lines = prepareMetroLines(read("metro-lineas.geojson"));
const routes = prepareTrainRoutes(read("metro-recorridos.geojson"), lines, stations);
const schedules = generateNetworkDepartures({
  data: read("metro-intervalos.json"),
  services: ["L5", "L11"],
  date: new Date(2026, 11, 12),
  from: "06:05",
  to: "01:30",
  strategy: "midpoint"
});

const byLine = line => routes.filter(route => route.line === line);
const names = route => route.stations.map(station => normalize(station.name));
const uniqueCount = line => new Set(byLine(line).flatMap(names)).size;

const l5 = byLine("5");
assert.equal(l5.length, 2, "L5 debe tener dos recorridos/sentidos");
const l5a = l5.find(route => route.direction === "1");
const l5b = l5.find(route => route.direction === "2");
assert.deepEqual(names(l5a).slice(0, 3), ["AEROPUERTO T1-T2-T3", "ALAMEDA DE OSUNA", "EL CAPRICHO"]);
assert.deepEqual(names(l5b).slice(-3), ["EL CAPRICHO", "ALAMEDA DE OSUNA", "AEROPUERTO T1-T2-T3"]);
assert.equal(uniqueCount("5"), 33, "L5 debe contar 33 estaciones únicas");

const l11 = byLine("11");
assert.equal(l11.length, 2, "L11 debe tener dos recorridos/sentidos");
const expectedL11 = [
  "CONDE DE CASAL", "ATOCHA", "PALOS DE LA FRONTERA", "MADRID RIO",
  "COMILLAS", "PLAZA ELIPTICA", "ABRANTES", "PAN BENDITO",
  "SAN FRANCISCO", "CARABANCHEL ALTO", "LA PESETA", "LA FORTUNA"
];
const l11a = l11.find(route => route.direction === "1");
const l11b = l11.find(route => route.direction === "2");
assert.deepEqual(names(l11a), expectedL11);
assert.deepEqual(names(l11b), [...expectedL11].reverse());
assert.equal(uniqueCount("11"), 12, "L11 debe contar 12 estaciones únicas");

for (const route of [...l5, ...l11]) {
  assert.ok(route.stations.every((station, index, list) => index === 0 || station.distanceMeters >= list[index - 1].distanceMeters), `${route.line}/${route.direction}: progresivas no crecientes`);
  for (const station of route.stations) {
    const dwell = route.motionTimeline.segments.find(segment => segment.type === "dwell" && Math.abs(segment.distanceMeters - station.distanceMeters) < 1);
    assert.ok(dwell, `${route.line}/${route.direction}: falta parada/espera en ${station.name}`);
    assert.ok(Array.isArray(schedules[route.serviceId]?.departures) && schedules[route.serviceId].departures.length > 0, `No hay salidas simuladas para ${route.serviceId}`);
  }
}

const stationPrisms = buildStationCubeFeatures(stations);
const prism = stationPrisms.features.find(feature => normalize(feature.properties.stationName) === "ALAMEDA DE OSUNA");
assert.ok(prism, "No se generó el prisma de Alameda de Osuna");
assert.equal(prism.properties._cubeLengthMeters, prism.properties._cubeWidthMeters, "La base de las estaciones debe ser cuadrada");
assert.equal(prism.properties._cubeHeightMeters, 10.5, "La altura de una estación de una línea debe ser la mitad (10,5 m)");

console.log("Validación correcta:");
console.log(`- L5: ${uniqueCount("5")} estaciones; ${l5a.stations.length} paradas por sentido.`);
console.log(`- L11: ${uniqueCount("11")} estaciones; ${l11a.stations.length} paradas por sentido.`);
console.log("- Todas las paradas de L5 y L11 tienen segmento de parada y servicio horario.");
console.log("- Las progresivas son crecientes y los prismas de estación tienen base cuadrada y altura reducida.");
