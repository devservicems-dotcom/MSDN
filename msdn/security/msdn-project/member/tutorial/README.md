# Tutoriel des tâches — production et intégration

La vidéo `public/utilisateur/media/tutoriel-taches-30s.mp4` est un tutoriel vertical 1080 × 1920, 30 i/s, durée exacte 30 secondes, avec narration française et texte à l’écran. L’image d’aperçu du lecteur est `public/utilisateur/media/tutoriel-taches-30s-poster.jpg`.

Le lecteur est intégré dans l’onglet « Tâches » de l’espace Membres. Il utilise `controls`, `playsinline` et `preload="metadata"` : il ne démarre pas automatiquement et n’essaie pas de charger tout le fichier avant lecture.

Le contenu reflète les règles actuelles de l’application : lire les instructions, démarrer la tâche, filmer l’écran environ 30 secondes pour les tâches WhatsApp/TikTok, garder le code visible et le compteur de vues lorsqu’il est demandé, joindre la vidéo (limite actuelle 200 Mo) et une capture photo, ajouter le lien TikTok si nécessaire, puis attendre la vérification du Fondateur (jusqu’à 24 h). La récompense n’est créditée qu’après validation. La durée d’enregistrement de 30 secondes est conseillée dans l’application, pas imposée par le serveur.

Le storyboard et le script de rendu sont `storyboard.md` et `render_tutorial.py`. Le rendu utilise `narration.wav`, FFmpeg et les six images générées dans `frames/` : `python3 tutorial/render_tutorial.py`. Le test d’intégration est `member/tutorial/test-task-tutorial.mjs` et est inclus dans `npm test`.
