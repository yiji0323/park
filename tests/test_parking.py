import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
from parking import ParkingLot, ParkingError, fee_for_minutes, normalize_plate

TZ = ZoneInfo("Asia/Taipei")
NOW = datetime(2026, 11, 6, 20, 0, tzinfo=TZ)


class ParkingLotTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.db = Path(self.temp.name) / "test.db"
        self.lot = ParkingLot(self.db, capacity=2, clock=lambda: NOW)

    def tearDown(self):
        self.temp.cleanup()

    def test_plate_normalization(self):
        self.assertEqual(normalize_plate("abc-1234"), "ABC1234")
        self.assertEqual(normalize_plate("1234 ab"), "1234AB")
        with self.assertRaises(ParkingError):
            normalize_plate("!!!")

    def test_full_and_no_duplicate(self):
        self.assertEqual(self.lot.enter("ABC-1234")["slot"], 1)
        with self.assertRaises(ParkingError):
            self.lot.enter("ABC1234")
        self.assertEqual(self.lot.enter("DEF-5678")["slot"], 2)
        with self.assertRaises(ParkingError):
            self.lot.enter("GHI-2345")
        self.assertEqual(self.lot.status()["remaining"], 0)

    def test_fee_boundaries(self):
        self.assertEqual(fee_for_minutes(0), 0)
        self.assertEqual(fee_for_minutes(30), 0)
        self.assertEqual(fee_for_minutes(31), 15)
        self.assertEqual(fee_for_minutes(60), 15)
        self.assertEqual(fee_for_minutes(61), 30)
        self.assertEqual(fee_for_minutes(90), 30)

    def test_entry_estimate_exit_reuse(self):
        self.lot.enter("ABC-1234", minutes_ago=95)
        preview = self.lot.estimate("ABC1234")
        self.assertEqual(preview["duration_minutes"], 95)
        self.assertEqual(preview["fee"], 45)
        receipt = self.lot.exit("abc-1234")
        self.assertEqual(receipt["fee"], 45)
        self.assertTrue(receipt["paid"])
        self.assertEqual(self.lot.status()["remaining"], 2)
        self.assertEqual(self.lot.enter("XYZ-1000")["slot"], 1)
        with self.assertRaises(ParkingError):
            self.lot.exit("ABC1234")

    def test_restore_from_database(self):
        self.lot.enter("ABC1234", minutes_ago=60)
        restored = ParkingLot(self.db, capacity=2, clock=lambda: NOW)
        self.assertEqual(restored.status()["remaining"], 1)
        self.assertEqual(restored.estimate("ABC1234")["fee"], 15)
        restored.exit("ABC1234")
        self.assertEqual(len(restored.history()), 1)
        self.assertEqual(restored.history()[0]["fee"], 15)

    def test_invalid_demo_time(self):
        with self.assertRaises(ParkingError):
            self.lot.enter("ABC1234", minutes_ago=-2)
        with self.assertRaises(ParkingError):
            self.lot.enter("ABC1234", minutes_ago="60")


if __name__ == "__main__":
    unittest.main()
