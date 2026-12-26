/**
 * The music on just the devices chosen under Devices: this computer, speakers it plays to, or another device with
 * Songsta, each together with rooms of Home Assistant, or rooms by themselves. It stays one stream: the rooms play
 * the same songs from the sync service, in step (lib/roomGroups.ts, sync-server/playback.mjs).
 */
import { useDeviceNames } from "../stores/deviceNames";
import { setPlayHook, usePlayer } from "../stores/player";
import { useUI } from "../stores/ui";
import type { Track } from "../types";
import { castTo, joinCast, leaveCast, stopCasting, useCast, type CastDevice } from "./cast";
import { isAround, otherDevices, useHomeSync } from "./homeSync";
import { T } from "./i18n";
import { planRooms, ROOM_GROUPS, roomsWith, type RoomPlan, type RoomStep } from "./roomGroups";
import type { RemoteDevice } from "./syncEngine";
import { startZoneOn, useZones, zoneLeave } from "./zones";

export interface DeviceChoice {
  /** this computer's own speakers */
  here: boolean;
  /** speakers on the network, played to from here (this computer is silent then) */
  speakers: CastDevice[];
  /** another device with Songsta */
  other: string | null;
  /** Home Assistant's rooms */
  rooms: string[];
}

const toast = (message: string, kind: "info" | "error" = "info"): void => useUI.getState().toast(message, kind);
const around = (): RemoteDevice[] => useHomeSync.getState().others.filter(isAround);
const loaded = (): boolean => {
  const { queue, index } = usePlayer.getState();
  return !!queue[index];
};

/** Whether the sync service can keep rooms in step with others; an older one takes the words and does nothing. */
const canGroup = (): boolean => useHomeSync.getState().service?.features?.includes(ROOM_GROUPS) ?? false;

/** A room by where it is (by its speaker, where there are two), another device by its own name. */
export function deviceName(id: string): string {
  const { others } = useHomeSync.getState();
  const presence = others.find((d) => d.id === id)?.presence;
  const room = presence?.room;
  const alone = !!room?.area && !others.some((d) => d.id !== id && d.presence.room?.area === room.area);
  return (alone ? room.area : room?.player) || presence?.name || id;
}

/** Where the music that this computer plays, or shows, is heard now. */
export function playingOn(): DeviceChoice {
  const { followed, deviceId } = useHomeSync.getState();
  const cast = useCast.getState();
  if (followed) return { here: false, speakers: [], other: followed.kind === "room" ? null : followed.id, rooms: roomsWith(around(), followed.id) };
  const rooms = roomsWith(around(), deviceId);
  if (cast.active) return { here: false, speakers: cast.devices.filter((d) => isOn(d.id)), other: null, rooms };
  return { here: loaded(), speakers: [], other: null, rooms };
}

const isOn = (id: string): boolean => {
  const { active, members } = useCast.getState();
  return active?.id === id || members.some((m) => m.id === id);
};

function namesOf({ here, speakers, other, rooms }: DeviceChoice, thisComputer = T("This computer")): string {
  const { names } = useDeviceNames.getState();
  return [...(here ? [thisComputer] : []), ...speakers.map((d) => names[d.id] ?? d.name), ...(other ? [other] : []).map(deviceName), ...rooms.map(deviceName)].join(" + ");
}

/** Whether these can play together at all; says why not. */
function possible({ here, speakers, other, rooms }: DeviceChoice): boolean {
  if (rooms.length + (here || speakers.length || other ? 1 : 0) < 2 || !rooms.length || canGroup()) return true;
  toast(T("Your sync service can't do that yet: it needs its update"), "error");
  return false;
}

/** Speakers on the network with this computer's music: just these. */
async function playOnSpeakers(speakers: CastDevice[]): Promise<boolean> {
  // One with music of its own gives that up.
  for (const zone of useZones.getState().zones) for (const m of zone.members) if (speakers.some((d) => d.id === m.id)) await zoneLeave(zone.id, m.id);
  const before = useCast.getState();
  if (speakers.some((d) => isOn(d.id))) {
    for (const d of speakers) if (!isOn(d.id)) await joinCast(d);
    for (const id of new Set([...before.members.map((m) => m.id), ...(before.active ? [before.active.id] : [])])) if (!speakers.some((d) => d.id === id)) await leaveCast(id);
    return true;
  }
  const [first, ...rest] = speakers;
  // The device being followed plays on until the speaker answers, and this computer stays silent on the way.
  await castTo(first, useHomeSync.getState().followed ? () => otherDevices.takeHere(false) : undefined);
  if (useCast.getState().active?.id !== first.id) return false;
  for (const d of rest) await joinCast(d);
  return true;
}

const unreachable = (id: string): false => {
  toast(T("{name} can't be reached right now", { name: deviceName(id) }), "error");
  return false;
};

/** The rooms' part: who comes along, who leaves. Answers those that couldn't come, and says so. */
async function tellRooms(steps: readonly RoomStep[]): Promise<string[]> {
  const joins = steps.filter((s) => s.command.action === "join");
  const heard = await Promise.all(joins.map((s) => otherDevices.ask(s.room, s.command)));
  const without = joins.filter((_, i) => heard[i] !== null && heard[i] !== "done").map((s) => s.room);
  for (const id of without) toast(T("{name} can't play along", { name: deviceName(id) }), "error");
  // The one whose music it was goes last (planRooms): it's with one of the others then.
  for (const s of steps) if (s.command.action === "leave") await leaveRoom(s.room);
  return without;
}

const planFor = (choice: DeviceChoice): RoomPlan => {
  const { followed, deviceId } = useHomeSync.getState();
  return planRooms(around(), {
    chosen: choice.rooms,
    here: choice.here || !!choice.speakers.length || !!choice.other,
    me: choice.other ?? deviceId,
    musicAt: followed?.id ?? null,
  });
};

/** The music that's on now, on just these devices; `list` starts there in its place. */
export async function playTogether(choice: DeviceChoice, list?: { tracks: Track[]; start: number }): Promise<void> {
  const { here, speakers, other, rooms } = choice;
  let without: string[] = [];
  if (!possible(choice)) return;
  if (!list && !loaded() && (other || rooms.length)) return toast(T("Nothing to send: start a song first"), "error");
  /** On another device: that one's from here on, with the list or the music that's on now. */
  const sendTo = async (id: string): Promise<boolean> => {
    if (useCast.getState().active) void stopCasting(false);
    return (await (list ? otherDevices.playOn(id, list.tracks, list.start) : otherDevices.sendTo(id))) || unreachable(id);
  };
  const playList = (): void => {
    if (list) usePlayer.getState().playQueue(list.tracks, list.start);
  };

  if (!here && !speakers.length && !other) {
    const plan = planFor(choice);
    await tellRooms(plan.before);
    if (plan.takeTo && !(await sendTo(plan.takeTo))) return;
    without = await tellRooms(plan.steps);
    if (!plan.takeTo) playList();
  } else {
    const { followed } = useHomeSync.getState();
    let started = false;
    if (other) {
      if (followed?.id !== other) {
        if (!(await sendTo(other))) return;
        started = true;
      }
    } else {
      // Another list: quiet until everyone's there, then it starts everywhere at once.
      if (list && followed) otherDevices.takeHere(false);
      else if (list) usePlayer.getState().setPlaying(false);
      if (speakers.length) {
        if (!(await playOnSpeakers(speakers))) return;
      } else if (followed && !list) otherDevices.takeHere();
      else if (useCast.getState().active) await stopCasting(!list);
    }
    // What the rooms go by, before they hear that they play along.
    if (rooms.length && !other) await otherDevices.sayNow();
    without = await tellRooms(planFor(choice).steps);
    if (!started) playList();
  }
  const heardIn = { ...choice, rooms: rooms.filter((id) => !without.includes(id)) };
  if (heardIn.rooms.length || other) toast(T("Playing on {name}", { name: namesOf(heardIn, T("this computer")) }));
}

/** One more room for the music that's on. */
export async function joinRoom(id: string): Promise<void> {
  if (!canGroup()) return toast(T("Your sync service can't do that yet: it needs its update"), "error");
  const { followed, deviceId } = useHomeSync.getState();
  await tellRooms([{ room: id, command: { action: "join", to: followed?.id ?? deviceId } }]);
}

/** A room plays along no more. The music that was its own goes on in the next one, and this computer shows it there. */
export async function leaveRoom(id: string): Promise<void> {
  const next = useHomeSync.getState().others.find((d) => d.id === id)?.presence.room?.with?.[0];
  if (next && useHomeSync.getState().followed?.id === id) otherDevices.showNext(next);
  await otherDevices.ask(id, { action: "leave" });
}

/** The music goes to one place only: the rooms along with this computer stop. */
export function leaveAllRooms(): void {
  for (const id of roomsWith(around(), useHomeSync.getState().deviceId)) void otherDevices.ask(id, { action: "leave" });
}

/** The next song or list asked for anywhere in the app plays on these; null: never mind. */
export function pickMusicFor(choice: DeviceChoice | null): void {
  if (!choice) {
    setPlayHook(null);
    useZones.setState({ pickingFor: null });
    return;
  }
  if (!possible(choice)) return;
  const names = namesOf(choice, T("this computer"));
  // Speakers beside the music that's on elsewhere get theirs apart from it (lib/zones.ts). Anything else is that music, changed.
  const now = playingOn();
  const all = [...now.speakers.map((d) => d.id), ...now.rooms, ...(now.other ? [now.other] : []), ...(now.here ? ["here"] : [])];
  const apart = !choice.here && !choice.other && !choice.rooms.length && !(all.length > 0 && all.every((id) => choice.speakers.some((d) => d.id === id)));
  useZones.setState({ pickingFor: names });
  setPlayHook((tracks, start) => {
    pickMusicFor(null);
    void (apart ? startZoneOn(choice.speakers, tracks, start) : playTogether(choice, { tracks, start }));
    return true;
  });
  toast(`${T("Choose a song or list: it plays on")} ${names}.`);
}
