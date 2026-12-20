# Banc d'essai de la détection et du rendu

Fait passer une série de photos dans les vrais modules de l'appli (navigateur sans écran, Playwright) et enregistre
les contours trouvés, les mesures de chaque contour, les rangs comptés et le rendu automatique.

    cp outils/banc/banc.html app/banc.html          # banc.html et banc-photos/ sont exclus de git
    mkdir -p app/banc-photos && cp <photos> app/banc-photos/
    (cd app && python3 -m http.server 8080) &
    node outils/banc/lancer.js scenarios.json sortie/

`scenarios.json` : `[{ "nom": "x", "photo": "banc-photos/x.jpg", "toutes": true, "complet": true, "coloris": "WB_TRADI_12_Rouge" }]`.
Les photos de clients ne vont jamais dans ce dépôt public.
