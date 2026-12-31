import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import { getDatasetById } from '@/data/datasetStore';
import { buildVerifiedGameConfig } from '@/engine/modes';
import { applyMove, createInitialSessionState } from '@/engine/gameEngine';
import { DifficultyLevel, GameConfig, GameSessionState } from '@/engine/types';

export interface MultiplayerPlayer {
  playerId: string;
  username: string;
  ws: WebSocket | null;
  ready: boolean;
  session: GameSessionState | null;
  finishedAt?: number;
}

export interface MultiplayerRoom {
  code: string;
  hostPlayerId: string;
  regionId: string;
  difficulty: DifficultyLevel;
  status: 'lobby' | 'racing' | 'finished';
  config: GameConfig;
  startedAt?: number;
  players: Map<string, MultiplayerPlayer>;
  createdAt: number;
}

// Singleton room store shared across Next.js routes & custom WebSocket server
const globalForMp = globalThis as unknown as {
  __geopathRooms?: Map<string, MultiplayerRoom>;
};

export function getRoomStore(): Map<string, MultiplayerRoom> {
  if (!globalForMp.__geopathRooms) {
    globalForMp.__geopathRooms = new Map();
  }
  return globalForMp.__geopathRooms;
}

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += alphabet[crypto.randomInt(0, alphabet.length)];
  }
  return out;
}

export function createMultiplayerRoom(params: {
  hostUsername: string;
  regionId: string;
  difficulty: DifficultyLevel;
}): { room: MultiplayerRoom; playerId: string } {
  const dataset = getDatasetById(params.regionId);
  if (!dataset) throw new Error(`Unknown region: ${params.regionId}`);

  const code = generateRoomCode();
  const seed = `mp-${code}-${Date.now()}`;
  const config = buildVerifiedGameConfig(dataset, 'multiplayer', params.difficulty, {
    seed,
    roomCode: code,
  });

  const hostPlayerId = crypto.randomUUID();
  const room: MultiplayerRoom = {
    code,
    hostPlayerId,
    regionId: params.regionId,
    difficulty: params.difficulty,
    status: 'lobby',
    config,
    players: new Map(),
    createdAt: Date.now(),
  };

  room.players.set(hostPlayerId, {
    playerId: hostPlayerId,
    username: params.hostUsername || 'Host Explorer',
    ws: null,
    ready: true,
    session: null,
  });

  getRoomStore().set(code, room);
  return { room, playerId: hostPlayerId };
}

export function serializeRoomPublic(room: MultiplayerRoom) {
  const players = Array.from(room.players.values()).map((p) => ({
    playerId: p.playerId,
    username: p.username,
    ready: p.ready,
    connected: Boolean(p.ws && p.ws.readyState === 1),
    visitedCount: p.session?.path.length ?? 0,
    totalCount: room.config.activeTerritoryIds.length,
    score: p.session?.score ?? 0,
    errors: p.session?.errors ?? 0,
    status: p.session?.status ?? 'ready',
    finishedAt: p.finishedAt ?? null,
  }));

  players.sort((a, b) => {
    if (a.status === 'won' && b.status !== 'won') return -1;
    if (b.status === 'won' && a.status !== 'won') return 1;
    if (a.visitedCount !== b.visitedCount) return b.visitedCount - a.visitedCount;
    return b.score - a.score;
  });

  return {
    code: room.code,
    hostPlayerId: room.hostPlayerId,
    regionId: room.regionId,
    difficulty: room.difficulty,
    status: room.status,
    config: room.config,
    startedAt: room.startedAt ?? null,
    players,
  };
}

export function broadcastRoom(room: MultiplayerRoom, payload: Record<string, unknown>) {
  const msg = JSON.stringify(payload);
  for (const player of room.players.values()) {
    if (player.ws && player.ws.readyState === 1) {
      player.ws.send(msg);
    }
  }
}

export function handleMultiplayerWsConnection(ws: WebSocket) {
  let boundRoom: MultiplayerRoom | null = null;
  let boundPlayerId: string | null = null;

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw)) as {
        type: string;
        code?: string;
        playerId?: string;
        username?: string;
        regionId?: string;
        difficulty?: DifficultyLevel;
        targetId?: string;
      };

      const rooms = getRoomStore();

      if (msg.type === 'create_room') {
        const { room, playerId } = createMultiplayerRoom({
          hostUsername: msg.username || 'Explorer',
          regionId: msg.regionId || 'nigeria-adm1',
          difficulty: msg.difficulty || 'intermediate',
        });
        boundRoom = room;
        boundPlayerId = playerId;
        room.players.get(playerId)!.ws = ws;
        ws.send(
          JSON.stringify({
            type: 'joined',
            playerId,
            room: serializeRoomPublic(room),
          })
        );
        return;
      }

      if (msg.type === 'join_room' && msg.code) {
        const room = rooms.get(msg.code.toUpperCase());
        if (!room) {
          ws.send(JSON.stringify({ type: 'error', message: `Room "${msg.code}" not found.` }));
          return;
        }
        const pid = msg.playerId && room.players.has(msg.playerId) ? msg.playerId : crypto.randomUUID();
        boundRoom = room;
        boundPlayerId = pid;

        const existing = room.players.get(pid);
        if (existing) {
          existing.ws = ws;
        } else {
          const ds = getDatasetById(room.regionId)!;
          room.players.set(pid, {
            playerId: pid,
            username: msg.username || `Challenger-${room.players.size + 1}`,
            ws,
            ready: true,
            session:
              room.status === 'racing'
                ? createInitialSessionState(crypto.randomUUID(), room.config, ds, Date.now())
                : null,
          });
        }

        ws.send(
          JSON.stringify({
            type: 'joined',
            playerId: pid,
            room: serializeRoomPublic(room),
            yourSession: room.players.get(pid)?.session ?? null,
          })
        );
        broadcastRoom(room, { type: 'room_update', room: serializeRoomPublic(room) });
        return;
      }

      if (msg.type === 'start_race' && boundRoom && boundPlayerId) {
        if (boundRoom.hostPlayerId !== boundPlayerId) {
          ws.send(JSON.stringify({ type: 'error', message: 'Only the room host can start the race.' }));
          return;
        }
        const ds = getDatasetById(boundRoom.regionId)!;
        const now = Date.now();
        boundRoom.status = 'racing';
        boundRoom.startedAt = now;
        for (const p of boundRoom.players.values()) {
          p.session = createInitialSessionState(crypto.randomUUID(), boundRoom.config, ds, now);
          p.finishedAt = undefined;
        }
        for (const p of boundRoom.players.values()) {
          if (p.ws && p.ws.readyState === 1) {
            p.ws.send(
              JSON.stringify({
                type: 'race_started',
                room: serializeRoomPublic(boundRoom),
                yourSession: p.session,
              })
            );
          }
        }
        return;
      }

      if (msg.type === 'move' && boundRoom && boundPlayerId && msg.targetId) {
        if (boundRoom.status !== 'racing') return;
        const player = boundRoom.players.get(boundPlayerId);
        if (!player || !player.session) return;
        const ds = getDatasetById(boundRoom.regionId)!;
        const elapsed = Math.max(0, Math.floor((Date.now() - (boundRoom.startedAt ?? Date.now())) / 1000));
        const outcome = applyMove(player.session, ds, msg.targetId, elapsed, Date.now());
        player.session = outcome.state;
        if (outcome.won || outcome.lost) {
          player.finishedAt = Date.now();
        }

        // Check if everyone finished
        const allDone = Array.from(boundRoom.players.values()).every(
          (p) => !p.session || p.session.status === 'won' || p.session.status === 'lost'
        );
        if (allDone) boundRoom.status = 'finished';

        ws.send(
          JSON.stringify({
            type: 'move_result',
            outcome,
            yourSession: player.session,
          })
        );
        broadcastRoom(boundRoom, {
          type: 'room_update',
          room: serializeRoomPublic(boundRoom),
        });
      }
    } catch (err) {
      ws.send(
        JSON.stringify({
          type: 'error',
          message: err instanceof Error ? err.message : 'Invalid multiplayer packet',
        })
      );
    }
  });

  ws.on('close', () => {
    if (boundRoom && boundPlayerId) {
      const p = boundRoom.players.get(boundPlayerId);
      if (p) p.ws = null;
      broadcastRoom(boundRoom, { type: 'room_update', room: serializeRoomPublic(boundRoom) });
    }
  });
}
