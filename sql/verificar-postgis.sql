-- Ejecutar en pgAdmin, conectado a la base de datos metro_madrid.

-- 1. Comprobar tipos geométricos y SRID de las cuatro tablas.
SELECT
    f_table_name AS tabla,
    f_geometry_column AS columna_geometrica,
    type AS tipo_geometria,
    srid
FROM public.geometry_columns
WHERE f_table_schema = 'public'
  AND f_table_name IN ('estaciones', 'lineas', 'recorridos', 'tramos')
ORDER BY f_table_name;

-- 2. Comprobar el número de registros.
SELECT 'estaciones' AS tabla, COUNT(*) AS registros FROM public.estaciones
UNION ALL
SELECT 'lineas', COUNT(*) FROM public.lineas
UNION ALL
SELECT 'recorridos', COUNT(*) FROM public.recorridos
UNION ALL
SELECT 'tramos', COUNT(*) FROM public.tramos;

-- 3. Comprobar que todas las listas de estaciones son arrays JSONB.
SELECT
    COUNT(*) AS total_itinerarios,
    COUNT(*) FILTER (WHERE jsonb_typeof(stations) = 'array') AS arrays_correctos,
    COUNT(*) FILTER (WHERE jsonb_typeof(stations) IS DISTINCT FROM 'array') AS valores_incorrectos
FROM public.recorridos;
