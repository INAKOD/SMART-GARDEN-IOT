#pragma once

// Copier ces valeurs dans config.local.h pour votre installation.
#if __has_include("config.local.h")
#include "config.local.h"
#endif

#ifndef GARDEN_WIFI_SSID
#define GARDEN_WIFI_SSID ""
#endif
#ifndef GARDEN_WIFI_PASSWORD
#define GARDEN_WIFI_PASSWORD ""
#endif

namespace GardenConfig {
constexpr int SOIL_PIN = 34;
constexpr int LIGHT_PIN = 35;
constexpr int DHT_PIN = 4;
constexpr int PUMP_PIN = 26;
constexpr int TANK_PIN = 27;

// Adapter les mesures brutes après calibration du capteur de sol.
constexpr int SOIL_DRY_RAW = 3200;
constexpr int SOIL_WET_RAW = 1400;
constexpr int LIGHT_DARK_RAW = 0;
constexpr int LIGHT_BRIGHT_RAW = 4095;

// Laisser la pompe désactivée pendant la mise au point.
constexpr bool AUTO_WATERING_ENABLED = false;
constexpr bool PUMP_ACTIVE_HIGH = true;
// Si activé, le flotteur doit fermer le contact vers GND quand le niveau est suffisant.
constexpr bool TANK_SENSOR_ENABLED = false;
constexpr float START_MOISTURE = 30.0f;
constexpr float STOP_MOISTURE = 45.0f;
constexpr unsigned long MAX_PUMP_MS = 5000;
constexpr unsigned long COOLDOWN_MS = 300000;
constexpr unsigned long SAMPLE_MS = 2500;
constexpr unsigned long HISTORY_MS = 30000;
constexpr unsigned long SENSOR_STALE_MS = 10000;
constexpr unsigned int MAX_DRY_CYCLES = 3;
constexpr unsigned int VALID_SAMPLES_REQUIRED = 3;
}
