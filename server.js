
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const HOST_PASSWORD = process.env.HOST_PASSWORD;
const MAX_PLAYERS = 100;

app.use(express.static(path.join(__dirname, "public")));

let players = [];
let race = {
  active: false,
  winner: null,
  startedAt: null,
  duration: 45
};

let raceTimer = null;

function sendState() {
  io.emit("state", {
    players: players.map(p => ({
      id: p.id,
      name: p.name,
      progress: Math.round(p.progress)
    })),
    race: { ...race }
  });
}

function isHost(socket) {
 return socket.handshake.auth?.hostPassword === HOST_PASSWORD;
}

function finishRace() {
  if (!race.active) return;

  race.active = false;

  const winner = [...players].sort(
    (a, b) => b.progress - a.progress
  )[0];

  race.winner = winner ? winner.name : null;

  if (raceTimer) {
    clearTimeout(raceTimer);
    raceTimer = null;
  }

  sendState();
}
io.use((socket, next) => {
  const password = socket.handshake.auth?.hostPassword;

  if (password && password !== HOST_PASSWORD) {
    return next(new Error("Құпиясөз қате!"));
  }

  next();
});
io.on("connection", socket => {
  console.log("Қосылды:", socket.id);

  sendState();

  socket.on("join", name => {
    if (race.active) {
      socket.emit("joinError", "Жарыс басталып кетті!");
      return;
    }

    if (players.some(p => p.id === socket.id)) {
      return;
    }

    const cleanName = String(name || "").trim().slice(0, 18);

    if (!cleanName) {
      socket.emit("joinError", "Атыңызды енгізіңіз!");
      return;
    }

    if (players.length >= MAX_PLAYERS) {
      socket.emit("joinError", "Ойыншылар саны толды!");
      return;
    }

    const player = {
      id: socket.id,
      name: cleanName,
      progress: 0
    };

    players.push(player);

    socket.emit("joined", player);
    sendState();

    console.log("Ойыншы қосылды:", cleanName);
  });

  socket.on("voice", level => {
    if (!race.active) return;

    const player = players.find(p => p.id === socket.id);
    if (!player) return;

    const power = Math.max(0, Math.min(1, Number(level) || 0));

    if (power > 0.08) {
      player.progress = Math.min(
        100,
        player.progress + power * 2
      );

      if (player.progress >= 100) {
        finishRace();
      } else {
        sendState();
      }
    }
  });

  socket.on("hostStart", duration => {
    if (!isHost(socket)) return;
    if (race.active || players.length === 0) return;

    const seconds = Number(duration);

    race = {
      active: true,
      winner: null,
      startedAt: Date.now(),
      duration: [30, 45, 60, 90].includes(seconds)
        ? seconds
        : 45
    };

    players.forEach(p => {
      p.progress = 0;
    });

    sendState();

    raceTimer = setTimeout(
      finishRace,
      race.duration * 1000
    );

    console.log("Жарыс басталды:", race.duration, "секунд");
  });

  socket.on("hostReset", () => {
    if (!isHost(socket)) return;

    if (raceTimer) {
      clearTimeout(raceTimer);
      raceTimer = null;
    }

    race = {
      active: false,
      winner: null,
      startedAt: null,
      duration: 45
    };

    players.forEach(p => {
      p.progress = 0;
    });

    sendState();

    console.log("Жаңа ойын бастауға дайын");
  });

  socket.on("disconnect", () => {
    players = players.filter(p => p.id !== socket.id);
    sendState();

    console.log("Ажыратылды:", socket.id);
  });
});

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("Aiqai Race сервері іске қосылды:", PORT);
});
