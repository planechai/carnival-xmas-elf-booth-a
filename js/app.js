/**
 * Version A — Cursor/code PWA
 * On-device MediaPipe Face Landmarker overlays (not photoreal face-swap).
 * Camera frames never leave the device.
 */
import {
  FaceLandmarker,
  FilesetResolver,
  DrawingUtils
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm";

const LOOKS = {
  santa: { label: "聖誕老人", hat: "#e63946", trim: "#fff", beard: true },
  reindeer: { label: "鹿鹿", antlers: true, nose: "#e63946" },
  snowman: { label: "雪人", carrot: true, coal: true },
  elf: { label: "聖誕小精靈", ears: true, hat: "#06d6a0", trim: "#ffd166" }
};

const screens = {
  attract: document.getElementById("screen-attract"),
  pick: document.getElementById("screen-pick"),
  booth: document.getElementById("screen-booth"),
  result: document.getElementById("screen-result")
};
const video = document.getElementById("video");
const overlay = document.getElementById("overlay");
const fx = document.getElementById("fx");
const octx = overlay.getContext("2d");
const fctx = fx.getContext("2d");
const statusPill = document.getElementById("status-pill");
const toast = document.getElementById("toast");
const resultImg = document.getElementById("result-img");
const btnSave = document.getElementById("btn-save");

let faceLandmarker = null;
let stream = null;
let raf = 0;
let currentLook = "elf";
let lastVideoTime = -1;
let particles = [];
let mouthCooldown = 0;
let wakeLock = null;
let running = false;

function showScreen(name) {
  Object.values(screens).forEach((el) => el.classList.remove("active"));
  screens[name].classList.add("active");
}

function showToast(msg, ms = 2800) {
  toast.hidden = false;
  toast.textContent = msg;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { toast.hidden = true; }, ms);
}

async function requestWakeLock() {
  try {
    if ("wakeLock" in navigator) {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => { wakeLock = null; });
    }
  } catch (_) { /* Guided Access / unsupported */ }
}

async function initFaceLandmarker() {
  statusPill.textContent = "載入面孔模型…";
  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
  );
  faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath:
        "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
      delegate: "GPU"
    },
    runningMode: "VIDEO",
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: false
  });
}

async function startCamera() {
  statusPill.textContent = "開啟相機…";
  if (stream) return;
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: "user",
      width: { ideal: 1280 },
      height: { ideal: 720 }
    }
  });
  video.srcObject = stream;
  await video.play();
  resizeCanvases();
  statusPill.textContent = LOOKS[currentLook].label + " · 對住鏡頭";
}

function stopCamera() {
  running = false;
  cancelAnimationFrame(raf);
  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }
  video.srcObject = null;
}

function resizeCanvases() {
  const w = video.videoWidth || screens.booth.clientWidth;
  const h = video.videoHeight || screens.booth.clientHeight;
  [overlay, fx].forEach((c) => {
    c.width = w;
    c.height = h;
  });
}

function lm(landmarks, i) {
  return landmarks[i];
}

function dist(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function drawHat(ctx, landmarks, color, trim) {
  const forehead = lm(landmarks, 10);
  const left = lm(landmarks, 234);
  const right = lm(landmarks, 454);
  const w = dist(left, right) * ctx.canvas.width * 1.35;
  const h = w * 0.75;
  const cx = forehead.x * ctx.canvas.width;
  const cy = forehead.y * ctx.canvas.height - h * 0.35;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-w / 2, h * 0.35);
  ctx.lineTo(0, -h * 0.55);
  ctx.lineTo(w / 2, h * 0.35);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = trim;
  ctx.fillRect(-w / 2, h * 0.28, w, h * 0.18);
  ctx.beginPath();
  ctx.arc(0, -h * 0.55, w * 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBeard(ctx, landmarks) {
  const chin = lm(landmarks, 152);
  const left = lm(landmarks, 234);
  const right = lm(landmarks, 454);
  const mouth = lm(landmarks, 13);
  const w = dist(left, right) * ctx.canvas.width * 0.85;
  const cx = chin.x * ctx.canvas.width;
  const top = mouth.y * ctx.canvas.height;
  const bottom = chin.y * ctx.canvas.height + w * 0.35;
  const g = ctx.createRadialGradient(cx, top, 10, cx, bottom, w);
  g.addColorStop(0, "rgba(255,255,255,.95)");
  g.addColorStop(1, "rgba(240,240,255,.2)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(cx, (top + bottom) / 2, w / 2, (bottom - top) / 1.2, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawAntlers(ctx, landmarks) {
  const forehead = lm(landmarks, 10);
  const left = lm(landmarks, 234);
  const right = lm(landmarks, 454);
  const baseY = forehead.y * ctx.canvas.height - 20;
  const cx = forehead.x * ctx.canvas.width;
  const spread = dist(left, right) * ctx.canvas.width * 0.55;
  ctx.strokeStyle = "#8d5524";
  ctx.lineWidth = Math.max(6, spread * 0.08);
  ctx.lineCap = "round";
  [[-1, -spread * 0.15], [1, spread * 0.15]].forEach(([side, ox]) => {
    ctx.beginPath();
    ctx.moveTo(cx + ox, baseY);
    ctx.quadraticCurveTo(cx + side * spread * 0.6, baseY - 40, cx + side * spread, baseY - 110);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + side * spread * 0.45, baseY - 55);
    ctx.lineTo(cx + side * spread * 0.75, baseY - 85);
    ctx.stroke();
  });
}

function drawRudolphNose(ctx, landmarks) {
  const nose = lm(landmarks, 1);
  const r = dist(lm(landmarks, 234), lm(landmarks, 454)) * ctx.canvas.width * 0.08;
  ctx.fillStyle = "#e63946";
  ctx.beginPath();
  ctx.arc(nose.x * ctx.canvas.width, nose.y * ctx.canvas.height, r, 0, Math.PI * 2);
  ctx.fill();
}

function drawCarrot(ctx, landmarks) {
  const nose = lm(landmarks, 1);
  const tip = lm(landmarks, 4);
  const x = nose.x * ctx.canvas.width;
  const y = nose.y * ctx.canvas.height;
  const len = dist(nose, tip) * ctx.canvas.width * 3.2 + 40;
  ctx.fillStyle = "#f4a261";
  ctx.beginPath();
  ctx.moveTo(x, y - 10);
  ctx.lineTo(x + len, y + 8);
  ctx.lineTo(x, y + 18);
  ctx.closePath();
  ctx.fill();
}

function drawCoalEyes(ctx, landmarks) {
  [33, 263].forEach((i) => {
    const p = lm(landmarks, i);
    ctx.fillStyle = "#111";
    ctx.beginPath();
    ctx.arc(p.x * ctx.canvas.width, p.y * ctx.canvas.height, 10, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawElfEars(ctx, landmarks) {
  const left = lm(landmarks, 234);
  const right = lm(landmarks, 454);
  const size = dist(left, right) * ctx.canvas.width * 0.22;
  [[left, -1], [right, 1]].forEach(([p, side]) => {
    const x = p.x * ctx.canvas.width + side * size * 0.2;
    const y = p.y * ctx.canvas.height;
    ctx.fillStyle = "#ffcdb2";
    ctx.beginPath();
    ctx.moveTo(x, y - size * 0.2);
    ctx.lineTo(x + side * size, y - size);
    ctx.lineTo(x, y + size * 0.35);
    ctx.closePath();
    ctx.fill();
  });
}

function drawLook(ctx, landmarks, lookKey) {
  const look = LOOKS[lookKey];
  if (look.antlers) drawAntlers(ctx, landmarks);
  if (look.ears) drawElfEars(ctx, landmarks);
  if (look.hat) drawHat(ctx, landmarks, look.hat, look.trim || "#fff");
  if (look.beard) drawBeard(ctx, landmarks);
  if (look.nose) drawRudolphNose(ctx, landmarks);
  if (look.carrot) drawCarrot(ctx, landmarks);
  if (look.coal) drawCoalEyes(ctx, landmarks);
}

function drawBackdrop(ctx) {
  const { width: w, height: h } = ctx.canvas;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "rgba(11,29,58,.15)");
  g.addColorStop(1, "rgba(230,57,70,.12)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // simple tree silhouettes sides
  ctx.fillStyle = "rgba(6,214,160,.18)";
  for (let i = 0; i < 4; i++) {
    const x = (i % 2 === 0 ? 40 : w - 40) + (i > 1 ? (i % 2 ? -60 : 60) : 0);
    const y = h * 0.55 + (i % 2) * 20;
    ctx.beginPath();
    ctx.moveTo(x, y - 120);
    ctx.lineTo(x - 50, y);
    ctx.lineTo(x + 50, y);
    ctx.closePath();
    ctx.fill();
  }
}

function spawnEffect(kind = "snow") {
  const { width: w, height: h } = fx;
  const count = kind === "fireworks" ? 48 : 60;
  for (let i = 0; i < count; i++) {
    particles.push({
      kind,
      x: kind === "fireworks" ? w * (0.3 + Math.random() * 0.4) : Math.random() * w,
      y: kind === "fireworks" ? h * (0.25 + Math.random() * 0.2) : -10 - Math.random() * 40,
      vx: (Math.random() - 0.5) * (kind === "fireworks" ? 8 : 1.2),
      vy: kind === "fireworks" ? (Math.random() - 0.5) * 8 : 1.5 + Math.random() * 3,
      life: 60 + Math.random() * 40,
      color: kind === "fireworks"
        ? ["#ffd166", "#e63946", "#2ec4b6", "#fff"][i % 4]
        : "#ffffff"
    });
  }
}

function updateFx() {
  fctx.clearRect(0, 0, fx.width, fx.height);
  particles = particles.filter((p) => p.life > 0);
  for (const p of particles) {
    p.x += p.vx;
    p.y += p.vy;
    if (p.kind === "fireworks") {
      p.vy += 0.12;
      p.life -= 1.4;
    } else {
      p.life -= 0.6;
    }
    fctx.globalAlpha = Math.max(0, Math.min(1, p.life / 40));
    fctx.fillStyle = p.color;
    fctx.beginPath();
    fctx.arc(p.x, p.y, p.kind === "fireworks" ? 3.5 : 3, 0, Math.PI * 2);
    fctx.fill();
  }
  fctx.globalAlpha = 1;
}

function mouthOpenScore(blendshapes) {
  if (!blendshapes || !blendshapes.length) return 0;
  const cats = blendshapes[0].categories || [];
  const jaw = cats.find((c) => c.categoryName === "jawOpen");
  return jaw ? jaw.score : 0;
}

function loop() {
  if (!running) return;
  raf = requestAnimationFrame(loop);
  if (!faceLandmarker || video.readyState < 2) return;
  const now = performance.now();
  if (video.currentTime === lastVideoTime) {
    updateFx();
    return;
  }
  lastVideoTime = video.currentTime;
  const result = faceLandmarker.detectForVideo(video, now);
  octx.clearRect(0, 0, overlay.width, overlay.height);
  // Mirror drawing to match selfie preview (CSS object-fit cover; canvas matches video pixels)
  octx.save();
  octx.scale(-1, 1);
  octx.translate(-overlay.width, 0);
  drawBackdrop(octx);
  if (result.faceLandmarks && result.faceLandmarks[0]) {
    drawLook(octx, result.faceLandmarks[0], currentLook);
    const open = mouthOpenScore(result.faceBlendshapes);
    if (open > 0.45 && mouthCooldown <= 0) {
      spawnEffect(Math.random() > 0.5 ? "snow" : "fireworks");
      mouthCooldown = 45;
      statusPill.textContent = "哇！特效出現啦";
    }
  }
  octx.restore();
  if (mouthCooldown > 0) mouthCooldown -= 1;
  updateFx();
}

async function enterBooth(look) {
  currentLook = look;
  showScreen("booth");
  try {
    if (!faceLandmarker) await initFaceLandmarker();
    await startCamera();
    await requestWakeLock();
    running = true;
    loop();
  } catch (err) {
    console.error(err);
    statusPill.textContent = "相機失敗";
    showToast("請允許相機權限，並用 Safari／HTTPS 開啟");
  }
}

function capturePhoto() {
  if (!video.videoWidth) {
    showToast("相機未就緒");
    return;
  }
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext("2d");
  // selfie mirror for natural save
  ctx.translate(canvas.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // overlays are already mirrored in display; redraw unmirrored from current buffers carefully:
  // take displayed overlay/fx by flipping them back into photo space
  ctx.save();
  ctx.translate(canvas.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(overlay, 0, 0);
  ctx.drawImage(fx, 0, 0);
  ctx.restore();

  // stamp banner
  ctx.fillStyle = "rgba(11,29,58,.78)";
  ctx.fillRect(0, canvas.height - 90, canvas.width, 90);
  ctx.fillStyle = "#ffd166";
  ctx.font = "bold 42px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("完成！可以蓋印換禮物", canvas.width / 2, canvas.height - 35);

  const url = canvas.toDataURL("image/png");
  resultImg.src = url;
  btnSave.href = url;
  btnSave.download = `xmas-elf-${Date.now()}.png`;
  showScreen("result");
  running = false;
  cancelAnimationFrame(raf);
}

function resetToAttract() {
  stopCamera();
  particles = [];
  showScreen("attract");
}

// Events
document.getElementById("btn-start").addEventListener("click", () => showScreen("pick"));
document.getElementById("btn-pick-back").addEventListener("click", () => showScreen("attract"));
document.querySelectorAll(".look-btn").forEach((btn) => {
  btn.addEventListener("click", () => enterBooth(btn.dataset.look));
});
document.getElementById("btn-change").addEventListener("click", () => {
  stopCamera();
  showScreen("pick");
});
document.getElementById("btn-shutter").addEventListener("click", capturePhoto);
document.getElementById("btn-fx").addEventListener("click", () => {
  spawnEffect(Math.random() > 0.45 ? "fireworks" : "snow");
  statusPill.textContent = "特效！";
});
document.getElementById("btn-next").addEventListener("click", resetToAttract);

window.addEventListener("resize", () => {
  if (stream) resizeCanvases();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") requestWakeLock();
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

showScreen("attract");
