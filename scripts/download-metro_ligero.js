
import fs from "node:fs/promises";

const BASE =
  "https://services5.arcgis.com/UxADft6QPcvFyDU1/arcgis/rest/services/Red_MetroLigero/FeatureServer";

const layers = [
  { id: 0, name: "metro-ligero-estaciones" },
  { id: 4, name: "metro-ligero-tramos" }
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

  throw new Error(`Geometría no soportada: ${geometryType}`);
}

async function downloadLayer(layer) {
  const url = new URL(`${BASE}/${layer.id}/query`);

  const params = {
    where: "1=1",
    outFields: "*",
    returnGeometry: "true",
    outSR: "4326",
    f: "json",
    resultRecordCount: "2000"
  };

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  console.log(`\nDescargando ${layer.name}...`);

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
      "El servicio ha superado el límite de registros. " +
      "Necesitamos descargar la capa por partes."
    );
  }

  const features = (data.features || [])
    .map(feature => ({
      type: "Feature",
      id: feature.attributes.OBJECTID,
      properties: feature.attributes,
      geometry: convertGeometry(
        feature.geometry,
        data.geometryType
      )
    }))
    .filter(feature => feature.geometry);

  const collection = {
    type: "FeatureCollection",
    features
  };

  await fs.mkdir("data", { recursive: true });

  const output = `data/${layer.name}.geojson`;

  await fs.writeFile(
    output,
    JSON.stringify(collection, null, 2),
    "utf8"
  );

  console.log(`Archivo creado: ${output}`);
  console.log(`Elementos descargados: ${features.length}`);

  if (features.length) {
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

console.log("\nDescarga de Metro Ligero finalizada.");
