# V10 — Recette de sécurité avant hébergement de validation

État : préparation uniquement. Aucun déploiement ni modification de Supabase production.

## Contrôles préalables bloquants

1. La validation du code doit être limitée à l'accès à la caméra tant que la recherche faciale n'est pas prête. **Ne pas considérer la réponse de validation comme une session d'accès aux photos** : aucun jeton d'accès invité n'est émis actuellement.
2. Le code de 4 chiffres est commun ; les empreintes réseau ne garantissent pas un visiteur distinct. Sur un Wi-Fi partagé, le blocage peut concerner plusieurs visiteurs. Une attaque distribuée peut contourner la limite. Ne pas annoncer un blocage individuel strict.
3. Le Worker doit être déployé uniquement dans un environnement isolé, avec un secret HMAC distinct de la production, une route HTTPS contrôlée et la maîtrise de `CF-Connecting-IP`. Vérifier la protection contre les appels directs à l'Edge Function et les appels Worker-to-Worker non fiables.
4. **Problème à tester** : la route `photographer` de l'Edge Function vérifie l'authentification Supabase, mais le Worker transmet seulement `Content-Type` et ses en-têtes signés, pas `Authorization`. Il faut donc conserver un chemin administrateur distinct vers l'Edge Function ou adapter le proxy en empêchant toute exposition du code.
5. **Problème à corriger** : la migration `20261120213744_spontaneous_visitor_limits.sql` remplace le RPC global par un compteur par empreinte ; vérifier que les migrations s'appliquent dans l'ordre sur une base neuve et sur une base de validation préexistante.
6. Vérifier la fonction de normalisation IPv6 de la passerelle avec IPv4 mappée, IPv6 compressée, IPv6 non compressée et entrées invalides.
7. Contrôler la rétention des empreintes : la purge par lots sur les seules validations n'est pas une garantie de suppression à échéance lorsqu'il n'y a plus de trafic.
8. Ne pas activer la recherche biométrique sans étude de conformité et garanties spécifiques pour les personnes photographiées.

## Scénarios d'acceptation

- Visiteur A : cinq codes erronés, blocage 15 minutes ; changement de navigateur sans remise à zéro.
- Visiteur B sur **un autre réseau** : code correct accepté pendant le blocage de A.
- Visiteurs A et B sur **le même réseau** : documenter le blocage partagé et afficher une erreur compréhensible.
- Sixième tentative, concurrence de dix requêtes, expiration et remise à zéro après délai.
- Rotation à minuit `Europe/Paris`, journées de 23 et 25 heures, refus du code de la veille.
- Le compte photographe authentifié voit le code ; visiteur et compte non autorisé ne le voient jamais.
- Les réponses, logs, URLs et assets publics ne révèlent ni code, ni secret, ni service-role.
- La branche `main`, les codes événements à six chiffres, le Netlify public et la base Supabase production sont inchangés.
- La recherche de photos spontanées demeure désactivée.

## Preuves demandées à Codex

Produire un compte rendu daté avec commandes de test, résultats, limites, configuration exacte de l'hébergement de validation (sans secrets), et tests négatifs des accès directs. Ne jamais recopier les secrets dans le rapport.
