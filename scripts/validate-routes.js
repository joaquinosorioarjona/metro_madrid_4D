import fs from "node:fs";
import { buildMetroGraph, calculateFastestRoute } from "../src/components/map/routePlannerEngine.js";

const dataDirectory = new URL("../public/data/", import.meta.url);
const read = name => JSON.parse(fs.readFileSync(new URL(name, dataDirectory), "utf8"));

const graph = buildMetroGraph(
  read("metro-recorridos.geojson"),
  read("metro-tramos.geojson")
);

const errors = [];
const linesPresent = new Set(graph.edges.map(edge => edge.line));

for (const line of ["ML1", "ML2", "ML3"]) {
  if (!linesPresent.has(line)) errors.push(`No se han incorporado conexiones de ${line}.`);
}

function getNode(name) {
  const normalized = name.normalize("NFD").replace(/\p{Diacritic}/gu, "").toUpperCase();
  return [...graph.nodes.values()].find(node =>
    node.name.normalize("NFD").replace(/\p{Diacritic}/gu, "").toUpperCase() === normalized
  );
}

function testRoute(fromName, toName, requiredLine, label) {
  const from = getNode(fromName);
  const to = getNode(toName);
  if (!from || !to) {
    errors.push(`${label}: no se encontraron las estaciones ${fromName} y/o ${toName}.`);
    return null;
  }
  try {
    const result = calculateFastestRoute(
      graph,
      { ...from, distanceMeters: 0 },
      { ...to, distanceMeters: 0 }
    );
    if (requiredLine && !result.legs.some(leg => leg.line === requiredLine)) {
      errors.push(`${label}: el itinerario calculado no utiliza ${requiredLine}.`);
    }
    return result;
  } catch (error) {
    errors.push(`${label}: ${error.message}`);
    return null;
  }
}

// Pares de estaciones interiores de cada línea para comprobar que sus tramos
// forman parte del grafo y pueden utilizarse en el cálculo.
const ml1 = testRoute("PALAS DE REY", "MARIA TUDOR", "ML1", "Prueba ML1");
const ml2 = testRoute("BERNA", "AVENIDA DE EUROPA", "ML2", "Prueba ML2");
const ml3 = testRoute("CIUDAD DE LA IMAGEN", "CIUDAD DEL CINE", "ML3", "Prueba ML3");

// Comprueba un itinerario que requiere transbordo entre Metro Ligero y Metro.
const interchange = testRoute("CIUDAD DE LA IMAGEN", "CASA DE CAMPO", null, "Prueba de transbordo");
if (interchange && !interchange.legs.some(leg => leg.line.startsWith("ML")) ) {
  errors.push("La prueba de transbordo no utiliza ninguna línea de Metro Ligero.");
}
if (interchange && !interchange.legs.some(leg => !leg.line.startsWith("ML"))) {
  errors.push("La prueba de transbordo no enlaza con Metro convencional.");
}
if (interchange && interchange.transfers < 1) {
  errors.push("La prueba de transbordo no ha generado ningún cambio de línea.");
}

console.log(`Estaciones/nodos: ${graph.nodes.size}`);
console.log(`Conexiones dirigidas: ${graph.edges.length}`);
console.log(`Líneas incluidas: ${[...linesPresent].sort().join(", ")}`);
if (ml1) console.log(`ML1: ${ml1.legs.map(leg => leg.lineLabel).join(" → ")}`);
if (ml2) console.log(`ML2: ${ml2.legs.map(leg => leg.lineLabel).join(" → ")}`);
if (ml3) console.log(`ML3: ${ml3.legs.map(leg => leg.lineLabel).join(" → ")}`);
if (interchange) console.log(`Transbordo: ${interchange.legs.map(leg => leg.lineLabel).join(" → ")} | ${interchange.transfers} transbordo(s)`);

if (errors.length) {
  console.error("\nErrores de validación:", errors.join("\n"));
  process.exitCode = 1;
} else {
  console.log("Validación correcta: Metro convencional y ML1/ML2/ML3 están disponibles para el planificador.");
}
