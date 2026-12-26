/**
 * Home Assistant's rooms playing together: with each other, or with this computer or a phone. The sync service
 * keeps them in step (sync-server/playback.mjs), so the music goes on in the rooms with every app closed; here is
 * who plays with whom, and what to tell the rooms so that just the ones chosen do. Pure, one copy for the desktop
 * and the phone.
 */
import type { DeviceCommand, RemoteDevice } from "./syncEngine";

/** What the service says at /health when it can do that. One from before takes the words and does nothing. */
export const ROOM_GROUPS = "room-groups";

/**
 * The rooms playing with the music that stands at `where`, the one whose music it is first: a room (whichever of its
 * group), or a computer or phone, for the rooms along with it.
 */
export function roomsWith(devices: readonly RemoteDevice[], where: string): string[] {
  const leader = devices.find((d) => d.id === where)?.presence.room?.along ?? where;
  const rooms = devices.filter((d) => d.presence.kind === "room");
  return [...rooms.filter((d) => d.id === leader), ...rooms.filter((d) => d.id !== leader && d.presence.room?.along === leader)].map((d) => d.id);
}

/** A room's timing set by hand: how far either way, and how much a step (sync-server/playback.mjs takes no more). */
export const ROOM_AHEAD_MAX_MS = 3000;
export const ROOM_AHEAD_STEP_MS = 100;

export interface RoomStep {
  room: string;
  command: DeviceCommand;
}

export interface RoomPlan {
  /** first, while the music is still where it is */
  before: RoomStep[];
  /** the room the music goes to; null when it stands with one of them already, or here */
  takeTo: string | null;
  /** then these, in this order */
  steps: RoomStep[];
}

/**
 * How just the `chosen` rooms come to play. `here`: with this device (`me`), whose music it is; otherwise by
 * themselves. `musicAt`: the device whose music this one shows and steers, null when it's this one's own.
 */
export function planRooms(devices: readonly RemoteDevice[], { chosen, here, me, musicAt }: { chosen: readonly string[]; here: boolean; me: string; musicAt: string | null }): RoomPlan {
  // The one whose music it is comes last: it's with one of the others by then, and goes on there.
  const leave = (rooms: readonly string[]): RoomStep[] =>
    rooms.filter((id) => !chosen.includes(id)).reverse().map((room) => ({ room, command: { action: "leave" } }));
  const join = (rooms: readonly string[], to: string): RoomStep[] => rooms.map((room) => ({ room, command: { action: "join", to } }));
  if (here) {
    const along = roomsWith(devices, me);
    return { before: [], takeTo: null, steps: [...join(chosen.filter((id) => !along.includes(id)), me), ...leave(along)] };
  }
  // The rooms that have the music now: a group of their own, or along with this device or the one it shows.
  const now = roomsWith(devices, musicAt ?? me);
  const stay = now.filter((id) => chosen.includes(id));
  if (devices.find((d) => d.id === musicAt)?.presence.kind === "room" && (stay.length || !chosen.length)) {
    return { before: [], takeTo: null, steps: [...join(chosen.filter((id) => !now.includes(id)), stay[0]), ...leave(now)] };
  }
  // One that plays along already takes it over, and the others along stay with it; else the first one chosen.
  const first = stay[0] ?? chosen[0] ?? null;
  const come = stay.length ? now : [first];
  return { before: stay.length || !first ? leave(now) : [], takeTo: first, steps: first ? join(chosen.filter((id) => !come.includes(id)), first) : [] };
}
