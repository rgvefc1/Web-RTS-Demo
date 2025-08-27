// server.js
const express = require('express');
const http = require('http');
const path = require('path');
const { WebSocketServer } = require('ws');

const app = express();

// (선택) 요청 로그
app.use((req, res, next) => { console.log('[REQ]', req.method, req.url); next(); });

// 정적 서빙
app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

// { room: string, peers: Set<WebSocket> }
const rooms = new Map();

wss.on('connection', (ws) => {
  let joinedRoom = null;

  ws.on('message', (raw) => {
    let msg = {};
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    if (msg.type === 'join' && msg.room) {
      joinedRoom = msg.room;
      if (!rooms.has(joinedRoom)) rooms.set(joinedRoom, new Set());
      rooms.get(joinedRoom).add(ws);

      // 방 인원수 브로드캐스트
      broadcast(joinedRoom, { type: 'peers', count: rooms.get(joinedRoom).size });

      // 2명 이상 모이면 연결 준비 신호
      if (rooms.get(joinedRoom).size >= 2) broadcast(joinedRoom, { type: 'ready' });
      return;
    }

    // 시그널링 릴레이
    if (joinedRoom && ['offer','answer','candidate'].includes(msg.type)) {
      broadcast(joinedRoom, msg, ws); // 보낸 사람 제외
    }
  });

  ws.on('close', () => {
    if (joinedRoom && rooms.has(joinedRoom)) {
      rooms.get(joinedRoom).delete(ws);
      if (rooms.get(joinedRoom).size === 0) {
        rooms.delete(joinedRoom);
      } else {
        broadcast(joinedRoom, { type: 'peers', count: rooms.get(joinedRoom).size });
        broadcast(joinedRoom, { type: 'bye' });
      }
    }
  });
});

function broadcast(room, data, exclude) {
  const peers = rooms.get(room);
  if (!peers) return;
  const payload = JSON.stringify(data);
  for (const client of peers) {
    if (client !== exclude && client.readyState === 1) client.send(payload);
  }
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log('HTTP server running on http://0.0.0.0:' + PORT);
});
