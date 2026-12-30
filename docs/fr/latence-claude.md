# Latence de Claude : mesures avant et après

Mesuré le 29 décembre 2026 avec `bench/instantane.ts` : vrai modèle (Claude Haiku 5.5), vraie API, **faux Mac** (durées d'ouverture, de lecture et de
frappe fixes). 20 ordres français : 10 courants (`c`), 10 pour l'app Claude (`k`), plus 2 pour presser un bouton par son nom (`n`), comptés à part. Rien n'a été essayé à l'écran ni au micro.

## Résultat actuel (deuxième campagne)

20 ordres (`c` et `k`), 4 passages par bras, 80 essais chacun, les trois bras en alternance aux mêmes minutes, 4 processus en parallèle.

| | Cible | Sans étapes anticipées | Avec (réglage par défaut) | Avec + demande préparée 200 ms plus tôt |
|---|---|---|---|---|
| Première action, médiane | < 700 ms | 1178 ms | 921 ms | **643 ms** |
| Première action sous 700 ms | | 0/72 | 19/72 | 39/72 |
| Tour complet, médiane | ≈ 1200 ms | 1261 ms | 1229 ms | **1046 ms** |
| Tour complet, p90 | | 3249 ms | 3484 ms | 3555 ms |
| Ordres réussis | pas de perte | 80/80 | 80/80 | 80/80 |
| Coût par ordre | | 0,00031 $ | 0,00032 $ | 0,00032 $ |

**Les deux cibles sont atteintes en médiane au banc, seulement quand la demande préparée part 200 ms avant la fin de la phrase.** Ce qui ne l'est pas :

- Sans demande préparée (texte dicté, phrase corrigée à la fin), la première action reste à 921 ms.
- 33 ordres sur 72 restent au-dessus de 700 ms même avec elle, surtout écrire dans l'app Claude (900 à 1150 ms) : on n'écrit rien avant d'avoir le
  message entier.
- Le p90 ne baisse pas : ce sont les ordres qui attendent une page ou la réponse de Claude.
- Les 200 ms sont **calculées**, pas mesurées au micro. D'après les durées de 180 ordres du journal, les mots définitifs arrivent en médiane 586 ms
  après la fin de la parole, et la demande part 300 à 400 ms après le dernier mot : l'avance réelle serait de 100 à 250 ms. Aucune avance pour un texte dicté.
- L'API varie selon l'heure (premier mot de 424 à 614 ms le même soir) : ne comparer que des bras mesurés ensemble.

### Avant cette campagne

L'ancien commit (`5a1997c`), 80 essais : première action 1154 ms, tour 1328 ms, 80/80. Il a tourné en même temps que la première mesure ci-dessous, pas que
le tableau du haut : ne pas soustraire les deux.

| Première mesure, 80 essais par bras | Première action | Tour | Réussis |
|---|---|---|---|
| Ancien commit | 1154 | 1328 | 80/80 |
| Nouveau, sans étapes anticipées | 1276 | 1365 | 78/80 |
| Nouveau, avec | 1059 | 1419 | 78/80 |
| Nouveau, avec + demande préparée | 864 | 1314 | 79/80 |

Les 5 échecs sont tous `k01` : Claude pressait le bouton « Nouvelle session » **et** `cmd+n`, donc ouvrait deux sessions. La cause était une consigne
ajoutée juste avant (presser un bouton par son nom). Consigne corrigée : 18/18 sur 3 ordres, puis 12/12 sur `k01` dans le tableau du haut.

Sur les deux mesures, les étapes anticipées gagnent 217 et 257 ms avant la première action. Le tour complet, lui, ne bouge pas nettement (+54, puis −32 ms).

### Pourquoi 4 ordres sur 40 échouaient

La cause est dans les choix de Claude, pas dans les étapes anticipées. Les traces des 4 échecs et un rejeu gratuit avec le faux Claude le montrent : avec ou
sans l'option, Claude reçoit les mêmes messages (`test/instantane.test.ts`). Les mêmes fautes existaient aussi option coupée.

| Ordre | Ce que Claude faisait | Correction dans la consigne |
|---|---|---|
| `c06`, 2 fois | rouvrait la première page au lieu de revenir à son onglet | une page ouverte pour la demande n'est jamais rouverte ; `switch_tab` |
| `c07`, 1 fois | défilait avec un script, refusé | déjà précisée |
| `k09`, 1 fois | répondait au lieu de défiler | « descends » et « remonte » = faire défiler |

Depuis : `c06`, `c07` et `k09` réussis dans tous les essais des deux mesures (24 essais chacun).

### Ce qui a été ajouté

- **Demande préparée gardée.** Elle était toujours jetée quand la voix donnait son texte en direct (`spoken`, inconnu au moment de préparer).
- **Presser un bouton par son nom** : ouvrir puis presser en un seul échange. 48 ordres `n` : 47 réussis. L'échec : une
  page Wikipédia pas ouverte, « Aide » pressé dans la page déjà là. Claude choisit encore souvent la carte de l'écran (`n01`) : gain non prouvé.
- **Champ de l'app Claude attendu** au lieu d'une pause fixe de 1,5 s après `cmd+n`. `k08` : tour 3276 ms avant, 2250 à 2388 ms après.
- **Connexion ouverte pendant la parole.** Essai gratuit, 6 connexions froides contre 12 chaudes : 206 contre 122 ms, soit environ 84 ms. Node ferme la
  connexion après 4 s de silence ; le banc enchaîne les ordres et ne voit donc pas ce gain.
- L'idée 3 (réponse dans l'action, un seul échange) était déjà faite : c'est `say`.

## Première campagne : de l'Agent SDK à l'API directe

| | Cible | Avant | Après, sans toucher `main.ts` | Après, page jointe d'avance |
|---|---|---|---|---|
| Première action, médiane | < 700 ms | 1171 ms | 893 ms | 991 ms |
| Tour complet, médiane | ≈ 1200 ms | 4345 ms | 1376 ms | 1422 ms |
| Tour complet, p90 | | 8026 ms | 5932 ms | 5914 ms |
| Ordres réussis | pas de perte | 54/59 | 36/40 | 59/60 |
| Coût par ordre | | 0,00103 $ | 0,00036 $ | 0,00034 $ |

À ce moment-là, aucune des deux cibles n'était atteinte. Pour les 13 ordres qui n'attendent ni page ni réponse de Claude, le tour est à 1226 ms sans la page
et 1303 ms avec, première action à 798 et 909 ms. Le premier mot de Claude prend à lui seul 430 à 740 ms selon l'heure : c'est le plancher actuel.
Descendre sous 700 ms demande de commencer avant la fin de la phrase (demande préparée) ou de ne pas appeler Claude (réflexes).

« Avant » = l'ancien code avec l'Agent SDK (3 passages, un ordre arrêté au plafond et exclu). « Après, page jointe » = 3 passages, dont un à une heure
où l'API répondait plus lentement (premier mot 624 ms au lieu de 447) ; dans les 2 passages communs, 914 et 1383 ms contre 893 et 1376.

## Technique par technique

Chaque ligne ajoute une technique à la précédente. Les quatre bras « direct » à « page » ont tourné en alternance, 2 passages, 40 ordres chacun.
L'ancien moteur tournait au même moment dans un autre processus.

| Bras | Première action | Tour (p90) | Échanges | Réussis | $/ordre | Décision |
|---|---|---|---|---|---|---|
| Ancien : Agent SDK (2 passages) | 1113 | 4403 (7244) | 2,26 | 35/39 | 0,00109 | gardé en secours |
| API directe | 1073 | 1895 (4888) | 2,23 | 40/40 | 0,00047 | **activée** |
| + réponse dans l'action (`say`) | 1166 | 1880 (3871) | 1,52 | 40/40 | 0,00035 | **activée** |
| + étapes anticipées | 893 | 1376 (5932) | 1,55 | 36/40 | 0,00036 | **activée** |
| + page jointe d'avance | 914 | 1383 (5641) | 1,40 | 39/40 | 0,00034 | **activée** |

- **API directe.** C'est le plus gros gain mesuré, mais il mélange deux choses. L'ancien code exécute l'attente que Claude ajoute après la dernière action,
  puis refait un échange pour dire « c'est fait ». Le nouveau saute cette attente. L'API seule n'a pas été isolée.
- **`say`.** Un échange sur trois en moins. La médiane de tous les ordres ne bouge pas, mais celle des ordres sans lecture passe de 1682 à 1185 ms.
  La phrase n'est montrée que si toutes les étapes ont réussi.
- **Étapes anticipées.** Environ 270 ms de moins avant la première action. Seulement ouvrir une app, ouvrir une page et attendre ; tout le reste
  attend l'appel complet et sa vérification.
- **Page jointe.** Sur les 3 ordres de lecture (c08, c10, k04), 2082 → 919 ms (6 essais par bras). Le banc ne compte pas le temps de la lecture elle-même :
  le gain réel sera plus petit.

L'ancien moteur, lui, a envoyé `k06` dans ses 3 passages alors que l'ordre demandait de ne pas l'envoyer. Le nouveau ne l'a jamais fait.
Ses 2 autres échecs (`c10`, « page pas lue ») viennent du banc : il avait déjà la page en mémoire et a bien répondu. Compter plutôt 56/59.

## Retiré ou laissé éteint

| Essai | Chiffre | Décision |
|---|---|---|
| Seconde demande si la première tarde | Simulé sur 305 délais réels du journal : p50, p90 et p99 inchangés, 12 à 40 % des demandes doublées avec un seuil de 1 à 1,5 s | **retirée du code** |
| Haiku avec réflexion | Tour 2228 contre 1517 ms, 1,80 échange contre 1,45, 20/20 des deux côtés | éteinte |
| Haiku en effort moyen | Tour 1778 contre 1517 ms, mais 2430 contre 2670 ms par ordre réussi, 20/20 des deux côtés | effort bas gardé : un seul passage, pas de gagnant net |
| Sans cache | Premier mot 625 contre 736 ms avec cache, 6 ordres : pas de gain de temps visible du cache ; coût 0,00070 contre 0,00023 $ | cache gardé, **pour le prix** |

- **Garder le cache chaud.** Environ 6 000 jetons relus toutes les 5 minutes, soit moins de 0,001 $ par heure (calcul). Comme le cache ne raccourcit pas
  l'attente ici, il n'y a rien à gagner : non fait. Le bras « sans cache » remplace une vraie pause de plus de 5 minutes, qui n'a pas été mesurée.
- **Consignes et outils plus courts.** Non fait. Si relire les 6 000 jetons sans cache ne ralentit pas, les raccourcir ne devrait pas accélérer.

## Demande préparée

Branchée. Aucune action ne part avant la confirmation. Une demande jetée coûte au plus un échange : environ 0,0002 $ avec le cache, 0,0007 $ sans.

## Ce qui n'est pas mesuré

- **Sonnet 5.5 et 5.6 : aucun résultat.** Le premier appel sans cache coûte 0,013 $ par modèle ; le plafond a arrêté l'essai avant le premier ordre fini.
  Réglages inchangés. Compter environ 0,15 $ de plus pour les comparer sur les ordres longs.
- Un vrai Mac : ouverture des apps, lecture des pages, SkySurfing complet avec la voix.
- L'avance de la demande préparée et la connexion ouverte pendant la parole, au micro.
- Lancer les étapes pendant que Claude écrit encore sa phrase : pas essayé, une coupure à ce moment pourrait faire envoyer deux fois.
- 2 à 4 passages par bras : un écart de moins de 100 ms ou d'un ou deux ordres réussis ne prouve rien.
- La conversation de l'ancien moteur s'allonge d'un ordre à l'autre ; celle du nouveau est vidée à chaque ordre. Cela désavantage un peu l'ancien.

Dépense : première campagne 0,225 $, deuxième 0,210 $, chacune sur 0,25 $ autorisés.

## Refaire la mesure

```bash
SKY_HOME=$(mktemp -d) node bench/instantane.ts claude --bras sage,tout,prepare --passages 2 --plafond 0.07
```

`sage` = sans étapes anticipées, `tout` = avec, `prepare` = `tout` + demande partie 200 ms plus tôt. `--faux` à la place d'un plafond vérifie le banc sans rien payer.
