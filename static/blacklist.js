"use strict";
{
  const form = byId("block-form");
  const list = byId("block-list");
  const feedback = byId("block-feedback");
  let version = 0;

  function notifyBlock(message, error = false) {
    feedback.className = error ? "error" : "";
    feedback.textContent = message;
  }

  async function loadBlocks() {
    const id = ++version;
    try {
      const {records} = await api("/api/blacklist");
      if (id !== version) return;
      byId("block-count").textContent = records.length + " 輛";
      list.innerHTML = records.map(r =>
        `<tr><td><b>${safeText(r.plate)}</b></td><td>${safeText(r.reason || "—")}</td>
        <td>${fullDateText(r.created_at)}</td><td><button type="button" class="text-button"
        data-plate="${safeText(r.plate)}">解除限制</button></td></tr>`
      ).join("") || '<tr><td colspan="4">目前沒有列入黑名單的車輛</td></tr>';
    } catch (err) {
      if (id === version) notifyBlock("名單更新失敗，請重新整理。" + err.message, true);
    }
  }

  form.addEventListener("submit", async ev => {
    ev.preventDefault();
    const plate = byId("block-plate").value;
    const reason = byId("block-reason").value;
    const button = form.querySelector("button");
    button.disabled = true;
    try {
      const result = await api("/api/blacklist", jsonPost({plate, reason}));
      if (plate === byId("block-plate").value && reason === byId("block-reason").value) form.reset();
      notifyBlock(result.plate + " 已加入黑名單");
      updateAccessNotice(result.plate, true);
      await loadBlocks();
    } catch (err) { notifyBlock(err.message, true); }
    finally { button.disabled = false; }
  });

  list.addEventListener("click", async ev => {
    const plate = ev.target.dataset.plate;
    if (!plate || !confirm("確定解除 " + plate + " 的入場限制？")) return;
    ev.target.disabled = true;
    try {
      await api("/api/blacklist/" + encodeURIComponent(plate), {method:"DELETE"});
      scanner.recent.delete(plate);
      updateAccessNotice(plate, false);
      notifyBlock(plate + " 已解除入場限制");
    } catch (err) { notifyBlock(err.message, true); }
    finally { ev.target.disabled = false; await loadBlocks(); }
  });
  window.addEventListener("focus", loadBlocks);
  byId("refresh-btn").addEventListener("click", loadBlocks);
  loadBlocks();
}
