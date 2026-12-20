#include <Arduino.h>
#include <DHT.h>
#include <math.h>
#include "config.h"

namespace {
using namespace GardenConfig;
DHT dht(DHT_PIN, DHT22);

float relativePercent(int raw, int zero, int hundred) {
  if (zero == hundred) return NAN;
  return constrain(100.0f * (raw - zero) / (hundred - zero), 0.0f, 100.0f);
}

void printMeasurements() {
  const int soil = analogRead(SOIL_PIN);
  const int light = analogRead(LIGHT_PIN);
  const float temperature = dht.readTemperature();
  const float humidity = dht.readHumidity();

  Serial.printf("Sol brut : %d", soil);
  const float soilPercent = relativePercent(soil, SOIL_DRY_RAW, SOIL_WET_RAW);
  if (soil > 50 && soil < 4050 && isfinite(soilPercent)) {
    Serial.printf(" | Sol relatif : %.1f %%", soilPercent);
  } else {
    Serial.print(" | Verifier la sonde ou sa calibration");
  }

  Serial.printf(" | Lumiere brute : %d", light);
  const float lightPercent = relativePercent(light, LIGHT_DARK_RAW, LIGHT_BRIGHT_RAW);
  if (isfinite(lightPercent)) Serial.printf(" | Lumiere relative : %.1f %%", lightPercent);

  if (isfinite(temperature) && isfinite(humidity)) {
    Serial.printf(" | Temperature : %.1f C | Humidite air : %.1f %%\n", temperature, humidity);
  } else {
    Serial.println(" | DHT22 sans lecture, verifier le branchement");
  }
}
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  dht.begin();
  Serial.println("Smart Garden : test des trois capteurs, pompe inactive.");
  delay(2200);
}

void loop() {
  printMeasurements();
  delay(SAMPLE_MS);
}
