
import fs from "node:fs/promises";

const tramos = JSON.parse(
  await fs.readFile("data/metro-ligero-tramos.geojson", "utf8")
);

const estaciones = JSON.parse(
  await fs.readFile("data/metro-ligero-estaciones.geojson", "utf8")
);

const lineas = new Map();

for (const tramo of tramos.features) {
  const p = tramo.properties;
  const linea = String(p.NUMEROLINEAUSUARIO);

  if (!lineas.has(linea)) {
    lineas.set(linea, {
      tramos: 0,
      estaciones: new Set()
    });
  }

  const datos = lineas.get(linea);
  datos.tramos++;

  if (p.CODIGOESTACION != null) {
    datos.estaciones.add(String(p.CODIGOESTACION));
  }
}

console.log("\nRESUMEN POR LÍNEA\n");

for (const [linea, datos] of [...lineas.entries()].sort()) {
  console.log(
    `ML${linea}: ${datos.tramos} tramos, ` +
    `${datos.estaciones.size} códigos de estación`
  );
}

console.log("\nCOMPROBACIÓN DE ESTACIONES\n");

for (const linea of ["1", "2", "3"]) {
  const datos = lineas.get(linea);
  if (!datos) continue;

  const codigos = datos.estaciones;
  const encontradas = estaciones.features.filter(
    f => codigos.has(String(f.properties.CODIGOESTACION))
  );

  console.log(
    `ML${linea}: ${encontradas.length} estaciones relacionadas`
  );

  console.log(
    encontradas.map(f => f.properties.DENOMINACION).join(" | ")
  );
}
