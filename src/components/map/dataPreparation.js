export const LIGHT_LINE_IDS = ["ML1", "ML2", "ML3"];

export function normalizeLineCode(value) {
  const raw = String(value ?? "").trim().toUpperCase();
  if (!raw) return "";
  if (raw.startsWith("ML")) return raw;
  if (raw === "R") return "R";
  return raw.match(/^\d+/)?.[0] || raw;
}

const lineColor = {
  "1":"#30a3dc", "2":"#cd031f", "3":"#ffe114", "4":"#944248",
  "5":"#96bf0d", "6":"#9fa4a6", "7":"#faa64a", "8":"#f27ca2",
  "9":"#a3228d", "10":"#084594", "11":"#008b43", "12":"#a49a00",
  "R":"#ffffff", "ML1":"#30a3dc", "ML2":"#a3228d", "ML3":"#cd031f"
};

export function prepareMetroLines(collection) {
  return {
    type: "FeatureCollection",
    features: (collection?.features || []).map((feature, index) => {
      const p = feature.properties || {};
      const id = normalizeLineCode(p.line ?? p.LINEA ?? p.label);
      return { ...feature, id: feature.id ?? `line-${id}-${index}`, properties: {
        ...p, _mapLineId: id, line: id, label: p.label || (id === "R" ? "Ramal" : `L${id}`),
        color: lineColor[id] || p.color || "#d94b4b"
      }};
    })
  };
}

export function prepareStations(collection) {
  const byKey = new Map();
  for (const feature of collection?.features || []) {
    const p = feature.properties || {};
    const name = String(p.DENOMINACION || p.stationName || p.name || "").trim();
    const rawLines = Array.isArray(p.lines) ? p.lines : String(p.LINEAS || "").split(/[;,]/);
    const lines = [...new Set(rawLines.map(normalizeLineCode).filter(Boolean))];
    const coords = feature.geometry?.coordinates;
    if (!name || !Array.isArray(coords) || coords.length < 2) continue;

    // OBJECTID no identifica de forma única una estación: en el GeoJSON
    // recibido se reutiliza entre Metro y Metro Ligero (por ejemplo, el ID 32
    // aparece tanto en Barrio del Pilar como en Puerta de Boadilla). La clave
    // correcta es el nombre normalizado, ya que el archivo actualizado no
    // contiene estaciones duplicadas.
    const key = `name:${name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase()}`;
    const old = byKey.get(key);
    if (old) {
      old.properties._mapLines = [...new Set([...old.properties._mapLines, ...lines])];
      continue;
    }
    byKey.set(key, {
      ...feature,
      properties: { ...p, stationName: name, _stationKey: key, _mapLines: lines }
    });
  }
  return { type: "FeatureCollection", features: [...byKey.values()] };
}

// Prismas cuadrados orientados al norte verdadero. La huella varía
// entre 120 y 300 m según el número de líneas; la altura sigue reducida a la mitad.

export function buildStationCubeFeatures(stations) {
  return {
    type: "FeatureCollection",
    features: (stations?.features || []).map((feature, index) => {
      const [lon, lat] = feature.geometry.coordinates;
      const p = feature.properties || {};

      const count = Math.max(
        1,
        Math.min(4, (p._mapLines || []).length || 1)
      );

      // Dimensiones cuadradas según el número de líneas.
      const sideByLineCount = {
        1: 60,
        2: 120,
        3: 180,
        4: 240
      };

      const side = sideByLineCount[count];

      const dx =
        side / (111320 * Math.cos(lat * Math.PI / 180));

      const dy = side / 110540;

      const ring = [
        [lon - dx / 2, lat - dy / 2],
        [lon + dx / 2, lat - dy / 2],
        [lon + dx / 2, lat + dy / 2],
        [lon - dx / 2, lat + dy / 2],
        [lon - dx / 2, lat - dy / 2]
      ];

      return {
        type: "Feature",
        id: `station-prism-${index}`,
        properties: {
          ...p,

          // Altura reducida otro 50 % respecto a la versión actual.
          _cubeHeightMeters: (18 + count * 3) / 4,

          _cubeLengthMeters: side,
          _cubeWidthMeters: side
        },
        geometry: {
          type: "Polygon",
          coordinates: [ring]
        }
      };
    })
  };
}

function lineBuffer(coords, widthMeters = 7) {
  const rings = [];
  for (let i=1;i<coords.length;i++) {
    const a=coords[i-1], b=coords[i];
    const lat=(a[1]+b[1])/2, scaleX=111320*Math.cos(lat*Math.PI/180), scaleY=110540;
    const dx=(b[0]-a[0])*scaleX, dy=(b[1]-a[1])*scaleY;
    const len=Math.hypot(dx,dy)||1, ox=(-dy/len)*(widthMeters/2), oy=(dx/len)*(widthMeters/2);
    const toCoord=(x,y)=>[x/scaleX,y/scaleY];
    const offA=toCoord(a[0]*scaleX+ox,a[1]*scaleY+oy), offB=toCoord(b[0]*scaleX+ox,b[1]*scaleY+oy);
    const offC=toCoord(b[0]*scaleX-ox,b[1]*scaleY-oy), offD=toCoord(a[0]*scaleX-ox,a[1]*scaleY-oy);
    rings.push([offA,offB,offC,offD,offA]);
  }
  return rings;
}

export function buildLineExtrusionFeatures(lines) {
  const features=[];
  for (const [index, feature] of (lines?.features || []).entries()) {
    const g=feature.geometry; const parts=g?.type==="LineString"?[g.coordinates]:g?.type==="MultiLineString"?g.coordinates:[];
    const polygons=[];
    for (const part of parts) for (const ring of lineBuffer(part)) polygons.push([ring]);
    if (polygons.length) features.push({type:"Feature",id:`line-volume-${index}`,properties:{...feature.properties,_lineHeightMeters:5},geometry:{type:"MultiPolygon",coordinates:polygons}});
  }
  return {type:"FeatureCollection",features};
}

export function isLineVisible(visibleLines, line) {
  return visibleLines?.[String(line)] !== false;
}


export function applyVisibility(map, datasets, visibleLines = {}) {
  if (!map) return;

  const visible = Object.entries(visibleLines)
    .filter(([, value]) => value !== false)
    .map(([key]) => key);

  const lineLayerIds = [
    "metro-lineas",
    "metro-lineas-casing",
    "metro-lineas-ramal",
    "metro-lineas-ramal-casing",
    "metro-ligero-lineas",
    "metro-ligero-lineas-casing",
    "metro-lineas-3d"
  ];

  const lightFilter = [
    "in",
    ["get", "_mapLineId"],
    ["literal", LIGHT_LINE_IDS]
  ];

  const ramalFilter = [
    "==",
    ["get", "_mapLineId"],
    "R"
  ];

  const conventionalFilter = [
    "all",
    ["!", lightFilter],
    ["!", ramalFilter]
  ];

  for (const id of lineLayerIds) {
    if (!map.getLayer(id)) continue;

    let classificationFilter = conventionalFilter;

    if (id.includes("ramal")) {
      classificationFilter = ramalFilter;
    } else if (id.includes("ligero")) {
      classificationFilter = lightFilter;
    }

    try {
      map.setFilter(id, [
        "all",
        classificationFilter,
        [
          "in",
          ["get", "_mapLineId"],
          ["literal", visible]
        ]
      ]);
    } catch (error) {
      console.warn("Error aplicando visibilidad:", id, error);
    }
  }

  // Visibilidad de trenes
// Esta capa controla únicamente la visibilidad de los iconos.
if (map.getLayer("metro-trenes")) {
  try {
    map.setFilter("metro-trenes", [
      "in",
      ["get", "line"],
      ["literal", visible]
    ]);
  } catch (error) {
    console.warn("Error aplicando visibilidad de trenes:", error);
  }
}

// IMPORTANTE:
// No modificar aquí el filtro de metro-tren-seleccionado.
// Su filtro debe depender exclusivamente del tren seleccionado.

  // Visibilidad de estaciones
  for (const id of ["metro-estaciones", "metro-estaciones-3d"]) {
    if (!map.getLayer(id)) continue;

    const stations = (datasets?.metroStations?.features || [])
      .filter(feature =>
        (feature.properties?._mapLines || [])
          .some(line => visible.includes(line))
      );

    const keys = stations.map(
      feature => feature.properties?._stationKey
    );

    try {
      map.setFilter(id, [
        "in",
        ["get", "_stationKey"],
        ["literal", keys]
      ]);
    } catch (error) {
      console.warn("Error aplicando visibilidad de estaciones:", id, error);
    }
  }
}

