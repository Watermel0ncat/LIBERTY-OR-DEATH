const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(express.static(path.join(__dirname)));

const PORT = process.env.PORT || 3000;
const LOG_FILE = path.join(__dirname, 'server.log');

const rooms = new Map();
const players = new Map();
const matchHistory = [];

const WEAPONS = {
  musket: { damage: 70, headDamage: 200, reloadTime: 2400, ammo: 12, range: 100, spread: 0.035 },
  rifle: { damage: 90, headDamage: 250, reloadTime: 4000, ammo: 8, range: 200, spread: 0.008 },
  ferguson: { damage: 60, headDamage: 180, reloadTime: 2000, ammo: 10, range: 150, spread: 0.018 },
  pistol: { damage: 40, headDamage: 120, reloadTime: 2200, ammo: 16, range: 40, spread: 0.05 }
};

const SPAWN_POINTS = [
  { x: -40, y: 1.7, z: 60 }, { x: 40, y: 1.7, z: 60 },
  { x: -30, y: 1.7, z: 40 }, { x: 30, y: 1.7, z: 40 },
  { x: -20, y: 1.7, z: 20 }, { x: 20, y: 1.7, z: 20 },
  { x: -10, y: 1.7, z: 0 }, { x: 10, y: 1.7, z: 0 },
  { x: -50, y: 1.7, z: 80 }, { x: 50, y: 1.7, z: 80 },
  { x: 0, y: 1.7, z: 80 }, { x: 0, y: 1.7, z: 100 }
];

function log(message, level = 'INFO') {
  const timestamp = new Date().toISOString();
  const line = `[${timestamp}] [${level}] ${message}`;
  console.log(line);
  try {
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch (e) {}
}

function generateId() {
  return Math.random().toString(36).substr(2, 9);
}

function getRandomSpawn() {
  const spawn = SPAWN_POINTS[Math.floor(Math.random() * SPAWN_POINTS.length)];
  return { ...spawn, x: spawn.x + (Math.random() - 0.5) * 5, z: spawn.z + (Math.random() - 0.5) * 5 };
}

function createRoom(roomId, options = {}) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      id: roomId,
      players: new Map(),
      state: 'playing',
      createdAt: Date.now(),
      maxPlayers: options.maxPlayers || 16,
      mode: options.mode || 'deathmatch',
      scoreLimit: options.scoreLimit || 50,
      timeLimit: options.timeLimit || 600,
      matchStartTime: Date.now(),
      kills: new Map()
    });
    log(`Room created: ${roomId} (${options.mode})`);
  }
  return rooms.get(roomId);
}

function getOrCreateRoom(roomId) {
  return createRoom(roomId);
}

function broadcast(roomId, message, excludeWs = null) {
  const room = rooms.get(roomId);
  if (!room) return;
  
  const data = JSON.stringify(message);
  room.players.forEach((player, ws) => {
    if (ws !== excludeWs && ws.readyState === WebSocket.OPEN) {
      ws.send(data);
    }
  });
}

function broadcastToRoom(roomId, message) {
  const room = rooms.get(roomId);
  if (!room) return;
  
  const data = JSON.stringify(message);
  room.players.forEach((player, ws) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(data);
    }
  });
}

function checkMatchEnd(room) {
  if (room.mode !== 'deathmatch') return;
  
  let winner = null;
  room.players.forEach((player) => {
    const kills = room.kills.get(player.id) || 0;
    if (kills >= room.scoreLimit) {
      winner = player;
    }
  });
  
  const elapsed = (Date.now() - room.matchStartTime) / 1000;
  if (elapsed >= room.timeLimit) {
    let maxKills = 0;
    room.players.forEach((player) => {
      const kills = room.kills.get(player.id) || 0;
      if (kills > maxKills) {
        maxKills = kills;
        winner = player;
      }
    });
  }
  
  if (winner) {
    endMatch(room, winner);
  }
}

function endMatch(room, winner) {
  const results = [];
  room.players.forEach((player) => {
    results.push({
      name: player.name,
      kills: room.kills.get(player.id) || 0,
      deaths: player.deaths || 0,
      score: (room.kills.get(player.id) || 0) * 100
    });
  });
  
  results.sort((a, b) => b.score - a.score);
  
  matchHistory.push({
    roomId: room.id,
    mode: room.mode,
    winner: winner.name,
    timestamp: Date.now(),
    duration: Date.now() - room.matchStartTime,
    results
  });
  
  if (matchHistory.length > 100) matchHistory.shift();
  
  broadcastToRoom(room.id, {
    type: 'match_end',
    winner: winner.name,
    results
  });
  
  log(`Match ended in ${room.id}: ${winner.name} wins`);
  
  setTimeout(() => {
    room.players.forEach((player, ws) => {
      if (ws.readyState === WebSocket.OPEN) {
        respawnPlayer(room, player, ws);
      }
    });
    room.matchStartTime = Date.now();
    room.kills.clear();
    broadcastToRoom(room.id, { type: 'match_restart' });
  }, 10000);
}

function respawnPlayer(room, player, ws) {
  const spawn = getRandomSpawn();
  player.health = 100;
  player.alive = true;
  player.position = spawn;
  player.loaded = true;
  player.deaths = (player.deaths || 0) + 1;
  
  ws.send(JSON.stringify({
    type: 'respawn',
    position: spawn,
    health: 100
  }));
  
  broadcast(room.id, {
    type: 'player_respawned',
    playerId: player.id,
    position: spawn
  }, ws);
}

wss.on('connection', (ws, req) => {
  const playerId = generateId();
  let currentRoom = null;
  let playerData = {
    id: playerId,
    ws: ws,
    name: `Player${playerId.substr(0, 4)}`,
    position: getRandomSpawn(),
    rotation: { yaw: 0, pitch: 0 },
    health: 100,
    weapon: 'musket',
    ammo: 12,
    loaded: true,
    score: 0,
    kills: 0,
    deaths: 0,
    alive: true,
    lastUpdate: Date.now()
  };
  
  players.set(ws, playerData);
  log(`Player connected: ${playerId} from ${req.socket.remoteAddress}`);
  
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  
  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data);
      handleMessage(ws, msg);
    } catch (e) {
      log(`Invalid message from ${playerId}: ${e.message}`, 'WARN');
    }
  });
  
  ws.on('close', () => handleDisconnect(ws));
  ws.on('error', (err) => log(`WebSocket error for ${playerId}: ${err.message}`, 'ERROR'));
  
  function handleMessage(ws, msg) {
    const player = players.get(ws);
    if (!player) return;
    player.lastUpdate = Date.now();
    
    switch (msg.type) {
      case 'join': handleJoin(ws, msg); break;
      case 'leave': handleLeave(ws); break;
      case 'update': handleUpdate(ws, msg); break;
      case 'shoot': handleShoot(ws, msg); break;
      case 'hit': handleHit(ws, msg); break;
      case 'reload': handleReload(ws); break;
      case 'switch_weapon': handleSwitchWeapon(ws, msg); break;
      case 'chat': handleChat(ws, msg); break;
      case 'get_rooms': handleGetRooms(ws); break;
      case 'create_room': handleCreateRoom(ws, msg); break;
      case 'get_stats': handleGetStats(ws); break;
      case 'respawn_request': handleRespawnRequest(ws); break;
    }
  }
  
  function handleJoin(ws, msg) {
    const roomId = msg.roomId || 'default';
    const room = getOrCreateRoom(roomId);
    currentRoom = roomId;
    
    if (room.players.size >= room.maxPlayers) {
      ws.send(JSON.stringify({ type: 'error', message: 'Room is full' }));
      return;
    }
    
    const player = players.get(ws);
    player.name = (msg.name || player.name).substring(0, 20);
    player.position = getRandomSpawn();
    player.weapon = msg.weapon || 'musket';
    const w = WEAPONS[player.weapon] || WEAPONS.musket;
    player.ammo = w.ammo;
    player.loaded = true;
    player.health = 100;
    player.alive = true;
    player.kills = 0;
    player.deaths = 0;
    
    room.players.set(ws, player);
    room.kills.set(player.id, 0);
    
    const playersList = [];
    room.players.forEach((p, pws) => {
      playersList.push({
        id: p.id,
        name: p.name,
        position: p.position,
        rotation: p.rotation,
        health: p.health,
        weapon: p.weapon,
        kills: room.kills.get(p.id) || 0,
        deaths: p.deaths || 0,
        alive: p.alive,
        isSelf: pws === ws
      });
    });
    
    ws.send(JSON.stringify({
      type: 'joined',
      roomId: roomId,
      playerId: player.id,
      players: playersList,
      mode: room.mode,
      scoreLimit: room.scoreLimit,
      timeLimit: room.timeLimit,
      matchTime: Math.floor((Date.now() - room.matchStartTime) / 1000)
    }));
    
    broadcast(roomId, {
      type: 'player_joined',
      player: {
        id: player.id,
        name: player.name,
        position: player.position,
        rotation: player.rotation,
        health: player.health,
        weapon: player.weapon,
        kills: 0,
        deaths: 0,
        alive: true
      }
    }, ws);
    
    log(`${player.name} joined room ${roomId} (${room.players.size}/${room.maxPlayers})`);
  }
  
  function handleLeave(ws) {
    if (currentRoom) {
      const room = rooms.get(currentRoom);
      if (room) {
        const player = players.get(ws);
        if (player) {
          broadcast(currentRoom, { type: 'player_left', playerId: player.id });
          room.players.delete(ws);
          room.kills.delete(player.id);
          
          if (room.players.size === 0) {
            rooms.delete(currentRoom);
            log(`Room ${currentRoom} deleted (empty)`);
          }
        }
      }
      currentRoom = null;
    }
  }
  
  function handleUpdate(ws, msg) {
    if (!currentRoom) return;
    const player = players.get(ws);
    if (!player || !player.alive) return;
    
    player.position = msg.position;
    player.rotation = msg.rotation;
    player.health = msg.health;
    player.ammo = msg.ammo;
    player.loaded = msg.loaded;
    player.weapon = msg.weapon;
    
    broadcast(currentRoom, {
      type: 'player_update',
      playerId: player.id,
      position: player.position,
      rotation: player.rotation,
      health: player.health,
      ammo: player.ammo,
      loaded: player.loaded,
      weapon: player.weapon
    }, ws);
  }
  
  function handleShoot(ws, msg) {
    if (!currentRoom) return;
    const player = players.get(ws);
    if (!player || !player.alive || !player.loaded) return;
    if (player.ammo <= 0) return;
    
    player.loaded = false;
    player.ammo--;
    
    broadcast(currentRoom, {
      type: 'player_shoot',
      playerId: player.id,
      position: msg.position,
      direction: msg.direction,
      weapon: player.weapon,
      muzzlePos: msg.muzzlePos
    }, ws);
  }
  
  function handleHit(ws, msg) {
    if (!currentRoom) return;
    const player = players.get(ws);
    if (!player) return;
    
    const room = rooms.get(currentRoom);
    if (!room) return;
    
    room.players.forEach((p, pws) => {
      if (p.id === msg.targetId && p.alive) {
        const weapon = WEAPONS[player.weapon] || WEAPONS.musket;
        const damage = msg.headshot ? weapon.headDamage : weapon.damage;
        
        p.health = Math.max(0, p.health - damage);
        
        broadcast(currentRoom, {
          type: 'player_hit',
          targetId: p.id,
          health: p.health,
          damage: damage,
          headshot: msg.headshot,
          killerName: player.name,
          victimName: p.name,
          weapon: player.weapon
        });
        
        if (p.health <= 0) {
          p.alive = false;
          const killerKills = (room.kills.get(player.id) || 0) + 1;
          room.kills.set(player.id, killerKills);
          p.deaths = (p.deaths || 0) + 1;
          
          broadcast(currentRoom, {
            type: 'player_died',
            victimId: p.id,
            killerId: player.id,
            headshot: msg.headshot,
            killerKills: killerKills,
            killerName: player.name,
            victimName: p.name,
            weapon: player.weapon
          });
          
          log(`${player.name} killed ${p.name} (${msg.headshot ? 'HEADSHOT' : 'BODY'})`);
          
          checkMatchEnd(room);
          
          setTimeout(() => {
            if (room.players.has(pws)) {
              respawnPlayer(room, p, pws);
            }
          }, 3000);
        }
      }
    });
  }
  
  function handleReload(ws) {
    if (!currentRoom) return;
    const player = players.get(ws);
    if (!player || player.loaded || player.ammo <= 0) return;
    
    const weapon = WEAPONS[player.weapon] || WEAPONS.musket;
    player.ammo--;
    
    setTimeout(() => {
      if (players.has(ws)) {
        const p = players.get(ws);
        p.loaded = true;
        broadcast(currentRoom, { type: 'player_reloaded', playerId: p.id });
      }
    }, weapon.reloadTime);
  }
  
  function handleSwitchWeapon(ws, msg) {
    if (!currentRoom) return;
    const player = players.get(ws);
    if (!player) return;
    if (!WEAPONS[msg.weapon]) return;
    
    player.weapon = msg.weapon;
    const weapon = WEAPONS[player.weapon];
    player.ammo = weapon.ammo;
    player.loaded = true;
    
    broadcast(currentRoom, {
      type: 'player_switch_weapon',
      playerId: player.id,
      weapon: msg.weapon,
      ammo: weapon.ammo
    }, ws);
  }
  
  function handleChat(ws, msg) {
    if (!currentRoom) return;
    const player = players.get(ws);
    if (!player) return;
    if (!msg.message || msg.message.length > 200) return;
    
    broadcast(currentRoom, {
      type: 'chat',
      playerId: player.id,
      playerName: player.name,
      message: msg.message
    });
  }
  
  function handleGetRooms(ws) {
    const roomList = [];
    rooms.forEach((room, id) => {
      roomList.push({
        id: id,
        playerCount: room.players.size,
        maxPlayers: room.maxPlayers,
        mode: room.mode,
        scoreLimit: room.scoreLimit,
        timeLimit: room.timeLimit,
        matchTime: Math.floor((Date.now() - room.matchStartTime) / 1000)
      });
    });
    
    ws.send(JSON.stringify({ type: 'rooms_list', rooms: roomList }));
  }
  
  function handleCreateRoom(ws, msg) {
    const roomId = msg.roomId || generateId();
    const room = createRoom(roomId, {
      maxPlayers: msg.maxPlayers || 16,
      mode: msg.mode || 'deathmatch',
      scoreLimit: msg.scoreLimit || 50,
      timeLimit: msg.timeLimit || 600
    });
    handleJoin(ws, { ...msg, roomId });
  }
  
  function handleGetStats(ws) {
    const player = players.get(ws);
    if (!player || !currentRoom) return;
    
    const room = rooms.get(currentRoom);
    if (!room) return;
    
    const stats = {
      kills: room.kills.get(player.id) || 0,
      deaths: player.deaths || 0,
      kd: player.deaths ? (room.kills.get(player.id) || 0) / player.deaths : (room.kills.get(player.id) || 0),
      score: (room.kills.get(player.id) || 0) * 100
    };
    
    ws.send(JSON.stringify({ type: 'stats', stats }));
  }
  
  function handleRespawnRequest(ws) {
    const player = players.get(ws);
    if (!player || !currentRoom) return;
    
    const room = rooms.get(currentRoom);
    if (!room) return;
    
    if (player.alive) return;
    
    const spawn = getRandomSpawn();
    player.health = 100;
    player.alive = true;
    player.position = spawn;
    player.loaded = true;
    const w = WEAPONS[player.weapon] || WEAPONS.musket;
    player.ammo = w.ammo;
    
    ws.send(JSON.stringify({
      type: 'respawn',
      position: spawn,
      health: 100
    }));
    
    broadcast(currentRoom, {
      type: 'player_respawned',
      playerId: player.id,
      position: spawn
    }, ws);
    
    log(`${player.name} respawned`);
  }
  
  function handleDisconnect(ws) {
    const player = players.get(ws);
    if (player) {
      log(`Player disconnected: ${player.name} (${player.id})`);
    }
    handleLeave(ws);
    players.delete(ws);
  }
});

server.listen(PORT, '0.0.0.0', () => {
  log(`Server running on http://0.0.0.0:${PORT}`);
  log(`WebSocket server ready for connections`);
  log(`Local access: http://localhost:${PORT}`);
  log(`LAN access: http://<your-ip>:${PORT}`);
});

const pingInterval = setInterval(() => {
  wss.clients.forEach(ws => {
    if (ws.isAlive === false) {
      log(`Terminating dead connection`);
      return ws.terminate();
    }
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);

wss.on('close', () => clearInterval(pingInterval));

process.on('SIGINT', () => {
  log('Server shutting down...');
  wss.clients.forEach(ws => ws.close());
  server.close(() => {
    log('Server closed');
    process.exit(0);
  });
});

process.on('uncaughtException', (err) => {
  log(`Uncaught exception: ${err.stack}`, 'ERROR');
});

process.on('unhandledRejection', (reason) => {
  log(`Unhandled rejection: ${reason}`, 'ERROR');
});