#include <cassert>
#include <iostream>
#include "watering.h"

int main() {
  WateringSettings settings{true, 30, 45, 1000, 2000, 10000, 3, 3};
  WateringController controller(settings);
  controller.recordSoil(true, 20, 100);
  controller.tick(100, true);
  assert(!controller.pumpOn());
  controller.recordSoil(true, 20, 200);
  controller.recordSoil(true, 20, 300);
  controller.tick(300, true);
  assert(controller.pumpOn());
  controller.tick(1299, true);
  assert(controller.pumpOn());
  controller.tick(1300, true);
  assert(!controller.pumpOn());
  controller.tick(3299, true);
  assert(!controller.pumpOn());
  controller.tick(3300, true);
  assert(controller.pumpOn());
  controller.tick(4300, true);
  controller.tick(6300, true);
  assert(controller.pumpOn());
  controller.tick(7300, true);
  controller.tick(9300, true);
  assert(!controller.pumpOn());
  controller.recordSoil(true, 50, 9400);
  controller.tick(9400, true);
  assert(!controller.pumpOn());
  controller.recordSoil(true, 20, 9500);
  controller.tick(9500, false);
  assert(!controller.pumpOn());
  controller.tick(9500, true, false);
  assert(!controller.pumpOn());

  WateringController fault(settings);
  for (unsigned long t = 1; t <= 3; ++t) fault.recordSoil(true, 20, t);
  fault.tick(3, true);
  assert(fault.pumpOn());
  fault.recordSoil(false, 0, 4);
  fault.tick(4, true);
  assert(!fault.pumpOn());
  fault.recordSoil(true, 20, 5);
  fault.tick(5, true);
  assert(!fault.pumpOn());

  WateringController tank(settings);
  for (unsigned long t = 1; t <= 3; ++t) tank.recordSoil(true, 20, t);
  tank.tick(3, true);
  assert(tank.pumpOn());
  tank.tick(4, false);
  assert(!tank.pumpOn());
  std::cout << "Tests du contrôleur réussis.\n";
}
