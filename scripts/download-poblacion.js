
import fs from "node:fs/promises";

const sources = [
  {
    name: "poblacion-municipios-ine.csv",
    url: "https://www.ine.es/jaxiT3/files/t/csv_bdsc/2881.csv"
  },
  {
    name: "poblacion-barrios-madrid.csv",
    url: "https://datos.madrid.es/dataset/300557-0-poblacion-distrito-barrio/resource/300557-0-poblacion-distrito-barrio-csv/download/300557-0-poblacion-distrito-barrio-csv.csv"
  }
];

await fs.mkdir("data", { recursive: true });

for (const source of sources) {
  console.log(`\nDescargando ${source.name}...`);

  const response = await fetch(source.url);

  if (!response.ok) {
    throw new Error(
      `Error descargando ${source.name}: HTTP ${response.status}`
    );
  }

  const buffer = Buffer.from(await response.arrayBuffer());

  // Guardamos los bytes originales para conservar el CSV.
  const output = `data/${source.name}`;
  await fs.writeFile(output, buffer);

  // Decodificación para mostrar una pequeña muestra.
  let content = new TextDecoder("utf-8").decode(buffer);

  if (content.includes("\uFFFD")) {
    content = new TextDecoder("windows-1252").decode(buffer);
  }

  const lines = content.split(/\r?\n/).filter(Boolean);

  console.log(`Archivo guardado: ${output}`);
  console.log(`Filas aproximadas: ${lines.length}`);
  console.log("Primeras cinco líneas:");

  for (const line of lines.slice(0, 5)) {
    console.log(line);
  }
}

console.log("\nDescarga de fuentes demográficas terminada.");
