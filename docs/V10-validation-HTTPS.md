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

Le projet de test utilise un seul compte technique déjà configuré.
Le code personnel ouvre la session après vérification par l’Edge Function.
L’échange serveur-à-serveur utilise un mot de passe technique et ne déclenche
aucun envoi d’e-mail ni échange de lien ou de code temporaire. L’Edge Function `photographer-pin` vérifie côté serveur
l’empreinte BCrypt conservée dans `spontaneous_private.photographer_pin`.
Le code reste absent du dépôt et des fichiers Cloudflare. Une rotation du
code nécessite une modification administrative de l’empreinte et la révocation
des sessions en cours. Le mode photographe ne comporte plus de formulaire
d’adresse e-mail, d’inscription ou de code temporaire.

Valider ensuite la création d’un événement et l’ouverture de sa galerie par
code, la publication d’une photo, la clôture, la lecture des originaux par le
photographe et le parcours Photos spontanées avec le code du jour.
