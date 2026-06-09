export type Role =
  // Мирные
  | "CITIZEN" // Мирный житель
  | "BODYGUARD" // Телохранитель
  | "DOCTOR" // Доктор
  | "SHERIFF" // Шериф
  | "PROSTITUTE" // Путана
  | "MEDIUM" // Медиум
  | "BARTENDER" // Бармен
  // Мафия
  | "MAFIA" // Обычная мафия
  | "DON" // Дон мафии
  // Нейтральные
  | "MANIAC" // Маньяк
  | "JESTER"; // Шут

export type Phase = "LOBBY" | "DAY_DISCUSSION" | "DAY_VOTING" | "NIGHT";

export interface UserAccount {
  id: string; // socket ID / hardware ID for simulation
  name: string;
  avatarUrl: string;
  coins: number;
  vip: boolean;
  vipUntil?: number;
  bannedUntil?: number;
  inventory: {
    borders: string[];
    bubbles: string[];
    roleChances: Partial<Record<Role, number>>;
  };
  equipped: {
    border?: string;
    bubble?: string;
  };
  friends: string[];
  rulesAccepted: boolean;
  currentRoomId?: string; // For preventing AFK leave
  isAdmin: boolean;
}

export interface Player {
  id: string; // user ID
  name: string;
  avatarUrl: string;
  role?: Role;
  isAlive: boolean;
  isHost: boolean;
  vip: boolean;
  bubble?: string;
  border?: string;
  disconnected: boolean; 
}

export interface Room {
  id: string;
  name: string;
  isPrivate: boolean;
  password?: string;
  hostId: string;
  hostVip: boolean; // For sorting
  players: Player[];
  maxPlayers: number;
  status: "waiting" | "starting" | "playing" | "finished";
  countdown?: number; 
  phase: Phase;
  dayCount: number;
  messages: ChatMessage[];
  // State for night/day
  nightActions?: Record<string, string>; 
  votes?: Record<string, string>; 
}

export interface ChatMessage {
  id: string;
  senderId?: string; // Omitted for system messages
  senderName?: string;
  text: string;
  isSystem?: boolean;
  bubble?: string;
  vip?: boolean;
  timestamp: number;
  senderAvatarUrl?: string;
}

export interface Report {
  id: string;
  reporterId: string;
  targetId: string;
  reason: string;
  details: string;
  screenshot?: string; // Optional URL/base64
  timestamp: number;
}

