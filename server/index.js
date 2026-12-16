import "dotenv/config";
import express from "express";
import cors from "cors";
import pg from "pg";

const { Pool } = pg;
const app = express();
const PORT = Number(process.env.PORT || 3001);

const pool = new Pool(
  process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL }
    : {
        host: process.env.PGHOST || "localhost",
        port: Number(process.env.PGPORT || 5432),
        database: process.env.PGDATABASE || "metro_madrid",
        user: process.env.PGUSER || "postgres",
        password: process.env.PGPASSWORD,
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 5000
      }
);

const allowedOrigins = (process.env.CORS_ORIGIN || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    // Permite herramientas locales sin Origin y los dominios indicados en producción.
    if (!origin || allowedOrigins.length === 0 ||
        allowedOrigins.includes(origin) ||
        origin.startsWith("http://localhost:") ||
        origin.startsWith("http://127.0.0.1:")) {
      return callback(null, true);
    }
    return callback(new Error("Origen no autorizado por CORS."));
  }
}));
app.use(express.json());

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

app.get("/api/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", database: "metro_madrid", postgis: "connected" });
  } catch (error) {
    res.status(503).json({ status: "error", message: "No se pudo conectar con PostgreSQL.", detail: error.message });
  }
});

app.get("/api/estaciones", async (_req, res, next) => {
  try { res.json(await getStations()); } catch (error) { next(error); }
});
app.get("/api/lineas", async (_req, res, next) => {
  try { res.json(await getLines()); } catch (error) { next(error); }
});
app.get("/api/recorridos", async (_req, res, next) => {
  try { res.json(await getRoutes()); } catch (error) { next(error); }
});
app.get("/api/tramos", async (_req, res, next) => {
  try { res.json(await getSegments()); } catch (error) { next(error); }
});

app.get("/api/network", async (_req, res, next) => {
  try {
    const [stations, lines, routes, segments] = await Promise.all([
      getStations(), getLines(), getRoutes(), getSegments()
    ]);
    res.json({ available: true, stations, lines, routes, segments });
  } catch (error) { next(error); }
});

app.get("/api/estimated-trains", (_req, res) => {
  res.status(503).json({
    available: false,
    message: "Todavía no hay una fuente de predicciones conectada."
  });
});

app.use((error, _req, res, _next) => {
  console.error("Error en la API de Metro Madrid:", error);
  res.status(500).json({ error: "Error consultando la base de datos PostGIS.", detail: error.message });
});

const server = app.listen(PORT, () => {
  console.log(`Metro Madrid 4D API escuchando en el puerto ${PORT}`);
});

async function shutdown() {
  server.close();
  await pool.end();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
