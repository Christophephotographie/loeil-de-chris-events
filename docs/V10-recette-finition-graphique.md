# Recette de finalisation graphique V10

## Référence visuelle

L’accueil invité existant sert de référence. « Mes événements en cours » réutilise le même composant de marque, la même mise en page et les mêmes styles de boutons. Le bouton d’installation est après la liste, suivi de la récupération d’accès. La photographie originale de Marseille, son point de cadrage et le dégradé de la référence sont partagés avec les écrans secondaires, le mode photographe et la visionneuse.

La visionneuse conserve ses miniatures, son compteur, le balayage horizontal et ses boutons de fermeture et de téléchargement. Les chevrons sont blancs et dépourvus de cercle. L’indication de téléchargement s’affiche pendant l’opération.

## Contrôles automatisés

- Comparaison de la géométrie du logo et de la signature, de la taille du décor et de la largeur des boutons entre l’accueil et la liste des événements, à taille d’écran identique.
- Emplacement du bouton d’installation, aide Safari et accès direct à une galerie mémorisée.
- Dans la visionneuse, présence du décor, absence de fond et de bordure sur les chevrons, navigation horizontale, miniature active, compteur et téléchargement.
- Tests existants d’authentification, de mémorisation, de publication, de retrait et de sécurité. Les scénarios utilisent des données de recette. Les contrôles effectués par GitHub Actions sont consultables depuis l’exécution du commit publié.

## Recette sur appareils physiques

Reste à faire sur iPhone avec Safari et la PWA installée, Android avec Chrome et la PWA installée, et Mac avec Safari et Chrome. Vérifier le cadrage en portrait et paysage, l’ajout au lanceur, le transfert d’accès si nécessaire, le zoom, le balayage, le défilement et le recentrage de la bande, le fichier effectivement téléchargé et le retour à la bonne position. Sur Mac, vérifier aussi le focus, le survol, les flèches du clavier, Échap et le trackpad.

Les captures fournies proviennent de Chromium avec le profil iPhone émulé.
