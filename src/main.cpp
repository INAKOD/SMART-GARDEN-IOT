#include <Arduino.h>
#include <DHT.h>
#include <LittleFS.h>
#include <WebServer.h>
#include <WiFi.h>
#include <esp_timer.h>
#include <math.h>
#include "config.h"
#include "watering.h"

using namespace GardenConfig;

namespace {
DHT dht(DHT_PIN, DHT22);
WebServer server(80);
WateringController watering({AUTO_WATERING_ENABLED, START_MOISTURE, STOP_MOISTURE,
                             MAX_PUMP_MS, COOLDOWN_MS, SENSOR_STALE_MS,
                             MAX_DRY_CYCLES, VALID_SAMPLES_REQUIRED});

struct Reading {
  unsigned long at = 0;
  float moisture = NAN, temperature = NAN, humidity = NAN, light = NAN;
  bool pumpOn = false, tankOk = true;
};
constexpr size_t HISTORY_CAPACITY = 180;
Reading history[HISTORY_CAPACITY];
size_t historyHead = 0, historyCount = 0;
Reading current;
bool hasReading = false, pumpOutput = false;
bool pumpTimerOk = false;
esp_timer_handle_t pumpTimer = nullptr;
unsigned long lastSample = 0, lastHistory = 0;

float percentage(int raw, int zero, int hundred) {
  if (zero == hundred) return NAN;
  return constrain(100.0f * (raw - zero) / (hundred - zero), 0.0f, 100.0f);
}

bool tankHasWater() {
  return !TANK_SENSOR_ENABLED || digitalRead(TANK_PIN) == LOW;
}

void setPump(bool on) {
  if (pumpOutput == on) return;
  if (on) {
    if (!pumpTimerOk || esp_timer_start_once(pumpTimer, MAX_PUMP_MS * 1000ULL) != ESP_OK) {
      pumpTimerOk = false;
      return;
    }
  } else if (pumpTimer) {
    esp_timer_stop(pumpTimer);
  }
  digitalWrite(PUMP_PIN, (on == PUMP_ACTIVE_HIGH) ? HIGH : LOW);
  pumpOutput = on;
}

void stopPumpAtDeadline(void*) {
  digitalWrite(PUMP_PIN, PUMP_ACTIVE_HIGH ? LOW : HIGH);
}

void numberOrNull(char* out, size_t size, float value) {
  if (isfinite(value)) snprintf(out, size, "%.1f", static_cast<double>(value));
  else snprintf(out, size, "null");
}

void readingJson(char* out, size_t size, const Reading& reading, unsigned long now) {
  char soil[20], temp[20], humidity[20], light[20];
  numberOrNull(soil, sizeof(soil), reading.moisture);
  numberOrNull(temp, sizeof(temp), reading.temperature);
  numberOrNull(humidity, sizeof(humidity), reading.humidity);
  numberOrNull(light, sizeof(light), reading.light);
  snprintf(out, size,
           "\"ageMs\":%lu,\"moisture\":%s,\"temperature\":%s,\"humidity\":%s,"
           "\"light\":%s,\"pumpOn\":%s,\"tankOk\":%s",
           now - reading.at, soil, temp, humidity, light,
           reading.pumpOn ? "true" : "false",
           TANK_SENSOR_ENABLED ? (reading.tankOk ? "true" : "false") : "null");
}

void sendStatus() {
  const unsigned long now = millis();
  char fields[220], json[600];
  current.pumpOn = watering.pumpOn();
  current.tankOk = tankHasWater();
  readingJson(fields, sizeof(fields), current, now);
  snprintf(json, sizeof(json),
           "{\"version\":1,\"uptimeMs\":%lu,%s,\"autoEnabled\":%s,\"state\":\"%s\","
           "\"startMoisture\":%.1f,\"stopMoisture\":%.1f,\"maxPumpMs\":%lu,\"cooldownMs\":%lu}",
           now, fields, AUTO_WATERING_ENABLED ? "true" : "false", watering.state(now),
           static_cast<double>(START_MOISTURE), static_cast<double>(STOP_MOISTURE),
           MAX_PUMP_MS, COOLDOWN_MS);
  server.send(200, "application/json", json);
}

void sendHistory() {
  const unsigned long now = millis();
  server.setContentLength(CONTENT_LENGTH_UNKNOWN);
  server.send(200, "application/json", "");
  server.sendContent("{\"version\":1,\"samples\":[");
  size_t first = (historyHead + HISTORY_CAPACITY - historyCount) % HISTORY_CAPACITY;
  for (size_t i = 0; i < historyCount; ++i) {
    char fields[220], json[224];
    readingJson(fields, sizeof(fields), history[(first + i) % HISTORY_CAPACITY], now);
    snprintf(json, sizeof(json), "%s{%s}", i ? "," : "", fields);
    server.sendContent(json);
  }
  server.sendContent("]}");
  server.sendContent("");
}

void sampleSensors(unsigned long now) {
  int soilRaw = analogRead(SOIL_PIN);
  int lightRaw = analogRead(LIGHT_PIN);
  bool soilValid = soilRaw > 50 && soilRaw < 4050;
  float moisture = soilValid ? percentage(soilRaw, SOIL_DRY_RAW, SOIL_WET_RAW) : NAN;
  soilValid = soilValid && isfinite(moisture);
  current.at = now;
  current.moisture = soilValid ? moisture : NAN;
  current.temperature = dht.readTemperature();
  current.humidity = dht.readHumidity();
  current.light = percentage(lightRaw, LIGHT_DARK_RAW, LIGHT_BRIGHT_RAW);
  current.tankOk = tankHasWater();
  watering.recordSoil(soilValid, moisture, now);
  hasReading = true;
}

void addHistory(unsigned long now) {
  current.pumpOn = watering.pumpOn();
  current.tankOk = tankHasWater();
  history[historyHead] = current;
  historyHead = (historyHead + 1) % HISTORY_CAPACITY;
  if (historyCount < HISTORY_CAPACITY) ++historyCount;
  lastHistory = now;
}
}  // namespace

void setup() {
  // Le relais reste au repos pendant le démarrage.
  digitalWrite(PUMP_PIN, PUMP_ACTIVE_HIGH ? LOW : HIGH);
  pinMode(PUMP_PIN, OUTPUT);
  esp_timer_create_args_t timerArgs = {};
  timerArgs.callback = stopPumpAtDeadline;
  timerArgs.name = "pump_limit";
  pumpTimerOk = esp_timer_create(&timerArgs, &pumpTimer) == ESP_OK;
  if (TANK_SENSOR_ENABLED) pinMode(TANK_PIN, INPUT_PULLUP);
  Serial.begin(115200);
  analogReadResolution(12);
  dht.begin();

  server.on("/api/status", HTTP_GET, sendStatus);
  server.on("/api/history", HTTP_GET, sendHistory);
  if (LittleFS.begin(false)) {
    server.on("/", HTTP_GET, []() {
      File index = LittleFS.open("/index.html", "r");
      if (!index || index.isDirectory()) {
        server.send(503, "text/plain", "Exécuter uploadfs.");
        return;
      }
      server.streamFile(index, "text/html");
      index.close();
    });
    server.serveStatic("/", LittleFS, "/");
  } else {
    Serial.println("Fichiers web absents. Exécuter uploadfs avec PlatformIO.");
    server.on("/", HTTP_GET, []() { server.send(503, "text/plain", "Exécuter uploadfs."); });
  }
  server.begin();

  if (strlen(GARDEN_WIFI_SSID)) {
    WiFi.mode(WIFI_STA);
    WiFi.begin(GARDEN_WIFI_SSID, GARDEN_WIFI_PASSWORD);
  } else {
    Serial.println("Renseigner le Wi-Fi dans include/config.local.h.");
  }
}

void loop() {
  unsigned long now = millis();
  if (!hasReading || now - lastSample >= SAMPLE_MS) {
    sampleSensors(now);
    lastSample = now;
  }
  watering.tick(millis(), tankHasWater(), pumpTimerOk);
  setPump(watering.pumpOn());
  if (!historyCount || now - lastHistory >= HISTORY_MS) addHistory(now);

  static bool announced = false;
  if (WiFi.status() == WL_CONNECTED && !announced) {
    Serial.print("Tableau de bord : http://");
    Serial.println(WiFi.localIP());
    announced = true;
  } else if (WiFi.status() != WL_CONNECTED) announced = false;

  server.handleClient();
  delay(2);
}
