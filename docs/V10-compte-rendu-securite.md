# Recette de sécurité V10 — 20 novembre 2026

La recette a été exécutée localement. Aucun hébergement Cloudflare ou Netlify,
projet Supabase distant ou branche V9.1 n’a été modifié.

## Résultats

- PostgreSQL 16 a appliqué les migrations triées sur une base neuve et sur une
  base qui avait déjà le compteur collectif. La mise à niveau conserve la photo
  témoin et le code du jour, retire l’ancien RPC et conserve les droits serveur.
- A est bloqué à la cinquième erreur pour 900 secondes. La sixième tentative,
  une nouvelle session et un navigateur du même réseau restent bloqués, même
  avec le bon code. B est admis depuis un autre réseau. Dix requêtes simultanées
  donnent quatre réponses « incorrect » puis six blocages. Après expiration,
  un nouvel échec démarre un compteur à un.
- Le changement de date en base renouvelle le code et refuse celui de la veille.
  Les calculs PostgreSQL pour les passages à l’heure d’été et d’hiver donnent
  des journées civiles de 23 et 25 heures en Europe/Paris.
- Le test relie le Worker et le gestionnaire Edge à PostgreSQL local. Il refuse
  les appels directs, les signatures falsifiées ou expirées, la réutilisation
  d’une signature visiteur pour purger, les requêtes portant `CF-Worker` et
  le mauvais hôte. Il couvre IPv6 compressée et développée, IPv4 mappée et
  entrées invalides.
- La purge planifiée supprime une empreinte expirée sans requête visiteur et
  conserve un blocage actif. La cadence configurée est d’une minute. Un retard
  ou une panne du service de planification peut retarder la suppression.
- Les tests Edge simulent les réponses de Supabase Auth. Le photographe reçoit
  le code par la fonction directe avec `Cache-Control: no-store`, le visiteur
  et le compte ordinaire en sont exclus. Les réponses invitées ne contiennent
  ni code ni jeton. Aucun code ou secret n’est incorporé aux assets publics.
  Le candidat est transmis en corps de requête HTTPS. Éviter la capture du
  corps des requêtes ou des réponses dans les journaux et les traces.
- Chromium avec réseau simulé confirme le message de blocage partagé, le QR,
  le code Événements à six chiffres, la capture locale et la recherche
  désactivée. La validation du code ouvre uniquement l’interface caméra.

## Reproduire les tests locaux

Depuis la racine du dépôt, avec Docker, Bash et Node.js 24 :

```sh
bash tests/v10-recette.sh
node --check spontaneous.js
node --input-type=module --check < ingress/spontaneous-access-worker.js
```

Pour le test automatisé dans Chrome ou Chromium, disposer de `playwright-core`
dans le chemin de résolution Node, puis lancer ces commandes dans deux terminaux :

```sh
python3 -m http.server 8766 --bind 127.0.0.1
```

```sh
CHROME_BIN=/chemin/vers/chrome node tests/v10-chrome.cjs
```

## Configuration de l’hébergement isolé

La validation du WAF, du déclencheur Cron et de Supabase Auth hébergé reste à
faire. Utiliser uniquement un projet Supabase gratuit de validation et un
sous-domaine HTTPS d’une zone Cloudflare de validation déjà disponible.
Préférer une zone administrée sans Worker non fiable.

1. Dans Supabase, appliquer les migrations dans l’ordre, publier uniquement les
   fonctions `spontaneous-access` et `spontaneous-gallery` sur le projet de
   validation, et conserver `verify_jwt = false` pour ces deux fonctions.
   L’accès photographe contrôle le jeton via Supabase Auth dans la fonction.
   Créer un utilisateur de recette avec
   `app_metadata.spontaneous_photographer = true` et un utilisateur ordinaire.
   Autoriser l’URL exacte de retour du site de validation dans Auth.
2. Dans `ingress/wrangler.validation.toml`, remplacer l’hôte réservé
   `photos-validation.example.com` dans `routes` et `GATEWAY_HOST`.
   Renseigner `SUPABASE_URL` avec l’URL du projet de validation. Conserver
   `workers_dev = false`, `preview_urls = false`, la route HTTPS personnalisée
   et le Cron `* * * * *`. Générer un secret HMAC distinct de toute autre
   instance, d’au moins 32 caractères aléatoires. Le placer sous
   `SPONTANEOUS_INGRESS_KEY` dans les secrets du Worker et de Supabase Edge.
   Conserver les journaux de planification sans capture de corps ou d’en-têtes.
3. Configurer une règle WAF avec l’action **Block**, avant tout déploiement du
   Worker. Remplacer l’hôte réservé dans l’expression suivante :

   ```text
   http.host eq "photos-validation.example.com" and
   http.request.uri.path eq "/spontaneous-access" and
   cf.worker.upstream_zone ne ""
   ```

   Cloudflare évalue ce champ avant d’ajouter `CF-Worker`. Désactiver la
   réécriture de `CF-Connecting-IP` par Pseudo IPv4 et toute transformation
   qui retraiterait cet en-tête. N’ajouter aucune liaison de service vers
   cette passerelle. Vérifier l’hôte HTTPS et la règle WAF déployée avant
   d’ouvrir la recette. [En-têtes Cloudflare](https://developers.cloudflare.com/fundamentals/reference/http-headers/)
4. Renseigner dans `spontaneous-config.js` de la **copie de validation** les
   champs `url`, `key` (clé publiable uniquement) et
   `accessUrl` (URL HTTPS du Worker suivie de `/spontaneous-access`).
   Servir la copie depuis localhost ou une origine HTTPS isolée.

### Vérifications négatives sur l’hébergement isolé

Contacter l’Edge Function du projet de validation en POST JSON, sans en-têtes
de signature. Vérifier `503` pour `{"action":"verify","pin":"0000"}`, même
en ajoutant un en-tête IP forgé. Vérifier `401` pour
`{"action":"photographer"}` sans jeton et `403` avec un compte ordinaire.
Une tentative `{"action":"purge"}` non signée doit renvoyer `403`, y compris
via le Worker public. Un Worker de test non fiable doit recevoir `403` de la
règle WAF. Enfin, vérifier dans Supabase de validation la disparition d’une
empreinte témoin arrivée à échéance après un déclenchement Cron, sans trafic
visiteur sur la route. Les tests locaux ne valident pas l’exécution de ces
contrôles dans l’infrastructure hébergée.

## Parcours manuel dans Chrome

1. Dans un profil de recette, activer le blocage des requêtes Chrome DevTools
   pour `*pvebijcqrecvqsfsmrep.supabase.co/*` avant de charger la copie.
   Les Événements de la V9.1 référencent encore ce projet. Leur recette locale
   repose sur le test Chromium avec réponses simulées.
2. Ouvrir `/?admin=1`, se connecter comme photographe de validation et relever
   le code affiché. Vérifier dans l’onglet Réseau que cette requête va directement
   vers Supabase et que la réponse est marquée `no-store`. Après déconnexion,
   le code disparaît. Répéter avec le compte ordinaire.
3. Dans un profil visiteur sur le réseau A, saisir cinq fois un code erroné.
   Sur le même réseau, ouvrir une fenêtre privée et tenter le code correct.
   Le message doit indiquer que les tentatives depuis ce réseau sont
   temporairement bloquées. Sur un autre réseau, par exemple en partage de
   connexion mobile, le code correct doit ouvrir le parcours caméra.
4. Autoriser la caméra, cocher le consentement et prendre un selfie. Vérifier
   que la caméra s’arrête et que le bouton de recherche reste désactivé.
   L’onglet Réseau ne doit montrer aucun transfert de selfie ni jeton de
   galerie. Contrôler le déblocage après 15 minutes et, à minuit à Paris,
   le refus du code de la veille et le renouvellement côté photographe.

Deux visiteurs anonymes partageant une IPv4 ou un préfixe IPv6 /64 partagent
le compteur. Changer de réseau ou répartir les essais sur plusieurs réseaux
donne de nouveaux essais. La reconnaissance faciale demeure désactivée.
