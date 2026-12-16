import fs from "node:fs";
import {prepareMetroLines, prepareStations} from "../src/components/map/dataPreparation.js";
import {prepareTrainRoutes, getTrainMotionAtTime} from "../src/components/map/trainRouteEngine.js";
const read=n=>JSON.parse(fs.readFileSync("./public/data/"+n,"utf8"));
const routes=prepareTrainRoutes(read("metro-recorridos.geojson"),prepareMetroLines(read("metro-lineas.geojson")),prepareStations(read("metro-estaciones-preparadas.geojson")));
let samples=0;
for (const route of routes) {
  let prev=-1;
  for (let t=0;t<=route.motionTimeline.durationSeconds;t+=0.5) {
    const m=getTrainMotionAtTime(route.motionTimeline,t);
    if (!m || m.distanceMeters+0.001<prev || m.distanceMeters>route.lengthMeters+0.001 || m.speed<0) {
      throw new Error(`Movimiento no válido: ${route.line}/${route.direction} en ${t}s`);
    }
    prev=m.distanceMeters;samples++;
  }
}
console.log(JSON.stringify({routes:routes.length,samples,allMonotonic:true,allBounded:true}));
