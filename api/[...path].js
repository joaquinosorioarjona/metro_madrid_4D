import pg from "pg";

// Pool reutilizable entre invocaciones calientes de Vercel.
// En Neon, Vercel Functions debe utilizar DATABASE_URL con el endpoint pooled (-pooler).
const globalForPostgres = globalThis;
const pool = globalForPostgres.metroMadridPool || new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 1,
  idleTimeoutMillis: 10000,
  connectionTimeoutMillis: 10000,
  keepAlive: true
});
if (!globalForPostgres.metroMadridPool) {
  globalForPostgres.metroMadridPool = pool;
}

function toFeatureCollection(rows, propertiesMapper) {
  return {
    type: "FeatureCollection",
    features: rows.map((row) => ({
      type: "Feature",
      id: row.id,
      geometry: typeof row.geometry === "string" ? JSON.parse(row.geometry) : row.geometry,
      properties: propertiesMapper(row)
    }))
  };
}

async function getStations() {
  const { rows } = await pool.query(`
    SELECT id, objectid, denominacion, lineas, municipality,
           district_population, average_age, rent_person, metro,
           ST_AsGeoJSON(geom)::json AS geometry
    FROM public.estaciones
    ORDER BY id
  `);
  return toFeatureCollection(rows, (r) => ({
    OBJECTID: r.objectid,
    DENOMINACION: r.denominacion,
    LINEAS: r.lineas,
    municipality: r.municipality,
    district_population: r.district_population,
    average_age: r.average_age,
    rent_person: r.rent_person,
    metro: r.metro
  }));
}

async function getLines() {
  const { rows } = await pool.query(`
    SELECT id, line, label, color,
           ST_AsGeoJSON(geom)::json AS geometry
    FROM public.lineas
    ORDER BY id
  `);
  return toFeatureCollection(rows, (r) => ({
    line: r.line,
    label: r.label,
    color: r.color
  }));
}

async function getRoutes() {
  const { rows } = await pool.query(`
    SELECT id, itineraryid, direction, line, label, rawlinecode,
           segmentcount, stationcount, stations, lengthmeters, lengthkm,
           maxconnectiongapmeters, continuityok,
           ST_AsGeoJSON(geom)::json AS geometry
    FROM public.recorridos
    ORDER BY id
  `);

  return toFeatureCollection(rows, (r) => {
    let stations = r.stations;
    // Algunas filas antiguas conservan el array JSON como texto dentro de JSONB.
    for (let depth = 0; depth < 3 && typeof stations === "string"; depth += 1) {
      try {
        stations = JSON.parse(stations);
      } catch {
        throw new Error(`El campo stations del recorrido ${r.id} no contiene JSON válido.`);
      }
    }
    if (!Array.isArray(stations)) stations = [];
    stations = stations.map((station) => {
      if (typeof station !== "string") return station;
      try { return JSON.parse(station); } catch { return null; }
    }).filter(Boolean);

    return {
      itineraryId: r.itineraryid,
      direction: r.direction,
      line: r.line,
      label: r.label,
      rawLineCode: r.rawlinecode,
      segmentCount: r.segmentcount,
      stationCount: r.stationcount,
      stations,
      lengthMeters: r.lengthmeters,
      lengthKm: r.lengthkm,
      maxConnectionGapMeters: r.maxconnectiongapmeters,
      continuityOK: r.continuityok
    };
  });
}

async function getSegments() {
  const { rows } = await pool.query(`
    SELECT
      id, objectid, idtramo, fechaactual, modo, codigoitinerario,
      codigogestionlinea, numerolineausuario, sentido, tipoitinerario,
      codigoestacion, codigoposte, codigoanden, numeroorden,
      identificadortipoparada, tipoparada, denominacion,
      codigoprovincia, codigomunicipio, municipio, coronatarifaria,
      direccion, fechaalta, fechainicio, fechafin,
      longitudtramoanterior, velocidadtramoanterior, modolinea,
      modointercambiador, codigointercambiador, codprov_linea,
      codmun_linea, idftramo, codigoobservacion, codigosublinea,
      denominacion_sae, idflinea, shape__length,
      ST_AsGeoJSON(geom)::json AS geometry
    FROM public.tramos
    ORDER BY id
  `);

  return toFeatureCollection(rows, (r) => ({
    OBJECTID: r.objectid,
    IDTRAMO: r.idtramo,
    FECHAACTUAL: r.fechaactual,
    MODO: r.modo,
    CODIGOITINERARIO: r.codigoitinerario,
    CODIGOGESTIONLINEA: r.codigogestionlinea,
    NUMEROLINEAUSUARIO: r.numerolineausuario,
    SENTIDO: r.sentido,
    TIPOITINERARIO: r.tipoitinerario,
    CODIGOESTACION: r.codigoestacion,
    CODIGOPOSTE: r.codigoposte,
    CODIGOANDEN: r.codigoanden,
    NUMEROORDEN: r.numeroorden,
    IDENTIFICADORTIPOPARADA: r.identificadortipoparada,
    TIPOPARADA: r.tipoparada,
    DENOMINACION: r.denominacion,
    CODIGOPROVINCIA: r.codigoprovincia,
    CODIGOMUNICIPIO: r.codigomunicipio,
    MUNICIPIO: r.municipio,
    CORONATARIFARIA: r.coronatarifaria,
    DIRECCION: r.direccion,
    FECHAALTA: r.fechaalta,
    FECHAINICIO: r.fechainicio,
    FECHAFIN: r.fechafin,
    LONGITUDTRAMOANTERIOR: r.longitudtramoanterior,
    VELOCIDADTRAMOANTERIOR: r.velocidadtramoanterior,
    MODOLINEA: r.modolinea,
    MODOINTERCAMBIADOR: r.modointercambiador,
    CODIGOINTERCAMBIADOR: r.codigointercambiador,
    CODPROV_LINEA: r.codprov_linea,
    CODMUN_LINEA: r.codmun_linea,
    IDFTRAMO: r.idftramo,
    CODIGOOBSERVACION: r.codigoobservacion,
    CODIGOSUBLINEA: r.codigosublinea,
    DENOMINACION_SAE: r.denominacion_sae,
    IDFLINEA: r.idflinea,
    Shape__Length: r.shape__length
  }));
}


export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Método no permitido." });
  }

  const pathname = new URL(req.url, `https://${req.headers.host || "localhost"}`).pathname;
  try {
    if (!process.env.DATABASE_URL) {
      return res.status(500).json({ error: "Falta configurar DATABASE_URL en Vercel." });
    }

    if (pathname === "/api/health") {
      await pool.query("SELECT 1");
      return res.status(200).json({ status: "ok", database: "metro_madrid", postgis: "connected" });
    }
    if (pathname === "/api/estaciones") return res.status(200).json(await getStations());
    if (pathname === "/api/lineas") return res.status(200).json(await getLines());
    if (pathname === "/api/recorridos") return res.status(200).json(await getRoutes());
    if (pathname === "/api/tramos") return res.status(200).json(await getSegments());
    if (pathname === "/api/network") {
      const [stations, lines, routes, segments] = await Promise.all([
        getStations(), getLines(), getRoutes(), getSegments()
      ]);
      return res.status(200).json({ available: true, stations, lines, routes, segments });
    }
    if (pathname === "/api/estimated-trains") {
      return res.status(503).json({
        available: false,
        message: "Todavía no hay una fuente de predicciones conectada."
      });
    }
    return res.status(404).json({ error: "Ruta API no encontrada." });
  } catch (error) {
    console.error("Error en la API de Metro Madrid:", error);
    return res.status(500).json({
      error: "Error consultando la base de datos PostGIS.",
      detail: process.env.NODE_ENV === "production" ? undefined : error.message
    });
  }
}
