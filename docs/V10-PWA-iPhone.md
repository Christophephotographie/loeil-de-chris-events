# V10 — Application web installable sur iPhone (PWA)

## Décision produit
- Pas d'application native ni de publication sur l'App Store.
- L'usage principal du photographe : icône « L’Œil de Chris » sur l'écran d'accueil de son iPhone ; lancement plein écran en mode standalone lorsque iOS le permet.
- Écran d'entrée avec deux choix : « Photographe » (accès sécurisé à l'administration existante et au code quotidien) et « Invité » (Photos spontanées / Événements).
- Les invités utilisent toujours le QR code permanent dans Safari ou leur navigateur, sans installation ni obligation de compte ; l'accès Événements à six chiffres reste inchangé.
- Ne pas exposer les fonctions réservées au photographe par simple choix d'un bouton : authentification et autorisation côté serveur obligatoires.

## Implémentation demandée à Codex
1. Travailler uniquement sur la branche `v10-photos-spontanees`, jamais `main`. Ne toucher ni à Netlify public ni à Supabase production.
2. Examiner la navigation actuelle avant modification. Ajouter une page d'entrée ou une vue adaptée pour l'ouverture depuis l'icône iPhone, sans casser les liens directs et le QR code invité.
3. Ajouter un manifest web (nom, short_name, start_url, display standalone, couleurs, icônes 192/512 et icône Apple Touch). Créer de véritables assets du projet, pas des références manquantes.
4. Ajouter les balises iOS adaptées dans `index.html` et gérer proprement la zone de sécurité iPhone (encoche et barre d'accueil), orientation et affichage mobile.
5. Vérifier l'ouverture depuis l'icône, le retour à l'accueil, la persistance de connexion et la déconnexion ; ne jamais mettre de secrets ou codes d'accès dans le manifest, les assets, les URLs ou le cache.
6. Service worker facultatif : s'il est ajouté, limiter son cache aux assets statiques versionnés, jamais aux selfies, photos privées, codes, tokens, requêtes d'authentification ou données sensibles. Ne pas intercepter les flux dynamiques existants.
7. Fournir des tests sur navigateur mobile et une procédure courte d'installation sur iPhone : Safari > Partager > Sur l'écran d'accueil > Ajouter.
8. Ne pas introduire la reconnaissance faciale ou le téléchargement invité tant que leur conformité et sécurité ne sont pas validées.

## Critères d'acceptation
- Depuis l'icône iPhone : choix Photographe / Invité.
- Photographe non authentifié : connexion exigée ; aucune exposition du code du jour.
- Invité par QR code : parcours invité direct et utilisable sans installation.
- Événements V9.1 : comportement inchangé.
- `main`, Netlify et Supabase production : inchangés.
- Rapport de tests et captures si possibles, sans secrets.
