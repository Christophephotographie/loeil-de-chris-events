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
- Le pied de page commun affiche le profil Instagram lorsqu’une adresse
  exacte est configurée dans `V10_INSTAGRAM_URL`. L’adresse n’était pas
  renseignée dans la configuration publique au début de cette recette.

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
