<p align="center"><img src="native/brand/logo.svg" width="128" alt="Logo de SkySurfing : une boule blanche sur une planche de surf, posée sur un nuage"></p>
<h1 align="center">SkySurfing</h1>
<p align="center"><strong>Tu parles, ton Mac le fait.</strong><br>Un agent vocal libre pour macOS, dans la langue que tu parles.</p>
<p align="center"><a href="README.md">English</a> · <a href="docs/fr/actions.md">Ce qu'il sait faire</a> · <a href="docs/fr/reglages.md">Réglages</a></p>

![La fenêtre de SkySurfing](docs/images/home-fr.png)

Dis « Sky, ouvre Safari » et c'est fait. SkySurfing ouvre, cherche, range et écrit à ta place, dans n'importe quelle app.

- **Les ordres courants se passent d'IA.** Apps, fenêtres, onglets, son, fichiers, minuteurs : compris sur ton Mac, gratuits, rien n'est envoyé à un modèle.
- **Les demandes plus longues passent par le modèle que tu choisis.** Connecte-toi à Claude depuis l'app, sans clé à copier, prends un modèle local (Ollama, LM Studio) ou ta propre clé (OpenAI, Gemini, DeepSeek, OpenRouter, Groq).
- **Il écoute dans toutes les langues que macOS entend.** Les ordres immédiats et gratuits sont en français et en anglais ; dans les autres langues, ton modèle les comprend.
- **Tu peux revenir en arrière.** Dis « annule » pour la dernière action, « stop » pour tout arrêter.
- **Tu fixes les limites.** Un plafond de dépense par ordre, par jour et par mois. Il ne paie jamais, ne tape jamais de mot de passe et n'agit pas quand l'écran est verrouillé.

## Installer

Il faut un Mac Apple Silicon sous macOS 14 ou plus. Dans le Terminal :

```sh
curl -fsSL https://raw.githubusercontent.com/MarsaColombo/skysurfing/main/scripts/install-app.sh | bash
```

La commande construit l'app en quelques minutes, la place dans `/Applications` et l'ouvre. L'accueil règle ensuite les autorisations, ta voix, le micro et le modèle : il essaie chaque chose pour de vrai et propose la réparation quand ça coince. S'il manque les outils d'Apple, elle ouvre leur installation et te dit de la relancer. Rien d'autre à installer. La même commande sert à mettre à jour.

À la première ouverture, un accueil règle les autorisations, la voix, le micro et le modèle.

La transcription française la plus juste demande des modèles à télécharger à part : voir [native/ear](native/ear/README.md). Sans eux, SkySurfing utilise la reconnaissance vocale d'Apple.

## À savoir

- Ce que tu demandes est fait sans autre question, y compris supprimer et envoyer. SkySurfing demande d'abord s'il s'apprête à supprimer, envoyer ou quitter quelque chose que tu n'as pas nommé. Les paiements restent à toi.
- Il peut mal entendre. Garde un œil sur l'écran. Pour tout arrêter : « stop » ou `Ctrl+Option+Échap`.
- Avec un modèle en ligne, il envoie tes mots et ce qu'il faut pour agir. Les clés restent dans le Trousseau, le journal reste sur ton Mac. Détails : [docs/privacy.md](docs/privacy.md).

Le reste de la documentation est en anglais, depuis le [README principal](README.md#documentation). Les tickets et les contributions sont bienvenus en français.

## Licence

[GPL-3.0](LICENSE), avec les précisions de [NOTICE.md](NOTICE.md). Le nom et le logo ne sont pas couverts par la licence.
