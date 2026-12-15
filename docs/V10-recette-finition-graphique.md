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

## Installation depuis l’accueil principal

Le bouton « Installer l’appli » est proposé sous « Invité » sur l’accueil public et son équivalent utilisé au lancement de la PWA. Il réutilise le fichier d’icône du manifeste. Sur les fenêtres très basses, un espace sous le décor évite le chevauchement avec le pied de page. La galerie d’événement conserve son affichage sans bouton d’installation.

Les tests Chromium contrôlent le positionnement des liens d’accueil, les instructions Safari avec un profil iPhone, le déclenchement d’une invitation native simulée avec un profil Pixel, le masquage en mode autonome simulé et l’affichage en grand écran. L’installation native et le démarrage depuis un raccourci restent à vérifier sur iPhone, Android et Mac physiques.

## Visibilité des commandes d’installation

La notification d’installation de Chrome ne masque plus les commandes dans l’onglet resté en mode navigateur. Leur visibilité suit le mode d’affichage autonome ou le signal Safari, y compris au retour sur une page déjà ouverte. Les tests simulent la notification d’installation en navigation, le retour de page en mode autonome et le retour au mode navigateur dans « Mes événements en cours ». Aucun bouton n’est ajouté aux galeries. Les captures sont issues d’un profil iPhone émulé.

## Galerie blanche et accès invité par QR

La galerie d’événement utilise un fond blanc uni. La visionneuse garde son décor et ses commandes. Les tests navigateur vérifient le fond de la page, les trois colonnes, le chargement vertical des photos et le fonctionnement de la visionneuse.

Le QR général encode `/?invite=1#guestOptions`. Les exemplaires qui encodent déjà `/?invite=1` ou `/#guestOptions` restent utilisables. Les anciens QR spécifiques `/#evenements=CODE` gardent leur accès direct à l’événement. Un ancien tirage contenant uniquement l’adresse publique `/` doit être remplacé pour ouvrir directement l’espace invité, car cette adresse reste celle de l’accueil principal.

La recette automatisée contrôle l’adresse encodée par le générateur, les deux variantes historiques, les trois entrées invitées et les boutons Retour et Accueil. Les captures sont réalisées avec des données de recette. Le scan papier et le défilement sur appareils physiques restent à vérifier.

## Visionneuse blanche et installation guidée

La visionneuse utilise un fond blanc uni jusque derrière les miniatures. Les chevrons, le compteur et les commandes sont adaptés au fond blanc. La recette vérifie le fond, le balayage, la sélection dans la bande et le téléchargement.

Le parcours Safari présente quatre étapes illustrées et masque la commande devenue inopérante. « Plus tard » ferme la fenêtre. La recette iPhone émulée vérifie aussi la génération du code de transfert simulée et la récupération via le formulaire invité. Le profil Android vérifie le déclenchement de l’invitation native simulée et les instructions de secours lorsqu’elle est indisponible. Le masquage en mode autonome reste vérifié par automatisation. Une installation réelle sur iPhone et Android reste à tester.
