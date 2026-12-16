# Planificador de rutas — Metro Madrid 4D 0.4.5

## Funcionamiento

1. Activar **Planificar ruta** y hacer clic en el mapa para indicar el origen.
2. Hacer un segundo clic para seleccionar el destino.
3. La aplicación asigna cada punto a la estación de Metro o Metro Ligero más cercana, siempre que esté a 2.000 m o menos.
4. Se construye el grafo a partir de `public.recorridos` y `public.tramos` y se ejecuta Dijkstra para encontrar el itinerario de menor duración.
5. No se dibuja una línea de ruta ni conectores gráficos. Todas las estaciones del itinerario se resaltan en verde y con el doble del radio habitual; los marcadores de origen y destino se mantienen.

## Red incluida

- Metro convencional: líneas numéricas y Ramal.
- Metro Ligero: ML1, ML2 y ML3.
- No se incluyen Cercanías, autobuses ni otros medios de transporte.
- Se permiten transbordos entre todas las líneas que comparten estación. Las estaciones se agrupan mediante el nombre normalizado para enlazar los códigos de estación que cambian entre líneas.

Los tramos de Metro convencional se identifican con `MODO = 4` y los de Metro Ligero con `MODO = 10`. El motor utiliza ambos tipos para enlazar `CODIGOITINERARIO` y `CODIGOESTACION` con los datos de longitud y velocidad.

## Modelo temporal

El coste de cada conexión se calcula con:

`tiempo de circulación (s) = longitud del tramo (m) / velocidad media (km/h) × 3,6`

La longitud y la velocidad se obtienen de `LONGITUDTRAMOANTERIOR` y `VELOCIDADTRAMOANTERIOR` en `public.tramos`, enlazando por `CODIGOITINERARIO` y `CODIGOESTACION` de la estación de salida del tramo.

Parámetros iniciales configurables en `src/components/map/routePlannerEngine.js`:

| Parámetro | Valor inicial | Uso |
|---|---:|---|
| Velocidad de respaldo | 32 km/h | Solo si falta la velocidad del tramo |
| Parada intermedia | 20 s | Tiempo añadido en estaciones intermedias |
| Transbordo | 180 s | Penalización por cambiar de línea |
| Velocidad de acceso a pie | 4,5 km/h | Estimación del acceso desde/hasta los puntos elegidos |
| Distancia máxima a estación | 2.000 m | Evita asignar puntos demasiado alejados de la red |

El tiempo total suma circulación, paradas, transbordos y acceso a pie. El acceso se estima en línea recta, no mediante una red peatonal. No se modelan esperas por frecuencia, horarios reales, congestión, tiempos de apertura de puertas ni incidencias. Por tanto, es una estimación comparativa, no un tiempo de llegada en tiempo real.

## Validación

El script `npm.cmd run validate:routes` comprueba que las tres líneas de Metro Ligero están presentes en el grafo y que se pueden calcular itinerarios sobre ellas. También comprueba un recorrido con transbordo entre Metro convencional y Metro Ligero.

## Instalación

En Windows PowerShell:

```powershell
npm.cmd install
npm.cmd run validate:routes
npm.cmd run build
npm.cmd run dev
```

## Archivos principales

- `src/components/map/routePlannerEngine.js`: construcción del grafo, asignación de estaciones y Dijkstra.
- `src/components/MapView.jsx`: selección de origen y destino, panel de resultados y resaltado de estaciones.
- `api/[...path].js`: API de Vercel conectada a Neon mediante `DATABASE_URL`.
- `server/index.js`: servidor Express para desarrollo local.
