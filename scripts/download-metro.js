
import fs from "node:fs/promises";
import path from "node:path";

const BASE =
  "https://services5.arcgis.com/UxADft6QPcvFyDU1/arcgis/rest/services/M4_Red/FeatureServer";

const layers = [
  {
    id: 0,
    name: "metro-estaciones",
    geometryType: "esriGeometryPoint"
  },
  {
    id: 4,
    name: "metro-tramos",
    geometryType: "esriGeometryPolyline"
  }
];

function convertGeometry(geometry, geometryType) {
  if (!geometry) return null;

  if (geometryType === "esriGeometryPoint") {
    return {
      type: "Point",
      coordinates: [geometry.x, geometry.y]
    };
  }

  if (geometryType === "esriGeometryPolyline") {
    return {
      type: geometry.paths.length === 1
        ? "LineString"
        : "MultiLineString",
      coordinates: geometry.paths.length === 1
        ? geometry.paths[0]
        : geometry.paths
    };
  }

  return null;
}

async function downloadLayer(layer) {
  const url = new URL(`${BASE}/${layer.id}/query`);

  const params = {
    where: "1=1",
    outFields: "*",
    returnGeometry: "true",
    outSR: "4326",
    f: "json",
    resultRecordCount: "1000"
  };

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  console.log(`Descargando ${layer.name}...`);

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Error HTTP ${response.status}`);
  }

  const data = await response.json();

  if (data.error) {
    throw new Error(JSON.stringify(data.error));
  }

  if (data.exceededTransferLimit) {
    throw new Error(
      `${layer.name}: se superó el límite de registros.`
    );
  }

  const features = (data.features || [])
    .map(feature => ({
      type: "Feature",
      id: feature.attributes.OBJECTID,
      properties: feature.attributes,
      geometry: convertGeometry(
        feature.geometry,
        layer.geometryType
      )
    }))
    .filter(feature => feature.geometry !== null);

  const collection = {
    type: "FeatureCollection",
    features
  };

  await fs.mkdir("data", { recursive: true });

  const output = path.join("data", `${layer.name}.geojson`);

  await fs.writeFile(
    output,
    JSON.stringify(collection, null, 2),
    "utf8"
  );

  console.log(`Archivo creado: ${output}`);
  console.log(`Elementos descargados: ${features.length}`);

  if (features.length > 0) {
    console.log(
      "Campos disponibles:",
      Object.keys(features[0].properties).join(", ")
    );

    console.log(
      "Ejemplo de atributos:",
      features[0].properties
    );
  }
}

for (const layer of layers) {
  await downloadLayer(layer);
}

console.log("Descarga de las capas finalizada.");
