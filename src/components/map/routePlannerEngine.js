import { distance, featureCollection, nearestPoint, point } from "@turf/turf";

// Parámetros del modelo. La velocidad se toma de VELOCIDADTRAMOANTERIOR
// cuando está disponible en PostGIS; este valor solo cubre datos ausentes.
export const ROUTE_MODEL = Object.freeze({
  fallbackSpeedKmh: 32,
  stationDwellSeconds: 20,
  transferSeconds: 180,
  maxAccessDistanceMeters: 2000,
  walkingSpeedKmh: 4.5
});

function parseJsonValue(value) {
  let parsed = value;
  for (let i = 0; i < 3 && typeof parsed === "string"; i += 1) {
    try { parsed = JSON.parse(parsed); } catch { break; }
  }
  return parsed;
}

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

function validCoordinates(longitude, latitude) {
  return Number.isFinite(Number(longitude)) &&
    Number.isFinite(Number(latitude)) &&
    Math.abs(Number(longitude)) <= 180 &&
    Math.abs(Number(latitude)) <= 90;
}

function getLineCode(value) {
  return String(value || "").trim().toUpperCase();
}

function getTramoIndex(segments) {
  const index = new Map();
  for (const feature of segments?.features || []) {
    const p = feature.properties || {};
    const mode = Number(p.MODO);
    if (mode !== 4 && mode !== 10) continue; // MODO 4 = Metro; MODO 10 = Metro Ligero.
    const itinerary = String(p.CODIGOITINERARIO || "");
    const stationCode = String(p.CODIGOESTACION || "");
    if (!itinerary || !stationCode) continue;

    // En los datos de Metro, CODIGOESTACION identifica la estación DE SALIDA
    // del tramo hacia la siguiente parada del itinerario.
    index.set(`${itinerary}|${stationCode}`, {
      lengthMeters: Number(p.LONGITUDTRAMOANTERIOR),
      speedKmh: Number(p.VELOCIDADTRAMOANTERIOR)
    });
  }
  return index;
}

export function buildMetroGraph(routesFeatureCollection, segmentsFeatureCollection) {
  const nodes = new Map();
  const edges = [];
  const tramoIndex = getTramoIndex(segmentsFeatureCollection);

  for (const routeFeature of routesFeatureCollection?.features || []) {
    const properties = routeFeature.properties || {};
    const line = getLineCode(properties.line);
    if (!line) continue; // Incluye Metro convencional y Metro Ligero.

    let sequence = parseJsonValue(properties.stations);
    if (!Array.isArray(sequence)) continue;
    sequence = sequence.map(item => parseJsonValue(item)).filter(item =>
      item && typeof item === "object" && !Array.isArray(item)
    );
    if (sequence.length < 2) continue;

    const itineraryId = String(properties.itineraryId || properties.itineraryid || "");
    const routeNodes = sequence.map(station => {
      const name = String(station.name || station.stationName || "").trim();
      const key = normalizeText(name);
      const coordinates = [Number(station.longitude), Number(station.latitude)];
      if (!key || !validCoordinates(...coordinates)) return null;

      if (!nodes.has(key)) {
        nodes.set(key, {
          key,
          name,
          coordinates,
          coordinateCount: 1,
          lines: new Set()
        });
      } else {
        const node = nodes.get(key);
        node.coordinates = [
          (node.coordinates[0] * node.coordinateCount + coordinates[0]) / (node.coordinateCount + 1),
          (node.coordinates[1] * node.coordinateCount + coordinates[1]) / (node.coordinateCount + 1)
        ];
        node.coordinateCount += 1;
      }
      nodes.get(key).lines.add(line);
      return { key, name, coordinates, code: String(station.code || "") };
    });

    if (routeNodes.some(node => !node)) continue;
    for (let i = 1; i < routeNodes.length; i += 1) {
      const from = routeNodes[i - 1];
      const to = routeNodes[i];
      if (!from || !to || from.key === to.key) continue;

      // CODIGOESTACION identifica el origen del tramo, no la estación de llegada.
      const tramo = tramoIndex.get(`${itineraryId}|${from.code}`);
      let lengthMeters = tramo?.lengthMeters;
      let speedKmh = tramo?.speedKmh;

      if (!Number.isFinite(lengthMeters) || lengthMeters <= 0) {
        lengthMeters = distance(point(from.coordinates), point(to.coordinates), { units: "kilometers" }) * 1000;
      }
      if (!Number.isFinite(speedKmh) || speedKmh <= 0) {
        speedKmh = ROUTE_MODEL.fallbackSpeedKmh;
      }

      const travelSeconds = lengthMeters / (speedKmh * 1000 / 3600);
      edges.push({
        from: from.key,
        to: to.key,
        line,
        lineLabel: line === "R" ? "Ramal" : line.startsWith("ML") ? line : `L${line}`,
        lengthMeters,
        speedKmh,
        travelSeconds
      });
    }
  }

  const adjacency = new Map();
  for (const node of nodes.values()) {
    node.lines = [...node.lines].sort((a, b) => a.localeCompare(b, "es", { numeric: true }));
    adjacency.set(node.key, new Map());
  }
  for (const edge of edges) {
    const stateKey = `${edge.from}|${edge.line}`;
    if (!adjacency.get(edge.from).has(stateKey)) adjacency.get(edge.from).set(stateKey, []);
    adjacency.get(edge.from).get(stateKey).push(edge);
  }

  return { nodes, edges, adjacency };
}

export function findNearestMetroStation(graph, coordinates) {
  const candidates = [...graph.nodes.values()].map(node => ({
    type: "Feature",
    properties: { key: node.key, name: node.name },
    geometry: { type: "Point", coordinates: node.coordinates }
  }));
  if (!candidates.length) return null;
  const nearest = nearestPoint(point(coordinates), featureCollection(candidates), { units: "meters" });
  const node = graph.nodes.get(nearest.properties.key);
  return {
    ...node,
    distanceMeters: distance(point(coordinates), point(node.coordinates), { units: "meters" })
  };
}

class MinHeap {
  constructor() { this.items = []; }
  push(item) {
    this.items.push(item);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);
      if (this.items[parent].cost <= item.cost) break;
      this.items[i] = this.items[parent]; i = parent;
    }
    this.items[i] = item;
  }
  pop() {
    if (!this.items.length) return null;
    const root = this.items[0];
    const last = this.items.pop();
    if (this.items.length) {
      let i = 0;
      while (true) {
        let child = i * 2 + 1;
        if (child >= this.items.length) break;
        if (child + 1 < this.items.length && this.items[child + 1].cost < this.items[child].cost) child += 1;
        if (this.items[child].cost >= last.cost) break;
        this.items[i] = this.items[child]; i = child;
      }
      this.items[i] = last;
    }
    return root;
  }
  get size() { return this.items.length; }
}

export function calculateFastestRoute(graph, origin, destination) {
  if (!origin || !destination) throw new Error("Selecciona un origen y un destino.");
  if (origin.key === destination.key) throw new Error("El origen y el destino corresponden a la misma estación.");

  const distances = new Map();
  const previous = new Map();
  const heap = new MinHeap();
  const startNode = graph.nodes.get(origin.key);
  if (!startNode || !graph.nodes.has(destination.key)) throw new Error("No se ha podido localizar una de las estaciones en la red.");

  for (const line of startNode.lines) {
    const state = `${origin.key}|${line}`;
    distances.set(state, 0);
    heap.push({ state, cost: 0 });
  }

  let finalState = null;
  while (heap.size) {
    const current = heap.pop();
    if (current.cost !== distances.get(current.state)) continue;
    const separator = current.state.lastIndexOf("|");
    const stationKey = current.state.slice(0, separator);
    const currentLine = current.state.slice(separator + 1);

    if (stationKey === destination.key) { finalState = current.state; break; }

    const node = graph.nodes.get(stationKey);
    const outgoing = graph.adjacency.get(stationKey)?.get(current.state) || [];
    for (const edge of outgoing) {
      const nextState = `${edge.to}|${currentLine}`;
      const dwell = stationKey === origin.key ? 0 : ROUTE_MODEL.stationDwellSeconds;
      const nextCost = current.cost + edge.travelSeconds + dwell;
      if (nextCost < (distances.get(nextState) ?? Infinity)) {
        distances.set(nextState, nextCost);
        previous.set(nextState, { state: current.state, edge, action: "ride" });
        heap.push({ state: nextState, cost: nextCost });
      }
    }

    for (const otherLine of node.lines) {
      if (otherLine === currentLine) continue;
      const nextState = `${stationKey}|${otherLine}`;
      const nextCost = current.cost + ROUTE_MODEL.transferSeconds;
      if (nextCost < (distances.get(nextState) ?? Infinity)) {
        distances.set(nextState, nextCost);
        previous.set(nextState, { state: current.state, action: "transfer" });
        heap.push({ state: nextState, cost: nextCost });
      }
    }
  }

  if (!finalState) throw new Error("No se ha encontrado un itinerario conectado entre estas estaciones.");

  const actions = [];
  let cursor = finalState;
  while (previous.has(cursor)) {
    const step = previous.get(cursor);
    actions.push(step);
    cursor = step.state;
  }
  actions.reverse();

  // La ruta se representa resaltando sus estaciones; la geometría de línea
  // no interviene en la validación ni en el cálculo del itinerario.
  const rideEdges = actions.filter(action => action.action === "ride").map(action => action.edge);
  const transfers = actions.filter(action => action.action === "transfer").length;
  const stationKeys = [origin.key, ...rideEdges.map(edge => edge.to)];
  const stations = stationKeys.map(key => graph.nodes.get(key));

  const legs = [];
  for (const edge of rideEdges) {
    const last = legs[legs.length - 1];
    if (last && last.line === edge.line) {
      last.stations.push(graph.nodes.get(edge.to).name);
      last.distanceMeters += edge.lengthMeters;
      last.travelSeconds += edge.travelSeconds;
    } else {
      legs.push({
        line: edge.line,
        lineLabel: edge.lineLabel,
        stations: [graph.nodes.get(edge.from).name, graph.nodes.get(edge.to).name],
        distanceMeters: edge.lengthMeters,
        travelSeconds: edge.travelSeconds
      });
    }
  }

  const rideSeconds = rideEdges.reduce((sum, edge) => sum + edge.travelSeconds, 0);
  const dwellSeconds = Math.max(0, rideEdges.length - 1 - transfers) * ROUTE_MODEL.stationDwellSeconds;
  const transferSeconds = transfers * ROUTE_MODEL.transferSeconds;
  const walkingSeconds = (origin.distanceMeters + destination.distanceMeters) /
    (ROUTE_MODEL.walkingSpeedKmh * 1000 / 3600);
  const totalSeconds = rideSeconds + dwellSeconds + transferSeconds + walkingSeconds;
  return {
    origin,
    destination,
    stations,
    legs,
    transfers,
    distanceMeters: rideEdges.reduce((sum, edge) => sum + edge.lengthMeters, 0),
    rideSeconds,
    dwellSeconds,
    transferSeconds,
    walkingSeconds,
    totalSeconds,
    totalMinutes: Math.ceil(totalSeconds / 60),
    model: {
      fallbackSpeedKmh: ROUTE_MODEL.fallbackSpeedKmh,
      stationDwellSeconds: ROUTE_MODEL.stationDwellSeconds,
      transferSeconds: ROUTE_MODEL.transferSeconds,
      walkingSpeedKmh: ROUTE_MODEL.walkingSpeedKmh
    }
  };
}
