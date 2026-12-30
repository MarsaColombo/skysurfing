# skyear

Transcrit une phrase enregistrée et calcule l'empreinte de la voix, sur le Mac, sans réseau. `scripts/build-ear.sh` le construit.

Modèles attendus dans `~/Library/Application Support/SkySurfing/models` :

| Dossier | Source | Fichiers | Licence |
|---|---|---|---|
| `cohere-transcribe-2.0-nano` (454 Mo) | huggingface.co/FluidInference/cohere-transcribe-2.0-nano-coreml, dossier `q8` | `cohere_encoder_v3`, `cohere_decoder_cache_external_v5_int8`, `cohere_cross_kv` (`.mlmodelc`), `vocab.json` | Apache-2.0 |
| `speaker` (14 Mo) | huggingface.co/FluidInference/speaker-diarization-coreml | `wespeaker_v2`, `pyannote_segmentation` (`.mlmodelc`) | voir la page du modèle |

Code : [FluidAudio](https://github.com/FluidInference/FluidAudio), Apache-2.0.

## Mesures (30 décembre 2026, `node bench/transcription.ts`)

24 phrases dites par 6 voix de macOS, au calme puis dans une pièce bruyante. « Juste » = l'ordre qui serait fait est le bon.

| | Au calme | Bruit |
|---|---|---|
| Cohere seul | 84/144 | 49/136 |
| Apple seul, à la fin | 110/144 | 73/136 |
| Les trois écoutes (Cohere, Apple à la fin, Apple en direct) | 128/144 | 83/136 |

Parakeet TDT 0.6b v3 a été essayé et écarté : 43 ms au lieu de 88, mais moins juste que Cohere sur la même écoute (78 contre 83 au calme, 33 contre 42 dans le bruit), et ajouté aux trois autres il ne gagne que 2 phrases sur 144 en faisant exécuter plus de mauvais ordres.
