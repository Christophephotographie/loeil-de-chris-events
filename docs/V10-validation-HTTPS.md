# Validation HTTPS de la PWA iPhone

Proposition gratuite, sous réserve des quotas du compte : un **nouveau** projet
Cloudflare Pages en Direct Upload, sans connexion au dépôt ni au site Netlify,
et un projet Supabase de test distinct. Le projet Pages pourrait s’appeler
`loeil-de-chris-v10-validation`. L’adresse réelle sera fournie par Cloudflare
après publication. Aucun projet n’a été créé ni déployé pour cette préparation.

## Préparer le ZIP

Télécharger ou cloner la branche `v10-photos-spontanees`. Depuis sa racine, avec
Python 3, créer un premier paquet pour tester l’installation et la navigation :

```sh
python3 scripts/build-v10-validation.py loeil-v10-validation.zip
```

Si ce nom existe déjà, choisir un nouveau fichier, par exemple
`loeil-v10-validation-v2.zip`. Le générateur refuse d’écraser une archive.
Pour mettre à jour le ZIP suivi dans le dépôt, générer sous un nouveau nom,
le vérifier, puis remplacer `validation/loeil-v10-validation.zip`.

Le ZIP contient uniquement les fichiers publics de la PWA. Le générateur
retire les références au Supabase de production, limite les connexions réseau
aux hôtes configurés et refuse les clés secrètes. Sans Supabase de validation,
l’espace photographe indique que la connexion reste à configurer. Le bouton
Événements reste visible, avec un message indiquant que son service n’est pas
raccordé à cette copie.

## Créer l’hôte HTTPS après accord

1. Dans Cloudflare, ouvrir **Workers & Pages → Create → Pages → Direct Upload**
   (ou **Drag and drop your files** selon l’interface).
2. Créer un projet de validation distinct. Déposer le ZIP et publier ce projet
   uniquement. Cloudflare fournit une URL HTTPS sous `pages.dev`. Cet hôte
   peut être accessible publiquement, même si le paquet demande aux moteurs
   de recherche de ne pas l’indexer. Utiliser uniquement des données de test.
3. Ouvrir `https://<adresse-pages-de-validation>/accueil.html` dans Safari.
   Choisir **Partager → Sur l’écran d’accueil → Ajouter**, avec **Ouvrir comme
   app web** si Safari le propose. Ouvrir l’icône et vérifier **Photographe**
   puis **Invité**. La racine de l’hôte de validation ouvre directement le
   parcours invité. Le QR public existant continue d’ouvrir le site public.

## Raccorder une véritable connexion photographe

1. Avec un compte Supabase disposant d’un emplacement gratuit, créer un projet
   **distinct de la production**. Copier uniquement son URL HTTPS et sa clé
   `sb_publishable_…` dans la configuration publique. Ne jamais mettre la clé
   serveur, le mot de passe de base ou les secrets du Worker dans le ZIP.
2. Pour le compte de test, utiliser une adresse e-mail autorisée par le service
   d’envoi du projet. Le SMTP Supabase intégré est réservé aux adresses des
   membres de l’équipe du projet. Créer ce compte Auth et lui attribuer
   `app_metadata.spontaneous_photographer = true` depuis un outil serveur
   privilégié. Ne pas activer l’inscription publique. Dans Auth, configurer
   le Site URL et la redirection exacte `https://<adresse-pages-de-validation>/?admin=1`.
   Dans le modèle « Magic Link », inclure `{{ .Token }}` pour pouvoir saisir
   le code e-mail directement dans la PWA.
3. Appliquer les migrations et publier `spontaneous-access` et
   `spontaneous-gallery` **sur ce projet isolé uniquement**. La première
   autorise le compte photographe authentifié à lire le code du jour. La
   seconde maintient la recherche désactivée. Voir la
   [recette sécurité](V10-compte-rendu-securite.md) pour la configuration.
4. Régénérer un nouveau ZIP avec les paramètres publics de ce projet, puis le
   publier dans **le même projet Pages de validation** pour conserver l’URL.

   ```sh
   python3 scripts/build-v10-validation.py loeil-v10-validation-auth.zip \
     --supabase-url 'https://<ref-isolee>.supabase.co' \
     --supabase-key 'sb_publishable_<cle-du-projet-isole>'
   ```

5. Depuis l’icône, ouvrir **Photographe**, demander l’e-mail et saisir son code.
   Vérifier l’affichage du code du jour, fermer puis rouvrir la PWA et se
   déconnecter. Le code du jour doit disparaître après déconnexion.

### Périmètre de la recette invitée

Les menus, l’ouverture directe via QR et l’absence de compte invité se testent
avec le premier ZIP. La validation du code visiteur Photos spontanées et la
caméra nécessitent en plus la passerelle isolée décrite dans la recette
sécurité. Ajouter alors `--access-url
https://<passerelle-isolee>/spontaneous-access` à la commande de génération.
La recherche reste désactivée.

Pour tester un véritable code Événements à six chiffres, appliquer aussi la
migration de clôture et publier les fonctions `guest-access` et `guest-gallery`
sur le projet isolé, comme indiqué dans [la recette Événements](V10-recette-evenements.md).
Ajouter ensemble `--events-url`, `--events-key` et `--events-owner` avec l’URL
isolée, sa clé publiable et l’identifiant du photographe de test. Le backend
public reste utilisé par la V9.1 et n’est jamais appelé par ce ZIP.

Pour afficher l’icône Instagram, ajouter `--instagram-url` suivi de l’adresse
HTTPS confirmée du profil. Sans cette valeur, l’icône reste masquée.

Sources officielles : [Cloudflare Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) · [Envoi d’e-mails Supabase](https://supabase.com/docs/guides/auth/auth-smtp).
