
const fs = require("fs");
const path = require("path");

const carpeta = path.join(__dirname, "data");

const archivos = [
  "metro-recorridos.geojson",
  "metro-ligero-recorridos.geojson"
];

function distanciaPuntoSegmento(p, a, b) {
  const lat = p[1] * Math.PI / 180;
  const escalaX = 111320 * Math.cos(lat);
  const escalaY = 110540;

  const px = p[0] * escalaX;
  const py = p[1] * escalaY;
  const ax = a[0] * escalaX;
  const ay = a[1] * escalaY;
  const bx = b[0] * escalaX;
  const by = b[1] * escalaY;

  const dx = bx - ax;
  const dy = by - ay;
  const longitud2 = dx * dx + dy * dy;

  const t = longitud2 === 0 ? 0 : Math.max(0, Math.min(1,
    ((px - ax) * dx + (py - ay) * dy) / longitud2
  ));

  const x = ax + t * dx;
  const y = ay + t * dy;

  return {
    distancia: Math.hypot(px - x, py - y),
    fraccion: t
  };
}

function localizarEstacion(coordenada, coords) {
  let mejor = { distancia: Infinity, posicion: 0 };
  let acumulada = 0;

  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];

    const lat = coordenada[1] * Math.PI / 180;
    const dx = (b[0] - a[0]) * 111320 * Math.cos(lat);
    const dy = (b[1] - a[1]) * 110540;
    const longitud = Math.hypot(dx, dy);

    const resultado = distanciaPuntoSegmento(coordenada, a, b);

    if (resultado.distancia < mejor.distancia) {
      mejor = {
        distancia: resultado.distancia,
        posicion: acumulada + resultado.fraccion * longitud
      };
    }

    acumulada += longitud;
  }

  return mejor;
}

for (const archivo of archivos) {
  const datos = JSON.parse(
    fs.readFileSync(path.join(carpeta, archivo), "utf8")
  );

  console.log("\n================================");
  console.log(archivo);

  for (const feature of datos.features || []) {
    const p = feature.properties;
    const coords = feature.geometry.coordinates;
    const estaciones = [...(p.stations || [])]
      .sort((a, b) => a.order - b.order);

    const resultados = estaciones.map(estacion => ({
      ...estacion,
      ...localizarEstacion(
        [estacion.longitude, estacion.latitude],
        coords
      )
    }));

    let crecientes = 0;
    let decrecientes = 0;

    for (let i = 1; i < resultados.length; i++) {
      if (resultados[i].posicion > resultados[i - 1].posicion) {
        crecientes++;
      } else if (resultados[i].posicion < resultados[i - 1].posicion) {
        decrecientes++;
      }
    }

    const maxDistancia = Math.max(
      0,
      ...resultados.map(e => e.distancia)
    );

    console.log({
      linea: p.label || p.line,
      sentido: p.direction,
      itinerario: p.itineraryId,
      estaciones: resultados.length,
      distanciaMaximaEstacionRuta_m: Math.round(maxDistancia),
      ordenGeometria: crecientes >= decrecientes
        ? "creciente"
        : "decreciente",
      ordenCoherente: Math.min(crecientes, decrecientes) === 0
    });
  }
}
