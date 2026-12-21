
import { useEffect, useState } from "react";
import { SpeedInsights } from '@vercel/speed-insights/react';
import MapView from "./components/MapView.jsx";

import {
  generateNetworkDepartures,
  validateScheduleData,
} from "./utils/trainScheduleEngine";

// ============================================================
// IDENTIFICACIÓN CARTOGRÁFICA DE LAS LÍNEAS
// ============================================================


const metroLines = [
  { id: "1", label: "L1", color: "#30a3dc" },
  { id: "2", label: "L2", color: "#cd031f" },
  { id: "3", label: "L3", color: "#ffe114" },
  { id: "4", label: "L4", color: "#944248" },
  { id: "5", label: "L5", color: "#96bf0d" },
  { id: "6", label: "L6", color: "#9fa4a6" },
  { id: "7", label: "L7", color: "#faa64a" },
  { id: "8", label: "L8", color: "#f27ca2" },
  { id: "9", label: "L9", color: "#a3228d" },
  { id: "10", label: "L10", color: "#084594" },
  { id: "11", label: "L11", color: "#008b43" },
  { id: "12", label: "L12", color: "#a49a00" },
  {
    id: "R",
    label: "Ramal",
    color: "#ffffff",
    borderColor: "#084594"
  }
];

const lightLines = [
  {
    id: "ML1",
    label: "ML1",
    color: "#ffffff",
    borderColor: "#30a3dc"
  },
  {
    id: "ML2",
    label: "ML2",
    color: "#ffffff",
    borderColor: "#a3228d"
  },
  {
    id: "ML3",
    label: "ML3",
    color: "#ffffff",
    borderColor: "#cd031f"
  }
];


const allLines = [...metroLines, ...lightLines];

const initialVisibility = Object.fromEntries(
  allLines.map(line => [line.id, true])
);

// ============================================================
// FORMATO DE HORA
// ============================================================

function formatSimulationTime(seconds) {
  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600) % 24;
  const minutes = Math.floor((totalSeconds % 3600) / 60);

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function formatSimulationDate(date) {
  return new Intl.DateTimeFormat("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(date);
}

// ============================================================
// CONTROL INDIVIDUAL DE LÍNEAS
// ============================================================

function LineToggle({ line, checked, onChange, dashed = false }) {
  return (
    <label className="legend-line-toggle">
      <input
        type="checkbox"
        checked={checked}
        onChange={() => onChange(line.id)}
        aria-label={`Mostrar u ocultar ${line.label}`}
      />

      <span
        className="line-swatch"
        style={{
          "--line-color": line.color,
          "--line-border-color": line.borderColor || line.color,
          "--line-style": dashed ? "dashed" : "solid"
        }}
      />

      <span>{line.label}</span>
    </label>
  );
}


// ============================================================
// COMPONENTE PRINCIPAL
// ============================================================

export default function App() {
  const [legendOpen, setLegendOpen] = useState(true);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [view3D, setView3D] = useState(true);
  const [isTimePanelCollapsed, setIsTimePanelCollapsed] = useState(false);

  const [visibleLines, setVisibleLines] = useState(initialVisibility);

  // ----------------------------------------------------------
  // ESTADO DE LA SIMULACIÓN TEMPORAL
  // ----------------------------------------------------------

// ----------------------------------------------------------
// RELOJ VIRTUAL: FECHA Y HORA REALES AL INICIAR
// ----------------------------------------------------------

const [initialSimulationTimestamp] = useState(() => Date.now());

const [simulationTimestamp, setSimulationTimestamp] = useState(
  initialSimulationTimestamp
);

const [isPlaying, setIsPlaying] = useState(false);

// Multiplicadores de velocidad: tiempo simulado / tiempo real.
const [simulationSpeed, setSimulationSpeed] = useState(1);

// ----------------------------------------------------------
// FECHA Y HORA DERIVADAS DEL RELOJ VIRTUAL
// ----------------------------------------------------------

const simulationDate = new Date(simulationTimestamp);

const simulationTime =
  simulationDate.getHours() * 3600 +
  simulationDate.getMinutes() * 60 +
  simulationDate.getSeconds();

// El día de servicio comienza a las 06:05.
// Entre las 00:00 y las 06:04 seguimos utilizando
// los horarios correspondientes al día de servicio anterior.

const serviceDate = new Date(simulationDate);

if (simulationTime < (6 * 3600 + 5 * 60)) {
  serviceDate.setDate(serviceDate.getDate() - 1);
}

// Clave estable para detectar cambios de día de servicio.
const serviceDateKey = [
  serviceDate.getFullYear(),
  String(serviceDate.getMonth() + 1).padStart(2, "0"),
  String(serviceDate.getDate()).padStart(2, "0")
].join("-");

  // ----------------------------------------------------------
  // MOTOR DE HORARIOS
  // ----------------------------------------------------------

  const [scheduleData, setScheduleData] = useState(null);

  const [trainDepartures, setTrainDepartures] = useState({});

  const [scheduleStatus, setScheduleStatus] = useState("loading");
  const [stationSearchHost, setStationSearchHost] = useState(null);

  const [scheduleWarnings, setScheduleWarnings] = useState([]);

  const [scheduleError, setScheduleError] = useState("");

  /*
   * Fecha de inicio de la jornada de servicio.
   *
   * Se conserva durante toda la sesión.
   * El motor utiliza esta fecha para determinar el tipo
   * de día y no lo modifica al cruzar la medianoche.
   */

  // ----------------------------------------------------------
  // CARGA Y VALIDACIÓN DEL JSON DE HORARIOS
  // ----------------------------------------------------------

  useEffect(() => {
    let cancelled = false;

    async function loadSchedules() {
      try {
        setScheduleStatus("loading");
        setScheduleError("");
        setScheduleWarnings([]);

        const response = await fetch(
  `${import.meta.env.BASE_URL}data/metro-intervalos.json`
);

        if (!response.ok) {
          throw new Error(
            `No se pudieron cargar los horarios. HTTP ${response.status}.`
          );
        }

        const data = await response.json();

        const validation = validateScheduleData(data);

        if (!validation.valid) {
          const details = validation.errors.slice(0, 10).join("\n");

          throw new Error(
            `El archivo de horarios contiene errores:\n${details}`
          );
        }

        if (cancelled) return;

        setScheduleData(data);
        setScheduleWarnings(validation.warnings || []);
        setScheduleStatus("ready");

        console.info(
          `Horarios cargados correctamente: ${validation.serviceCount} servicios.`
        );

        if (validation.warnings?.length) {
          console.warn(
            "Advertencias en los datos de horarios:",
            validation.warnings
          );
        }
      } catch (error) {
        if (cancelled) return;

        console.error("Error cargando los horarios:", error);

        setScheduleData(null);
        setTrainDepartures({});
        setScheduleStatus("error");
        setScheduleError(error.message);
      }
    }

    loadSchedules();

    return () => {
      cancelled = true;
    };
  }, []);

 
  // ----------------------------------------------------------
  // GENERACIÓN DE SALIDAS PARA TODA LA RED
  // ----------------------------------------------------------

  useEffect(() => {
    if (!scheduleData || scheduleStatus !== "ready") {
      return;
    }

    try {
      const services = Object.keys(scheduleData.services);

      // Reconstruimos la fecha local del día de servicio.
      const [year, month, day] = serviceDateKey
        .split("-")
        .map(Number);

      const currentServiceDate = new Date(year, month - 1, day);

      const departures = generateNetworkDepartures({
        data: scheduleData,
        services,
        date: currentServiceDate,
        from: "06:05",
        to: "01:30",
        strategy: "midpoint",
      });

      setTrainDepartures(departures);

      const totalDepartures = Object.values(departures).reduce(
        (total, service) =>
          total + service.departures.length,
        0
      );

      console.info("Motor de horarios iniciado.", {
        services: services.length,
        departures: totalDepartures,
        serviceDate: currentServiceDate.toLocaleDateString("es-ES"),
        dayType: Object.values(departures)[0]?.dayType || null,
      });

    } catch (error) {
      console.error("Error generando las salidas:", error);

      setTrainDepartures({});
      setScheduleStatus("error");
      setScheduleError(error.message);
    }

  }, [scheduleData, scheduleStatus, serviceDateKey]);


 
  // ----------------------------------------------------------
  // RELOJ VIRTUAL
  // ----------------------------------------------------------

  useEffect(() => {
    if (!isPlaying) return;

    let previousTick = Date.now();

    const interval = window.setInterval(() => {
      const now = Date.now();

      // Tiempo real transcurrido desde el último ciclo.
      const elapsed = now - previousTick;

      previousTick = now;

      // Avance del reloj virtual según el multiplicador.
      setSimulationTimestamp(current =>
        current + elapsed * simulationSpeed
      );

    }, 100);

    return () => window.clearInterval(interval);

  }, [isPlaying, simulationSpeed]);


  // ----------------------------------------------------------
  // VISIBILIDAD DE LAS LÍNEAS
  // ----------------------------------------------------------

  function toggleLine(lineId) {
    setVisibleLines(current => ({
      ...current,
      [lineId]: !current[lineId]
    }));
  }

  function setGroupVisibility(lines, visible) {
    setVisibleLines(current => {
      const next = { ...current };

      lines.forEach(line => {
        next[line.id] = visible;
      });

      return next;
    });
  }

  function renderLineGroup(lines, dashed = false) {
    return (
      <div className="legend-line-list">
        {lines.map(line => (
          <LineToggle
            key={line.id}
            line={line}
            checked={Boolean(visibleLines[line.id])}
            onChange={toggleLine}
            dashed={dashed || String(line.id).startsWith("ML")}
          />
        ))}
      </div>
    );
  }

  // ----------------------------------------------------------
  // INTERFAZ
  // ----------------------------------------------------------

  return (
    <main className="app-shell">

      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">M</div>

          <div>
            <h1>
              METRO MADRID <span>4D</span>
            </h1>

            <p>
              Explora la red metropolitana de metro en tiempo real
            </p>
          </div>
        </div>

        <div className="header-actions">
          <span className="live-status">
            <i /> MAPA INTERACTIVO
          </span>

          <div ref={setStationSearchHost} className="station-search-slot" />

          <button onClick={() => setView3D(value => !value)}>
            {view3D ? "Vista 3D" : "Vista 2D"}
          </button>

          <button
            className="source-button"
            onClick={() => setSourcesOpen(true)}
          >
            Fuentes y créditos
          </button>
        </div>
      </header>

      <section className="map-stage">

        <MapView
          stationSearchHost={stationSearchHost}
          view3D={view3D}
          visibleLines={visibleLines}
          simulationTime={simulationTime}
          isPlaying={isPlaying}
          simulationSpeed={simulationSpeed}
          trainDepartures={trainDepartures}
          scheduleStatus={scheduleStatus}
        />

        <aside className={`legend-panel ${legendOpen ? "" : "collapsed"}`}>
          <button
            className="legend-heading"
            onClick={() => setLegendOpen(open => !open)}
            aria-expanded={legendOpen}
          >
            <span>CAPAS Y LEYENDA</span>
            <span>{legendOpen ? "−" : "+"}</span>
          </button>

          {legendOpen && (
            <div className="legend-content">

              <div className="legend-group-heading">
                <p className="legend-section">RED DE METRO</p>
                <div>
                  <button
                    type="button"
                    onClick={() => setGroupVisibility(allLines, true)}
                  >
                    Todas
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroupVisibility(allLines, false)}
                  >
                    Ninguna
                  </button>
                </div>
              </div>

              {renderLineGroup(allLines)}

              <div className="legend-symbols">

                <div className="legend-item">
                  <span className="legend-dot station-dot" />
                  Estación (vista 2D / prisma 3D)
                </div>

                <div className="legend-item">
                  <span className="legend-dot train-dot" />
                  Tren simulado
                </div>

              </div>

<p className="legend-foot">
  Instrucciones: Seleccionar un tren para que el mapa siga automáticamente su recorrido.<br />
  Acercar el mapa para visualizar edificios y estaciones en tres dimensiones.<br />
  Utilizar el selector 2D / 3D para cambiar la perspectiva.<br />
  Hacer clic sobre un elemento (tren, línea o estación) para consultar información específica.
</p>

            </div>
          )}
        </aside>

        {/* --------------------------------------------------
            PANEL TEMPORAL
            -------------------------------------------------- */}


        
<section className={`time-panel ${isTimePanelCollapsed ? "collapsed" : ""}`}>

  <div className="time-panel-header">

    {!isTimePanelCollapsed && (
      <div>
        <span className="time-eyebrow">
          SIMULACIÓN TEMPORAL
        </span>

        <div className="simulation-clock">
          <div className="time-panel-date">
            {formatSimulationDate(simulationDate)}
          </div>

          <strong>
            {formatSimulationTime(simulationTime)}
          </strong>
        </div>

        <span className={`simulation-status ${isPlaying ? "playing" : ""}`}>
          {isPlaying ? "EN REPRODUCCIÓN" : "EN PAUSA"}
        </span>
      </div>
    )}

    <button
      className="time-panel-toggle"
      onClick={() => setIsTimePanelCollapsed(value => !value)}
      aria-label={
        isTimePanelCollapsed
          ? "Ampliar panel temporal"
          : "Minimizar panel temporal"
      }
      title={
        isTimePanelCollapsed
          ? "Mostrar panel temporal"
          : "Minimizar panel temporal"
      }
    >
      {isTimePanelCollapsed ? "◷" : "−"}
    </button>

  </div>

  {!isTimePanelCollapsed && (
    <>
      <div className="time-controls">

        <button
          className="play-button"
          onClick={() => setIsPlaying(value => !value)}
          aria-label={isPlaying ? "Pausar simulación" : "Reproducir simulación"}
        >
          {isPlaying ? "Ⅱ" : "▶"}
        </button>

        <button
          className="reset-time-button"
          onClick={() => {
            setIsPlaying(false);
            setSimulationTimestamp(initialSimulationTimestamp);
          }}
          aria-label="Volver al inicio de la simulación"
          title="Reiniciar fecha y hora iniciales"
        >
          ↺
        </button>

        <div className="time-slider-container">
          <input
            className="time-slider"
            type="range"
            min="0"
            max="86400"
            step="60"
            value={simulationTime}
            onChange={event => {
              const selectedSeconds = Number(event.target.value);

              const selectedDate = new Date(simulationTimestamp);

              selectedDate.setHours(0, 0, 0, 0);

              selectedDate.setTime(
                selectedDate.getTime() + selectedSeconds * 1000
              );

              setSimulationTimestamp(selectedDate.getTime());
            }}
            aria-label="Hora de simulación"
          />

          <div className="time-slider-labels">
            <span>00:00</span>
            <span>06:00</span>
            <span>12:00</span>
            <span>18:00</span>
            <span>24:00</span>
          </div>
        </div>

      </div>

      <div className="speed-controls">
        <span>VELOCIDAD</span>

        <button
          className={simulationSpeed === 1 ? "active" : ""}
          onClick={() => setSimulationSpeed(1)}
        >
          ×1
        </button>

        <button
          className={simulationSpeed === 5 ? "active" : ""}
          onClick={() => setSimulationSpeed(5)}
        >
          ×5
        </button>

        <button
          className={simulationSpeed === 10 ? "active" : ""}
          onClick={() => setSimulationSpeed(10)}
        >
          ×10
        </button>
      </div>

      <p className="time-panel-note">
        {scheduleStatus === "loading" && (
          "Cargando intervalos oficiales del CRTM..."
        )}

        {scheduleStatus === "ready" && (
          `Horarios cargados: ${Object.keys(trainDepartures).length} servicios.`
        )}

        {scheduleStatus === "error" && (
          `Error en horarios: ${scheduleError}`
        )}

        {scheduleStatus === "ready" && scheduleWarnings.length > 0 && (
          ` ${scheduleWarnings.length} advertencias en los datos.`
        )}
      </p>
    </>
  )}

</section>


      </section>

      {/* ------------------------------------------------------
          MODAL DE FUENTES Y CRÉDITOS
          ------------------------------------------------------ */}

      {sourcesOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget) {
              setSourcesOpen(false);
            }
          }}
        >
          <section
            className="sources-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sources-title"
          >

            <button
              className="modal-close"
              onClick={() => setSourcesOpen(false)}
              aria-label="Cerrar fuentes y créditos"
            >
              ×
            </button>

            <h2 id="sources-title">
              Fuentes y créditos
            </h2>

            <p>
              <strong>Geometría integrada de Metro:</strong>{" "}
              <a
                href="https://services5.arcgis.com/UxADft6QPcvFyDU1/arcgis/rest/services/M4_Red/FeatureServer"
                target="_blank"
                rel="noreferrer"
              >
                Consorcio Regional de Transportes de Madrid (CRTM)
              </a>.
            </p>

            <p>
              <strong>Fuente complementaria de Metro Ligero (integrada en los GeoJSON):</strong>{" "}
              <a
                href="https://services5.arcgis.com/UxADft6QPcvFyDU1/arcgis/rest/services/Red_MetroLigero/FeatureServer"
                target="_blank"
                rel="noreferrer"
              >
                Consorcio Regional de Transportes de Madrid (CRTM)
              </a>.
            </p>

            <p>
              <strong>Intervalos medios entre trenes:</strong>{" "}
              <a
                href="https://www.crtm.es/tu-transporte-publico/metro/horarios/"
                target="_blank"
                rel="noreferrer"
              >
                CRTM - Horarios de Metro
              </a>{" "}
              y{" "}
              <a
                href="https://www.crtm.es/tu-transporte-publico/metro-ligero/horarios/"
                target="_blank"
                rel="noreferrer"
              >
                CRTM - Horarios de Metro Ligero
              </a>.
              Invierno 2026-2027, documento 26-27.A.
            </p>

            <p>
              <strong>Población por distrito:</strong>{" "}
              <a
                href="https://www.ine.es/jaxiT3/Tabla.htm?t=2881"
                target="_blank"
                rel="noreferrer"
              >
                Instituto Nacional de Estadística (INE)
              </a>.
            </p>

            <p>
              <strong>Variables territoriales y datos demográficos:</strong>{" "}
              <a
                href="https://datos.madrid.es/"
                target="_blank"
                rel="noreferrer"
              >
                Ayuntamiento de Madrid, Portal de Datos Abiertos
              </a>.
              Licencia CC BY 4.0.
            </p>

            <p>
              <strong>Cartografía base:</strong>{" "}
              <a
                href="https://openfreemap.org/"
                target="_blank"
                rel="noreferrer"
              >
                OpenFreeMap
              </a>{" "}
              y{" "}
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noreferrer"
              >
                OpenStreetMap
              </a>.
            </p>

            <hr />

            <h3>Tecnologías de desarrollo</h3>

            <p><strong>Estructura:</strong> HTML5.</p>
            <p><strong>Estilos:</strong> CSS3.</p>
            <p><strong>Lenguaje:</strong> JavaScript.</p>
            <p><strong>Interfaz:</strong> React y Vite.</p>
            <p><strong>Servidor:</strong> Node.js y Express.</p>
            <p><strong>Base de datos:</strong> PostgreSQL y PostGIS.</p>
            <p><strong>Motor cartográfico:</strong> MapLibre GL JS.</p>
			<p><strong>Geoprocesamiento:</strong> Turf.js</p>
			<p><strong>Alojamiento y control de versiones:</strong> Git y GitHub.</p>
			<p><strong>Alojamiento de frontend:</strong> Vercel.</p>
			<p><strong>Alojamiento de backend:</strong> Neon.</p>
            <hr />

            <p>
              <strong>Autor:</strong> Joaquín Osorio Arjona
              <br />
              Departamento de Geografía UNED
            </p>

            <p>
              <a
                href="https://webmapgpt.com"
                target="_blank"
                rel="noreferrer"
              >
                Made with Web Mapper GPT
              </a>
            </p>

          </section>
        </div>
      )}

      <SpeedInsights />
    </main>
  );
}
