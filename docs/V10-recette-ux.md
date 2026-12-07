# Recette UX/UI V10

## Modifications

- Accueil invité avec trois routes distinctes. Les événements mémorisés s’ouvrent directement dans la galerie. « Événement futur » ouvre la saisie.
- Page des événements mémorisés sur la photographie de Marseille, avec le logo officiel et les commandes de navigation communes. Le formulaire de récupération reste disponible sous un lien discret.
- Commandes d’installation avec le logo officiel, le mécanisme natif lorsqu’il est disponible et le guide Safari. Le transfert privé est conservé.
- Visionneuse avec balayage horizontal, flèches, touches gauche et droite, compteur et bande de miniatures. La miniature active est encadrée en doré et recentrée. Les commandes de fermeture et de téléchargement restent accessibles.
- Visionneuse partagée avec les photos publiées dans les galeries du photographe, dont Photos instantanées. Le parcours invité des Photos spontanées propose actuellement le selfie, avec recherche désactivée. Les brouillons continuent d’utiliser leur interface d’édition.

## Vérifié par automatisation

Chromium vérifie l’accueil et la saisie, l’accès direct depuis les événements mémorisés et l’aide d’installation sur profil iPhone émulé. Les scénarios vérifient le balayage horizontal, les flèches, le clavier, la vignette active, le téléchargement et le refus à expiration. La visionneuse du photographe pour les Photos instantanées est également vérifiée. Le moteur de traitement d’image a été couvert par les tests de non-régression existants.

Les captures proviennent de Chromium en profil iPhone émulé avec des données de recette. La CI V10 complète les contrôles avec WebKit et les recettes serveur du dépôt.

## À vérifier sur appareils physiques

- **iPhone avec Safari et la PWA** · Ajout à l’écran d’accueil, récupération, zoom natif, balayage et défilement des miniatures.
- **Android avec Chrome et la PWA** · Installation native, stockage après réouverture, balayage, miniatures et téléchargement.
- **Mac avec Safari et Chrome** · Survol, focus visible, flèches, Échap et défilement horizontal à la souris ou au trackpad.
- **Chaque appareil** · Vérifier des photos portrait et paysage, la restauration de la position de la galerie et les effets du STOP et du retrait pendant une consultation.
