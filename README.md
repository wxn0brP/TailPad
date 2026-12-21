# TailPad

A collaborative visual novel game engine and editor with real-time synchronization capabilities. TailPad provides an interactive panel-based interface for creating, editing, and playing visual novels or interactive stories with real-time collaboration support.

## Features

- **Real-time Collaboration**: Multiple users can simultaneously edit and play the game through synchronized state management
- **Panel-based Interface**: Modular UI with draggable and resizable panels for different functions
- **Visual Story Editor**: Graphical editor for creating game scenes and interactions
- **Game Engine**: Built-in engine for running visual novels with text, backgrounds, and timed events
- **Persistent Storage**: Scenes and project files are stored as plain JSON in the project directory
- **Project Manager**: Asset browser and `config.json5` editor available from the UI
- **Yjs-based Synchronization**: Real-time state synchronization across connected clients

## Architecture

TailPad consists of two main components:

1. **Frontend Client**: A web-based interface with multiple draggable panels
2. **Backend Server**: A bun server handling WebSocket connections and file persistence

### Project layout

Every game is a directory containing the editor configuration and assets:

```text
game/
  config.json5
  assets/
    scenes/<id>.json
    bg/
    char/
    audio/
    ui/
    data/
  build/
```

`assets/scenes/<id>.json` is the source of truth. Each file is a plain JSON array of actions, exactly what the game runtime reads. The server loads a scene from disk when the first client opens it and saves it back after edits.

### Panels

The application uses a panel-based interface with several functional panels:

- **Editor Panel**: Text editor with real-time synchronization
- **Game Preview Panel**: Visual display for the game being created/played
- **Game Controller Panel**: Controls for managing game flow (next step, reset, etc.)
- **Graphical Editor Panel**: Visual editor for creating and arranging game scenes
- **Project Panel**: Asset browser (upload, rename, delete, folders) and `config.json5` editor
- **Translations Panel**: Built-in translation editor for `assets/lang/<code>.txt`

### Data Synchronization

- Uses Yjs for real-time state synchronization
- WebSocket-based communication using the GlovesLink protocol
- Client-server state synchronization for collaborative editing
- Automatic conflict resolution through Yjs CRDT implementation
- Scene changes are written to `assets/scenes/<id>.json` with a short debounce, and immediately on "Save now"

### Game Engine

The built-in game engine supports various action types:

- **Text Actions**: Display text in the game dialog
- **Background Actions**: Change the visual background
- **Delay Actions**: Introduce timed pauses between events

## Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/wxn0brP/TailPad.git
   cd TailPad
   ```

2. Install dependencies:
   ```bash
   bun install
   ```

3. Build the project:
   ```bash
   bun run build
   ```

## Linking

Get [ing command](https://github.com/wxn0brP/dotfiles)

Create a symlink using `ing`:
```bash
ing
```

## Creating a project

Initialize a new game project in the current directory:

```bash
tailpad-init
```

Or create a directory with a title:

```bash
tailpad-init my-game --title "My Game"
```

## Importing a project

`tailpad-import` creates a new TailPad project from a source game. It supports a small, predictable subset of Ren'Py and a documented JSON interchange format. It does not convert saves, ATL, screen language or arbitrary Python.

```bash
tailpad-import --from renpy --source ./my-renpy-game --out ./my-tailpad-game --title "My Game"
tailpad-import --from json --source ./exported --out ./my-tailpad-game
tailpad-import --source ./my-renpy-game --dry-run
```

The engine is detected from the source directory when `--from` is omitted. `--dry-run` reports scenes, assets and warnings without writing. `--force` overwrites files in the target project.

Ren'Py labels become scenes, `jump` becomes `go-to-scene`, dialogue becomes `text` with a `speaker`, `menu` becomes `dialog-choice` with optional `expression` conditions, `$` assignments become `set-variable`, and `if` blocks become `condition` actions. Backgrounds, character sprites and audio are copied into `assets/bg`, `assets/char` and `assets/audio`; their source paths are listed in `assets/SOURCES.md` with a note to verify licenses. Translation pairs from `game/tl/<lang>/` are written to `assets/lang/<lang>.txt`.

The JSON format is `{"format":"tailpad-import/v1","title":"...","start":"start","variables":{},"scenes":[{"name":"start","actions":[]}],"assets":[{"source":"images/bg.png","target":"./assets/bg/bg.png","kind":"bg"}],"translations":{"pl":{"Hello":"Cześć"}}}`. A converter from another engine only needs to produce this shape.

## Usage

Start the server in the current directory:

```bash
TAILPAD_TOKEN=your-secret tailpad-server
```

Or point it at a game project:

```bash
TAILPAD_TOKEN=your-secret tailpad-server games/gierek-the-game
```

The server requires the `TAILPAD_TOKEN` environment variable and exits when it is missing. The client must send the same token: it reads it from the `#pass=<token>` URL hash, or asks for it on start when the hash is missing. The token is remembered in `sessionStorage`, so reloading while switching scenes does not ask for it again. HTTP requests to the project API use the same token in the `Authorization: Bearer` header.

Build the game in the current directory:

```bash
tailpad-bundle
```

Or build a specific project:

```bash
tailpad-bundle games/gierek-the-game
```

The output goes to the `outdir` from that project's `config.json5`.

The built bundle contains `start.sh` (Linux/macOS, requires Python 3), `start.ps1` (Windows) and `start.bat` (Windows). On Windows double-click `start.bat`: it calls `start.ps1` with the execution policy bypassed, so PowerShell is not needed by hand. On Linux or macOS run `./start.sh`. Either way the script serves the bundle at `http://localhost:8080/` and opens it in the default browser from any directory. Pass a port as the first argument or set `PORT` to use another one, for example `PORT=9000 ./start.sh`, `.\start.ps1 9000` or `start.bat 9000`. Keep the window open while playing; Ctrl+C stops the server. A server is required because the game loads scenes and modules over HTTP, so opening `index.html` directly from disk will not work.

To create a ready-to-share archive of the bundle, add `--zip` and/or `--7z`:

```bash
tailpad-bundle --zip
tailpad-bundle --7z
tailpad-bundle --zip --7z
```

The archive is written to the `dist/` subdirectory of the project, created on demand, and named after the project's `title`. It contains all three launch scripts. Generated projects list `dist/` in their `.gitignore`. Creating an archive requires the system `zip` or `7z` command to be installed.

## Build configuration

The build configuration is defined in the `config.json5` file in the project directory. It can also be edited from the Project panel in the editor.

```json
{
   "title": "string || Tail Pad Game",
   "icon": "? string",
   "outdir": "string || game-build",
   "scripts": "? string[]",
   "styles": "? string[]",
   "head": "? string",
   "body": "? string",
}
```

## Optimizing the build

`tailpad-bundle --optimize` re-encodes JPEG and MP3 files in the build output before archiving it. The project sources are left untouched, so the editor keeps working on the originals, and file names stay the same. It needs ImageMagick (`magick` or `convert`) and `ffmpeg`/`ffprobe` in `PATH`; when a tool is missing, the build warns and skips that media type.

Three profiles are available through `--profile`:

| Profile | MP3 mono | MP3 stereo | JPEG quality |
|---|---|---|---|
| `gentle` | 96 kbps | 128 kbps | 85 |
| `balanced` (default) | 64 kbps | 96 kbps | 80 |
| `aggressive` | 48 kbps | 64 kbps | 72 |

For example: `tailpad-bundle games/gierek-the-game --optimize --profile balanced --7z`. Re-encoding takes noticeably longer than a plain build.

## Translations

Game text lives in the scenes, translations live in `assets/lang/<code>.txt`. Files are plain text, one line per line of dialogue:

```text
# Lines starting with # are comments.
Hello, world! | Witaj, świecie!
Hello, {name}! | Witaj, {name}!
Yes | 
```

The first `|` separates the original text from the translation. Lines without a translation stay in the original language, so a file can be translated gradually. Escape sequences: `\n` for a newline, `\|` for a literal pipe, `\\` for a backslash. Placeholders like `{name}` and rich text tags like `[b]` are kept as is.

Built-in translations are edited from the Translations panel in the editor, which writes the same files into the project's `assets/lang/` directory. `tailpad-bundle` also writes `_template.txt` with every line of every scene into `build/assets/lang/`, so fan translators can copy it, rename it to their language code and translate without touching the scenes or rebuilding the game.

The built game loads `assets/lang/<code>.txt` based on `?lang=<code>`, then `localStorage`, then the browser language. A missing file means the original text is used. The build writes the available language codes to `assets/lang/index.json`; when that list is not empty, the in-game menu offers a language switcher plus the original text. The same menu has a music volume slider, and both choices are remembered in `localStorage`.

## Technologies Used

- **TypeScript**: Language for type-safe development
- **Yjs**: Real-time collaboration and state synchronization
- **ESBuild**: Fast bundling and building
- **Sass**: CSS preprocessing
- **Gloves Link**: WebSocket communication
- **Custom UI Components**: Flanker UI components

## Panel System

The UI is built around a flexible panel system that allows users to:

- Drag panels to reposition them
- Resize panels to fit their workflow
- Collapse panels when not needed
- Customize panel positions and sizes

Each panel has:
- A header with title and controls
- Resizable content area
- Configurable minimum dimensions
- Customizable initial position and size

## Game Engine Capabilities

The game engine supports creating interactive stories with:

- Text dialogs that advance the story
- Background image changes
- Timed delays between actions
- Configurable pause and reset controls
- Scene indexing and navigation

## Contributing

Contributing are welcome!

## License

MIT License - see the [LICENSE](./LICENSE) file for details.
