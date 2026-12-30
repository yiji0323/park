"use strict";
// Only loaded on GitHub Pages. No parking data is sent to a server.
(() => {
  const key = "park.yiji0323.v1";
  const pricing = {free_minutes:30, unit_minutes:30, unit_price:15};
  function fail(message, status=400) {
    throw Object.assign(new Error(message), {status});
  }
  function normalize(value) {
    const plate = (value || "").toUpperCase().replace(/[\s-]/g, "");
    if (!/^(?=.*[A-Z])(?=.*\d)[A-Z0-9]{5,8}$/.test(plate)) fail("請輸入 5～8 碼英數車牌，例如 ABC-1234");
    return plate;
  }
  function load() {
    return JSON.parse(localStorage.getItem(key)) || {active:{}, history:[], events:[], blacklist:[]};
  }
  let workerPromise;
  async function prepareOCR() {
    await new Promise((resolve,reject)=>{
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js";
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
    const worker = await Tesseract.createWorker("eng", 1);
    await worker.setParameters({tessedit_char_whitelist:"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-", tessedit_pageseg_mode:"7"});
    return worker;
  }
  async function recognize(file) {
    if (!file || file.size > 5242880) fail("請選擇 5 MB 以內的圖片");
    let data;
    try {
      workerPromise ||= prepareOCR();
      const worker = await workerPromise;
      ({data} = await worker.recognize(file));
    } catch {
      workerPromise = null;
      fail("無法載入辨識模型或讀取圖片，請檢查網路或手動輸入",503);
    }
    let plate;
    try { plate = normalize(data.text); }
    catch { fail("未讀到有效車牌，請讓車牌填滿綠框或手動輸入",422); }
    return {plate, confidence:data.confidence/100, blocked:load().blacklist.some(b=>b.plate===plate)};
  }
  function handle(url, opts) {
    const db = load();
    const {active, history, blacklist, events} = db;
    const now = new Date().toISOString();
    const {pathname:path, searchParams} = new URL(url, location.href);
    const body = opts.body ? JSON.parse(opts.body) : {};
    function save(result) {
      try { localStorage.setItem(key, JSON.stringify(db)); }
      catch { fail("無法儲存，請確認瀏覽器允許網站儲存資料"); }
      return result;
    }
    const spaces = Array.from({length:8}, (_,i)=>{
      const car = Object.values(active).find(r=>r.slot===i+1);
      return {number:i+1, occupied:!!car, plate:car?.plate || null};
    });
    const free = spaces.filter(s=>!s.occupied);
    if (path==="/api/status") return {capacity:8, remaining:free.length, occupied:8-free.length, spaces, events, pricing};
    if (path==="/api/history") return {records:history};
    if (path==="/api/blacklist" && !opts.method) return {records:blacklist};
    const plate = normalize(opts.method==="DELETE" ? path.split("/").pop() : body.plate || searchParams.get("plate"));
    const index = blacklist.findIndex(b=>b.plate===plate);
    if (path.startsWith("/api/blacklist/") && opts.method==="DELETE") {
      if (index<0) fail("車牌不在黑名單",404);
      blacklist.splice(index,1);
      return save({plate});
    }
    if (path==="/api/blacklist") {
      if (index>=0) fail("車牌已在黑名單",409);
      blacklist.unshift({plate, reason:(body.reason||"").trim(), created_at:now});
      return save({plate});
    }
    function event(type, slot, fee=null) {
      events.unshift({type, slot, plate, fee, timestamp:now});
      events.length = Math.min(events.length,12);
    }
    const car = active[plate];
    if (path==="/api/entry") {
      if (car) fail("車輛已在場內",409);
      if (index>=0) fail(plate+" 在黑名單中，禁止入場",403);
      if (!free.length) fail("停車場已滿",409);
      const record = {plate,slot:free[0].number,entry_at:new Date(Date.parse(now)-(body.minutes_ago||0)*60000).toISOString()};
      active[plate] = record;
      history.unshift(record);
      history.length = Math.min(history.length,50);
      event("entry",record.slot);
      return save({record});
    }
    if (!car) fail("找不到停放中的車牌 "+plate,404);
    const minutes = Math.max(0,Math.ceil((Date.parse(now)-Date.parse(car.entry_at))/60000));
    const fee = Math.ceil(Math.max(0,minutes-30)/30)*15;
    const estimate = {...car, duration_minutes:minutes, fee};
    if (path==="/api/estimate") return {estimate};
    if (path!=="/api/exit") fail("未知操作");
    const receipt = {...estimate,exit_at:now,paid:true};
    const row = history.find(r=>r.plate===plate && !r.exit_at);
    if (row) Object.assign(row,receipt);
    else { history.unshift(receipt); history.pop(); }
    delete active[plate];
    event("exit",car.slot,fee);
    return save({receipt});
  }
  window.demoApi = async (url,opts={})=>{
    if (url==="/api/recognize") return recognize(opts.body.get("image"));
    if (opts.method && navigator.locks) return navigator.locks.request(key,()=>handle(url,opts));
    return handle(url,opts);
  };
})();
