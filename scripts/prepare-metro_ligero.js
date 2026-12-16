
import fs from "node:fs/promises";

const tramosPath = "data/metro-ligero-tramos.geojson";
const estacionesPath = "data/metro-ligero-estaciones.geojson";

const tramosData = JSON.parse(await fs.readFile(tramosPath, "utf8"));
const estacionesData = JSON.parse(await fs.readFile(estacionesPath, "utf8"));

// Colores diferenciados para la representación cartográfica.
// Son colores de diseño del mapa, no una declaración de colores oficiales.
const lineStyles = {
  "1": { code: "ML1", name: "Metro Ligero 1", color: "#00A6A6" },
  "2": { code: "ML2", name: "Metro Ligero 2", color: "#E6A23C" },
  "3": { code: "ML3", name: "Metro Ligero 3", color: "#8064A2" }
};

const selectedTramos = tramosData.features.filter(feature => {
  const number = String(feature.properties.NUMEROLINEAUSUARIO);
  return Object.hasOwn(lineStyles, number);
});

// Conservamos los tramos individuales para respetar la geometría
// y el trazado que proporciona el servicio oficial.
const lineFeatures = selectedTramos.map(feature => {
  const number = String(feature.properties.NUMEROLINEAUSUARIO);
  const style = lineStyles[number];

  return {
    ...feature,
    properties: {
      ...feature.properties,
      lineCode: style.code,
      lineName: style.name,
      color: style.color
    }
  };
});

// Relacionamos cada código de estación con su línea o líneas.
const stationLines = new Map();

for (const tramo of selectedTramos) {
  const code = String(tramo.properties.CODIGOESTACION);
  const number = String(tramo.properties.NUMEROLINEAUSUARIO);
  const style = lineStyles[number];

  if (!stationLines.has(code)) {
    stationLines.set(code, []);
  }

  const lines = stationLines.get(code);
  if (!lines.some(line => line.code === style.code)) {
    lines.push({
      code: style.code,
      name: style.name,
      color: style.color
    });
  }
}

// Generamos una única entidad por estación, aunque pertenezca
// a más de una línea, como sucede con Colonia Jardín.
const stationFeatures = estacionesData.features
  .filter(feature =>
    stationLines.has(String(feature.properties.CODIGOESTACION))
  )
  .map(feature => {
    const code = String(feature.properties.CODIGOESTACION);
    const lines = stationLines.get(code);

    return {
      ...feature,
      properties: {
        ...feature.properties,
        stationName: feature.properties.DENOMINACION || "Estación",
        lines: lines.map(line => line.code),
        lineNames: lines.map(line => line.name),
        lineColor: lines[0].color,
        mode: "Metro Ligero"
      }
    };
  });

const lineCollection = {
  type: "FeatureCollection",
  features: lineFeatures
};

const stationCollection = {
  type: "FeatureCollection",
  features: stationFeatures
};

await fs.writeFile(
  "data/metro-ligero-lineas.geojson",
  JSON.stringify(lineCollection, null, 2),
  "utf8"
);

await fs.writeFile(
  "data/metro-ligero-estaciones-preparadas.geojson",
  JSON.stringify(stationCollection, null, 2),
  "utf8"
);

console.log("Preparación de Metro Ligero completada.");
console.log(`Tramos ML1, ML2 y ML3: ${lineFeatures.length}`);
console.log(`Estaciones únicas: ${stationFeatures.length}`);

for (const code of ["ML1", "ML2", "ML3"]) {
  const count = stationFeatures.filter(feature =>
    feature.properties.lines.includes(code)
  ).length;

  console.log(`${code}: ${count} estaciones relacionadas`);
}

console.log(
  "Archivos creados: data/metro-ligero-lineas.geojson y " +
  "data/metro-ligero-estaciones-preparadas.geojson"
);
