"""可選的實體攝影機車牌辨識；僅在安裝 requirements-ocr.txt 後啟用。"""
from __future__ import annotations
from threading import Lock
from parking import normalize_plate, ParkingError

_reader = None
_reader_lock = Lock()


def recognize_image_bytes(data: bytes) -> dict:
    global _reader
    try:
        import cv2
        import numpy as np
        import easyocr
    except ImportError as exc:
        raise ParkingError("尚未安裝車牌辨識套件。請先執行 pip install -r requirements-ocr.txt", 503) from exc

    frame = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
    if frame is None:
        raise ParkingError("無法讀取影像，請改用 JPG / PNG 圖片")
    if frame.shape[0] * frame.shape[1] > 12_000_000:
        raise ParkingError("圖片解析度過高，請降低至 1200 萬畫素以下")

    with _reader_lock:
        if _reader is None:
            # 初次使用會下載 OCR 模型；預設 CPU 相容，不需 NVIDIA CUDA。
            _reader = easyocr.Reader(["en"], gpu=False)
        # 加入 allowlist 降低中文及特殊符號干擾。
        results = _reader.readtext(frame, detail=1,
                                   allowlist="ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-",
                                   paragraph=False)

    candidates = []
    for item in results:
        raw_text = item[1]
        confidence = float(item[2])
        try:
            plate = normalize_plate(raw_text)
        except ParkingError:
            continue
        candidates.append({"plate": plate, "raw": raw_text,
                           "confidence": round(confidence, 3)})

    if not candidates:
        raise ParkingError("沒有辨識出有效車牌。請將車牌置於畫面中央、保持清晰，或手動輸入", 422)
    candidates.sort(key=lambda x: x["confidence"], reverse=True)
    return {"plate": candidates[0]["plate"], "confidence": candidates[0]["confidence"],
            "candidates": candidates[:5],
            "warning": "OCR 可能誤判，入場／離場前務必確認車牌文字"}
