# B-Roll Manager

A local-first b-roll library manager for YouTube creators, with a visual web app for categorizing, describing, and tagging footage in-place, plus a **Stdio MCP Server** so Antigravity can query your b-roll library directly from any video project.

## Features

- **In-Place Indexing**: Point at local folders, external drives, or network Samba (SMB/CIFS) shares—files stay right where they are. Disconnected drives/shares keep all metadata and show an offline badge until reconnected.
- **Docker Compose Ready**: Run as a single containerized stack with `ffmpeg`/`ffprobe` bundled, local SQLite/thumbnail/proxy storage, and native CIFS/SMB share mounting.
- **Fast Search & Filtering**: SQLite + FTS5 full-text search across titles, descriptions, tags, categories, shot types, moods, and filenames, plus filters for orientation (`16:9` / `9:16`), duration, rating, and untagged clips.
- **Visual Web App**: Thumbnail grid, hover-to-preview playback, HTTP Range video scrubbing, server directory browser (for Docker/NAS mounts), keyboard navigation (`←` / `→` / `⌘S`), bulk tagging, and one-click "Reveal in Finder" (on macOS).
- **Optional AI Auto-Describe**: Extract 4 keyframes with `ffmpeg` and let Gemini (`gemini-3.8-flash`, configurable via `GEMINI_MODEL`) draft a title, visual description, tags, shot type, and mood. Works 100% offline/manually without an API key.
- **Antigravity MCP Server**: Query your b-roll library from any Antigravity conversation—even when the web app isn't running.

## Running with Docker Compose

### Option 1: Local Folder Filestore

```bash
cp .env.example .env
# Edit .env and set MEDIA_LOCAL_PATH=/path/to/your/broll (and optional GEMINI_API_KEY)

docker compose up -d --build
```

Open `http://localhost:3847`. Your footage is mounted read-only at `/media` and automatically registered as a watched folder (`AUTO_WATCH_PATHS=/media`). You can also browse and add subfolders inside `/media` via **Add Folder → Browse...**.

### Option 2: Network Samba (SMB/CIFS) Share Filestore

`docker-compose.smb.yml` mounts a network Samba share directly into `/media` using Docker's native CIFS volume driver while keeping the SQLite database, thumbnails, and playback proxies on fast local storage (`./data`).

1. Copy `.env.example` to `.env` and fill in your Samba settings:
   ```dotenv
   COMPOSE_FILE=docker-compose.yml:docker-compose.smb.yml
   SMB_HOST=192.168.1.50
   SMB_SHARE=broll
   SMB_USER=your-nas-user
   SMB_PASS=your-nas-password
   SMB_VERSION=3.0

   # Optional: show/copy your Mac or SMB path instead of /media/...
   # HOST_PATH_PREFIX=/Volumes/broll
   ```
   > On Linux hosts, make sure `cifs-utils` is installed (`sudo apt install cifs-utils`).
2. Start the stack:
   ```bash
   docker compose up -d --build
   ```
   (Or without `COMPOSE_FILE` in `.env`, run `docker compose -f docker-compose.yml -f docker-compose.smb.yml up -d --build`.)

If you change SMB credentials or share settings later, recreate the volume so Docker remounts with the updated options:
```bash
docker compose down -v && docker compose up -d
```
*(Your database and thumbnails in `./data` are bind-mounted and remain untouched.)*

## Local Development (Without Docker)

```bash
# Install dependencies (root + web)
bun install
bun install --cwd web

# Development (API on :3847 + Vite UI on :5173)
bun run dev

# Or build and run on a single port (http://localhost:3847)
bun run build
bun run start
```

### Optional: Enable AI Auto-Describe
Copy `.env.example` to `.env` and set your Gemini API key:
```bash
cp .env.example .env
# Edit .env and add GEMINI_API_KEY=...
```

## Connecting to Antigravity (MCP)

Add this entry to `~/.gemini/config/mcp_config.json` so Antigravity can search your b-roll from any project.

**Connecting to a Docker / Portainer deployment (Streamable HTTP):**
```json
{
  "mcpServers": {
    "broll-manager": {
      "serverUrl": "http://<your-server-ip>:3847/mcp"
    }
  }
}
```

**Or running locally via stdio:**
```json
{
  "mcpServers": {
    "broll-manager": {
      "command": "/opt/homebrew/bin/bun",
      "args": ["run", "/path/to/broll-manager/src/mcp/server.ts"]
    }
  }
}
```

**Or running MCP directly inside the Docker container:**
```json
{
  "mcpServers": {
    "broll-manager": {
      "command": "docker",
      "args": ["exec", "-i", "broll-manager", "bun", "run", "src/mcp/server.ts"]
    }
  }
}
```

### Available MCP Tools
- `search_broll` — Search clips by natural language query, category, tags, shot type, mood, orientation, and duration.
- `find_broll_for_script` — Pass an array of YouTube script scenes/beats and get ranked b-roll matches per scene (plus a list of scenes that still need to be filmed).
- `get_broll_clip` — Get full details and absolute file path for a specific clip.
- `list_broll_taxonomy` — Inspect available categories, tags, shot types, watched folders, and library stats.
- `update_broll_metadata` — Let Antigravity help tag, categorize, or describe clips.

## Testing

```bash
bun test
bunx tsc --noEmit
bun run build
```
