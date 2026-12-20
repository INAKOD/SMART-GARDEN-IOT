"""Display ESP32 sensor-test serial readings in the local dashboard."""

import argparse
import json
import mimetypes
import re
import threading
import time
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


DATA = Path(__file__).resolve().parent.parent / "data"
ASSETS = {name: DATA / name for name in (
    "index.html", "style.css", "app.js", "i18n.js", "field.jpg"
)}
NUMBER = r"(-?\d+(?:\.\d+)?)"


def parse_measurement(line):
    """Read the human-readable line produced by esp32-sensors."""
    soil = re.match(r"Sol brut : (\d+)", line)
    light = re.search(r"Lumiere brute : (\d+)", line)
    if not soil or not light:
        return None
    soil_raw, light_raw = int(soil[1]), int(light[1])
    if not (0 <= soil_raw <= 4095 and 0 <= light_raw <= 4095):
        return None

    def percentage(label):
        match = re.search(label + " : " + NUMBER + r" %", line)
        value = float(match[1]) if match else None
        return value if value is not None and 0 <= value <= 100 else None

    temperature = re.search(r"Temperature : " + NUMBER + r" C", line)
    temp = float(temperature[1]) if temperature else None
    return {
        "soilRaw": soil_raw,
        "lightRaw": light_raw,
        "moisture": percentage("Sol relatif") if 50 < soil_raw < 4050 else None,
        "light": percentage("Lumiere relative") if 0 < light_raw < 4095 else None,
        "temperature": temp if temp is not None and -50 <= temp <= 80 else None,
        "humidity": percentage("Humidite air"),
        "pumpOn": False,
        "tankOk": None,
    }


class LiveReadings:
    def __init__(self):
        self.lock = threading.Lock()
        self.samples = deque(maxlen=1008)
        self.count = 0
        self.connected = False

    def add(self, line, now=None):
        reading = parse_measurement(line)
        if reading is None:
            return False
        with self.lock:
            self.samples.append((time.time() if now is None else now, reading))
            self.count += 1
            self.connected = True
        return True

    def disconnect(self):
        with self.lock:
            self.connected = False

    def status(self, now=None):
        now = time.time() if now is None else now
        with self.lock:
            stamp, reading = self.samples[-1] if self.samples else (None, {})
            age = max(0, int((now - stamp) * 1000)) if stamp is not None else 86400000
            return {
                "version": 1, "transport": "usb", "connected": self.connected,
                "sampleCount": self.count, "ageMs": age, **reading,
                "autoEnabled": False, "state": "disabled", "pumpOn": False,
                "tankOk": None, "startMoisture": None, "stopMoisture": None,
                "maxPumpMs": None, "cooldownMs": None,
            }

    def history(self, now=None):
        now = time.time() if now is None else now
        with self.lock:
            return {"version": 1, "samples": [
                {**reading, "ageMs": max(0, int((now - stamp) * 1000))}
                for stamp, reading in self.samples
            ]}


def read_serial(port, readings, stop):
    import serial

    while not stop.is_set():
        try:
            device = serial.Serial(port=None, baudrate=115200, timeout=1)
            device.dtr = False
            device.rts = False
            device.port = port
            with device:
                while not stop.is_set():
                    line = device.readline().decode("utf-8", errors="replace").strip()
                    readings.add(line)
        except (OSError, serial.SerialException) as error:
            readings.disconnect()
            print(f"Port série indisponible : {error}", flush=True)
            stop.wait(3)
    readings.disconnect()


def handler_for(readings):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            route = urlsplit(self.path).path
            if route in ("/api/status", "/api/history"):
                value = readings.status() if route == "/api/status" else readings.history()
                body = json.dumps(value, ensure_ascii=False, allow_nan=False).encode("utf-8")
                content_type = "application/json; charset=utf-8"
            else:
                name = "index.html" if route == "/" else route.removeprefix("/")
                if name not in ASSETS:
                    self.send_error(404)
                    return
                body = ASSETS[name].read_bytes()
                content_type = mimetypes.guess_type(name)[0] or "application/octet-stream"
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_):
            pass

    return Handler


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serial-port", required=True, help="Port de la carte, par exemple COM4")
    parser.add_argument("--host", default="127.0.0.1", help="Adresse locale d’écoute")
    parser.add_argument("--http-port", type=int, default=4187)
    args = parser.parse_args()
    readings, stop = LiveReadings(), threading.Event()
    server = ThreadingHTTPServer((args.host, args.http_port), handler_for(readings))
    thread = threading.Thread(target=read_serial, args=(args.serial_port, readings, stop), daemon=True)
    thread.start()
    print(f"Tableau de bord : http://{args.host}:{args.http_port}/", flush=True)
    print(f"Lecture de {args.serial_port} à 115200 bauds. Ctrl+C pour arrêter.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        stop.set()
        server.server_close()
        thread.join(timeout=2)


if __name__ == "__main__":
    main()
