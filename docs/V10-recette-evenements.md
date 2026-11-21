# V10 · Recette de clôture des événements

## Comportement

Le menu photographe apparaît après authentification. Il donne accès à deux
espaces distincts. Événements conserve la création, l’événement actif,
l’import et la gestion des photos, et la consultation des événements
terminés. Photos spontanées conserve l’import et la gestion existants.
Depuis la PWA, Invité ouvre immédiatement le menu invité. La racine du
QR conserve l’accueil exclusivement invité.

La clôture est une action manuelle avec confirmation. PostgreSQL fournit
le timestamp et calcule la fin d’accès à **168 heures écoulées**. Les écritures
de photos et d’objets prennent un verrou partagé sur l’événement et vérifient
qu’il est actif. Une clôture réussie ne peut être réouverte par l’API.
Les photos et données restent conservées. Les dates de calendrier ne
déclenchent aucune clôture. Les dates affichées aux invités sont en heure de Paris.

La fonction invitée contrôle l’événement, le ticket en mémoire et la publication
à chaque liste et chaque fichier. Elle revérifie après lecture du stockage,
puis renvoie un corps sans cache ni URL signée. Un accès expiré renvoie 410
lorsque l’événement est identifiable. Un ticket inconnu ou déjà nettoyé
est refusé et le code doit être saisi de nouveau. Les tickets durent au plus
deux heures, renouvelables par le code pendant la fenêtre autorisée. Une
copie déjà enregistrée sur l’appareil reste en possession de son destinataire.

## Préparer un projet isolé

1. Appliquer les migrations du dépôt sur un projet de validation, dont
   `20261120234548_v10_event_closure.sql`. Cette migration crée au besoin les
   tables et les buckets du scénario de test. Pour un projet de validation
   avec tables existantes, vérifier d’abord que les colonnes et statuts
   correspondent au schéma de la migration. Le stockage événement devient privé.
2. Créer un photographe de test avec
   `app_metadata.spontaneous_photographer = true`. Configurer son identifiant
   dans `--events-owner` lors de la génération du ZIP. Configurer également
   `--events-url` et `--events-key` avec le projet isolé. Le compte et le
   lien de connexion suivent la procédure de l’hôte HTTPS isolé. Les espaces
   Événements et Photos spontanées peuvent demander des connexions séparées
   lorsqu’ils reposent sur les deux clients configurés par la V10.
3. Installer `guest-access` et `guest-gallery` sur ce projet isolé. Leurs
   règles sont spécifiées dans `supabase/config.toml`. Vérifier au préalable
   qu’aucune ancienne fonction ne donne de lien signé aux invités et
   qu’aucun bucket d’événement n’est public. La migration ne révoque pas des
   liens signés historiques déjà émis. Utiliser un projet neuf sans anciens liens
   pour cette recette.
4. Créer un événement fictif et relever le code à six chiffres affiché au
   photographe. Les anciens codes ne sont pas importés automatiquement
   dans le registre V10. Le schéma de l’ancien service n’est pas vérifié.
5. Vérifier l’enchaînement dans Safari. Tester la galerie avec le code
   fictif, la nouvelle demande de téléchargement et les tentatives via
   lien direct. Faire vieillir une fixture de recette jusqu’au seuil,
   sans modifier les horloges ou données de production.

Le registre des codes est privé. Le prototype isolé limite les essais de codes
Événements invalides avec un compteur commun de 20 erreurs par fenêtre de
15 minutes. Il prévient une énumération rapide mais peut aussi retarder
les visiteurs légitimes. La limitation des Photos spontanées est indépendante.

## Tests exécutables

- `bash tests/v10-recette.sh` applique les migrations dans PostgreSQL sous
  Docker. La recette vérifie notamment la clôture et les 168 h, puis le
  cycle de publication avec les rôles photographe, service Edge et anonyme.
  La galerie est interrogée pour la liste et le téléchargement avec le
  même ticket invité. Les objets original et optimisé sont contrôlés après
  retrait. La transaction est annulée et le conteneur est supprimé.
- `node tests/v10-event-edge.mjs` vérifie la validation du ticket, les
  réponses sans cache ni chemin, le second contrôle et le refus après
  expiration, avec transport et stockage simulés.
- `bash tests/v10-events-browser.sh` lance Chromium en profil iPhone avec
  deux sessions séparées et des réponses HTTP Supabase simulées. Le
  photographe crée un événement manuel, importe un JPEG généré par canvas,
  publie puis retire la photo. La session invitée vérifie l’affichage aux
  trois étapes. Le test compare les octets de l’original après retrait,
  vérifie qu’un nouvel import reste en brouillon, empêche la double
  publication et conserve la recette de clôture et
  d’expiration. Le serveur local, les dépendances et les fichiers temporaires
  sont nettoyés en fin d’exécution. Utiliser Node 24 et Python 3.
- `tests/v10-pwa.cjs` et `tests/v10-chrome.cjs` : navigation, accès iPhone et QR,
  authentification simulée, formulaires et retour natif.

Le workflow V10 exécute ces recettes avant la construction et la publication
Cloudflare. Un échec interrompt le workflow avant le déploiement.

Le ZIP par défaut contient le site public isolé et aucune configuration
serveur. Les tests ci-dessus ne valident pas les véritables services hébergés
Supabase Auth, Storage ou Edge. La recette de bout en bout avec ces services
et Safari sur un iPhone physique reste à faire. L’Instagram reste masqué
jusqu’à configuration d’une URL confirmée. Les Photos spontanées restent
limitées au parcours autorisé existant, la recherche et le téléchargement
individuel demeurent désactivés tant qu’aucun mécanisme d’autorisation
individuelle n’est validé.

Les codes nouvellement générés par la migration
`20261121003716_v10_alphanumeric_codes.sql` comptent six caractères sans O,
0, I ni 1. Les codes numériques de six chiffres déjà enregistrés conservent
leur valeur. Pour un projet isolé, appliquer cette migration avant de servir
les Edge Functions mises à jour. Les codes du jour Photos spontanées suivent
le même alphabet à la rotation de minuit, heure de Paris.

## Recette avec les services Supabase

`bash tests/v10-supabase-live.sh` construit une pile Supabase locale jetable
avec Docker et la CLI Supabase 2.95.4. Elle applique les migrations sur une
base neuve, crée trois comptes fictifs Auth et passe par les API réelles pour
l’import, la publication, la lecture privée, le téléchargement invité, le
retrait, la clôture et le code du jour. Les scénarios Photos spontanées
exercent aussi le seuil de 24 heures et la suppression du fichier et du dérivé.
Les comptes et fichiers sont effacés
avec la pile. Le test requiert le port local 54321 et plusieurs Go libres
pour les images Docker.

La migration des permissions Storage réconcilie les corrections historiques
du projet de test. Le verrou de l’événement est pris dans le déclencheur
Storage, sans grant de lecture ou d’écriture sur la table Événements pour le
rôle de service Storage. Le test PostgreSQL couvre une installation propre et
une mise à niveau depuis les permissions intermédiaires.
