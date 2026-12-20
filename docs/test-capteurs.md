# Tester les trois capteurs sur une ESP32 DevKit

Ce test utilise une sonde de sol analogique, un DHT22 et un capteur de luminosité analogique. Il fonctionne par câble USB et affiche les mesures dans le moniteur série. Il ne commande pas la pompe.

## 1. Brancher les capteurs

Débrancher le câble USB avant de câbler. Vérifier les indications de tension et les noms des broches sur chaque module. Le tableau suppose des modules compatibles avec une alimentation et des signaux de 3,3 V.

| Capteur | Alimentation | Masse | Signal vers l’ESP32 |
| --- | --- | --- | --- |
| Sonde capacitive de sol | 3V3 | GND | AO vers GPIO 34 |
| DHT22 | 3V3 | GND | DATA vers GPIO 4 |
| Module de luminosité | 3V3 | GND | AO vers GPIO 35 |

Relier toutes les masses à GND. Les entrées GPIO 34 et 35 reçoivent uniquement des signaux. Ne jamais leur appliquer 5 V. Pour un DHT22 nu, ajouter une résistance de 4,7 à 10 kΩ entre DATA et 3V3. Un module DHT22 peut déjà l’intégrer.

Si le capteur de lumière est une LDR nue, former un diviseur avec une résistance de 10 kΩ. Relier 3V3 à la LDR, puis le point commun LDR/résistance à GPIO 35 et l’autre bout de la résistance à GND. Utiliser la sortie AO du module si elle existe. Une sortie DO seule ne fournit pas une mesure continue.

Laisser la pompe et son module débranchés pendant ce premier test.

## 2. Envoyer le programme de test

1. Ouvrir le dossier du projet dans VS Code. Installer PlatformIO IDE si nécessaire.
2. Brancher l’ESP32 au PC avec un câble USB de données.
3. Dans le panneau PlatformIO, ouvrir l’environnement **esp32-sensors**, puis **Upload**.
4. Ouvrir **Monitor** pour ce même environnement, à 115200 bauds.
5. Observer une ligne de mesures toutes les 2,5 secondes environ.

Équivalent dans le terminal PlatformIO `pio run -e esp32-sensors -t upload`, puis `pio device monitor -b 115200`.

## 3. Vérifier les mesures

- Placer la sonde dans un sol sec, puis dans un sol humide. Noter les deux valeurs **Sol brut** une fois stabilisées. Garder les circuits et connecteurs hors de l’eau.
- Dans `include/config.h`, reporter ces valeurs dans `SOIL_DRY_RAW` et `SOIL_WET_RAW`, puis renvoyer le programme de test. Le pourcentage obtenu est une estimation relative à ces deux points.
- Couvrir puis éclairer le capteur de lumière. La valeur brute doit varier. Ajuster `LIGHT_DARK_RAW` et `LIGHT_BRIGHT_RAW` avec les valeurs observées si nécessaire. Le pourcentage reste relatif.
- Le DHT22 doit afficher une température et une humidité. Si le moniteur indique une absence de lecture, vérifier son alimentation, DATA et la résistance éventuelle.

## 4. Revenir au programme complet

Une fois les mesures vérifiées, choisir l’environnement **esp32dev** pour compiler et envoyer le programme complet. Les fichiers du tableau de bord se chargent séparément avec **Upload Filesystem Image**. L’arrosage automatique est désactivé par défaut. Garder la pompe débranchée jusqu’à sa mise en service séparée.

## 5. Afficher le test USB dans le tableau de bord

Le programme `esp32-sensors` doit être installé sur la carte. Fermer le moniteur série de PlatformIO pour libérer le port. Sur Windows, depuis le dossier du projet, lancer dans le terminal de VS Code

```powershell
& "$env:USERPROFILE\.platformio\penv\Scripts\python.exe" tools/live_bridge.py --serial-port COM4
```

Ouvrir `http://127.0.0.1:4187/` sur le PC. Le tableau affiche les valeurs reçues toutes les quelques secondes, le numéro de mesure et les valeurs brutes. Si une sonde ne donne pas de lecture exploitable, la valeur en pourcentage reste indisponible.

Pour un essai sur téléphone connecté au même réseau local que le PC, lancer le programme avec `--host` suivi de l’adresse locale du PC. Ouvrir cette adresse avec le port `4187` dans Safari. Le PC, le programme et la carte USB doivent rester connectés pendant le test. Arrêter avec `Ctrl+C`.

Cette liaison USB de test fonctionne sur le réseau local. Le site Vercel reste en simulation tant qu’un service de collecte en ligne n’a pas été relié à la station.
