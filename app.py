"""Flask REST API 與頁面。網頁由 Flask 提供；請勿直接雙擊 HTML 檔。"""
from flask import Flask, jsonify, render_template, request
from parking import ParkingLot, ParkingError
from ocr import recognize_image_bytes
import config

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 5 * 1024 * 1024
lot = ParkingLot(config.DB_PATH, capacity=config.CAPACITY,
                 free_minutes=config.FREE_MINUTES,
                 unit_minutes=config.BILLING_UNIT_MINUTES,
                 unit_price=config.BILLING_UNIT_PRICE)


@app.errorhandler(ParkingError)
def parking_error(error):
    return jsonify({"ok": False, "error": str(error)}), error.status_code


@app.errorhandler(413)
def large_image(error):
    return jsonify({"ok": False, "error": "圖片超過 5 MB，請縮小後重新上傳"}), 413


@app.get("/")
def index():
    return render_template("index.html")


@app.get("/sign")
def sign():
    return render_template("sign.html")


@app.get("/api/status")
def status():
    return jsonify({"ok": True, **lot.status()})


@app.get("/api/history")
def history():
    return jsonify({"ok": True, "records": lot.history()})


@app.get("/api/blacklist")
def blacklist():
    return jsonify(ok=True, records=lot.blocked_vehicles())


@app.post("/api/blacklist")
def block_vehicle():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        raise ParkingError("請提供車牌與選填原因")
    plate = lot.block(payload.get("plate", ""), payload.get("reason", ""))
    return jsonify(ok=True, plate=plate), 201


@app.delete("/api/blacklist/<plate>")
def unblock_vehicle(plate):
    return jsonify(ok=True, plate=lot.unblock(plate))


@app.post("/api/entry")
def entry():
    payload = request.get_json(silent=True) or {}
    result = lot.enter(payload.get("plate", ""), payload.get("minutes_ago", 0))
    return jsonify({"ok": True, "message": "入場成功", "record": result}), 201


@app.get("/api/estimate")
def estimate():
    result = lot.estimate(request.args.get("plate", ""))
    return jsonify({"ok": True, "estimate": result})


@app.post("/api/exit")
def exit_vehicle():
    payload = request.get_json(silent=True) or {}
    result = lot.exit(payload.get("plate", ""))
    return jsonify({"ok": True, "message": "已模擬完成繳費並離場", "receipt": result})


@app.post("/api/recognize")
def recognize():
    upload = request.files.get("image")
    if upload is None:
        raise ParkingError("請上傳攝影機截圖或車牌圖片")
    result = recognize_image_bytes(upload.read())
    return jsonify({"ok": True, **result, "blocked": lot.is_blocked(result["plate"])})


if __name__ == "__main__":
    print("\n管理介面：http://127.0.0.1:5000")
    print("對外看板：http://127.0.0.1:5000/sign\n")
    app.run(host="127.0.0.1", port=5000, debug=True, use_reloader=False)
