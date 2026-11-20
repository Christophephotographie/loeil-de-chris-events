# L’Œil de Chris · V10 Photos spontanées

Le QR permanent ouvre l’accueil commun. Le parcours Événements utilise toujours
son code à six chiffres et ses fonctions existantes.

## Parcours visiteur

Dans « Photos spontanées », cocher le consentement, activer la caméra, puis prendre
le selfie en direct depuis une origine HTTPS ou localhost. La caméra s’arrête à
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
publiable pour l’espace photographe. Créer un compte Auth de test, lui attribuer
`app_metadata.spontaneous_photographer = true` par un accès privilégié et
autoriser l’URL de retour dans Auth. Isoler ou simuler les appels V9.1 pendant
les tests. La configuration V10 est vide par défaut.
