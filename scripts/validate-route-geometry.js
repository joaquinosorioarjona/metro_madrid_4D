import fs from "node:fs";
import { buildMetroGraph, calculateFastestRoute } from "../src/components/map/routePlannerEngine.js";

const dataDirectory = new URL("../public/data/", import.meta.url);
const read = name => JSON.parse(fs.readFileSync(new URL(name, dataDirectory), "utf8"));

const graph = buildMetroGraph(
  read("metro-recorridos.geojson"),
  read("metro-tramos.geojson"),
  read("metro-lineas.geojson")
);

const errors = [];
const sourceCounts = {};
for (const edge of graph.edges) {
  sourceCounts[edge.geometrySource] = (sourceCounts[edge.geometrySource] || 0) + 1;
  const from = graph.nodes.get(edge.from);
  const to = graph.nodes.get(edge.to);
  const coordinates = edge.geometry;
  if (!Array.isArray(coordinates) || coordinates.length < 2) {
    errors.push(`${from?.name || edge.from} → ${to?.name || edge.to}: no se encontró un trazado en metro_lineas`);
    continue;
  }
  const endpointError = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (endpointError(coordinates[0], from.coordinates) > 1e-8) errors.push(`${from.name}: el trazado no empieza en la estación`);
  if (endpointError(coordinates.at(-1), to.coordinates) > 1e-8) errors.push(`${to.name}: el trazado no termina en la estación`);
  if (edge.geometrySource !== "metro_lineas") errors.push(`${from.name} → ${to.name}: fuente geométrica distinta de metro_lineas`);
}

const nodes = [...graph.nodes.values()];
const originNode = nodes.find(node => node.name === "LUCERO");
const destinationNode = nodes.find(node => node.name === "SOL");
let transferTest = null;
if (originNode && destinationNode) {
  try {
    transferTest = calculateFastestRoute(
      graph,
      { ...originNode, distanceMeters: 0 },
      { ...destinationNode, distanceMeters: 0 }
    );
    if (transferTest.transfers < 1) errors.push("La prueba LUCERO → SOL no ha generado ningún transbordo.");
    if (transferTest.geometry.length !== transferTest.legs.length) errors.push("El número de geometrías no coincide con los tramos de línea.");
    for (const [index, geometry] of transferTest.geometry.entries()) {
      if (geometry.length < 2) errors.push(`El tramo ${index + 1} no contiene geometría suficiente.`);
    }
  } catch (error) {
    errors.push(`No se pudo validar LUCERO → SOL: ${error.message}`);
  }
} else {
  errors.push("No se encontraron LUCERO y SOL en la red.");
}

console.log(`Nodos: ${graph.nodes.size}`);
console.log(`Conexiones dirigidas: ${graph.edges.length}`);
console.log(`Geometrías por origen: ${JSON.stringify(sourceCounts)}`);
if (transferTest) console.log(`Prueba LUCERO → SOL: ${transferTest.legs.map(leg => leg.lineLabel).join(" → ")} | ${transferTest.transfers} transbordo(s)`);

if (errors.length) {
  console.error("\nErrores geométricos:", errors.slice(0, 40).join("\n"));
  process.exitCode = 1;
} else {
  console.log("Validación correcta: todas las conexiones siguen la geometría de metro_lineas.");
}
