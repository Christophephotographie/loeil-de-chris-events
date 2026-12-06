# Recette V10 du parcours invité

## Mise en œuvre

Le code événement est envoyé à la vérification initiale. La passerelle du site conserve ensuite une autorisation aléatoire dans un cookie Secure, HttpOnly et SameSite. La liste « Mes événements » revalide les autorisations auprès du serveur. Le lien partagé contient l’identifiant public de routage de l’événement. Il nécessite un accès déjà autorisé dans le navigateur qui l’ouvre.

L’accès d’un événement actif se poursuit jusqu’à 30 jours (720 heures) après sa clôture. La date de fin est calculée côté serveur et affichée dans la liste photographe. La migration prolonge les galeries encore accessibles au moment de son application. Les galeries déjà expirées restent fermées. Les anciennes sessions de deux heures gardent leur échéance. Une validation du code dans la nouvelle version délivre une autorisation durable.

Le serveur contrôle le STOP et le statut des photos lors de chaque lecture ou téléchargement. La galerie visible se synchronise toutes les cinq secondes et au retour au premier plan. Les fichiers déjà enregistrés sur un appareil restent dans sa photothèque.

L’installation peut être ignorée. Android utilise l’invitation native lorsqu’elle est fournie par le navigateur. Safari affiche les étapes d’installation et propose un code de transfert privé si les stockages sont isolés. Ce code est valable dix minutes, utilisable une fois et distinct du code de l’événement. Sur le raccourci, choisir **Invité**, **Mes événements**, puis **Récupérer mon accès**. Le transfert s’applique à la galerie choisie. Le partage ordinaire ne contient jamais ce code de transfert.

## Tests automatisés

- PostgreSQL local avec installation neuve et mise à niveau. Vérification de l’échéance à 720 heures, de la non-réouverture, du retrait et de la reprise après STOP, de la conservation des originaux et de l’usage unique d’un code de transfert.
- Passerelle simulée. Vérification du cookie persistant, de l’absence de jeton dans la réponse client, du refus des requêtes d’origine différente, du retrait, de l’expiration et du STOP.
- Chromium en profils mobiles émulés et sur ordinateur. Contrôle de la saisie, de l’affichage après ouverture d’une nouvelle page, de l’ouverture au toucher, de la navigation verticale dans la visionneuse et du téléchargement. Les tests navigateur utilisent des données fictives.
- La CI publie uniquement vers le projet Cloudflare Pages V10 de test après ses vérifications. Le statut de chaque exécution est disponible dans les actions de la branche.

## Recette sur appareils physiques

À exécuter séparément sur **iPhone avec Safari** et **Android avec Chrome**. Aucun appareil physique n’a servi aux tests automatisés ci-dessus.

1. Valider une première fois le code d’un événement de recette et vérifier la présence de l’invitation à installer. Vérifier « Plus tard » et le bouton dans l’espace invité.
2. Installer le raccourci. Sur iPhone, si la galerie est absente dans la PWA, copier un code de transfert dans Safari et le coller dans le raccourci. Essayer de le réutiliser et vérifier le refus. Sur Android, vérifier l’installation native si proposée, sinon l’installation depuis le menu Chrome.
3. Fermer puis rouvrir le navigateur et le raccourci. Ouvrir la galerie depuis « Mes événements ». Vérifier l’absence de nouvelle demande du code et d’invitation dans la PWA.
4. Publier une photo fictive en laissant la galerie ouverte. Vérifier son apparition, l’ouverture au toucher, le balayage vertical, le compteur, la fermeture à la même position et le téléchargement.
5. Avec une session photographe sur un autre appareil, activer le STOP pendant une consultation, puis le lever. Retirer une photo. Vérifier l’inaccessibilité côté invité et la conservation des autres photos.
6. Contrôler que la date d’expiration affichée correspond à la clôture plus 30 jours. Pour vérifier le refus sans attendre, utiliser un événement de recette dont l’échéance a déjà été dépassée. Ne pas modifier l’horloge du téléphone pour simuler l’expiration serveur.
