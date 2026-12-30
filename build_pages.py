"""Generate GitHub Pages entry points from the Flask templates."""
from pathlib import Path
import re

root = Path(__file__).resolve().parent
for name in ("index.html", "sign.html"):
    page = (root / "templates" / name).read_text(encoding="utf8")
    page = re.sub(r"{{ url_for\('static', filename='([^']+)'\) }}", r"static/\1", page)
    page = page.replace("</head>", '<script src="static/demo.js?v=2"></script></head>')
    for script in ("app.js", "blacklist.js"):
        page = page.replace(f'static/{script}"', f'static/{script}?v=3"')
    page = page.replace('href="/sign"', 'href="sign.html"').replace('href="/"', 'href="index.html"')
    page = page.replace("本機即時系統", "線上體驗版").replace("設定於 config.py", "模擬停車場")
    page = page.replace("攝影機辨識車牌，虛擬模擬入場、計費、付款與車位釋放。", "資料只存在此瀏覽器。請使用測試車牌，例如 ABC-1234。")
    page = page.replace("SQLite", "瀏覽器儲存").replace("Flask · 瀏覽器儲存 · EasyOCR", "GitHub Pages · 瀏覽器儲存 · Tesseract.js")
    page = page.replace("資料每 3 秒同步更新", "此瀏覽器的資料每 3 秒更新")
    (root / name).write_text(page, encoding="utf8")
