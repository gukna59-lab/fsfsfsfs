import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { createServer as createHttpServer } from "http";
import { Server } from "socket.io";
import { UserAccount, Room, Player, ChatMessage, Report, Role } from "./src/types";

// In-memory data
const users = new Map<string, UserAccount>();
const rooms = new Map<string, Room>();
const globalChat: ChatMessage[] = [];
const reports: Report[] = [];

// Seed an admin user for testing
users.set("admin", {
  id: "admin",
  name: "Главный Администратор",
  avatarUrl: "https://ui-avatars.com/api/?name=Admin&background=0D8ABC&color=fff",
  coins: 999999,
  vip: true,
  inventory: { borders: [], bubbles: [], roleChances: {} },
  equipped: {},
  friends: [],
  rulesAccepted: true,
  isAdmin: true,
});

function randomId() {
  return Math.random().toString(36).substring(2, 9);
}

function getOrCreateUser(userId: string, name: string, avatarUrl?: string): UserAccount {
  if (users.has(userId)) {
    const user = users.get(userId)!;
    if (name && name !== user.name) user.name = name;
    if (avatarUrl && avatarUrl !== user.avatarUrl && !user.avatarUrl.startsWith('data:')) {
       user.avatarUrl = avatarUrl;
    }
    return user;
  }
  const isAdmin = userId === "1909652995" || userId === "admin" || (process.env.ADMIN_USER_ID && userId === process.env.ADMIN_USER_ID);
  const newUser: UserAccount = {
    id: userId,
    name: name || `Игрок_${Math.floor(Math.random() * 1000)}`,
    avatarUrl: avatarUrl || `https://ui-avatars.com/api/?name=${name || 'M'}&background=random`,
    coins: isAdmin ? 100000000000 : 1000, // setting 100b for admin
    vip: isAdmin,
    inventory: { borders: [], bubbles: [], roleChances: {} },
    equipped: {},
    friends: [],
    rulesAccepted: true,
    isAdmin,
  };
  users.set(userId, newUser);
  return newUser;
}

async function startServer() {
  const app = express();
  const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;
  
  const httpServer = createHttpServer(app);
  const io = new Server(httpServer, {
    cors: { origin: "*" }
  });

  app.use(express.json());

  // Socket.io Logic
  const roomTimers = new Map<string, NodeJS.Timeout>();

  function stopTimer(roomId: string) {
    if (roomTimers.has(roomId)) {
      clearInterval(roomTimers.get(roomId)!);
      roomTimers.delete(roomId);
    }
  }

  function broadcastRoomUpdate(roomId: string) {
    const room = rooms.get(roomId);
    if (room) {
      io.to(roomId).emit("room_state", room);
      io.emit("lobbies_updated");
    }
  }

  io.on("connection", (socket) => {
    // 1. Authenticate user
    const userId = socket.handshake.auth.userId as string;
    const userName = socket.handshake.auth.userName as string;
    const avatarUrl = socket.handshake.auth.avatarUrl as string;
    
    if (!userId) {
      socket.disconnect();
      return;
    }

    const user = getOrCreateUser(userId, userName, avatarUrl);
    console.log(`User connected: ${user.name} (${user.id})`);

    if (user.bannedUntil && user.bannedUntil > Date.now()) {
      socket.emit("banned", { until: user.bannedUntil });
      socket.disconnect();
      return;
    }

    if (user.vip && user.vipUntil && user.vipUntil < Date.now()) {
        user.vip = false;
        user.vipUntil = undefined;
    }

    socket.join(userId); // Personal room for DMs/events
    socket.emit("user_data", user);
    socket.emit("global_chat_history", globalChat);

    // Reconnection logic
    if (user.currentRoomId && rooms.has(user.currentRoomId)) {
      const room = rooms.get(user.currentRoomId)!;
      const player = room.players.find(p => p.id === userId);
      if (player) {
         player.disconnected = false;
         socket.join(room.id);
         io.to(room.id).emit("room_state", room);
         socket.emit("reconnected_to_room", room.id);
      } else {
         user.currentRoomId = undefined; // Cleanup state
      }
    }

    socket.on("accept_rules", () => {
      user.rulesAccepted = true;
      socket.emit("user_data", user);
    });

    socket.on("update_profile", (data: { name: string, avatarUrl: string }) => {
      user.name = data.name;
      user.avatarUrl = data.avatarUrl;
      socket.emit("user_data", user);
    });

    socket.on("send_global_msg", (text: string) => {
      if (!user.rulesAccepted) return;
      const msg: ChatMessage = {
        id: randomId(),
        senderId: user.id,
        senderName: user.name,
        senderAvatarUrl: user.avatarUrl,
        text,
        bubble: user.equipped.bubble,
        vip: user.vip,
        timestamp: Date.now()
      };
      globalChat.push(msg);
      if (globalChat.length > 100) globalChat.shift();
      io.emit("global_msg", msg);
    });

    // Friend System
    socket.on("add_friend", (targetId: string) => {
       if (targetId !== user.id && !user.friends.includes(targetId)) {
          user.friends.push(targetId);
          socket.emit("user_data", user);
       }
    });

    socket.on("remove_friend", (targetId: string) => {
       user.friends = user.friends.filter(id => id !== targetId);
       socket.emit("user_data", user);
    });

    socket.on("get_friends_info", () => {
       const info = user.friends.map(fid => {
           const fUser = users.get(fid);
           if (!fUser) return null;
           return { id: fUser.id, name: fUser.name, avatarUrl: fUser.avatarUrl, vip: fUser.vip };
       }).filter(Boolean);
       socket.emit("friends_list_info", info);
    });

    socket.on("get_lobbies", () => {
      const allRooms = Array.from(rooms.values()).filter(r => !r.isPrivate);
      // Sort: VIP host first, then standard length
      allRooms.sort((a, b) => {
         if (a.hostVip && !b.hostVip) return -1;
         if (!a.hostVip && b.hostVip) return 1;
         return b.players.length - a.players.length;
      });
      socket.emit("lobbies_list", allRooms);
    });

    socket.on("create_room", (data: { name: string, isPrivate: boolean, password?: string, maxPlayers: number }) => {
      if (user.currentRoomId) {
        return socket.emit("error_msg", "Вы уже находитесь в лобби!");
      }
      
      const room: Room = {
        id: randomId(),
        name: data.name,
        isPrivate: data.isPrivate,
        password: data.password,
        hostId: user.id,
        hostVip: user.vip,
        players: [],
        maxPlayers: data.maxPlayers || 10,
        status: "waiting",
        phase: "LOBBY",
        dayCount: 0,
        messages: []
      };
      rooms.set(room.id, room);
      io.emit("lobbies_updated"); // Notify others
      
      joinRoomLogic(socket, user, room.id, data.password);
    });

    socket.on("join_room", (data: { roomId: string, password?: string }) => {
      joinRoomLogic(socket, user, data.roomId, data.password);
    });

    socket.on("leave_room", () => {
       if (!user.currentRoomId) return;
       const room = rooms.get(user.currentRoomId);
       if (room && (room.status === "waiting" || room.status === "starting")) {
           // Can leave if game hasn't definitively started
           room.players = room.players.filter(p => p.id !== user.id);
           user.currentRoomId = undefined;
           socket.leave(room.id);
           
           if (room.players.length === 0) {
               stopTimer(room.id);
               rooms.delete(room.id);
               io.emit("lobbies_updated");
           } else {
               if (room.hostId === user.id) {
                   room.hostId = room.players[0].id;
                   room.hostVip = room.players[0].vip;
                   room.players[0].isHost = true;
               }
               
               if (room.status === "starting") {
                   room.countdown = 5; // reset
                   if (room.players.length < 4) {
                       room.status = "waiting";
                       stopTimer(room.id);
                   }
               }
               
               io.to(room.id).emit("room_state", room);
               io.to(room.id).emit("room_msg", { id: randomId(), text: `${user.name} покинул лобби`, isSystem: true, timestamp: Date.now() });
               io.emit("lobbies_updated");
           }
           socket.emit("left_room");
           socket.emit("user_data", user);
       } else if (room && room.status === "playing") {
           socket.emit("error_msg", "Вы не можете покинуть начатую игру!");
       }
    });

    socket.on("send_room_msg", (text: string) => {
      if (!user.currentRoomId) return;
      const room = rooms.get(user.currentRoomId);
      if (!room) return;

      const player = room.players.find(p => p.id === user.id);
      if (!player || !player.isAlive) return;

      const msg: ChatMessage = {
        id: randomId(),
        senderId: user.id,
        senderName: user.name,
        senderAvatarUrl: user.avatarUrl,
        text,
        bubble: user.equipped.bubble,
        vip: user.vip,
        timestamp: Date.now()
      };
      room.messages.push(msg);
      io.to(room.id).emit("room_msg", msg);
    });

    socket.on("start_game", () => {
      const room = rooms.get(user.currentRoomId!);
      if (!room || room.hostId !== user.id || room.status !== "waiting") return;
      if (room.players.length < 4) {
          return socket.emit("error_msg", "Минимум 4 игрока для старта!");
      }
      
      room.status = "starting";
      room.countdown = 5;
      io.to(room.id).emit("room_state", room);
      io.emit("lobbies_updated");
      
      stopTimer(room.id);
      roomTimers.set(room.id, setInterval(() => {
          const currentRoom = rooms.get(room.id);
          if (!currentRoom || currentRoom.status !== "starting") {
              stopTimer(room.id);
              return;
          }
          if (currentRoom.countdown && currentRoom.countdown > 0) {
              currentRoom.countdown--;
              io.to(room.id).emit("room_countdown", currentRoom.countdown);
          } else {
              stopTimer(room.id);
              startGameLoop(room.id);
          }
      }, 1000));
    });

    socket.on("night_action", (targetId: string) => {
      if (!user.currentRoomId) return;
      const room = rooms.get(user.currentRoomId);
      if (room && room.phase === "NIGHT" && room.players.find(p=>p.id===user.id)?.isAlive) {
           room.nightActions = room.nightActions || {};
           room.nightActions[user.id] = targetId;
           socket.emit("action_confirmed", targetId);
      }
    });

    socket.on("day_vote", (targetId: string) => {
      if (!user.currentRoomId) return;
      const room = rooms.get(user.currentRoomId);
      if (room && room.phase === "DAY_VOTING" && room.players.find(p=>p.id===user.id)?.isAlive) {
           room.votes = room.votes || {};
           room.votes[user.id] = targetId;
           // io.to(room.id).emit("room_msg", { id: randomId(), text: `${user.name} отдал голос`, isSystem: true, timestamp: Date.now() }); // Can be spammy
           socket.emit("action_confirmed", targetId);
      }
    });

    // SHOP Events
    socket.on("buy_item", (data: { type: "border" | "bubble" | "vip" | "chance", itemId: string, price: number }) => {
       if (user.coins < data.price) return socket.emit("error_msg", "Недостаточно монет!");
       
       user.coins -= data.price;
       if (data.type === "vip") {
           user.vip = true;
           user.vipUntil = Date.now() + 30 * 24 * 60 * 60 * 1000;
       } else if (data.type === "border") {
           user.inventory.borders.push(data.itemId);
       } else if (data.type === "bubble") {
           user.inventory.bubbles.push(data.itemId);
       } else if (data.type === "chance") {
           const role = data.itemId as Role;
           user.inventory.roleChances[role] = (user.inventory.roleChances[role] || 0) + 1;
       }
       socket.emit("user_data", user);
    });

    socket.on("equip_item", (data: { type: "border"| "bubble", itemId: string }) => {
       if (data.type === "border") user.equipped.border = data.itemId;
       if (data.type === "bubble") user.equipped.bubble = data.itemId;
       socket.emit("user_data", user);
    });

    // ADMIN Events
    socket.on("submit_report", (data: { targetId: string, reason: string, details: string, screenshot?: string }) => {
       reports.push({
           id: randomId(),
           reporterId: user.id,
           targetId: data.targetId,
           reason: data.reason,
           details: data.details,
           screenshot: data.screenshot,
           timestamp: Date.now()
       });
       socket.emit("report_success");
    });

    socket.on("admin_get_reports", () => {
       if (user.isAdmin) socket.emit("admin_reports", reports);
    });

    socket.on("admin_ban", (data: { targetId: string, hours: number }) => {
       if (!user.isAdmin) return;
       const target = users.get(data.targetId);
       if (target) {
           target.bannedUntil = Date.now() + data.hours * 3600000;
           io.to(data.targetId).emit("banned", { until: target.bannedUntil });
           // Force disconnect if online
           io.in(data.targetId).disconnectSockets(true);
       }
    });

    socket.on("disconnect", () => {
      console.log(`User disconnected: ${user.name}`);
      if (user.currentRoomId) {
         const room = rooms.get(user.currentRoomId);
         if (room) {
             const player = room.players.find(p => p.id === user.id);
             if (player) {
                 player.disconnected = true;
                 io.to(room.id).emit("room_state", room);
             }
         }
      }
    });
  });

  function joinRoomLogic(socket: any, user: UserAccount, roomId: string, password?: string) {
      if (user.currentRoomId) {
         return socket.emit("error_msg", "Вы уже находитесь в лобби!");
      }
      const room = rooms.get(roomId);
      if (!room) return socket.emit("error_msg", "Комната не найдена");
      if (room.status === "playing" || room.status === "finished") return socket.emit("error_msg", "Игра уже идет");
      if (room.players.length >= room.maxPlayers) return socket.emit("error_msg", "Комната заполнена");
      if (room.isPrivate && room.password !== password) return socket.emit("error_msg", "Неверный пароль");

      const player: Player = {
         id: user.id,
         name: user.name,
         avatarUrl: user.avatarUrl,
         isAlive: true,
         isHost: room.players.length === 0,
         vip: user.vip,
         bubble: user.equipped.bubble,
         border: user.equipped.border,
         disconnected: false
      };

      room.players.push(player);
      user.currentRoomId = room.id;
      socket.join(room.id);
      
      if (room.status === "starting") {
         room.countdown = 20; // reset
      }

      io.to(room.id).emit("room_state", room);
      io.to(room.id).emit("room_msg", { id: randomId(), text: `${user.name} присоединился к игре`, isSystem: true, timestamp: Date.now() });
      io.emit("lobbies_updated");
  }

  function assignRoles(players: Player[], usersMap: Map<string, UserAccount>) {
     const pool: Role[] = ["MAFIA", "DOCTOR", "SHERIFF", "PROSTITUTE", "DON", "MANIAC", "JESTER", "MEDIUM", "BARTENDER", "BODYGUARD"];
     // Pad with citizens
     while(pool.length < players.length) pool.push("CITIZEN");
     
     // Shuffle pool
     for(let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
     }

     players.forEach((p, index) => {
         p.role = pool[index];
     });
  }

  function startGameLoop(roomId: string) {
     const room = rooms.get(roomId);
     if (!room) return;
     
     room.status = "playing";
     room.dayCount = 1;
     assignRoles(room.players, users);

     function startNight() {
        if (!rooms.has(roomId)) return;
        room!.phase = "NIGHT";
        room!.countdown = 30;
        room!.nightActions = {};
        io.to(roomId).emit("room_state", room);
        io.to(roomId).emit("room_msg", { id: randomId(), text: "Наступила ночь. Город засыпает, просыпается мафия и активные роли...", isSystem: true, timestamp: Date.now() });
        
        stopTimer(roomId);
        roomTimers.set(roomId, setInterval(() => {
            room!.countdown!--;
            io.to(roomId).emit("room_countdown", room!.countdown);
            if (room!.countdown! <= 0) {
                resolveNight();
            }
        }, 1000));
     }

     function startDayDiscussion() {
        if (!rooms.has(roomId)) return;
        room!.phase = "DAY_DISCUSSION";
        room!.countdown = 60;
        io.to(roomId).emit("room_state", room);
        io.to(roomId).emit("room_msg", { id: randomId(), text: `Наступил день ${room!.dayCount}. Время обсудить произошедшее!`, isSystem: true, timestamp: Date.now() });

        stopTimer(roomId);
        roomTimers.set(roomId, setInterval(() => {
            room!.countdown!--;
            io.to(roomId).emit("room_countdown", room!.countdown);
            if (room!.countdown! <= 0) {
                startDayVoting();
            }
        }, 1000));
     }

     function startDayVoting() {
        if (!rooms.has(roomId)) return;
        room!.phase = "DAY_VOTING";
        room!.countdown = 30;
        room!.votes = {};
        io.to(roomId).emit("room_state", room);
        io.to(roomId).emit("room_msg", { id: randomId(), text: "Началось голосование! Кто по-вашему мафия?", isSystem: true, timestamp: Date.now() });

        stopTimer(roomId);
        roomTimers.set(roomId, setInterval(() => {
            room!.countdown!--;
            io.to(roomId).emit("room_countdown", room!.countdown);
            if (room!.countdown! <= 0) {
                resolveVoting();
            }
        }, 1000));
     }

     function resolveNight() {
         if (!rooms.has(roomId)) return;
         let kills: string[] = [];
         if (room!.nightActions) {
             const mafiaTargets: Record<string, number> = {};
             for (const [playerId, targetId] of Object.entries(room!.nightActions)) {
                 const p = room!.players.find(x => x.id === playerId);
                 if (p && (p.role === "MAFIA" || p.role === "DON")) {
                     mafiaTargets[targetId] = (mafiaTargets[targetId] || 0) + 1;
                 }
             }
             let topMafiaTarget = null;
             let maxVotes = 0;
             for(const [tId, v] of Object.entries(mafiaTargets)) {
                 if(v > maxVotes) { maxVotes = v; topMafiaTarget = tId; }
             }
             const docTarget = Object.entries(room!.nightActions).find(([pId, tId]) => room!.players.find(x => x.id === pId)?.role === "DOCTOR")?.[1];
             const maniacTarget = Object.entries(room!.nightActions).find(([pId, tId]) => room!.players.find(x => x.id === pId)?.role === "MANIAC")?.[1];
             
             if (topMafiaTarget && topMafiaTarget !== docTarget) kills.push(topMafiaTarget);
             if (maniacTarget && maniacTarget !== docTarget && !kills.includes(maniacTarget)) kills.push(maniacTarget);
         }
         
         kills.forEach(k => {
            const p = room!.players.find(x => x.id === k);
            if (p) {
                p.isAlive = false;
                io.to(roomId).emit("room_msg", { id: randomId(), text: `Ночью был жестоко убит ${p.name}! Его роль была: ${p.role}`, isSystem: true, timestamp: Date.now() });
            }
         });
         if (kills.length === 0) {
            io.to(roomId).emit("room_msg", { id: randomId(), text: `Ночь прошла спокойно. Никто не умер.`, isSystem: true, timestamp: Date.now() });
         }
         
         if (checkWin()) return;
         startDayDiscussion();
     }

     function resolveVoting() {
         if (!rooms.has(roomId)) return;
         if (room!.votes && Object.keys(room!.votes).length > 0) {
             const tallies: Record<string, number> = {};
             for (const tId of Object.values(room!.votes)) {
                 tallies[tId] = (tallies[tId] || 0) + 1;
             }
             let topTarget = null;
             let maxVotes = 0;
             let tie = false;
             for(const [tId, v] of Object.entries(tallies)) {
                 if(v > maxVotes) { maxVotes = v; topTarget = tId; tie = false; }
                 else if(v === maxVotes) { tie = true; }
             }
             if (topTarget && !tie) {
                 const p = room!.players.find(x => x.id === topTarget);
                 if (p) {
                     p.isAlive = false;
                     io.to(roomId).emit("room_msg", { id: randomId(), text: `Город проголосовал за казнь ${p.name}! Его роль была: ${p.role}`, isSystem: true, timestamp: Date.now() });
                 }
             } else {
                 io.to(roomId).emit("room_msg", { id: randomId(), text: `Голоса разделились. Никто не был казнен.`, isSystem: true, timestamp: Date.now() });
             }
         } else {
             io.to(roomId).emit("room_msg", { id: randomId(), text: `Никто не голосовал. Никто не был казнен.`, isSystem: true, timestamp: Date.now() });
         }
         if (checkWin()) return;
         room!.dayCount++;
         startNight();
     }

     function checkWin() {
         if (!rooms.has(roomId)) return true;
         const alive = room!.players.filter(p => p.isAlive);
         const mafias = alive.filter(p => p.role === "MAFIA" || p.role === "DON");
         const civs = alive.filter(p => p.role !== "MAFIA" && p.role !== "DON" && p.role !== "MANIAC");
         const maniacs = alive.filter(p => p.role === "MANIAC");
         
         if (mafias.length === 0 && maniacs.length === 0) {
             io.to(roomId).emit("room_msg", { id: randomId(), text: `🎉 ПОБЕДА МИРНЫХ ЖИТЕЛЕЙ! 🎉`, isSystem: true, timestamp: Date.now() });
             endGame(); return true;
         }
         if (mafias.length >= civs.length + maniacs.length) {
             io.to(roomId).emit("room_msg", { id: randomId(), text: `😈 ПОБЕДА МАФИИ! 😈`, isSystem: true, timestamp: Date.now() });
             endGame(); return true;
         }
         if (maniacs.length > 0 && alive.length <= 2) {
             io.to(roomId).emit("room_msg", { id: randomId(), text: `🔪 ПОБЕДА МАНЬЯКА! 🔪`, isSystem: true, timestamp: Date.now() });
             endGame(); return true;
         }
         return false;
     }

     function endGame() {
         if (!rooms.has(roomId)) return;
         room!.status = "finished";
         room!.phase = "LOBBY";
         io.to(roomId).emit("room_state", room);
         stopTimer(roomId);
         // reset for next game
         setTimeout(() => {
             const r = rooms.get(roomId);
             if (r) {
                 r.status = "waiting";
                 r.players.forEach(p => { p.isAlive = true; p.role = undefined; });
                 io.to(roomId).emit("room_state", r);
                 io.emit("lobbies_updated");
             }
         }, 10000);
     }

     startNight();
  }

  // Vite frontend stub
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  // Use httpServer instead of app to attach WebSocket logic
  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server with WebSockets running at http://localhost:${PORT}`);
  });
}

startServer();
