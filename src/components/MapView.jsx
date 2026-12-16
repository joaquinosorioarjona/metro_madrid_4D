
import { Fragment, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as maplibregl from "maplibre-gl";
import {
  LIGHT_LINE_IDS,
  normalizeLineCode,
  prepareMetroLines,
  prepareStations,
  isLineVisible,
  applyVisibility,
  buildStationCubeFeatures,
  buildLineExtrusionFeatures
} from "./map/dataPreparation.js";
import {
  METRO_TRAIN_SPEED,
  LIGHT_TRAIN_SPEED,
  getStationName,
  getTrainMotionAtTime,
  prepareTrainRoutes,
  getTrainPosition
} from "./map/trainRouteEngine.js";
import { createTrainIcon } from "./map/trainIcons.js";
import {
  ROUTE_MODEL,
  buildMetroGraph,
  findNearestMetroStation,
  calculateFastestRoute
} from "./map/routePlannerEngine.js";


// ============================================================
// NORMALIZACIÓN DE CÓDIGOS
// ============================================================


// ============================================================
// FORMATO Y FICHAS EMERGENTES
// ============================================================

// ============================================================
// ANDENES DE LOS RECORRIDOS CIRCULARES L6 Y L12
// ============================================================

function getCircularPlatformName(stationName, line, itineraryId) {
  const normalizedLine = String(line || "")
    .replace(/^L/i, "")
    .trim();

  const itinerary = String(itineraryId || "");

  let platform = null;

  if (normalizedLine === "6") {
    if (itinerary === "362764") platform = 1;
    if (itinerary === "362765") platform = 2;
  }

  if (normalizedLine === "12") {
    if (itinerary === "332069") platform = 1;
    if (itinerary === "332070") platform = 2;
  }

  if (platform === null) {
    return stationName || "No disponible";
  }

  return `${stationName} - Andén ${platform}`;
}

function formatPopulation(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const number = Number(
    String(value).replace(/\./g, "").replace(",", ".")
  );

  if (!Number.isFinite(number)) return String(value);

  return new Intl.NumberFormat("es-ES").format(number);
}

function addPopupRow(container, labelText, valueText) {
  if (
    valueText === null ||
    valueText === undefined ||
    valueText === ""
  ) {
    return;
  }

  const row = document.createElement("p");
  row.className = "popup-row";

  const label = document.createElement("span");
  label.className = "popup-label";
  label.textContent = `${labelText}: `;

  const value = document.createElement("span");
  value.className = "popup-value";
  value.textContent = String(valueText);

  row.append(label, value);
  container.appendChild(row);
}

function getStationArrivalOffset(route, station) {
  const stationDistance = Number(station.distanceMeters);

  if (!Number.isFinite(stationDistance)) return null;

  const dwell = route.motionTimeline?.segments?.find(segment =>
    segment.type === "dwell" &&
    Math.abs(
      Number(segment.distanceMeters) - stationDistance
    ) < 1
  );

  if (dwell) {
    return {
      arrivalSeconds: Number(dwell.startTime),
      departureSeconds: Number(dwell.endTime)
    };
  }

  if (Math.abs(stationDistance) < 1) {
    return {
      arrivalSeconds: 0,
      departureSeconds: 0
    };
  }

  return null;
}

function getStationUpcomingDepartures(
  stationName,
  routes,
  trainDepartures,
  currentMinute
) {
  if (!Number.isFinite(currentMinute)) return [];

  const results = [];

  const getName = station =>
    station?.name ||
    station?.stationName ||
    station?.DENOMINACION ||
    "";

  for (const route of routes || []) {
    const orderedStations = route.stations || [];

    if (!orderedStations.length) continue;

    // Cabeceras reales del recorrido en este sentido.
    const origin = getName(orderedStations[0]);
    const destination = getName(
      orderedStations[orderedStations.length - 1]
    );

    // Localizamos la estación seleccionada para calcular
    // cuándo pasará el tren por ella.
    const station = orderedStations.find(item =>
      getName(item).trim().toUpperCase() ===
      String(stationName).trim().toUpperCase()
    );

    if (!station) continue;

    const offset = getStationArrivalOffset(route, station);
    if (!offset) continue;

    const departures =
      trainDepartures?.[route.serviceId]?.departures;

    if (!Array.isArray(departures)) continue;

    for (const departure of departures) {
      const departureMinute = Number(departure.minute);

      if (!Number.isFinite(departureMinute)) continue;

      const arrivalMinute =
        departureMinute + offset.arrivalSeconds / 60;

      const stationDepartureMinute =
        departureMinute + offset.departureSeconds / 60;

      if (stationDepartureMinute < currentMinute) continue;

      const isAtStation =
        arrivalMinute <= currentMinute &&
        stationDepartureMinute >= currentMinute;

results.push({
  line: route.line,
  lineLabel: route.lineLabel || route.line,
  direction: route.direction || "Sentido no disponible",

  // Nombre de la cabecera con su andén correspondiente.
  // Solo se aplica a los recorridos circulares L6 y L12.
  station: getCircularPlatformName(
    destination,
    route.line,
    route.itineraryId
  ),

  origin,
  destination,
  itineraryId: route.itineraryId,

  departureTime: departure.time,
  departureId: departure.id,
  arrivalMinute,
  stationDepartureMinute,

  waitMinutes: isAtStation
    ? 0
    : arrivalMinute - currentMinute,

  isAtStation
});
    }
  }

  return results.sort(
    (a, b) => a.arrivalMinute - b.arrivalMinute
  );
}

function showStationPopup(
  map,
  coordinates,
  properties,
  routes,
  trainDepartures,
  currentMinute
) {
  const content = document.createElement("div");
  content.className = "metro-popup metro-station-popup";

  const stationName =
    properties.stationName ||
    properties.DENOMINACION ||
    "Estación";

  const title = document.createElement("strong");
  title.className = "popup-title";
  title.textContent = stationName;
  content.appendChild(title);

  const separator = document.createElement("div");
  separator.className = "popup-separator";
  content.appendChild(separator);

  addPopupRow(content, "Red", properties.metro || "No disponible");
  addPopupRow(content, "Líneas", properties.LINEAS || "No disponible");
  addPopupRow(content, "Distrito", properties.municipality || "No disponible");

  const districtPopulation = formatPopulation(properties.district_population);
  if (districtPopulation) {
    addPopupRow(content, "Población", districtPopulation);
  }

  const averageAge = Number(properties.average_age);
  if (Number.isFinite(averageAge)) {
    addPopupRow(
      content,
      "Edad media",
      `${averageAge.toLocaleString("es-ES", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      })} años`
    );
  }

  const rentPerPerson = Number(properties.rent_person);
  if (Number.isFinite(rentPerPerson)) {
    addPopupRow(
      content,
      "Renta por persona",
      new Intl.NumberFormat("es-ES", {
        style: "currency",
        currency: "EUR",
        maximumFractionDigits: 0
      }).format(rentPerPerson)
    );
  }

  const arrivals = getStationUpcomingDepartures(
    stationName,
    (routes || []).filter(route => {
      const stationLines = String(properties.LINEAS || "")
        .split(",")
        .map(code => code.trim().toUpperCase())
        .filter(Boolean);
      return stationLines.length === 0 || stationLines.includes(String(route.line).toUpperCase());
    }),
    trainDepartures,
    currentMinute
  );

  const columns = document.createElement("div");
  columns.style.display = "grid";
  columns.style.gridTemplateColumns = "1fr 1fr";
  columns.style.gap = "12px";
  columns.style.marginTop = "12px";

  function createColumn(titleText) {
    const column = document.createElement("div");

    const heading = document.createElement("strong");
    heading.textContent = titleText;
    heading.style.display = "block";
    heading.style.marginBottom = "8px";

    column.appendChild(heading);
    return column;
  }

  function addArrivalItem(column, arrival, showWait) {
    const item = document.createElement("div");
    item.style.padding = "6px 0";
    item.style.borderTop = "1px solid rgba(128,128,128,0.25)";

    const line = document.createElement("strong");
    line.textContent = arrival.lineLabel;
    line.style.display = "block";

    const station = document.createElement("div");
    station.textContent = arrival.station;
    station.style.fontSize = "12px";

    const direction = document.createElement("div");
    direction.textContent = arrival.direction;
    direction.style.fontSize = "11px";
    direction.style.opacity = "0.75";

    const time = document.createElement("div");
    time.style.fontWeight = "bold";
    time.style.marginTop = "3px";

    if (showWait) {
      time.textContent = arrival.isAtStation
        ? "En estación"
        : `${Math.max(1, Math.ceil(arrival.waitMinutes))} min`;
    } else {
      const totalMinutes = Math.floor(arrival.arrivalMinute);
      const hours = Math.floor(
        ((totalMinutes % 1440) + 1440) % 1440 / 60
      );
      const minutes = ((totalMinutes % 1440) + 1440) % 60;

      time.textContent =
        `${String(hours).padStart(2, "0")}:` +
        `${String(minutes).padStart(2, "0")}`;
    }

    item.appendChild(line);
    item.appendChild(station);
    item.appendChild(direction);
    item.appendChild(time);

    column.appendChild(item);
  }

  const waitColumn = createColumn("Tiempo de espera");
  const departuresColumn = createColumn("Próximas salidas");

  const nextByDirection = new Map();

  for (const arrival of arrivals) {
    const key = `${arrival.line}|${arrival.direction}`;

    if (!nextByDirection.has(key)) {
      nextByDirection.set(key, arrival);
    }
  }

  const nextArrivals = [...nextByDirection.values()];

  if (nextArrivals.length) {
    nextArrivals.forEach(arrival =>
      addArrivalItem(waitColumn, arrival, true)
    );

    arrivals.slice(0, 3).forEach(arrival =>
      addArrivalItem(departuresColumn, arrival, false)
    );
  } else {
    const empty = document.createElement("div");
    empty.textContent = "Sin próximas llegadas disponibles";
    empty.style.fontSize = "12px";

    waitColumn.appendChild(empty.cloneNode(true));
    departuresColumn.appendChild(empty);
  }

  columns.appendChild(waitColumn);
  columns.appendChild(departuresColumn);
  content.appendChild(columns);

new maplibregl.Popup({
  closeButton: true,
  closeOnClick: true,
  anchor: "left",
  maxWidth: "min(360px, calc(100vw - 24px))",
  offset: 12
})
  .setLngLat(coordinates)
  .setDOMContent(content)
  .addTo(map);
 }

// ============================================================
// POPUP DE TRENES
// ============================================================



function showTrainPopup(map, coordinates, properties) {
  const content = document.createElement("div");
  content.className = "metro-popup metro-train-popup";

  const title = document.createElement("strong");
  title.className = "popup-title";
  title.textContent =
    `Tren ${properties.lineLabel || properties.line || ""}`;

  content.appendChild(title);

  const separator = document.createElement("div");
  separator.className = "popup-separator";
  content.appendChild(separator);

  const isLight = String(properties.line || "").startsWith("ML");

  addPopupRow(
    content,
    "Red",
    isLight ? "Metro Ligero" : "Metro convencional"
  );

  addPopupRow(content, "Línea", properties.lineLabel || properties.line);
  addPopupRow(content, "Sentido", properties.direction || "No disponible");
 addPopupRow(
  content,
  "Origen",
  getCircularPlatformName(
    properties.origin,
    properties.line,
    properties.itineraryId
  )
);

addPopupRow(
  content,
  "Destino",
  getCircularPlatformName(
    properties.destination,
    properties.line,
    properties.itineraryId
  )
);

  addPopupRow(
    content,
    "Salida",
    properties.departureTime || "No disponible"
  );

  const speed = Number(properties.speed);

  addPopupRow(
    content,
    "Velocidad",
    Number.isFinite(speed)
      ? `${(speed * 3.6).toFixed(1)} km/h`
      : "No disponible"
  );

  const status = properties.stopped
    ? "Detenido en estación"
    : properties.motionState || "En circulación";

  addPopupRow(content, "Estado", status);

  if (properties.nextStation) {
    addPopupRow(content, "Próxima estación", properties.nextStation);
  }

  new maplibregl.Popup({
    closeButton: true,
    closeOnClick: true,
    maxWidth: "290px"
  })
    .setLngLat(coordinates)
    .setDOMContent(content)
    .addTo(map);
}

// ============================================================
// PREPARACIÓN DE LOS ESQUEMAS DE ESTACIONES
// ============================================================


function createRouteDirectionBlock(routes, direction) {
  const block = document.createElement("div");
  block.className = "popup-route-direction";

  const heading = document.createElement("strong");
  heading.className = "popup-route-heading";
  heading.textContent = `Sentido ${direction}`;
  block.appendChild(heading);

  function getStationKey(station) {
    // Los códigos de estaciones proceden de fuentes distintas y no siempre
    // coinciden entre los GeoJSON de recorridos y de puntos. El nombre
    // normalizado permite enlazar correctamente los ramales en estaciones
    // comunes (Tres Olivos, Puerta de Arganda, Estadio Metropolitano, etc.).
    const name = getStationName(station)
      .trim()
      .toUpperCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    return name && name !== "ESTACIÓN" ? `name:${name}` :
      `code:${String(station?.code ?? "")}`;
  }

  function orderConnectedRoutes(inputRoutes) {
    const remaining = [...inputRoutes];

    if (remaining.length <= 1) return remaining;

    const getFirstKey = route =>
      route.stations?.length
        ? getStationKey(route.stations[0])
        : null;

    const getLastKey = route =>
      route.stations?.length
        ? getStationKey(route.stations[route.stations.length - 1])
        : null;

    let startIndex = remaining.findIndex((route, index) => {
      const firstKey = getFirstKey(route);

      return !remaining.some((other, otherIndex) =>
        otherIndex !== index &&
        firstKey &&
        getLastKey(other) === firstKey
      );
    });

    if (startIndex < 0) startIndex = 0;

    const ordered = [
      remaining.splice(startIndex, 1)[0]
    ];

    while (remaining.length) {
      const previous = ordered[ordered.length - 1];
      const lastKey = getLastKey(previous);

      const nextIndex = remaining.findIndex(route =>
        lastKey && getFirstKey(route) === lastKey
      );

      if (nextIndex < 0) {
        ordered.push(...remaining);
        break;
      }

      ordered.push(remaining.splice(nextIndex, 1)[0]);
    }

    return ordered;
  }

  const orderedRoutes = orderConnectedRoutes(routes);

  if (!orderedRoutes.length) {
    const message = document.createElement("p");
    message.className = "popup-route-empty";
    message.textContent = "No hay recorridos disponibles.";
    block.appendChild(message);
    return block;
  }

  orderedRoutes.forEach((route, index) => {
    const stations = route.stations || [];

    const segmentHeading = document.createElement("div");
    segmentHeading.className = "popup-route-segment-heading";
    segmentHeading.textContent =
      orderedRoutes.length > 1
        ? `Tramo ${index + 1}`
        : "Recorrido";

    block.appendChild(segmentHeading);

    if (!stations.length) {
      const message = document.createElement("p");
      message.className = "popup-route-empty";
      message.textContent = "Este tramo no contiene estaciones.";
      block.appendChild(message);
    } else {
      const list = document.createElement("ol");
      list.className = "popup-station-list";

      // En las líneas circulares el punto de cierre coincide con la cabecera.
      // Se conserva para la simulación del tren, pero se muestra una sola vez
      // en el esquema para no duplicar visualmente la última estación.
      const displayStations = stations.length > 1 &&
        getStationKey(stations[0]) === getStationKey(stations[stations.length - 1])
        ? stations.slice(0, -1)
        : stations;

      displayStations.forEach(station => {
        const item = document.createElement("li");
        item.className = "popup-station-item";
        item.textContent = getStationName(station);
        list.appendChild(item);
      });

      block.appendChild(list);
    }

    if (index < orderedRoutes.length - 1) {
      const lastStation = stations[stations.length - 1];

      const transfer = document.createElement("div");
      transfer.className = "popup-route-transfer";

      const transferTitle = document.createElement("strong");
      transferTitle.textContent = "Cambio de tren";

      const transferStation = document.createElement("span");
      transferStation.textContent = lastStation
        ? `Trasbordo en ${getStationName(lastStation)}`
        : "Trasbordo entre tramos";

      transfer.appendChild(transferTitle);
      transfer.appendChild(transferStation);
      block.appendChild(transfer);
    }
  });

  return block;
}


function showLinePopup(map, coordinates, properties, routes, network) {
  const lineCode =
    properties._mapLineId ||
    normalizeLineCode(properties.lineCode || properties.line);

  const matchingRoutes = (routes || [])
    .filter(route => String(route.line) === String(lineCode))
    .sort((a, b) =>
      String(a.direction).localeCompare(String(b.direction), "es", {
        numeric: true
      })
    );

  const content = document.createElement("div");
  content.className = "metro-popup metro-line-popup";

  const title = document.createElement("strong");
  title.className = "popup-title";
  title.textContent =
    properties.lineName ||
    properties.label ||
    (lineCode === "R" ? "Ramal" : `Línea ${lineCode || ""}`);

  content.appendChild(title);

  const separator = document.createElement("div");
  separator.className = "popup-separator";
  content.appendChild(separator);

  addPopupRow(
    content,
    "Red",
    network === "light"
      ? "Metro Ligero"
      : "Metro convencional"
  );

  addPopupRow(
    content,
    "Línea",
    properties.lineName || properties.label || lineCode
  );

  // ----------------------------------------------------------
  // ESTADÍSTICAS DE LA LÍNEA
  // ----------------------------------------------------------

  const normalizeStationName = value =>
    String(value || "")
      .trim()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase();

  const stationNames = new Set();

  for (const route of matchingRoutes) {
    for (const station of route.stations || []) {
      const name = normalizeStationName(getStationName(station));

      if (name) stationNames.add(name);
    }
  }

  addPopupRow(
    content,
    "Número de estaciones",
    stationNames.size
  );

  // Longitud física de los recorridos, evitando sumar
  // dos veces el mismo trayecto en sentidos opuestos.
  const physicalRoutes = new Map();

  for (const route of matchingRoutes) {
    const stations = route.stations || [];

    const firstStation = stations.length
      ? normalizeStationName(getStationName(stations[0]))
      : "";

    const lastStation = stations.length
      ? normalizeStationName(getStationName(stations[stations.length - 1]))
      : "";

    const endpoints = [firstStation, lastStation].sort();

    const routeKey =
      endpoints[0] && endpoints[1]
        ? `${endpoints[0]}|${endpoints[1]}`
        : String(route.itineraryId);

    const previousLength = physicalRoutes.get(routeKey) || 0;

    physicalRoutes.set(
      routeKey,
      Math.max(previousLength, Number(route.lengthMeters) || 0)
    );
  }

  const totalLengthMeters = [...physicalRoutes.values()]
    .reduce((total, length) => total + length, 0);

  addPopupRow(
    content,
    "Longitud",
    totalLengthMeters > 0
      ? `${(totalLengthMeters / 1000).toFixed(2)} km`
      : "No disponible"
  );

  // Consultamos los trenes que están actualmente en el mapa.
  let lineTrains = [];

  try {
    lineTrains = map.querySourceFeatures("metro-trenes-source")
      .filter(feature =>
        normalizeLineCode(feature.properties?.line) === lineCode
      );
  } catch (error) {
    console.warn("No se pudieron consultar los trenes de la línea:", error);
  }

  addPopupRow(
    content,
    "Trenes en servicio",
    lineTrains.length
  );

  // Solo contamos trenes que realmente están moviéndose.
  const movingTrains = lineTrains.filter(feature => {
    const speed = Number(feature.properties?.speed);

    return (
      Number.isFinite(speed) &&
      speed > 0.05 &&
      feature.properties?.stopped !== true &&
      feature.properties?.stopped !== "true"
    );
  });

  const averageSpeed = movingTrains.length
    ? movingTrains.reduce(
        (total, feature) =>
          total + Number(feature.properties.speed),
        0
      ) / movingTrains.length
    : null;

  addPopupRow(
    content,
    "Velocidad media",
    averageSpeed !== null
      ? `${(averageSpeed * 3.6).toFixed(1)} km/h`
      : "No disponible"
  );

  // ----------------------------------------------------------
  // ESQUEMA DE ESTACIONES
  // ----------------------------------------------------------

  if (matchingRoutes.length > 0) {
    const sectionTitle = document.createElement("strong");
    sectionTitle.className = "popup-section-title";
    sectionTitle.textContent = "Esquema de estaciones";
    content.appendChild(sectionTitle);

    const directionsContainer = document.createElement("div");
    directionsContainer.className = "popup-route-directions";

    
    if (String(lineCode) === "12") {
      // L12: conservar los dos itinerarios oficiales y su orden geográfico.
      // No se reconstruye el esquema invirtiendo una sola mitad del recorrido.
      const routeA = matchingRoutes.find(route => String(route.itineraryId) === "332069");
      const routeB = matchingRoutes.find(route => String(route.itineraryId) === "332070");
      const circularRoutes = [routeA, routeB].filter(Boolean);
      if (circularRoutes.length) {
        circularRoutes.forEach((route, index) => {
          directionsContainer.appendChild(
            createRouteDirectionBlock([route], String(index + 1))
          );
        });
      }

    } else if (String(lineCode) === "6") {
      // L6: los dos itinerarios son los dos sentidos
      // del recorrido circular. No hay transbordo en Laguna.

      const routeDirection1 = matchingRoutes.find(
        route => String(route.itineraryId) === "362764"
      );

      const routeDirection2 = matchingRoutes.find(
        route => String(route.itineraryId) === "362765"
      );

      if (routeDirection1 && routeDirection2) {
        directionsContainer.appendChild(
          createRouteDirectionBlock(
            [{ ...routeDirection1, direction: "1" }],
            "1"
          )
        );

        directionsContainer.appendChild(
          createRouteDirectionBlock(
            [{ ...routeDirection2, direction: "2" }],
            "2"
          )
        );

      } else {
        console.warn(
          "No se han identificado los dos itinerarios de L6:",
          matchingRoutes.map(route => ({
            itineraryId: route.itineraryId,
            direction: route.direction,
            stations: route.stations?.length
          }))
        );

        const message = document.createElement("p");
        message.className = "popup-route-empty";
        message.textContent =
          "No se han podido identificar los dos sentidos de la L6.";

        directionsContainer.appendChild(message);
      }

    } else {
      const routesByDirection = new Map();

      for (const route of matchingRoutes) {
        const direction = String(route.direction ?? "1");

        if (!routesByDirection.has(direction)) {
          routesByDirection.set(direction, []);
        }

        routesByDirection.get(direction).push(route);
      }

      const directions = [...routesByDirection.entries()]
        .sort((a, b) =>
          a[0].localeCompare(b[0], "es", { numeric: true })
        );

      directions.forEach(([direction, directionRoutes]) => {
        directionsContainer.appendChild(
          createRouteDirectionBlock(directionRoutes, direction)
        );
      });
    }


    content.appendChild(directionsContainer);
  } else {
    const message = document.createElement("p");
    message.className = "popup-route-empty";
    message.textContent =
      "No hay itinerarios disponibles para esta línea.";
    content.appendChild(message);
  }

  new maplibregl.Popup({
    closeButton: true,
    closeOnClick: true,
    anchor: "left",
    maxWidth: "680px"
  })
    .setLngLat(coordinates)
    .setDOMContent(content)
    .addTo(map);
}


// ============================================================
// PREPARACIÓN DE RECORRIDOS DE TRENES
// ============================================================

// ============================================================
// ICONOS DE TREN CON VOLUMEN VISUAL 3D
// ============================================================


// ============================================================
// RELOJ DEL SERVICIO
// ============================================================

function getCurrentServiceMinute(value) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value)
  ) {
    return null;
  }

  let minute = ((value % 1440) + 1440) % 1440;

  if (minute < 360) {
    minute += 1440;
  }

  return minute;
}

// ============================================================
// GENERACIÓN DE TRENES SEGÚN SALIDAS HORARIAS
// ============================================================


function createScheduledTrainFeatures(
  trainRoutes,
  iconIds,
  trainDepartures,
  currentMinute,
  visibleLines
) {
  if (currentMinute === null) return [];

  const features = [];

  for (const route of trainRoutes) {
    if (
      !isLineVisible(visibleLines, route.line) ||
      !route.serviceId
    ) {
      continue;
    }

    const schedule = trainDepartures?.[route.serviceId];
    const departures = schedule?.departures;

    if (!Array.isArray(departures)) continue;

    const isLight = route.line.startsWith("ML");

    const iconId = iconIds.get(route.line);

    if (!iconId) continue;

    const orderedStations = route.stations || [];

    const getStationNameForTrain = station =>
      station?.name ||
      station?.stationName ||
      station?.DENOMINACION ||
      "No disponible";

    // CORRECCIÓN: cada elemento ya es una estación.
    const origin = orderedStations.length
      ? getStationNameForTrain(orderedStations[0])
      : "No disponible";

    const destination = orderedStations.length
      ? getStationNameForTrain(
          orderedStations[orderedStations.length - 1]
        )
      : "No disponible";

    for (const departure of departures) {
      const departureMinute = Number(departure.minute);

      if (!Number.isFinite(departureMinute)) continue;
      if (departureMinute > currentMinute) continue;

      const elapsedMinutes = currentMinute - departureMinute;
      const elapsedSeconds = elapsedMinutes * 60;

      const motion = getTrainMotionAtTime(
        route.motionTimeline,
        elapsedSeconds
      );

      if (!motion) continue;

      const progress =
        motion.distanceMeters / route.lengthMeters;

      const position = getTrainPosition(route, progress);

      // Estación siguiente según la posición actual del tren.
      const nextStation = orderedStations
        .filter(station => Number(station.distanceMeters) > motion.distanceMeters + 10)
        .sort((a, b) => Number(a.distanceMeters) - Number(b.distanceMeters))[0];

      features.push({
        type: "Feature",
        properties: {
          itineraryId: route.itineraryId,
          departureId: departure.id,
          departureTime: departure.time,
          serviceId: route.serviceId,
          line: route.line,
          lineLabel: route.lineLabel,
          direction: route.direction,
          origin,
          destination,
          nextStation: nextStation
            ? getStationNameForTrain(nextStation)
            : "Fin de recorrido",
          color: route.color,
          iconId,
          speed: motion.speed,
          stopped: motion.stopped,
          progress,
          bearing: position.bearing
        },
        geometry: {
          type: "Point",
          coordinates: position.coordinates
        }
      });
    }
  }

  return features;
}

// ============================================================
// ANIMACIÓN VISUAL DE RESPALDO
// ============================================================

function createFallbackTrainFeatures(
  trainRoutes,
  iconIds,
  elapsedSeconds,
  visibleLines
) {
  return trainRoutes
    .filter(route =>
      isLineVisible(visibleLines, route.line)
    )
    .map((route, index) => {
      const isLight = route.line.startsWith("ML");

      const trainSpeed = isLight
        ? LIGHT_TRAIN_SPEED
        : METRO_TRAIN_SPEED;

      const phase =
        index / Math.max(trainRoutes.length, 1);

      const progress = (
        phase +
        (elapsedSeconds * trainSpeed) / route.lengthMeters
      ) % 1;

      const position = getTrainPosition(route, progress);

      return {
        type: "Feature",
        properties: {
          itineraryId: route.itineraryId,
          line: route.line,
          lineLabel: route.lineLabel,
          direction: route.direction,
          color: route.color,
          iconId: iconIds.get(route.line),
          speed: trainSpeed,
          bearing: position.bearing
        },
        geometry: {
          type: "Point",
          coordinates: position.coordinates
        }
      };
    })
    .filter(feature => feature.properties.iconId);
}

// ============================================================
// COMPONENTE PRINCIPAL DEL MAPA
// ============================================================

export default function MapView({
  view3D,
  visibleLines = {},
  simulationTime,
  isPlaying = true,
  simulationSpeed = 1,
  trainDepartures = {},
  scheduleStatus = "loading",
  stationSearchHost = null
}) {
  const mapContainer = useRef(null);
  const mapInstance = useRef(null);
  const view3DRef = useRef(view3D);
  const buildingHeightAdjustedRef = useRef(false);
  const selectedTrainRef = useRef(null);
  const layersReady = useRef(false);

  const visibleLinesRef = useRef(visibleLines);
  const datasetsRef = useRef(null);

  const simulationTimeRef = useRef(simulationTime);
  const isPlayingRef = useRef(isPlaying);
  const simulationSpeedRef = useRef(simulationSpeed);

  const trainDeparturesRef = useRef(trainDepartures);
  const scheduleStatusRef = useRef(scheduleStatus);
  const [stationSearch, setStationSearch] = useState("");
  const [stationResults, setStationResults] = useState([]);

  // Planificador de rutas: dos clics sobre el mapa.
  const [routeMode, setRouteMode] = useState(false);
  const [routePoints, setRoutePoints] = useState([]);
  const [routeResult, setRouteResult] = useState(null);
  const [routeError, setRouteError] = useState("");
  const [routeStatus, setRouteStatus] = useState("idle");
  const [routePanelOpen, setRoutePanelOpen] = useState(false);
  const routeModeRef = useRef(false);
  const routePointsRef = useRef([]);
  const routeGraphRef = useRef(null);
  
const normalizeStationName = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");

const handleStationSearch = (value) => {
  setStationSearch(value);

  if (value.trim().length < 2) {
    setStationResults([]);
    return;
  }

  // Los GeoJSON completos se guardan en esta referencia
  // cuando terminan de cargarse.
  const datasets = datasetsRef.current;

  if (!datasets) {
    setStationResults([]);
    return;
  }

  const allFeatures = datasets.metroStations?.features || [];

  const query = normalizeStationName(value);
  const uniqueStations = new Map();

  for (const feature of allFeatures) {
    const properties = feature.properties || {};
    const name = properties.DENOMINACION || properties.stationName || properties.name || "";
    if (!normalizeStationName(name).includes(query)) continue;

    const coordinates = feature.geometry?.coordinates;
    if (!Array.isArray(coordinates) || coordinates.length < 2) continue;

    const lines = properties._mapLines || [];
    const key = properties._stationKey || `${normalizeStationName(name)}|${coordinates.join("|")}`;
    uniqueStations.set(key, {
      name: String(name).trim(),
      lines: [...lines],
      coordinates: [Number(coordinates[0]), Number(coordinates[1])]
    });
  }

  const results = [...uniqueStations.values()]
    .sort((a, b) => a.name.localeCompare(b.name, "es"))
    .slice(0, 8);

  setStationResults(results);
};


const goToStation = (station) => {
  const map = mapInstance.current;
  if (!map) return;

  map.flyTo({
    center: station.coordinates,
    zoom: 16.8,
    pitch: view3DRef.current ? 62 : 0,
    duration: 1600,
    essential: true
  });

  setStationSearch(station.name);
  setStationResults([]);
};

  // ----------------------------------------------------------
  // ACTUALIZACIÓN DE REFERENCIAS DEL PANEL TEMPORAL
  // ----------------------------------------------------------

  useEffect(() => {
    simulationTimeRef.current = simulationTime;
  }, [simulationTime]);

  useEffect(() => {
    routeModeRef.current = routeMode;
    const map = mapInstance.current;
    if (map) map.getCanvas().style.cursor = routeMode ? "crosshair" : "";
  }, [routeMode]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    simulationSpeedRef.current = simulationSpeed;
  }, [simulationSpeed]);

  useEffect(() => {
    trainDeparturesRef.current = trainDepartures;
  }, [trainDepartures]);

  useEffect(() => {
    scheduleStatusRef.current = scheduleStatus;
  }, [scheduleStatus]);

  // ----------------------------------------------------------
  // ACTUALIZACIÓN DE VISIBILIDAD
  // ----------------------------------------------------------

  useEffect(() => {
    visibleLinesRef.current = visibleLines;

    if (!layersReady.current || !mapInstance.current) return;

    applyVisibility(
      mapInstance.current,
      datasetsRef.current,
      visibleLines
    );
  }, [visibleLines]);

 // ----------------------------------------------------------
  // CAMBIO DE INCLINACIÓN 2D / 3D
  // ----------------------------------------------------------

useEffect(() => {
  // Guardar el estado actual de la vista.
  view3DRef.current = view3D;

  const map = mapInstance.current;
  if (!map) return;

  const is3D = view3D;

  // ----------------------------------------------------
  // CAMBIAR LA PERSPECTIVA DE LA CÁMARA
  // ----------------------------------------------------

  map.easeTo({
    pitch: is3D ? 62 : 0,
    bearing: is3D ? -12 : 0,
    duration: 700
  });

  if (map.getLayer("metro-lineas-3d")) {
    map.setLayoutProperty(
      "metro-lineas-3d",
      "visibility",
      is3D ? "visible" : "none"
    );
  }

  // Alternar las estaciones entre puntos 2D y prismas 3D.
  if (map.getLayer("metro-estaciones-3d")) {
    map.setLayoutProperty(
      "metro-estaciones-3d",
      "visibility",
      is3D ? "visible" : "none"
    );
  }
  if (map.getLayer("metro-estaciones")) {
    map.setLayoutProperty(
      "metro-estaciones",
      "visibility",
      is3D ? "none" : "visible"
    );
  }

  // ----------------------------------------------------
  // GESTIONAR LOS EDIFICIOS 3D
  // ----------------------------------------------------

  if (map.getLayer("building-3d")) {
    try {
      map.setLayerZoomRange("building-3d", 8.3, 24);
    } catch (error) {
      console.warn("No se pudo adelantar la aparición de edificios 3D:", error);
    }

    // Duplicar la altura original de los edificios una sola vez.
    if (!buildingHeightAdjustedRef.current) {
      try {
        const originalHeight = map.getPaintProperty(
          "building-3d",
          "fill-extrusion-height"
        );

        if (originalHeight !== undefined && originalHeight !== null) {
          map.setPaintProperty(
            "building-3d",
            "fill-extrusion-height",
            ["*", originalHeight, 1.05]
          );

          buildingHeightAdjustedRef.current = true;

          console.log(
            "Altura de edificios aumentada un 50 % respecto a la versión anterior."
          );
        }
      } catch (error) {
        console.warn(
          "No se pudo ajustar la altura de los edificios:",
          error
        );
      }
    }

    // Mostrar u ocultar los edificios.
    map.setLayoutProperty(
      "building-3d",
      "visibility",
      is3D ? "visible" : "none"
    );
  }

  console.log(
    `Vista del mapa: ${is3D ? "3D" : "2D"}`
  );

}, [view3D]);

  const clearRouteLayers = () => {
    const map = mapInstance.current;
    if (!map) return;
    const empty = { type: "FeatureCollection", features: [] };
    if (map.getSource("metro-route-stations-source")) map.getSource("metro-route-stations-source").setData(empty);
    if (map.getSource("metro-route-points-source")) map.getSource("metro-route-points-source").setData(empty);
  };

  const resetRoutePlanner = () => {
    setRouteMode(false);
    routePointsRef.current = [];
    setRoutePoints([]);
    setRouteResult(null);
    setRouteError("");
    setRouteStatus("idle");
    clearRouteLayers();
  };

  const startRoutePlanner = () => {
    routePointsRef.current = [];
    setRoutePoints([]);
    setRouteResult(null);
    setRouteError("");
    setRouteStatus("selecting");
    setRouteMode(true);
    clearRouteLayers();
  };

  const formatRouteDuration = seconds => {
    const minutes = Math.max(1, Math.round(Number(seconds || 0) / 60));
    const hours = Math.floor(minutes / 60);
    const remaining = minutes % 60;
    return hours ? `${hours} h ${remaining} min` : `${minutes} min`;
  };

  const renderRouteResult = (result, selectedPoints) => {
    const map = mapInstance.current;
    if (!map || !map.getSource("metro-route-stations-source")) return;
    const originCoordinates = selectedPoints[0]?.coordinates;
    const destinationCoordinates = selectedPoints[1]?.coordinates;

    // Las estaciones del itinerario se resaltan en verde, sin dibujar la línea.
    map.getSource("metro-route-stations-source").setData({
      type: "FeatureCollection",
      features: (result.stations || []).map(station => ({
        type: "Feature",
        properties: { key: station.key, name: station.name },
        geometry: { type: "Point", coordinates: station.coordinates }
      }))
    });

    // Se mantienen únicamente los marcadores de los dos puntos elegidos.
    map.getSource("metro-route-points-source").setData({
      type: "FeatureCollection",
      features: [
        { type: "Feature", properties: { role: "origin" }, geometry: { type: "Point", coordinates: originCoordinates } },
        { type: "Feature", properties: { role: "destination" }, geometry: { type: "Point", coordinates: destinationCoordinates } }
      ]
    });
    const bounds = new maplibregl.LngLatBounds(originCoordinates, originCoordinates);
    bounds.extend(destinationCoordinates);
    bounds.extend(result.origin.coordinates);
    bounds.extend(result.destination.coordinates);
    const compactMap = map.getCanvas().clientWidth < 700;
    map.fitBounds(bounds, {
      padding: compactMap
        ? { top: 70, bottom: 260, left: 30, right: 30 }
        : { top: 100, bottom: 120, left: 80, right: 420 },
      maxZoom: 14.5,
      duration: 900
    });
  };

  // ----------------------------------------------------------
  // CREACIÓN DEL MAPA Y CARGA DE DATOS
  // ----------------------------------------------------------

  useEffect(() => {
    if (!mapContainer.current || mapInstance.current) return;

    let disposed = false;
    let animationFrameId = null;

    const map = new maplibregl.Map({
      container: mapContainer.current,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [-3.7038, 40.4168],
      zoom: 10.8,
      pitch: view3DRef.current ? 62 : 0,
		bearing: view3DRef.current ? -12 : 0,
      minZoom: 8,
      maxZoom: 18,
      maxBounds: [
        [-4.25, 40.05],
        [-3.05, 40.85]
      ],
      attributionControl: false
    });

    mapInstance.current = map;

    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: "Web Mapper GPT"
      }),
      "bottom-right"
    );

    // Brújula interactiva (restablece el norte giratorio de la versión anterior)
    // y escala métrica fija en la esquina inferior izquierda.
    map.addControl(
      new maplibregl.NavigationControl({ showCompass: true, showZoom: true, visualizePitch: true }),
      "top-right"
    );
    map.addControl(
      new maplibregl.ScaleControl({ maxWidth: 140, unit: "metric" }),
      "bottom-left"
    );

    map.on("load", async () => {
      try {
        console.log("Cargando las redes de Metro y Metro Ligero...");

const response = await fetch("/api/network");

        if (!response.ok) {
          throw new Error(`No se pudo cargar la red desde PostGIS. HTTP ${response.status}.`);
        }

        const network = await response.json();
        if (!network.available) {
          throw new Error(network.message || "La API no ha podido proporcionar la red geográfica.");
        }

        const rawMetroLines = network.lines;
        const rawMetroStations = network.stations;
        const rawMetroRoutes = network.routes;
        const rawMetroSegments = network.segments;

        if (disposed || !map.getStyle()) return;

        const metroLines = prepareMetroLines(rawMetroLines);
        const metroStations = prepareStations(rawMetroStations);
        const metroLineExtrusions = buildLineExtrusionFeatures(metroLines);
        const trainRoutes = prepareTrainRoutes(
          rawMetroRoutes,
          metroLines,
          metroStations
        );

        datasetsRef.current = {
          metroLines,
          metroStations,
          metroLineExtrusions,
          metroRoutes: rawMetroRoutes,
          metroSegments: rawMetroSegments
        };
        routeGraphRef.current = buildMetroGraph(rawMetroRoutes, rawMetroSegments);

        if (!map.getSource("metro-route-stations-source")) {
          map.addSource("metro-route-stations-source", {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] }
          });
        }
        if (!map.getSource("metro-route-points-source")) {
          map.addSource("metro-route-points-source", {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] }
          });
          map.addLayer({
            id: "metro-route-points",
            type: "circle",
            source: "metro-route-points-source",
            paint: {
              "circle-radius": [
                "interpolate", ["linear"], ["zoom"],
                8, 2.2, 11, 3.8, 14, 5.2, 17, 6.8
              ],
              "circle-color": ["match", ["get", "role"], "origin", "#16c784", "destination", "#ef5350", "#ffffff"],
              "circle-stroke-color": "#17212b",
              "circle-stroke-width": 1.6
            }
          });
        }

        console.log(
          "Recorridos preparados:",
          `${trainRoutes.length} itinerarios integrados de Metro y Metro Ligero.`
        );

        console.table(
          trainRoutes.map(route => ({
            linea: route.line,
            servicioHorario: route.serviceId,
            sentido: route.direction,
            recorrido: route.itineraryId,
            longitudKm: Number((route.lengthMeters / 1000).toFixed(2))
          }))
        );

        const unmatched = metroLines.features.filter(
          feature =>
            feature.properties._mapLineId === "__unmatched__"
        ).length;

        if (unmatched > 0) {
          console.warn(
            `${unmatched} entidades de línea convencional no se han asociado ` +
            "a una línea."
          );
        }

        const labelLayer = map.getStyle().layers.find(layer =>
          layer.type === "symbol" &&
          layer.layout?.["text-field"]
        );

        const beforeId = labelLayer?.id;
		
		// ----------------------------------------------------
// DIAGNÓSTICO DE EDIFICIOS 3D DEL ESTILO BASE
// ----------------------------------------------------

const extrusionLayers = map.getStyle().layers.filter(
  layer => layer.type === "fill-extrusion"
);

console.log("CAPAS DE EDIFICIOS 3D:", extrusionLayers);

console.table(
  extrusionLayers.map(layer => ({
    id: layer.id,
    source: layer.source,
    sourceLayer: layer["source-layer"],
    altura: JSON.stringify(
      map.getPaintProperty(
        layer.id,
        "fill-extrusion-height"
      )
    )
  }))
);

// Adelantar la aparición de edificios hasta una escala aproximada de 1 km y aumentar su altura un 50 %.
if (map.getLayer("building-3d")) {
  try {
    map.setLayerZoomRange("building-3d", 8.3, 24);
    if (!buildingHeightAdjustedRef.current) {
      const originalHeight = map.getPaintProperty(
        "building-3d",
        "fill-extrusion-height"
      );
      if (originalHeight !== undefined && originalHeight !== null) {
        map.setPaintProperty(
          "building-3d",
          "fill-extrusion-height",
          ["*", originalHeight, 1.05]
        );
        buildingHeightAdjustedRef.current = true;
      }
    }
    map.setLayoutProperty(
      "building-3d",
      "visibility",
      view3DRef.current ? "visible" : "none"
    );
  } catch (error) {
    console.warn("No se pudieron configurar los edificios 3D:", error);
  }
}

        // ----------------------------------------------------
        // EDIFICIOS 3D
        // ----------------------------------------------------
        // La gestión de la vista 2D/3D se realiza mediante
        // el useEffect principal de MapView, fuera de map.on("load").
        // Aquí no debemos declarar hooks de React.

  
        // ----------------------------------------------------
        // FUENTES GEOJSON
        // ----------------------------------------------------
        // Crear las fuentes si no existen.
        // Si ya existen, actualizar sus datos sin eliminarlas.
        // Así evitamos conflictos con las capas que las utilizan.

        const addOrUpdateGeoJSONSource = (id, data) => {
          const existingSource = map.getSource(id);

          if (existingSource) {
            if (typeof existingSource.setData === "function") {
              existingSource.setData(data);
            }
            return;
          }

          map.addSource(id, {
            type: "geojson",
            data
          });
        };

        addOrUpdateGeoJSONSource("metro-lineas-source", metroLines);
        addOrUpdateGeoJSONSource(
          "metro-lineas-3d-source",
          metroLineExtrusions
        );
        addOrUpdateGeoJSONSource("metro-estaciones-source", metroStations);
        // Fuente auxiliar de tramos recuperada directamente desde PostGIS.
        addOrUpdateGeoJSONSource("metro-tramos-source", rawMetroSegments);
        addOrUpdateGeoJSONSource(
          "metro-estaciones-3d-source",
          buildStationCubeFeatures(metroStations)
        );
        addOrUpdateGeoJSONSource(
          "metro-trenes-source",
          {
            type: "FeatureCollection",
            features: []
          }
        );

console.log("ESTACIONES CONSOLIDADAS:", metroStations.features.length);
console.log("LÍNEAS INTEGRADAS:", metroLines.features.length);
console.log("TRAMOS DE REFERENCIA:", rawMetroSegments.features?.length || 0);

        // ----------------------------------------------------
        // RED UNIFICADA: LÍNEAS CON VOLUMEN Y ESTACIONES 3D
        // ----------------------------------------------------

const lightLineFilter = [
  "in",
  ["get", "_mapLineId"],
  ["literal", LIGHT_LINE_IDS]
];

const ramalLineFilter = [
  "==",
  ["get", "_mapLineId"],
  "R"
];

const conventionalLineFilter = [
  "all",
  ["!", lightLineFilter],
  ["!", ramalLineFilter]
];

 
// ============================================================
// METRO CONVENCIONAL
// ============================================================

map.addLayer({
  id: "metro-lineas-casing",
  type: "line",
  source: "metro-lineas-source",
  filter: conventionalLineFilter,
  layout: {
    "line-cap": "round",
    "line-join": "round"
  },
  paint: {
    "line-color": "#ffffff",
    "line-width": [
      "interpolate", ["linear"], ["zoom"],
      8, 4,
      11, 6,
      14, 9,
      17, 12
    ],
    "line-opacity": 1
  }
});

map.addLayer({
  id: "metro-lineas",
  type: "line",
  source: "metro-lineas-source",
  filter: conventionalLineFilter,
  layout: {
    "line-cap": "round",
    "line-join": "round"
  },
  paint: {
    "line-color": ["coalesce", ["get", "color"], "#d94b4b"],
    "line-width": [
      "interpolate", ["linear"], ["zoom"],
      8, 2.2,
      11, 3.7,
      14, 5.5,
      17, 7.5
    ],
    "line-opacity": 1
  }
});

// ============================================================
// RAMAL: INTERIOR BLANCO Y CONTORNO COLOREADO
// ============================================================

map.addLayer({
  id: "metro-lineas-ramal-casing",
  type: "line",
  source: "metro-lineas-source",
  filter: ramalLineFilter,
  layout: {
    "line-cap": "round",
    "line-join": "round"
  },
  paint: {
    "line-color": "#0e4a97",
    "line-width": [
      "interpolate", ["linear"], ["zoom"],
      8, 4,
      11, 6,
      14, 9,
      17, 12
    ],
    "line-opacity": 1
  }
});

map.addLayer({
  id: "metro-lineas-ramal",
  type: "line",
  source: "metro-lineas-source",
  filter: ramalLineFilter,
  layout: {
    "line-cap": "round",
    "line-join": "round"
  },
  paint: {
    "line-color": "#ffffff",
    "line-width": [
      "interpolate", ["linear"], ["zoom"],
      8, 2.2,
      11, 3.7,
      14, 5.5,
      17, 7.5
    ],
    "line-opacity": 1
  }
});

// ============================================================
// METRO LIGERO: INTERIOR BLANCO DISCONTINUO
// ============================================================

map.addLayer({
  id: "metro-ligero-lineas-casing",
  type: "line",
  source: "metro-lineas-source",
  filter: lightLineFilter,
  layout: {
    "line-cap": "butt",
    "line-join": "round"
  },
  paint: {
    "line-color": ["coalesce", ["get", "color"], "#263746"],
    "line-width": [
      "interpolate", ["linear"], ["zoom"],
      8, 3.5,
      11, 5,
      14, 6.5,
      17, 8
    ],
    "line-dasharray": [2, 1.5],
    "line-opacity": 0.95
  }
});

map.addLayer({
  id: "metro-ligero-lineas",
  type: "line",
  source: "metro-lineas-source",
  filter: lightLineFilter,
  layout: {
    "line-cap": "butt",
    "line-join": "round"
  },
  paint: {
    "line-color": "#ffffff",
    "line-width": [
      "interpolate", ["linear"], ["zoom"],
      8, 2,
      11, 3.2,
      14, 4.5,
      17, 5.5
    ],
    "line-dasharray": [2, 1.5],
    "line-opacity": 1
  }
});


        // En 3D cada estación es un pequeño prisma extrusionado.
        // La longitud del prisma crece según el número de líneas (1–4).
map.addLayer({
  id: "metro-estaciones-3d",
  type: "fill-extrusion",
  source: "metro-estaciones-3d-source",
  paint: {
    "fill-extrusion-color": "#F4C451",
    "fill-extrusion-height": ["get", "_cubeHeightMeters"],
    "fill-extrusion-base": 0,
    "fill-extrusion-opacity": 1,
    "fill-extrusion-vertical-gradient": true
  },
  layout: {
    visibility: view3DRef.current ? "visible" : "none"
  }
});

        // En 2D se conserva un símbolo puntual, con la misma identidad visual.
map.addLayer({
  id: "metro-estaciones",
  type: "circle",
  source: "metro-estaciones-source",
  paint: {
    "circle-radius": [
      "interpolate", ["linear"], ["zoom"],
      8, 2.2, 11, 3.8, 14, 5.2, 17, 6.8
    ],
    "circle-color": "#F4C451",
    "circle-stroke-color": "#263746",
    "circle-stroke-width": 1.6,
    "circle-opacity": 1
  },
  layout: {
    visibility: view3DRef.current ? "none" : "visible"
  }
});

// Las estaciones que forman parte de la ruta se muestran en verde y al doble
// del radio de la simbología 2D habitual.
map.addLayer({
  id: "metro-route-stations",
  type: "circle",
  source: "metro-route-stations-source",
  paint: {
    "circle-radius": [
      "interpolate", ["linear"], ["zoom"],
      8, 4.4, 11, 7.6, 14, 10.4, 17, 13.6
    ],
    "circle-color": "#16C784",
    "circle-stroke-color": "#145A32",
    "circle-stroke-width": 2.2,
    "circle-opacity": 1
  }
});

        // ----------------------------------------------------
        // ICONOS DE TREN
        // ----------------------------------------------------

        const iconIds = new Map();

        trainRoutes.forEach(route => {
          if (!iconIds.has(route.line)) {
            const id = createTrainIcon(
              map,
              route.line,
              route.color
            );

            if (id) iconIds.set(route.line, id);
          }
        });

        // ----------------------------------------------------
        // HALO DEL TREN SELECCIONADO
        // ----------------------------------------------------

map.addLayer({
  id: "metro-tren-seleccionado",
  type: "circle",
  source: "metro-trenes-source",
  filter: [
    "==",
    ["get", "departureId"],
    "__ninguno__"
  ],
  paint: {
    "circle-radius": [
      "interpolate", ["linear"], ["zoom"],
      8, 8,
      11, 12,
      14, 16,
      17, 20
    ],
    "circle-color": "#FFE66D",
    "circle-opacity": 0.35,
    "circle-stroke-color": "#FFFFFF",
    "circle-stroke-width": 2,
    "circle-stroke-opacity": 0.95
  }
});

    // ----------------------------------------------------
// TRENES: CAPA PRINCIPAL
// ----------------------------------------------------

map.addLayer({
  id: "metro-trenes",
  type: "symbol",
  source: "metro-trenes-source",
  layout: {
    "icon-image": ["get", "iconId"],
    "icon-size": [
      "interpolate", ["linear"], ["zoom"],
      8, 0.28,
      11, 0.38,
      14, 0.48,
      17, 0.58
    ],
    "icon-rotate": ["get", "bearing"],
    "icon-rotation-alignment": "map",
    "icon-pitch-alignment": "map",
    "icon-allow-overlap": true,
    "icon-ignore-placement": true
  },
  paint: {
    "icon-opacity": 1,
    "icon-halo-color": "rgba(0,0,0,0)",
    "icon-halo-width": 0,
    "icon-halo-blur": 0
  }
});

// ----------------------------------------------------
// TRENES: CAPA DE VOLUMEN 3D
// ----------------------------------------------------

map.addLayer({
  id: "metro-trenes-volumen",
  type: "symbol",
  source: "metro-trenes-source",
  layout: {
    "icon-image": ["get", "iconId"],
    "icon-size": [
      "interpolate", ["linear"], ["zoom"],
      8, 0.28,
      11, 0.38,
      14, 0.48,
      17, 0.58
    ],
    "icon-rotate": ["get", "bearing"],
    "icon-rotation-alignment": "map",
    "icon-pitch-alignment": "map",
    "icon-allow-overlap": true,
    "icon-ignore-placement": true
  },
  paint: {
    "icon-opacity": 0,
    "icon-halo-color": "rgba(0,0,0,0)",
    "icon-halo-width": 0,
    "icon-halo-blur": 0
  },
  layout: {
    visibility: "none"
  }
});

// Inicialmente ocultamos la capa 3D.
map.setLayoutProperty(
  "metro-trenes-volumen",
  "visibility",
  "none"
);

// El resaltado de estaciones y los marcadores de origen/destino quedan
// por encima de las capas temáticas.
if (map.getLayer("metro-route-stations")) map.moveLayer("metro-route-stations");
if (map.getLayer("metro-route-points")) map.moveLayer("metro-route-points");

        // ----------------------------------------------------
        // SELECCIÓN DE ORIGEN Y DESTINO PARA EL PLANIFICADOR
        // ----------------------------------------------------
        map.on("click", event => {
          if (!routeModeRef.current) return;
          event.preventDefault();
          const datasets = datasetsRef.current;
          const graph = routeGraphRef.current;
          if (!datasets || !graph || graph.nodes.size === 0) {
            setRouteError("La red de Metro todavía no está disponible.");
            return;
          }

          const coordinates = event.lngLat.toArray();
          const selectedPoint = { coordinates };
          setRouteError("");
          setRouteResult(null);
          clearRouteLayers();

          const previous = routePointsRef.current;
          if (previous.length === 0) {
            routePointsRef.current = [selectedPoint];
            setRoutePoints([selectedPoint]);
            setRouteStatus("select-destination");
            const pointsSource = map.getSource("metro-route-points-source");
            if (pointsSource) pointsSource.setData({
              type: "FeatureCollection",
              features: [{ type: "Feature", properties: { role: "origin" }, geometry: { type: "Point", coordinates } }]
            });
            return;
          }

          const points = [previous[0], selectedPoint];
          routePointsRef.current = points;
          setRoutePoints(points);
          try {
            const origin = findNearestMetroStation(graph, points[0].coordinates);
            const destination = findNearestMetroStation(graph, points[1].coordinates);
            if (!origin || !destination) throw new Error("No se han podido localizar estaciones de Metro.");
            if (origin.distanceMeters > ROUTE_MODEL.maxAccessDistanceMeters || destination.distanceMeters > ROUTE_MODEL.maxAccessDistanceMeters) {
              throw new Error(`El punto seleccionado está a más de ${ROUTE_MODEL.maxAccessDistanceMeters} m de la estación de Metro más cercana.`);
            }
            const result = calculateFastestRoute(graph, origin, destination);
            setRouteResult(result);
            setRouteStatus("ready");
            setRouteMode(false);
            window.setTimeout(() => renderRouteResult(result, points), 0);
          } catch (error) {
            setRouteError(error.message || "No se ha podido calcular la ruta.");
            setRouteStatus("error");
            setRouteMode(false);
          }
        });

        // ----------------------------------------------------
        // SELECCIÓN DE TRENES
        // ----------------------------------------------------

        map.on("click", "metro-trenes", event => {
          if (routeModeRef.current) return;
          const feature = event.features?.[0];
          if (!feature) return;

          const properties = feature.properties || {};

          const trainKey =
            `${properties.itineraryId}|${properties.departureId}`;

          selectedTrainRef.current =
            selectedTrainRef.current === trainKey
              ? null
              : trainKey;
			  
			  if (selectedTrainRef.current) {
  followPausedByUser = false;
}

if (selectedTrainRef.current) {
  map.setFilter("metro-tren-seleccionado", [
    "all",
    ["==", ["get", "itineraryId"], properties.itineraryId],
    ["==", ["get", "departureId"], properties.departureId]
  ]);
} else {
  map.setFilter("metro-tren-seleccionado", [
    "==",
    ["get", "departureId"],
    "__ninguno__"
  ]);
}

          showTrainPopup(
            map,
            feature.geometry.coordinates.slice(),
            properties
          );
        });

        map.on("mouseenter", "metro-trenes", () => {
          map.getCanvas().style.cursor = "pointer";
        });

        map.on("mouseleave", "metro-trenes", () => {
          map.getCanvas().style.cursor = "";
        });

        // ----------------------------------------------------
        // INTERACCIÓN CON ESTACIONES (2D Y 3D)
        // ----------------------------------------------------

        const handleStationClick = event => {
          if (routeModeRef.current) return;
          const feature = event.features?.[0];
          if (!feature) return;

          showStationPopup(
            map,
            event.lngLat.toArray(),
            feature.properties || {},
            trainRoutes,
            trainDeparturesRef.current,
            getCurrentServiceMinute(Number(simulationTimeRef.current) / 60)
          );
        };

        map.on("click", "metro-estaciones", handleStationClick);
        map.on("click", "metro-estaciones-3d", handleStationClick);

        // ----------------------------------------------------
        // POPUPS DE LÍNEAS: AMBAS REDES COMPARTEN LAS MISMAS FUENTES
        // ----------------------------------------------------

        const handleLineClick = event => {
          if (routeModeRef.current) return;
          const trainFeatures = map.queryRenderedFeatures(event.point, {
            layers: ["metro-trenes"]
          });
          if (trainFeatures.length > 0) return;

          const feature = event.features?.[0];
          if (!feature) return;

          const properties = feature.properties || {};
          const lineCode = properties._mapLineId || normalizeLineCode(properties.line);
          const network = String(lineCode || "").startsWith("ML") ? "light" : "metro";

          showLinePopup(
            map,
            event.lngLat,
            properties,
            trainRoutes,
            network
          );
        };

        map.on("click", "metro-lineas", handleLineClick);
        map.on("click", "metro-ligero-lineas", handleLineClick);

        // ----------------------------------------------------
        // CURSORES INTERACTIVOS
        // ----------------------------------------------------

        const interactiveLayers = [
          "metro-estaciones",
          "metro-estaciones-3d",
          "metro-lineas",
          "metro-ligero-lineas"
        ];

        interactiveLayers.forEach(layerId => {
          map.on("mouseenter", layerId, () => {
            map.getCanvas().style.cursor = "pointer";
          });

          map.on("mouseleave", layerId, () => {
            map.getCanvas().style.cursor = "";
          });
        });

        // ----------------------------------------------------
        // ACTIVACIÓN DE LA VISIBILIDAD
        // ----------------------------------------------------

        layersReady.current = true;

        applyVisibility(
          map,
          datasetsRef.current,
          visibleLinesRef.current
        );

        // ----------------------------------------------------
        // ANIMACIÓN Y HORARIOS DE LOS TRENES
        // ----------------------------------------------------

// Permite suspender el seguimiento cuando el usuario mueve el mapa.
let followPausedByUser = false;

map.on("dragstart", () => {
  followPausedByUser = true;
});

        const trainStartTime = performance.now();

        function animateTrains(timestamp) {
          if (disposed) return;

          const trainSource = map.getSource("metro-trenes-source");

          if (!trainSource) return;

          const currentMinute = getCurrentServiceMinute(
            Number(simulationTimeRef.current) / 60
          );

          const schedules = trainDeparturesRef.current || {};
          const status = scheduleStatusRef.current;

          const hasSchedules =
            status === "ready" &&
            Object.keys(schedules).length > 0;

          let trainFeatures;

          if (hasSchedules) {
            trainFeatures = createScheduledTrainFeatures(
              trainRoutes,
              iconIds,
              schedules,
              currentMinute,
              visibleLinesRef.current
            );
          } else {
            const elapsedSeconds = (
              isPlayingRef.current
                ? ((timestamp - trainStartTime) / 1000) *
                  Math.max(
                    0,
                    Number(simulationSpeedRef.current) || 1
                  )
                : 0
            );

            trainFeatures = createFallbackTrainFeatures(
              trainRoutes,
              iconIds,
              elapsedSeconds,
              visibleLinesRef.current
            );
          }

          trainSource.setData({
            type: "FeatureCollection",
            features: trainFeatures
          });

  
          // --------------------------------------------------
          // SEGUIMIENTO AUTOMÁTICO DEL TREN SELECCIONADO
          // --------------------------------------------------

          const selectedTrainKey = selectedTrainRef.current;

          if (selectedTrainKey) {
            const selectedTrain = trainFeatures.find(feature => {
              const properties = feature.properties || {};

              const trainKey =
                `${properties.itineraryId}|${properties.departureId}`;

              return trainKey === selectedTrainKey;
            });

            if (selectedTrain) {
              // Solo centra la cámara si el usuario no ha movido el mapa.
              if (!followPausedByUser) {
                const coordinates = selectedTrain.geometry.coordinates;
                const center = map.getCenter();

                const distance = Math.max(
                  Math.abs(center.lng - coordinates[0]),
                  Math.abs(center.lat - coordinates[1])
                );

                if (distance > 0.00005) {
                  map.jumpTo({
                    center: coordinates
                  });
                }
              }
            } else {
              selectedTrainRef.current = null;

              map.setFilter("metro-tren-seleccionado", [
                "==",
                ["get", "departureId"],
                "__ninguno__"
              ]);
            }
          }

          // La animación continúa aunque no haya ningún tren seleccionado.
          animationFrameId =
            requestAnimationFrame(animateTrains);
        }

        if (trainRoutes.length > 0) {
          animationFrameId =
            requestAnimationFrame(animateTrains);
        }

        console.log(
          `Simulación visual iniciada: ${trainRoutes.length} recorridos de la red integrada.`
        );

        console.log(
          "Velocidades de circulación:",
          `${METRO_TRAIN_SPEED} m/s en Metro convencional,`,
          `${LIGHT_TRAIN_SPEED} m/s en Metro Ligero.`
        );

        console.log(
          "Servicios horarios asociados:",
          [...new Set(
            trainRoutes
              .map(route => route.serviceId)
              .filter(Boolean)
          )]
        );

        console.log(
          "Red integrada cargada:",
          `${metroStations.features.length} estaciones consolidadas y`,
          `${metroLines.features.length} geometrías de línea y`,
          `${rawMetroSegments.features?.length || 0} tramos de referencia.`
        );

      } catch (error) {
        console.error(
          "Error cargando las redes de transporte:",
          error
        );
      }
    });

    // --------------------------------------------------------
    // LIMPIEZA DEL MAPA Y DE LA ANIMACIÓN
    // --------------------------------------------------------

    return () => {
      disposed = true;

      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
      }

      layersReady.current = false;
      datasetsRef.current = null;
      routeGraphRef.current = null;

      map.remove();
      mapInstance.current = null;
    };
  }, []);

  return (
  <div className="map-wrapper">
    {stationSearchHost && createPortal(
      <div className="station-search station-search-header">
        <div className="station-search-input">
          <span className="station-search-icon">⌕</span>
          <input
            type="text"
            value={stationSearch}
            onChange={(event) => handleStationSearch(event.target.value)}
            placeholder="Buscar estación..."
            aria-label="Buscar estación de Metro"
          />
          {stationSearch && (
            <button
              type="button"
              onClick={() => { setStationSearch(""); setStationResults([]); }}
              aria-label="Limpiar búsqueda"
            >×</button>
          )}
        </div>
        {stationResults.length > 0 && (
          <div className="station-search-results">
            {stationResults.map((station, index) => (
              <button
                type="button"
                className="station-search-result"
                key={`${station.name}-${index}`}
                onClick={() => goToStation(station)}
              >
                <span className="station-result-name">{station.name}</span>
                <span className="station-result-lines">
                  {Array.isArray(station.lines) ? station.lines.join(" · ") : station.lines}
                </span>
              </button>
            ))}
          </div>
        )}
        {stationSearch.trim().length >= 2 && stationResults.length === 0 && (
          <div className="station-search-empty">No se han encontrado estaciones</div>
        )}
      </div>,
      stationSearchHost
    )}

    <section className={`route-planner-panel ${routeMode ? "route-planner-active" : ""}`} aria-label="Planificador de rutas">
      <button
        type="button"
        className="route-planner-heading"
        onClick={() => setRoutePanelOpen(open => !open)}
        aria-expanded={routePanelOpen}
      >
        <div>
          <strong>Planificar ruta</strong>
        </div>
        <span className="route-planner-toggle">{routePanelOpen ? "−" : "+"}</span>
      </button>

      {routePanelOpen && <div className="route-planner-content">
        {routeMode ? (
          <div className="route-planner-selecting">
            <p>{routePoints.length === 0 ? "Haz clic en el mapa para seleccionar el origen." : "Ahora haz clic para seleccionar el destino."}</p>
            <div className="route-selection-status">
              <span className={routePoints.length >= 1 ? "selected" : ""}>1 · Origen</span>
              <span className={routePoints.length >= 2 ? "selected" : ""}>2 · Destino</span>
            </div>
            <button type="button" className="route-secondary-button" onClick={resetRoutePlanner}>Cancelar</button>
          </div>
        ) : routeResult ? (
          <div className="route-result-content">
            <div className="route-result-time">
              <strong>{formatRouteDuration(routeResult.totalSeconds)}</strong>
              <span>Tiempo estimado total</span>
            </div>
            <div className="route-result-stations">
              <div><b>Origen</b><span>{routeResult.origin.name}</span><small>{Math.round(routeResult.origin.distanceMeters)} m desde el punto elegido</small></div>
              <div><b>Destino</b><span>{routeResult.destination.name}</span><small>{Math.round(routeResult.destination.distanceMeters)} m hasta el punto elegido</small></div>
            </div>
            <div className="route-result-summary">
              <span>{routeResult.legs.length} {routeResult.legs.length === 1 ? "línea" : "líneas"}</span>
              <span>{routeResult.transfers} {routeResult.transfers === 1 ? "transbordo" : "transbordos"}</span>
              <span>{(routeResult.distanceMeters / 1000).toFixed(1).replace(".", ",")} km</span>
            </div>
            <div className="route-legs">
              {routeResult.legs.map((leg, index) => (
                <Fragment key={`${leg.line}-${index}`}>
                  <div className="route-leg">
                    <span className="route-leg-line">{leg.lineLabel}</span>
                    <div><strong>{leg.stations[0]}</strong><span> ↓ {leg.stations.length - 1} estaciones</span><strong>{leg.stations[leg.stations.length - 1]}</strong></div>
                  </div>
                  {index < routeResult.legs.length - 1 && (
                    <div className="route-transfer">Transbordo en {leg.stations[leg.stations.length - 1]}</div>
                  )}
                </Fragment>
              ))}
            </div>
            <p className="route-model-note">Estimación por velocidad media, parada y transbordo. Incluye acceso a pie en línea recta; no incluye esperas por frecuencia.</p>
            <button type="button" className="route-primary-button" onClick={startRoutePlanner}>Nueva ruta</button>
          </div>
        ) : (
          <div className="route-planner-intro">
            <p>Selecciona dos puntos del mapa para encontrar el itinerario de menor duración.</p>
            <button type="button" className="route-primary-button" onClick={startRoutePlanner}>Elegir origen y destino</button>
            {routeStatus === "error" && routeError && <p className="route-error">{routeError}</p>}
          </div>
        )}
        {routeError && routeMode && <p className="route-error">{routeError}</p>}
      </div>}
    </section>

    <div
      ref={mapContainer}
      className="map-container"
    />

  </div>
);
  }
