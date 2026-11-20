# L’Œil de Chris · V10 Photos spontanées

La branche part de la V9.1 (« Publication manuelle des photos »). L’accueil, son
QR permanent vers l’URL racine, les codes événement et le téléchargement événement
utilisent les points d’entrée existants. Le photographe importe dans l’espace
Événements lorsqu’un événement est actif. Les anciennes photos spontanées V9.1
restent consultables dans la gestion historique et ne sont pas reprises
automatiquement dans les galeries V10.

## Parcours de validation

- Le photographe accède à l’espace indépendant via `/?admin=1` (ou `/photographe`
  si l’hébergeur sert l’accueil sur cette route). Chaque lot reçoit un code aléatoire
  privé. Saisir la date et l’heure réelles de prise de vue en heure locale.
  Regrouper uniquement les photos destinées à la même personne ou au même groupe
  et communiquer le code directement aux personnes autorisées. Un lot accepte
  jusqu’à 100 photos JPEG, PNG ou WebP, de 50 Mio maximum chacune.
- Les photos arrivent en brouillon. Les commandes publier, retirer et supprimer
  s’appliquent photo par photo. Un import interrompu peut laisser une ligne
  « Import incomplet ». La supprimer avant de relancer le fichier concerné.
  Une suppression interrompue se reprend via « Terminer la suppression ».
- Depuis l’accueil, « Photos spontanées » permet de saisir le code privé pour
  afficher et télécharger gratuitement les JPEG optimisés. Le code donne accès
  à la galerie à quiconque le possède jusqu’à expiration des photos. Les photos
  retirées et expirées sont exclues à chaque requête serveur. Le délai court
  depuis la prise de vue et la republication ne le réinitialise pas.
- Le test de selfie est facultatif et requiert une case de consentement avant
  l’ouverture de la caméra. Il utilise la caméra frontale si elle est disponible
  (HTTPS ou localhost) et reste en mémoire dans un canvas local. Aucun portrait
  ne peut être importé dans ce parcours. Les pixels du canvas sont effacés à la
  recherche, à la fermeture du test, à l’abandon du parcours, au retrait du
  consentement ou au masquage de la page. La recherche utilise exclusivement le
  code. Aucun moteur, gabarit biométrique ni service de reconnaissance n’est câblé.

## Vérification sur un environnement isolé

Le dépôt contient une migration et la fonction Edge `spontaneous-gallery`. La
configuration V10 est vide par défaut. Utiliser une instance Supabase locale ou
un projet de validation distinct de `pvebijcqrecvqsfsmrep`. Appliquer la migration
sur cette instance et servir la fonction avec la vérification JWT de la passerelle
désactivée pour cette fonction uniquement (voir `supabase/config.toml`).
Le code privé est contrôlé par le serveur. La fonction utilise les variables
serveur Supabase et ne transmet jamais ces valeurs au navigateur.

Configurer dans `spontaneous-config.js` l’URL de cette instance et sa clé
publiable. Créer un compte de test Supabase Auth, lui attribuer
`app_metadata.spontaneous_photographer = true` via un accès privilégié et
autoriser l’URL de retour locale dans Auth. Utiliser une origine de validation
sans session V9.1 et isoler ou simuler les appels de la V9.1 vers son projet
existant pendant les tests. La fonction n’est pas déployée par le code du site.

## Données, contrôle d’accès et exploitation

Deux buckets privés séparent les fichiers originaux (octets importés) des JPEG
de téléchargement. Le rendu JPEG retire les métadonnées du fichier source. Les
règles de sécurité au niveau ligne limitent la gestion au propriétaire autorisé.
L’API invitée ne reçoit que le code et éventuellement l’identifiant d’une photo.
Elle vérifie l’état et la fenêtre de 24 heures sur l’horloge serveur, puis
recontrôle l’accès après la lecture du JPEG. Les réponses sont sans cache et
n’incluent aucun lien signé réutilisable. Une copie déjà téléchargée reste sous
le contrôle du destinataire.

L’expiration ferme l’accès invité sans supprimer le fichier original privé.
Le photographe peut le supprimer depuis son espace. La durée de conservation
privée, les droits des personnes, l’information avant prise de vue, les modalités
de remise des codes et les contrôles d’exploitation restent à valider avant
ouverture au public. Tout ajout de reconnaissance faciale nécessite une validation
juridique et sécuritaire préalable, avec un parcours et une politique de
conservation adaptés.
