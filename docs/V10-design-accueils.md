# V10 — Accueils iPhone et QR invité

## Direction artistique validée
Maquette de référence discutée avec le photographe : photographie noir et blanc plein écran (ambiance Marseille/photographie de rue), titre « L’Œil de Chris » typographique et élégant, touches dorées discrètes, boutons arrondis et contrastés. Conserver le caractère photographique et une excellente lisibilité sur iPhone. L'image générée dans la conversation est une **inspiration**, pas un fichier déjà disponible dans le dépôt ; ne pas l'inventer ni la récupérer automatiquement. Réutiliser en priorité les photos et assets du projet existant, demander un fichier si une photo précise est indispensable. Éviter d'ajouter des sections fictives « Galeries », « Projets », « Contact » : ne les intégrer que si des destinations réelles existent et sont approuvées.

## Deux expériences, une même identité
- Ouverture depuis l'icône PWA installée sur l'iPhone : écran d'accueil avec deux boutons « Photographe » et « Invité ». « Photographe » mène au parcours d'authentification et à l'administration existante ; « Invité » mène au parcours invité.
- Scan du QR permanent : **accueil invité avec le même design, mais sans bouton Photographe**. Présenter clairement l'accès aux photos, puis les choix « Photos spontanées » et « Événements ». Aucun compte ni installation nécessaires pour les invités.
- Ne pas déduire l'autorisation d'un simple bouton caché : les fonctions photographe doivent rester protégées côté serveur.
- Préserver la compatibilité des liens QR existants et des URLs profondes, y compris les événements V9.1 à six chiffres. Si le QR actuel pointe vers `/`, adapter `/` comme accueil invité, tout en conservant `/accueil.html` comme entrée PWA. Vérifier le manifest `start_url`, le mode standalone iOS et les retours à l'accueil.

## Contraintes non négociables
- Travailler exclusivement sur `v10-photos-spontanees`. Ne modifier ni `main`, ni Netlify V9.1, ni Supabase production.
- Ne pas exposer le code quotidien, les secrets ou des photos privées dans les assets ou les caches.
- Ne pas activer la reconnaissance faciale, les téléchargements spontanés ou d'autres fonctions non validées.
- Interface accessible : contrastes, tailles tactiles, Safe Areas iPhone, portrait/paysage, textes lisibles, navigation clavier.
- Vérifier l'absence de régression du parcours invité QR, de l'espace photographe et des événements V9.1.
- Fournir un aperçu mobile et les tests effectués, puis préparer le ZIP de validation **sans déploiement automatique**. Documenter comment régénérer le ZIP si le fichier existe déjà (le script actuel refuse d'écraser un ZIP).

## Critères de recette
1. PWA iPhone : identité graphique et deux choix visibles.
2. QR dans Safari : même identité graphique, aucun bouton Photographe, accès invité direct.
3. Authentification photographe toujours requise.
4. Fonctionnement inchangé des événements à six chiffres.
5. La production existante est intacte.
