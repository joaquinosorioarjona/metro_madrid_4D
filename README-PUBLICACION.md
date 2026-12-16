# Publicación de Metro Madrid 4D 0.4.5 con Vercel y Neon

## Arquitectura

- GitHub: repositorio del código.
- Vercel: frontend React + Vite y API mediante Vercel Functions.
- Neon: PostgreSQL + PostGIS.
- No se necesita Render ni Netlify.

## Desarrollo local

1. Crear `.env` a partir de `.env.example` y completar los datos de conexión local.
2. Ejecutar `npm.cmd install` en Windows.
3. Ejecutar `npm.cmd run dev`.
4. Vite sirve el frontend y reenvía `/api/*` a Express en `localhost:3001`.
5. Para comprobar el grafo y las rutas, ejecutar `npm.cmd run validate:routes`.
6. Comprobar la compilación con `npm.cmd run build`.

## Vercel y Neon

1. Importar el repositorio de GitHub en Vercel.
2. Framework Preset: Vite.
3. Build Command: `npm run build`.
4. Output Directory: `dist`.
5. En Project Settings > Environment Variables, crear `DATABASE_URL`.
6. Usar la cadena pooled de Neon (endpoint cuyo host incluye `-pooler`) y conservar los parámetros SSL que proporciona Neon. Aplicarla a Production, Preview y Development cuando corresponda.
7. Desplegar y comprobar `https://TU-DOMINIO.vercel.app/api/health`.

La aplicación consulta `/api/network` en el mismo dominio, por lo que no necesita `VITE_API_URL` ni configuración CORS entre frontend y API. Para tareas administrativas, pgAdmin, copias de seguridad y restauraciones, utilizar la conexión directa de Neon, no el endpoint pooled.

## API disponible

- `/api/health`
- `/api/estaciones`
- `/api/lineas`
- `/api/recorridos`
- `/api/tramos`
- `/api/network`
- `/api/estimated-trains` (devuelve 503 mientras no exista una fuente de predicciones)

## Base de datos Neon

La API espera las tablas `public.estaciones`, `public.lineas`, `public.recorridos` y `public.tramos`, con geometrías PostGIS en SRID 4326. La base Neon utilizada por el proyecto se llama `neondb`; el nombre de la base no tiene que coincidir con el nombre de la base local.

## Seguridad

- No subir `.env`, contraseñas ni cadenas `DATABASE_URL` a GitHub.
- En Vercel, guardar `DATABASE_URL` como variable de entorno.
- Para Vercel Functions, utilizar el endpoint pooled de Neon y mantener un pool pequeño.
- No utilizar el endpoint pooled para `pg_dump`, `pg_restore` o tareas administrativas.

## Planificador de rutas 0.4.5

El planificador utiliza Dijkstra sobre los itinerarios servidos por `/api/network`. Incluye Metro convencional y Metro Ligero (ML1, ML2 y ML3), permite transbordos entre líneas y calcula el tiempo con la longitud y velocidad media por tramo de `public.tramos`. La ruta no se dibuja como una línea: las estaciones del itinerario se resaltan en verde con el doble del radio habitual. Los dos puntos elegidos en el mapa mantienen sus marcadores de origen y destino.
