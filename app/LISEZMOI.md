# AvanToit — appli de chantier

Appli web pour téléphone, sans compte et sans serveur : tout tourne dans le navigateur et reste sur le téléphone.

1. **Photo** du toit (appareil photo ou galerie).
2. **Pans** : le couvreur place les coins de chaque pan (rectangle, trapèze ou croupe), saisit largeur et rampant, et entoure les zones à garder (lucarnes, cheminées).
3. **Tuile** : choix du coloris, rendu avant/après avec un curseur. Deux modes, pas d'IA générative :
   - « Tuiles neuves » (par défaut) : toutes les tuiles de chaque versant sont remplacées par la tuile choisie, dessinée en
     relief rang par rang, à la bonne taille et dans la perspective de la photo, avec les faîtières, arêtiers et noues.
     Seule la lumière très lissée du toit d'origine (soleil, versant à l'ombre) est reportée. Une seule teinte par toit.
   - « Changer la couleur » : les tuiles en place restent, seule leur couleur change.
   - Correction : un simple toucher sur une lucarne, une cheminée ou un Velux trouve son contour et le sort du toit (ou
     recouvre un bout oublié) ; en glissant, le doigt peint. Annulation possible.
4. **Métré** : rangées, tuiles, accessoires, liteaux, contre-liteaux, chevrons, écran. Code classique (`js/calc.js`). Valeurs des fiches Terreal et Koramic (`js/catalog.js`), toutes modifiables dans l'appli.
5. **Export** : PDF (photos avant/après + liste), CSV (séparateur `;`, pour tableur et Invoice Simple), copie de la liste.

## Lancer en local

```bash
cd app && python3 -m http.server 8080
# puis http://localhost:8080
```

## Fichiers

- `js/render.js` : rendu (pose des tuiles neuves, lumière d'origine, réglages)
- `js/tuile-neuve.js` : dessin des tuiles en relief (plate, écaille, à onde, à côtes, losangée), faîtières et noues
- `js/parties.js` : parties de la maison (tuiles, cheminées, fenêtres de toit, murs, ciel, arbres, gouttières) et toit à couvrir
- `js/versants.js` : versants du toit (pente, orientation, sens des rangs, bords droits)
- `js/couleur.js` : tri tuile / pas tuile au pixel près (gouttière, façade, joues de lucarne)
- `js/bords.js` : bord du toit au pixel près sur la photo, et plus de liseré d'anciennes tuiles autour
- `js/egout.js` : égout droit au-dessus de la gouttière, faîtage sans les cheminées ni les arbres qui dépassent
- `js/liteaux.js` : liteaux à nu (toit en chantier) reconnus à leur dessin, versants recollés derrière un échafaudage
- `js/rives.js` : rives et faîtages suivis d'un bout à l'autre du toit, sans le toit du voisin derrière
- `js/ombres.js` : ombre des lucarnes, cheminées et fenêtres de toit sur les tuiles neuves, côté du soleil lu sur la photo
- `js/lucarnes.js` : petits toits des lucarnes (croupe, toit simple ou fronton) posés en relief sur le grand versant
- `js/pans.js` : des faces trouvées aux pans du chantier, et leur géométrie de pose
- `js/pinceau.js` : retouche au doigt (un toucher : `objetTouche` de detection.js ; un trait : peinture directe)
- `js/geom.js` : homographies
- `js/calc.js` : calcul des quantités
- `js/catalog.js` : catalogue et règles par défaut
- `js/store.js` : sauvegarde locale (IndexedDB)
- `js/export.js` : PDF (jsPDF, `vendor/`) et CSV
- `textures/` : rangs de tuiles extraits des photos fabricant par `prototype/rendu/prep_texture.py` (sources dans `prototype/rendu/SOURCES_TEXTURES.md`). Autorisation du fabricant à demander avant diffusion commerciale.
- `sw.js` : fonctionne hors réseau après la première ouverture.

## Mise en ligne

`.github/workflows/pages.yml` publie `app/` sur GitHub Pages à chaque fusion dans `main`.

## Détection automatique du toit

`js/detection.js` et `js/detection-worker.js` : le modèle SlimSAM (`modele/slimsam/`, licence Apache 2.0, Xenova/slimsam-77-uniform sur Hugging Face) tourne sur le téléphone avec onnxruntime-web (`vendor/ort/`, licence MIT). À l'ouverture d'une photo, l'appli essaie plusieurs points dans le haut de l'image et garde le contour qui ressemble le plus à une face de toit (pas le ciel, pas la maison entière). Le couvreur peut toucher une autre face, changer de contour ou enlever une lucarne d'un toucher. Les 4 coins sont tirés du contour (enveloppe convexe réduite à 4 points).

### Toutes les faces d'un coup, et taille sans mesurer

- Carte « toit » (`carteToit`) : une petite tête apprise (`modele/slimsam/tete_toit.onnx`, `outils/entrainement/`) donne,
  pour chaque endroit de la photo, la chance que ce soit du toit et pas un mur, un arbre ou le ciel.
- `facesParCarte` : l'appli garde le toit principal (sans ceux des voisins), demande à SlimSAM un contour au cœur de
  chaque partie pas encore couverte, juge chaque contour sur la part de toit qu'il contient, et le coupe au bord du
  toit s'il déborde sur la façade ou un arbre. Deux morceaux d'un même pan sont réunis ; le toit vu par la carte mais
  dans aucun contour est ajouté tel quel.
- `panneauxSolaires` : le verre renvoie le bleu du ciel. Un quadrilatère nettement plus bleu que les tuiles qui
  l'entourent est un panneau solaire ou une fenêtre de toit : il n'est pas recouvert.
- `fenetresDeToit` et `poseSurToit` : une petite surface lisse au milieu des rangs, où SlimSAM trouve un quadrilatère net
  entouré de toit, reste aussi en place. `sansBlanc` enlève les joues, fronts et planches blanches des lucarnes.
- `completer` : chaque face avance de proche en proche sur ce que la carte dit être du toit et qui a la teinte des tuiles
  (derniers rangs, pied de cheminée, faîtage). `absorber` réunit un morceau presque entouré par une autre face.
- Si la carte ne voit pas de toit (ou n'est pas disponible), l'ancienne recherche prend le relais : une grille de points,
  puis un tri toit / pas toit par régression logistique (`MODELE_TOIT` dans `detection.js`), apprise sur des contours
  étiquetés à la main (banc d'essai `outils/banc/`, photos hors dépôt).
- `js/echelle.js` compte les rangs et les colonnes de tuiles en place (autocorrélation par fenêtres glissantes, la perspective
  rapproche les rangs du haut) et en tire une taille de face approximative (tuile à emboîtement ou plate devinée).
  Elle sert seulement au rendu tant que le couvreur n'a pas saisi ses mesures ; le métré n'utilise que les mesures saisies.
  Le nombre de rangs vient d'un ajustement linéaire de la fréquence des rangs le long du rampant (perspective).
- Affinage des contours (`affinerFaces` dans `detection.js`) : couleur moyenne des tuiles de chaque face, puis
  - retrait des objets posés sur le toit (fenêtres de toit, lucarnes, cheminées) quand SAM confirme leur contour ;
  - extension des bords vers les tuiles de même couleur oubliées par SAM (sans remplir les trous des lucarnes) ;
  - ajout des morceaux de toit oubliés qui touchent une face (sous une cheminée, partie à l'ombre) ;
  - lucarnes entières retirées : une fenêtre trouvée, le modèle est relancé avec des points autour pour prendre tout le devant ;
  - gouttière repérée (plus forte marche de luminosité sous les derniers rangs, droite passant par le plus de points) :
    une face qui déborde sur le mur est coupée là (si le bas est d'une autre couleur ou plus lisse que le haut),
    et les derniers rangs au-dessus de la gouttière sont ajoutés ;
  - toit en chantier (tuiles + liteaux neufs) : deux couleurs de « tuile » gardées pour la même face.
- Toit en chantier (`regrouperChantier` dans `detection.js`) : une face dont un des deux amas de couleur est jaune
  clair (liteaux neufs) est marquée `chantier`. Les morceaux du même versant (coupés par une lucarne ou une échelle)
  sont regroupés, les piles de tuiles, l'échelle et les bouts de liteaux en escalier recouverts (les lucarnes restent),
  et le versant reçoit un seul repère (faîtage et égout ajustés, côtés verticaux, taille estimée sur tout le versant).
  Au rendu, ces faces ont toujours la nouvelle tuile dessinée rang par rang (`pan.plan` pour le repère commun),
  avec une lumière uniforme : la luminosité de la photo y est celle des liteaux, pas celle d'un toit.
  - `ouvragesEnduits` : lucarnes et souches enduites retrouvées par leur couleur (mur clair entouré de tuiles et de liteaux),
    même quand elles sont ouvertes sur le ciel ou l'arbre derrière ; leur bord suit le mur au pixel près ;
  - `lucarnesDuVersant` : corniche (bande sombre), sommet (deux arêtes claires, ou limite entre les liteaux et ce qui est
    derrière), contour de la lucarne remis au propre ;
    `dessinerLucarnes` (render.js) pose les tuiles de chaque petit pan parallèles à sa corniche, avec arêtiers et noue ;
  - `rognerDebord` : le contour ne déborde plus sur l'arbre ou le ciel derrière un arêtier.
- Une seule teinte par toit (`uneSeuleTeinte` dans `render.js`) : chaque tuile de la photo fabricant est ramenée à la
  couleur moyenne du coloris, en gardant ses ombres et ses joints. Filtrage anisotrope pour garder les rangs fins nets.

## Grand catalogue de tuiles

- `js/catalogue-wb.js` est généré : 25 modèles Terreal, Koramic et Aléonard (107 coloris), repris des fiches
  produits de wienerberger.fr (secteur Yvelines / Val-d'Oise, plus Losangée et Tradi 12). Largeur utile,
  pureau mini/maxi et tuiles au m² viennent de la fiche ; les pièces au mètre des accessoires sont des valeurs
  courantes, modifiables dans le Métré.
- `js/catalog.js` garde les modèles écrits à la main (Pommard, Eminence, Alegra…) et ajoute le reste.
- Textures : motif de rangs extrait de la photo « toiture » de chaque coloris. Quand la photo ne s'y prête pas,
  l'aperçu est fait avec le motif d'un coloris voisin (ou d'une tuile proche) recoloré : marqué ≈ dans l'appli.
- Pose : `mode` dans le .json de texture (`plate` = rangs décalés, `droit` = joints alignés, `croise` = demi-tuile).
- Scripts de construction : `outils/catalogue/` (récupération, extraction des motifs, génération).

## Toit en 3D

- `js/toit3d.js` : géométrie seule, sans dessin. Types de toit : 2 pans, 4 pans à croupes, 2 pans avec croupettes, en L ou en T (noues), à la Mansart (brisis et terrasson), appentis. Le type est déduit des faces et se change dans le Métré. Donne la pente, la hauteur, la surface et les longueurs (faîtage, arêtiers, noues, rives, égout), lucarnes comprises (jacobine, capucine, rampante). Toutes les pentes sont égales, sauf le brisis.
- Lucarnes, Velux et panneaux solaires sont répartis tout seuls sur la place libre (devant d'abord) : le dessin montre combien il y en a, pas leur place exacte. Cheminées, Velux et panneaux ne changent pas les quantités.
- `js/vue3d.js` : la maison dessinée avec three.js. Tuiles posées rang par rang avec la texture du coloris, faîtières, rives, noues et gouttières en zinc, murs, ombres. L'ombre est calculée une seule fois par changement, pour ménager le téléphone.
- three.js (licence MIT) réduit aux pièces utiles dans `vendor/three/three.min.js` (liste et commande : `outils/three/entree.js`), chargé seulement à l’ouverture du Métré.

### Un versant = une face, avec sa pente

- `modele/profondeur/` : Depth Anything V2 Small (licence Apache 2.0, version ONNX quantifiée onnx-community/depth-anything-v2-small
  sur Hugging Face, 27 Mo) donne la profondeur de la partie de la photo autour du toit. Elle tourne aussi sur le téléphone.
  `profondeur_parties.onnx` est ce modèle, avec trois sorties de plus : ses mesures internes, lues par `tete_parties.onnx`.
- Toit fini : `facesDesParties` (`js/detection.js`) puis `facesParParties` (`js/parties.js`). `tete_parties.onnx` (1 Mo, apprise ici,
  voir `outils/entrainement/`) donne pour chaque endroit la chance d'être tuile, cheminée, objet posé sur le toit, mur, ciel, arbre
  ou gouttière. La photo est lue en entier, puis autour de la maison, puis de près, moitié par moitié (`lecturesDePres`).
  - `affiner` : les bords de cette carte se calent sur ceux de la photo (filtre guidé par les couleurs).
  - `toitDeLaMaison` : la maison principale. Un toit plus loin, ou petit et coupé par le bord de la photo, est celui d'un voisin.
  - `reunirVersants` (`js/versants.js`) : lucarnes et bosses de la profondeur créent de faux versants, réunis avec le leur.
  - `couperVoisin` : toit mitoyen dans le même plan. Si le faîtage change de hauteur d'un coup et file jusqu'au bord de la photo,
    la face s'arrête là, à la rive.
  - `couperFond` : le toit d'une autre maison qui dépasse derrière le faîtage est coupé au faîtage.
  - `oterFauxObjets`, `oterPlanches` : un arêtier de la couleur des tuiles redevient du toit ; une planche blanche contre un mur va au mur.
  - `lisserEgout` : les bosses étroites sous l'égout sont enlevées, sauf un vrai bout de toit plus bas que ses voisins.
  - `redresserFenetres` : une fenêtre de toit ou un panneau est un rectangle posé dans la pente ; il garde des bords droits et
    ne reçoit pas d'ombre. Un panneau vu à moitié est complété d'après sa couleur.
  - Si rien n'est trouvé ainsi, ou si des liteaux sont à nu (`carte.liteaux`), la recherche précédente, décrite ci-dessous, est utilisée.
- `analyserVersants` et `toitParVersants` : chaque versant est un plan ; il est recouvert jusqu'à ses bords, sauf ce qui n'est pas dans
  son plan ou n'a pas la couleur des tuiles (souches, joues de lucarne, panneaux, fenêtres de toit).
- `reperesVersants` : la direction des rangs et la perspective viennent du dessin des tuiles en place et des bords du toit ; la
  focale et la verticale sont communes à tous les versants. `calerBords`, `finirCiel`, `finirRestes`, `finirLisere` : bords droits,
  sans reste d'anciennes tuiles.
- `trierTuiles` et `ajusterCouleur` (`js/couleur.js`) : la carte « toit » est grossière (256 × 256) ; les couleurs de la photo, apprises
  sur place à partir de ses zones sûres, disent au pixel près où le toit s'arrête. Ce qui déborde sur la gouttière ou la façade est
  rendu à la photo, les tuiles oubliées (petit toit de lucarne, tour de fenêtre) sont recouvertes. Rien ne bouge si la couleur seule
  ne sépare pas bien le toit du reste (maison en briques sous des tuiles rouges).
- `petitsToits` (`js/lucarnes.js`) : pour chaque bord bas du toit au milieu d'un versant, la façade de la lucarne est placée d'aplomb
  dans l'espace, puis on essaie des croupes et des toits simples de plusieurs hauteurs et pentes. La forme gardée est celle dont
  les arêtes se voient le mieux dans les tuiles en place. Il faut aussi de l'ombre sous l'égout, des tuiles des deux côtés et une façade
  à la bonne largeur ; si le doute est trop fort, rien n'est dessiné et les tuiles du versant continuent. Les joues couleur
  de tuiles restent comme sur la photo.
- Lucarnes à fronton (`frontons`) : de face, seul le pignon se voit, il n'y a rien à dessiner. Vue de côté, la forme du pignon
  (deux rampants de même pente) donne le petit pan visible, posé avec son faîtage et sa noue.
- `ajouterLiteaux` et `marquer` (`js/liteaux.js`) : la carte « toit », apprise sur des maisons finies, voit mal les liteaux. Ils sont
  ajoutés d'après leur couleur et leurs traits tous dans le même sens. `recollerVersants` : un échafaudage coupe la profondeur
  en faux versants ; sur un vrai versant, tous les rangs fuient vers un même point, ce qui permet de recoller les morceaux.
- `finirFaitage` et `finirEgout` (`js/egout.js`) : derniers réglages du haut et du bas de chaque versant, d'après les couleurs.
- `detourer` (`js/bords.js`), au moment du rendu : la photo est lue en travers du bord pour trouver où la tuile s'arrête vraiment.
  Le mélange de couleurs du bord est refait avec la nouvelle tuile, et la teinte des anciennes est retirée du fond.
- Un petit morceau à peine tourné par rapport au grand versant voisin (moins de 27°) est une erreur de profondeur : il suit le grand.
- `echelleVersants` (`js/echelle.js`) : taille des tuiles en place dans chaque plan redressé, donc taille des tuiles neuves.
  Si le couvreur saisit une mesure, elle met tout le toit à l'échelle.
- Un toit en chantier (liteaux à nu) à un seul versant garde son propre calcul, mais `versantEntier` le compare aux versants : si les
  contours l'ont coupé en morceaux ou en ont oublié (photo un peu plus sombre, recadrée…), tout le versant est repris en une seule face.
  `rognerMur` (`js/egout.js`) retire l'enduit crème pris pour des liteaux. Un plan mal deviné revient aux coins de la face.
- Relief : chaque tuile est une petite surface en hauteur (`js/tuile-neuve.js`), éclairée par un soleil placé d'un côté, avec l'ombre de
  la tuile du dessus et le creux des joints. Chaque versant et chaque pan de lucarne reçoit plus ou moins de lumière selon son
  orientation. `poserOmbres` ajoute l'ombre des lucarnes et des cheminées, plus légère si la photo n'a pas d'ombres franches.
- `VERSION_DECOUPAGE` (`js/detection.js`) : à augmenter quand la recherche du toit change. Un chantier découpé par une version plus
  ancienne est redécoupé à l'ouverture s'il n'a ni mesure ni retouche ; sinon l'appli le propose. L'ancien découpage peut être remis.
- `sw.js` garde les modèles dans un cache à part (`MODELES`), pour ne pas les retélécharger à chaque version.
