# Settings

[Français, avec les variables internes](fr/reglages.md)

Written by `node scripts/reglages-doc.ts` from `ui/src/desktop/schema.ts`, the list the window shows. A test compares this page with the code.

Read in this order: environment variable, then `.env` (development checkout only), then `config.json` in `~/Library/Application Support/SkySurfing` (the app) or `~/.skysurfing` (a checkout). API keys are never settings: they live in the macOS Keychain.

## Voice and language

How you talk to it, and how it answers.

| Setting | What it changes | Default | Internal name |
| --- | --- | --- | --- |
| Your language | The language you speak, and the one it answers in. In French and English, everyday orders are instant and free; in other languages, Claude or your model understands them. | English (United States) | `SKY_LOCALE` |
| When it listens | On a key, on its name, or all the time. | While I hold a key | `SKY_MODE` |
| The talk key | Hold it while you talk, let go to send. | Right Option | `SKY_PTT_KEYCODE` |
| Answer out loud | It says its answers with your Mac's voice; nothing is sent. | off | `SKY_SPEAK` |
| Obey only my voice | Once it knows your voice, it ignores others. Off, it obeys everyone. | on | `SKY_ONLY_MY_VOICE` |
| Words to recognise | Names macOS gets wrong, separated by commas. | empty | `SKY_NAMES` |
| Who writes down your voice (advanced) | Apple follows one language; Whisper detects any, on this Mac. | Apple | `SKY_STT` |
| Hands-free listening (advanced) | How it finds the end of a sentence when no key is held. | From the sound (recommended) | `SKY_VOICE` |
| Stay awake after an order (advanced) | Meanwhile you can go on without saying its name. | 5 min | `SKY_AWAKE_MS` |
| Silence that ends a sentence (advanced) | Longer if you pause, shorter to go faster. | 550 ms | `SKY_SILENCE_MS` |
| Second ear (advanced) | Whisper listens again when Apple's words match no order. | on | `SKY_WHISPER_FALLBACK` |

## Brain

Who thinks when an order needs more than a simple move.

| Setting | What it changes | Default | Internal name |
| --- | --- | --- | --- |
| How it thinks | Simple orders never need a model. | empty | `SKY_INTELLIGENCE_MODE` |
| Cloud provider | Claude signs in without a key, from your browser. The others take an API key. | None | `SKY_CLOUD_PROVIDER` |
| Models on this Mac | The app that runs models at home. | Ollama | `SKY_LOCAL_PROVIDER` |
| If the local model can't do it | May it switch to the paid model? | Ask me | `SKY_CLOUD_FALLBACK` |
| Quick model (cloud) (advanced) | For short orders. Empty: the recommended one. | empty | `SKY_CLOUD_FAST_MODEL` |
| Thinking model (cloud) (advanced) | To plan, summarise, write. Empty: the recommended one. | empty | `SKY_CLOUD_SMART_MODEL` |
| Seeing model (cloud) (advanced) | To read a picture of a window. Empty: the recommended one. | empty | `SKY_CLOUD_VISION_MODEL` |
| Quick model (this Mac) (advanced) | For short orders. Empty: the recommended one. | empty | `SKY_LOCAL_FAST_MODEL` |
| Thinking model (this Mac) (advanced) | To plan, summarise, write. Empty: the recommended one. | empty | `SKY_LOCAL_SMART_MODEL` |
| Seeing model (this Mac) (advanced) | To read a picture of a window. Empty: the recommended one. | empty | `SKY_LOCAL_VISION_MODEL` |
| For quick orders | provider:model pairs, best first, separated by commas. | empty | `SKY_CUSTOM_FAST` |
| For thinking and writing | provider:model pairs, best first, separated by commas. | empty | `SKY_CUSTOM_SMART` |
| For reading the screen as a picture | provider:model pairs, best first, separated by commas. | empty | `SKY_CUSTOM_VISION` |
| Claude's effort (advanced) | More effort thinks better, but slower and at a higher cost. | Automatic | `SKY_CLAUDE_EFFORT` |
| Claude engine (advanced) | The direct API is the fastest; the Agent SDK is the older path. | Direct API | `SKY_CLAUDE_ENGINE` |
| Tools given to the model (advanced) | A small model does better with few tools. | By its size | `SKY_TOOLSET` |
| Help small models (advanced) | It asks them for a simple intent instead of a full plan. | on | `SKY_INTENT` |
| Ollama address (advanced) | Change it only if Ollama runs elsewhere. | http://127.0.0.1:11434 | `SKY_OLLAMA_URL` |
| Keep the model in memory (advanced) | Longer answers faster but uses memory (10m, 1h). | 10m | `SKY_OLLAMA_KEEP_ALIVE` |
| Ollama context (advanced) | What the model keeps in mind. Larger needs more memory. | 8192 tokens | `SKY_OLLAMA_NUM_CTX` |
| Load the model at start (advanced) | The first order starts sooner. | on | `SKY_OLLAMA_PRELOAD` |
| LM Studio address (advanced) | The one shown in its Developer tab. | http://127.0.0.1:1234/v1 | `SKY_LMSTUDIO_URL` |
| Your server's address | Any OpenAI-compatible server; the address ends in /v1. | empty | `SKY_CUSTOM_URL` |
| Your server runs on this Mac (advanced) | Only if nothing goes elsewhere: it will count as local and free. | off | `SKY_CUSTOM_LOCAL` |
| Ask your server for token counts (advanced) | To track spending, if your server supports it. | off | `SKY_CUSTOM_STREAM_USAGE` |

## Spending

Dollar limits, checked before every paid call.

| Setting | What it changes | Default | Internal name |
| --- | --- | --- | --- |
| Most per order | An order stops before passing this amount. Empty: no limit. | empty | `SKY_BUDGET_TASK_USD` |
| Most per day | Past it, only free orders work until tomorrow. Empty: no limit. | empty | `SKY_BUDGET_DAY_USD` |
| Most per month | Counted over the calendar month. Empty: no limit. | empty | `SKY_BUDGET_MONTH_USD` |
| Model calls per order (advanced) | Keeps an order from going round in circles. | 12 calls | `SKY_MAX_MODEL_CALLS` |
| Time per order (advanced) | Past it, it stops and tells you where it got to. | 180 s | `SKY_MAX_TASK_SECONDS` |
| Warm up Claude (advanced) | One small paid call at start, to answer faster afterwards. | off | `SKY_PAID_WARMUP` |
| Accept an unknown price (advanced) | Otherwise a model with no known price is refused while a limit is set. | off | `SKY_ALLOW_UNKNOWN_PRICE` |
| Your own prices (advanced) | In dollars per million tokens, as JSON. | empty | `SKY_PRICES` |

## Control

How it acts on your Mac, and how to stop it dead.

| Setting | What it changes | Default | Internal name |
| --- | --- | --- | --- |
| Emergency stop | From any app, cuts everything it is doing. | ctrl+opt+escape | `SKY_STOP_KEY` |
| Cursor speed | Slow to follow what it does, fast to save time. | Normal | `SKY_CURSOR_SPEED` |
| Start before you finish (advanced) | It asks the quick model while you talk; turn it off to spend a little less. | on | `SKY_PREPARE` |
| Terminal commands | In a closed space: never your passwords, never admin rights. Reaching the Internet always asks you. | Look only | `SKY_TERMINAL` |
| Allow shell commands (advanced) | A model could run commands on your Mac. Leave it off if in doubt. | off | `SKY_ALLOW_SHELL` |

## Privacy

What it may see, what may leave your Mac.

| Setting | What it changes | Default | Internal name |
| --- | --- | --- | --- |
| Private apps | It opens and reads them only if you name them yourself. | Messages, Tailscale, 1Password, Passwords, Keychain Access, Bitwarden, Dashlane | `SKY_PRIVATE_APPS` |
| Send window pictures to the cloud | Only when a window can't be read as text, such as a game or a drawing. | off | `SKY_CLOUD_SCREENSHOTS` |
