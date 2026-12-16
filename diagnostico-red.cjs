

const fs = require("fs");
const path = require("path");

const carpeta = path.join(__dirname, "public", "data");

for (const nombre of ["metro-estaciones.geojson", "metro-lineas.geojson"]) {
  const geojson = JSON.parse(
    fs.readFileSync(path.join(carpeta, nombre), "utf8")
  );

  console.log("\n========== " + nombre + " ==========");
  console.log("Total de elementos:", geojson.features.length);

  const campos = new Set();

  geojson.features.forEach(f => {
    Object.keys(f.properties || {}).forEach(k => campos.add(k));
  });

  console.log("CAMPOS:", [...campos]);

  if (nombre === "metro-estaciones.geojson") {
    console.log("ESTACIONES (primeras 15):");

    geojson.features.slice(0, 15).forEach(f => {
      console.log(JSON.stringify({
        geometry: f.geometry?.type,
        coordenadas: f.geometry?.coordinates,
        properties: f.properties
      }));
    });
  } else {
    console.log("LÍNEAS:");

    geojson.features.forEach(f => {
      console.log(JSON.stringify({
        geometry: f.geometry?.type,
        properties: f.properties
      }));
    });
  }
}
