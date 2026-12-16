
/**
 * METRO MADRID 4D — Motor de horarios v0.3.0
 * Archivo: src/utils/trainScheduleEngine.js
 *
 * Responsabilidades:
 * - Determinar el tipo de día de la jornada de servicio.
 * - Mantener ese tipo de día después de medianoche.
 * - Convertir horas de servicio a minutos.
 * - Consultar los intervalos oficiales min/max del CRTM.
 * - Generar salidas simuladas a partir de intervalos medios.
 * - No inventar salidas en periodos que remiten a paneles de andén.
 * - Validar la estructura y coherencia de los datos JSON.
 *
 * IMPORTANTE:
 * Los intervalos publicados son intervalos medios.
 * Las salidas generadas por este motor son simulaciones,
 * no horarios individualizados oficiales.
 *
 * El módulo no depende de React ni de MapLibre.
 */

/* =========================================================
   1. TIPOS DE DÍA
   ========================================================= */

export const DAY_TYPES = {
  WEEKDAY: "mondayToThursday",
  FRIDAY: "friday",
  SATURDAY: "saturday",
  SUNDAY: "sundayHoliday",
};

const DAY_TYPE_VALUES = Object.values(DAY_TYPES);

const SERVICE_DAY_START = 6 * 60 + 5;

const DEFAULT_PANEL_NOTE =
  "Consultar panel de información del andén.";


/* =========================================================
   2. CONVERSIÓN DE FECHAS Y HORAS
   ========================================================= */

/**
 * Convierte una fecha de entrada en una fecha local.
 *
 * Se interpreta YYYY-MM-DD como fecha local para evitar
 * desplazamientos de día causados por la conversión UTC.
 */
function parseDateInput(date) {
  if (date instanceof Date) {
    return new Date(date.getTime());
  }

  if (typeof date === "string") {
    const match = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);

    if (match) {
      const year = Number(match[1]);
      const month = Number(match[2]) - 1;
      const day = Number(match[3]);

      const parsed = new Date(year, month, day);

      if (
        parsed.getFullYear() !== year ||
        parsed.getMonth() !== month ||
        parsed.getDate() !== day
      ) {
        throw new Error("La fecha indicada no es válida.");
      }

      return parsed;
    }
  }

  const parsed = new Date(date);

  if (Number.isNaN(parsed.getTime())) {
    throw new Error("La fecha indicada no es válida.");
  }

  return parsed;
}


/**
 * Convierte "HH:MM" en minutos desde las 00:00.
 *
 * Las horas anteriores a las 06:05 se consideran
 * pertenecientes al día siguiente de la jornada.
 *
 * Ejemplos:
 * 06:05 -> 365
 * 23:30 -> 1410
 * 00:30 -> 1470
 * 01:30 -> 1530
 */
export function toServiceMinute(time) {
  if (typeof time === "number" && Number.isFinite(time)) {
    return time;
  }

  if (typeof time !== "string") {
    throw new TypeError(`Hora no válida: ${time}`);
  }

  const match = time.trim().match(/^(\d{1,2}):(\d{2})$/);

  if (!match) {
    throw new Error(`Formato horario no válido: ${time}`);
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);

  if (hours > 23 || minutes > 59) {
    throw new RangeError(`Hora fuera de rango: ${time}`);
  }

  let result = hours * 60 + minutes;

  if (result < SERVICE_DAY_START) {
    result += 1440;
  }

  return result;
}


/**
 * Convierte minutos de servicio a HH:MM.
 *
 * Los minutos superiores a 1439 vuelven a mostrarse
 * desde las 00:00.
 */
export function formatServiceTime(serviceMinute) {
  if (!Number.isFinite(serviceMinute)) {
    return "--:--";
  }

  const normalized =
    ((Math.floor(serviceMinute) % 1440) + 1440) % 1440;

  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;

  return (
    `${String(hours).padStart(2, "0")}:` +
    `${String(minutes).padStart(2, "0")}`
  );
}


/* =========================================================
   3. TIPO DE DÍA DE LA JORNADA DE SERVICIO
   ========================================================= */

/**
 * Devuelve el tipo de día de la jornada.
 *
 * El tipo de día se determina a partir de la fecha de inicio
 * de la jornada de servicio.
 *
 * Una vez calculado, el motor lo conserva durante toda
 * la simulación, incluso después de medianoche.
 *
 * JavaScript:
 * 0 domingo
 * 1 lunes
 * 2 martes
 * 3 miércoles
 * 4 jueves
 * 5 viernes
 * 6 sábado
 *
 * Los festivos deben indicarse como YYYY-MM-DD.
 */
export function getDayType(date = new Date(), holidayDates = []) {
  const currentDate = parseDateInput(date);

  const dateKey = [
    currentDate.getFullYear(),
    String(currentDate.getMonth() + 1).padStart(2, "0"),
    String(currentDate.getDate()).padStart(2, "0"),
  ].join("-");

  if (holidayDates.includes(dateKey)) {
    return DAY_TYPES.SUNDAY;
  }

  const day = currentDate.getDay();

  if (day === 0) return DAY_TYPES.SUNDAY;
  if (day === 6) return DAY_TYPES.SATURDAY;
  if (day === 5) return DAY_TYPES.FRIDAY;

  return DAY_TYPES.WEEKDAY;
}


/* =========================================================
   4. NORMALIZACIÓN DE INTERVALOS
   ========================================================= */

/**
 * Normaliza una definición de intervalo.
 *
 * Formatos admitidos:
 *
 * 4
 * [3, 4]
 * { min: 3, max: 4 }
 * { min: 7.5, max: 7.5 }
 * { panel: true }
 *
 * Un periodo de panel no se interpreta como frecuencia.
 */
export function normalizeInterval(value) {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) {
      return null;
    }

    return {
      min: value,
      max: value,
      panel: false,
    };
  }

  if (Array.isArray(value)) {
    if (value.length !== 2) {
      return null;
    }

    return normalizeInterval({
      min: Number(value[0]),
      max: Number(value[1]),
    });
  }

  if (typeof value === "object") {
    if (value.panel === true) {
      return {
        min: null,
        max: null,
        panel: true,
        note: value.note || DEFAULT_PANEL_NOTE,
      };
    }

    const min = Number(value.min);
    const max = Number(value.max);

    if (
      !Number.isFinite(min) ||
      !Number.isFinite(max) ||
      min <= 0 ||
      max < min
    ) {
      return null;
    }

    return {
      min,
      max,
      panel: false,
    };
  }

  return null;
}


/**
 * Selecciona un intervalo representativo para la simulación.
 *
 * midpoint: punto medio del rango.
 * minimum: extremo inferior.
 * maximum: extremo superior.
 *
 * El punto medio es una decisión de simulación.
 * No es un valor adicional publicado por el CRTM.
 */
export function selectHeadway(interval, strategy = "midpoint") {
  const normalized = normalizeInterval(interval);

  if (!normalized || normalized.panel) {
    return null;
  }

  if (strategy === "minimum") {
    return normalized.min;
  }

  if (strategy === "maximum") {
    return normalized.max;
  }

  return (normalized.min + normalized.max) / 2;
}


/* =========================================================
   5. ACCESO A LOS DATOS DE HORARIOS
   ========================================================= */

/**
 * Busca un servicio dentro del conjunto de datos.
 *
 * Ejemplos:
 * L1
 * L6_P1
 * L6_P2
 * L7_METROESTE
 * L9_TFM
 * L10_METRONORTE
 * L12_METROSUR
 * R
 * ML1
 * ML2
 * ML3
 */
export function getServiceSchedule(data, serviceId) {
  if (
    !data ||
    typeof data !== "object" ||
    !data.services ||
    typeof data.services !== "object"
  ) {
    throw new Error(
      "No se han proporcionado datos válidos de horarios."
    );
  }

  const service = data.services[serviceId];

  if (!service) {
    throw new Error(`No existe el servicio ${serviceId}.`);
  }

  return service;
}


/**
 * Convierte los límites de un periodo a minutos de servicio.
 */
function getPeriodBounds(period) {
  return {
    start: toServiceMinute(period.start),
    end: toServiceMinute(period.end),
  };
}


/**
 * Busca el periodo que contiene una hora de servicio.
 *
 * El inicio está incluido.
 * El final está excluido.
 */
export function getPeriodAt(service, serviceMinute) {
  if (!service || !Array.isArray(service.periods)) {
    return null;
  }

  return (
    service.periods.find((period) => {
      try {
        const { start, end } = getPeriodBounds(period);

        return (
          serviceMinute >= start &&
          serviceMinute < end
        );
      } catch {
        return false;
      }
    }) || null
  );
}


/* =========================================================
   6. CONSULTA DEL INTERVALO APLICABLE
   ========================================================= */

/**
 * Consulta el intervalo oficial aplicable a un servicio.
 */
export function getIntervalAt({
  data,
  serviceId,
  time,
  dayType,
}) {
  if (!DAY_TYPE_VALUES.includes(dayType)) {
    throw new Error(`Tipo de día no válido: ${dayType}`);
  }

  const service = getServiceSchedule(data, serviceId);

  const serviceMinute =
    typeof time === "number"
      ? time
      : toServiceMinute(time);

  const period = getPeriodAt(service, serviceMinute);

  if (!period) {
    return {
      serviceId,
      time: formatServiceTime(serviceMinute),
      minute: serviceMinute,
      dayType,
      period: null,
      interval: null,
      status: "no-data",
    };
  }

  const rawInterval = period.intervals?.[dayType];
  const interval = normalizeInterval(rawInterval);

  if (!interval) {
    return {
      serviceId,
      time: formatServiceTime(serviceMinute),
      minute: serviceMinute,
      dayType,
      period,
      interval: null,
      status: "no-data",
    };
  }

  return {
    serviceId,
    time: formatServiceTime(serviceMinute),
    minute: serviceMinute,
    dayType,
    period,
    interval,
    status: interval.panel
      ? "platform-board"
      : "available",
  };
}


/* =========================================================
   7. INTERVALO REPRESENTATIVO
   ========================================================= */

/**
 * Obtiene el intervalo representativo para la simulación.
 */
export function getHeadway({
  data,
  serviceId,
  time,
  dayType,
  strategy = "midpoint",
}) {
  const result = getIntervalAt({
    data,
    serviceId,
    time,
    dayType,
  });

  if (result.status !== "available") {
    return {
      ...result,
      headwayMinutes: null,
    };
  }

  return {
    ...result,
    headwayMinutes: selectHeadway(
      result.interval,
      strategy
    ),
  };
}


/* =========================================================
   8. BÚSQUEDA DEL SIGUIENTE PERIODO
   ========================================================= */

/**
 * Busca el siguiente periodo posterior a una hora.
 *
 * Evita saltar fuera del rango solicitado de simulación.
 */
function findNextPeriod(service, cursor, limit) {
  if (!Array.isArray(service.periods)) {
    return null;
  }

  const candidates = service.periods
    .map((period) => {
      try {
        return {
          period,
          ...getPeriodBounds(period),
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .filter(
      (period) =>
        period.start > cursor &&
        period.start < limit
    )
    .sort((a, b) => a.start - b.start);

  return candidates[0] || null;
}


/* =========================================================
   9. GENERACIÓN DE SALIDAS SIMULADAS
   ========================================================= */

/**
 * Genera salidas simuladas para un servicio.
 *
 * IMPORTANTE:
 * Los intervalos publicados son intervalos medios,
 * no horarios individualizados de cada tren.
 *
 * Las salidas generadas son simulaciones regulares.
 *
 * En periodos de panel de andén no se generan salidas.
 *
 * Parámetros:
 *
 * data:
 *   Objeto de horarios.
 *
 * serviceId:
 *   Identificador del servicio.
 *
 * date:
 *   Fecha de inicio de la jornada de servicio.
 *
 * from:
 *   Hora inicial.
 *
 * to:
 *   Hora final.
 *
 * strategy:
 *   midpoint, minimum o maximum.
 *
 * holidayDates:
 *   Lista de festivos YYYY-MM-DD.
 */
export function generateDepartures({
  data,
  serviceId,
  date = new Date(),
  from = "06:05",
  to = "01:30",
  strategy = "midpoint",
  holidayDates = [],
}) {
  if (
    !["midpoint", "minimum", "maximum"].includes(strategy)
  ) {
    throw new Error(
      `Estrategia de intervalo no válida: ${strategy}`
    );
  }

  const service = getServiceSchedule(data, serviceId);

  /*
   * El tipo de día se calcula UNA SOLA VEZ.
   *
   * No cambia al cruzar la medianoche.
   * Toda la jornada utiliza el tipo de día de su fecha
   * de inicio.
   */
  const dayType = getDayType(date, holidayDates);

  const fromMinute = toServiceMinute(from);

  let toMinute = toServiceMinute(to);

  /*
   * Si la hora final es igual o anterior a la inicial,
   * se interpreta como una jornada que cruza medianoche.
   */
  if (toMinute <= fromMinute) {
    toMinute += 1440;
  }

  const departures = [];
  const warnings = [];

  let cursor = fromMinute;

  /*
   * Indica si la siguiente salida se genera después
   * de un periodo que remitía a panel de andén.
   *
   * No significa que la salida sea oficial.
   */
  let previousPanelPeriod = false;

  let safetyCounter = 0;

  const MAX_ITERATIONS = 10000;

  while (
    cursor < toMinute &&
    safetyCounter < MAX_ITERATIONS
  ) {
    safetyCounter += 1;

    const result = getIntervalAt({
      data,
      serviceId,
      time: cursor,
      dayType,
    });


    /* -----------------------------------------------
       CASO A: NO HAY DATOS PARA ESTA HORA
       ----------------------------------------------- */

    if (result.status === "no-data") {
      const nextPeriod = findNextPeriod(
        service,
        cursor,
        toMinute
      );

      warnings.push({
        time: formatServiceTime(cursor),
        minute: cursor,
        status: "no-data",
        message:
          "No hay un intervalo definido para este periodo.",
      });

      /*
       * Si no hay otro periodo dentro del rango,
       * termina la generación.
       */
      if (!nextPeriod) {
        break;
      }

      cursor = nextPeriod.start;

      previousPanelPeriod = false;

      continue;
    }


    /* -----------------------------------------------
       CASO B: EL CRTM REMITE AL PANEL DEL ANDÉN
       ----------------------------------------------- */

    if (result.status === "platform-board") {
      warnings.push({
        time: formatServiceTime(cursor),
        minute: cursor,
        status: "platform-board",
        message: result.interval.note,
      });

      const currentPeriodEnd =
        toServiceMinute(result.period.end);

      /*
       * No se generan salidas durante este periodo.
       *
       * La generación se reanuda al finalizarlo,
       * siempre que todavía estemos dentro del rango.
       */
      if (currentPeriodEnd <= cursor) {
        warnings.push({
          time: formatServiceTime(cursor),
          status: "invalid-period",
          message:
            "El final del periodo no permite avanzar la simulación.",
        });

        break;
      }

      cursor = Math.min(
        currentPeriodEnd,
        toMinute
      );

      previousPanelPeriod = true;

      continue;
    }


    /* -----------------------------------------------
       CASO C: INTERVALO DISPONIBLE
       ----------------------------------------------- */

    const headway = selectHeadway(
      result.interval,
      strategy
    );

    if (
      !Number.isFinite(headway) ||
      headway <= 0
    ) {
      warnings.push({
        time: formatServiceTime(cursor),
        status: "invalid-headway",
        message:
          "No se ha podido calcular un intervalo válido.",
      });

      break;
    }

    /*
     * No se genera una salida si el cursor ya ha
     * alcanzado el final del periodo solicitado.
     */
    if (cursor >= toMinute) {
      break;
    }

    departures.push({
      id: `${serviceId}-${Math.round(cursor * 1000)}`,

      serviceId,

      directionId: service.directionId || null,

      minute: cursor,

      time: formatServiceTime(cursor),

      dayType,

      intervalMinutes: headway,

      officialInterval: {
        min: result.interval.min,
        max: result.interval.max,
      },

      intervalStrategy: strategy,

      status: "simulated-from-average-interval",

      /*
       * Identifica las salidas generadas al reanudar
       * la simulación después de un periodo de panel.
       */
      anchorAfterPanelPeriod: previousPanelPeriod,
    });

    previousPanelPeriod = false;

    /*
     * Avanza según el intervalo representativo.
     *
     * Al volver a entrar en el bucle se consulta de nuevo
     * el periodo aplicable. Así se detectan los cambios
     * de intervalo a lo largo de la jornada.
     */
    cursor += headway;
  }


  /* -----------------------------------------------
     LÍMITE DE SEGURIDAD
     ----------------------------------------------- */

  if (safetyCounter >= MAX_ITERATIONS) {
    warnings.push({
      status: "safety-limit",
      message:
        "Se alcanzó el límite de seguridad de generación.",
    });
  }


  /* -----------------------------------------------
     RESULTADO
     ----------------------------------------------- */

  const parsedDate = parseDateInput(date);

  const dateKey = [
    parsedDate.getFullYear(),
    String(parsedDate.getMonth() + 1).padStart(2, "0"),
    String(parsedDate.getDate()).padStart(2, "0"),
  ].join("-");

  return {
    serviceId,

    dayType,

    date: dateKey,

    strategy,

    departures,

    warnings,

    metadata: {
      generatedCount: departures.length,

      isExactTimetable: false,

      serviceDayTypeIsFixed: true,

      description:
        "Salidas simuladas a partir de intervalos medios publicados. " +
        "Se conserva el tipo de día de inicio de la jornada " +
        "durante toda la simulación.",
    },
  };
}


/* =========================================================
   10. GENERACIÓN PARA VARIOS SERVICIOS
   ========================================================= */

/**
 * Genera salidas para varios servicios.
 *
 * Ejemplo:
 *
 * generateNetworkDepartures({
 *   data,
 *   services: ["L1", "L2", "L3", "ML1"]
 * });
 *
 * Devuelve un objeto indexado por identificador.
 */
export function generateNetworkDepartures({
  data,
  services,
  date = new Date(),
  from = "06:05",
  to = "01:30",
  strategy = "midpoint",
  holidayDates = [],
}) {
  if (!Array.isArray(services)) {
    throw new TypeError(
      "services debe ser un array de identificadores."
    );
  }

  const result = {};

  for (const serviceId of services) {
    result[serviceId] = generateDepartures({
      data,
      serviceId,
      date,
      from,
      to,
      strategy,
      holidayDates,
    });
  }

  return result;
}


/* =========================================================
   11. SIGUIENTE SALIDA
   ========================================================= */

/**
 * Devuelve la siguiente salida de un servicio
 * a partir de una hora determinada.
 *
 * departures debe estar ordenado cronológicamente.
 */
export function getNextDeparture({
  departures,
  time,
}) {
  if (!Array.isArray(departures)) {
    return null;
  }

  const targetMinute =
    typeof time === "number"
      ? time
      : toServiceMinute(time);

  return (
    departures.find(
      (departure) =>
        departure.minute >= targetMinute
    ) || null
  );
}


/* =========================================================
   12. VALIDACIÓN DE LOS DATOS
   ========================================================= */

/**
 * Valida la estructura básica y la coherencia
 * temporal de los datos de horarios.
 *
 * Comprueba:
 * - Existencia de services.
 * - Existencia de periods.
 * - Formato de las horas.
 * - Orden cronológico de los periodos.
 * - Ausencia de solapamientos.
 * - Existencia de los cuatro tipos de día.
 * - Validez de los intervalos min/max.
 *
 * Los huecos entre periodos se permiten, porque no se
 * deben inventar datos para cubrirlos.
 */
export function validateScheduleData(data) {
  const errors = [];
  const warnings = [];

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data)
  ) {
    return {
      valid: false,
      errors: [
        "El conjunto de horarios no es un objeto válido.",
      ],
      warnings,
    };
  }

  if (
    !data.services ||
    typeof data.services !== "object" ||
    Array.isArray(data.services)
  ) {
    return {
      valid: false,
      errors: ["Falta el objeto services."],
      warnings,
    };
  }

  const serviceEntries = Object.entries(data.services);

  if (serviceEntries.length === 0) {
    errors.push(
      "El objeto services no contiene ningún servicio."
    );
  }

  for (const [serviceId, service] of serviceEntries) {
    if (
      !service ||
      typeof service !== "object" ||
      Array.isArray(service)
    ) {
      errors.push(
        `${serviceId}: la definición del servicio no es válida.`
      );

      continue;
    }

    if (!Array.isArray(service.periods)) {
      errors.push(
        `${serviceId}: falta el array periods.`
      );

      continue;
    }

    if (service.periods.length === 0) {
      warnings.push(
        `${serviceId}: no contiene periodos horarios.`
      );

      continue;
    }

    let previousStart = null;
    let previousEnd = null;

    for (const [index, period] of service.periods.entries()) {
      if (
        !period ||
        typeof period !== "object" ||
        Array.isArray(period)
      ) {
        errors.push(
          `${serviceId}, periodo ${index}: definición no válida.`
        );

        continue;
      }

      let start;
      let end;

      try {
        start = toServiceMinute(period.start);
        end = toServiceMinute(period.end);

        if (end <= start) {
          errors.push(
            `${serviceId}, periodo ${index}: fin anterior o igual al inicio.`
          );

          continue;
        }
      } catch (error) {
        errors.push(
          `${serviceId}, periodo ${index}: ${error.message}`
        );

        continue;
      }

      /*
       * Comprueba el orden de los periodos.
       */
      if (
        previousStart !== null &&
        start < previousStart
      ) {
        errors.push(
          `${serviceId}, periodo ${index}: los periodos no están ordenados cronológicamente.`
        );
      }

      /*
       * Comprueba que no haya solapamientos.
       */
      if (
        previousEnd !== null &&
        start < previousEnd
      ) {
        errors.push(
          `${serviceId}, periodo ${index}: existe un solapamiento con el periodo anterior.`
        );
      }

      /*
       * Los huecos se notifican, pero no se consideran
       * errores automáticamente.
       */
      if (
        previousEnd !== null &&
        start > previousEnd
      ) {
        warnings.push(
          `${serviceId}, periodo ${index}: existe un hueco horario entre periodos.`
        );
      }

      previousStart = start;
      previousEnd = end;

      /*
       * Validación de los cuatro tipos de día.
       */
      if (
        !period.intervals ||
        typeof period.intervals !== "object"
      ) {
        errors.push(
          `${serviceId}, periodo ${index}: falta intervals.`
        );

        continue;
      }

      for (const dayType of DAY_TYPE_VALUES) {
        if (
          !Object.prototype.hasOwnProperty.call(
            period.intervals,
            dayType
          )
        ) {
          errors.push(
            `${serviceId}, periodo ${index}: falta el tipo de día ${dayType}.`
          );

          continue;
        }

        const rawInterval = period.intervals[dayType];

        const interval = normalizeInterval(rawInterval);

        if (!interval) {
          errors.push(
            `${serviceId}, periodo ${index}: intervalo no válido para ${dayType}.`
          );
        }
      }
    }
  }

  return {
    valid: errors.length === 0,

    errors,

    warnings,

    serviceCount: serviceEntries.length,

    metadata: data.metadata || null,
  };
}

