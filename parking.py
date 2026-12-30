"""停車場核心邏輯：dict + min-heap + deque + SQLite。

教學重點：
  active: dict[車牌] -> 停車紀錄（雜湊表，平均 O(1) 查找）
  available: heapq 最小堆積（O(log n) 分配最小編號車位）
  events: deque 最新事件（O(1) 從左側新增）
  SQLite: 斷電／關閉程式後依然保留歷史紀錄
"""
from __future__ import annotations

from collections import deque
from contextlib import closing
from datetime import datetime, timedelta
from heapq import heapify, heappop, heappush
from math import ceil
from pathlib import Path
from threading import RLock
from typing import Callable
from zoneinfo import ZoneInfo
import re
import sqlite3

TAIWAN = ZoneInfo("Asia/Taipei")


class ParkingError(ValueError):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


def normalize_plate(text: str) -> str:
    """車牌統一大寫、移除連字號和空格，例如 ABC-1234 -> ABC1234。"""
    if not isinstance(text, str):
        raise ParkingError("車牌必須是文字")
    plate = re.sub(r"[\s\-]", "", text.upper().strip())
    if (not re.fullmatch(r"[A-Z0-9]{5,8}", plate)
            or not re.search(r"[A-Z]", plate)
            or not re.search(r"\d", plate)):
        raise ParkingError("車牌格式不正確，請輸入 5～8 碼英數字，例如 ABC-1234 或 1234-AB")
    return plate


def fee_for_minutes(minutes: int, free_minutes=30, unit_minutes=30, unit_price=15) -> int:
    """預設前 30 分鐘免費；超過後，每未滿 30 分鐘以 30 分鐘計 15 元。"""
    return ceil(max(0, minutes - free_minutes) / unit_minutes) * unit_price


class ParkingLot:
    def __init__(
        self,
        db_path: str | Path,
        capacity: int = 8,
        free_minutes: int = 30,
        unit_minutes: int = 30,
        unit_price: int = 15,
        clock: Callable[[], datetime] | None = None,
    ) -> None:
        if capacity <= 0 or unit_minutes <= 0 or unit_price < 0 or free_minutes < 0:
            raise ValueError("車位數與計費規則必須為有效數字")
        self.db_path = str(db_path)
        self.capacity = capacity
        self.free_minutes = free_minutes
        self.unit_minutes = unit_minutes
        self.unit_price = unit_price
        self.clock = clock or (lambda: datetime.now(TAIWAN))
        self.lock = RLock()
        self.active: dict[str, dict] = {}
        self.blacklist: set[str] = set()
        self.available: list[int] = []
        self.events: deque[dict] = deque(maxlen=12)
        self._create_db_and_restore()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, timeout=10)
        conn.row_factory = sqlite3.Row
        return conn

    def _create_db_and_restore(self) -> None:
        with self.lock, closing(self._connect()) as conn:
            with conn:
                conn.execute("""CREATE TABLE IF NOT EXISTS sessions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    plate TEXT NOT NULL,
                    slot INTEGER NOT NULL,
                    entry_at TEXT NOT NULL,
                    exit_at TEXT,
                    duration_minutes INTEGER,
                    fee INTEGER
                )""")
                conn.execute("""CREATE UNIQUE INDEX IF NOT EXISTS one_active_plate
                    ON sessions(plate) WHERE exit_at IS NULL""")
                conn.execute("""CREATE TABLE IF NOT EXISTS blacklist (
                    plate TEXT PRIMARY KEY NOT NULL,
                    reason TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )""")
                self.blacklist = {r["plate"] for r in conn.execute("SELECT plate FROM blacklist")}
                rows = conn.execute("""SELECT id, plate, slot, entry_at FROM sessions
                    WHERE exit_at IS NULL ORDER BY slot""").fetchall()

            occupied = set()
            for row in rows:
                record = dict(row)
                slot = record["slot"]
                if slot < 1 or slot > self.capacity or slot in occupied:
                    raise ValueError("資料庫中的使用中車位與設定的車位總數衝突；請檢查設定或資料庫")
                self.active[record["plate"]] = record
                occupied.add(slot)
            self.available = [i for i in range(1, self.capacity + 1) if i not in occupied]
            heapify(self.available)

    def _now(self, now: datetime | None = None) -> datetime:
        current = now or self.clock()
        if current.tzinfo is None:
            raise ValueError("系統時間必須包含時區")
        return current.astimezone(TAIWAN)

    def _estimate_record(self, record: dict, now: datetime) -> dict:
        start = datetime.fromisoformat(record["entry_at"])
        minutes = max(0, ceil((now - start).total_seconds() / 60))
        fee = fee_for_minutes(minutes, self.free_minutes, self.unit_minutes, self.unit_price)
        return {"plate": record["plate"], "slot": record["slot"],
                "entry_at": record["entry_at"], "checked_at": now.isoformat(),
                "duration_minutes": minutes, "fee": fee}

    def _add_event(self, kind: str, record: dict, now: datetime, fee: int | None = None) -> None:
        self.events.appendleft({"type": kind, "plate": record["plate"],
            "slot": record["slot"], "timestamp": now.isoformat(), "fee": fee})

    def is_blocked(self, raw_plate: str) -> bool:
        with self.lock:
            return normalize_plate(raw_plate) in self.blacklist

    def blocked_vehicles(self) -> list[dict]:
        with self.lock, closing(self._connect()) as conn:
            return [dict(row) for row in conn.execute(
                "SELECT plate, reason, created_at FROM blacklist ORDER BY created_at DESC, plate")]

    def block(self, raw_plate: str, reason: str = "") -> str:
        plate = normalize_plate(raw_plate)
        if not isinstance(reason, str) or len(reason.strip()) > 100:
            raise ParkingError("原因請填寫 100 字以內的文字")
        with self.lock:
            if plate in self.blacklist:
                raise ParkingError(f"{plate} 已在黑名單中", 409)
            with closing(self._connect()) as conn, conn:
                conn.execute("INSERT INTO blacklist (plate, reason, created_at) VALUES (?, ?, ?)",
                             (plate, reason.strip(), self._now().isoformat()))
            self.blacklist.add(plate)
        return plate

    def unblock(self, raw_plate: str) -> str:
        plate = normalize_plate(raw_plate)
        with self.lock:
            if plate not in self.blacklist:
                raise ParkingError(f"{plate} 不在黑名單中", 404)
            with closing(self._connect()) as conn, conn:
                conn.execute("DELETE FROM blacklist WHERE plate=?", (plate,))
            self.blacklist.remove(plate)
        return plate

    def enter(self, raw_plate: str, minutes_ago: int = 0, now: datetime | None = None) -> dict:
        plate = normalize_plate(raw_plate)
        if isinstance(minutes_ago, bool) or not isinstance(minutes_ago, int) or not (0 <= minutes_ago <= 10080):
            raise ParkingError("模擬停留時間必須是 0～10080 分鐘的整數")
        with self.lock:
            if plate in self.active:
                raise ParkingError(f"車牌 {plate} 已經在停車場內，不可重複入場", 409)
            if plate in self.blacklist:
                raise ParkingError(f"車牌 {plate} 在黑名單中，禁止入場", 403)
            if not self.available:
                raise ParkingError("停車場已滿，無法入場", 409)
            moment = self._now(now)
            entered = (moment - timedelta(minutes=minutes_ago)).isoformat()
            slot = heappop(self.available)
            try:
                with closing(self._connect()) as conn:
                    with conn:
                        cur = conn.execute("""INSERT INTO sessions (plate, slot, entry_at)
                            VALUES (?, ?, ?)""", (plate, slot, entered))
                        new_id = cur.lastrowid
            except Exception:
                heappush(self.available, slot)
                raise
            record = {"id": new_id, "plate": plate, "slot": slot, "entry_at": entered}
            self.active[plate] = record
            self._add_event("entry", record, moment)
            return dict(record)

    def estimate(self, raw_plate: str, now: datetime | None = None) -> dict:
        plate = normalize_plate(raw_plate)
        with self.lock:
            if plate not in self.active:
                raise ParkingError(f"找不到停放中的車牌 {plate}", 404)
            return self._estimate_record(self.active[plate], self._now(now))

    def exit(self, raw_plate: str, now: datetime | None = None) -> dict:
        plate = normalize_plate(raw_plate)
        with self.lock:
            if plate not in self.active:
                raise ParkingError(f"找不到停放中的車牌 {plate}，無法辦理離場", 404)
            moment = self._now(now)
            record = self.active[plate]
            result = self._estimate_record(record, moment)
            with closing(self._connect()) as conn:
                with conn:
                    cur = conn.execute("""UPDATE sessions
                        SET exit_at=?, duration_minutes=?, fee=?
                        WHERE id=? AND exit_at IS NULL""",
                        (moment.isoformat(), result["duration_minutes"], result["fee"], record["id"]))
                    if cur.rowcount != 1:
                        raise RuntimeError("資料庫狀態與記憶體不一致，請重新啟動伺服器")
            del self.active[plate]
            heappush(self.available, record["slot"])
            self._add_event("exit", record, moment, result["fee"])
            return {**result, "exit_at": moment.isoformat(), "paid": True}

    def status(self) -> dict:
        with self.lock:
            by_slot = {v["slot"]: v for v in self.active.values()}
            spaces = [{"number": number, "occupied": number in by_slot,
                       "plate": by_slot[number]["plate"] if number in by_slot else None,
                       "entry_at": by_slot[number]["entry_at"] if number in by_slot else None}
                      for number in range(1, self.capacity + 1)]
            return {"capacity": self.capacity, "occupied": len(self.active),
                    "remaining": len(self.available), "spaces": spaces,
                    "events": list(self.events),
                    "pricing": {"free_minutes": self.free_minutes,
                                "unit_minutes": self.unit_minutes,
                                "unit_price": self.unit_price}}

    def history(self, limit: int = 50) -> list[dict]:
        limit = max(1, min(limit, 100))
        with self.lock, closing(self._connect()) as conn:
            return [dict(r) for r in conn.execute("""SELECT id, plate, slot, entry_at,
                exit_at, duration_minutes, fee FROM sessions ORDER BY id DESC LIMIT ?""", (limit,))]
