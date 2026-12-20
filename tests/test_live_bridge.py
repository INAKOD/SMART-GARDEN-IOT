import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from live_bridge import LiveReadings, parse_measurement


VALID = ("Sol brut : 2550 | Sol relatif : 36.1 % | Lumiere brute : 1200 | "
         "Lumiere relative : 29.3 % | Temperature : 22.4 C | Humidite air : 58.2 %")
MISSING = ("Sol brut : 0 | Verifier la sonde ou sa calibration | Lumiere brute : 0 | "
           "Lumiere relative : 0.0 % | DHT22 sans lecture, verifier le branchement")


class BridgeTests(unittest.TestCase):
    def test_measurements(self):
        result = parse_measurement(VALID)
        self.assertEqual(result["soilRaw"], 2550)
        self.assertEqual(result["moisture"], 36.1)
        self.assertEqual(result["light"], 29.3)
        self.assertEqual(result["temperature"], 22.4)
        self.assertEqual(result["humidity"], 58.2)

    def test_missing_sensors_are_not_invented(self):
        result = parse_measurement(MISSING)
        for key in ("moisture", "light", "temperature", "humidity"):
            self.assertIsNone(result[key])
        self.assertIsNone(parse_measurement("ESP32 boot message"))

    def test_status_and_history(self):
        readings = LiveReadings()
        self.assertFalse(readings.status(now=100)["connected"])
        readings.add(VALID, now=100)
        readings.add(MISSING, now=103)
        status = readings.status(now=105)
        self.assertTrue(status["connected"])
        self.assertEqual(status["sampleCount"], 2)
        self.assertEqual(status["ageMs"], 2000)
        self.assertEqual(len(readings.history(now=105)["samples"]), 2)
        readings.disconnect()
        self.assertFalse(readings.status(now=106)["connected"])


if __name__ == "__main__":
    unittest.main()
