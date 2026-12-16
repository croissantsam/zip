#!/usr/bin/env python3
"""
fbcontinue.py — surveille les 4 sessions Freebuff (HTML, DOM, REFTEST, RESEAU)
et relance celles qui s'arrêtent (point vert dans la sidebar, ou session hors
section "Working"), en leur envoyant leur brouillon pré-rempli + une consigne
"continue jusqu'au bout". Journalise tout dans ~/fbcontinue.log.

Arrêt :  touch ~/fbcontinue.stop   (arrêt propre au cycle suivant)
      ou kill $(cat ~/fbcontinue.pid)
Mode test sans action :  python3 fbcontinue.py --dry-run --max-cycles 3
"""
import subprocess, sys, os, time, re, json, traceback, unicodedata, urllib.request, urllib.error, difflib
from PIL import Image

HOME = os.path.expanduser("~")
LOG_PATH = os.path.join(HOME, "fbcontinue.log")
PID_PATH = os.path.join(HOME, "fbcontinue.pid")
STOP_PATH = os.path.join(HOME, "fbcontinue.stop")
STATE_PATH = os.path.join(HOME, ".fbcontinue-state.json")
HELPERS = os.path.join(HOME, ".fbcontinue-helpers")
TMP = os.path.join(HELPERS, "tmp")
SESSIONS = ["HTML", "DOM", "REFTEST", "RESEAU", "SVG", "CONFORMANCE"]
POLL_S = 1800            # intervalle entre deux contrôles des sessions (30 min)
VERIFY_POLL_S = 15       # après un envoi, vérification toutes les 15 s
MIN_GAP_S = 240          # anti-doublon par session
VERIFY_ROUNDS = 6        # 6 x 15 s pour confirmer le retour en Working

def log(msg):
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {msg}"
    print(line, flush=True)
    with open(LOG_PATH, "a", encoding="utf-8") as f:
        f.write(line + "\n")

def run(cmd, inp=None, timeout=60):
    return subprocess.run(cmd, input=inp, capture_output=True, text=True, timeout=timeout)

# ---------------- helpers Swift (compilés une fois) ----------------
CLICK_SWIFT = r'''
import CoreGraphics
import Foundation
let a = CommandLine.arguments
let x = Double(a[1])!; let y = Double(a[2])!
let n = a.count > 3 ? Int(a[3])! : 1
let pt = CGPoint(x: x, y: y)
let src = CGEventSource(stateID: .hidSystemState)
for i in 1...n {
  if let mv = CGEvent(mouseEventSource: src, mouseType: .mouseMoved, mouseCursorPosition: pt, mouseButton: .left) { mv.post(tap: .cghidEventTap) }
  Thread.sleep(forTimeInterval: 0.12)
  if let dn = CGEvent(mouseEventSource: src, mouseType: .leftMouseDown, mouseCursorPosition: pt, mouseButton: .left) {
    dn.setIntegerValueField(.mouseEventClickState, value: Int64(i)); dn.post(tap: .cghidEventTap)
  }
  Thread.sleep(forTimeInterval: 0.12)
  if let up = CGEvent(mouseEventSource: src, mouseType: .leftMouseUp, mouseCursorPosition: pt, mouseButton: .left) {
    up.setIntegerValueField(.mouseEventClickState, value: Int64(i)); up.post(tap: .cghidEventTap)
  }
  Thread.sleep(forTimeInterval: 0.25)
}
'''
OCR_SWIFT = r'''
import Vision
import Foundation
let path = CommandLine.arguments[1]
let url = URL(fileURLWithPath: path)
let req = VNRecognizeTextRequest()
req.recognitionLevel = .accurate
req.recognitionLanguages = ["fr-FR", "en-US"]
req.usesLanguageCorrection = true
let handler = VNImageRequestHandler(url: url, options: [:])
try! handler.perform([req])
var items: [(Double, Double, String)] = []
for o in req.results ?? [] {
  if let top = o.topCandidates(1).first {
    let b = o.boundingBox
    items.append((b.minX, 1.0 - b.maxY, top.string))
  }
}
items.sort { a, b in
  if abs(a.1 - b.1) > 0.012 { return a.1 < b.1 }
  return a.0 < b.0
}
for (x, y, s) in items { print(String(format: "%.3f %.3f %@", x, y, s)) }
'''
LISTWIN_SWIFT = r'''
import CoreGraphics
import Foundation
let opts = CGWindowListOption(arrayLiteral: [.excludeDesktopElements])
if let list = CGWindowListCopyWindowInfo(opts, kCGNullWindowID) as? [[String:Any]] {
  for w in list {
    let owner = w[kCGWindowOwnerName as String] as? String ?? ""
    if owner == "Freebuff" {
      let num = w[kCGWindowNumber as String] as? Int ?? 0
      let name = w[kCGWindowName as String] as? String ?? ""
      var bx = 0.0, by = 0.0, bw = 0.0, bh = 0.0
      if let b = w[kCGWindowBounds as String] as? [String:Any] {
        bx = (b["X"] as? Double) ?? 0; by = (b["Y"] as? Double) ?? 0
        bw = (b["Width"] as? Double) ?? 0; bh = (b["Height"] as? Double) ?? 0
      }
      print("\(num) \(bx) \(by) \(bw) \(bh) \(name)")
    }
  }
}
'''

def ensure_helpers():
    os.makedirs(TMP, exist_ok=True)
    for name, src in [("clickglobal", CLICK_SWIFT), ("fbocr", OCR_SWIFT), ("listwin2", LISTWIN_SWIFT)]:
        binary = os.path.join(HELPERS, name)
        if os.path.exists(binary):
            continue
        spath = os.path.join(HELPERS, name + ".swift")
        with open(spath, "w") as f:
            f.write(src)
        log(f"compilation helper {name}…")
        r = run(["swiftc", "-O", "-o", binary, spath], timeout=300)
        if r.returncode != 0:
            raise RuntimeError(f"swiftc {name} échec: {r.stderr[-500:]}")
        log(f"helper {name} prêt")

def window_main():
    r = run([os.path.join(HELPERS, "listwin2")], timeout=30)
    best = None
    for line in r.stdout.splitlines():
        parts = line.split()
        if len(parts) < 5:
            continue
        try:
            wid, x, y, w, h = int(parts[0]), float(parts[1]), float(parts[2]), float(parts[3]), float(parts[4])
        except ValueError:
            continue
        name = " ".join(parts[5:])
        if w < 400 or h < 300:
            continue
        area = w * h
        # Deux fenêtres Freebuff de même taille peuvent coexister sur des
        # Spaces différents (connexion) : préférer la fenêtre principale.
        score = area * (2 if "One free AI" in name else 1)
        if best is None or score > best["score"]:
            best = {"id": wid, "x": x, "y": y, "w": w, "h": h, "area": area, "score": score, "name": name}
    return best

def capture(win_id, fname="fb.png"):
    path = os.path.join(TMP, fname)
    r = run(["screencapture", f"-l{win_id}", "-o", "-x", path], timeout=30)
    if r.returncode != 0 or not os.path.exists(path):
        raise RuntimeError(f"screencapture échec: {r.stderr[-300:]}")
    return path

def capture_visible(win_id, fname="fb.png", tries=2):
    """Capture la fenêtre; si elle est sur un autre Space/écran, bascule
    automatiquement sur Freebuff (activation) puis réessaie."""
    last_err = None
    for i in range(tries + 1):
        try:
            return capture(win_id, fname)
        except Exception as e:
            last_err = e
            if i < tries:
                log("capture impossible (autre Space/écran?) — bascule automatique sur Freebuff")
                activate()
                time.sleep(2)
    raise last_err

def load_state():
    try:
        with open(STATE_PATH, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}

def save_state(st):
    tmp = STATE_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(st, f, ensure_ascii=False, indent=1)
    os.replace(tmp, STATE_PATH)

def ocr(path):
    r = run([os.path.join(HELPERS, "fbocr"), path], timeout=90)
    out = []
    for line in r.stdout.splitlines():
        m = re.match(r"([\d.]+) ([\d.]+) (.*)", line)
        if m:
            out.append((float(m.group(1)), float(m.group(2)), m.group(3)))
    return out

def green_clusters(im, x0f, x1f, y0f, y1f, step=2):
    w, h = im.size
    box = (int(w * x0f), int(h * y0f), int(w * x1f), int(h * y1f))
    crop = im.crop(box)
    cw, ch = crop.size
    px = crop.load()
    pts = []
    for yy in range(0, ch, step):
        for xx in range(0, cw, step):
            p = px[xx, yy]
            if p[1] > 140 and p[1] > p[0] + 40 and p[1] > p[2] + 40:
                pts.append((xx, yy))
    if not pts:
        return []
    pts.sort(key=lambda q: q[1])
    clusters, cur = [], [pts[0]]
    for p in pts[1:]:
        if p[1] - cur[-1][1] <= 3 * step:
            cur.append(p)
        else:
            clusters.append(cur); cur = [p]
    clusters.append(cur)
    out = []
    for c in clusters:
        xs = [p[0] for p in c]; ys = [p[1] for p in c]
        out.append({
            "cx": (x0f + (sum(xs) / len(xs)) / w),
            "cy": (y0f + (sum(ys) / len(ys)) / h),
            "bw": (max(xs) - min(xs)) / w, "bh": (max(ys) - min(ys)) / h,
            "n": len(c),
        })
    return out

def is_dot(cl):
    return cl["bw"] <= 0.010 and cl["bh"] <= 0.014 and cl["n"] >= 20

def sidebar_parse(img_path):
    im = Image.open(img_path)
    w, h = im.size
    crop_path = os.path.join(TMP, "sidebar.png")
    im.crop((0, 0, int(w * 0.22), h)).save(crop_path)
    lines = ocr(crop_path)
    working_y, settled_y = None, None
    for (x, y, t) in lines:
        if t.strip().lower().startswith("working"):
            working_y = y
        if t.strip().lower().startswith("settled"):
            settled_y = y
    sessions = {}
    for (x, y, t) in lines:
        tok = find_session_token(t)
        if tok:
            if working_y is not None and y > working_y and (settled_y is None or y < settled_y):
                section = "working"
            elif settled_y is not None and y > settled_y:
                section = "settled"
            else:
                section = "recent"
            sessions[tok] = {"y": y, "section": section, "dot": False}
    for cl in green_clusters(im, 0.0, 0.22, 0.0, 1.0):
        if not is_dot(cl):
            continue
        best, bestd = None, 1e9
        for name, info in sessions.items():
            d = abs(info["y"] - cl["cy"])
            if d < bestd:
                best, bestd = name, d
        if best and bestd < 0.025:
            sessions[best]["dot"] = True
    return sessions

def find_session_token(text):
    # Sessions renommées dans Freebuff, ex. « Plan Pour Réseau Sans Agents » :
    # on matche le mot-clé normalisé (sans accents) dans le nom affiché.
    norm = unicodedata.normalize("NFKD", text.upper())
    norm = "".join(c for c in norm if not unicodedata.combining(c))
    for word in re.findall(r"[A-Z]+", norm):
        if word in SESSIONS:
            return word
    return None

def header_session(img_path):
    im = Image.open(img_path)
    w, h = im.size
    crop_path = os.path.join(TMP, "header.png")
    im.crop((int(w * 0.12), 0, int(w * 0.40), int(h * 0.06))).save(crop_path)
    for (x, y, t) in sorted(ocr(crop_path), key=lambda r: r[1]):
        tok = find_session_token(t)
        if tok:
            return tok
    return None

def input_draft(img_path):
    im = Image.open(img_path)
    w, h = im.size
    crop_path = os.path.join(TMP, "input.png")
    im.crop((int(w * 0.22), int(h * 0.70), int(w * 0.70), h)).save(crop_path)
    lines = ocr(crop_path)
    anchor = None
    for (x, y, t) in lines:
        if "High" in t:
            anchor = y
            break
    if anchor is None:
        anchor = 0.90
    draft = []
    for (x, y, t) in lines:
        if anchor - 0.38 < y < anchor - 0.04:
            s = t.strip().lstrip("•·- ").strip()
            if len(s) >= 2 and s not in ("+",):
                draft.append(s)
    text = " ".join(draft).strip()
    # Placeholder générique d'un champ vide != brouillon de session
    low = text.lower()
    if any(m in low for m in ["ask freebuff", "type a message", "added to the queue", "use / for commands"]):
        return ""
    return text

def send_button_present(img_path):
    """Bouton vert (flèche d'envoi) présent = texte déjà tapé (par l'utilisateur).
    Petit carré vert uniquement : exclut les grandes bannières pub vertes."""
    im = Image.open(img_path)
    for cl in green_clusters(im, 0.58, 0.80, 0.83, 1.0):
        if 0.008 < cl["bw"] < 0.035 and 0.012 < cl["bh"] < 0.055 and cl["n"] >= 120:
            return True
    return False

def row_click_point(img_path, y_frac, win):
    """Convertit la position OCR (fraction de l'image capturée) en point
    global cliquable. La capture peut inclure une marge verticale (ombre /
    barre de menu d'un autre écran) : img_h_pts != win_h, décalage réparti."""
    with Image.open(img_path) as im:
        iw, ih = im.size
    scale = iw / win["w"]
    img_h_pt = ih / scale
    # Marge de capture observée en haut de l'image (fenêtre sur écran
    # secondaire) : tout l'excédent de hauteur est au-dessus de la fenêtre.
    top_offset = img_h_pt - win["h"]
    y_pt = win["y"] + (y_frac + 0.008) * img_h_pt - top_offset
    return win["x"] + 160, y_pt

def activate():
    run(["osascript", "-e", 'tell application "Freebuff" to activate'], timeout=20)

def click(pt_x, pt_y):
    run([os.path.join(HELPERS, "clickglobal"), str(int(pt_x)), str(int(pt_y)), "1"], timeout=20)
    time.sleep(0.3)

def paste_text(text):
    run(["pbcopy"], inp=text, timeout=20)
    run(["osascript", "-e",
         'tell application "System Events" to keystroke "a" using command down', ], timeout=20)
    time.sleep(0.3)
    run(["osascript", "-e",
         'tell application "System Events" to keystroke "v" using command down'], timeout=20)
    time.sleep(0.8)

def press_return():
    run(["osascript", "-e", 'tell application "System Events" to key code 36'], timeout=20)

FR_SUFFIX = " Continue jusqu'à terminer complètement ce travail, sans t'arrêter avant la fin."
EN_SUFFIX = " Keep going until this work is fully finished; do not stop before the end."
FR_GENERIC = "Continue ton travail là où tu en étais, jusqu'à ce qu'il soit entièrement terminé, sans t'arrêter avant la fin."
EN_GENERIC = "Continue your work from where you left off until it is fully finished; do not stop before the end."

def compose(session, draft):
    if draft and len(draft) >= 15:
        fr_markers = ["continue avec", "continue à", "implémenter", "nécessaire", "échec", "jusqu'à"]
        low = draft.lower()
        is_fr = any(m in low for m in fr_markers) or sum(c in draft for c in "àâäéèêëîïôöùûüç") >= 2
        suffix = FR_SUFFIX if is_fr else EN_SUFFIX
        if "sans t'arrêter" not in low and "do not stop" not in low:
            return draft.rstrip() + suffix, "brouillon"
        return draft, "brouillon"
    generic = EN_GENERIC if session == "HTML" else FR_GENERIC
    return generic, "générique (pas de brouillon lu)"

SUBJECT_LABEL = {
    "RESEAU": "réseau (fetch/xhr/cookies)",
    "REFTEST": "reftests css/",
    "HTML": "html/",
    "DOM": "dom/",
    "SVG": "svg/",
    "CONFORMANCE": "conformance-checkers/",
}
COVERED_PREFIXES = ["dom/", "fetch/", "cookies/", "xhr/", "html/", "svg/",
                    "url/", "css/ reftests", "conformance-checker"]
def _status_doc_path():
    cands = [os.environ.get("FBCONTINUE_STATUS_DOC", ""),
             os.path.expanduser("~/Dev/zip-brooo/docs/conformance-status.md"),
             os.path.expanduser("~/Dev/zip-bro/docs/conformance-status.md")]
    for c in cands:
        if c and os.path.exists(c):
            return c
    return cands[1]
STATIC_CANDIDATES = [("css/ testharness", "7 518 fichiers restants (14,7 % du restant)"),
                     ("domparsing/", "23 fichiers restants (0,0 % du restant, stream API)"),
                     ("mathml/", "495 fichiers restants (1,0 % du restant)"),
                     ("shadow-dom/", "367 fichiers restants (0,7 % du restant)"),
                     ("content-security-policy/", "878 fichiers restants (1,7 % du restant)"),
                     ("referrer-policy/", "1 483 fichiers restants (2,9 % du restant)"),
                     ("navigation-api/", "494 fichiers restants (1,0 % du restant)"),
                     ("webvtt/", "328 fichiers restants (0,6 % du restant)"),
                     ("service-workers/", "278 fichiers restants (0,5 % du restant)"),
                     ("mixed-content/", "387 fichiers restants (0,8 % du restant)"),
                     ("areas with no runner", "8 933 fichiers restants (17,5 % du restant)"),
                     ("test262 (host Zip)", "2,8 % restant (97,2 % de cas passants)")]

def _num(s):
    digits = re.sub(r"\D", "", s or "")
    return int(digits) if digits else None

def subject_complete(draft, context):
    """Détecte un sujet terminé à 100% dans le dernier rapport (OCR).
    Exige un total significatif (>=100) et un mot-clé de suite/sujet sur la
    ligne, pour éviter les lignes 'fichier X passe 480/480' isolées."""
    text = (draft or "") + "\n" + (context or "")
    low = text.lower()
    for phrase in ["tous les tests passent", "every test passes", "all tests pass",
                   "plus aucun échec", "no failures remain", "remaining 0%",
                   "restant 0 %", "restent à 0%"]:
        if phrase in low:
            return True, f"phrase '{phrase}'"
    keywords = ["dom", "fetch", "html", "css", "xhr", "cookies", "url", "reftest",
                "test262", "mathml", "svg", "suite", "total"]
    # Niveau suite exigé sur la ligne (run complet / suite / total / harness…) :
    # un ratio égal sur un sous-groupe ou un fichier ne suffit pas.
    suite_pat = re.compile(r"\b(passage complet|run complet|complete run|suites?|totals?|ensemble|whole|harness)\b")
    for line in text.splitlines():
        llow = line.lower()
        if not any(k in llow for k in keywords):
            continue
        if not suite_pat.search(llow):
            continue
        for pat in [r"(\d[\d\s,\.]*?)\s*/\s*(\d[\d\s,\.]*)",
                    r"(\d[\d\s,\.]*?)\s+(?:of|sur)\s+(\d[\d\s,\.]*)"]:
            for a_s, b_s in re.findall(pat, line):
                a, b = _num(a_s), _num(b_s)
                if a is not None and b is not None and a == b and b >= 100:
                    return True, line.strip()[:160]
        if "100%" in line or "100 %" in line:
            return True, line.strip()[:160]
    return False, ""

def next_subject_candidates():
    """Prochains sujets non couverts ni terminés, lus dans
    docs/conformance-status.md (tableau 'Remaining test files by part').
    Retourne [(aire, libellé du restant)], priorisés: d'abord les sujets
    actionnables (harness/expectations existants, travail identifié dans
    'Where the work is'), puis par nombre de fichiers restants."""
    raw = []  # (aire, fichiers_restants, part_du_restant)
    doc_ok = False
    try:
        with open(_status_doc_path(), encoding="utf-8") as f:
            doc_ok = True
            for line in f:
                if not line.startswith("|"):
                    continue
                cells = [c.strip() for c in line.split("|")]
                # Part | Test files | Pass | Fail | Skip | Not run | Remaining | Share
                if len(cells) < 9:
                    continue
                area = cells[1].replace("`", "").replace("**", "").strip()
                remaining = _num(cells[7])
                if not area or remaining is None or remaining <= 0:
                    continue
                key = area.lower()
                if key == "total" or key == "conformance-checkers/" \
                        or any(key.startswith(p) for p in COVERED_PREFIXES):
                    continue
                raw.append((area, remaining, cells[8].replace(" ", "")))
    except OSError:
        raw = []
    if not doc_ok or not raw:
        return list(STATIC_CANDIDATES)
    if not any("test262" in a for a, _, _ in raw):
        raw.append(("test262 (host Zip)", 2267, "2,8%"))
    preferred = ["css/ testharness", "domparsing/", "mathml/", "shadow-dom/",
                 "content-security-policy/", "referrer-policy/", "navigation-api/",
                 "webvtt/", "service-workers/", "mixed-content/",
                 "areas with no runner", "test262 (host zip)"]
    def sort_key(t):
        try:
            idx = preferred.index(t[0].lower())
        except ValueError:
            idx = 99
        return (idx, -t[1])
    raw.sort(key=sort_key)
    out = []
    for area, remaining, share in raw[:12]:
        n = f"{remaining:,}".replace(",", " ")
        out.append((area, f"{n} fichiers restants ({share} du restant)"))
    return out

def pivot_fallback(session, reason, candidates):
    cand = candidates[0][0] if candidates else "domparsing/"
    if session == "HTML":
        return (f"Your current subject is at 100% ({reason}). Verify with a complete run "
                f"(--complete) that it really is; if so, close it and move to the new subject "
                f"{cand}: run a complete targeted run, group failures by cause, fix the largest "
                f"simple group without editing upstream tests (expectations in "
                f"tests/zip-expectations/), then update docs/conformance-status.md with the real "
                f"numbers. Do not stop before this first lot of the new subject is done; if the "
                f"run shows your subject is not at 100%, continue it on its largest remaining group.")
    return (f"Ton sujet actuel est à 100% ({reason}). Vérifie par un run complet "
            f"(--complete) que c'est bien le cas ; si oui, clos ce sujet et passe au nouveau sujet "
            f"{cand} : lance un run ciblé complet, groupe les échecs par cause, corrige le plus gros "
            f"groupe simple sans éditer les tests upstream (expectations dans "
            f"tests/zip-expectations/), puis mets à jour docs/conformance-status.md avec les chiffres "
            f"réels. Ne t'arrête pas avant la fin de ce premier lot du nouveau sujet ; si le run "
            f"montre que ton sujet n'est pas à 100%, continue-le sur son plus gros groupe restant.")

def pane_context(img_path):
    """Texte OCR du panneau principal (dernier rapport visible à l'écran)."""
    im = Image.open(img_path)
    w, h = im.size
    crop_path = os.path.join(TMP, "pane.png")
    im.crop((int(w * 0.20), int(h * 0.05), int(w * 0.85), int(h * 0.83))).save(crop_path)
    lines = [t.strip() for (_, _, t) in ocr(crop_path) if t.strip()]
    return "\n".join(lines)[-3500:]

def compose_with_agent(session, draft, context, subject_done=False, candidates=None, last_msg=""):
    """Fait rédiger le message de relance par un petit modèle (OpenRouter).
    Si subject_done, le message demande de quitter le sujet à 100% et de
    passer à un nouveau sujet candidat. Retourne (texte, modèle) ou
    (None, motif) — l'appelant retombe alors sur le repli (bascule fixe si
    subject_done, sinon brouillon + suffixe fixe)."""
    key = os.environ.get("OPENROUTER_API_KEY", "")
    if not key:
        return None, "pas de clé OPENROUTER_API_KEY"
    models = [m for m in [os.environ.get("FBCONTINUE_MODEL", ""),
                           "mistralai/mistral-nemo",
                           "meta-llama/llama-3.1-8b-instruct"] if m]
    if subject_done:
        # Un seul essai agent, sinon gabarit de bascule déterministe (plus fiable).
        models = models[:1]
    lang = "anglais" if draft and not re.search(r"[àâäéèêëîïôöùûüç]|[Cc]ontinue (avec|à)", draft) else "français"
    system = ("Tu es un superviseur de sessions de codage (application Zip). À partir du dernier "
              "état d'une session arrêté, tu écris uniquement le prochain message à lui envoyer. "
              "Règles: 1 à 3 phrases précises et actionnables, basées sur le résultat visible "
              "(fichiers, lots, tests, limites restantes), une seule prochaine étape prioritaire, "
              "dans la langue demandée. Termine en demandant de ne pas s'arrêter avant la fin "
              "complète de cette étape. Aucun préambule, aucun guillemet, pas de markdown. "
              "Base-toi en priorité sur le DERNIER MESSAGE REÇU de l'IA de la session (son dernier "
              "rapport visible à l'écran: résultat obtenu, limites restantes, prochaines étapes "
              "annoncées) et écris la suite logique à partir de ce rapport. Le brouillon placeholder "
              "de l'interface n'est qu'une suggestion secondaire: ne le recopie pas tel quel, "
              "inspire-t'en seulement si cohérent avec le rapport reçu. Ne répète pas le dernier "
              "message déjà envoyé à la session.")
    if subject_done:
        system += (" CAS PARTICULIER: le sujet de cette session est à 100%. Ne demande surtout "
                   "pas de continuer ce sujet. Dis de vérifier par un run complet (--complete) "
                   "que le sujet est bien à 100% (si ce n'est pas le cas, continuer le sujet sur "
                   "son plus gros groupe restant), sinon de passer à UN nouveau sujet choisi parmi "
                   "les candidats, en le nommant explicitement dans le message "
                   "(non couvert par les sessions RESEAU, REFTEST, HTML, DOM, SVG, CONFORMANCE "
                   "et pas à 100%): commencer par un run ciblé complet, grouper les échecs par "
                   "cause, corriger le plus gros groupe simple, ne jamais éditer les tests upstream "
                   "(expectations dans tests/zip-expectations/), mettre à jour "
                   "docs/conformance-status.md avec les chiffres réels à la fin du lot.")
    else:
        system += (" Si le sujet de la session n'est pas à 100%, reste sur ce sujet: "
                   "ne propose pas de changer de sujet.")
    cand_str = ", ".join(f"{a} ({r})" for a, r in (candidates or []))
    user = (f"Session {session} (sujet: {SUBJECT_LABEL.get(session, session)}). "
            f"Langue du message: {lang}.\n"
            f"{'Sujet de la session TERMINÉ À 100%. Candidats pour le prochain sujet: ' + cand_str + chr(10) if subject_done else ''}"
            f"Dernier message reçu de l'IA (son rapport visible à l'écran, OCR, ignore les pubs):\n{context}\n"
            f"Brouillon placeholder (suggestion secondaire de l'interface): {draft or '(aucun)'}\n"
            f"Écris uniquement le message à envoyer à cette session "
            f"{'pour passer au nouveau sujet choisi.' if subject_done else 'pour continuer son travail.'}")
    for model in models:
        body = {"model": model,
                "messages": [{"role": "system", "content": system},
                             {"role": "user", "content": user}],
                "temperature": 0.4, "max_tokens": 300}
        req = urllib.request.Request(
            "https://openrouter.ai/api/v1/chat/completions",
            data=json.dumps(body).encode(),
            headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
        try:
            resp = json.load(urllib.request.urlopen(req, timeout=45))
            text = resp["choices"][0]["message"]["content"].strip()
        except Exception as e:
            log(f"agent {model} échec: {e}")
            continue
        text = re.sub(r"```[a-z]*", "", text).strip().strip('"').strip()
        text = re.sub(r"\s+", " ", text).strip()
        low = text.lower()
        if not (30 <= len(text) <= 700) or "as an ai" in low or "en tant qu'ia" in low \
                or any(m in low for m in ["allowance", "which country", "sign in to freebuff"]):
            log(f"agent {model} réponse rejetée: {text[:120]!r}")
            continue
        if last_msg:
            def _cmp(s):
                return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9àâäéèêëîïôöùûüç ]", " ", s.lower())).strip()
            if difflib.SequenceMatcher(None, _cmp(text), _cmp(last_msg)).ratio() >= 0.85:
                log(f"agent {model} réponse rejetée (répétition du dernier message): {text[:120]!r}")
                continue
        if subject_done:
            norm = unicodedata.normalize("NFKD", low)
            norm = "".join(c for c in norm if not unicodedata.combining(c))
            stems = [re.sub(r"[^a-z0-9]+", "", a.lower().split("/")[0].split(" ")[0])
                     for a, _ in (candidates or [])]
            stems = [s for s in stems if len(s) >= 3]
            compact = re.sub(r"[^a-z0-9]+", "", norm)
            if stems and not any(s in compact for s in stems):
                log(f"agent {model} réponse rejetée (aucun nouveau sujet candidat nommé): {text[:120]!r}")
                continue
        return text, model
    return None, "tous les modèles ont échoué"

def words_ok(expected, ocr_text):
    ew = re.findall(r"[a-zàâäéèêëîïôöùûüç0-9]+", expected.lower())[:6]
    ow = set(re.findall(r"[a-zàâäéèêëîïôöùûüç0-9]+", ocr_text.lower()))
    return sum(1 for x in ew if x in ow) >= 4

def nudge(session, win, dry_run=False):
    log(f"NUDGE {session} début")
    # 1) ouvrir la session si besoin
    img = capture_visible(win["id"])
    open_sess = header_session(img)
    if open_sess != session:
        ok = False
        # Recherche verticale auto-calibrante: le point calculé peut être
        # décalé de quelques points selon la disposition de l'écran.
        for attempt, dy in enumerate([0, -14, 14, -28, 28]):
            cap = capture_visible(win["id"])
            st = sidebar_parse(cap)
            info = st.get(session)
            if not info:
                log(f"NUDGE {session} introuvable dans la sidebar (tentative {attempt+1}), abandon")
                return False
            activate(); time.sleep(0.8)
            cx, cy = row_click_point(cap, info["y"], win)
            click(cx, cy + dy)
            time.sleep(2.5)
            img = capture_visible(win["id"])
            if header_session(img) == session:
                ok = True
                break
            log(f"NUDGE {session} clic ligne sans effet (tentative {attempt+1}, dy={dy:+d})")
        if not ok:
            log(f"NUDGE {session} ABANDON: session non ouverte après 5 clics")
            return False
    # 2) lire le brouillon + garde-fou (texte déjà tapé par l'utilisateur)
    img = capture_visible(win["id"])
    draft = input_draft(img)
    log(f"NUDGE {session} brouillon lu: {draft[:200]!r}")
    modal_markers = ["allowance", "which country", "not using a vpn", "sign in to freebuff", "continue with google"]
    if any(m in draft.lower() for m in modal_markers):
        log(f"NUDGE {session} ALERTE: pop-up de connexion/vérification détectée dans le champ — abandon, aucune frappe")
        return False
    if send_button_present(img):
        log(f"NUDGE {session} bouton d'envoi déjà présent (texte tapé?) — abandon, aucun collage")
        return False
    context = pane_context(img)
    done, reason = subject_complete(draft, context)
    candidates = next_subject_candidates() if done else []
    if done:
        log(f"NUDGE {session} SUJET TERMINÉ détecté ({reason}) — bascule vers un nouveau sujet parmi: "
            + ", ".join(a for a, _ in candidates[:5]))
    last_msg = load_state().get(session, {}).get("msg", "")
    agent_text, agent_info = compose_with_agent(session, draft, context,
                                                subject_done=done, candidates=candidates,
                                                last_msg=last_msg)
    if agent_text:
        msg, origin = agent_text, f"agent pivot {agent_info}" if done else f"agent {agent_info}"
    elif done:
        log(f"NUDGE {session} compositeur agent indisponible ({agent_info}), repli bascule fixe")
        msg, origin = pivot_fallback(session, reason, candidates), "pivot fixe"
    else:
        log(f"NUDGE {session} compositeur agent indisponible ({agent_info}), repli brouillon fixe")
        msg, origin = compose(session, draft)
    log(f"NUDGE {session} message ({origin}): {msg[:250]!r}")
    if dry_run:
        log(f"NUDGE {session} DRY-RUN: pas d'envoi")
        return False
    # 3) coller (2 tentatives si le focus du champ a été perdu)
    pasted = ""
    for attempt in range(2):
        activate(); time.sleep(0.8)
        click(win["x"] + 0.47 * win["w"], win["y"] + win["h"] - 115)
        time.sleep(0.6)
        paste_text(msg)
        img = capture_visible(win["id"])
        pasted = input_draft(img)
        log(f"NUDGE {session} après collage (tentative {attempt+1}), champ lu: {pasted[:200]!r}")
        if words_ok(msg, pasted):
            break
    if not words_ok(msg, pasted):
        log(f"NUDGE {session} ABANDON: collage non vérifié, rien envoyé")
        return False
    # 4) envoyer
    press_return()
    log(f"NUDGE {session} ENVOYÉ")
    state = load_state()
    state[session] = {"msg": msg, "origin": origin,
                      "time": time.strftime("%Y-%m-%d %H:%M:%S")}
    save_state(state)
    # 5) vérifier le retour en Working
    for i in range(VERIFY_ROUNDS):
        time.sleep(VERIFY_POLL_S)
        st = sidebar_parse(capture_visible(win["id"]))
        info = st.get(session)
        log(f"NUDGE {session} vérif {i+1}: section={info['section'] if info else '?'} dot={info['dot'] if info else '?'}")
        if info and info["section"] == "working":
            log(f"NUDGE {session} CONFIRMÉ en Working")
            return True
    log(f"NUDGE {session} ATTENTION: retour en Working non observé après envoi (message envoyé quand même, journalisé)")
    return True

def cycle(dry_run, last_nudge):
    win = window_main()
    if not win:
        log("Freebuff introuvable (fenêtre principale), attente")
        return
    try:
        img = capture_visible(win["id"])
    except Exception:
        log("fenêtre Freebuff toujours incapturable après bascule automatique, attente")
        return
    st = sidebar_parse(img)
    open_sess = header_session(img)
    desc = {k: f"{v['section']}{'*' if v['dot'] else ''}" for k, v in st.items()}
    log(f"état: ouvert={open_sess} sessions={desc} fenêtre={int(win['w'])}x{int(win['h'])}@{int(win['x'])},{int(win['y'])}")
    candidates = []
    for name in SESSIONS:
        info = st.get(name)
        if not info:
            continue
        if info["section"] in ("working", "settled"):
            continue
        candidates.append((0 if info["dot"] else 1, name))
    candidates.sort()
    if not candidates:
        return
    for _, name in candidates:
        gap = time.time() - last_nudge.get(name, 0)
        if gap < MIN_GAP_S:
            log(f"{name} arrêtée mais cooldown ({int(gap)}s/{MIN_GAP_S}s), attente")
            continue
        if nudge(name, win, dry_run=dry_run):
            last_nudge[name] = time.time()
        # contrôle toutes les 30 min : on relance toutes les sessions arrêtées
        # trouvées pendant ce contrôle, puis on attend le prochain cycle.

def main():
    dry_run = "--dry-run" in sys.argv
    max_cycles = None
    for a in sys.argv:
        if a.startswith("--max-cycles="):
            max_cycles = int(a.split("=")[1])
    if os.path.exists(STOP_PATH):
        os.remove(STOP_PATH)
    with open(PID_PATH, "w") as f:
        f.write(str(os.getpid()))
    ensure_helpers()
    log(f"démarrage pid={os.getpid()} dry_run={dry_run} poll={POLL_S}s")
    last_nudge = {}
    n = 0
    while not os.path.exists(STOP_PATH):
        try:
            cycle(dry_run, last_nudge)
        except Exception:
            log("ERREUR cycle:\n" + traceback.format_exc()[-1500:])
        n += 1
        if max_cycles and n >= max_cycles:
            log("max-cycles atteint, arrêt")
            break
        for _ in range(POLL_S):
            if os.path.exists(STOP_PATH):
                break
            time.sleep(1)
    log("arrêt propre (stopfile)")

if __name__ == "__main__":
    main()
