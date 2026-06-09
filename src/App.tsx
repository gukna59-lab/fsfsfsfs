import React, { useEffect, useState, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Sparkles, MessageSquare, Send, Users, Crown, Settings, ShieldAlert, Store, LogIn, ChevronRight, X, Image as ImageIcon, Target } from "lucide-react";
import { io, Socket } from "socket.io-client";
import { UserAccount, Room, ChatMessage, Report, Role } from "./types";

export default function App() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [user, setUser] = useState<UserAccount | null>(null);
  const [currentScreen, setCurrentScreen] = useState<"RULES" | "MENU" | "SHOP" | "LOBBIES" | "ROOM" | "GLOBAL_CHAT" | "REPORT" | "ADMIN">("MENU");
  const [errorMsg, setErrorMsg] = useState("");
  const [bannedUntil, setBannedUntil] = useState(0);

  // Modals state
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [reportingPlayerId, setReportingPlayerId] = useState<string | null>(null);

  // Data states
  const [lobbies, setLobbies] = useState<Room[]>([]);
  const [roomState, setRoomState] = useState<Room | null>(null);
  const [roomMessages, setRoomMessages] = useState<ChatMessage[]>([]);
  const [globalChat, setGlobalChat] = useState<ChatMessage[]>([]);

  useEffect(() => {
    const tg = (window as any).Telegram?.WebApp;
    let uId = localStorage.getItem("mafia_user_id");
    let uName = localStorage.getItem("mafia_user_name") || "";
    let photoUrl = localStorage.getItem("mafia_user_avatar") || "";

    if (tg && tg.initDataUnsafe?.user) {
       const tgUser = tg.initDataUnsafe.user;
       uId = tgUser.id.toString();
       if (!uName) uName = tgUser.first_name + (tgUser.last_name ? ` ${tgUser.last_name}` : "");
       if (!photoUrl && tgUser.photo_url) photoUrl = tgUser.photo_url;
       tg.expand();
    }

    if (!uId) {
       uId = Math.random().toString(36).substring(2, 10);
       localStorage.setItem("mafia_user_id", uId);
    }

    const newSocket = io({
      auth: { 
         userId: uId, 
         userName: uName,
         avatarUrl: photoUrl || `https://ui-avatars.com/api/?name=${uName || 'M'}&background=random`
      }
    });
    setSocket(newSocket);

    newSocket.on("user_data", (data: UserAccount) => {
       setUser(data);
       if (data.name) localStorage.setItem("mafia_user_name", data.name);
       if (data.currentRoomId) setCurrentScreen("ROOM");
       else if (currentScreen === "RULES") setCurrentScreen("MENU");
    });

    newSocket.on("global_chat_history", (history) => setGlobalChat(history));
    newSocket.on("global_msg", (msg) => setGlobalChat(p => [...p, msg].slice(-100)));
    
    newSocket.on("lobbies_list", (list) => setLobbies(list));
    newSocket.on("lobbies_updated", () => newSocket.emit("get_lobbies"));
    
    newSocket.on("room_state", (state: Room) => {
       setRoomState(state);
       setCurrentScreen("ROOM");
    });
    newSocket.on("room_countdown", (time: number) => {
       setRoomState(prev => prev ? { ...prev, countdown: time } : prev);
    });
    newSocket.on("room_msg", (msg) => setRoomMessages(p => [...p, msg]));
    
    newSocket.on("reconnected_to_room", () => {
       setCurrentScreen("ROOM");
    });

    newSocket.on("left_room", () => {
       setCurrentScreen("MENU");
       setRoomState(null);
       setRoomMessages([]);
    });

    newSocket.on("error_msg", (err) => {
       setErrorMsg(err);
       setTimeout(() => setErrorMsg(""), 3000);
    });

    newSocket.on("banned", (data) => setBannedUntil(data.until));

    return () => { newSocket.close(); };
  }, []);

  if (bannedUntil > Date.now()) {
     return <div className="min-h-screen bg-black flex z-50 text-red-500 items-center justify-center p-8 text-center text-xl">Вы заблокированы до {new Date(bannedUntil).toLocaleString()}</div>;
  }

  if (!user || !socket) return <div className="min-h-screen bg-black flex items-center justify-center text-white">Загрузка...</div>;

  return (
    <div className="w-full h-[100dvh] bg-[#0d0d0d] text-white flex flex-col font-sans overflow-hidden sm:max-w-md mx-auto relative shadow-2xl">
      {/* Error Toast */}
      <AnimatePresence>
        {errorMsg && (
          <motion.div initial={{ y: -50, opacity: 0 }} animate={{ y: 20, opacity: 1 }} exit={{ y: -50, opacity: 0 }} className="absolute top-0 left-0 right-0 z-50 mx-4 bg-red-600 px-4 py-3 rounded-xl shadow-lg border border-red-400 text-sm font-medium">
            {errorMsg}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence mode="wait">
        {currentScreen === "MENU" && <MenuScreen key="menu" user={user} setScreen={setCurrentScreen} socket={socket} />}
        {currentScreen === "SHOP" && <ShopScreen key="shop" user={user} setScreen={setCurrentScreen} socket={socket} />}
        {currentScreen === "LOBBIES" && <LobbiesScreen key="lobbies" lobbies={lobbies} setScreen={setCurrentScreen} socket={socket} />}
        {currentScreen === "ROOM" && <RoomScreen key="room" room={roomState} user={user} messages={roomMessages} setScreen={setCurrentScreen} socket={socket} onPlayerClick={setSelectedPlayerId} />}
        {currentScreen === "GLOBAL_CHAT" && <GlobalChatScreen key="gchat" chat={globalChat} user={user} setScreen={setCurrentScreen} socket={socket} onPlayerClick={setSelectedPlayerId} />}
        {currentScreen === "FRIENDS" && <FriendsScreen key="friends" setScreen={setCurrentScreen} socket={socket} onPlayerClick={setSelectedPlayerId} />}
        {currentScreen === "ADMIN" && <AdminScreen key="admin" setScreen={setCurrentScreen} socket={socket} />}
      </AnimatePresence>

      <AnimatePresence>
        {selectedPlayerId && <PlayerProfileModal key="profile" playerId={selectedPlayerId} user={user} socket={socket} onClose={() => setSelectedPlayerId(null)} onReport={(id) => { setSelectedPlayerId(null); setReportingPlayerId(id); }} />}
        {reportingPlayerId && <ReportModal key="report" targetId={reportingPlayerId} socket={socket} onClose={() => setReportingPlayerId(null)} />}
      </AnimatePresence>
    </div>
  );
}

// === Screens ===

function MenuScreen({ user, setScreen, socket }: any) {
   const [editMode, setEditMode] = useState(false);
   const [name, setName] = useState(user.name);
   const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl);

   const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
          const reader = new FileReader();
          reader.onload = (ev) => {
              if (ev.target?.result) setAvatarUrl(ev.target.result as string);
          };
          reader.readAsDataURL(file);
      }
   };

   const saveProfile = () => {
       socket.emit("update_profile", { name, avatarUrl });
       localStorage.setItem("mafia_user_avatar", avatarUrl);
       setEditMode(false);
   };

   return (
      <motion.div initial={{ opacity: 0, x: -50 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 50 }} className="flex-1 flex flex-col p-5 space-y-6 overflow-y-auto">
         {/* Header */}
         <div className="flex justify-between items-start">
             <div className="flex items-center space-x-4">
                 <div className="relative w-16 h-16 rounded-full p-0.5 bg-gradient-to-tr from-yellow-500 to-red-500">
                    <img src={user.avatarUrl} alt="avatar" className="w-full h-full rounded-full bg-zinc-900 object-cover" />
                 </div>
                 <div>
                    <h2 className="text-xl font-bold flex items-center space-x-2"><span>{user.name}</span> {user.vip && <Crown className="w-5 h-5 text-yellow-500"/>}</h2>
                    <p className="text-yellow-500 font-bold text-sm tracking-widest">{user.coins.toLocaleString()} 💰</p>
                 </div>
             </div>
             <button onClick={() => setEditMode(!editMode)} className="p-2 bg-white/10 rounded-full hover:bg-white/20 transition"><Settings className="w-5 h-5" /></button>
         </div>

         {/* Edit Profile */}
         <AnimatePresence>
         {editMode && (
             <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="bg-white/5 p-4 rounded-2xl border border-white/10 space-y-3 overflow-hidden">
                <input type="text" value={name} onChange={e=>setName(e.target.value)} placeholder="Имя" className="w-full bg-black/50 border border-white/10 rounded-xl px-4 py-2 text-white outline-none focus:border-yellow-500" />
                <label className="flex items-center space-x-2 w-full bg-black/50 border border-white/10 rounded-xl px-4 py-3 text-white cursor-pointer hover:border-yellow-500 transition">
                   <ImageIcon className="w-5 h-5 text-gray-400 shrink-0" />
                   <span className="text-sm truncate text-gray-300">{avatarUrl && avatarUrl.startsWith('data:') ? 'Свое фото выбрано' : 'Загрузить из галереи...'}</span>
                   <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
                </label>
                <button onClick={saveProfile} className="w-full py-2.5 bg-white/10 hover:bg-white/20 rounded-xl font-medium mt-1 transition">Сохранить</button>
             </motion.div>
         )}
         </AnimatePresence>

         {/* Menu Grid */}
         <div className="grid grid-cols-2 gap-4">
             <MenuCard icon={<Store />} title="Магазин" subtitle="ВИП, роли, фоны" color="from-purple-600 to-blue-600" onClick={()=>setScreen("SHOP")} />
             <MenuCard icon={<Users />} title="Играть" subtitle="Найти лобби" color="from-red-600 to-orange-600" onClick={()=>{ socket.emit("get_lobbies"); setScreen("LOBBIES"); }} />
             <MenuCard icon={<MessageSquare />} title="Чат" subtitle="Глобальный" color="from-emerald-600 to-teal-600" onClick={()=>setScreen("GLOBAL_CHAT")} />
             <MenuCard icon={<Users />} title="Друзья" subtitle="Мои контакты" color="from-zinc-700 to-zinc-900" onClick={()=>setScreen("FRIENDS")} />
         </div>

         {/* Admin specific */}
         {user.isAdmin && (
             <button onClick={() => { socket.emit("admin_get_reports"); setScreen("ADMIN"); }} className="p-4 bg-red-900/40 border border-red-500/50 rounded-2xl flex items-center justify-center font-bold text-red-500">ПАНЕЛЬ АДМИНИСТРАТОРА</button>
         )}
      </motion.div>
   );
}

function MenuCard({ icon, title, subtitle, color, onClick }: any) {
    return (
        <button onClick={onClick} className={`relative overflow-hidden p-5 rounded-3xl bg-gradient-to-br ${color} text-left shadow-lg hover:scale-105 active:scale-95 transition-all`}>
            <div className="absolute -right-4 -bottom-4 opacity-20 w-24 h-24 pointer-events-none">{icon}</div>
            <div className="text-white mb-2">{icon}</div>
            <h3 className="font-bold text-lg leading-tight">{title}</h3>
            <p className="text-white/70 text-xs font-medium uppercase tracking-wider">{subtitle}</p>
        </button>
    );
}

function ShopScreen({ user, setScreen, socket }: any) {
    const buy = (type: string, itemId: string, price: number) => {
        socket.emit("buy_item", { type, itemId, price });
    };
    return (
        <div className="flex-1 flex flex-col bg-[#0a0a0a]">
            <header className="p-5 border-b border-white/10 flex items-center space-x-4 shrink-0 bg-zinc-900/50">
               <button onClick={()=>setScreen("MENU")} className="p-2 bg-white/5 rounded-full"><X className="w-5 h-5"/></button>
               <h1 className="text-lg font-bold flex-1">Магазин</h1>
               <div className="bg-yellow-500/20 text-yellow-500 font-bold px-3 py-1 rounded-full text-sm">{user.coins.toLocaleString()} 💰</div>
            </header>
            <div className="flex-1 overflow-y-auto p-5 space-y-8">
               <section>
                   <h2 className="font-extrabold text-xl mb-4 flex items-center"><Crown className="w-5 h-5 mr-2 text-yellow-500"/> VIP Статус</h2>
                   <div className="bg-white/5 p-5 rounded-2xl border border-yellow-500/30 flex flex-col space-y-4">
                       <div>
                           <p className="text-sm text-gray-300 leading-relaxed mb-3">При покупке VIP статуса вы получаете:</p>
                           <ul className="list-disc pl-5 space-y-1 text-sm text-gray-400">
                               <li>Золотую галочку рядом с вашим ником во всех чатах и комнатах.</li>
                               <li>Ваши комнаты всегда отображаются выше остальных в поиске лобби.</li>
                               <li>Уважение других игроков! :)</li>
                           </ul>
                       </div>
                       <div className="flex justify-end">
                           {user.vip ? <span className="text-green-500 text-sm font-bold bg-green-500/10 px-4 py-2 rounded-xl">Куплено навсегда</span> : <button onClick={()=>buy("vip","vip", 50000)} className="w-full px-4 py-3 bg-yellow-600 hover:bg-yellow-500 transition rounded-xl font-bold text-sm shadow-[0_0_15px_rgba(202,138,4,0.3)]">Купить за 50,000 💰</button>}
                       </div>
                   </div>
               </section>

               <section>
                   <h2 className="font-extrabold text-xl mb-4 text-purple-400">Шансы на роли (+1 в инвентарь)</h2>
                   <p className="text-xs text-gray-400 mb-4 px-2">Каждый купленный билет увеличивает вероятность получения указанной роли в следующей игре.</p>
                   <div className="grid grid-cols-1 gap-3">
                       {[{id:"DON", n:"Дон Мафии", p: 5000}, {id:"SHERIFF", n:"Шериф", p: 4000}, {id:"JESTER", n:"Шут", p: 3000}].map(r => (
                           <div key={r.id} className="bg-white/5 p-4 rounded-2xl flex items-center justify-between">
                               <div>
                                   <h3 className="font-bold">{r.n}</h3>
                                   <p className="text-xs text-gray-400">Имеется: {user.inventory.roleChances[r.id as Role] || 0}</p>
                               </div>
                               <button onClick={()=>buy("chance", r.id, r.p)} className="px-4 py-2 bg-white/10 hover:bg-white/20 rounded-xl font-bold text-sm tracking-widest">{r.p} 💰</button>
                           </div>
                       ))}
                   </div>
               </section>
            </div>
        </div>
    );
}

function GlobalChatScreen({ chat, setScreen, socket, user, onPlayerClick }: any) {
    const [text, setText] = useState("");
    const endRef = useRef<HTMLDivElement>(null);

    useEffect(() => { endRef.current?.scrollIntoView(); }, [chat]);

    return (
        <div className="flex-1 flex flex-col bg-[#0a0a0a]">
            <header className="p-4 border-b border-white/10 flex items-center bg-zinc-900/80 shrink-0">
               <button onClick={()=>setScreen("MENU")} className="p-2 mr-3 bg-white/5 rounded-full"><X className="w-5 h-5"/></button>
               <h1 className="text-lg font-bold">Глобальный чат</h1>
            </header>
            <div className="flex-1 overflow-y-auto p-4 flex flex-col space-y-4">
                {chat.map((m: ChatMessage) => (
                    <div key={m.id} className={`flex gap-3 max-w-[85%] ${m.senderId === user.id ? 'self-end flex-row-reverse' : ''}`}>
                        {m.senderAvatarUrl && <img src={m.senderAvatarUrl} onClick={() => m.senderId && onPlayerClick(m.senderId)} className="w-8 h-8 rounded-full object-cover shrink-0 cursor-pointer mt-0.5 border border-white/10" />}
                        <div className={`flex flex-col ${m.senderId === user.id ? 'items-end' : 'items-start'}`}>
                            <button onClick={() => m.senderId && onPlayerClick(m.senderId)} className="text-xs text-gray-400 mb-1 flex items-center hover:text-white transition">
                               {m.senderName} {m.vip && <Crown className="w-3 h-3 text-yellow-500 ml-1"/>}
                            </button>
                            <div className={`px-4 py-2.5 rounded-2xl text-sm ${m.senderId === user.id ? 'bg-indigo-600 rounded-tr-sm' : 'bg-white/10 rounded-tl-sm'} ${m.bubble ? m.bubble : ''}`}>
                                {m.text}
                            </div>
                        </div>
                    </div>
                ))}
                <div ref={endRef} />
            </div>
            <div className="p-3 bg-zinc-900/80 shrink-0 border-t border-white/10">
                <div className="flex bg-black rounded-xl border border-white/10 pr-1">
                    <input type="text" value={text} onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){socket.emit("send_global_msg", text); setText("");}}} placeholder="Сообщение..." className="flex-1 bg-transparent outline-none px-4 py-3 text-sm" />
                    <button onClick={()=>{socket.emit("send_global_msg", text); setText("");}} className="m-1 w-10 h-10 flex items-center justify-center bg-indigo-600 rounded-lg"><Send className="w-4 h-4 ml-0.5"/></button>
                </div>
            </div>
        </div>
    );
}

function LobbiesScreen({ lobbies, setScreen, socket }: any) {
   const [roomName, setRoomName] = useState("");
   const [maxPlayers, setMaxPlayers] = useState(10);
   return (
       <div className="flex-1 flex flex-col bg-[#0a0a0a]">
            <header className="p-5 border-b border-white/10 flex items-center space-x-4 shrink-0 bg-zinc-900/50">
               <button onClick={()=>setScreen("MENU")} className="p-2 bg-white/5 rounded-full"><X className="w-5 h-5"/></button>
               <h1 className="text-lg font-bold">Лобби</h1>
            </header>
            <div className="p-5 flex-1 overflow-y-auto space-y-6">
                <div className="bg-white/5 p-5 rounded-3xl border border-white/10 shadow-lg">
                    <h2 className="font-bold mb-4 text-lg">Создать комнату</h2>
                    <input type="text" value={roomName} onChange={e=>setRoomName(e.target.value)} placeholder="Название комнаты" className="w-full bg-black border border-white/10 px-4 py-3.5 rounded-xl mb-4 outline-none focus:border-red-500 text-sm transition-colors"/>
                    <div className="mb-4">
                        <label className="text-sm text-gray-400 block mb-2">Максимум игроков</label>
                        <div className="flex gap-2">
                           {[4,10,20,30].map(n => (
                               <button key={n} onClick={()=>setMaxPlayers(n)} className={`flex-1 py-2 font-bold rounded-lg border flex items-center justify-center transition-all ${maxPlayers === n ? 'border-red-500 bg-red-500/10 text-red-500' : 'border-white/10 bg-black/50 text-gray-400 hover:border-white/20'}`}>
                                   {n}
                               </button>
                           ))}
                        </div>
                    </div>
                    <button onClick={() => socket.emit("create_room", { name: roomName || "Лобби", isPrivate: false, maxPlayers })} className="w-full py-4 bg-red-600 text-white font-bold rounded-xl active:scale-95 transition-all shadow-[0_0_15px_rgba(220,38,38,0.3)]">Создать</button>
                </div>

                <div>
                    <h2 className="font-bold mb-3 text-gray-400 uppercase tracking-widest text-xs ml-1">Доступные лобби</h2>
                    {lobbies.length === 0 ? (
                        <div className="text-center text-gray-500 py-10 text-sm bg-white/5 rounded-2xl border border-dashed border-white/10">Нет публичных комнат</div>
                    ) : (
                        <div className="grid gap-3">
                            {lobbies.map((r: Room) => (
                                <button key={r.id} onClick={()=> {
                                    if(r.status === "playing") return socket.emit("error_msg", "Игра уже идет");
                                    socket.emit("join_room", { roomId: r.id })
                                }} className="flex items-center justify-between p-5 bg-white/5 hover:bg-white/10 border border-white/5 rounded-3xl group transition-all">
                                    <div className="text-left flex-1 min-w-0 pr-4">
                                        <h3 className="font-bold flex items-center text-base mb-1 truncate">
                                           <span className="truncate">{r.name}</span>
                                           {r.hostVip && <Crown className="w-4 h-4 text-yellow-500 ml-2 shrink-0"/>}
                                        </h3>
                                        <div className="flex items-center space-x-3 text-xs">
                                           <span className="text-gray-400 flex items-center"><Users className="w-3 h-3 mr-1"/> {r.players.length} / {r.maxPlayers}</span>
                                           {r.status === "playing" && <span className="text-red-500 font-bold px-2 py-0.5 bg-red-500/10 rounded-full">Игра идет</span>}
                                        </div>
                                    </div>
                                    <div className="w-10 h-10 rounded-full bg-white/5 group-hover:bg-red-600 flex items-center justify-center transition-colors">
                                       <ChevronRight className="w-5 h-5 text-gray-400 group-hover:text-white" />
                                    </div>
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            </div>
       </div>
   );
}

const ROLE_DATA: Record<string, { label: string, team: string, teamColor: string, desc: string }> = {
    "MAFIA": { label: "Мафия", team: "Мафия", teamColor: "text-red-500", desc: "Вы просыпаетесь ночью и убиваете мирных жителей вместе с другими мафиози." },
    "DON": { label: "Дон Мафии", team: "Мафия", teamColor: "text-red-600", desc: "Главный мафиози. Выбирает жертву ночью и может проверять игроков на шерифа." },
    "CITIZEN": { label: "Мирный житель", team: "Мирные", teamColor: "text-green-500", desc: "Спите ночью, а днем пытаетесь вычислить и казнить мафию." },
    "SHERIFF": { label: "Шериф", team: "Мирные", teamColor: "text-blue-500", desc: "Просыпается ночью и проверяет одного игрока, чтобы узнать его роль." },
    "DOCTOR": { label: "Доктор", team: "Мирные", teamColor: "text-emerald-400", desc: "Просыпается ночью и может вылечить одного игрока, спасая его от убийства." },
    "PROSTITUTE": { label: "Путана", team: "Мирные", teamColor: "text-pink-500", desc: "Просыпается ночью и блокирует действия выбранного игрока на эту ночь." },
    "MANIAC": { label: "Маньяк", team: "Одиночка", teamColor: "text-orange-500", desc: "Играет сам за себя. Каждую ночь убивает одного любого игрока." },
    "JESTER": { label: "Шут", team: "Одиночка", teamColor: "text-purple-500", desc: "Ваша цель — добиться того, чтобы мирные жители казнили вас днем." },
    "MEDIUM": { label: "Медиум", team: "Мирные", teamColor: "text-indigo-400", desc: "Может общаться с убитыми игроками." },
    "BARTENDER": { label: "Бармен", team: "Мирные", teamColor: "text-cyan-500", desc: "Может напоить одного игрока, и тот пропустит голосование." },
    "BODYGUARD": { label: "Телохранитель", team: "Мирные", teamColor: "text-teal-500", desc: "Защищает выбранного игрока. Если на него нападают, погибает сам вместе с нападавшим." },
};

function RoomScreen({ room, user, messages, setScreen, socket, onPlayerClick }: any) {
    const [msg, setMsg] = useState("");
    const [showRoleInfo, setShowRoleInfo] = useState(false);
    const [actionTarget, setActionTarget] = useState<string | null>(null);
    const endRef = useRef<HTMLDivElement>(null);

    useEffect(() => { endRef.current?.scrollIntoView(); }, [messages, room?.messages]);
    useEffect(() => setActionTarget(null), [room?.phase]);

    if (!room) return <div className="p-5">Загрузка комнаты...</div>;

    const me = room.players.find((p:any) => p.id === user.id);
    const combinedMessages = [...(room.messages || []), ...messages];
    const uniqueMsgs = combinedMessages.filter((v,i,a)=>a.findIndex(v2=>(v2.id===v.id))===i).sort((a,b)=>a.timestamp-b.timestamp);

    const handlePlayerAction = (id: string) => {
        if (!me?.isAlive) return;
        if (room.phase === "NIGHT") {
            if (["DOCTOR", "SHERIFF", "MAFIA", "DON", "MANIAC", "PROSTITUTE", "BARTENDER", "BODYGUARD"].includes(me.role)) {
                 socket.emit("night_action", id);
                 setActionTarget(id);
            }
        } else if (room.phase === "DAY_VOTING") {
             socket.emit("day_vote", id);
             setActionTarget(id);
        } else {
             onPlayerClick && onPlayerClick(id);
        }
    }

    return (
       <div className="flex-1 flex flex-col bg-[#050505]">
          <header className={`p-4 border-b border-white/10 flex justify-between items-center shrink-0 ${room.phase === 'NIGHT' ? 'bg-blue-900/20' : 'bg-zinc-900/50'}`}>
             <div>
                <h1 className="font-bold text-lg">{room.name}</h1>
                <p className="text-xs text-gray-400">Фаза: {room.phase === 'LOBBY' ? 'Ожидание' : room.phase} {room.dayCount > 0 && `(День ${room.dayCount})`}</p>
             </div>
             <button onClick={()=>socket.emit("leave_room")} className="p-2 bg-red-500/10 text-red-500 hover:bg-red-500/20 rounded-xl text-sm font-bold">Выйти</button>
          </header>
          
          <div className="flex-1 flex overflow-hidden">
              <div className="flex-1 flex flex-col pb-4 border-r border-white/5">
                 {/* Roles notification if started */}
                 <div className="px-4 pt-4">
                     {me?.role && room.phase !== "LOBBY" && (
                         <div className="bg-zinc-900/80 p-3 rounded-xl mb-2 flex items-center justify-between border border-white/10 text-sm">
                             <div>
                                Вы — <span className="font-bold text-yellow-500">{ROLE_DATA[me.role]?.label || me.role}</span>
                             </div>
                             <button onClick={() => setShowRoleInfo(true)} className="px-3 py-1 bg-white/10 hover:bg-white/20 rounded-lg text-xs font-bold transition">Информация</button>
                         </div>
                     )}
                 </div>

                 {/* Chat */}
                 <div className="flex-1 overflow-y-auto p-4 space-y-3 scrollbar-hide">
                    {uniqueMsgs.map((m:ChatMessage) => {
                        if (m.isSystem) return <p key={m.id} className="text-center text-xs text-gray-500 italic my-2">{m.text}</p>;
                        
                        const isMe = m.senderId === user.id;
                        return (
                           <div key={m.id} className={`flex gap-3 max-w-[85%] ${isMe ? 'self-end flex-row-reverse' : ''}`}>
                               {m.senderAvatarUrl && <img src={m.senderAvatarUrl} onClick={() => m.senderId && onPlayerClick && onPlayerClick(m.senderId)} className="w-8 h-8 rounded-full object-cover shrink-0 cursor-pointer mt-0.5 border border-white/10" />}
                               <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                                   <button onClick={() => m.senderId && onPlayerClick && onPlayerClick(m.senderId)} className="text-[10px] text-gray-500 mb-0.5 flex items-center hover:text-white transition">
                                      {m.senderName} {m.vip && <Crown className="w-3 h-3 text-yellow-500 ml-1"/>}
                                   </button>
                                   <div className={`px-4 py-2 text-sm rounded-2xl ${isMe ? 'bg-red-600 rounded-tr-sm' : 'bg-white/10 rounded-tl-sm'} ${m.bubble ? m.bubble : ''}`}>
                                       {m.text}
                                   </div>
                               </div>
                           </div>
                        )
                    })}
                    <div ref={endRef} />
                 </div>

                 <div className="px-4 shrink-0 pb-4">
                    {(room.status === "waiting" || room.status === "starting") && room.hostId === user.id && (
                        <button onClick={()=>socket.emit("start_game")} className={`w-full py-3 mb-3 font-bold rounded-xl shadow-lg transition-all ${room.players.length < 4 || room.status === 'starting' ? 'bg-zinc-700/50 cursor-not-allowed opacity-50 text-gray-400' : 'bg-green-600 hover:bg-green-500'}`} disabled={room.players.length < 4 || room.status === 'starting'}>
                           {room.status === 'starting' ? 'Отсчет запущен...' : (room.players.length < 4 ? 'Мало игроков (минимум 4)' : 'Начать игру')}
                        </button>
                    )}
                    <div className="flex space-x-2">
                        <input type="text" disabled={!me?.isAlive} value={msg} onChange={e=>setMsg(e.target.value)} onKeyDown={e=>{if(e.key==='Enter' && msg.trim()) { socket.emit("send_room_msg", msg); setMsg("");}}} placeholder={me?.isAlive ? "Сообщение..." : "Вы мертвы..."} className="flex-1 bg-[#1a1a1a] text-sm px-4 py-3 rounded-xl outline-none focus:border-red-500 disabled:opacity-50" />
                        <button disabled={!me?.isAlive || !msg.trim()} onClick={()=>{socket.emit("send_room_msg", msg); setMsg("");}} className="w-12 h-12 flex items-center justify-center bg-red-600 rounded-xl disabled:opacity-50"><Send className="w-5 h-5 ml-1"/></button>
                    </div>
                 </div>
              </div>

              {/* Sidebar Players */}
              <div className="w-64 overflow-y-auto p-4 scrollbar-hide flex-shrink-0 bg-black/20">
                  <h2 className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-4">Игроки ({room.players.length}/{room.maxPlayers})</h2>
                  <div className="grid grid-cols-2 gap-4">
                      {room.players.map((p:any) => (
                          <div key={p.id} onClick={() => handlePlayerAction(p.id)} className={`flex flex-col items-center p-2 rounded-xl border border-transparent ${p.id === actionTarget ? 'bg-red-500/20 border-red-500/50' : 'hover:bg-white/5'} ${!p.isAlive ? 'opacity-50' : ''} ${p.disconnected ? 'grayscale' : ''} cursor-pointer transition relative group`}>
                              <div className={`w-14 h-14 rounded-full mb-2 relative border-2 ${p.id === user.id ? 'border-yellow-500' : 'border-transparent'} bg-zinc-800`}>
                                  <img src={p.avatarUrl} className="w-full h-full rounded-full object-cover" />
                                  {!p.isAlive && <div className="absolute inset-0 bg-red-500/80 rounded-full flex flex-col items-center justify-center font-bold text-xl"><span className="text-white text-[10px] mb-[-4px] leading-tight">Mертв</span>💀</div>}
                                  
                                  {me?.isAlive && p.isAlive && room.phase === "NIGHT" && actionTarget !== p.id && (
                                     <div className="absolute inset-0 bg-black/60 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
                                        <Target className="w-6 h-6 text-white"/>
                                     </div>
                                  )}
                                  {me?.isAlive && p.isAlive && room.phase === "DAY_VOTING" && actionTarget !== p.id && (
                                     <div className="absolute inset-0 bg-red-600/80 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
                                        <span className="text-xs font-bold">Голос</span>
                                     </div>
                                  )}
                              </div>
                              <span className="text-xs text-center truncate w-full px-1 flex flex-col items-center">
                                  <span className="truncate">{p.name}</span>
                                  {p.vip && <Crown className="w-3 h-3 text-yellow-500 mt-0.5"/>}
                                  {!p.isAlive && p.role && <span className="text-[10px] bg-red-500/20 text-red-400 px-1.5 rounded mt-1">{ROLE_DATA[p.role]?.label || p.role}</span>}
                              </span>
                          </div>
                      ))}
                      {Array.from({length: Math.max(0, room.maxPlayers - room.players.length)}).map((_, i) => (
                           <div key={'empty'+i} className="flex flex-col items-center p-2 opacity-30">
                              <div className="w-14 h-14 rounded-full mb-2 border-2 border-dashed border-white/20 flex items-center justify-center">
                                  <span className="text-white/20 text-xs">?</span>
                              </div>
                           </div>
                      ))}
                  </div>
              </div>
          </div>

          {/* Countdown Overlay */}
          <AnimatePresence>
              {(room.status === "starting" || room.phase !== "LOBBY") && room.countdown !== undefined && (
                 <motion.div initial={{ y: -20, opacity: 0, x: "-50%" }} animate={{ y: 0, opacity: 1, x: "-50%" }} exit={{ y: -20, opacity: 0, x: "-50%" }} className="absolute top-4 left-1/2 z-20 w-max bg-black/80 backdrop-blur-md px-6 py-2 rounded-full border border-yellow-500/50 shadow-[0_0_15px_rgba(202,138,4,0.3)] flex items-center space-x-3 pointer-events-none">
                     <span className="text-yellow-500 font-bold text-sm uppercase tracking-wider">{room.status === "starting" ? "Старт" : "Таймер"}</span>
                     <span className="text-2xl font-black text-white glow-text">{room.countdown}</span>
                 </motion.div>
              )}
          </AnimatePresence>

          <AnimatePresence>
             {showRoleInfo && me?.role && ROLE_DATA[me.role] && (
                 <div className="absolute inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
                     <div className="absolute inset-0 cursor-pointer" onClick={() => setShowRoleInfo(false)} />
                     <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} className="relative z-10 bg-zinc-900 border border-white/10 rounded-2xl p-6 w-full max-w-sm shadow-2xl">
                         <h3 className="text-xl font-bold mb-2">Ваша роль: <span className={ROLE_DATA[me.role].teamColor}>{ROLE_DATA[me.role].label}</span></h3>
                         <p className="text-sm text-gray-400 mb-4">Команда: <span className="font-bold text-white">{ROLE_DATA[me.role].team}</span></p>
                         <p className="text-sm bg-black/50 p-4 rounded-xl border border-white/5">{ROLE_DATA[me.role].desc}</p>
                         <button onClick={() => setShowRoleInfo(false)} className="mt-6 w-full py-3 bg-white/10 hover:bg-white/20 rounded-xl font-bold transition">Закрыть</button>
                     </motion.div>
                 </div>
             )}
          </AnimatePresence>
       </div>
    );
}

function FriendsScreen({ setScreen, socket, onPlayerClick }: any) {
    const [friendsInfo, setFriendsInfo] = useState<any[]>([]);
    useEffect(() => {
        socket.on("friends_list_info", setFriendsInfo);
        socket.emit("get_friends_info");
        return () => { socket.off("friends_list_info"); };
    }, [socket]);

    return (
        <div className="flex-1 flex flex-col bg-[#0a0a0a]">
            <header className="p-5 border-b border-white/10 flex items-center space-x-4 bg-zinc-900/50">
               <button onClick={()=>setScreen("MENU")} className="p-2 bg-white/5 rounded-full"><X className="w-5 h-5"/></button>
               <h1 className="text-lg font-bold">Друзья</h1>
            </header>
            <div className="p-5 flex-1 overflow-y-auto space-y-3">
               {friendsInfo.length === 0 ? (
                   <div className="text-center text-gray-500 py-10 text-sm">У вас пока нет друзей. Добавляйте их через профиль игрока в лобби или чате.</div>
               ) : (
                   friendsInfo.map(f => (
                       <button key={f.id} onClick={() => onPlayerClick(f.id)} className="w-full flex items-center p-4 bg-white/5 hover:bg-white/10 border border-white/5 rounded-2xl transition-all text-left">
                           <img src={f.avatarUrl} className="w-12 h-12 rounded-full mr-4 bg-zinc-800 object-cover" />
                           <div className="flex-1">
                               <h3 className="font-bold flex items-center">{f.name} {f.vip && <Crown className="w-4 h-4 text-yellow-500 ml-1"/>}</h3>
                               <p className="text-xs text-gray-400">Нажмите чтобы открыть профиль</p>
                           </div>
                       </button>
                   ))
               )}
            </div>
        </div>
    );
}

function AdminScreen({ setScreen, socket }: any) {
    const [reports, setReports] = useState<any[]>([]);
    useEffect(() => {
        socket.on("admin_reports", setReports);
        socket.emit("admin_get_reports");
        return () => { socket.off("admin_reports"); };
    }, [socket]);

    return (
        <div className="flex-1 flex flex-col bg-[#0a0a0a]">
            <header className="p-5 border-b border-red-500/30 flex items-center space-x-4 bg-red-950/20">
               <button onClick={()=>setScreen("MENU")} className="p-2 bg-white/5 rounded-full"><X className="w-5 h-5"/></button>
               <h1 className="text-lg font-bold text-red-500">Репорты (Админ)</h1>
            </header>
            <div className="p-5 flex-1 overflow-y-auto space-y-4">
               {reports.map(r => (
                   <div key={r.id} className="bg-white/5 p-4 rounded-2xl border border-red-500/20">
                       <p className="text-sm text-gray-400 mb-1">Время: {new Date(r.timestamp).toLocaleString()}</p>
                       <p className="text-sm text-gray-400 mb-1">Жертва (Причина): <span className="text-white font-bold">{r.targetId} ({r.reason})</span></p>
                       <p className="text-sm text-gray-400 mb-2">Детали: <span className="text-white">{r.details || "Нет"}</span></p>
                       {r.screenshot && (
                           <img src={r.screenshot} className="w-full rounded-xl mt-2 mb-3 max-h-40 object-cover border border-white/10" />
                       )}
                       <div className="flex gap-2 mt-3">
                          <button onClick={()=>socket.emit("admin_ban", { targetId: r.targetId, hours: 24 })} className="flex-1 py-2 bg-red-600 hover:bg-red-500 rounded-lg text-sm font-bold">Бан 24 часа</button>
                       </div>
                   </div>
               ))}
            </div>
        </div>
    );
}

function PlayerProfileModal({ playerId, user, socket, onClose, onReport }: any) {
    const isSelf = playerId === user.id;
    const isFriend = user.friends.includes(playerId);

    const toggleFriend = () => {
        if (isFriend) socket.emit("remove_friend", playerId);
        else socket.emit("add_friend", playerId);
    };

    return (
        <div className="absolute inset-0 z-50 bg-black/60 backdrop-blur-sm flex flex-col justify-end">
            <div className="absolute inset-0 cursor-pointer" onClick={onClose} />
            <motion.div initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} className="bg-zinc-900 rounded-t-3xl p-6 relative z-10 shadow-[0_-10px_40px_rgba(0,0,0,0.5)] border-t border-white/10">
                <div className="w-12 h-1.5 bg-white/20 rounded-full mx-auto mb-6" />
                <h2 className="text-xl font-bold mb-6 text-center">Профиль: {playerId}</h2>
                <div className="space-y-3">
                    {!isSelf && (
                        <>
                            <button onClick={toggleFriend} className="w-full py-4 bg-white/10 hover:bg-white/20 font-bold rounded-xl transition">
                                {isFriend ? "Удалить из друзей" : "Добавить в друзья"}
                            </button>
                            <button onClick={()=>onReport(playerId)} className="w-full py-4 bg-red-500/10 hover:bg-red-500/20 text-red-500 font-bold rounded-xl transition">
                                Пожаловаться
                            </button>
                        </>
                    )}
                    <button onClick={onClose} className="w-full py-4 bg-black border border-white/10 font-bold rounded-xl transition mt-2">Закрыть</button>
                </div>
            </motion.div>
        </div>
    );
}

function ReportModal({ targetId, socket, onClose }: any) {
    const [reason, setReason] = useState("AFK");
    const [details, setDetails] = useState("");
    const [screenshotUrl, setScreenshotUrl] = useState("");

    const handleScreenshotUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
          const reader = new FileReader();
          reader.onload = (ev) => {
              if (ev.target?.result) setScreenshotUrl(ev.target.result as string);
          };
          reader.readAsDataURL(file);
      }
    };

    const send = () => {
        socket.emit("submit_report", { targetId, reason, details, screenshot: screenshotUrl });
        onClose();
    };

    return (
        <div className="absolute inset-0 z-50 bg-black/60 backdrop-blur-sm flex flex-col justify-end">
            <div className="absolute inset-0 cursor-pointer" onClick={onClose} />
            <motion.div initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} className="bg-zinc-900 flex-1 mt-20 rounded-t-3xl relative z-10 shadow-2xl border-t border-white/10 flex flex-col">
               <header className="p-5 border-b border-white/10 flex items-center justify-between shrink-0">
                   <h2 className="font-bold text-red-500 text-lg">Жалоба на {targetId}</h2>
                   <button onClick={onClose} className="p-2 bg-white/5 rounded-full"><X className="w-5 h-5"/></button>
               </header>
               <div className="p-5 overflow-y-auto space-y-5 flex-1">
                   <select value={reason} onChange={e=>setReason(e.target.value)} className="w-full bg-black border border-white/10 p-4 rounded-xl outline-none text-white focus:border-red-500 appearance-none">
                       <option value="AFK">АФК (Стоит на месте)</option>
                       <option value="Оскорбления">Оскорбления / Токсичность</option>
                       <option value="Читы">Использование сторонних ПО / Багоюз</option>
                       <option value="Руина">Намеренный слив игры</option>
                   </select>
                   <textarea value={details} onChange={e=>setDetails(e.target.value)} placeholder="Подробное описание (необязательно)" rows={3} className="w-full bg-black border border-white/10 p-4 rounded-xl outline-none text-white focus:border-red-500" />
                   
                   <label className="flex flex-col space-y-2 w-full bg-black border border-white/10 rounded-xl px-4 py-4 text-white cursor-pointer hover:border-red-500 transition items-center justify-center border-dashed">
                       <ImageIcon className="w-6 h-6 text-gray-400" />
                       <span className="text-sm text-gray-300 text-center">
                           {screenshotUrl ? 'Скриншот прикреплен' : 'Прикрепить скриншот из галереи'}
                       </span>
                       <input type="file" accept="image/*" className="hidden" onChange={handleScreenshotUpload} />
                   </label>
                   {screenshotUrl && <img src={screenshotUrl} className="w-full max-h-32 object-contain rounded-lg border border-white/10" />}
                   
                   <button onClick={send} className="w-full py-4 bg-red-600 hover:bg-red-500 text-white font-bold rounded-xl shadow-[0_0_20px_rgba(220,38,38,0.3)] transition mt-4">Отправить</button>
               </div>
            </motion.div>
        </div>
    );
}
