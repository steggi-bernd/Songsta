/**
 * Home Assistant's rooms with the music of this phone, of the speakers it plays to, or of the device it shows: who
 * comes along and who leaves (src/lib/roomGroups.ts). The sync service keeps them in step (sync-server/playback.mjs).
 */
import { planRooms, ROOM_GROUPS, roomsWith, T, type RemoteDevice, type RoomStep, type Track } from "../shared";
import { useSync } from "../sync";
import { isAround, useDevices } from "./devices";
import { askDevice, ownDeviceId, sayWhereThisPhoneIs, setPlayHook, showNext, usePlayer } from "./player";
import { toast } from "./popups";
import { deviceName, leaveSpeakers, moveMusicToMany, startOwnMusicOn, THIS_PHONE, useZones, type FoundDevice } from "./zones";

/** A list to start: where it comes from is what the player says it plays from. */
export interface PlayList {
  tracks: Track[];
  start?: number;
  shuffle?: boolean;
  context?: string;
  source?: string | null;
}

export interface DeviceChoice {
  /** this phone, and speakers it plays to */
  devices: FoundDevice[];
  /** another device with Songsta */
  other: string | null;
  /** Home Assistant's rooms */
  rooms: string[];
}

const around = (): RemoteDevice[] => useDevices.getState().others.filter(isAround);
const mainZone = () => useZones.getState().zones.find((z) => z.main);

/** Whether the sync service can keep rooms in step with others; an older one takes the words and does nothing. */
function canGroup(): boolean {
  if (useSync.getState().service?.features?.includes(ROOM_GROUPS)) return true;
  toast(T("Your sync service can't do that yet: it needs its update"), true);
  return false;
}

/** A room by where it is (by its speaker, where there are two), another device by its own name. */
export function roomName(id: string): string {
  const { others } = useDevices.getState();
  const presence = others.find((d) => d.id === id)?.presence;
  const room = presence?.room;
  const alone = !!room?.area && !others.some((d) => d.id !== id && d.presence.room?.area === room.area);
  return (alone ? room.area : room?.player) || presence?.name || id;
}

/** The rooms with the music that this phone plays, or shows; the one whose music it is first. */
export const roomsOn = (others: readonly RemoteDevice[], remote: string | undefined): string[] => roomsWith(others.filter(isAround), remote ?? ownDeviceId());

/** The rooms along with the music this phone plays or shows, by name, beside the device it's on: "Küche + Bad". */
export function useRoomsAlong(): string {
  const remote = usePlayer((s) => s.remote?.id);
  return useDevices((s) => roomsOn(s.others, remote).filter((id) => id !== remote).map(roomName).join(" + "));
}

/** Where the music that this phone plays, or shows, is heard now. */
export function playingOn(): DeviceChoice {
  const { remote, queue, index } = usePlayer.getState();
  const rooms = roomsOn(useDevices.getState().others, remote?.id);
  if (remote) return { devices: [], other: remote.kind === "room" ? null : remote.id, rooms };
  const main = mainZone();
  const { found } = useZones.getState();
  if (main) return { devices: [...found, THIS_PHONE].filter((d) => main.members.some((m) => m.id === d.id)), other: null, rooms };
  return { devices: queue[index] ? [THIS_PHONE] : [], other: null, rooms };
}

/** "Dieses Handy + Küche"; `thisPhone` as it reads inside a sentence. */
export const namesOf = ({ devices, other, rooms }: DeviceChoice, thisPhone = T("This phone")): string =>
  [...devices.map((d) => (d.id === THIS_PHONE.id ? thisPhone : deviceName(d))), ...(other ? [roomName(other)] : []), ...rooms.map(roomName)].join(" + ");

/** "Läuft auf diesem Handy + Küche": the phone has a sentence of its own, a bare name doesn't fit in there. */
function playingOnLine({ devices, other, rooms }: DeviceChoice): string {
  const rest = namesOf({ devices: devices.filter((d) => d.id !== THIS_PHONE.id), other, rooms });
  if (!devices.some((d) => d.id === THIS_PHONE.id)) return T("Playing on {name}", { name: rest });
  return [T("Playing on this phone"), rest].filter(Boolean).join(" + ");
}

function possible({ devices, other, rooms }: DeviceChoice): boolean {
  return !rooms.length || rooms.length + (devices.length || other ? 1 : 0) < 2 || canGroup();
}

/** The rooms' part: who comes along, who leaves. Answers those that couldn't come, and says so. */
async function tellRooms(steps: readonly RoomStep[]): Promise<string[]> {
  const joins = steps.filter((s) => s.command.action === "join");
  const heard = await Promise.all(joins.map((s) => askDevice(s.room, s.command)));
  const without = joins.filter((_, i) => heard[i] !== null && heard[i] !== "done").map((s) => s.room);
  if (without.length) toast(T("{name} can't play along", { name: without.map(roomName).join(" + ") }), true);
  for (const s of steps) if (s.command.action === "leave") await leaveRoom(s.room);
  return without;
}

/** Once the player is silent; it says so a moment after it's told to. */
function silent(): Promise<void> {
  if (!usePlayer.getState().isPlaying) return Promise.resolve();
  return new Promise((done) => {
    const end = (): void => {
      off();
      clearTimeout(timer);
      done();
    };
    const off = usePlayer.subscribe((s) => {
      if (!s.isPlaying) end();
    });
    const timer = setTimeout(end, 600);
  });
}

/** The music that's on now, on just these devices; with `list` those songs start there instead. */
export async function playTogether(choice: DeviceChoice, list?: PlayList): Promise<void> {
  const { devices, other, rooms } = choice;
  if (!possible(choice)) return;
  if (!list && !usePlayer.getState().queue.length) return toast(T("Nothing to send: start a song first"));
  const planned = () =>
    planRooms(around(), { chosen: rooms, here: !!devices.length || !!other, me: other ?? ownDeviceId(), musicAt: usePlayer.getState().remote?.id ?? null });
  /** On another device: that one's from here on, with the list or the music that's on now. */
  const sendTo = async (id: string): Promise<boolean> => {
    const sent = list ? usePlayer.getState().playOn(id, list.tracks, list.start ?? 0) : await usePlayer.getState().sendTo(id);
    if (sent) leaveSpeakers();
    else toast(T("{name} can't be reached right now", { name: roomName(id) }));
    return sent;
  };
  const playList = (): void => {
    if (list) usePlayer.getState().playTracks(list.tracks, list.start ?? 0, list.context ?? "", list.shuffle, list.source);
  };

  let without: string[];
  if (!devices.length && !other) {
    const plan = planned();
    await tellRooms(plan.before);
    if (plan.takeTo && !(await sendTo(plan.takeTo))) return;
    without = await tellRooms(plan.steps);
    if (!plan.takeTo) playList();
  } else {
    let started = false;
    if (other) {
      if (usePlayer.getState().remote?.id !== other) {
        if (!(await sendTo(other))) return;
        started = true;
      }
    } else {
      if (usePlayer.getState().remote) usePlayer.getState().takeHere();
      // Another list: quiet until everyone's there, then it starts everywhere at once.
      if (list && usePlayer.getState().playWhenReady) {
        usePlayer.getState().toggle();
        // Or the rooms would come in with the song that was on, for the moment until the new one.
        await silent();
      }
      await moveMusicToMany(devices);
      // What the rooms go by, before they hear that they play along.
      if (rooms.length) await sayWhereThisPhoneIs();
    }
    without = await tellRooms(planned().steps);
    if (!started) playList();
  }
  const heardIn = { ...choice, rooms: rooms.filter((id) => !without.includes(id)) };
  if (heardIn.rooms.length || other) toast(playingOnLine(heardIn));
}

/** One more room for the music that's on. */
export async function joinRoom(id: string): Promise<void> {
  if (!canGroup()) return;
  await tellRooms([{ room: id, command: { action: "join", to: usePlayer.getState().remote?.id ?? ownDeviceId() } }]);
}

/** A room plays along no more. The music that was its own goes on in the next one, and this phone shows it there. */
export async function leaveRoom(id: string): Promise<void> {
  const next = useDevices.getState().others.find((d) => d.id === id)?.presence.room?.with?.[0];
  if (next && usePlayer.getState().remote?.id === id) showNext(next);
  await askDevice(id, { action: "leave" });
}

/** The music goes to one place only: the rooms along with this phone stop. */
export function leaveAllRooms(): void {
  for (const id of roomsWith(around(), ownDeviceId())) void askDevice(id, { action: "leave" });
}

/** Whether this choice is for music apart from what's on: speakers beside it, with none of the devices that have it all taken along. */
function isApart({ devices, other, rooms }: DeviceChoice): boolean {
  if (other || rooms.length || devices.some((d) => d.id === THIS_PHONE.id)) return false;
  const now = playingOn();
  const all = [...now.devices.map((d) => d.id), ...now.rooms, ...(now.other ? [now.other] : [])];
  return !(all.length > 0 && all.every((id) => devices.some((d) => d.id === id)));
}

/** These songs on the chosen devices: speakers beside the music that's on get theirs apart from it, anything else is that music, changed. */
export function startOn(choice: DeviceChoice, list: PlayList): void {
  if (isApart(choice)) void startOwnMusicOn(choice.devices, list.tracks, list.start, list.shuffle);
  else void playTogether(choice, list);
}

/** The next song or list asked for anywhere in the app plays on these. */
export function pickMusicOn(choice: DeviceChoice): void {
  if (!possible(choice)) return;
  useZones.setState({ pickingFor: { ...THIS_PHONE, id: "chosen", name: namesOf(choice, T("this phone")) } });
  setPlayHook((tracks, start, shuffle, context, source) => {
    useZones.setState({ pickingFor: null });
    setPlayHook(null);
    startOn(choice, { tracks, start, shuffle, context, source });
    return true;
  });
}
