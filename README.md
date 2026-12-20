# Smart Garden IoT 🌱

Station de jardin sur ESP32 avec capteurs, arrosage automatique local et tableau de bord en français, turc, anglais et arabe. Le tableau de bord est également prévu pour un hébergement sur Vercel.

## Ce qui est inclus

- Mesures du sol, de la température, de l’humidité de l’air et de la luminosité.
- Arrosage local par seuil avec durée maximale, pause entre cycles, arrêt sur défaut du sol et arrêt sur réservoir bas lorsque le flotteur est activé.
- Tableau de bord servi par l’ESP32, graphique et historique en mémoire vive.
- Version web statique pour Vercel avec simulation clairement indiquée et import de sessions JSON exportées depuis la station.
- Tests du contrôleur d’arrosage et du tableau de bord.

La version Vercel ne reçoit pas automatiquement les mesures de l’ESP32. Pour les consulter sur Vercel, exporter une session depuis **Historique**, puis l’importer dans **Paramètres**. Un service de collecte et de stockage en ligne serait nécessaire pour une synchronisation continue à distance.

## Matériel supposé

ESP32 DevKit classique, sonde capacitive d’humidité du sol, DHT22, module de luminosité analogique, pompe à courant continu avec son module de commande. Un flotteur de réservoir peut être ajouté.

| Élément | Broche par défaut |
| --- | --- |
| Sol, sortie analogique | GPIO 34 |
| Luminosité, sortie analogique | GPIO 35 |
| DHT22, données | GPIO 4 |
| Commande du module de pompe | GPIO 26 |
| Flotteur, optionnel | GPIO 27 et GND |

Les entrées analogiques de l’ESP32 doivent rester dans leur plage de tension admissible. Alimenter la pompe avec une alimentation adaptée et utiliser un module de commande approprié avec protection pour charge inductive. Ne jamais brancher une pompe directement sur une broche de l’ESP32. Vérifier le câblage et la polarité du relais avant d’alimenter la pompe. Les installations avec secteur nécessitent un professionnel qualifié.

## Démarrer avec PlatformIO

Pour commencer avec les trois capteurs seuls, suivre le [guide de branchement et de test](docs/test-capteurs.md). L’environnement `esp32-sensors` affiche les mesures sur le moniteur série sans commander la pompe.

1. Installer PlatformIO dans VS Code et ouvrir le dossier du projet.
2. Copier `include/config.local.example.h` vers `include/config.local.h`, puis renseigner le nom et le mot de passe du Wi-Fi. Ce fichier local est ignoré par Git.
3. Adapter les broches et les valeurs de calibration dans `include/config.h`.
4. Compiler puis téléverser le programme avec les tâches PlatformIO **Build** et **Upload**.
5. Exécuter **Upload Filesystem Image** pour installer le tableau de bord dans LittleFS.
6. Ouvrir le moniteur série à 115200 bauds. Une fois le Wi-Fi connecté, ouvrir l’adresse locale affichée dans un navigateur sur le même réseau.

En ligne de commande, les tâches correspondantes sont `pio run`, `pio run -t upload`, `pio run -t uploadfs` et `pio device monitor`.

## Calibrer et activer l’arrosage

La pompe est désactivée par défaut avec `AUTO_WATERING_ENABLED = false`. Mesurer la valeur brute de la sonde dans un sol sec puis humide et reporter les valeurs dans `SOIL_DRY_RAW` et `SOIL_WET_RAW`. Les valeurs brutes peuvent être lues avec un petit programme de mesure analogique avant la mise en service. Adapter aussi la polarité de commande du module de pompe.

Si un flotteur est installé, régler `TANK_SENSOR_ENABLED = true`. Le programme attend un contact fermé vers GND lorsque le niveau est suffisant. Tester le flotteur, le relais et le sens de commande avec la pompe débranchée. Activer ensuite `AUTO_WATERING_ENABLED` pour autoriser les cycles.

Les réglages initiaux prévoient un départ sous 30 %, un arrêt à 45 %, un cycle de 5 secondes maximum et une pause de 5 minutes. Après trois cycles sans atteindre le seuil d’arrêt, l’arrosage reste en pause jusqu’à une mesure suffisamment humide ou un redémarrage. Adapter ces valeurs à la plante et au débit. Le flotteur est facultatif et son arrêt est inactif tant qu’il n’est pas configuré. Pour une installation réelle, prévoir aussi une coupure matérielle indépendante et vérifier le comportement en cas de panne.

## Tableau de bord sur Vercel

Le fichier `vercel.json` indique le dossier statique `data`. Importer le dépôt dans Vercel avec le préréglage **Other** si aucun framework n’est détecté. Le site affiche une simulation tant qu’aucune station locale n’est disponible. L’import d’une session reste dans le navigateur utilisé.

Pour mettre à jour le site, modifier les fichiers de `data/` et publier les changements dans le dépôt lié à Vercel.

## Structure

```text
SMART-GARDEN-IOT/
├── include/config.h
├── include/config.local.example.h
├── include/watering.h
├── src/main.cpp
├── data/index.html
├── data/style.css
├── data/app.js
├── tests/
├── platformio.ini
├── vercel.json
└── README.md
```

## Vérifications

Le tableau de bord peut être testé avec Node.js avec `node --test tests/dashboard.test.cjs`. Le contrôleur peut être testé avec un compilateur C++ avec `g++ -std=c++11 -Iinclude tests/watering_test.cpp -o watering_test`, puis `./watering_test`.

Références techniques

- [Exemples WebServer pour Arduino ESP32](https://github.com/espressif/arduino-esp32/tree/master/libraries/WebServer/examples/WebServer)
- [Bibliothèque DHT d’Adafruit](https://github.com/adafruit/DHT-sensor-library)
