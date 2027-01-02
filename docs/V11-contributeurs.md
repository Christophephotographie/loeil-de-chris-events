# V11 Contributeurs

## Architecture actuelle

La branche part de la V10 au commit `f2e1d7653420a4c2cd97b9ba27d1f3693db700ce`. La dernière CI de cette branche a réussi. Le mode Photographe utilise un jeton associé à une session révocable. Les règles RLS sur les événements et les photos vérifient cette session et l’identité du propriétaire. La galerie invitée accède aux JPEG publiés via une fonction qui vérifie le ticket d’événement, le STOP et le statut du fichier. Les originaux et dérivés résident dans des compartiments privés.

La V11 ajoute un registre privé pour les contributeurs, les sessions, les tentatives et l’audit de la gestion des accès. Les fonctions de gestion exigent la session Photographe et la propriété de l’événement. Les fonctions de connexion sont réservées au serveur. Un changement de droit est visible à la prochaine lecture de session. La suspension, la révocation, la désactivation générale et la clôture invalident les sessions concernées.

## Parcours restant à intégrer

1. Créer une passerelle V11 dédiée. Générer les codes aléatoirement avec un vocabulaire réservé aux contributeurs, calculer une empreinte HMAC avec une clé d’environnement côté serveur et afficher le code une seule fois à sa création. Le service d’entrée fournit une empreinte de visiteur fiable. Le serveur délivre un cookie de session sécurisé et transmet uniquement l’empreinte du jeton à la base. Prévoir la rotation des codes et le nettoyage des tentatives et sessions expirées.
2. Ajouter la prise de vue mobile et l’importation avec les composants existants. Séparer la zone de dépôt privée des chemins de diffusion. Conserver les octets originaux et produire un aperçu JPEG. Définir les limites par fichier et le nettoyage des dépôts incomplets et refusés.
3. Finaliser les lots dans une transaction qui revalide l’événement, la session et le droit courant. Une soumission au statut privé crée un lot de modération. Une publication directe ou une acceptation inscrit la photo dans la galerie commune. Conserver une référence d’auteur privée, les compteurs et l’audit du propriétaire. La consultation du contributeur filtre par identité et événement, avec récupération des fichiers via une passerelle autorisée.
4. Mettre en place les notifications par file transactionnelle avec une entrée unique par lot à modérer. Protéger les abonnements du propriétaire et les clés VAPID. Supprimer les abonnements refusés par le fournisseur Push. À l’ouverture depuis une notification, rétablir le contexte de validation uniquement après contrôle de la session Photographe.
5. Préparer un projet Supabase et un domaine de test propres à la V11. Le workflow V11 courant teste la migration sur une base jetable. Le site et les fonctions V10 ne peuvent pas servir d’environnement d’essai du mode contributeur.

## Recette

Les tests SQL couvrent les restrictions de rôle, la création par le propriétaire, le changement de droit en session, la limitation des tentatives, la suspension, la réactivation et la clôture.

La recette de livraison reste à exécuter. Tester depuis un iPhone physique avec Safari et la PWA installée, puis sur Android physique avec Chrome. Vérifier appareil photo, JPEG et HEIC, lots, décision de modération, confidentialité par contributeur, perte d’autorisation pendant un envoi et accès direct aux fichiers privés. Sur iPhone avec la PWA fermée, vérifier réception unique de la notification, ouverture et authentification avant affichage du lot.
