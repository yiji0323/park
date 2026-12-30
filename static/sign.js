"use strict";
async function updateSign() {
  try {
    let data;
    if (window.demoApi) data = await window.demoApi("/api/status");
    else {
      const response = await fetch("/api/status", {cache:"no-store"});
      if (!response.ok) throw new Error("伺服器未回應");
      data = await response.json();
    }
    document.getElementById("sign-remaining").textContent = data.remaining;
    document.getElementById("sign-meter").style.width = `${Math.round(data.remaining/data.capacity*100)}%`;
    const label = document.getElementById("sign-status");
    label.textContent = data.remaining ? `目前有 ${data.remaining} / ${data.capacity} 個空位 · 歡迎入場` : "車位已滿 · 請稍候";
    label.classList.toggle("full", !data.remaining);
  } catch {
    document.getElementById("sign-status").textContent = "連線中斷，暫停顯示車位資訊";
  }
}
updateSign();
setInterval(updateSign, 3000);
