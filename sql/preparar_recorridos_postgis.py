
import json

# GeoJSON original
archivo_entrada = "public/data/metro-recorridos.geojson"

# GeoJSON preparado para PostgreSQL
archivo_salida = "public/data/metro-recorridos-postgis.geojson"

# Leer GeoJSON
with open(archivo_entrada, "r", encoding="utf-8") as f:
    datos = json.load(f)

# Convertir stations a texto JSON válido
for feature in datos["features"]:
    stations = feature["properties"].get("stations")

    if isinstance(stations, list):
        feature["properties"]["stations"] = json.dumps(
            stations,
            ensure_ascii=False
        )

    elif isinstance(stations, str):
        estaciones = json.loads(stations)
        feature["properties"]["stations"] = json.dumps(
            estaciones,
            ensure_ascii=False
        )

# Guardar nuevo GeoJSON
with open(archivo_salida, "w", encoding="utf-8") as f:
    json.dump(datos, f, ensure_ascii=False)

print("GeoJSON preparado correctamente.")

print("Número de itinerarios:", len(datos["features"]))

print(
    "Ejemplo de stations:",
    datos["features"][0]["properties"]["stations"][:200]
)
