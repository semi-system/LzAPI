/**
 * Calls: asking for them, answering them and ending them, and the encoded sound and pictures while they go on. Encoding
 * and decoding is up to you. See docs/protocol/calls.md.
 */

import { randomInt } from "node:crypto";
import { EventEmitter } from "node:events";
import type { NextSound } from "../call/order.ts";
import type { Picture } from "../call/picture.ts";
import { Talk } from "../call/talk.ts";
import { type Address, type Meeting, type Relay, Way, publicAddress, written } from "../call/way.ts";
import { type Core, ask } from "../core.ts";
import { ZaloError, invalid, malformed } from "../errors.ts";
import { type Loose, firstText, idOf, listOf, numberOf, unfold } from "../json.ts";
import type { Control } from "../model.ts";
import type { EndpointName } from "../net/caller.ts";

const CODEC = '[{"dynamicFptime":0,"frmPtime":20,"name":"opus/16000/1","payload":112}]';
/** An invitation that is older was meant for somebody who was here then. Nothing rings longer than that. */
const RINGS_FOR = 60_000;
const ACCEPTED = 0;
const BUSY = 1;
const DECLINED = 3;
/** Comes to whoever is called right at the beginning and means nothing. */
const NOT_YET = 5;
/** The state of somebody who takes part in the call of a group. */
const TAKES_PART = 7;
/** With us. More are not let in. */
const MOST_IN_ROOM = 5;
const REMEMBERED = 32;

/** `calling`: nothing rings yet. `connecting`: picked up, but nothing is heard yet. */
export type CallState = "ringing" | "calling" | "connecting" | "talking" | "over";

/**
 * - `hung-up`: by either side, after it had begun
 * - `given-up`: whoever called has given up
 * - `declined`: whoever was called did not want to
 * - `busy`: they were talking to somebody else
 * - `no-answer`
 * - `elsewhere`: another device of ours has taken care of it
 * - `lost`: the connection is gone, or there never was one
 */
export type CallEnd = "hung-up" | "given-up" | "declined" | "busy" | "no-answer" | "elsewhere" | "lost";

/** Somebody in the call of a group. */
export interface Partner {
  /** A short one, which only calls use. */
  id: number;
  /** The usual one, if it is known. */
  userId: string | undefined;
  takesPart: boolean | undefined;
  isSilent: boolean | undefined;
}

export interface CallEvents {
  state: [state: CallState];
  end: [why: CallEnd];
  /**
   * 20 ms of Opus at 16 kHz with one channel, in order and at an even pace. Without `opus` something is missing, and
   * `following` is the packet after it, which may hold a rough copy. `from` is 0 between two, and otherwise the short id.
   */
  sound: [sound: { from: number } & NonNullable<NextSound>];
  /** H.264 in the form of Annex B, in order. After something was lost, the next one is a whole one. */
  picture: [picture: { from: number } & Picture];
  /** The other side cannot read our pictures until `sendPicture` gets a whole one. */
  "want-whole-picture": [];
  /** How much of what we send gets lost, from 0 to 1. */
  loss: [part: number];
  /** They have turned their microphone or camera on or off. */
  microphone: [isOn: boolean];
  camera: [isOn: boolean];
  /** They want to turn a call without pictures into one with them. It is agreed to by `showPictures`. */
  "want-pictures": [];
  /** Who takes part in the call of a group has changed. */
  partners: [partners: Partner[]];
}

/** What the call of a group has beside one between two. */
interface Room {
  groupId: string;
  /** The short id of the group, which goes back as it came. */
  number: number;
  /** Whose call it is. Goes back with everything that we say. */
  host: number;
  /** How often the service wants to hear that we are still there. */
  everyMs: number;
  name: string;
  avatar: string;
  /** Who is who, as the service has told it to whoever begins the call. */
  names: Loose;
}

interface Begun {
  meeting: Meeting;
  isVideo: boolean;
  isIncoming: boolean;
  /** Empty if nobody knows, as in a group. */
  userId: string;
  room?: Room;
  partners?: Partner[];
  /** Those whom we have asked. */
  invited?: string[];
}

export class Call extends EventEmitter<CallEvents> {
  readonly #core: Core;
  readonly #about: Begun;
  readonly #through: Address | undefined;
  readonly #partners = new Map<number, Partner>();
  #way: Way | undefined;
  #talk: Talk | undefined;
  #state: CallState;
  #since = 0;
  #hasRung = false;
  #isTold = false;
  #timers: NodeJS.Timeout[] = [];
  #isMicrophoneOn = true;
  #isCameraOn = false;
  readonly #over: (call: Call) => void;

  /** @internal */
  constructor(core: Core, about: Begun, through: Address | undefined, over: (call: Call) => void) {
    super();
    this.#core = core;
    this.#about = about;
    this.#through = through;
    this.#over = over;
    this.#state = about.isIncoming ? "ringing" : "calling";
    this.#meet(about.partners ?? []);
    this.#timers.push(setTimeout(() => void this.#finish("no-answer"), RINGS_FOR));
  }

  /** The number of the call. */
  get id(): number {
    return this.#about.meeting.call;
  }

  /** Who calls, or whom we call. Empty in the call of a group if nobody knows. */
  get userId(): string {
    return this.#about.userId;
  }

  /** Only in the call of a group. */
  get groupId(): string | undefined {
    return this.#about.room?.groupId;
  }

  get isVideo(): boolean {
    return this.#about.isVideo;
  }

  get isIncoming(): boolean {
    return this.#about.isIncoming;
  }

  get state(): CallState {
    return this.#state;
  }

  /** How long people have talked, in seconds. */
  get seconds(): number {
    return this.#since ? Math.floor((Date.now() - this.#since) / 1000) : 0;
  }

  /** Those in the call of a group, beside us. */
  get partners(): Partner[] {
    return [...this.#partners.values()];
  }

  #step(state: CallState): void {
    if (this.#state === state || this.#state === "over") return;
    this.#state = state;
    this.emit("state", state);
  }

  /** Tells whoever calls that it rings here. Never sent by itself. */
  async ring(): Promise<void> {
    if (!this.isIncoming) throw invalid("this is our own call");
    this.#isTold = true;
    const { room } = this.#about;
    if (room) await this.#sayInRoom("voicecall.group.ringring", { extraData: "", status: ACCEPTED, callType: this.#kind });
    else await this.#say("voicecall.ringring", { callerId: this.userId, status: ACCEPTED });
  }

  /** Picks up. Only now a packet leaves for the relays, whose addresses come from whoever calls. */
  async accept(): Promise<void> {
    if (!this.isIncoming || this.#state !== "ringing") throw invalid("there is nothing to pick up");
    this.#isTold = true;
    this.#stopTimers();
    this.#step("connecting");
    const { meeting, room } = this.#about;
    try {
      const way = await this.#reach();
      if (this.#hasEnded()) return;
      if (room) await this.#sayInRoom("voicecall.group.answer", { extendData: "", codec: "", status: ACCEPTED, callType: this.#kind, groupId: room.number });
      else {
        await this.#say("voicecall.answer", {
          callerId: this.userId, status: ACCEPTED, codec: CODEC, rtpAddress: written(way.relay.sound), rtcpAddress: written(way.relay.reports),
          session_id: meeting.session, extendData: abilities([way.relay], this.isVideo), subCommand: 3,
        });
      }
    } catch (error) {
      await this.#decline(DECLINED).catch(() => {});
      await this.#finish("lost");
      throw error;
    }
    this.#begin();
  }

  async #reach(): Promise<Way> {
    const way = await Way.reach(this.#about.meeting, !this.isIncoming, Boolean(this.#about.room), this.#through);
    if (this.#hasEnded()) way.close();
    else this.#way = way;
    return way;
  }

  #hasEnded(): boolean {
    return this.#state === "over";
  }

  /** Does not want to. `isBusy` tells that we are talking to somebody else. */
  async decline(isBusy = false): Promise<void> {
    if (!this.isIncoming || this.#state !== "ringing") throw invalid("there is nothing to decline");
    this.#isTold = true;
    await this.#decline(isBusy ? BUSY : DECLINED).finally(() => this.#finish("declined"));
  }

  async #decline(status: number): Promise<void> {
    const { meeting, room } = this.#about;
    if (room) return this.#sayInRoom("voicecall.group.answer", { extendData: "", codec: "", status, callType: this.#kind, groupId: room.number });
    const [relay] = meeting.relays;
    await this.#say("voicecall.answer", {
      callerId: this.userId, status, codec: "", rtpAddress: relay ? written(relay.sound) : "", rtcpAddress: relay ? written(relay.reports) : "",
      session_id: meeting.session, extendData: "", subCommand: 3,
    });
  }

  /** Ends the call, whatever it is doing. In a group the others go on. */
  async hangUp(): Promise<void> {
    if (this.#state === "over") return;
    if (this.isIncoming && this.#state === "ringing") return this.decline();
    await this.#finish(this.#talk ? "hung-up" : "given-up", true);
  }

  /** @internal Lets it ring at the other side, once a relay has welcomed us. */
  async call(): Promise<void> {
    this.#isTold = true;
    const { meeting, room, invited = [] } = this.#about;
    try {
      const way = await this.#reach();
      // Nothing rings yet, so there is nobody to tell.
      if (this.#hasEnded()) return;
      if (room) {
        const data = { noiseId: room.names, hostCall: room.host, groupName: room.name, groupAvatar: room.avatar, maxUsers: MOST_IN_ROOM, data: wayTo(way.relay) };
        await askCall(this.#core, "voicecall.group.request", {
          callId: this.id, callType: this.#kind, data: JSON.stringify(data), session: meeting.session, partners: JSON.stringify(invited), groupId: room.groupId,
        });
      } else {
        await this.#say("voicecall.request", {
          calleeId: this.userId, codec: CODEC, session: meeting.session, rtpAddress: written(way.relay.sound), rtcpAddress: written(way.relay.reports),
          extendData: abilities(meeting.relays, this.isVideo, way.reached), subCommand: 3,
        });
      }
      this.#timers.push(setInterval(() => way.keepOpen(), 400));
    } catch (error) {
      await this.#finish("lost");
      throw error;
    }
  }

  /** 1 with pictures. */
  get #kind(): number {
    return this.isVideo ? 1 : 0;
  }

  #say(name: EndpointName, params: Record<string, unknown>): Promise<Loose> {
    return askCall(this.#core, name, { callId: this.id, ...params });
  }

  async #sayInRoom(name: EndpointName, data: Record<string, unknown>): Promise<void> {
    await this.#say(name, { hostCall: this.#about.room!.host, data: JSON.stringify(data) });
  }

  #stopTimers(): void {
    this.#timers.forEach(clearInterval);
    this.#timers = [];
  }

  #begin(): void {
    const way = this.#way;
    if (!way || this.#talk || this.#state === "over") return;
    this.#stopTimers();
    this.#step("connecting");
    const { room, meeting } = this.#about;
    const begin = () => {
      this.#since ||= Date.now();
      this.#step("talking");
    };
    this.#talk = new Talk(way, meeting.us, Boolean(room), {
      sound: (from, sound) => this.emit("sound", { from, ...sound }),
      picture: (from, picture) => this.emit("picture", { from, ...picture }),
      wantsWhole: () => this.emit("want-whole-picture"),
      loss: (part) => this.emit("loss", part),
      heard: begin,
      people: (there) => {
        // The relay knows best who is there.
        const gone = [...this.#partners.keys()].filter((id) => !there.includes(id));
        this.#meet([...gone.map((id) => ({ ...nobody(id), takesPart: false })), ...there.map((id) => ({ ...nobody(id), takesPart: true }))]);
      },
      left: (who) => (who === meeting.us ? void this.#finish("hung-up") : this.#meet([{ ...nobody(who), takesPart: false }])),
      ended: () => void this.#finish("hung-up"),
      lost: () => void this.#finish("lost", true),
    });
    this.#talk.isMuted = !this.#isMicrophoneOn;
    if (room) {
      // The others may all be silent, or not there yet.
      begin();
      this.#timers.push(setInterval(() => void this.#tellRoom("voicecall.group.ping").catch(() => {}), room.everyMs));
    } else way.tellCamera(this.#isCameraOn);
  }

  async #tellRoom(name: "voicecall.group.ping" | "voicecall.group.broadcast"): Promise<void> {
    const { room, meeting } = this.#about;
    await this.#say(name, { hostCall: room!.host, userId: meeting.us, callstate: TAKES_PART, audiostate: this.#isMicrophoneOn ? 0 : 1, videostate: this.#isCameraOn ? 0 : 1 });
  }

  #running(): Talk {
    if (!this.#talk || this.#state === "over") throw invalid("nobody has picked up yet, or it is over");
    return this.#talk;
  }

  /**
   * One frame of Opus: 20 ms at 16 kHz with one channel. Frames wait for their turn, so they may be given all at once.
   * Returns how many ms are waiting. While there are none, silence is sent.
   */
  sendSound(opus: Uint8Array): number {
    return this.#running().sendSound(opus);
  }

  /** Forgets the frames that wait. */
  clearSound(): void {
    this.#running().clearSound();
  }

  /**
   * One picture of H.264 in the form of Annex B, with everything that it takes to read it if it is a whole one. It is sent
   * at once. `timestampMs` counts from any moment. Call `showCamera` before the first one.
   */
  sendPicture(h264: Uint8Array, about: { isWhole: boolean; timestampMs: number; width: number; height: number }): void {
    this.#running().sendPicture(h264, about.isWhole, about.timestampMs, about);
  }

  /** For a decoder that cannot go on. */
  askForWholePicture(from = 0): void {
    this.#running().askForWhole(from);
  }

  /** While the microphone is off, silence is sent. */
  async setMicrophone(isOn: boolean): Promise<void> {
    this.#isMicrophoneOn = isOn;
    if (!this.#talk) return;
    this.#talk.isMuted = !isOn;
    await this.#tellDevices();
  }

  /** Tells the other side whether there are pictures of us. */
  async showCamera(isOn: boolean): Promise<void> {
    this.#running();
    this.#isCameraOn = isOn;
    if (!this.#about.room) this.#way!.tellCamera(isOn);
    await this.#tellDevices();
  }

  async #tellDevices(): Promise<void> {
    if (this.#about.room) await this.#tellRoom("voicecall.group.broadcast");
    // `isOnMic` 1 means that the microphone is off.
    else await this.#say("voicecall.conf", { calleeId: this.userId, isOnCam: this.#isCameraOn ? 1 : 0, isOnMic: this.#isMicrophoneOn ? 0 : 1, data: "" });
  }

  /** Turns a call without pictures into one with them, or agrees when the other side wants that. */
  async showPictures(): Promise<void> {
    this.#onlyTwo();
    await this.#say("voicecall.requestaudio2video", { calleeId: this.userId, toId: this.userId, uidTo: this.userId, status: 1 });
    this.#about.isVideo = true;
  }

  /** Tells the others that what they see now is a screen, or no longer. In groups this was not tried. */
  async tellOfScreen(isScreen: boolean): Promise<void> {
    const { room, meeting } = this.#about;
    if (room) {
      const devices = { audiostate: this.#isMicrophoneOn ? 0 : 1, videostate: this.#isCameraOn ? 1 : 0 };
      await this.#say("voicecall.group.sharescreen", { userId: meeting.us, hostCall: room.host, status: isScreen ? 1 : 0, ...devices, data: "" });
      return;
    }
    await this.#say("voicecall.requestsharescreen", { uidTo: this.userId, status: isScreen ? 1 : 0 });
  }

  /** Lets the other side wait, or goes on. What a phone shows for that is not known. */
  async hold(isHeld: boolean): Promise<void> {
    this.#onlyTwo();
    this.#running().isHeld = isHeld;
    await ask(this.#core, isHeld ? "voicecall.holdreq" : "voicecall.unholdreq", { toId: this.userId });
  }

  #onlyTwo(): void {
    if (this.#about.room) throw invalid("this is only for calls between two");
  }

  /** Asks further people into the call of a group. */
  async add(userIds: string[]): Promise<void> {
    const { room, meeting } = this.#about;
    if (!room || !this.#way) throw invalid("this is only for calls in groups");
    const data = { groupId: room.number, hostCall: room.host, groupName: room.name, groupAvatar: room.avatar, maxUsers: MOST_IN_ROOM, data: wayTo(this.#way.relay) };
    const answer = await this.#say("voicecall.group.adduser", {
      callType: this.#kind, hostCall: room.host, data: JSON.stringify(data), session: meeting.session, partners: JSON.stringify(userIds),
    });
    for (const part of [unfold(answer?.params), answer]) this.#meet(readPartners({ mapNoiseId: part?.noise, partnerInfo: part?.partnerInfo }));
  }

  #meet(told: Partner[]): void {
    let isNew = false;
    for (const partner of told) {
      if (partner.id === this.#about.meeting.us) continue;
      const known = this.#partners.get(partner.id) ?? nobody(partner.id);
      const now = { id: partner.id, userId: partner.userId ?? known.userId, takesPart: partner.takesPart ?? known.takesPart, isSilent: partner.isSilent ?? known.isSilent };
      isNew ||= !this.#partners.has(partner.id) || JSON.stringify(now) !== JSON.stringify(known);
      this.#partners.set(partner.id, now);
    }
    if (isNew) this.emit("partners", this.partners);
  }

  /** @internal What the service tells about this call. */
  hear(news: News): void {
    switch (news.is) {
      case "rings":
        this.#hasRung = true;
        if (!this.isIncoming && this.#state === "calling") this.#step("ringing");
        break;
      case "accepted":
        // Then it was another device of ours.
        if (this.isIncoming) return void (this.#state === "ringing" && this.#finish("elsewhere"));
        this.#way?.choose(news.relay);
        // Nothing is lost if this is: they notice when they hear us.
        this.#say("voicecall.answerack", { calleeId: this.userId, status: ACCEPTED }).catch(() => {});
        this.#begin();
        break;
      case "refused":
        void this.#finish(this.isIncoming ? "elsewhere" : news.isBusy ? "busy" : "declined");
        break;
      case "over":
        void this.#finish(this.#talk ? "hung-up" : this.isIncoming ? "given-up" : "declined");
        break;
      case "microphone":
        this.emit("microphone", news.isOn);
        break;
      case "camera":
        this.emit("camera", news.isOn);
        break;
      case "wants-pictures":
        this.emit("want-pictures");
        break;
      case "partners": {
        const { us } = this.#about.meeting;
        if (this.isIncoming && this.#state === "ringing" && news.partners.some(({ id, takesPart }) => id === us && takesPart !== undefined)) return void this.#finish("elsewhere");
        this.#meet(news.partners);
        const { partners } = this;
        const isAnyone = partners.some(({ takesPart }) => takesPart);
        if (this.#talk) return;
        if (this.isIncoming) {
          if (this.#state === "ringing" && partners.length > 0 && partners.every(({ takesPart }) => takesPart === false)) void this.#finish("given-up");
        } else if (isAnyone) this.#begin();
        else if (partners.filter(({ takesPart }) => takesPart === false).length >= (this.#about.invited?.length ?? 1)) void this.#finish("declined");
      }
    }
  }

  /** `isOurs`: the other side has to be told. */
  async #finish(why: CallEnd, isOurs = why === "no-answer"): Promise<void> {
    if (this.#state === "over") return;
    const wasTalking = this.#talk !== undefined;
    const hadReached = this.#way !== undefined;
    const { seconds } = this;
    this.#stopTimers();
    this.#talk?.close();
    if (isOurs && hadReached) this.#way?.leave();
    this.#way?.close();
    const rang = this.#hasRung || this.#state === "ringing";
    this.#state = "over";
    this.#over(this);
    const { room } = this.#about;
    const told: Promise<unknown>[] = [];
    if (isOurs && !(this.isIncoming && !wasTalking)) {
      if (room && wasTalking) told.push(this.#sayInRoom("voicecall.group.endcall", { status: TAKES_PART, extraData: "", duration: seconds, callType: this.#kind, groupId: room.number }));
      else if (room) told.push(this.#sayInRoom("voicecall.group.cancel", { extraData: "", duration: 0, callType: this.#kind, groupId: room.number }));
      else if (wasTalking) told.push(this.#say("voicecall.endcall", { uidTo: this.userId, status: 3 }));
      else if (hadReached) told.push(this.#say("voicecall.cancel", { callerId: this.userId, callType: 1, status: 0 }));
    }
    const status = this.#result(why, rang);
    // The service writes the message about the call into the conversation of whoever has told it. Nothing is said about calls that we left alone.
    if (this.#isTold && status !== undefined) {
      const { invited = [] } = this.#about;
      if (!room) told.push(ask(this.#core, "voicecall.logendcall", { call_id: this.id, partner_id: this.userId, status, logdata: "{}", duration: seconds, role: !this.isIncoming }));
      else if (!this.isIncoming) told.push(this.#say("voicecall.group.finish", { callType: this.#kind, data: "", duration: seconds, hostCall: room.host, partners: JSON.stringify(invited), status, joinTime: this.#since }));
    }
    // Only now, so that a listener that throws does not leave the other side waiting.
    this.emit("state", "over");
    this.emit("end", why);
    await Promise.allSettled(told);
  }

  /** See "The report" in docs/protocol/calls.md. */
  #result(why: CallEnd, rang: boolean): number | undefined {
    if (this.#since) return 50;
    if (why === "elsewhere") return undefined;
    if (this.isIncoming) return { declined: 160, "given-up": 158, "no-answer": 159 }[why as string] ?? 162;
    if (why === "busy") return 105;
    if (why === "declined") return 106;
    return rang ? 104 : why === "lost" ? undefined : 103;
  }
}

/** What the service tells about a call. */
type News =
  | { is: "invited"; call: number; begun: Begun }
  | { is: "rings"; call: number }
  | { is: "accepted"; call: number; relay: Address | undefined }
  | { is: "refused"; call: number; isBusy: boolean }
  | { is: "over"; call: number }
  | { is: "microphone" | "camera"; call: number; isOn: boolean }
  | { is: "wants-pictures"; call: number }
  | { is: "partners"; call: number; partners: Partner[] };

export class Calls {
  readonly #core: Core;
  readonly #through: Address | undefined;
  readonly #calls = new Map<number, Call>();
  /** Calls of before, because an invitation may come more than once. */
  readonly #past: number[] = [];
  readonly #incoming: (call: Call) => void;

  /** @internal */
  constructor(core: Core, incoming: (call: Call) => void, through?: Address) {
    this.#core = core;
    this.#incoming = incoming;
    this.#through = through;
    core.listen((control) => this.#hear(control));
  }

  /** Calls that ring or go on. */
  get current(): Call[] {
    return [...this.#calls.values()];
  }

  /** Calls a person. Resolves once it is asked for; it rings a moment later. Needs the connection. */
  async start(userId: string, options: { video?: boolean } = {}): Promise<Call> {
    if (!this.#core.link.isRunning) throw invalid("connect first: the answers come over the connection");
    const isVideo = options.video ?? false;
    const wanted = randomInt(1, 2 ** 31);
    const data = await askCall(this.#core, "voicecall.requestcall", { calleeId: userId, callId: wanted, codec: "[]", typeRequest: isVideo ? 3 : 1 });
    const meeting: Meeting = {
      call: short(data?.id) ?? wanted,
      us: short(data?.fromId, data?.callerId) ?? missing(),
      them: short(data?.toId, data?.calleeId) ?? missing(),
      session: firstText(data, "sessId", "session") ?? firstText(data?.callSetting, "session") ?? missing(),
      relays: readRelays(data),
    };
    if (meeting.relays.length === 0) missing();
    return this.#begin({ meeting, isVideo, isIncoming: false, userId });
  }

  /**
   * Calls people of a group. **Experimental:** this was read in the official client, and nobody has tried it with the
   * service. At most four people beside us are let in.
   */
  async startInGroup(groupId: string, userIds: string[], options: { video?: boolean; name?: string; avatar?: string } = {}): Promise<Call> {
    if (!this.#core.link.isRunning) throw invalid("connect first: the answers come over the connection");
    if (userIds.length === 0) throw invalid("nobody is called");
    const { video: isVideo = false, name = "", avatar = "" } = options;
    const wanted = randomInt(1, 2 ** 31);
    const data = { groupAvatar: avatar, groupName: name, groupId, noiseId: groupId, maxUsers: MOST_IN_ROOM, extraData: "" };
    const answer = await askCall(this.#core, "voicecall.group.requestcall", {
      groupId, callId: wanted, typeRequest: isVideo ? 1 : 0, data: JSON.stringify(data), partners: JSON.stringify(userIds),
    });
    const setting = unfold(answer?.callSetting);
    const us = short(answer?.fromId, answer?.hostCall, answer?.callerId, answer?.ownerId) ?? missing();
    const meeting: Meeting = { call: short(answer?.callId, answer?.id) ?? wanted, us, them: 0, session: firstText(setting, "session") ?? missing(), relays: readRelays(setting) };
    if (meeting.relays.length === 0) missing();
    const names = unfold(answer.noise);
    const room: Room = { groupId, number: numberOf(answer.groupId) ?? 0, host: short(answer.hostCall) ?? us, everyMs: every(answer.interval), name, avatar, names };
    return this.#begin({ meeting, isVideo, isIncoming: false, userId: "", room, invited: userIds, partners: readPartners({ mapNoiseId: names, partnerInfo: answer.partnerInfo }) });
  }

  #begin(about: Begun): Call {
    const call = new Call(this.#core, about, this.#through, (call) => {
      this.#calls.delete(call.id);
      this.#past.push(call.id);
      this.#past.splice(0, Math.max(0, this.#past.length - REMEMBERED));
    });
    this.#calls.set(call.id, call);
    // Whoever has asked gets the call first, and hears of everything else as events.
    if (!about.isIncoming) setImmediate(() => void call.call().catch(() => {}));
    return call;
  }

  #hear(control: Control): void {
    if (control.type !== "voip") return;
    const news = readNews(control, this.#core.session.uid);
    if (!news) return;
    if (news.is !== "invited") return this.#calls.get(news.call)?.hear(news);
    if (this.#calls.has(news.call) || this.#past.includes(news.call)) return;
    this.#incoming(this.#begin(news.begun));
  }
}

/** Refused as well if the answer has another `status` than 0. */
async function askCall(core: Core, name: EndpointName, params: Record<string, unknown>): Promise<Loose> {
  const data = unfold(await ask(core, name, params));
  const status = numberOf(data?.status) ?? 0;
  if (status === 0) return data;
  throw new ZaloError("rejected", `the call was refused with status ${status}${data.msg ? `: ${data.msg}` : ""}`, { serverCode: status });
}

const missing = (): never => {
  throw malformed("the service did not say what a call needs");
};

/** The first short id among these. */
function short(...values: Loose[]): number | undefined {
  return values.map(numberOf).find((value) => value !== undefined && value > 0 && value <= 0xffff_ffff);
}

const nobody = (id: number): Partner => ({ id, userId: undefined, takesPart: undefined, isSilent: undefined });

/** What we can do. The official client also tells its own addresses here, for a direct connection. Ours stay with the relay. */
function abilities(relays: Relay[], isVideo: boolean, reached?: { answers: number; ms: number }[]): string {
  const addresses = relays.map(({ sound, reports, kind }) => ({ rtp: written(sound), rtcp: written(reports), rtpIPv6: "", rtcpIPv6: "", tpType: kind }));
  return JSON.stringify({
    callType: isVideo ? 1 : 0, fecTP: 0, gccAudio: 1, gccEarlyCall: 0, gccMode: 1, gccSVLR: 1, maxFT: 60, newZrtc: 1, numServers: reached?.length ?? 0, p2p: [],
    packetMode: 2, platform: 2, sP2P: 0, spTcp: 0, srtcp: 0, srtpMode: 0, supportCallBusy: 1, supportHevcDecode: 0, tpType: 0, serverAddr: addresses,
    video: { codec: [{ name: "h264", payload: 97 }] },
    ...(reached ? { serverResult: addresses.map((address, n) => ({ ...address, recv: reached[n]!.answers, rtt: reached[n]!.ms, spTcp: 0 })) } : { select2side: 1 }),
  });
}

const wayTo = ({ sound, reports }: Relay) =>
  JSON.stringify({ codec: "", extendData: "", rtpAddress: written(sound), rtcpAddress: written(reports), rtpAddressIPv6: "", rtcpAddressIPv6: "" });

/** Every one only once, the one that was chosen first. */
function readRelays(data: Loose): Relay[] {
  const listed = [data?.servers, data?.callSetting?.servers, unfold(data?.extendData)?.serverAddr].flatMap(listOf);
  const relays: Relay[] = [];
  for (const entry of [data, ...listed]) {
    const address = (...names: string[]) => publicAddress(firstText(entry, ...names));
    const sound = address("rtpaddr", "rtp", "rtpIP", "rtpAddress", "rtpSerIp");
    if (!sound || relays.some((relay) => written(relay.sound) === written(sound))) continue;
    relays.push({ sound, reports: address("rtcpaddr", "rtcp", "rtcpIP", "rtcpAddress") ?? sound, kind: numberOf(entry.tpType) ?? 0 });
  }
  return relays;
}

/** Whether whoever calls is likely to be still there. The service tells seconds or milliseconds. */
function isRecent(sent: Loose): boolean {
  const number = numberOf(sent);
  return number !== undefined && Math.abs(Date.now() - (number < 10_000_000_000 ? number * 1000 : number)) <= RINGS_FOR;
}

/** Nobody has seen its unit: whoever says 5000 means the same as 5. */
function every(interval: Loose): number {
  const number = numberOf(interval) ?? 0;
  if (number <= 0) return 10_000;
  return Math.min(Math.max(number < 1000 ? number : number / 1000, 2), 60) * 1000;
}

function readNews({ act, data }: Control, ownId: string): News | undefined {
  if (act.startsWith("group_")) return readRoomNews(act, data, ownId);
  const params = unfold(data?.params);
  const call = short(data?.callId, data?.id);
  if (call === undefined) return undefined;
  switch (act) {
    case "request": {
      const userId = idOf(data.uidN);
      const session = firstText(params, "sessId", "session") ?? firstText(data, "session");
      const [us, them] = [short(data.uidTo, data.toId, data.calleeId), short(data.uidFrom, data.fromId, data.callerId)];
      // Calls that we make on another device are told to us as well.
      if (!userId || userId === ownId || !isRecent(data.ts) || !session || !us || !them) return undefined;
      const kind = numberOf(params?.zrtc_config?.callType) ?? numberOf(data.callType);
      const isVideo = kind === 3 || numberOf(unfold(params?.extendData)?.callType) === 1;
      return { is: "invited", call, begun: { meeting: { call, us, them, session, relays: readRelays(params) }, isVideo, isIncoming: true, userId } };
    }
    case "ring_ring":
      return { is: "rings", call };
    case "answer": {
      const status = numberOf(data.status) ?? ACCEPTED;
      if (status === NOT_YET) return undefined;
      if (status !== ACCEPTED) return { is: "refused", call, isBusy: status === BUSY };
      return { is: "accepted", call, relay: publicAddress(firstText(params, "rtpSerIp", "rtpIP")) };
    }
    case "end_call":
    case "cancel":
      return { is: "over", call };
    case "mute_audio":
    case "onoff_camera": {
      const kind = numberOf(data.type);
      if (kind === undefined) return undefined;
      return act === "mute_audio" ? { is: "microphone", call, isOn: kind === 0 } : { is: "camera", call, isOn: kind !== 0 };
    }
    case "requestaudio2video":
    case "req_audio2video":
    case "audio2video":
    case "switch_video":
      return { is: "wants-pictures", call };
    default:
      return undefined;
  }
}

function readRoomNews(act: string, data: Loose, ownId: string): News | undefined {
  const params = unfold(data?.params);
  const parts = [data, params];
  const call = short(data?.id, data?.callId, params?.id, params?.callId);
  if (call === undefined) return undefined;
  const partners = parts.flatMap(readPartners);
  const who = short(data.fromId, data.userId, params?.userId, params?.fromId);
  const someone = (takesPart: boolean | undefined): Partner[] => {
    const silent = parts.map((part) => numberOf(part?.audioState) ?? numberOf(part?.audiostate)).find((state) => state !== undefined);
    return who === undefined ? [] : [{ id: who, userId: undefined, takesPart, isSilent: silent === undefined ? undefined : silent !== 0 }];
  };
  switch (act) {
    case "group_request": {
      const [host, us] = [short(data.hostCall), short(data.receiverId)];
      const setting = unfold(data.callSetting);
      const session = firstText(setting, "session");
      if (!isRecent(data.ts) || !host || !us || !session) return undefined;
      const from = short(data.fromId) ?? host;
      const userId = partners.find(({ id }) => id === from)?.userId ?? "";
      // From another device of ours.
      if (from === us || userId === ownId) return undefined;
      const room: Room = {
        groupId: idOf(data.groupNoiseId) ?? "", number: numberOf(data.groupId) ?? 0, host, everyMs: every(data.interval),
        name: firstText(data, "groupName") ?? "", avatar: firstText(data, "groupAvatar") ?? "", names: null,
      };
      // 6 for whoever begins it, 1 for whoever is asked.
      const isVideo = [1, 6].includes(numberOf(data.callType) ?? 0);
      const all = [...partners, { ...nobody(from), takesPart: true }];
      return { is: "invited", call, begun: { meeting: { call, us, them: from, session, relays: readRelays(setting) }, isVideo, isIncoming: true, userId, room, partners: all } };
    }
    case "group_cancel":
      return { is: "over", call };
    case "group_ring_ring":
      return { is: "rings", call };
    case "group_answer": {
      const status = numberOf(data.status) ?? ACCEPTED;
      if (status === NOT_YET) return undefined;
      partners.push(...someone(status === ACCEPTED));
      break;
    }
    case "group_end_call":
      partners.push(...someone(false));
      break;
    case "group_broadcast":
      partners.push(...someone(undefined));
      break;
    case "group_add_user":
    case "group_notify":
      break;
    default:
      return undefined;
  }
  return partners.length > 0 ? { is: "partners", call, partners } : undefined;
}

/** Everybody that is named, and what everything but calls knows them by. */
function readPartners(part: Loose): Partner[] {
  const partners = new Map<number, Partner>();
  for (const entry of listOf(unfold(part?.partnerInfo))) {
    const id = short(entry?.userId);
    const silent = numberOf(entry?.audioState);
    // The others are still being called, or nobody knows. Who goes is told in another way.
    if (id) partners.set(id, { id, userId: undefined, takesPart: numberOf(entry.callState) === TAKES_PART ? true : undefined, isSilent: silent === undefined ? undefined : silent !== 0 });
  }
  for (const [key, value] of Object.entries(unfold(part?.mapNoiseId) ?? {})) {
    // Which of both is the short one is not certain, but only one of them fits.
    const [id, userId] = short(key) !== undefined ? [short(key), idOf(value)] : [short(value), idOf(key)];
    if (id && userId) partners.set(id, { ...(partners.get(id) ?? nobody(id)), userId });
  }
  return [...partners.values()];
}
