# L’Œil de Chris · V10 Photos spontanées

Le QR permanent ouvre l’accueil commun. Le parcours Événements utilise toujours
un code alphanumérique à six caractères. Les anciens codes à six chiffres restent valides.

## Parcours visiteur

Dans « Photos spontanées », faire valider le code du jour, cocher le consentement,
activer la caméra, puis prendre le selfie en direct depuis une origine HTTPS ou localhost. La caméra s’arrête à
la capture. Le selfie est conservé en mémoire dans le navigateur et peut être
effacé manuellement. Le retrait du consentement, le changement de parcours, le
masquage et la fermeture de la page effacent aussi la capture.

La recherche portera sur les photos importées dans les 24 dernières heures. Le
bouton reste désactivé tant que la reconnaissance faciale n’est pas opérationnelle.
Le navigateur ne transmet aucun selfie. La fonction Edge renvoie uniquement une
indisponibilité et ne lit aucune donnée. L’activation de la reconnaissance faciale
nécessite une validation juridique et sécuritaire préalable.

## Espace photographe

Ouvrir `/?admin=1` (ou `/photographe` si l’hébergeur sert l’accueil sur cette
route), puis saisir le code personnel à six chiffres. Le menu donne accès à
« Photos instantanées » et « Événements ». Une entrée dans le mode photographe
exige un nouveau contrôle du code. La session est gardée en mémoire, révocable
à la sortie et valable au maximum 15 minutes. Cinq erreurs verrouillent le
code jusqu’à la fin de la fenêtre de 15 minutes. Chaque import accepte
jusqu’à 100 photos JPEG, HEIC, PNG ou WebP de 50 Mio maximum chacune. Le serveur horodate
chaque import automatiquement.

Les photos arrivent en brouillon avec un aperçu privé. « Valider et publier » demande une
confirmation. La publication, le retrait et la suppression s’appliquent photo
par photo. La publication est refusée à partir de 24 heures après l’import pour les nouvelles photos. Les photos déjà importées
conservent leur date enregistrée. L’état « Expirée » dans l’espace photographe est calculé depuis cette date.
Les photos et JPEG optimisés restent dans deux buckets privés séparés des
événements. La suppression d’une photo efface son original et son JPEG.

Supprimer une ligne « Import incomplet » avant de relancer l’import du fichier.
Une suppression interrompue se reprend via « Terminer la suppression ».

## Site de test et déploiement

Le build Cloudflare est réservé à `loeil-de-chris-v10-test.pages.dev` et au
projet Supabase `kfmznlbaahvmvncbdbco`. Le menu Photographe utilise une seule
session Supabase pour les événements et les photos spontanées. La procédure
de déploiement et de création du compte est décrite dans le [guide de validation
HTTPS](docs/V10-validation-HTTPS.md).

La configuration locale pointe également vers ce projet de validation et sa
passerelle HTTPS, jamais vers la base de production. Pour tester depuis le
navigateur, servir le dépôt avec `python3 -m http.server 8766 --bind 127.0.0.1`.

## Code du jour

Supabase calcule la date dans le fuseau `Europe/Paris` et génère le code
alphanumérique à quatre caractères à la première demande de la journée. La
validation expire à minuit, heure de Paris.

Cinq erreurs en quinze minutes bloquent l’empreinte réseau du visiteur pendant
quinze minutes. PostgreSQL sérialise les vérifications pour une même empreinte.
Les visiteurs partageant une adresse IPv4 ou le même préfixe IPv6 /64 partagent
aussi le compteur. La fonction Pages signe cette empreinte à partir de l’adresse
ajoutée par Cloudflare. La fonction Edge vérifie la signature avant de consulter
le compteur. Les entrées expirées sont supprimées par lots lors des validations.
Sur le projet Supabase de test, une tâche Cron purge également chaque minute
les empreintes et les tickets invités arrivés à échéance. Elle ne supprime pas
les fichiers photo.

Les [tests PWA](docs/V10-PWA-tests.md) et la [recette Événements](docs/V10-recette-evenements.md)
décrivent les vérifications du navigateur, de la clôture et de la fenêtre de 168 heures.


## Sélection et retouche des photos

Les deux espaces utilisent « Choisir les photos », « Importer les photos en
brouillon », les vignettes compactes et la sélection multiple. Chaque import
V10 crée un brouillon. Une photo retirée revient en brouillon par une action
explicite avant d’être republiée. L’aperçu agrandi propose « Sublimer avec
IA », un traitement local non génératif qui ajuste les tons et la balance
des couleurs selon la photo. Sur les images jusqu’à 12 Mpx, il peut aussi
réduire discrètement le bruit chromatique ou renforcer de légers contours.
La comparaison conserve les dimensions du
décodage. Les commandes Avant/Après permettent une vue agrandie sur mobile.

Lorsqu’une correction est proposée, le choix de la version est obligatoire
avant la publication. Ce choix reste en mémoire jusqu’à la publication manuelle.
Le JPEG de diffusion est enregistré séparément et l’original reste intact.
La retouche n’envoie aucun fichier à un service externe. Le décodeur HEIC de
secours est servi par le site, avec son [texte de licence](assets/vendor/heic-to-LICENSE.txt)
et son [code source versionné](https://github.com/hoppergee/heic-to/tree/v1.4.2).

L’aperçu d’une photo publiée ouvre le JPEG de diffusion. Les nouvelles
publications mémorisent la version choisie. Les anciennes restent visibles
avec l’indication « choix historique non renseigné ». Lorsque le JPEG publié
est sublimé ou de provenance inconnue, il peut être comparé à l’original.
Dans la galerie invitée Événements, la vignette ouvre la photo par clic ou
toucher. Le téléchargement effectue toujours le contrôle d’accès habituel.
