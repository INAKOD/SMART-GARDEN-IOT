#pragma once

struct WateringSettings {
  bool enabled;
  float startMoisture;
  float stopMoisture;
  unsigned long maxPumpMs;
  unsigned long cooldownMs;
  unsigned long staleMs;
  unsigned int maxDryCycles;
  unsigned int validSamplesRequired;
};

// La commande ne dépend que de mesures locales et d'un temps monotone.
class WateringController {
 public:
  explicit WateringController(WateringSettings settings) : settings_(settings) {}

  void recordSoil(bool valid, float moisture, unsigned long now) {
    hasSample_ = true;
    lastSample_ = now;
    soilValid_ = valid;
    moisture_ = moisture;
    validSamples_ = valid ? (validSamples_ < settings_.validSamplesRequired
                                   ? validSamples_ + 1 : validSamples_) : 0;
    if (valid && moisture >= settings_.stopMoisture) {
      dryCycles_ = 0;
      locked_ = false;
    }
  }

  void tick(unsigned long now, bool tankOk, bool actuatorOk = true) {
    tankOk_ = tankOk;
    actuatorOk_ = actuatorOk;
    const bool fresh = hasSample_ && (now - lastSample_ <= settings_.staleMs);
    if (pumpOn_) {
      if (!settings_.enabled || !tankOk_ || !actuatorOk_ || !fresh || !soilValid_ ||
          moisture_ >= settings_.stopMoisture || now - pumpStarted_ >= settings_.maxPumpMs) {
        pumpOn_ = false;
        lastStopped_ = now;
        hasStopped_ = true;
        if (dryCycles_ >= settings_.maxDryCycles) locked_ = true;
      }
      return;
    }
    if (!settings_.enabled || !tankOk_ || !actuatorOk_ || !fresh || !soilValid_ || locked_ ||
        validSamples_ < settings_.validSamplesRequired || moisture_ >= settings_.startMoisture) return;
    if (hasStopped_ && now - lastStopped_ < settings_.cooldownMs) return;
    pumpOn_ = true;
    pumpStarted_ = now;
    ++dryCycles_;
  }

  bool pumpOn() const { return pumpOn_; }
  const char* state(unsigned long now) const {
    if (!settings_.enabled) return "disabled";
    if (!actuatorOk_) return "actuator_fault";
    if (!tankOk_) return "tank_low";
    if (!hasSample_ || !soilValid_ || now - lastSample_ > settings_.staleMs) return "sensor_fault";
    if (validSamples_ < settings_.validSamplesRequired) return "checking";
    if (locked_) return "lockout";
    if (pumpOn_) return "watering";
    if (hasStopped_ && now - lastStopped_ < settings_.cooldownMs) return "cooldown";
    return "ready";
  }

 private:
  WateringSettings settings_;
  bool hasSample_ = false, soilValid_ = false, tankOk_ = true, actuatorOk_ = true;
  bool pumpOn_ = false, hasStopped_ = false, locked_ = false;
  float moisture_ = 0;
  unsigned long lastSample_ = 0, pumpStarted_ = 0, lastStopped_ = 0;
  unsigned int validSamples_ = 0, dryCycles_ = 0;
};
