"""改這個檔案即可調整車位總數與費率；已存在的車輛記錄不會清除。"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DB_PATH = ROOT / "parking.db"
CAPACITY = 8              # 總車位數
FREE_MINUTES = 30         # 免費時數：分鐘
BILLING_UNIT_MINUTES = 30 # 每多少分鐘計價一次
BILLING_UNIT_PRICE = 15   # 每單位費用：新台幣元
