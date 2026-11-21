# Validation HTTPS de la V10

Le workflow GitHub Actions `V10 Cloudflare Pages test` se déclenche sur
`v10-photos-spontanees`. Il exécute la recette serveur, construit le dossier
`dist`, déploie les fichiers publics et la fonction Pages, puis vérifie le site.
Le dépôt, le site et le projet Supabase sont ceux de la V10 de test.

## Raccorder le projet Pages existant

1. Vérifier dans Cloudflare que `loeil-de-chris-v10-test` est un projet Direct
   Upload. Si le projet utilise encore `main` comme branche de publication
   Cloudflare, le workflow la règle sur `v10-photos-spontanees` après avoir
   vérifié le projet. La publication exige également le secret chiffré dans
   l’environnement Production de ce projet de test. Le workflow s’arrête sur un projet
   relié à GitHub ou une autre branche de publication.
2. Dans GitHub, créer l’environnement `v10-pages-test`, limiter ses déploiements
   à `v10-photos-spontanees` et renseigner ses secrets `CLOUDFLARE_ACCOUNT_ID` et
   `CLOUDFLARE_API_TOKEN`. Restreindre le jeton au compte du projet de test
   avec la permission Cloudflare Pages Edit.
3. Renseigner le même secret aléatoire `SPONTANEOUS_INGRESS_KEY` dans les secrets
   Edge Functions du projet Supabase `kfmznlbaahvmvncbdbco` et les variables
   chiffrées de production du projet Pages de test. Utiliser au moins 32
   caractères. La fonction Pages utilise ce secret pour signer les empreintes
   réseau. Elle reçoit le code sur `/spontaneous-access`.
4. Renseigner la variable GitHub `V10_INSTAGRAM_URL` avec l’URL officielle du
   profil. Le build laisse le lien masqué tant que cette URL est absente.
5. Exécuter le workflow sur `v10-photos-spontanees`. La vérification en fin de
   workflow compare les fichiers publiés au build et vérifie la réponse de la
   passerelle. Sur iPhone, ouvrir `/accueil.html` dans Safari et ajouter le site
   à l’écran d’accueil pour la recette en mode installé.

Pour inspecter les fichiers générés en local, exécuter
`python3 scripts/build-v10-validation.py dist`. L’option `--instagram-url`
ajoute une URL de profil à ce build. Le site utilise la clé publiable du projet
de test et des fichiers statiques. La fonction Pages est assemblée depuis le
dossier `functions` par Wrangler.

## Préparer le compte photographe

1. Dans le projet Supabase de test, configurer l’URL du site Auth sur
   `https://loeil-de-chris-v10-test.pages.dev` et autoriser la redirection
   `https://loeil-de-chris-v10-test.pages.dev/index.html?admin=1` ainsi que
   `https://loeil-de-chris-v10-test.pages.dev/?admin=1`. Vérifier la configuration
   d’envoi des courriels et le modèle Magic Link. Inclure `{{ .Token }}` dans
   le modèle si l’on souhaite proposer la saisie d’un code par e-mail.
2. Depuis **Authentication → Users** du même projet, inviter l’adresse indiquée
   dans la mission. Demander au destinataire d’accepter l’invitation et vérifier
   qu’Auth indique une adresse confirmée.
3. Attribuer `app_metadata.spontaneous_photographer = true` via l’API Auth Admin
   ou une mise à jour SQL administrateur qui cible l’identifiant de l’utilisateur
   vérifié et conserve les autres métadonnées. Puis ouvrir une nouvelle session
   via `/photographe` pour charger les nouveaux droits.

Valider ensuite la création d’un événement et l’ouverture de sa galerie par
code, la publication d’une photo, la clôture, la lecture des originaux par le
photographe et le parcours Photos spontanées avec le code du jour.
