const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true } });
app.use(express.static(path.join(__dirname, "public")));

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 100;
let players = new Map();
let race = { active: false, endsAt: 0, duration: 45, winner: null };

function snapshot() {
  return {
    players: [...players.values()].map(p => ({
      id: p.id, name: p.name, progress: Math.min(100, Math.round(p.progress)),
      finishedAt: p.finishedAt
    })),
    race
  };
}
function broadcast() { io.emit("state", snapshot()); }

io.on("connection", socket => {
  socket.emit("state", snapshot());

  socket.on("join", rawName => {
    const name = String(rawName || "").trim().slice(0, 18);
    if (!name) return socket.emit("joinError", "Атыңызды жазыңыз.");
    if (players.size >= MAX_PLAYERS) return socket.emit("joinError", "Ойыншылар саны 100-ге жетті.");
    if (race.active) return socket.emit("joinError", "Жарыс басталып кетті. Келесі ойынға қосылыңыз.");
    if ([...players.values()].some(p => p.name.toLowerCase() === name.toLowerCase()))
      return socket.emit("joinError", "Бұл ат бұрын тіркелген. Атыңызға сан қосыңыз.");
    players.set(socket.id, { id: socket.id, name, progress: 0, finishedAt: null });
    socket.emit("joined", { id: socket.id, name });
    broadcast();
  });

  socket.on("voice", level => {
    const p = players.get(socket.id);
    if (!p || !race.active || p.finishedAt) return;
    const n = Math.max(0, Math.min(1, Number(level) || 0));
    // Mic level is normalized on the phone; only meaningful sound advances the car.
    if (n > 0.08) {
      p.progress = Math.min(100, p.progress + Math.min(2.2, n * 2.8));
      if (p.progress >= 100) {
        p.progress = 100;
        p.finishedAt = Date.now();
        if (!race.winner) race.winner = p.name;
      }
      broadcast();
    }
  });

  socket.on("disconnect", () => {
    players.delete(socket.id);
    broadcast();
  });
});

app.get("/health", (_, res) => res.json({ ok: true }));
app.get("*", (_, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

setInterval(() => {
  if (race.active && Date.now() >= race.endsAt) {
    race.active = false;
    broadcast();
  }
}, 500);

const hostKey = process.env.HOST_KEY || "266race";
io.use((socket, next) => {
  if (socket.handshake.auth && socket.handshake.auth.hostKey === hostKey) socket.data.isHost = true;
  next();
});
io.on("connection", socket => {
  socket.on("hostStart", duration => {
    if (!socket.data.isHost || race.active || players.size === 0) return;
    race.duration = Math.max(20, Math.min(90, Number(duration) || 45));
    race.winner = null;
    for (const p of players.values()) { p.progress = 0; p.finishedAt = null; }
    race.active = true;
    race.endsAt = Date.now() + race.duration * 1000;
    broadcast();
  });
  socket.on("hostReset", () => {
    if (!socket.data.isHost) return;
    race.active = false; race.winner = null;
    players.clear();
    broadcast();
  });
});

server.listen(PORT, () => console.log(`Aiqai Race listening on ${PORT}`));
