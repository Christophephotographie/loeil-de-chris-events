# Évaluation hors ligne du rapprochement de visages

Le prototype utilise YuNet pour détecter un visage, puis SFace pour comparer
les descripteurs en mémoire. Il accepte les poids ONNX fournis à l’avance et
fonctionne sans réseau ni accès à Supabase. Le constructeur Cloudflare inclut
les seuls fichiers publics qu’il énumère et exclut ce répertoire.

Dans un environnement local isolé avec OpenCV 4.x, fournir un manifeste JSON
composé de deux listes, `references` et `probes`. Chaque entrée contient
`image` (chemin relatif), `subject` (pseudonyme) et `consented: true`.
Inclure des photos distinctes par personne et des sondes de personnes absentes
des références. Recueillir et enregistrer le consentement spécifique de chaque
volontaire avant de préparer le manifeste. Conserver les images, les poids et
le manifeste hors du dépôt.

```sh
python3 research/face-matching/evaluate.py /chemin/prive/manifest.json \
  --detector /chemin/prive/yunet.onnx --recognizer /chemin/prive/sface.onnx \
  --threshold 0.4
```

Le seuil d’exemple sert à lancer une mesure. L’étalonner sur un lot séparé puis
évaluer les faux rapprochements, les rejets et les images inutilisables sur un
second lot. Le script produit uniquement des comptages agrégés.

Avant toute activation, faire valider le traitement biométrique au titre des
articles 6 et 9 du RGPD, l’AIPD, les droits et le retrait du consentement, la
durée de conservation et la sécurité des téléchargements. Prévoir un parcours
sans biométrie et contrôler les erreurs selon les conditions de prise de vue.
Le consentement actuel à la caméra n’atteste pas un consentement au traitement
biométrique.

## Tests automatisés

`python3 -B -m unittest discover -s research/face-matching -v` couvre
les résultats au seuil, les références multiples, les égalités entre
personnes, les scores non finis et les refus d’images invalides. Le manifeste
refuse les accès hors de son dossier, les doublons et les entrées sans
attestation. Les égalités entre personnes donnent lieu à un rejet. Le rapport
détaille les images illisibles, sans visage et comportant plusieurs visages.

Avec `V10_FACE_MODELS` pointant sur un dossier contenant `yunet.onnx` et
`sface.onnx`, la même commande vérifie le chargement des modèles, la détection
sur un portrait dessiné, l’alignement, le rapprochement avec une variante
floutée et le refus des images vides, multiples ou corrompues. La CI réalise
ces opérations sur des pixels synthétiques et vérifie les empreintes SHA-256
des modèles. Ces essais ne mesurent pas la précision biométrique.
