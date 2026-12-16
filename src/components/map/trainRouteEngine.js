import { normalizeLineCode } from "./dataPreparation.js";
export const METRO_TRAIN_SPEED = 16.5;
export const LIGHT_TRAIN_SPEED = 11.5;
export const getStationName = station => station?.name || station?.stationName || station?.DENOMINACION || "Estación";

function haversine(a,b){const R=6371000,rad=x=>x*Math.PI/180, p1=rad(a[1]),p2=rad(b[1]),dp=p2-p1,dl=rad(b[0]-a[0]);const h=Math.sin(dp/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin(dl/2)**2;return 2*R*Math.asin(Math.sqrt(h));}
function cumulative(coords){const d=[0];for(let i=1;i<coords.length;i++)d.push(d[i-1]+haversine(coords[i-1],coords[i]));return d;}
function projectDistance(point, coords, cum){let best={distance:Infinity,along:0};for(let i=1;i<coords.length;i++){const a=coords[i-1],b=coords[i],lat=(a[1]+b[1])/2,sx=111320*Math.cos(lat*Math.PI/180),sy=110540;const ax=a[0]*sx,ay=a[1]*sy,bx=b[0]*sx,by=b[1]*sy,px=point[0]*sx,py=point[1]*sy,dx=bx-ax,dy=by-ay,t=Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/(dx*dx+dy*dy||1))),qx=ax+t*dx,qy=ay+t*dy,dist=Math.hypot(px-qx,py-qy);if(dist<best.distance)best={distance:dist,along:cum[i-1]+t*(cum[i]-cum[i-1])};}return best;}
const norm=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().trim();
function serviceFor(line, props){
  if(line.startsWith("ML")) return line;
  if(line==="6") return /-2$/.test(String(props.rawLineCode||"")) ? "L6_P2" : "L6_P1";
  if(line==="7" && /7b/i.test(String(props.rawLineCode||""))) return "L7_METROESTE";
  if(line==="9" && /9B/i.test(String(props.rawLineCode||""))) return "L9_TFM";
  if(line==="10" && /10b/i.test(String(props.rawLineCode||""))) return "L10_METRONORTE";
  if(line==="12") return "L12_METROSUR";
  return line==="R"?"R":`L${line}`;
}
export function prepareTrainRoutes(rawRoutes, lines, stations) {
  const lineColors = new Map(
    (lines?.features || []).map(feature => [
      feature.properties?._mapLineId,
      feature.properties?.color
    ])
  );

  const normalizedName = value => String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .trim();

  return (rawRoutes?.features || []).map((feature, index) => {
    const properties = feature.properties || {};
    const line = normalizeLineCode(
      properties.line || properties.label
    );
    const coordinates = feature.geometry?.coordinates || [];
    const cumulativeDistances = cumulative(coordinates);
    const lengthMeters = cumulativeDistances.at(-1) ||
      Number(properties.lengthMeters) || 1;

    // La lista stations del GeoJSON ya contiene el orden de circulación
    // (campo order). Se conserva ese orden: proyectar y ordenar todas las
    // estaciones de la línea sobre cada ramal mezclaba paradas de ramales
    // distintos y podía invertir estaciones en trazados próximos o circulares.
    const orderedSourceStations = [...(properties.stations || [])]
      .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));

    const lineStations = (stations?.features || []).filter(station =>
      (station.properties?._mapLines || []).includes(line)
    );

    const stationByName = new Map();
    for (const station of lineStations) {
      const name = station.properties?.stationName ||
        station.properties?.DENOMINACION || station.properties?.name;
      const key = normalizedName(name);
      if (key && !stationByName.has(key)) stationByName.set(key, station);
    }

    // Los recorridos originales omitían la estación de cabecera (order 1).
    // Se recupera buscando el punto de estación más próximo al primer vértice
    // de la geometría. No se usa el orden de las estaciones de toda la línea.
    const firstSource = orderedSourceStations[0];
    const firstSourceName = firstSource?.name || firstSource?.DENOMINACION;
    const firstSourcePoint = stationByName.get(normalizedName(firstSourceName));
    const firstSourceCoordinates = firstSourcePoint?.geometry?.coordinates ||
      [Number(firstSource?.longitude), Number(firstSource?.latitude)];
    const firstSourceDistance = firstSourceCoordinates.every(Number.isFinite)
      ? haversine(coordinates[0], firstSourceCoordinates)
      : Infinity;

    let headStation = null;
    if (coordinates.length >= 2 && firstSourceDistance > 250) {
      const candidates = lineStations
        .map(station => ({
          feature: station,
          distance: haversine(coordinates[0], station.geometry.coordinates)
        }))
        .filter(item => Number.isFinite(item.distance))
        .sort((a, b) => a.distance - b.distance);

      // El umbral admite pequeños desfases entre el eje de vía y el punto
      // cartográfico de estación, sin incorporar estaciones de otro ramal.
      if (candidates[0]?.distance <= 250) {
        const candidate = candidates[0].feature;
        const candidateName = candidate.properties?.stationName ||
          candidate.properties?.DENOMINACION || candidate.properties?.name;
        if (normalizedName(candidateName) !== normalizedName(firstSourceName)) {
          headStation = {
            code: String(candidate.properties?.CODIGOESTACION ??
              candidate.properties?.OBJECTID ?? ""),
            name: candidateName,
            longitude: candidate.geometry.coordinates[0],
            latitude: candidate.geometry.coordinates[1],
            order: 1,
            _recoveredHead: true
          };
        }
      }
    }

    // Se mantienen las paradas del itinerario fuente y se sustituyen sus
    // coordenadas por las del GeoJSON puntual cuando existe coincidencia.
    const sourceStations = orderedSourceStations.map(station => {
      const name = station.name || station.DENOMINACION;
      const pointFeature = stationByName.get(normalizedName(name));
      const pointCoordinates = pointFeature?.geometry?.coordinates;
      return {
        ...station,
        name,
        longitude: pointCoordinates?.[0] ?? Number(station.longitude),
        latitude: pointCoordinates?.[1] ?? Number(station.latitude)
      };
    });

    let routeStations;

    if (line === "5" || line === "11") {
      // L5 y L11 tienen geometrías actualizadas, pero sus arrays stations
      // todavía proceden de una versión anterior de la red. Combinamos las
      // paradas del itinerario original con las estaciones puntuales próximas
      // a la geometría y las ordenamos por su progresiva real sobre el trazado.
      // Se conserva siempre una parada fuente aunque su punto tenga un pequeño
      // desfase cartográfico (por ejemplo, Diego de León en L5).
      const candidatesByName = new Map();
      for (const station of sourceStations) {
        const key = normalizedName(station.name);
        if (key && !candidatesByName.has(key)) candidatesByName.set(key, station);
      }

      for (const pointFeature of lineStations) {
        const pointCoordinates = pointFeature.geometry?.coordinates;
        if (!Array.isArray(pointCoordinates) || pointCoordinates.length < 2) continue;
        const projected = projectDistance(pointCoordinates, coordinates, cumulativeDistances);
        if (projected.distance > 160) continue;

        const name = pointFeature.properties?.stationName ||
          pointFeature.properties?.DENOMINACION || pointFeature.properties?.name;
        const key = normalizedName(name);
        if (!key || candidatesByName.has(key)) continue;
        candidatesByName.set(key, {
          code: String(pointFeature.properties?.CODIGOESTACION ??
            pointFeature.properties?.OBJECTID ?? ""),
          name,
          longitude: pointCoordinates[0],
          latitude: pointCoordinates[1],
          _recoveredFromGeometry: true
        });
      }

      routeStations = [...candidatesByName.values()]
        .map(station => {
          const point = [Number(station.longitude), Number(station.latitude)];
          const projected = point.every(Number.isFinite)
            ? projectDistance(point, coordinates, cumulativeDistances)
            : { along: 0, distance: Infinity };
          return { ...station, _projectedAlong: projected.along, _snapDistance: projected.distance };
        })
        .sort((a, b) => a._projectedAlong - b._projectedAlong);
    } else {
      const routeStationCandidates = headStation
        ? [headStation, ...sourceStations]
        : sourceStations;

      // Para el resto de líneas se conserva el orden oficial del itinerario.
      // La parada repetida de cierre se mantiene en los recorridos circulares.
      routeStations = [];
      const seenNames = new Set();
      for (let stationIndex = 0; stationIndex < routeStationCandidates.length; stationIndex++) {
        const station = routeStationCandidates[stationIndex];
        const key = normalizedName(station.name);
        const isClosingStop = stationIndex === routeStationCandidates.length - 1 &&
          routeStations.length > 0 && key === normalizedName(routeStations[0].name);
        if (!key || (seenNames.has(key) && !isClosingStop)) continue;
        seenNames.add(key);
        routeStations.push(station);
      }
    }

    // Distancia acumulada de cada parada sobre la geometría. En L5 y L11 el
    // orden ya se ha reconstruido por progresiva; en las demás líneas se
    // conserva el orden fuente y se fuerza monotonía para evitar retrocesos.

    // Distancia acumulada de cada parada sobre la geometría.
    // Corrección específica para los recorridos circulares L6 y L12:
    // la primera estación debe situarse en el inicio de la geometría,
    // aunque la proyección global la encuentre cerca del final.

    const itineraryId = String(properties.itineraryId || "");

    const fixCircularEndpoints =
      (line === "6" && itineraryId === "362764") ||
      (line === "12" && itineraryId === "332070");

    let previousDistance = 0;

    const stopsWithDistance = routeStations.map((station, stationIndex) => {
      const point = [
        Number(station.longitude),
        Number(station.latitude)
      ];

      const projected = Number.isFinite(station._projectedAlong)
        ? {
            along: station._projectedAlong,
            distance: station._snapDistance
          }
        : point.every(Number.isFinite)
          ? projectDistance(point, coordinates, cumulativeDistances)
          : {
              along: previousDistance,
              distance: Infinity
            };

      const isClosingStop =
        stationIndex === routeStations.length - 1 &&
        routeStations.length > 1 &&
        normalizedName(station.name) ===
          normalizedName(routeStations[0].name);

      const isRebuiltRoute = line === "5" || line === "11";

      let distanceMeters;

      if (fixCircularEndpoints && stationIndex === 0) {
        // Laguna en L6 y Puerta del Sur en L12:
        // inicio real del recorrido.
        distanceMeters = 0;
      } else if (fixCircularEndpoints && isClosingStop) {
        // La última parada coincide con la primera:
        // cierre del recorrido circular.
        distanceMeters = lengthMeters;
      } else if (isClosingStop) {
        distanceMeters = lengthMeters;
      } else {
        distanceMeters = Math.max(
          previousDistance,
          Math.min(lengthMeters, projected.along)
        );
      }

      previousDistance = distanceMeters;

      const {
        _projectedAlong,
        ...cleanStation
      } = station;

      return {
        ...cleanStation,
        distanceMeters,
        _snapDistance: projected.distance
      };
    });

    // Ajustar las cabeceras a los extremos de la geometría
    // en las rutas reconstruidas L5 y L11.
    if (
      (line === "5" || line === "11") &&
      stopsWithDistance.length > 1
    ) {
      stopsWithDistance[0].distanceMeters = 0;
      stopsWithDistance[stopsWithDistance.length - 1].distanceMeters =
        lengthMeters;
    }


    const speed = line.startsWith("ML")
      ? LIGHT_TRAIN_SPEED
      : METRO_TRAIN_SPEED;

    // Construimos la cronología de forma secuencial: cada tramo comienza
    // cuando termina la parada anterior. Así no se acumulan tiempos de forma
    // independiente de las distancias ni se producen saltos al detenerse.
    const segments = [];
    let clockSeconds = 0;
    let previousStopDistance = 0;

    for (let stopIndex = 0; stopIndex < stopsWithDistance.length; stopIndex++) {
      const stop = stopsWithDistance[stopIndex];
      const stopDistance = Math.max(
        previousStopDistance,
        Math.min(lengthMeters, Number(stop.distanceMeters) || 0)
      );
      const travelSeconds = Math.max(0, stopDistance - previousStopDistance) / speed;
      const arrival = clockSeconds + travelSeconds;
      const dwellSeconds = stopIndex === 0 ? 0 : 22;
      const departure = arrival + dwellSeconds;

      segments.push({
        type: "dwell",
        distanceMeters: stopDistance,
        startTime: arrival,
        endTime: departure,
        station: getStationName(stop)
      });

      clockSeconds = departure;
      previousStopDistance = stopDistance;
    }

    const motionTimeline = {
      segments,
      durationSeconds: clockSeconds,
      lengthMeters,
      speed
    };

    return {
      id: `${properties.itineraryId}-${properties.direction}-${index}`,
      itineraryId: String(properties.itineraryId || index),
      line,
      lineLabel: properties.label || `L${line}`,
      direction: String(properties.direction || "1"),
      serviceId: serviceFor(line, properties),
      color: lineColors.get(line) || "#d94b4b",
      coordinates,
      stations: stopsWithDistance,
      lengthMeters,
      motionTimeline
    };
  }).filter(route => route.coordinates.length >= 2 && route.lengthMeters > 0);
}

export function getTrainMotionAtTime(timeline, elapsed) {
  if (
    !timeline ||
    !Array.isArray(timeline.segments) ||
    !Number.isFinite(elapsed) ||
    elapsed < 0 ||
    elapsed > timeline.durationSeconds
  ) {
    return null;
  }

  const stops = timeline.segments;
  if (!stops.length) return null;

  let previousDistance = 0;
  let previousDeparture = 0;

  for (const stop of stops) {
    const arrival = Number(stop.startTime);
    const departure = Number(stop.endTime);
    const stopDistance = Number(stop.distanceMeters);

    // Entre dos estaciones, interpola el movimiento dentro del tramo.
    // La curva smoothstep hace que el tren acelere al salir y frene al llegar.
    if (elapsed < arrival) {
      const travelDuration = arrival - previousDeparture;
      const distanceDelta = Math.max(0, stopDistance - previousDistance);

      if (travelDuration <= 0 || distanceDelta <= 0) {
        return {
          distanceMeters: stopDistance,
          speed: 0,
          stopped: true
        };
      }

      const t = Math.max(
        0,
        Math.min(1, (elapsed - previousDeparture) / travelDuration)
      );
      const eased = t * t * (3 - 2 * t);
      const instantaneousSpeed =
        (distanceDelta / travelDuration) * 6 * t * (1 - t);

      return {
        distanceMeters: previousDistance + distanceDelta * eased,
        speed: instantaneousSpeed,
        stopped: false
      };
    }

    // Durante la parada, el tren permanece exactamente sobre la estación.
    if (elapsed < departure) {
      return {
        distanceMeters: stopDistance,
        speed: 0,
        stopped: true
      };
    }

    previousDistance = stopDistance;
    previousDeparture = departure;
  }

  // Mantiene el tren en la cabecera final hasta que termina su tiempo de parada.
  return {
    distanceMeters: Math.min(
      timeline.lengthMeters,
      Math.max(0, previousDistance)
    ),
    speed: 0,
    stopped: true
  };
}
export function getTrainPosition(route, progress){const coords=route.coordinates||[];if(coords.length<2)return {coordinates:coords[0]||[0,0],bearing:0};const target=Math.max(0,Math.min(1,progress))*route.lengthMeters;let cum=0;for(let i=1;i<coords.length;i++){const seg=haversine(coords[i-1],coords[i]);if(cum+seg>=target){const t=seg?(target-cum)/seg:0;const a=coords[i-1],b=coords[i];const lat1=a[1]*Math.PI/180,lat2=b[1]*Math.PI/180,dl=(b[0]-a[0])*Math.PI/180;const y=Math.sin(dl)*Math.cos(lat2),x=Math.cos(lat1)*Math.sin(lat2)-Math.sin(lat1)*Math.cos(lat2)*Math.cos(dl);return {coordinates:[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t],bearing:(Math.atan2(y,x)*180/Math.PI+360)%360};}cum+=seg;}return {coordinates:coords[coords.length-1],bearing:0};}
