# 智慧停車場管理系統｜資料結構課程作業

**[開啟管理頁](https://yiji0323.github.io/park/)**　·　[開啟車位看板](https://yiji0323.github.io/park/sign.html)　·　[下載完整原始碼（ZIP）](https://github.com/yiji0323/park/archive/refs/heads/main.zip)

本作業以車牌管理車輛入場、車位分配、停車計費及離場。車牌可手動輸入、上傳照片或用攝影機辨識。繳費為模擬操作，不會實際扣款。

**驗收功能**可直接開啟管理頁，免登入、免安裝，也能在沒有攝影機的情況下完成下方測試。**檢查 Python 資料結構與 SQLite** 請參閱 [parking.py](parking.py) 或依下方步驟在本機執行。

## 快速驗收

請在同一瀏覽器開啟管理頁與看板。以下預期結果以初始空場、共 8 個車位為例。若已有測試紀錄，請改用尚未入場且未列入黑名單的車牌。

| 步驟 | 操作 | 預期結果 |
|---|---|---|
| 1. 入場 | 在「車輛入場」輸入 `ABC-1234`，選「95 分鐘｜多段計費」，按「確認入場並分配車位」 | 分配 1 號車位，空位由 8 減至 7，看板約 3 秒內更新 |
| 2. 重複入場 | 改輸入 `ABC1234`，再次確認入場 | 系統辨識為同一車牌，拒絕入場，仍有 7 個空位 |
| 3. 查費 | 在「車輛離場與繳費」輸入 `ABC1234`，按「查詢停留時間與應付金額」 | 停留 91～120 分鐘時，預估費用為 NT$45 |
| 4. 離場 | 核對車牌後按「確認模擬付款並離場」 | 顯示收據，1 號車位釋放，看板恢復 8 個空位 |
| 5. 紀錄 | 關閉收據並重新整理管理頁 | 停車紀錄保留一筆已離場資料，包含車牌、車位、時間與費用 |
| 6. 黑名單 | 在「黑名單管理」加入 `DEF-5678`，嘗試讓該車入場，再按「解除限制」並確認 | 限制期間禁止入場，不占用車位，不新增停車紀錄 |

**計費規則**為前 30 分鐘免費，超過後每 30 分鐘 NT$15，不足一個單位進位。模擬時間會隨實際時間增加，離場時重新計費。已在場的車輛即使後來被列入黑名單，仍可完成繳費離場。

### 選測攝影機與語音

1. 使用 Chrome 或 Edge 開啟管理頁，勾選「語音播報」，按「開始連續辨識」並允許攝影機。
2. 將清楚的測試車牌置於綠框中央，四周留白。也可用「上傳車牌照片」指定填入欄位。
3. 連續辨識成功後，系統依在場狀態填入入場或離場欄位並暫停。請人工核對後再送出。拒絕黑名單車輛入場時會顯示警告。
4. 同一車牌有 30 秒自動辨識冷卻時間。若要立即測試離場，可按「辨識 → 離場欄位」。測試結束後請按「停止攝影機」。

首次辨識需連網下載模型。若有反光、裁切或誤讀，請調整角度、取消「只辨識綠框」或手動輸入。中文播報需裝置支援中文合成語音。

## 版本與資料儲存

| 項目 | 線上版（GitHub Pages） | 本機版（Python + Flask） |
|---|---|---|
| 停車邏輯 | [static/demo.js](static/demo.js) | [parking.py](parking.py)、[app.py](app.py) |
| 資料保存 | 瀏覽器 localStorage，保留在場資料、黑名單及最近 50 筆停車紀錄 | SQLite `parking.db`，重啟後還原在場車輛與黑名單，介面列出最近 50 筆紀錄 |
| 車牌辨識 | Tesseract.js 在瀏覽器執行 | EasyOCR 與 OpenCV 在本機執行 |

線上版不執行 Python。不同裝置或瀏覽器不共用停車資料，清除網站資料會移除線上版紀錄。請使用測試車牌。本機版沒有管理員登入，僅供本機執行。

## Python 資料結構實作

核心程式位於 [parking.py](parking.py) 的 `ParkingLot` 類別。下列複雜度只計算資料結構操作，不含資料庫讀寫。

| 資料結構 | 程式變數 | 用途 | 時間複雜度 |
|---|---|---|---|
| 字典 `dict` | `active` | 依正規化車牌查詢車位、入場時間及重複入場 | 平均 O(1) |
| 最小堆積 `heapq` | `available` | 配發最小編號空位，離場時回收 | O(log n) |
| 雙端佇列 `deque` | `events` | 從前端新增事件，最多保留最近 12 筆，重啟清空 | O(1) |
| 集合 `set` | `blacklist` | 判斷車牌是否禁止入場 | 平均 O(1) |

## 本機執行與測試（Windows）

下載並解壓 ZIP，以 VS Code 開啟包含 `app.py` 和 `requirements.txt` 的資料夾（通常為 `park-main`）。建議使用 64 位元 Python 3.11 或 3.12。在 PowerShell 依序執行以下指令。

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
.\.venv\Scripts\python.exe app.py
```

啟動後開啟[本機管理頁](http://127.0.0.1:5000/)與[本機看板](http://127.0.0.1:5000/sign)。首次啟動會自動建立資料庫。車位與費率設定見 [config.py](config.py)。

如需本機 OCR，先按 `Ctrl+C` 停止伺服器，再執行以下指令。

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-ocr.txt
.\.venv\Scripts\python.exe app.py
```

已安裝 Node.js 時，可另開終端機執行前端測試。測試使用模擬資料，無須開啟攝影機。

```powershell
node tests/scanner.test.cjs
node tests/demo.test.cjs
```
