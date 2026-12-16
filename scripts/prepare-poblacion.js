
import fs from "node:fs/promises";

const municipalityCsv = "data/poblacion-municipios-ine.csv";
const neighborhoodCsv = "data/poblacion-barrios-madrid.csv";

function readCsv(text) {
  return text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter(Boolean)
    .map(line => line.split(";").map(value => value.trim()));
}

function parseSpanishNumber(value) {
  if (!value) return null;
  const number = Number(value.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(number) ? number : null;
}

function readYear(value) {
  const match = String(value).match(/\d{4}/);
  return match ? Number(match[0]) : null;
}

function normalizeCode(value, length = 2) {
  return String(value ?? "").trim().replace(/\D/g, "").padStart(length, "0");
}

// 1. Cargar población municipal del INE.
const municipalityText = await fs.readFile(municipalityCsv, "utf8");
const municipalityRows = readCsv(municipalityText).slice(1);
const municipalities = new Map();

for (const row of municipalityRows) {
  const [municipalityField, sex, yearText, populationText] = row;

  if (sex !== "Total") continue;

  const match = municipalityField.match(/^(\d{5})\s+(.+)$/);
  if (!match) continue;

  const [, code, name] = match;
  const year = readYear(yearText);
  const population = parseSpanishNumber(populationText);

  if (!year || population === null) continue;

  const previous = municipalities.get(code);

  if (!previous || year > previous.year) {
    municipalities.set(code, { name, population, year });
  }
}

// 2. Cargar población por barrio de Madrid.
const neighborhoodText = await fs.readFile(neighborhoodCsv, "utf8");
const neighborhoodRows = readCsv(neighborhoodText);
const neighborhoodHeaders = neighborhoodRows[0];

const column = name => neighborhoodHeaders.indexOf(name);

const neighborhoods = new Map();

for (const row of neighborhoodRows.slice(1)) {
  const municipalityCode = normalizeCode(row[column("cod_municipio")], 5);
  if (municipalityCode !== "28079") continue;

  const districtCode = normalizeCode(row[column("cod_distrito")]);
  const neighborhoodCode = normalizeCode(row[column("cod_barrio")]);
  const year = readYear(row[column("fecha")]);
  const population = parseSpanishNumber(row[column("num_personas")]);
  const name = row[column("barrio")]?.trim();

  if (!year || population === null || !name) continue;

  const key = `${districtCode}-${neighborhoodCode}`;
  const previous = neighborhoods.get(key);

  if (!previous || year > previous.year) {
    neighborhoods.set(key, { name, population, year });
  }
}

// 3. Enriquecer las estaciones conservando sus datos originales.
async function enrichStations(file) {
  const geojson = JSON.parse(await fs.readFile(file, "utf8"));

  let municipalityMatches = 0;
  let neighborhoodMatches = 0;

  for (const feature of geojson.features) {
    const properties = feature.properties ?? {};

    const province = normalizeCode(properties.CODIGOPROVINCIA);
    const municipality = normalizeCode(properties.CODIGOMUNICIPIO, 3);
    const municipalityCode = `${province}${municipality}`;

    const municipalityData = municipalities.get(municipalityCode);

    if (municipalityData) {
      properties.municipality = municipalityData.name;
      properties.municipalityPopulation = municipalityData.population;
      properties.municipalityPopulationYear = municipalityData.year;
      municipalityMatches++;
    } else {
      properties.municipality = null;
      properties.municipalityPopulation = null;
      properties.municipalityPopulationYear = null;
    }

    // Los datos de barrios disponibles corresponden solo a Madrid capital.
    let neighborhoodData = null;

    if (
      municipalityCode === "28079" &&
      properties.DISTRITO != null &&
      properties.BARRIO != null
    ) {
      const districtCode = normalizeCode(properties.DISTRITO);
      const neighborhoodCode = normalizeCode(
        Number.parseInt(properties.BARRIO, 10)
      );

      neighborhoodData = neighborhoods.get(
        `${districtCode}-${neighborhoodCode}`
      );
    }

    if (neighborhoodData) {
      properties.neighborhood = neighborhoodData.name;
      properties.neighborhoodPopulation = neighborhoodData.population;
      properties.neighborhoodPopulationYear = neighborhoodData.year;
      neighborhoodMatches++;
    } else {
      properties.neighborhood = null;
      properties.neighborhoodPopulation = null;
      properties.neighborhoodPopulationYear = null;
    }

    feature.properties = properties;
  }

  await fs.writeFile(file, JSON.stringify(geojson));

  console.log(`\n${file}`);
  console.log(`Estaciones: ${geojson.features.length}`);
  console.log(`Con municipio y población: ${municipalityMatches}`);
  console.log(`Con barrio y población: ${neighborhoodMatches}`);
}

console.log(`Municipios con datos: ${municipalities.size}`);
console.log(`Barrios de Madrid con datos: ${neighborhoods.size}`);

await enrichStations("data/metro-estaciones-preparadas.geojson");
await enrichStations("data/metro-ligero-estaciones-preparadas.geojson");

console.log("\nEnriquecimiento demográfico terminado.");
