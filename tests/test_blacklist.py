import importlib.util
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import config
from parking import ParkingLot


class BlacklistTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.db = Path(temp.name) / "test.db"
        spec = importlib.util.spec_from_file_location("app", config.ROOT / "app.py")
        self.module = importlib.util.module_from_spec(spec)
        with patch.object(config, "DB_PATH", self.db):
            spec.loader.exec_module(self.module)
        self.client = self.module.app.test_client()
        self.car = {"plate": "abc-1234", "reason": "測試"}

    def test_block_restore_and_release(self):
        c = self.client
        self.assertEqual(c.post("/api/blacklist", json=self.car).status_code, 201)
        self.module.lot = ParkingLot(self.db)
        self.assertEqual(c.get("/api/blacklist").json["records"][0]["reason"], "測試")
        self.assertEqual(c.post("/api/entry", json={"plate":"ABC1234"}).status_code, 403)
        self.assertEqual(c.get("/api/status").json["remaining"], 8)
        self.assertEqual(c.get("/api/history").json["records"], [])
        self.assertEqual(c.delete("/api/blacklist/ABC1234").status_code, 200)
        self.module.lot = ParkingLot(self.db)
        self.assertEqual(c.post("/api/entry", json=self.car).json["record"]["slot"], 1)

    def test_block_after_entry(self):
        c = self.client
        c.post("/api/entry", json={**self.car, "minutes_ago":95})
        c.post("/api/blacklist", json=self.car)
        self.assertEqual(c.get("/api/estimate?plate=ABC1234").json["estimate"]["fee"], 45)
        self.assertEqual(c.post("/api/exit", json=self.car).json["receipt"]["fee"], 45)
        self.assertEqual(c.post("/api/entry", json=self.car).status_code, 403)

    def test_invalid_and_duplicate(self):
        c = self.client
        for data in ([], {"plate":"!"}, {**self.car, "reason":"a"*101}):
            self.assertEqual(c.post("/api/blacklist", json=data).status_code, 400)
        c.post("/api/blacklist", json=self.car)
        self.assertEqual(c.post("/api/blacklist", json={"plate":"ABC 1234"}).status_code, 409)
        self.assertEqual(c.delete("/api/blacklist/XYZ1234").status_code, 404)

    def test_camera_flag(self):
        import io
        self.module.lot.block("ABC1234")
        with patch.object(self.module, "recognize_image_bytes", return_value={"plate":"ABC1234"}):
            data = {"image":(io.BytesIO(b"test"), "plate.jpg")}
            self.assertTrue(self.client.post("/api/recognize", data=data).json["blocked"])
