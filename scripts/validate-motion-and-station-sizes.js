import fs from "node:fs";
import {
  prepareMetroLines,
  prepareStations,
  buildStationCubeFeatures
} from "../src/components/map/dataPreparation.js";
import {
  prepareTrainRoutes,
  getTrainMotionAtTime
} from "../src/components/map/trainRouteEngine.js";

const read = name => JSON.parse(fs.readFileSync(new URL(`../public/data/${name}`, import.meta.url), "utf8"));
const rawRoutes = read("metro-recorridos.geojson");
const rawLines = read("metro-lineas.geojson");
const rawStations = read("metro-estaciones-preparadas.geojson");
const lines = prepareMetroLines(rawLines);
const stations = prepareStations(rawStations);
const routes = prepareTrainRoutes(rawRoutes, lines, stations);

const normalize = value => String(value || "")
  .normalize("NFD").replace(/\p{Diacritic}/gu, "")
  .toUpperCase().trim();

const expectedL5A = ["AEROPUERTO T1-T2-T3", "ALAMEDA DE OSUNA", "EL CAPRICHO"];
const expectedL5B = ["EL CAPRICHO", "ALAMEDA DE OSUNA", "AEROPUERTO T1-T2-T3"];
const expectedL11A = [
  "CONDE DE CASAL", "ATOCHA", "PALOS DE LA FRONTERA", "MADRID RÍO",
  "COMILLAS", "PLAZA ELIPTICA", "ABRANTES", "PAN BENDITO",
  "SAN FRANCISCO", "CARABANCHEL ALTO", "LA PESETA", "LA FORTUNA"
];
const checks = [];
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
  checks.push(message);
};

for (const [line, direction, expected] of [
  ["5", "1", expectedL5A],
  ["5", "2", expectedL5B],
  ["11", "1", expectedL11A],
  ["11", "2", [...expectedL11A].reverse()]
]) {
  const route = routes.find(r => r.line === line && r.direction === direction);
  assert(Boolean(route), `Existe L${line}, sentido ${direction}`);
  const names = route.stations.map(s => normalize(s.name));
  if (line === "5" && direction === "1") {
    assert(expected.every((name, i) => names[i] === normalize(name)), "L5 sentido 1 comienza Aeropuerto–Alameda–El Capricho");
  } else if (line === "5" && direction === "2") {
    assert(expected.every((name, i) => names[names.length - expected.length + i] === normalize(name)), "L5 sentido 2 termina El Capricho–Alameda–Aeropuerto");
  } else {
    assert(names.length === 12 && expected.every((name, i) => names[i] === normalize(name)), `L11 sentido ${direction} contiene las 12 estaciones en orden`);
  }

  assert(route.motionTimeline.segments.length === route.stations.length, `L${line} sentido ${direction}: cada estación tiene parada programada`);
  if (line === "5") {
    assert(route.stations.length === 33, `L5 sentido ${direction}: recuento de 33 estaciones`);
  }
  if (line === "11") {
    assert(route.stations.length === 12, `L11 sentido ${direction}: recuento de 12 estaciones`);
  }
  let previous = -1;
  for (const stop of route.stations) {
    assert(Number.isFinite(stop.distanceMeters) && stop.distanceMeters >= previous, `L${line} sentido ${direction}: progresivas monótonas`);
    previous = stop.distanceMeters;
  }

  // La simulación se muestrea a intervalos cortos: no debe retroceder ni saltar.
  let lastDistance = -1;
  for (let t = 0; t <= route.motionTimeline.durationSeconds; t += 0.25) {
    const motion = getTrainMotionAtTime(route.motionTimeline, t);
    assert(Boolean(motion), `L${line} sentido ${direction}: movimiento disponible durante el servicio`);
    assert(motion.distanceMeters + 0.001 >= lastDistance, `L${line} sentido ${direction}: el tren nunca retrocede`);
    assert(motion.distanceMeters <= route.lengthMeters + 0.001, `L${line} sentido ${direction}: el tren no supera el final del trazado`);
    lastDistance = motion.distanceMeters;
  }

  for (const stop of route.motionTimeline.segments) {
    if (stop.endTime > stop.startTime) {
      const mid = (stop.startTime + stop.endTime) / 2;
      const motion = getTrainMotionAtTime(route.motionTimeline, mid);
      assert(motion.stopped && Math.abs(motion.distanceMeters - stop.distanceMeters) < 0.01,
        `L${line} sentido ${direction}: parada estable en ${stop.station}`);
      assert(Math.abs((stop.endTime - stop.startTime) - 22) < 0.001,
        `L${line} sentido ${direction}: 22 segundos de espera en ${stop.station}`);
    }
  }
}

const cubes = buildStationCubeFeatures(stations);
const sizes = new Set(cubes.features.map(f => f.properties._cubeLengthMeters));
assert([120, 180, 250, 300].every(n => sizes.has(n)), "Hay estaciones con los cuatro tamaños cuadrados previstos");
console.log(JSON.stringify({
  checks: checks.length,
  routes: routes.length,
  stations: stations.features.length,
  line5: routes.filter(r => r.line === "5").map(r => ({direction:r.direction, stations:r.stations.length})),
  line11: routes.filter(r => r.line === "11").map(r => ({direction:r.direction, stations:r.stations.length})),
  stationSquareSizes: [...sizes].sort((a,b)=>a-b)
}, null, 2));
