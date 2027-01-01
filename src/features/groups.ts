import { type Core, ask } from "../core.ts";
import { ZaloError, invalid, malformed } from "../errors.ts";
import { type Loose, firstText, idOf, isTrue, listOf, numberOf, textOf } from "../json.ts";
import { type Person, readPerson } from "./friends.ts";

const TOGETHER = 50;
/** Only addresses that start like this lead to groups. */
const LINK = /^https:\/\/zalo\.me\/g\/[A-Za-z0-9]+$/;
const ALREADY_THERE = 178;
const NOT_WAITING = 170;
const HAS_TO_WAIT = 240;

export type Role = "owner" | "deputy" | "member";

export interface Member {
  id: string;
  name: string;
  avatar: string;
  role: Role;
}

export interface GroupSettings {
  /** Only those who manage the group may change its name and picture. */
  namesLocked: boolean;
  /** Messages of those who manage the group are marked. */
  adminsMarked: boolean;
  /** Only they may pin something. */
  pinsLocked: boolean;
  /** New members see what was written before. */
  historyShared: boolean;
  /** Whoever wants in has to wait for a yes. */
  joinApproval: boolean;
  notesLocked: boolean;
  pollsLocked: boolean;
  /** Only they may write. */
  writingLocked: boolean;
  /** Only they may see who is in the group. */
  membersHidden: boolean;
}

/** The names of the service. */
const SETTINGS: Record<keyof GroupSettings, string> = {
  namesLocked: "blockName",
  adminsMarked: "signAdminMsg",
  pinsLocked: "setTopicOnly",
  historyShared: "enableMsgHistory",
  joinApproval: "joinAppr",
  notesLocked: "lockCreatePost",
  pollsLocked: "lockCreatePoll",
  writingLocked: "lockSendMsg",
  membersHidden: "lockViewMember",
};
/** These are only kept as they are. */
const OTHERS = ["bannFeature", "dirtyMedia", "banDuration"];

export interface Group {
  id: string;
  name: string;
  avatar: string;
  about: string;
  /** How many are in it. */
  total: number;
  ownerId: string;
  deputyIds: string[];
  /** Of all members, if the service tells. */
  memberIds: string[];
  /** Ours. */
  role: Role;
  settings: GroupSettings;
  createdAt: number;
  raw: unknown;
}

export interface Invitation {
  groupId: string;
  name: string;
  avatar: string;
  /** The name of who has invited us. */
  by: string;
  /** Someone there has to agree first. */
  waits: boolean;
}

export class Groups {
  readonly #core: Core;

  constructor(core: Core) {
    this.#core = core;
  }

  /** The ids of all groups that we are in. */
  async ids(): Promise<string[]> {
    return Object.keys((await ask(this.#core, "group.getlg.v4"))?.gridVerMap ?? {});
  }

  /** All groups that we are in, or those with these ids. Groups that we have left are missing. */
  async list(ids?: string[]): Promise<Group[]> {
    const wanted = ids ?? (await this.ids());
    const found: Group[] = [];
    for (let from = 0; from < wanted.length; from += TOGETHER) {
      // Claiming to know version 0 of every group makes the service send them all.
      const versions = Object.fromEntries(wanted.slice(from, from + TOGETHER).map((id) => [id, 0]));
      const data = await ask(this.#core, "group.getmg-v2", { gridVerMap: JSON.stringify(versions) });
      const left = new Set(listOf(data?.removedsGroup).map(idOf));
      for (const [id, about] of Object.entries(data?.gridInfoMap ?? {})) if (!left.has(id)) found.push(this.#read(id, about));
    }
    return found;
  }

  async get(id: string): Promise<Group> {
    const [group] = await this.list([id]);
    if (!group) throw new ZaloError("rejected", "we are not in this group");
    return group;
  }

  #read(id: string, about: Loose): Group {
    const ownerId = idOf(about?.creatorId) ?? "";
    const deputyIds = listOf(about?.adminIds).flatMap((one) => idOf(one) ?? []);
    const settings = Object.fromEntries(Object.entries(SETTINGS).map(([name, field]) => [name, isTrue(about?.setting?.[field])])) as unknown as GroupSettings;
    return {
      id,
      name: textOf(about?.name) ?? "",
      avatar: textOf(about?.avt) ?? "",
      about: textOf(about?.desc) ?? "",
      total: numberOf(about?.totalMember) ?? 0,
      ownerId,
      deputyIds,
      // Entries are "<user>_<version of the profile>".
      memberIds: listOf(about?.memVerList).map((entry) => String(entry).split("_")[0]!).filter(Boolean),
      role: roleOf(this.#core.session.uid, ownerId, deputyIds),
      settings,
      createdAt: numberOf(about?.createdTime) ?? 0,
      raw: about,
    };
  }

  /** Everyone in a group, with their names. */
  async members(group: string | Group): Promise<Member[]> {
    const about = typeof group === "string" ? await this.get(group) : group;
    const members: Member[] = [];
    for (let from = 0; from < about.memberIds.length; from += TOGETHER) {
      const some = about.memberIds.slice(from, from + TOGETHER);
      const data = await ask(this.#core, "social.group.members", { friend_pversion_map: some.map((id) => `${id}_0`) });
      for (const id of some) {
        const profile = data?.profiles?.[id];
        if (profile) members.push({ id, name: firstText(profile, "displayName", "zaloName") ?? "", avatar: textOf(profile.avatar) ?? "", role: roleOf(id, about.ownerId, about.deputyIds) });
      }
    }
    return members;
  }

  /** Returns the id of the new group, and who could not be added. */
  async create(name: string, userIds: string[]): Promise<{ id: string; failedIds: string[] }> {
    if (!name.trim() || userIds.length === 0) throw invalid("a group wants a name and somebody in it");
    const answer = await ask(this.#core, "group.create.v2", { gname: name.trim(), gdesc: null, members: userIds, membersTypes: userIds.map(() => -1) });
    const id = idOf(answer?.groupId);
    if (!id) throw malformed("the service did not say which group it is");
    return { id, failedIds: failed(answer) };
  }

  /** Returns those who could not be added. */
  async add(group: string, userIds: string[]): Promise<string[]> {
    return failed(await ask(this.#core, "group.invite.v2", { grid: group, members: userIds, memberTypes: userIds.map(() => -1) }));
  }

  /** Takes one person into several groups. Returns what the service answers. Not tried. */
  addToAll(userId: string, groups: string[]): Promise<unknown> {
    return ask(this.#core, "group.invite.multi", { grids: groups, member: userId, memberType: -1 });
  }

  /** Removes one person from several groups. Returns what the service answers. Not tried. */
  removeFromAll(userId: string, groups: string[]): Promise<unknown> {
    return ask(this.#core, "group.kickout.multi", { grids: groups, member: userId });
  }

  /** Returns those who could not be removed. */
  async remove(group: string, userIds: string[]): Promise<string[]> {
    return failed(await ask(this.#core, "group.kickout", { grid: group, members: userIds }));
  }

  /** Removes them, and nobody can let them in again before `unblock`. */
  async block(group: string, userIds: string[]): Promise<void> {
    await ask(this.#core, "group.blockedmems.add", { grid: group, members: userIds });
    // That may have removed them already, which is no failure.
    await this.remove(group, userIds).catch((error) => {
      if (!(error instanceof ZaloError) || error.code !== "rejected") throw error;
    });
  }

  async unblock(group: string, userIds: string[]): Promise<void> {
    await ask(this.#core, "group.blockedmems.remove", { grid: group, members: userIds });
  }

  /** Only for those who manage the group. */
  async blocked(group: string): Promise<Person[]> {
    const found: Person[] = [];
    for (let page = 1; page <= 20; page++) {
      const answer = await ask(this.#core, "group.blockedmems.list", { grid: group, page, count: 50 });
      found.push(...listOf(answer?.blocked_members).flatMap((one) => readPerson(one) ?? []));
      if (!isTrue(answer?.has_more)) break;
    }
    return found;
  }

  async rename(group: string, name: string): Promise<void> {
    if (!name.trim()) throw invalid("a group wants a name");
    await ask(this.#core, "group.updateinfo", { grid: group, gname: name.trim() });
  }

  /** A square JPEG of 640 by 640 pixels. */
  async setAvatar(group: string, jpeg: Uint8Array): Promise<void> {
    const params = { grid: group, avatarSize: 120, clientId: `g${group}${this.#core.session.nextClientId()}`, originWidth: 640, originHeight: 640 };
    await ask(this.#core, "group.upavatar", params, { name: "blob", bytes: jpeg });
  }

  async promote(group: string, userIds: string[]): Promise<void> {
    await ask(this.#core, "group.admins.add", { grid: group, members: userIds });
  }

  async demote(group: string, userIds: string[]): Promise<void> {
    await ask(this.#core, "group.admins.remove", { grid: group, members: userIds });
  }

  /** Makes someone else the owner. */
  async handOver(group: string, userId: string): Promise<void> {
    await ask(this.#core, "group.change-owner", { grid: group, newAdminId: userId });
  }

  /** If silently, only those who manage the group are told. */
  async leave(group: string, silently = false): Promise<void> {
    await ask(this.#core, "group.leave", { grids: [group], silent: silently ? 1 : 0 });
  }

  /** Ends the group for everyone. */
  async dissolve(group: string): Promise<void> {
    await ask(this.#core, "group.disperse", { grid: group });
  }

  /** `why` tells in words of the service what stands against it. */
  async canBecomeCommunity(group: string): Promise<{ can: boolean; why: string }> {
    const data = await ask(this.#core, "group.quota.community", { grId: group });
    return { can: isTrue(data?.canUpgr), why: textOf(data?.error_message_localize) ?? "" };
  }

  /** Makes a community out of a group, for good. */
  async upgradeToCommunity(group: string): Promise<void> {
    await ask(this.#core, "group.upgrade.community", { grId: group });
  }

  async change(group: string, settings: Partial<GroupSettings>): Promise<void> {
    // All of them are sent every time, so the others have to be known.
    const now = ((await this.get(group)).raw as Loose)?.setting;
    const params: Record<string, unknown> = { blocked_members: [], grid: group };
    for (const field of [...Object.values(SETTINGS), ...OTHERS]) params[field] = numberOf(now?.[field]) ?? 0;
    for (const [name, value] of Object.entries(settings)) if (value !== undefined) params[SETTINGS[name as keyof GroupSettings]] = value ? 1 : 0;
    await ask(this.#core, "group.setting.update", params);
  }

  /** The link for joining, or `undefined` if there is none. */
  async link(group: string): Promise<string | undefined> {
    const answer = await ask(this.#core, "group.link.detail", { grid: group });
    return isTrue(answer?.enabled) ? textOf(answer.link) : undefined;
  }

  /** Makes a new link for joining. An older one stops working. */
  async openLink(group: string): Promise<string> {
    const link = textOf((await ask(this.#core, "group.link.new", { grid: group }))?.link);
    if (!link) throw malformed("the service gave no link");
    return link;
  }

  async closeLink(group: string): Promise<void> {
    await ask(this.#core, "group.link.disable", { grid: group });
  }

  /** What a group is like that a link leads to. Only some of its members are told. */
  async lookAtLink(link: string): Promise<Group & { someMembers: Member[] }> {
    const about = await ask(this.#core, "group.link.ginfo", { link: checked(link), avatar_size: 120, member_avatar_size: 120, mpage: 1 });
    const id = idOf(about?.groupId);
    if (!id) throw malformed("the service did not say which group it is");
    const group = this.#read(id, about);
    const someMembers = listOf(about.currentMems).flatMap((one) => {
      const person = readPerson(one);
      return person ? [{ id: person.id, name: person.name, avatar: person.avatar, role: roleOf(person.id, group.ownerId, group.deputyIds) }] : [];
    });
    return { ...group, someMembers };
  }

  /** Says `waiting` if someone there has to agree first. */
  async join(link: string): Promise<"joined" | "waiting"> {
    return joined(ask(this.#core, "group.link.join", { link: checked(link) }));
  }

  /** Those who want in. Only for those who manage the group. */
  async waiting(group: string): Promise<Person[]> {
    const answer = await ask(this.#core, "group.pending-mems.list", { grid: group });
    return listOf(answer?.users).flatMap((one) => readPerson(one) ?? []);
  }

  /** Lets them in, or not. */
  async review(group: string, userIds: string[], isWelcome: boolean): Promise<void> {
    const answer = await ask(this.#core, "group.pending-mems.review", { grid: group, members: userIds, isApprove: isWelcome ? 1 : 0 });
    for (const id of userIds) {
      const code = numberOf(answer?.[id]) ?? 0;
      // Someone else may have been faster.
      if (![0, NOT_WAITING, ALREADY_THERE].includes(code)) throw new ZaloError("rejected", `refused for ${id} with code ${code}`, { serverCode: code });
    }
  }

  /** Into which groups others have invited us. */
  async invitations(): Promise<Invitation[]> {
    const answer = await ask(this.#core, "group.inv-box.list", { mpage: 1, page: 0, invPerPage: 50, mcount: 10, lastGroupId: null, avatar_size: 120, member_avatar_size: 120 });
    return listOf(answer?.invitations).flatMap((one) => {
      const groupId = idOf(one?.groupInfo?.groupId);
      if (!groupId) return [];
      return [{ groupId, name: textOf(one.groupInfo.name) ?? "", avatar: textOf(one.groupInfo.avt) ?? "", by: firstText(one.inviterInfo, "dName", "zaloName") ?? "", waits: isTrue(one.type) }];
    });
  }

  async acceptInvitation(group: string): Promise<"joined" | "waiting"> {
    return joined(ask(this.#core, "group.inv-box.join", { grid: group }));
  }

  /** With `block`, the group cannot invite us again. */
  async declineInvitation(group: string, block = false): Promise<void> {
    await ask(this.#core, "group.inv-box.mdel-inv", { invitations: JSON.stringify([{ grid: group }]), block: block ? 1 : 0 });
  }
}

function roleOf(id: string, ownerId: string, deputyIds: string[]): Role {
  return id === ownerId ? "owner" : deputyIds.includes(id) ? "deputy" : "member";
}

/** The service says yes also if it left out some people, or all of them. */
const failed = (answer: Loose) => listOf(answer?.errorMembers).flatMap((one) => idOf(one) ?? idOf(one?.id) ?? []);

async function joined(answer: Promise<Loose>): Promise<"joined" | "waiting"> {
  try {
    await answer;
  } catch (error) {
    const code = error instanceof ZaloError ? error.serverCode : undefined;
    if (code === HAS_TO_WAIT) return "waiting";
    if (code !== ALREADY_THERE) throw error;
  }
  return "joined";
}

/** Nothing but such links goes to the service. */
function checked(link: string): string {
  if (!LINK.test(link)) throw invalid("a link to a group begins with https://zalo.me/g/");
  return link;
}
