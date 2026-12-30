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
  // Find isolated dark glyphs. A phone bezel tends to be a single wide component.
  function glyphs(pixels,w,h) {
    const dark = new Uint8Array(w*h);
    const queue = new Int32Array(w*h);
    let lo=255, hi=0;
    for (let i=0; i<dark.length; i++) {
      const v=(pixels[4*i]+2*pixels[4*i+1]+pixels[4*i+2])>>2;
      dark[i]=v;
      lo=Math.min(lo,v);
      hi=Math.max(hi,v);
    }
    if (hi-lo<55) return [];
    const threshold=lo+(hi-lo)*.47;
    for (let i=0;i<dark.length;i++) dark[i]=Number(dark[i]<threshold);
    const boxes=[];
    for (let start=0;start<dark.length;start++) {
      if (!dark[start]) continue;
      let left=w,right=0,top=h,bottom=0,n=1;
      queue[0]=start;
      dark[start]=0;
      for(let j=0;j<n;j++) {
        const p=queue[j], x=p%w, y=Math.floor(p/w);
        left=Math.min(left,x);right=Math.max(right,x);
        top=Math.min(top,y);bottom=Math.max(bottom,y);
        for(const q of [x?p-1:-1,x<w-1?p+1:-1,p-w,p+w]) {
          if (dark[q]) {dark[q]=0;queue[n++]=q;}
        }
      }
      const height=bottom-top+1,width=right-left+1;
      if (height>=Math.max(14,h*.08) && width>=height*.09 && width<=height*.94 &&
          n>width*height*.12 && left>0 && right<w-1 && top>0 && bottom<h-1) {
        boxes.push({left,top,width,height});
      }
    }
    const candidates=boxes.sort((a,b)=>b.height-a.height).slice(0,60);
    for(const ref of candidates) {
      const row=candidates.filter(b=>Math.abs(b.height-ref.height)<ref.height*.22 &&
        Math.abs(b.top-ref.top)<ref.height*.32).sort((a,b)=>a.left-b.left);
      if (row.length>=5 && row.length<=8 && row.slice(1).every((b,i)=>{
        const gap=b.left-row[i].left-row[i].width;
        return gap>=-ref.height*.06 && gap<ref.height*.85;
      })) return row;
    }
    return [];
  }
  async function cleanPlate(file) {
    const image=await createImageBitmap(file);
    const source=document.createElement("canvas");
    const scale=Math.min(1,1280/image.width,800/image.height);
    const w=source.width=Math.round(image.width*scale);
    const h=source.height=Math.round(image.height*scale);
    const ctx=source.getContext("2d");
    ctx.drawImage(image,0,0,w,h);
    image.close();
    const row=glyphs(ctx.getImageData(0,0,w,h).data,w,h);
    if (!row.length) return null;
    // Straighten the baseline, widen condensed characters and add a white margin.
    const out=document.createElement("canvas");
    out.width=24+row.length*43;
    out.height=80;
    const dest=out.getContext("2d");
    dest.fillStyle="white";
    dest.fillRect(0,0,out.width,out.height);
    dest.filter="grayscale(1) contrast(220%)";
    row.forEach((b,i)=>{
      const width=Math.min(38,Math.round(84*b.width/b.height));
      dest.drawImage(source,b.left,b.top,b.width,b.height,12+i*43+(43-width)/2,12,width,56);
    });
    return {out,count:row.length};
  }
  async function recognize(file) {
    if (!file || file.size > 5242880) fail("請選擇 5 MB 以內的圖片");
    let data;
    try {
      workerPromise ||= prepareOCR();
      const worker = await workerPromise;
      const cleaned = await cleanPlate(file);
      if (cleaned) {
        ({data} = await worker.recognize(cleaned.out, {}, {text:true,blocks:true}));
        const symbols = (data.blocks || []).flatMap(b=>b.paragraphs)
          .flatMap(p=>p.lines).flatMap(l=>l.words).flatMap(w=>w.symbols);
        // Word scores can be zero for non-dictionary strings. Use actual glyph
        // scores only when every detected character has one corresponding symbol.
        if (symbols.length===cleaned.count && symbols.every(s=>Number.isFinite(s.confidence)) &&
            symbols.map(s=>s.text).join("")===data.text.replace(/\s/g,"")) {
          data.confidence=symbols.reduce((sum,s)=>sum+s.confidence,0)/symbols.length;
        }
      }
      if (!data || !/^(?=.*[A-Z])(?=.*\d)[A-Z0-9]{5,8}$/.test(data.text.replace(/[\s-]/g,""))) {
        ({data} = await worker.recognize(file));
      }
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
