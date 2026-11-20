# L’Œil de Chris · V10 Photos spontanées

Le QR permanent ouvre l’accueil commun. Le parcours Événements utilise toujours
son code à six chiffres et ses fonctions existantes.

## Parcours visiteur

Dans « Photos spontanées », faire valider le code du jour, cocher le consentement,
activer la caméra, puis prendre le selfie en direct depuis une origine HTTPS ou localhost. La caméra s’arrête à
la capture. Le selfie est conservé en mémoire dans le navigateur et peut être
effacé manuellement. Le retrait du consentement, le changement de parcours, le
masquage et la fermeture de la page effacent aussi la capture.

La recherche portera sur les photos prises dans les 24 dernières heures. Le
bouton reste désactivé tant que la reconnaissance faciale n’est pas opérationnelle.
Le navigateur ne transmet aucun selfie. La fonction Edge renvoie uniquement une
indisponibilité et ne lit aucune donnée. L’activation de la reconnaissance faciale
nécessite une validation juridique et sécuritaire préalable.

## Espace photographe

Ouvrir `/?admin=1` (ou `/photographe` si l’hébergeur sert l’accueil sur cette
route), puis se connecter à l’espace Photos spontanées. Chaque import accepte
jusqu’à 100 photos JPEG, PNG ou WebP de 50 Mio maximum chacune. Indiquer la date
et l’heure réelles de prise de vue du lot en heure locale.

Les photos arrivent en brouillon. Publier, retirer et supprimer s’applique photo
par photo. La publication est refusée à partir de 24 heures après la prise de
vue. L’état « Expirée » dans l’espace photographe est calculé depuis cette date.
Les photos et JPEG optimisés restent dans deux buckets privés séparés des
événements. La suppression d’une photo efface son original et son JPEG.

Supprimer une ligne « Import incomplet » avant de relancer l’import du fichier.
Une suppression interrompue se reprend via « Terminer la suppression ».

## Validation sur une instance isolée

Utiliser une instance Supabase locale ou un projet de validation distinct de
`pvebijcqrecvqsfsmrep`. Appliquer les migrations et servir la fonction Edge
`spontaneous-gallery`. La deuxième migration désactive les anciens accès d’une
instance de validation qui aurait appliqué la première version V10. Les photos
et les objets importés sont conservés. Si l’ancienne fonction a été déployée sur
cette instance, la remplacer aussi par la version qui renvoie le statut 503.

Dans `spontaneous-config.js`, renseigner l’URL de l’instance isolée et sa clé
publiable pour les parcours Photos spontanées. Créer un compte Auth de test, lui attribuer
`app_metadata.spontaneous_photographer = true` par un accès privilégié et
autoriser l’URL de retour dans Auth. Isoler ou simuler les appels V9.1 pendant
les tests. La configuration V10 est vide par défaut.

## Code du jour

L’espace photographe affiche le code commun à quatre chiffres après
authentification. Le visiteur doit le faire valider avant d’accéder au
consentement et à la caméra. La validation expire à minuit, heure de Paris.
Le serveur calcule la date courante dans le fuseau `Europe/Paris` et génère le
code du jour à la première demande. Deux codes successifs sont distincts.

Cinq codes incorrects en 15 minutes bloquent pendant 15 minutes l’empreinte
réseau du visiteur. Les autres empreintes continuent à fonctionner. PostgreSQL
sérialise les tentatives par empreinte, y compris pour des requêtes simultanées.
Les compteurs survivent aux changements de session, aux nouveaux navigateurs
et aux suppressions de cookies. Les empreintes expirées sont supprimées par
lots lors des validations suivantes.

### Passerelle de validation isolée

Appliquer la migration `20261120213744_spontaneous_visitor_limits.sql` et
servir la nouvelle fonction `spontaneous-access` sur l’instance de validation.
La migration retire l’ancien RPC à compteur collectif. Conserver
`spontaneous-gallery` qui renvoie une indisponibilité.

Le fichier `ingress/spontaneous-access-worker.js` est une passerelle Cloudflare
Worker pour le point d’entrée public `/spontaneous-access`. Configurer son
`SUPABASE_URL` avec l’instance isolée et définir le même secret serveur
`SPONTANEOUS_INGRESS_KEY` sur la passerelle et dans les secrets de la fonction
Edge. Utiliser une valeur aléatoire d’au moins 32 caractères. Renseigner
`accessUrl` dans `spontaneous-config.js` avec l’URL HTTPS de la passerelle de
validation. La clé publiable et l’URL Supabase continuent de servir à
l’espace photographe.

La passerelle prend l’adresse fournie par l’entrée Cloudflare et transmet
uniquement une empreinte HMAC accompagnée d’une signature horodatée.
Déployer la passerelle sur une route dont Cloudflare maîtrise l’en-tête
`CF-Connecting-IP`, avec les requêtes de Workers de la même zone limitées
aux composants de confiance. La fonction Edge refuse les vérifications sans
signature valide ou avec signature expirée. Elle ne lit le code du jour que
pour un compte photographe vérifié par Supabase Auth.

### Limites du contrôle

Pour des visiteurs anonymes, l’identité réseau correspond à une adresse IPv4
ou à un préfixe IPv6 /64. Des personnes qui partagent cette adresse ou ce
préfixe partagent le blocage. Une personne qui change de réseau ou une attaque
distribuée sur plusieurs réseaux peut obtenir de nouveaux essais. Le code
commun à quatre chiffres a 10 000 valeurs possibles. La validation du code
ouvre uniquement la capture locale. La recherche et l’accès invité aux photos
restent désactivés.

La recette de sécurité, la configuration du WAF et du Cron ainsi que le parcours
de vérification dans Chrome sont détaillés dans le [compte rendu](docs/V10-compte-rendu-securite.md).

Pour installer la V10 depuis Safari sur un iPhone, utiliser la
[procédure PWA et le rapport de tests](docs/V10-PWA-tests.md).

Pour préparer un hôte HTTPS indépendant destiné à l’essai sur un vrai iPhone,
voir [la procédure de validation et de génération du ZIP](docs/V10-validation-HTTPS.md).

La clôture manuelle et la fenêtre d’accès de 168 heures sont couvertes dans
[la recette Événements V10](docs/V10-recette-evenements.md).
