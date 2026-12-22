# fbcontinue — surveillance des sessions Freebuff

Outil personnel macOS (hors moteur Zip) qui surveille les sessions Freebuff
(`HTML`, `DOM`, `REFTEST`, `RESEAU`, `SVG`, `CONFORMANCE`) et relance celles
qui s'arrêtent : il lit le brouillon de la session, compose le message à
envoyer (agent via OpenRouter si dispo, sinon brouillon fixe), le colle dans
le champ, l'envoie, puis vérifie le retour de la session en section
« Working ». Contrôle toutes les 1800 s, vérification toutes les 15 s
(6 rounds), écart minimum de 240 s entre deux relances d'une même session.

## Fichiers sauvés dans ce repo

| Fichier | Rôle |
|---|---|
| `fbcontinue.py` | Le démon, copie verbatim de `~/fbcontinue.py` |
| `fbcontinue-state.json` | Snapshot de la config (brouillons par session), pris le 2026-12-16 13:38 |
| `README.md` | Ce fichier |

Les helpers Swift (clic global, OCR, liste des fenêtres) sont embarqués dans
`fbcontinue.py` et recompilés automatiquement dans `~/.fbcontinue-helpers/`
s'ils manquent : il n'y a pas de binaire à sauver.

## Fichiers runtime (inchangés, toujours dans `$HOME`)

Tous les chemins du script sont ancrés sur `~`, quel que soit le répertoire
d'où on le lance :

| Fichier | Rôle |
|---|---|
| `~/fbcontinue.log` | Journal de toutes les actions |
| `~/fbcontinue.stdout` | Sortie du processus détaché |
| `~/fbcontinue.pid` | PID de l'instance en cours |
| `~/fbcontinue.stop` | Fichier d'arrêt propre (créé manuellement) |
| `~/.fbcontinue-state.json` | Config **vivante**, réécrite à chaque relance réussie |
| `~/.fbcontinue-helpers/` | Helpers Swift compilés + captures temporaires |

Le snapshot `fbcontinue-state.json` du repo ne se synchronise pas tout seul :
pour rafraîchir la sauvegarde après un changement de config,

```sh
cp ~/fbcontinue.py tools/fbcontinue/fbcontinue.py
cp ~/.fbcontinue-state.json tools/fbcontinue/fbcontinue-state.json
```

## Prérequis

- macOS, Freebuff ouvert (fenêtre principale détectée automatiquement)
- Python 3 avec Pillow (`from PIL import Image`)
- `swiftc` (outils Xcode) seulement si les helpers doivent être recompilés
- Autorisations macOS **Accessibilité** et **Enregistrement d'écran** pour le
  terminal/Python qui lance le démon (Réglages Système → Confidentialité et
  sécurité), sinon les clics et captures échouent silencieusement
- Optionnel : `OPENROUTER_API_KEY` (+ `FBCONTINUE_MODEL`) pour composer les
  messages via un agent ; sans clé, repli sur les brouillons fixes.
  `FBCONTINUE_STATUS_DOC` peut surcharger le chemin par défaut de
  `docs/conformance/README.md` (défaut : `~/Dev/zip-brooo/...`)

## Relancer depuis ce repo

Une seule instance à la fois : `main()` n'a aucun garde-fou anti-doublon, un
deuxième lancement écrase `~/fbcontinue.pid` et les deux instances
cliqueraient la fenêtre Freebuff en même temps.

```sh
cd /Users/sam/Dev/zip-brooo

# 1. Vérifier qu'aucune instance ne tourne
pgrep -fl fbcontinue.py

# 2. Si une instance tourne, l'arrêter d'abord (arrêt propre, ou kill immédiat)
touch ~/fbcontinue.stop          # propre : sortie au cycle suivant...
kill "$(cat ~/fbcontinue.pid)"   # ...ou immédiat
pgrep -fl fbcontinue.py          # doit ne plus rien afficher

# 3. Optionnel : restaurer la config sauvée dans le repo
cp tools/fbcontinue/fbcontinue-state.json ~/.fbcontinue-state.json

# 4. Lancer détaché depuis le repo (survit au Ctrl+C / à la fermeture du terminal)
nohup python3 tools/fbcontinue/fbcontinue.py >> ~/fbcontinue.stdout 2>&1 &

# 5. Vérifier le démarrage
cat ~/fbcontinue.pid
tail -n 5 ~/fbcontinue.log       # ligne « démarrage pid=... poll=1800s »
```

Suivi en continu : `tail -f ~/fbcontinue.log`

## Arrêter

```sh
touch ~/fbcontinue.stop              # propre, au cycle suivant
# ou
kill "$(cat ~/fbcontinue.pid)"       # immédiat
```

## Mode test (sans envoi)

```sh
python3 tools/fbcontinue/fbcontinue.py --dry-run --max-cycles=3
```

Attention : même en `--dry-run`, le script écrase `~/fbcontinue.pid` et
supprime `~/fbcontinue.stop`. À n'utiliser que quand aucun démon ne tourne.
