
import fs from "node:fs";

const files = [
  "data/metro-estaciones-preparadas.geojson",
  "data/metro-ligero-estaciones-preparadas.geojson"
];

for (const file of files) {
  const geojson = JSON.parse(fs.readFileSync(file, "utf8"));

  console.log(`\n--- ${file} ---`);
  console.log(`Estaciones: ${geojson.features.length}`);

  for (const feature of geojson.features.slice(0, 8)) {
    const properties = feature.properties ?? {};

    const selected = Object.fromEntries(
      Object.entries(properties).filter(([key]) =>
        /CODIGOMUNICIPIO|CODIGOPROVINCIA|MUNICIPIO|DISTRITO|BARRIO|stationName|lines/i.test(key)
      )
    );

    console.log(JSON.stringify(selected));
  }
}
