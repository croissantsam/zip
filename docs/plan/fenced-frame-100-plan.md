# Le plan de continuation vers 100 % de `fenced-frame/`

> Exécuté le 2026-12-23 : les 9 fichiers passent (19 tests), y compris
> `intersection-observer` avec un `IntersectionObserver` borné dans `zip-js`
> et une validation `clip-path` de forme simple pour les éléments HTML.

Ce plan amène l'aire WPT `fenced-frame/` à 100 % de ses fichiers de test.
Les règles de test restent celles de §16 ([`07-testing.md`](../07-testing.md)) :
la suite est le test, aucun cas amont n'est modifié, et chaque nombre vient
d'un run réel. La frontière du moteur reste celle de
[`03-architecture.md`](../03-architecture.md) : l'élément et l'API de page
vivent dans `zip-js` et le chargement de cadre dans `zip-engine`, sans type
DOM, CSS ou layout dans l'API d'intégration. Un cadre fencé n'est pas une
isolation de processus réelle ; ce plan couvre le comportement observable
par la suite et le note comme limite.

Le travail touche `zip-js` (l'élément `HTMLFencedFrameElement`,
`FencedFrameConfig`, `Fence`, `window.fence`, l'état d'activation et de focus
par arbre fencé, `IntersectionObserver`), `zip-engine` seulement si le
chargement de cadre ou la géométrie doit exposer une donnée nouvelle (aucun
changement d'ABI `zip-ffi` ni de `zip-shell` attendu),
`tests/tools/wpt-harness` (ciblage du pointeur et du focus dans un
`<fencedframe>`, et une source de géométrie si la phase 5 la demande), et la
trace (`tests/zip-expectations/`, `docs/conformance/`, `gaps.md`, les fichiers
de sujet `zip-js/agents/` et `tests/tools/wpt-harness/AGENTS.md`).

## État actuel

Baseline enregistrée le 2026-12-23 au pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753`, par
`./target/debug/zip-wpt-harness fenced-frame --details --timeout 20 --out /tmp/wpt.fenced-frame.baseline.results` :

- **9 fichiers, 4 pass, 5 fail, 0 skip ; 19 tests : 6 passés, 13 échoués,
  0 expiré.**
  - `add-fencedframe-to-detached-iframe.https.html` : pass, 2/2.
  - `key-value-store.https.html` : pass, 1/1.
  - `parse-from-string-sandboxed-iframe.https.html` : pass, 1/1.
  - `subframe-loading.https.html` : pass, 1/1.
  - `fenced-frame-stub.https.html` : fail, 2/2. Première erreur :
    `HTMLFencedFrameElement is not defined`.
  - `setting-null-config-navigates-to-about-blank.https.html` : fail, 0/1.
    Première erreur : `ReferenceError: FencedFrameConfig is not defined`.
  - `intersection-observer.https.html` : fail, 0/1. Même erreur.
  - `user-activation.https.html` : fail, 0/1. Même erreur.
  - `script-focus.https.html` : fail, **1/9 passé, 8/9 échoués**. Le test
    qui passe est le dernier, « An cross-origin iframe can pull focus back
    and forth without activation ». Les 8 autres échouent sur
    `ReferenceError: FencedFrameConfig is not defined`.
- La page d'aire `docs/conformance/fenced-frame.md` et
  `tests/zip-expectations/wpt.fenced-frame.expectations` portent les 5 lignes
  `fail` ci-dessus. Le run ci-dessus reproduit ces lignes.

Ce qui existe déjà :

- `zip-js/src/frame/` charge un cadre `iframe`, `frame`, `object` ou `embed` :
  requête réseau par l'hôte, document et realm propres, `contentWindow`,
  `contentDocument`, `load`, `srcdoc`, `sandbox`, CSP `frame-src`,
  `X-Frame-Options`, historique de cadre, `name` et formulaire.
- `Navigator.userActivation` existe (`zip-js/src/broadcast.rs`) mais
  `isActive` et `hasBeenActive` renvoient tous les deux le drapeau transitoire
  `userActivationActive` du realm ; il n'y a ni activation persistante
  (`hasBeenActive`) ni propagation par arbre, ni barrière fencée.
- Le harnais sait cibler une action de pointeur (`pointerMove`,
  `pointerDown`, `pointerUp`) vers l'élément `origin` ; quand l'origine est
  un `iframe`, il entre dans le document du cadre et vise l'élément peint le
  plus profond. Il n'y a pas encore de règle pour un `fencedframe`.
- Le harnais sert les en-têtes `.headers`, les pipes `?pipe=header(...)` et
  le stockage `request.server.stash` des handlers Python, dont
  `/common/dispatcher/dispatcher.py` et `/fenced-frame/resources/key-value-store.py`
  ont besoin.
- `tests/tools/wpt-harness/AGENTS.md` décrit le driver de trame et les
  actions ; `tests/tools/longtail-areas.txt` contient `fenced-frame`.

Ce qui manque :

- `HTMLFencedFrameElement` (la balise `fencedframe` n'est ni dans la table
  `tag → interface` de `core-types.ts`, ni dans la table de réflexion, ni dans
  les listes de cadre ou de focus).
- `FencedFrameConfig`, `Fence`, `window.fence`, `window.onfencedtreeclick`.
- Le chargement d'un `<fencedframe>` à partir d'un `FencedFrameConfig` et la
  navigation vers `about:blank` quand `config` vaut `null`, avec la perte du
  contexte distant de l'ancien document.
- L'isolation de l'activation utilisateur et du focus à la frontière d'un
  cadre fencé, et l'accès `contentWindow`/`contentDocument` interdit à
  l'emboîtant.
- `IntersectionObserver` : aucun code dans `zip-js/src` ; `getBoundingClientRect`
  renvoie un rectangle nul (`install-04.ts`) et le harnais ne lance ni layout
  ni peinture. Aucun calcul de `transform` ni de `clip-path` n'existe dans
  la géométrie de page.

## Ce que 100 % veut dire

- Les 9 fichiers `.https.html` de l'aire passent entiers dans le résultat
  d'un run frais : les 4 fichiers verts restent verts, et les 5 fichiers en
  échec passent.
  - `fenced-frame-stub.https.html` : 2/2. `document.createElement('fencedframe')`
    donne une instance de `HTMLFencedFrameElement` ; `window.FencedFrameConfig`
    et `window.Fence` sont des fonctions non constructibles quand le cas le
    demande ; `window.fence` est `null` dans une page ordinaire ; les méthodes
    `reportEvent`, `setReportEventDataForAutomaticBeacons` et
    `getNestedConfigs` existent sur `Fence.prototype` ; écrire
    `fenced_frame.config = null` est accepté.
  - `setting-null-config-navigates-to-about-blank.https.html` : `attachFencedFrameContext()`
    charge le document exécuteur distant, `frame.execute(() => 'alive')`
    répond `'alive'`, `element.config` n'est pas `null`, puis
    `element.config = null` navigue vers `about:blank` et le contexte distant
    ne répond plus (le test le mesure par un délai de 500 ms/1 500 ms).
  - `user-activation.https.html` : un clic dans le cadre fencé C n'active que
    C ; un clic dans A active A, B et D (les iframes du même arbre) mais pas
    E (le second cadre fencé) ; `hasBeenActive` reste vrai après le clic.
  - `script-focus.https.html` : les 9 tests passent, dont les 8 règles de
    focus fencé et le test de régression `iframe` cross-origin.
  - `intersection-observer.https.html` : `IntersectionObserver` observe une
    cible dans le cadre fencé, rend `0,0,100,100,true` à l'observation,
    `10,20,90,80,true` après `transform: translate(-10px, -20px)` sur
    l'élément `fencedframe`, et `10,20,80,70,false` après
    `clipPath = 'inset(10px)'`.
- Aucun fichier sous `tests/wpt` n'est modifié. Une ligne d'attente n'est
  retirée qu'après un run frais qui montre `pass` pour ce fichier.
- **Plafond honnête à vérifier en phase 0.** `intersection-observer.https.html`
  demande une géométrie de layout réelle (position, taille, transformation et
  découpe du cadre, coordonnées de la cible dans le viewport du cadre) et une
  API `IntersectionObserver` complète. Le realm de page n'a aujourd'hui ni
  layout ni `IntersectionObserver`. Si la phase 0 montre qu'une source de
  géométrie générale et bornée n'existe pas sans un chantier hors de ce plan,
  ce fichier reste un échec documenté (ligne `fail` avec la raison dans
  `tests/zip-expectations/wpt.fenced-frame.expectations` et paragraphe dans
  `docs/conformance/gaps.md`), et « 100 % » est alors 8/9 fichiers avec le
  plafond écrit. Ne jamais fabriquer `0,0,100,100` ou une valeur attendue
  dans le harnais pour obtenir un pass.

## Décisions, avant tout code

1. **100 % pass par l'API réelle et les assertions des pages.** Les pages
   restent en lecture seule. Le harnais fournit seulement ce qu'un
   navigateur ou un utilisateur fournit : des actions de pointeur et de focus
   réellement ciblées, et l'environnement réseau. Aucune page n'est éditée,
   aucun résultat n'est marqué passé par le driver, aucun événement n'est
   inventé.

2. **Les interfaces suivent `tests/wpt/interfaces/fenced-frame.idl`.**
   - `HTMLFencedFrameElement` est un élément HTML dont le constructeur est
     `document.createElement('fencedframe')` ; il porte les attributs réfléchis
     `width`, `height`, `allow`, `sandbox` (`DOMTokenList`) et la propriété
     `config` (`FencedFrameConfig?`).
   - `FencedFrameConfig` n'est pas un simple stub : c'est l'objet qui porte
     l'URL de navigation vers le cadre. Le cas `fenced-frame-stub` attend
     `TypeError` sur `new FencedFrameConfig('https://example.com')`, alors
     que `resources/utils.js` construit `new FencedFrameConfig(url)` avec
     l'URL du document exécuteur distant, de même origine que la page. La
     règle générale à confirmer en phase 0 : le constructeur analyse l'URL ;
     il lève `TypeError` si l'URL est invalide ou si son origine n'est pas
     celle des réglages pertinents du constructeur ; il accepte une URL
     `http(s)` de même origine et la garde dans le config. La construction
     cross-origin et les URN de Protected Audience restent hors de ce plan
     (aucun des 9 cas ne les utilise) et sont notées dans `gaps.md`.
   - `Fence` n'est pas constructible ; `window.fence` est `null` dans une
     page ordinaire et une instance `Fence` dans un arbre de cadre fencé.
     `reportEvent`, `setReportEventDataForAutomaticBeacons` et
     `getNestedConfigs` existent sur le prototype ; leur comportement hors
     des cas épinglés n'est pas implémenté et reste noté comme limite.

3. **Un `<fencedframe>` réutilise le chargeur de cadre existant.** Le
   navigateur de `zip-js/src/frame/` sait déjà demander un document à l'hôte,
   ouvrir un realm et exécuter ses scripts ; c'est indispensable pour que le
   dispatcher distant (`fetch` + `Executor`) fonctionne dans le cadre. Le
   cadre fencé ajoute ses règles par-dessus :
   - `config` reçoit un `FencedFrameConfig` et démarre la navigation vers son
     URL ; `config = null` navigue vers `about:blank` et jette le contexte de
     l'ancien document ;
   - l'emboîtant ne lit jamais `contentWindow` ni `contentDocument` d'un
     cadre fencé (ils valent `null`), et un cadre fencé n'atteint pas
     l'emboîtant ;
   - la requête porte `Sec-Fetch-Dest: fencedframe` et le chargement vérifie
     l'en-tête de réponse `Supports-Loading-Mode: fenced-frame` comme le
     prévoit la spécification ; les pages des cas fournissent cet en-tête par
     `.headers` ou par pipe. Si cette vérification casse un flux du harnais,
     le harnais doit garder l'en-tête du pipe, pas la désactiver ;
   - un `<iframe>` placé dans un cadre fencé reste un iframe ordinaire du
     même arbre ; un `<fencedframe>` imbriqué ouvre un nouvel arbre.

4. **L'activation utilisateur appartient à un arbre fencé, pas à un realm.**
   Chaque arbre (la page de premier niveau et chaque document de cadre fencé)
   porte un état d'activation commun à ses iframes descendantes : drapeau
   transitoire `isActive`, drapeau persistant `hasBeenActive`. Un input
   approuvé dans un document de l'arbre active tout l'arbre ; il ne traverse
   jamais la frontière d'un cadre fencé. `navigator.userActivation` lit l'état
   de l'arbre du realm qui appelle. Le clic du harnais suit la même règle :
   cliquer dans un document cible l'arbre qui le contient.

5. **Le focus est fencé selon les règles de la spécification.** Un script dans
   un cadre fencé ne peut déplacer le focus script vers l'emboîtant qu'après
   une activation utilisateur, et cette traversée consomme l'activation
   transitoire. L'emboîtant peut toujours retirer le focus d'un cadre fencé.
   Un cadre fencé déjà focalisé peut déplacer le focus en son sein. Un autre
   cadre fencé ou un cadre fencé imbriqué ne peut pas retirer le focus.
   `window.focus()` suit la même frontière. Un `iframe`, même cross-origin,
   garde le comportement non fencé existant (déjà vert sur le 9e test).

6. **Le harnais cible un `<fencedframe>` comme un `iframe`, sans changer la
   sémantique des tests.** Une action dont `origin` est l'élément
   `fencedframe` entre dans le document du cadre et vise son élément le plus
   profond (ou, pour un clic destiné au cadre de premier niveau, l'élément
   sous le point dans ce cadre). Le driver ne décide pas lui-même qui reçoit
   l'activation : il envoie l'événement approuvé au realm du document ciblé,
   et la règle de l'arbre fencé fait le reste. Les actions sur `document.body`
   d'une page qui contient C et E activent l'arbre de la page (A, B, D) et
   pas E.

7. **`IntersectionObserver` est une vraie API sur une géométrie réelle.**
   Si la phase 0 confirme une source bornée, elle vient du layout du moteur
   (boîtes, `transform`, `clip-path`, rectangles de viewport et de cadre) et
   la géométrie du cadre fencé relie ses coordonnées à celles de l'emboîtant.
   L'observateur livre des entrées à l'observation et à chaque changement de
   géométrie, avec `intersectionRect`, `boundingClientRect`, `isIntersecting`,
   `trackVisibility`, `delay` et `threshold`. Un rendu ou une géométrie
   approchés qui ne liraient pas les styles calculés du cadre et de la cible
   sont refusés : le test doit échouer si `transform` ou `clipPath` change la
   valeur. Si ce chantier dépasse le plan, appliquer le plafond honnête de la
   section précédente.

8. **La trace ne bouge qu'après le run.** Les lignes d'attente ne sont
   retirées que pour les fichiers que le run frais déclare `pass`.
   `docs/conformance/fenced-frame.md` est régénéré par
   `tests/tools/conformance-pages.py` depuis les résultats ;
   `docs/conformance/README.md` (table globale) n'est mis à jour que si le
   score global bouge. Aucun nombre n'est écrit à la main.

9. **Limites écrites d'avance.**
   - `docs/conformance/gaps.md` : un cadre fencé est une frontière de modèle
     dans un même processus, pas une isolation de processus ; pas de FLEDGE,
     de Shared Storage, d'URN, de rapports de beacons, ni de
     `onfencedtreeclick` au-delà des stubs ; `FencedFrameConfig` au-delà de
     l'URL de même origine n'est pas couvert ; `IntersectionObserver` ne
     couvre que la géométrie que la phase 5 livre, pas la peinture réelle.
   - `zip-js/agents/frames.md` et le fichier de sujet qui possède l'état de
     fenêtre : l'élément `fencedframe`, la navigation par `config`, l'accès
     nul de l'emboîtant, l'activation et le focus par arbre fencé.
   - `tests/tools/wpt-harness/AGENTS.md` : ciblage des actions dans un cadre
     fencé, source de géométrie si elle est ajoutée, bornes.

## Phase 0 : baseline, lecture et faisabilité

Aucun changement de comportement. Seulement des nombres et des faits.

- Refaire le baseline avec le binaire courant et noter le run exact :
  `./target/debug/zip-wpt-harness fenced-frame --details --timeout 20`
  et `cargo run -p zip-conformance -- compare --expectations
  tests/zip-expectations/wpt.fenced-frame.expectations --results
  target/wpt.fenced-frame.results --complete`. Confirmer 9 fichiers,
  4 pass, 5 fail ; 19 tests, 6 passés, 13 échoués ; `script-focus` à 1/9.
- Lire les 5 pages et `resources/utils.js` ligne à ligne et écrire pour chaque
  test les appels attendus : `attachFencedFrameContext()`, `attachIFrame(url)`,
  `test_driver.Actions().pointerMove(0, 0, {origin: element})`, `execute`,
  `config = null`, `navigator.userActivation`, `document.activeElement`,
  `IntersectionObserver`.
- Confirmer que la chaîne de dispatch distante est utilisable dans un cadre :
  `dispatcher.py` répond sur le stockage du harnais, `fetch` en POST et GET
  fonctionne depuis un realm de cadre, `remote-context-executor.https.html`
  crée `window.executor` et l'`Executor` reçoit puis renvoie une tâche. Le
  vérifier sur un `iframe` (`attachIFrameContext`) ou sur
  `script-focus` test 9, sans créer de test nouveau hors WPT.
- Confirmer la règle du constructeur `FencedFrameConfig(url)` contre le pin
  WPT et la spécification : le test stub attend `TypeError` sur une URL
  cross-origin (`https://example.com`), `utils.js` construit la même classe
  avec une URL de même origine. Noter la règle exacte retenue.
- Confirmer le plafond de `intersection-observer` : relire l'état de la
  géométrie de page (`getBoundingClientRect` nul, pas d'`IntersectionObserver`)
  et chercher si `zip-layout`/`zip-paint` ou style calculé peuvent alimenter
  une source de géométrie générale dans le realm du harnais sans casser la
  frontière. Décider : Phase 5 complète, ou plafond honnête écrit d'avance.
- Vérifier `git status` : l'arbre porte du travail non commité d'autres
  agents ; ne rien écraser et ne stager que les fichiers de ce plan.
- Vérifier les deux suites rapides (`url/`, cas html5lib) avant de commencer.
- Porte : baseline enregistré, règles de constructeur, de focus et d'activation
  écrites, décision sur `IntersectionObserver` prise.

## Phase 1 : surfaces `FencedFrame` et stub

Dans `zip-js`, sans changer `zip-ffi` :

- Ajouter `fencedframe → HTMLFencedFrameElement` à la table `tag → interface`
  de `zip-js/src/interfaces/js/helpers/core-types.ts` et les attributs
  `width`, `height`, `allow`, `sandbox` à la table de réflexion, selon le
  mécanisme existant des éléments HTML. Ajouter la réflexion du `config`
  (`FencedFrameConfig?`) par un accesseur de prototype qui appelle le
  chargement du cadre.
- Exposer `HTMLFencedFrameElement` (prototype hérité de `HTMLElement`),
  `FencedFrameConfig` (constructeur non appelable avec `new` pour un cas qui
  doit lever `TypeError` ; une instance avec `url`), `Fence` (constructeur qui
  lève `TypeError`, méthodes `reportEvent`,
  `setReportEventDataForAutomaticBeacons`, `getNestedConfigs`), et
  `window.fence` (getter : `null` hors d'un arbre fencé, instance `Fence`
  dans un arbre fencé). Ajouter `onfencedtreeclick` si le chemin existant des
  attributs d'événement le permet sans code spécifique.
- `fenced-frame/fenced-frame-stub.https.html` doit passer 2/2.
- Vérifier qu'aucun cas `html/dom` de réflexion ni `dom/` ne bouge.
- Porte : `run-subdir.sh fenced-frame/fenced-frame-stub.https.html` (ou le
  scope `fenced-frame/`) et comparaison ; stub vert ; suites rapides vertes.

## Phase 2 : chargement d'un cadre fencé et navigation par `config`

- Dans `zip-js/src/frame/`, faire de `fencedframe` un élément de cadre :
  `src` n'est pas la source (le config l'est), le chargement passe par le
  chemin `__zipLoadFrameResource` existant, le realm du document s'ouvre comme
  pour un iframe, et les scripts du document s'exécutent (le dispatcher
  distant en a besoin).
- Naviguer quand `config` reçoit un `FencedFrameConfig` (la navigation vers
  l'URL du config) ou `null` (vers `about:blank`, avec destruction du contexte
  de l'ancien document pour que son `Executor` cesse de répondre). Refuser un
  `contentWindow`/`contentDocument` non nul pour l'emboîtant.
- Transmettre `Sec-Fetch-Dest: fencedframe` au chargeur de cadre et vérifier
  `Supports-Loading-Mode: fenced-frame` sur la réponse. S'assurer que le
  harnais conserve l'en-tête injecté par `?pipe=header(...)` dans la réponse
  du document exécuteur.
- Faire en sorte que les boucles du dispatcher (`fetch` long, `setTimeout`
  10–100 ms, `execute_script`) avancent dans le realm du cadre et que le
  harnais termine le fichier quand les tests sont réglés. Regarder les
  limites de pas/temps ; ne pas relever une limite sans mesure.
- `setting-null-config-navigates-to-about-blank.https.html` doit passer 1/1.
- Porte : ce fichier passe ; `script-focus` et `user-activation` n'échouent
  plus sur `ReferenceError` mais atteignent leurs assertions ; les 4 fichiers
  verts restent verts ; pas de régression sur les cadres (`html/` cadres,
  `fetch/` sirames).

## Phase 3 : activation utilisateur fencée et ciblage du pointeur

- Remplacer le drapeau unique `userActivationActive` par l'état d'arbre décrit
  en décision 4 : activation transitoire et persistante (`isActive`,
  `hasBeenActive`), partagée par les iframes d'un même arbre, séparée à
  chaque `<fencedframe>`. `navigator.userActivation` lit cet état.
- Dans le harnais (`harness.js` / driver d'action), faire suivre l'activation
  au document ciblé et à son arbre : un clic dans le document d'un iframe
  active l'arbre de ce document ; un clic dans un cadre fencé n'active que
  son arbre ; un clic dans la page n'active pas un cadre fencé. Le ciblage
  d'une action dont `origin` est un élément `fencedframe` entre dans son
  document comme pour un `iframe`.
- `user-activation.https.html` doit passer 1/1 : C active seul après clic
  dans C ; A, B, D actifs après clic dans A ; E jamais activé.
- Porte : ce fichier passe ; les cas `html/user-activation` connus verts ne
  régressent pas ; `script-focus` test 9 (iframe cross-origin) reste vert.

## Phase 4 : focus fencé

- Appliquer les règles de focus de la décision 5 dans le modèle de focus
  existant et les chemins `button.focus()`, `document.activeElement`,
  `window.focus()` : focus à travers la frontière fencée seulement avec
  activation, consommation de l'activation, sortie du focus par l'emboîtant
  toujours permise, cadre fencé déjà focalisé libre de déplacer le focus en
  son sein, cadre fencé imbriqué ou autre cadre fencé incapable de retirer le
  focus, `window.focus()` depuis un cadre fencé soumis à la même règle.
- S'assurer que le clic du harnais sur `document.body` ou sur un élément
  `fencedframe` met le focus et l'activation sur le bon arbre, et que
  `frame.execute` du test peut créer un cadre fencé imbriqué.
- `script-focus.https.html` doit passer 9/9 : les 8 tests fencés et le test
  `iframe` de régression.
- Porte : ce fichier passe ; les cas de focus `html/`/`dom/` connus verts ne
  régressent pas.

## Phase 5 : `IntersectionObserver` et géométrie du cadre fencé

À exécuter si la phase 0 a gardé ce chemin ; sinon écrire le plafond honnête
dans `gaps.md` et l'attente motivée dans le fichier d'attentes, et passer à
la phase 6 avec 8/9.

- Ajouter `IntersectionObserver` (et `IntersectionObserverEntry`) dans `zip-js`
  comme API de page : constructeur avec `root`, `rootMargin`, `threshold`,
  `trackVisibility`, `delay` ; `observe`, `unobserve`, `disconnect`,
  `takeRecords` ; notification initiale et sur changement de géométrie ;
  validation des options selon l'IDL de l'API.
- Donner au realm une géométrie de boîtes réelle : rectangles de layout de
  l'élément cible, du `root` (le viewport du document par défaut) et du cadre
  parent, avec application de `transform` et de `clip-path` sur l'élément
  `fencedframe`, puis intersection et calcul de `isIntersecting` et
  `isVisible`. La géométrie d'un document dans un cadre fencé se projette dans
  les coordonnées de l'emboîtant ; le résultat reste cohérent après
  `frame.style.transform` et `frame.style.clipPath`.
- Faire fonctionner le serveur de clés pour la page
  `resources/frame-with-intersection-observer.html` : la cible écrit ses
  trois entrées par `writeValueToServer`, l'emboîtant les lit par
  `nextValueFromServer`.
- `intersection-observer.https.html` doit passer 1/1 avec les valeurs
  attendues `0,0,100,100,true`, puis `10,20,90,80,true`, puis
  `10,20,80,70,false`. Vérifier la non-vacuité par un essai temporaire (sans
  commit) où la transformation ou la découpe est ignorée : le test doit
  échouer.
- Porte : ce fichier passe ; pas de régression sur les cas de géométrie et de
  style connus verts ; temps et mémoire du run notés.

## Phase 6 : trace, documentation et vérifications

- Lancer `tests/tools/run-subdir.sh fenced-frame`, puis comparer et relire le
  fichier de résultats. Retirer de
  `tests/zip-expectations/wpt.fenced-frame.expectations` uniquement les lignes
  des fichiers `pass` ; si un fichier reste en plafond honnête, garder sa
  ligne `fail` avec la raison.
- Régénérer `docs/conformance/fenced-frame.md` avec
  `tests/tools/conformance-pages.py` depuis le run frais ; mettre à jour la
  table globale de `docs/conformance/README.md` seulement si le score global
  bouge. Ne jamais écrire un nombre à la main.
- Mettre à jour les documents qui possèdent les invariants :
  - `docs/conformance/gaps.md` : limites de la phase 5 ou plafond honnête,
    frontière de processus absente, URN/FLEDGE/rapports absents ;
  - `zip-js/agents/frames.md` et le sujet de l'état de fenêtre : élément
    `fencedframe`, `config`, accès nul de l'emboîtant, activation et focus
    par arbre ;
  - `zip-js/agents/interfaces.md` si des surfaces d'interface changent ;
  - `tests/tools/wpt-harness/AGENTS.md` : ciblage des actions dans un cadre
    fencé et source de géométrie éventuelle, avec ses bornes.
- Vérifications : `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, les deux suites rapides (`url/`, cas html5lib),
  le compare du scope `fenced-frame`, `npm run verify` dans `zip-js/`, et
  `cargo fmt --check`/`clippy`/`cargo test` des briques si une brique est
  touchée (aucune prévue). Pas de changement `zip-ffi`, donc pas de smoke C
  nécessaire sauf si l'ABI bouge.
- Porte : vérifications vertes, aucun fichier sous `tests/wpt` édité, attentes,
  page d'aire, table globale et `gaps.md` cohérents avec le run frais.
  Commit et push selon le flux Git du projet, en ne stagant que ce travail.

## Ordre de travail

| Étape | Porte (avant et après) | Résultat attendu |
|---|---|---|
| 0. Baseline et faisabilité | run `fenced-frame`, suites rapides, lecture des pages | faits et plafond écrits |
| 1. Surfaces et stub | stub, réflexion `html/dom` | `fenced-frame-stub` 2/2 |
| 2. Chargement et `config` | `setting-null`, fichiers restants, cadres | navigation par config et perte de contexte distant |
| 3. Activation et pointeur | `user-activation`, `html/user-activation`, `script-focus` 9 | activation limitée à l'arbre fencé |
| 4. Focus fencé | `script-focus`, focus `html/`/`dom/` | `script-focus` 9/9 |
| 5. `IntersectionObserver` | `intersection-observer`, géométrie/style, essai non-vacuité | 1/1 ou plafond honnête motivé |
| 6. Trace et docs | run complet `run-subdir.sh fenced-frame`, vérifications | page d'aire, attentes et docs à jour |

Chaque étape suit le rituel des autres aires : le run filtré avant le
changement est le test en échec (§16), puis les vérifications de la crate
touchée (`cargo fmt --check`, `cargo clippy -p zip-js --all-targets -- -D
warnings`, `npm run verify` dans `zip-js/`, celles de `zip-engine` et
`zip-wpt-harness` s'ils changent), le run du scope, puis attentes, page d'aire
et fichiers de sujet mis à jour dans le même changement. Les deux suites
rapides restent vertes avant chaque commit.

## Risques

- **La contradiction apparente du constructeur `FencedFrameConfig`.** Le stub
  attend `TypeError` sur `https://example.com`, `utils.js` attend un config
  valide pour une URL de même origine. La règle d'origine doit satisfaire les
  deux cas sans condition écrite pour un test nommé. Confirmer la règle en
  phase 0 et la garder générale.
- **Le dispatcher distant et les boucles de `fetch`.** Quatre fichiers
  dépendent de `RemoteContext` dans un cadre : `fetch` répété, `setTimeout`
  de 10–100 ms, `Executor` dans un realm de cadre. Une boucle qui ne s'arrête
  pas ou un timer qui ne s'arme pas donne un `fail` ou un timeout. Mesurer
  avant de toucher `TIME_SCALE`, les pas ou les limites du harnais.
- **Un pass vide sur `user-activation` ou `script-focus`.** L'activation
  et le focus doivent venir d'événements approuvés et être lus par
  `navigator.userActivation`/`document.activeElement` dans les assertions de
  la page. Un clic qui force un drapeau global ferait passer le test sans
  modèle. Vérifier par un essai temporaire où la propagation vers B/D est
  coupée : le test doit échouer.
- **L'activation `hasBeenActive`.** Elle doit rester vraie après la fin de
  l'activation transitoire ; les tests lisent les deux drapeaux à des moments
  différents. Ne pas remplacer l'un par l'autre.
- **Le focus fencé.** Le test 3 attend qu'un cadre fencé qui a déjà été
  focalisé puisse déplacer le focus en son sein même après un clic dans la
  page. Un modèle limité au drapeau transitoire du realm échouera. Suivre les
  règles du test et de la spécification, pas un cas nommé.
- **`IntersectionObserver` et une géométrie approximative.** Le test lit des
  coordonnées exactes après transformation et découpe. Une géométrie
  inventée ou codée en dur est un faux pass. Si le layout réel n'est pas
  atteignable dans le plan, écrire le plafond et laisser l'échec dans la
  trace.
- **La frontière de l'emboîtant.** `contentWindow` et `contentDocument` d'un
  cadre fencé valent `null` pour l'emboîtant, mais le harnais a besoin de
  cibler le document du cadre pour ses actions et le dispatcher a besoin du
  réseau. Séparer l'accès de page (nul) de l'accès du harnais (par son propre
  canal), sans exposer un type du moteur dans l'API d'intégration.
- **Le changement de score.** Passer de 4/9 à 9/9 déplace la page d'aire et
  la table globale. Régénérer la page depuis le run frais et mettre à jour le
  fichier d'attentes dans le même changement ; ne jamais éditer un nombre à
  la main.
- **Le travail non commité des autres agents.** L'arbre contient de nombreux
  changements en cours. Ne stager que les fichiers de ce plan et ne pas
  réécrire les leurs.

## Fini quand

- Un run frais `fenced-frame/` rapporté par `tests/tools/run-subdir.sh
  fenced-frame` montre les 9 fichiers `.https.html` en `pass`, 0 `fail`,
  0 `skip` ; 19 tests passés ; ou, si la phase 0 a établi le plafond honnête
  de `intersection-observer`, 8 pass et 1 `fail` motivé dans les attentes et
  `gaps.md`, avec la raison exacte.
- `tests/zip-expectations/wpt.fenced-frame.expectations` ne porte plus de
  ligne pour les fichiers passés ; `docs/conformance/fenced-frame.md` porte
  les nombres du run frais et `docs/conformance/README.md` est à jour si le
  score global a bougé.
- Les documents de sujet (`zip-js/agents/frames.md`, le sujet d'état de
  fenêtre, `tests/tools/wpt-harness/AGENTS.md`) et `gaps.md` décrivent
  l'élément, la navigation par `config`, l'activation et le focus par arbre
  fencé, le ciblage des actions et les limites (pas d'isolation de processus,
  pas d'URN/FLEDGE/rapports, plafond éventuel d'`IntersectionObserver`).
- Les vérifications de l'espace de travail, les deux suites rapides, le
  compare du scope `fenced-frame` et `npm run verify` dans `zip-js/` passent,
  et aucun fichier sous `tests/wpt` n'a été édité.

## Hors de ce plan

- Une isolation de processus, un sandbox ou une partition réseau réelle pour
  les cadres fencés ; ce plan livre le modèle de page et de test observable.
- Protected Audience, Shared Storage, les URN `urn:uuid`, les rapports
  automatiques de beacons, `deprecatedReplaceInURN`, `deprecatedURNtoURL`,
  `navigateEvent`/`reportEvent` au-delà des stubs de prototype.
- Les cas `fenced-frame/` qui ne sont pas dans le pin actuel (les tests
  supprimés en amont autour du constructeur de mode par défaut), et toute
  modification des pages ou des ressources WPT.
- L'`IntersectionObserver` complet au-delà de ce que la suite épingle
  (peinture réelle, `isVisible` de chronométrage, publicités, workers).
- Un changement d'ABI `zip-ffi`, `zip-shell` ou d'une brique `third-party/`.
