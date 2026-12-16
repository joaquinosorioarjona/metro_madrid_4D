

function trainIconId(line) {
  return `train-${String(line).replace(/[^a-zA-Z0-9]/g, "")}-v3`;
}

function shadeColor(hex, amount) {
  const clean = String(hex || "#ffffff").replace("#", "");

  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "#ffffff";

  const number = parseInt(clean, 16);

  const r = Math.max(0, Math.min(255, (number >> 16) + amount));
  const g = Math.max(0, Math.min(255, ((number >> 8) & 255) + amount));
  const b = Math.max(0, Math.min(255, (number & 255) + amount));

  return `rgb(${r}, ${g}, ${b})`;
}

export function createTrainIcon(map, line, color) {
  const id = trainIconId(line);

  if (map.hasImage(id)) return id;

  const canvas = document.createElement("canvas");
  canvas.width = 48;
  canvas.height = 80;

  const ctx = canvas.getContext("2d");

  if (!ctx) {
    console.warn("No se pudo crear el icono del tren:", line);
    return null;
  }

  ctx.clearRect(0, 0, 48, 80);

  // Lateral izquierdo
  ctx.fillStyle = shadeColor(color, -65);
  ctx.beginPath();
  ctx.moveTo(10, 15);
  ctx.quadraticCurveTo(10, 8, 17, 7);
  ctx.lineTo(19, 70);
  ctx.lineTo(14, 68);
  ctx.quadraticCurveTo(10, 66, 10, 59);
  ctx.closePath();
  ctx.fill();

  // Lateral derecho
  ctx.fillStyle = shadeColor(color, 28);
  ctx.beginPath();
  ctx.moveTo(31, 7);
  ctx.quadraticCurveTo(38, 8, 38, 15);
  ctx.lineTo(38, 59);
  ctx.quadraticCurveTo(38, 66, 34, 68);
  ctx.lineTo(29, 70);
  ctx.closePath();
  ctx.fill();

  // Carrocería
  const bodyGradient = ctx.createLinearGradient(10, 0, 38, 0);
  bodyGradient.addColorStop(0, shadeColor(color, -35));
  bodyGradient.addColorStop(0.35, color);
  bodyGradient.addColorStop(0.75, shadeColor(color, 18));
  bodyGradient.addColorStop(1, shadeColor(color, -25));

  ctx.fillStyle = bodyGradient;
  ctx.beginPath();
  ctx.roundRect(13, 5, 22, 68, 7);
  ctx.fill();

  // Brillo superior
  const roofGradient = ctx.createLinearGradient(13, 0, 35, 0);
  roofGradient.addColorStop(0, "rgba(255,255,255,0.12)");
  roofGradient.addColorStop(0.45, "rgba(255,255,255,0.42)");
  roofGradient.addColorStop(1, "rgba(0,0,0,0.16)");

  ctx.fillStyle = roofGradient;
  ctx.beginPath();
  ctx.roundRect(15, 8, 18, 61, 5);
  ctx.fill();

  // Parabrisas
  ctx.fillStyle = "#183447";
  ctx.beginPath();
  ctx.roundRect(16, 11, 16, 12, 4);
  ctx.fill();

  ctx.fillStyle = "rgba(190, 231, 245, 0.75)";
  ctx.beginPath();
  ctx.moveTo(18, 13);
  ctx.lineTo(25, 13);
  ctx.lineTo(20, 19);
  ctx.lineTo(18, 19);
  ctx.closePath();
  ctx.fill();

  // Ventanas
  ctx.fillStyle = "rgba(19, 43, 58, 0.82)";
  ctx.beginPath();
  ctx.roundRect(17, 28, 14, 10, 2);
  ctx.fill();

  ctx.beginPath();
  ctx.roundRect(17, 42, 14, 10, 2);
  ctx.fill();

  ctx.strokeStyle = "rgba(255,255,255,0.58)";
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(24, 28);
  ctx.lineTo(24, 52);
  ctx.stroke();

  // Luces delanteras
  ctx.fillStyle = "#fff4c2";
  ctx.beginPath();
  ctx.arc(18, 8, 1.5, 0, Math.PI * 2);
  ctx.arc(30, 8, 1.5, 0, Math.PI * 2);
  ctx.fill();

  // Parte inferior
  ctx.fillStyle = shadeColor(color, -65);
  ctx.fillRect(17, 68, 14, 2);

  // Sin sombra exterior ni halo

  map.addImage(id, ctx.getImageData(0, 0, 48, 80));

  return id;
}
