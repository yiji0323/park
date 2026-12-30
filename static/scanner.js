"use strict";

// Map the visible guide through the video's centered object-fit: cover.
function sourceRect(width, height, view, guide) {
  if (!guide) return [0, 0, width, height];
  const scale = Math.max(view.width / width, view.height / height);
  return [
    width / 2 + (guide.left - view.left - view.width / 2) / scale,
    height / 2 + (guide.top - view.top - view.height / 2) / scale,
    guide.width / scale, guide.height / scale
  ].map(Math.round);
}

class PlateScanner {
  constructor() {
    this.samples = [];
    this.recent = new Map();
  }
  remember(plate, now = Date.now()) {
    this.recent.set(plate, now + 30000);
  }
  observe(result, now = Date.now()) {
    for (const [plate, until] of this.recent) {
      if (until <= now) this.recent.delete(plate);
    }
    this.samples.push(result);
    if (this.samples.length > 3) this.samples.shift();
    if (!result) return {message: "未讀到車牌，請調整位置"};
    const {plate, confidence} = result;
    if (this.recent.has(plate)) return {message: plate + " 剛處理過，等待其他車牌"};
    if (confidence < 0.6) return {message: plate + " 信心偏低，請調整角度"};
    const matches = this.samples.filter(s => s?.plate === plate && s.confidence >= 0.6);
    if (matches.length < 2) return {message: plate + " 已讀到一次，正在比對"};
    const average = matches.reduce((sum, s) => sum + s.confidence, 0) / matches.length;
    if (average < 0.7) return {message: plate + " 平均信心不足，繼續比對"};
    return {plate, confidence: average};
  }
}
