
const fs = require("fs");
const path = require("path");

const carpeta = path.join(__dirname, "data");

const archivos = [
  "metro-recorridos.geojson",
  "metro-ligero-recorridos.geojson",
  "metro-estaciones-preparadas.geojson",
  "metro-ligero-estaciones-preparadas.geojson"
];

for (const nombre of archivos) {
  const ruta = path.join(carpeta, nombre);
  const geojson = JSON.parse(fs.readFileSync(ruta, "utf8"));

  console.log("\n================================");
  console.log(nombre);
  console.log("Total de elementos:", geojson.features?.length);

  const campos = new Set();

  for (const feature of geojson.features || []) {
    Object.keys(feature.properties || {}).forEach(campo => {
      campos.add(campo);
    });
  }

  console.log("Campos:", [...campos]);

  console.log("MUESTRA:");

  for (const feature of (geojson.features || []).slice(0, 5)) {
    console.log(JSON.stringify({
      tipo: feature.geometry?.type,
      numeroCoordenadas:
        feature.geometry?.coordinates?.length,
      properties: feature.properties
    }));
  }
}
