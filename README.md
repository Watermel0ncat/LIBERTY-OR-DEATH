# Liberty or Death - Multiplayer PvP & Campaign

A Revolutionary War FPS with local multiplayer support and a singleplayer campaign. Fight as Patriots against other players or AI in musket combat.

## Prerequisites

1. **Install Node.js** (version 18+ recommended)
   - Download from: https://nodejs.org/
   - Or use a version manager like nvm (Windows: nvm-windows)

## Running the Multiplayer Server

```bash
# Navigate to the game directory
cd "C:\Users\opwil\Downloads\LIBERTY OR DEATH"

# Install dependencies (first time only)
npm install

# Start the server
npm start
```

Or double-click `start-server.bat` on Windows.

The server will run on `http://0.0.0.0:3000` - accessible from any device on your network.

## Playing Multiplayer

1. Start the server (see above)
2. Open `http://localhost:3000/revolution.html` in a browser
3. Click "Host Multiplayer" to create a room, or "Join Multiplayer" to join an existing room
4. Share the Room ID and your LAN IP (e.g., `http://192.168.1.xxx:3000/revolution.html`) with friends to play together

## Game Modes

### Multiplayer
- **Deathmatch** - Free-for-all, first to 50 kills wins (or most kills after 10 minutes)
- **Team Deathmatch** - Coming soon

### Singleplayer Campaign
- **Campaign (1 vs 100)** - You + 10 AI allies vs 100 British regulars across 10 waves
- Full A* pathfinding for all AI units
- Dynamic wave spawning with increasing difficulty
- Allies reinforce each wave (up to 10)
- Tactical map with stone walls, fences, and cover

### Offline Practice
- Sandbox mode with no enemies
- Practice movement, aiming, and weapon switching

## Controls

- **WASD** - Move
- **Shift** - Sprint
- **Mouse** - Aim
- **Left Click** - Fire
- **Right Click** - Aim Down Sights (reduces spread, zooms)
- **R** - Reload
- **1-4** - Switch Weapons
- **Tab** - Hold for Scoreboard (multiplayer)
- **Enter** - Open Chat (multiplayer)
- **Esc** - Pause / Close menus

## Weapons

1. **Brown Bess** (Musket) - Standard issue, balanced (70 dmg, 12 ammo, 2.4s reload)
2. **Long Rifle** - High damage, long range, slow reload (90 dmg, 8 ammo, 4s reload)
3. **Ferguson** - Breech-loading, faster reload (60 dmg, 10 ammo, 2s reload)
4. **Flintlock Pistol** - Close range, fast handling (40 dmg, 16 ammo, 2.2s reload)

## Campaign Details

- **10 Waves** of increasing difficulty
- **100 Total Enemies** to defeat
- **Up to 10 Allies** fighting alongside you
- **Full Pathfinding** - AI uses A* navigation around obstacles
- **Smart AI** - Enemies flank, strafe, and engage at range
- **Allies** - Automatically target enemies and follow you

## Map Improvements

- Expanded 360x360 unit battlefield
- Perimeter stone walls with gate openings
- Interior ruins and stone walls for cover
- Wooden fence lines with gates
- 190+ trees for concealment
- Tactical chokepoints and flanking routes

## Network Architecture

- Authoritative server for player positions, health, and combat resolution
- Client-side prediction for smooth movement
- 20Hz position updates via WebSocket
- Server-side hit validation
- Room-based sessions with auto-cleanup
- Match logging to `server.log`

## Running as a Persistent Server

### Windows Service (NSSM)
```bash
# Install NSSM (Non-Sucking Service Manager)
# Run as Administrator:
nssm install "LibertyOrDeath" "C:\Program Files\nodejs\node.exe" "C:\Users\opwil\Downloads\LIBERTY OR DEATH\server.js"
nssm set "LibertyOrDeath" AppDirectory "C:\Users\opwil\Downloads\LIBERTY OR DEATH"
nssm set "LibertyOrDeath" Description "Liberty or Death Multiplayer Server"
nssm start "LibertyOrDeath"
```

### PM2 (Cross-platform)
```bash
npm install -g pm2
pm2 start server.js --name "liberty-or-death"
pm2 startup
pm2 save
```

### Docker
```dockerfile
FROM node:18-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY . .
EXPOSE 3000
CMD ["node", "server.js"]
```

## Troubleshooting

- **Can't connect**: Make sure the server is running and port 3000 is not blocked by firewall
- **Firewall**: Allow Node.js through Windows Firewall (inbound/outbound on port 3000)
- **Multiple players**: Each player opens the game in their browser - works on LAN
- **HTTPS**: For secure contexts (required for some browsers), use a reverse proxy (nginx/Caddy) with SSL
- **Find your LAN IP**: Run `ipconfig` (Windows) or `ifconfig` (Linux/Mac) and share `http://YOUR_IP:3000/revolution.html`

## Files

- `revolution.html` - Main game client (campaign + multiplayer)
- `server.js` - Multiplayer server (Express + WebSocket)
- `package.json` - Dependencies
- `start-server.bat` - Windows launcher
- `server.log` - Server logs (auto-generated)