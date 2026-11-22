# Recette finale sur appareils physiques

Utiliser le [site V10 de test](https://loeil-de-chris-v10-test.pages.dev), un
événement de test et des photos fictives. Pour chaque étape, relever la version
du système et du navigateur puis noter le résultat, y compris depuis l’icône
de l’écran d’accueil.

| À vérifier | iPhone · Safari | Android · Chrome |
| --- | --- | --- |
| Ouvrir le site dans le navigateur, puis l’ajouter à l’écran d’accueil et le relancer depuis l’icône | À faire | À faire |
| Se connecter comme photographe. Quitter ce mode, utiliser le bouton Retour et vérifier que le code est exigé à chaque nouvelle entrée | À faire | À faire |
| Dans chaque module, choisir un JPEG et un HEIC, importer en brouillon, sélectionner chaque photo et publier. Vérifier que la publication ne crée pas de doublon | À faire | À faire |
| Dans chaque module, publier un JPEG sublimé. Rouvrir sa vignette, vérifier « Après » par défaut, puis comparer avec « Avant ». Refaire avec un JPEG publié en version originale | À faire | À faire |
| Dans Événements, ouvrir la galerie par le code invité, toucher une vignette une seule fois, fermer l’aperçu, défiler et télécharger le JPEG | À faire | À faire |
| Retirer le JPEG de test, rouvrir la galerie invitée et vérifier qu’il n’est plus visible. Vérifier le retour QR → Invité → Accueil | À faire | À faire |
| Depuis l’EOS 90D, transférer un JPEG via Canon Camera Connect, l’enregistrer dans Photos et l’importer dans chacun des deux modules | À faire | Hors parcours iPhone demandé |

Le périmètre de la galerie invitée Photos instantanées dépend de la règle de
partage à valider. Vérifier ensuite l’accès, l’ouverture au toucher, le
téléchargement, le retrait et l’expiration avec cette règle. La recherche par
selfie reste désactivée.

## Correctifs après les essais du propriétaire

- Le QR général se trouve sous les deux entrées du menu photographe et ouvre
  l’accueil Invité. Le QR de la fiche événement ouvre la galerie concernée
  après validation du code côté serveur. Les deux QR sont agrandissables et
  exportables en PNG de 720 × 720 px.
- Les boutons de navigation occupent les bords gauche et droit dans les vues
  comportant Retour et Accueil. Les listes Événements en cours et Événements
  terminés affichent chacune leurs fiches et leur propre compteur.
- La retouche traite au maximum 2 400 px sur le côté long. La comparaison
  Avant/Après et la validation manuelle restent disponibles. Les dimensions
  de la copie réduite sont indiquées avant publication et l’original est
  conservé pour l’impression.
- Le pied de page commun affiche le profil Instagram confirmé par le
  propriétaire. Le lien ouvre le profil sans paramètres de suivi.

Les tests automatisés couvrent les destinations invité des QR, le PNG
téléchargé, le filtrage des fiches, l’alignement de la navigation et la
retouche d’une image synthétique de 35 Mpx. Les profils mobiles émulés servent
à contrôler la mise en page et le parcours. Ils ne mesurent ni le comportement
du scanner natif ni la mémoire disponible sur le téléphone.

| Contrôle supplémentaire | iPhone · Safari | Android · Chrome |
| --- | --- | --- |
| Scanner les deux QR affichés, puis scanner les PNG exportés après impression | À faire | À faire |
| Contrôler l’alignement Retour à gauche et Accueil à droite sur les fiches, les QR et les vues invitées | À faire | À faire |
| Ouvrir Instagram depuis le pied de page après configuration de l’adresse | À faire | À faire |
| Retoucher une photo haute résolution locale, contrôler le temps de traitement et la qualité Avant/Après, puis confirmer la version publiée | À faire | À faire |

## Accueil QR et arrêt de diffusion

- Le QR général nouveau et l’ancienne destination imprimée
  `/#guestOptions` ouvrent un accueil avec le seul bouton Invité. L’adresse
  habituelle conserve Photographe et Invité. Les QR événement utilisent le
  contrôle d’accès de leur galerie.
- Retour et Accueil sont aux extrémités. Les choix invités et les formulaires
  sont descendus avec un espacement qui se réduit sur les écrans courts.
  Le pied de page reste après le contenu sur les pages longues.
- STOP GÉNÉRAL et REMISE EN SERVICE modifient l’état dans PostgreSQL via la
  session photographe encore valide. Aucune suppression n’est déclenchée
  par l’arrêt. Le retrait et la suppression d’une photo sont des actions
  individuelles. Après reprise, seules les photos toujours publiées
  redeviennent accessibles.
- Les accès invités et chaque requête photo sont contrôlés côté serveur.
  La photo est contrôlée une seconde fois après lecture du stockage.
  Les réponses JPEG sont privées et non cachables. Les quatre espaces de
  stockage sont privés et l’application n’émet pas d’URL signée de photo.
  Les anciens liens de galerie et tickets sont contrôlés par le même état.
  Une copie déjà enregistrée, une réponse dont l’envoi a déjà commencé ou
  un fichier mis en cache hors de l’application ne peuvent pas être rappelés.
  Une URL Storage signée hors de l’application et encore valable dépend de
  sa propre expiration. Aucun lien de ce type n’est émis par la V10.
- Un onglet invité ouvert efface ses aperçus à la prochaine vérification
  d’état, toutes les cinq secondes au premier plan, ou lorsqu’une requête
  photo reçoit le refus de suspension. La suspension est immédiate pour
  les nouvelles requêtes au serveur.

| Essai après les corrections STOP | iPhone · Safari physique | Android · Chrome physique |
| --- | --- | --- |
| Scanner l’ancien et le nouveau QR général, vérifier le bouton Invité seul, puis rejoindre les deux choix | À faire | À faire |
| Scanner le QR de l’événement et ouvrir la galerie sans ressaisie | À faire | À faire |
| Vérifier l’alignement Retour/Accueil, l’affichage du pied de page et l’accès aux codes avec clavier affiché | À faire | À faire |
| Activer STOP, fermer et rouvrir l’application, constater la suspension depuis un second appareil et un ancien lien | À faire | À faire |
| Retirer un JPEG fictif pendant le STOP, remettre en service, vérifier son refus et le téléchargement d’un JPEG resté publié | À faire | À faire |
| Retoucher un JPEG EOS 90D haute résolution et vérifier comparaison, dimensions et qualité avant publication | À faire | À faire |

Les essais physiques ci-dessus sont en attente. Les navigateurs automatisés
et les essais HTTP sur l’environnement de test sont consignés séparément
dans les résultats de CI et le compte rendu de livraison.

### Résultats serveur

- PostgreSQL local, installation neuve et mise à niveau. L’arrêt persiste,
  les anciens tickets sont refusés et les objets publiés restent protégés.
  Le test transactionnel retire une photo, ferme l’événement, supprime les
  deux fichiers de la photo retirée puis sa ligne, et vérifie qu’une autre
  photo encore publiée redevient visible après reprise. Les données de ce
  scénario sont fictives.
- Supabase V10 hébergé. Les requêtes d’accès aux événements actif et terminé,
  les anciens tickets et le code du jour sont refusés pendant l’arrêt.
  Un téléchargement de la galerie active est aussi refusé. La remise en
  service anonyme et la création d’un lien Storage signé depuis le compte
  applicatif sont refusées. Une lecture privée du photographe reste
  autorisée et la liste des événements est identique après l’essai.

## Cahier consolidé — QR unique et galerie invitée

- Le QR général déjà imprimé (`/?invite=1`, ou l’ancien `/#guestOptions`)
  ouvre directement « Photos spontanées » et « Événements ». L’accueil
  public normal conserve Photographe et Invité. Le photographe peut agrandir
  et télécharger le QR permanent. Les anciens liens QR événement sont
  encore acceptés côté invité, via le contrôle du code et du STOP. La V10
  ne génère plus de QR événement.
- Après vérification du code, le serveur identifie l’événement. Son nom
  s’affiche dans la fiche, au-dessus de la galerie et dans la visionneuse.
  La grille affiche trois vignettes par ligne et charge les lots au
  défilement. Fermer et Télécharger sont sous l’image dans le plein écran.
- Télécharger vérifie à nouveau l’autorisation et propose le partage natif
  si le navigateur le permet. Dans ce menu, « Enregistrer l’image » dépend
  du téléphone. Le repli enregistre un JPEG dans les téléchargements sans
  ouvrir d’onglet. Aucun enregistrement automatique dans Photos n’est garanti.
- Le code du jour ouvre le parcours de capture locale. La recherche
  et la consultation par selfie restent désactivées. La retouche locale
  déjà livrée reste accessible, avec l’original séparé de la copie de travail.
- La recette Chromium vérifie une galerie fictive de treize photos sur deux
  lots, le nom réel, le toucher simple, le plein écran, le fichier téléchargé,
  le partage simulé et le refus à expiration. Les suites serveur existantes
  couvrent le STOP, les liens privés, la conservation des données et la
  reprise après retrait.

| Contrôle consolidé | iPhone · Safari physique | Android · Chrome physique |
| --- | --- | --- |
| Scanner le seul QR, vérifier les deux choix et saisir les codes à quatre et six caractères | À faire | À faire |
| Contrôler la position du logo, des titres et des boutons avec le clavier affiché | À faire | À faire |
| Faire défiler plus d’un lot, toucher une photo, fermer, puis vérifier le partage ou le téléchargement natif | À faire | À faire |
| Publier un JPEG et un HEIC dans les deux modules, puis vérifier brouillons, retrait et STOP depuis un second appareil | À faire | À faire |
