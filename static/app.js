"use strict";

const byId = (id) => document.getElementById(id);
let stream = null;
let toastTimer;
let busyOCR = false;

function safeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"})[char]);
}
function dateText(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("zh-TW", {timeZone:"Asia/Taipei", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hour12:false}).format(d);
}
function fullDateText(value) {
  return new Intl.DateTimeFormat("zh-TW", {timeZone:"Asia/Taipei", dateStyle:"medium", timeStyle:"medium", hour12:false}).format(new Date(value));
}
function duration(minutes) {
  if (minutes === null || minutes === undefined) return "—";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h ? h + " 小時 " : ""}${m} 分鐘`;
}
function price(n) { return `NT$ ${Number(n).toLocaleString("zh-TW")}`; }
function showToast(message, error=false) {
  const el = byId("toast");
  el.textContent = message;
  el.className = `toast show ${error ? "error" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.className="toast", 4500);
}
async function api(url, options={}) {
  if (window.demoApi) return window.demoApi(url, options);
  let response;
  try { response = await fetch(url, options); }
  catch (e) { throw new Error("無法連接 Python 伺服器，請確認 app.py 正在執行"); }
  let result;
  try { result = await response.json(); }
  catch { throw new Error(`伺服器回傳異常（HTTP ${response.status}）`); }
  if (!response.ok || !result.ok) throw Object.assign(new Error(result.error || "操作失敗"), {status:response.status});
  return result;
}
function jsonPost(body) { return {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)}; }

function renderStatus(data) {
  byId("remaining").textContent = data.remaining;
  byId("capacity").textContent = data.capacity;
  byId("occupied").textContent = data.occupied;
  byId("free-meter").style.width = `${Math.round(data.remaining / data.capacity * 100)}%`;
  const {free_minutes, unit_minutes, unit_price} = data.pricing;
  byId("rate").textContent = `$${unit_price}`;
  byId("rate-desc").textContent = `前 ${free_minutes} 分免費，之後每 ${unit_minutes} 分鐘`;
  const slots = byId("slots");
  slots.innerHTML = data.spaces.map(s => `<div class="slot ${s.occupied ? "taken" : ""}"><span class="slot-title">車位 ${String(s.number).padStart(2,"0")}</span><strong>${s.occupied ? "🚘" : "P"}</strong><span class="slot-bottom">${s.occupied ? safeText(s.plate) : "空位"}</span></div>`).join("");
  const events = byId("events");
  events.innerHTML = data.events.length ? data.events.map(e=>`<div class="event"><span class="event-bubble ${e.type}">${e.type==="entry" ? "↘" : "↗"}</span><div class="event-info"><strong>${safeText(e.plate)} ${e.type === "entry" ? "入場" : "離場"}</strong><small>車位 ${e.slot}${e.fee !== null ? ` · 收費 ${price(e.fee)}` : ""}</small></div><time>${dateText(e.timestamp)}</time></div>`).join("") : '<span class="muted">本次啟動後尚無操作紀錄（完整紀錄見下方資料表）</span>';
}
function renderHistory(items) {
  byId("history-body").innerHTML = items.length ? items.map(r => `<tr><td><b>${safeText(r.plate)}</b></td><td>${r.slot}</td><td>${dateText(r.entry_at)}</td><td>${dateText(r.exit_at)}</td><td>${duration(r.duration_minutes)}</td><td>${r.fee == null ? "—" : price(r.fee)}</td><td><span class="status-pill ${r.exit_at ? "finished" : "inside"}">${r.exit_at ? "已離場" : "停放中"}</span></td></tr>`).join("") : '<tr><td colspan="7">目前沒有資料，請先登記一輛車入場。</td></tr>';
}
async function refresh() {
  try {
    const [status, history] = await Promise.all([api("/api/status"), api("/api/history")]);
    renderStatus(status);
    renderHistory(history.records);
  } catch(err) { showToast(err.message, true); }
}

byId("entry-form").addEventListener("submit", async (ev)=> {
  ev.preventDefault();
  pauseScanning();
  const button = ev.currentTarget.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const minutes_ago = Number(byId("demo-time").value);
    const result = await api("/api/entry", jsonPost({plate:byId("entry-plate").value, minutes_ago}));
    showToast(`${result.record.plate} 入場成功，分配至 ${result.record.slot} 號車位`);
    scanner.remember(result.record.plate);
    report(result.record.plate + " 已入場，車位 " + result.record.slot + " 號");
    announce("入場成功，請前往第" + result.record.slot + "號車位");
    byId("entry-plate").value = "";
    await refresh();
  } catch(err) {
    showToast(err.message, true);
    report(err.message);
    if (err.status === 403) announce("黑名單車輛，禁止入場");
    if (err.status === 409) announce(err.message);
  }
  finally { button.disabled = false; }
});

function estimateHTML(e) {
  return `<div class="estimate-grid"><div><span>停放車位</span><strong>${e.slot} 號</strong></div><div><span>停留時間</span><strong>${duration(e.duration_minutes)}</strong></div></div><div class="estimate-fee"><span>預估應付金額</span><strong>${price(e.fee)}</strong></div><small>入場時間：${dateText(e.entry_at)} · 實際金額以離場時重新計算為準</small>`;
}
byId("estimate-btn").addEventListener("click", async () => {
  const plate = byId("exit-plate").value.trim();
  if (!plate) { showToast("請先填入要查詢的車牌", true); return; }
  try {
    const result = await api(`/api/estimate?plate=${encodeURIComponent(plate)}`);
    if (byId("exit-plate").value.trim() === plate) {
      byId("estimate-output").innerHTML = estimateHTML(result.estimate);
      announce("預估停車費" + result.estimate.fee + "元");
    }
  } catch(err) { showToast(err.message, true); }
});

byId("exit-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  pauseScanning();
  const button = ev.currentTarget.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const result = await api("/api/exit", jsonPost({plate:byId("exit-plate").value}));
    const r = result.receipt;
    scanner.remember(r.plate);
    report(r.plate + " 已離場，車位已釋放");
    announce("已模擬支付" + r.fee + "元，離場成功");
    byId("receipt-body").innerHTML = `<div class="receipt-row"><span>車牌</span><strong>${safeText(r.plate)}</strong></div><div class="receipt-row"><span>停放車位</span><strong>${r.slot} 號</strong></div><div class="receipt-row"><span>入場時間</span><strong>${fullDateText(r.entry_at)}</strong></div><div class="receipt-row"><span>離場時間</span><strong>${fullDateText(r.exit_at)}</strong></div><div class="receipt-row"><span>停留時間</span><strong>${duration(r.duration_minutes)}</strong></div><div class="receipt-total"><span>模擬已支付</span><strong>${price(r.fee)}</strong></div>`;
    byId("receipt").showModal();
    byId("exit-plate").value = "";
    byId("estimate-output").innerHTML = '<span class="muted">尚未查詢費用</span>';
    showToast(`${r.plate} 已完成模擬付款，車位已釋放`);
    await refresh();
  } catch(err) { showToast(err.message, true); }
  finally { button.disabled=false; }
});
byId("close-receipt").addEventListener("click", () => byId("receipt").close());
byId("refresh-btn").addEventListener("click", refresh);

let openingCamera;
async function startCamera() {
  if (stream) return;
  if (openingCamera) return openingCamera;
  openingCamera = openStream();
  try { await openingCamera; }
  finally { openingCamera = null; }
}
let cameraSession = 0;
async function openStream() {
  const session = cameraSession;
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("此頁面無法使用攝影機，請用 http://127.0.0.1:5000 開啟並允許攝影機權限");
  const device = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}, width:{ideal:1280}, height:{ideal:720}}, audio:false});
  if (session !== cameraSession) {
    device.getTracks().forEach(t=>t.stop());
    return;
  }
  stream = device;
  stream.getVideoTracks()[0].addEventListener("ended", stopCamera, {once:true});
  byId("camera").srcObject = stream;
  byId("camera-frame").classList.add("is-on");
  byId("camera-toggle").textContent = "停止攝影機";
}
function stopCamera() {
  cameraSession++;
  pauseScanning();
  stream?.getTracks().forEach(t=>t.stop());
  stream = null;
  byId("camera").srcObject = null;
  byId("camera-frame").classList.remove("is-on");
  byId("camera-toggle").textContent = "啟動攝影機";
}
byId("camera-toggle").addEventListener("click", async()=> {
  if (stream) { stopCamera(); return; }
  byId("camera-toggle").disabled = true;
  try { await startCamera(); } catch(err) { showToast(`攝影機啟動失敗：${err.message}`, true); }
  finally { byId("camera-toggle").disabled = false; }
});
const scanner = new PlateScanner();
const autoButton = byId("auto-scan");
const voice = byId("voice");
const manualButtons = ["scan-entry","scan-exit","upload-scan"].map(byId);
let automatic = false;
let generation = 0;
let timer;

function announce(text) {
  if (!voice.checked || !window.speechSynthesis) return;
  try {
    speechSynthesis.cancel();
    const speech = new SpeechSynthesisUtterance(text);
    speech.lang = "zh-TW";
    speechSynthesis.speak(speech);
  } catch { showToast("瀏覽器無法播報語音", true); }
}
voice.disabled = !window.speechSynthesis;
voice.onchange = () => voice.checked ? announce("語音播報已開啟") : speechSynthesis.cancel();

function updateAccessNotice(plate, blocked) {
  pauseScanning();
  const message = plate + (blocked ? " 已加入黑名單" : " 已解除入場限制");
  report(message);
  showToast(message);
}
function report(message, confidence, average=false) {
  byId("scan-message").textContent = message;
  const badge = byId("confidence");
  badge.className = confidence == null ? "" : confidence >= .85 ? "high" : confidence >= .6 ? "medium" : "low";
  badge.textContent = (average ? "平均信心值 " : "信心值 ") +
    (confidence == null ? "—" : Math.round(confidence * 100) + "%");
}
function controls() {
  for (const button of manualButtons) button.disabled = automatic || busyOCR;
  autoButton.disabled = busyOCR && !automatic;
  autoButton.textContent = automatic ? "暫停連續辨識" : "開始連續辨識";
  autoButton.setAttribute("aria-pressed", String(automatic));
}
function pauseScanning() {
  generation++;
  clearTimeout(timer);
  scanner.samples.length = 0;
  if (automatic || busyOCR) report("辨識已暫停");
  automatic = false;
  controls();
}
function resetEstimate() {
  byId("estimate-output").textContent = "尚未查詢費用";
}
byId("exit-plate").addEventListener("input", resetEstimate);
for (const field of ["entry-plate", "exit-plate"]) {
  byId(field).addEventListener("input", () => {
    if (automatic || busyOCR) pauseScanning();
  });
}
byId("crop").onchange = () => {
  pauseScanning();
  byId("camera-frame").classList.toggle("full-frame", !byId("crop").checked);
};

async function snapshot(id) {
  const video = byId("camera");
  for (let n=0; n<50 && video.readyState<2 && id===generation; n++) {
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  if (id !== generation) return;
  if (!stream || video.readyState<2) throw new Error("攝影機畫面尚未準備完成");
  const guide = byId("crop").checked ? document.querySelector(".scan-box").getBoundingClientRect() : null;
  const rect = sourceRect(video.videoWidth, video.videoHeight, video.getBoundingClientRect(), guide);
  const canvas = document.createElement("canvas");
  canvas.width = rect[2];
  canvas.height = rect[3];
  canvas.getContext("2d").drawImage(video, ...rect, 0, 0, canvas.width, canvas.height);
  return new Promise(resolve=>canvas.toBlob(resolve, "image/jpeg", .92));
}

async function captureAndScan(target, file=null) {
  if (busyOCR || (target !== "auto" && automatic)) return;
  const id = generation;
  const auto = target === "auto";
  busyOCR = true;
  controls();
  try {
    if (!file) await startCamera();
    if (id !== generation) return;
    const blob = file || await snapshot(id);
    if (id !== generation) return;
    if (!blob) throw new Error("截圖失敗");
    const data = new FormData();
    data.append("image", blob, "plate.jpg");
    if (!auto) report("正在辨識…");
    let result;
    try {
      result = await api("/api/recognize", {method:"POST", body:data});
    } catch(err) {
      if (!auto || err.status !== 422) throw err;
      result = null;
    }
    if (id !== generation) return;
    const blocked = result?.blocked;
    if (auto) {
      const vote = scanner.observe(result);
      if (!vote.plate) return report(vote.message, result?.confidence);
      result = vote;
      const status = await api("/api/status");
      if (id !== generation) return;
      target = status.spaces.some(s=>s.plate===result.plate) ? "exit" : "entry";
    }
    if (target === "entry" && blocked) {
      pauseScanning();
      const warning = result.plate + " 在黑名單中，禁止入場";
      report(warning, result.confidence, auto);
      showToast(warning, true);
      announce("黑名單車輛，禁止入場");
      return;
    }
    const field = byId(target + "-plate");
    const label = target === "entry" ? "入場" : "離場";
    if (auto) {
      pauseScanning();
      if (field.value.trim()) return report(result.plate + " 應" + label + "，欄位已有內容，請先核對", result.confidence, true);
      scanner.remember(result.plate);
    }
    if (target === "exit") resetEstimate();
    field.value = result.plate;
    field.focus();
    const message = result.plate + " 已填入" + label + "欄位，" +
      (result.confidence < .6 ? "信心偏低，請仔細核對" : "請核對");
    report(message, result.confidence, auto);
    showToast(message);
    announce("已填入" + label + "欄位，請核對車牌");
  } catch(err) {
    if (id !== generation) return;
    pauseScanning();
    report(err.message);
    showToast(err.message, true);
  } finally {
    busyOCR = false;
    controls();
    if (automatic && id === generation) timer = setTimeout(()=>captureAndScan("auto"), 900);
  }
}
autoButton.onclick = () => {
  if (automatic) return pauseScanning();
  automatic = true;
  report("正在連續辨識…");
  captureAndScan("auto");
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden && automatic) pauseScanning();
});
byId("scan-entry").addEventListener("click", ()=>captureAndScan("entry"));
byId("scan-exit").addEventListener("click", ()=>captureAndScan("exit"));
byId("upload-scan").addEventListener("click", async()=> {
  const file = byId("image-upload").files?.[0];
  if (!file) { showToast("請先選擇一張車牌照片", true); return; }
  await captureAndScan(byId("upload-target").value, file);
});
window.addEventListener("pagehide", stopCamera);
refresh();
setInterval(refresh, 3000);
