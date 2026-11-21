# PWA iPhone V10 · 20 novembre 2026

La page de lancement `accueil.html` est le point d’entrée de l’icône. Elle
propose Photographe et Invité. Le QR permanent continue à pointer vers la racine,
qui ouvre le parcours invité dans le navigateur. Les anciens accès directs
`/?admin=1` et `/photographe` sont conservés. Aucun service worker ni stockage
hors ligne n’est ajouté.

[Aperçu de l’accueil PWA en profil iPhone](V10-PWA-apercu.png) ·
[Aperçu de l’accueil invité par QR en profil iPhone](V10-QR-apercu.png).

## Tests exécutés

- Chromium en profil iPhone 13, portrait et paysage. Vérification du manifest,
  du démarrage sur `accueil.html`, du retour à l’accueil, des zones tactiles
  et des icônes PNG 180 × 180, 192 × 192 et 512 × 512.
- SDK Supabase réel dans Chromium, avec réponses HTTP simulées. Connexion
  demandée, refus du code e-mail incorrect, acceptation du code de test,
  persistance après navigation et rechargement, puis déconnexion et nouvelle
  demande de connexion. Le code quotidien est demandé uniquement pour la
  session photographe. Les requêtes au projet de production ont été bloquées
  durant ces tests.
- Les tests Chromium du QR, du parcours Événements à six chiffres et de la
  recherche toujours désactivée passent. Aucune inscription de service worker
  n’est détectée dans le contexte de test.
- L’installation via le menu iOS, le mode standalone sur un iPhone réel et la
  livraison du code e-mail sur Supabase hébergé restent à vérifier. WebKit
  Playwright ne démarrait pas dans l’environnement Linux, faute de bibliothèques
  système.

## Essai sur iPhone

1. Servir la branche V10 sur un hôte HTTPS **isolé**, à la racine du domaine.
   Pour tester la connexion, configurer uniquement le projet Supabase de
   validation et le compte photographe de test comme indiqué dans le
   [compte rendu sécurité](V10-compte-rendu-securite.md).
2. Dans le modèle d’e-mail « Magic Link » de Supabase **de validation**, ajouter
   le code `{{ .Token }}` au message si le modèle envoie uniquement un lien.
   Cela permet de saisir le code dans la PWA si iOS ouvre le lien dans Safari,
   où la session peut être distincte.
3. Ouvrir `https://<hôte-de-validation>/accueil.html` dans Safari.
   Choisir **Partager → Sur l’écran d’accueil → Ajouter**. Si iOS propose
   « Ouvrir comme app web », laisser l’option activée.
4. Lancer **L’Œil de Chris** depuis son icône. Choisir **Photographe**, demander
   l’e-mail, puis saisir le code e-mail dans l’app. Revenir à l’accueil,
   fermer et rouvrir l’icône, vérifier la connexion, puis se déconnecter et
   vérifier que le code quotidien disparaît.
5. Choisir **Invité** depuis l’icône. Scanner aussi le QR dans un navigateur
   sans session et vérifier qu’il ouvre directement Photos spontanées et
   Événements, sans installation ni compte invité. Pour tester Événements sans
   joindre Supabase production, utiliser les réponses simulées du test local.

## Reproduire l’émulation

Depuis la racine, avec `playwright-core` disponible pour Node et Chromium installé,
lancer `python3 -m http.server 8766 --bind 127.0.0.1` dans un terminal. Dans un
second terminal, exécuter :

```sh
curl -fsSLo /tmp/v10-supabase.js https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js
curl -fsSLo /tmp/v10-qrcode.js https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js
V10_SDK_JS=/tmp/v10-supabase.js V10_QR_JS=/tmp/v10-qrcode.js node tests/v10-pwa.cjs
node tests/v10-chrome.cjs
```

## Accueils photographiques

Les deux accueils reprennent la maquette marseillaise fournie. Le fond noir
et blanc a été reconstitué à partir de cette image en retirant les éléments
d’interface. Le titre, la signature dorée et les boutons sont rendus en HTML
et CSS. Allura est hébergée localement avec sa licence.

L’accueil PWA présente Photographe et Invité. À la racine, le QR présente
uniquement Invité. Ce lien conduit aux deux parcours Photos spontanées et
Événements, dans la même page. Les routes et contrôles d’autorisation existants
sont conservés. Chromium en profil iPhone a vérifié les deux accueils,
le lien Invité, le clavier, le mode paysage, la connexion simulée et les
événements à six chiffres. Le lancement depuis l’icône sous Safari sur
un iPhone physique reste à vérifier.

[Télécharger le ZIP de validation](../validation/loeil-v10-validation.zip).
Ce paquet sert à tester l’installation et la navigation. Le raccordement à un
Supabase isolé suit la [procédure HTTPS](V10-validation-HTTPS.md).

## Navigation invité

Sur les écrans secondaires, la barre fixe en haut de l’écran propose **Retour**
et **Accueil**. Depuis la PWA, **Accueil** mène au choix Photographe / Invité.
Depuis le QR, il mène à l’accueil Invité. Le bouton de retour du navigateur
et les liens directs vers les formulaires sont pris en charge. Un lien direct
vers une galerie protégée redemande le code de l’événement.

La saisie du code événement reste dans le formulaire pendant les allers-retours
sur la même page. Les autorisations et le selfie des Photos spontanées sont
effacés à la sortie de ce parcours. Les tests Chromium couvrent les deux
destinations d’Accueil, le retour natif et la marche avant, la conservation de
la saisie, ainsi que la chaîne Invité → Événements → Retour → Photos spontanées
→ Accueil → Photographe. Le geste de retour Safari reste à vérifier sur iPhone.

## Écrans de codes et menu photographe

Le fond des deux écrans reprend le fichier `assets/marseille-vieux-port.jpg`.
Les cases centrées restent des champs natifs alphanumériques. À la dernière
case, un seul envoi est déclenché. Le serveur utilise un alphabet sans
O, 0, I ni 1 pour les nouveaux codes. Un code du jour déjà émis reste valide
jusqu’à minuit à Paris. Les codes numériques Événements restent acceptés.

Le menu photographe authentifié sépare Photos spontanées, création d’un
événement, événements en cours et événements terminés. Le QR permanent a
sa propre rubrique. Sans backend Événements isolé, le ZIP indique que
ces écrans restent à configurer. L’icône Instagram suit la configuration
du compte et ouvre le profil dans un autre onglet.

Les tests Chromium avec réponses simulées couvrent `tests/v10-code-layout.cjs`
(profils iPhone, Pixel, ordinateur et 320 px), `tests/v10-pwa.cjs`,
`tests/v10-chrome.cjs` et `tests/v10-events.cjs`. `tests/v10-recette.sh`
exécute PostgreSQL local pour les migrations, les codes numériques
historiques, la rotation, le blocage et la limite de 168 heures. Le clavier
natif et le rendu Safari sur un iPhone réel ainsi que Supabase Auth, Storage
et Edge hébergés restent à valider.
