/**
 * Endpoints that the contract of Semlz lacks, as they were read in the official client for computers on 2026-12-31.
 * Those that were tried since then are in `TRIED`. Writes `contract/client/<service>/<name>.json` in the form of the other samples.
 */

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { nameOf } from "./names.ts";

const ID = "1000000000000000012";
const GROUP = "1000000000000000200";
const TEXT = "<text 12>";
const IMEI = "<text 69>";
const MS = 1700000000123;
const S = 1700000123;

interface More {
  optional?: string[];
  notes?: string[];
  /** What came back when it was tried. */
  answer?: unknown;
  /** A POST whose parameters are in the address. */
  inQuery?: true;
  irreversible?: true;
}
type Entry = [method: "GET" | "POST", path: string, what: string, params: unknown, more?: More];

const conversationToDelete = { conver: { ownerId: ID, cliMsgId: String(MS), globalMsgId: ID } };
const conver = "What `conver` looks like was not seen; other clients name the last message there.";
const product = { product_name: TEXT, price: "1000", description: TEXT, product_photos: ["https://x.zdn.vn/x.jpg"], catalog_id: ID, currency_unit: "₫" };
const autoReply = { cliLang: "vi", enable: true, content: TEXT, startTime: MS, endTime: MS, recurrence: ["RRULE:FREQ=DAILY;"], scope: 0, uids: [ID] };
const recurrence = "`recurrence` is a list of rules. What the official client writes as its default was not seen, only that there is one.";

const sharedList = { items: [{ id: 1000000000070, type: "file", previewThumb: null, checksum: "<text 32>", tWidth: 0, tHeight: 0, fType: 1, fdata: "", src_url: "https://x.zdn.vn/x", thumb_url: "", created_time: MS, owner_id: ID, group_id: GROUP, owner_name: TEXT, global_msg_id: 1000000000071, client_msg_id: MS, file_size: 1024, file_name: "<text 9>" }], isLimitPermission: false, last_id: 1000000000070, has_more: 0 };

const all: Record<string, Entry[]> = {
  alias: [["GET", "/api/alias/list/v2", "The names that we gave to friends, in pages", { page: 1, count: 20, src: -1, imei: IMEI }, { optional: ["src"] }]],
  ai_features: [
    ["GET", "/api/aifeatures/translate/v1/setting", "Which conversations are translated by themselves", {}],
    ["POST", "/api/aifeatures/translate/v1/setting", "Changes whether a conversation is translated by itself", { threadId: ID, type: 0, suggest: 1, auto: 1, srcLang: "en", desLang: "vi" }, { optional: ["suggest", "auto", "srcLang", "desLang"], notes: ["`type` is 1 for a group."] }],
    ["POST", "/api/aifeatures/translate/v1/suggest", "Asks whether a text is worth translating", { reqId: "pcw_1", threadId: ID, type: 0, srcLang: "en", desLang: "vi", msg: { text: TEXT } }, { notes: ["The result comes over the socket as `suggest_translate_resp`."] }],
    ["POST", "/api/aifeatures/translate/v1/auto", "Translates several messages at once", { reqId: "pcw_1", threadId: ID, type: 0, srcLang: "en", desLang: "vi", msgs: [{ text: TEXT, metadata: { cmi: String(MS), gmi: ID } }] }, { notes: ["At most 50. The result comes over the socket as `translate_incoming_resp`."] }],
  ],
  auto_reply: [
    ["GET", "/api/autoreply/list", "The automatic answers of a business", { version: 0, cliLang: "vi" }, { notes: ["The answer has `item`, a list, and `version`."] }],
    ["POST", "/api/autoreply/create", "Adds an automatic answer", autoReply, { inQuery: true, notes: [recurrence] }],
    ["POST", "/api/autoreply/update", "Changes an automatic answer", { ...autoReply, id: 1 }, { inQuery: true, notes: [recurrence] }],
    ["POST", "/api/autoreply/delete", "Removes an automatic answer", { cliLang: "vi", id: 1 }, { inQuery: true, irreversible: true }],
  ],
  catalog: [
    ["POST", "/api/prodcatalog/catalog/register", "Switches the catalogues of a business on or off", { enable: 1 }],
    ["POST", "/api/prodcatalog/catalog/list", "The catalogues of a business", { version_list_catalog: 0, limit: 20, last_product_id: -1, page: 0 }, { notes: ["Pages count from 0. The answer has `items`, `has_more` and `version`."] }],
    ["POST", "/api/prodcatalog/catalog/create", "Adds a catalogue", { catalog_name: TEXT, catalog_photo: "" }, { optional: ["catalog_photo"], notes: ["The answer has `item` and `version_ls_catalog`."] }],
    ["POST", "/api/prodcatalog/catalog/update", "Changes a catalogue", { catalog_id: ID, catalog_name: TEXT }],
    ["POST", "/api/prodcatalog/catalog/delete", "Removes a catalogue", { catalog_id: ID }, { irreversible: true }],
    ["POST", "/api/prodcatalog/product/list", "The products of a catalogue", { catalog_id: ID, limit: 100, version_catalog: 0, last_product_id: "-1", page: 0 }, { notes: ["Pages count from 0. The answer has `items`, `has_more` and `version`. The next page wants the `product_id` of the first item of the one before."] }],
    ["POST", "/api/prodcatalog/product/view", "One product", { product_id: ID }],
    ["POST", "/api/prodcatalog/product/create", "Adds a product", { ...product, create_time: MS }, { notes: ["`price` is text, and may be empty. Photos are addresses from `product.upload.photo`."] }],
    ["POST", "/api/prodcatalog/product/update", "Changes a product", { ...product, product_id: ID, create_time: MS }],
    ["POST", "/api/prodcatalog/product/delete", "Removes a product", { product_id: ID, catalog_id: ID }, { irreversible: true }],
    ["POST", "/api/prodcatalog/product/mdelete", "Removes several products", { product_ids: [ID], catalog_id: ID }, { irreversible: true }],
  ],
  zimsg: [
    ["POST", "/api/transfer/card", "Sends a bank account as a card", { binBank: 970436, numAccBank: "0123456789", nameAccBank: TEXT, cliMsgId: MS, tsMsg: MS, destUid: ID, destType: 0 }, { notes: ["`binBank` is the number of the bank from `transfer.conf`. `destType` is taken to be 1 for a group and 0 for a person, as elsewhere."] }],
    ["GET", "/api/transfer/conf", "The banks that are known", null],
    ["GET", "/api/transfer/list", "The bank accounts that we have saved", { page: 0, limit: 10 }, { notes: ["Pages count from 0."] }],
    ["POST", "/api/transfer/create", "Saves a bank account", { bin: 970436, bank_number: "0123456789", holder_name: TEXT, language: "vi" }],
    ["POST", "/api/transfer/update", "Changes a saved bank account", { account_id: 1, bin: 970436, bank_number: "0123456789", holder_name: TEXT, language: "vi" }],
    ["POST", "/api/transfer/delete", "Removes a saved bank account", { account_id: 1, is_default: false, language: "vi" }, { irreversible: true }],
  ],
  aext: [["GET", "/api/devices/linked", "The devices on which the account is signed in", { imei: IMEI }]],
  auth: [["POST", "/api/v2/login/logOut", "Ends this session", { time: S, imei: IMEI, computer_name: "PC", language: "vi" }, { irreversible: true, notes: ["The unit of `time` was not seen; other requests of the kind use seconds."] }]],
  chat: [
    ["POST", "/api/message/deliveredv2", "Tells that messages have arrived", { msgInfos: `{"seen":0,"data":[{"cmi":"${MS}","gmi":"${ID}","si":"${ID}","di":"0","mt":"webchat","st":-1,"at":-1,"cmd":-1,"ts":"${MS}"}]}` }, { notes: ["At most 50 at once."] }],
    ["POST", "/api/message/deleteconver", "Deletes a whole conversation at the service, for us", { toid: ID, cliMsgId: MS, ...conversationToDelete, onlyMe: 1, imei: IMEI }, { irreversible: true, notes: [conver] }],
    ["GET", "/api/message/fetchImportant", "Messages that were marked as important", { limit: 50, uid: ID, newestId: ID, lastId: ID }, { optional: ["newestId", "lastId"], notes: ["One of `newestId` and `lastId` has to be there. A trial without them on 2026-12-28 was refused with 114."] }],
    ["POST", "/api/message/contact", "Sends the card of an official account", { toId: ID, qrCodeUrl: "https://x.zdn.vn/x.jpg", oaShortLink: "https://x.zalo.me/x", clientId: MS, contactId: ID }],
  ],
  group: [
    ["POST", "/api/group/contact", "Sends the card of an official account to a group", { grid: GROUP, visibility: 0, qrCodeUrl: "https://x.zdn.vn/x.jpg", oaShortLink: "https://x.zalo.me/x", clientId: MS, contactId: ID }],
    ["POST", "/api/group/deliveredv2", "Tells that messages of a group have arrived", { msgInfos: `{"seen":0,"data":[{"cmi":"${MS}","gmi":"${ID}","si":"${ID}","di":"${GROUP}","mt":"webchat","st":-1,"at":-1,"cmd":-1,"ts":"${MS}"}],"grid":"${GROUP}"}`, imei: IMEI }],
    ["POST", "/api/group/deleteconver", "Deletes the whole conversation of a group at the service, for us", { grid: GROUP, cliMsgId: MS, ...conversationToDelete, onlyMe: 1, imei: IMEI }, { irreversible: true, notes: [conver] }],
    ["GET", "/api/group/getlg/e2ee", "The encrypted groups", null],
    ["GET", "/api/group/inv-box/inv-info", "An invitation to a group", { grId: GROUP, mcount: 10, mpage: 1 }],
    ["GET", "/api/group/invite/multi", "Invites one person to several groups", { grids: [GROUP], member: ID, memberType: -1, srcInteraction: 0, clientLang: "vi" }, { optional: ["srcInteraction"] }],
    ["GET", "/api/group/kickout/multi", "Removes one person from several groups", { grids: [GROUP], member: ID, srcInteraction: 0 }, { optional: ["srcInteraction"], irreversible: true }],
    ["GET", "/api/group/quota/members-comm", "Whether a person can still join a community", { language: "vi", grId: GROUP, uid: ID }],
    ["GET", "/api/group/upgrade/community", "Makes a community out of a group, for good", { grId: GROUP, language: "vi" }, { irreversible: true }],
  ],
  friend: [
    ["GET", "/api/friend/search/by-user-name", "Finds a person by the user name", { user_name: "<text 8>", avatar_size: 240 }, { notes: ["Answered with 216, nobody, in every trial on 2026-12-28."] }],
    ["POST", "/api/friend/recommendsv2/read-requests", "Marks requests to become friends as seen", { uids_seen: [ID] }, { notes: ["Refused with 114 for an empty list."] }],
  ],
  friend_board: [["GET", "/api/friendboard/reorder", "Changes the order of what two people have pinned", { conversationId: ID, topics: [{ topicId: "1000000070", topicType: 2 }], version: MS, imei: IMEI, lang: "vi" }, { notes: ["Only the address was seen. The fields and the method are those of `friendboard.multi_unpin`."] }]],
  profile: [
    ["POST", "/api/enterprise/profiles", "Business profiles", { uids: [ID] }],
    ["POST", "/api/social/friend/verify", "Which people have changed", { phonebook_version: 0, friend_pversion_map: [`${ID}_0`], avatar_size: 120, language: "vi", imei: IMEI }],
    ["GET", "/api/social/oa/convertid", "Turns the ids of official accounts", { oa_ids: [ID] }],
    ["GET", "/api/social/profile/updatelang", "Changes the language of the account", { language: "VI" }, { notes: ["`VI` or `EN`."] }],
    ["GET", "/api/social/profile/mode", "Changes the mode of the account", { mode: 0 }, { notes: ["What the modes are was not seen."] }],
    ["POST", "/api/social/profile/changefgtobg", "Tells that the window is in the background", null],
    ["POST", "/api/social/profile/reportabuse", "Reports a person", { idTo: ID, objId: "person.profile", reason: 1, content: TEXT, imei: IMEI }, { irreversible: true, optional: ["content"], notes: ["The names of the fields are those of other clients. In this one only `imei` was seen."] }],
    ["POST", "/api/social/profile/biz-register-trial-v2", "Begins the trial of a business account", { uid: ID, language: "vi" }, { irreversible: true }],
    ["POST", "/api/social/profile/biz-off-remind", "Ends the reminder about looking up phone numbers", { uid: ID }],
    ["POST", "/api/social/ekyc/push-oa", "Asks for a message about verifying the profile", { uid: ID, groupName: TEXT, type: 0 }],
  ],
  conversation: [["GET", "/api/conv/cm/grOfl", "Groups in which something was missed", { queueInfo: {}, lastActId: ID, lastMsgId: ID }, { notes: ["What `queueInfo` looks like was not seen."] }]],
  file: [
    ["GET", "/api/message/get_crossdb", "Asks for a database from another computer", { pc_name: "PC", sync_session: TEXT }],
    ["POST", "/api/message/photo_url", "Sends a picture that is at an address", { clientId: String(MS), title: "", oriUrl: "https://x.zdn.vn/x.jpg", thumbUrl: "https://x.zdn.vn/x.jpg", hdUrl: "https://x.zdn.vn/x.jpg", width: 900, height: 600, properties: "{}", toId: ID }],
    ["POST", "/api/group/photo_url", "Sends a picture that is at an address to a group", { clientId: String(MS), title: "", oriUrl: "https://x.zdn.vn/x.jpg", thumbUrl: "https://x.zdn.vn/x.jpg", hdUrl: "https://x.zdn.vn/x.jpg", width: 900, height: 600, properties: "{}", visibility: 0, grid: GROUP }],
    ["POST", "/api/message/renewlink", "Asks for a new address of a file whose old one has run out", { toId: ID, msgType: 2, msgInfo: "{}", clientId: String(MS), imei: IMEI, isGroup: 0 }, { answer: { async: true }, notes: ["`msgInfo` is JSON as text with the old addresses (`hdUrl`, `thumbUrl`, `oriUrl`, `normalUrl`), `isE2EE` and `isOriginal`.", "The new addresses come over the socket: `act_type` `photo`, `act` `renew_link`, and `data` with a list of `{hd, normal, img, thumb, org, destId, destType, expiredTime, errorCode}`.", "`msgType` 2 is a picture. Files (7) were refused with 204, and everything else with 114."] }],
    ["POST", "/api/product/upload/photo", "Uploads the photo of a product", { totalChunk: 1, fileName: "<text 9>", clientId: MS, totalSize: 1024, imei: IMEI, chunkId: 1, toid: ID }, { notes: ["Only the address and `chunkContent` were seen; the fields are those of other uploads."] }],
  ],
  group_cloud_message: [
    ["GET", "/api/cm/getoldv2", "Older messages of a group from the cloud", { groupId: GROUP, globalMsgId: "0", count: 50, msgIds: [], imei: IMEI, src: 3 }, { notes: ["`cm.getrecentv2` was refused with 604 for the groups that were tried."] }],
    ["GET", "/api/cm/rgetv2", "Messages of a group around one of them", { groupId: GROUP, globalMsgId: ID, count: 50, msgJump: 1, msgIds: [], src: -1 }],
    ["GET", "/api/cm/mget", "The latest messages of several groups", { groupIds: [GROUP] }],
  ],
  group_e2e: [
    ["POST", "/api/e2ee/pc/group/undoMsg", "Takes back a message of an encrypted group", { msgId: ID, grid: GROUP, clientId: MS, visibility: 0, cliMsgIdUndo: String(MS), imei: IMEI }],
    ["POST", "/api/e2ee/pc/group/multiUndoMsg", "Takes back several messages of an encrypted group", { grid: GROUP, msgs: [{ cliMsgId: MS, cliMsgIdUndo: MS, globalMsgId: 1000000000000 }] }],
    ["POST", "/api/e2ee/pc/group/deleteMsg", "Deletes messages of an encrypted group", { grid: GROUP, cliMsgId: MS, msgs: [{ cliMsgId: MS, destId: GROUP, globalMsgId: 1000000000000, ownerId: ID }], onlyMe: 1 }, { irreversible: true }],
    ["POST", "/api/e2ee/pc/group/deleteConv", "Deletes the whole conversation of an encrypted group, for us", { grid: GROUP, cliMsgId: MS, ...conversationToDelete, onlyMe: 1, imei: IMEI }, { irreversible: true, notes: [conver] }],
  ],
  chat_e2e: [
    ["POST", "/api/e2ee/pc/message/delete", "Deletes messages of an encrypted conversation", { toid: ID, cliMsgId: MS, msgs: [{ cliMsgId: MS, destId: ID, globalMsgId: 1000000000000, ownerId: ID }], onlyMe: 1, imei: IMEI, destType: 3 }, { irreversible: true }],
    ["POST", "/api/e2ee/pc/message/deleteconver", "Deletes a whole encrypted conversation, for us", { toid: ID, cliMsgId: MS, ...conversationToDelete, onlyMe: 1, imei: IMEI, destType: 3 }, { irreversible: true, notes: [conver] }],
  ],
  media_store: [
    ["GET", "/api/mediastore/list", "Pictures, files and links that were sent to a group", { media_type: "file", group_id: GROUP, imei: IMEI, limit: 50, last_id: ID, lastFetchId: 1 }, { optional: ["limit", "last_id", "lastFetchId"], answer: sharedList, notes: ["`media_type` is `file`, `link` or `media`. Numbers and other words are refused with 114.", "The next page wants the `last_id` of the answer. Links have a `title` and no `file_name`.", "A picture that had just been sent was not in `media`; why is not known."] }],
    ["POST", "/api/mediastore/preview", "The latest pictures of a group", { limit: 50, group_id: GROUP, imei: IMEI }, { inQuery: true, notes: ["Despite the name, files and links come as well. The answer is a list with the entries of `mediastore.list`."] }],
    ["POST", "/api/mediastore/remove", "Removes something from there", { media_type: "file", media_id: ID, group_id: GROUP }, { inQuery: true, irreversible: true }],
  ],
  media_store_send2me: [
    ["GET", "/api/media/oneone/list", "Pictures, files and links among one's own notes", { media_type: 1, limit: 50, last_id: ID }, { optional: ["limit", "last_id"] }],
    ["POST", "/api/media/oneone/preview", "The latest pictures among one's own notes", { limit: 50 }, { inQuery: true }],
    ["POST", "/api/media/oneone/remove", "Removes something from there", { media_type: 1, media_id: ID }, { inQuery: true, irreversible: true }],
  ],
  reaction: [
    ["POST", "/api/message/react_delivered", "Tells that reactions have arrived", { msg_ids: [ID], imei: IMEI }],
    ["POST", "/api/group/react_delivered", "Tells that reactions have arrived in a group", { grid: GROUP, msg_ids: [ID], imei: IMEI }],
    ["POST", "/api/message/react_seen", "Tells that we have seen reactions", { seenInfos: [{ uid: ID, msgIds: [ID] }], imei: IMEI }],
    ["POST", "/api/group/react_seen", "Tells that we have seen reactions in a group", { seenInfos: [{ groupId: GROUP, msgIds: [ID] }], imei: IMEI }],
    ["GET", "/api/react/gLastSn", "Up to where we have seen reactions", { group: [GROUP], oneone: [ID] }],
  ],
  recent_search: [
    ["GET", "/api/recentsearch/list", "What was searched for lately, on all devices", { version: 0, imei: IMEI }],
    ["POST", "/api/recentsearch/update", "Changes what was searched for lately", { list_recent: [ID], version: 1, list_keyword: ["<text 5>"], imei: IMEI }],
  ],
  sticker: [
    ["GET", "/api/message/sticker/sticker_detail", "Stickers by their ids", { sid: 10469 }, { answer: { id: 10469, cateId: 10446, type: 7, text: TEXT, uri: "<text 5>", totalFrames: 1, duration: 100, stickerUrl: "https://x.zdn.vn/x" }, notes: ["One at a time: a list is refused with 114. Empty for an id that is unknown."] }],
    ["GET", "/api/message/sticker/recommended", "Stickers that the service suggests", null],
    ["GET", "/api/message/sticker/suggestion", "Stickers to greet with", { imei: IMEI }],
    ["GET", "/api/message/sticker/personalized/update", "Changes which packs the account has", { version: MS, sticker_cates: [10446], imei: IMEI }],
    ["GET", "/api/message/sticker/tenor/mapping", "Which stickers belong to which moving pictures", { imei: IMEI }],
    ["GET", "/api/message/giphy/cates", "Kinds of moving pictures", { offset: 0, limit: 10 }, { answer: { data_list: [{ id: 1, name: TEXT, enName: TEXT, icon: "https://x.zdn.vn/x.png", type: 1, keywords: ["<text 5>"] }], has_more: 0 }, notes: ["`keywords` are for `message.giphy.search`, and come with many blanks around them."] }],
    ["GET", "/api/message/giphy/gifs", "Moving pictures of a kind", { cate_id: 1, offset: 0, limit: 10 }, { notes: ["Only answers for kinds with `type` 2, and with 212 for the others. Entries are those of `message.giphy.search`."] }],
    ["GET", "/api/message/giphy/gifsbydict", "Moving pictures of a word of the list", { dic_id: 1, offset: 0, limit: 10 }],
    ["GET", "/api/message/effects", "Effects by their ids", { effect_ids: [1] }],
  ],
  voice_call: [
    ["GET", "/api/voicecall/holdresp", "Answers that a call is on hold", { toId: ID }],
    ["GET", "/api/voicecall/unholdresp", "Answers that a call goes on", { toId: ID }],
    ["GET", "/api/voicecall/group/state", "How a call of a group stands", { callId: 100000002, hostCall: 100000001, callType: 0 }],
    ["GET", "/api/voicecall/group/notify", "Tells the others of a call something", { callId: 100000002, hostCall: 100000001, callType: 0, status: 0, data: "" }],
    ["GET", "/api/voicecall/group/join", "Goes into a call of a group that is going on", { userId: 100000004, callId: 100000002, hostCall: 100000001, status: 0, srcJoinCall: 0, audiostate: 0, videostate: 1, data: "" }],
    ["GET", "/api/voicecall/group/sharescreen", "Tells that we show our screen", { userId: 100000004, callId: 100000002, hostCall: 100000001, status: 1, audiostate: 0, videostate: 1, data: "" }],
  ],
};

/** Tried with the real service since they were read. */
const TRIED: Record<string, string> = {
  ...Object.fromEntries(["autoreply.list", "devices.linked", "transfer.conf", "transfer.list"].map((name) => [name, "2026-12-31"])),
  ...Object.fromEntries(
    [
      "alias.list.v2", "enterprise.profiles", "group.react_seen", "mediastore.list", "mediastore.preview", "message.effects", "message.giphy.cates", "message.giphy.gifs",
      "message.renewlink", "message.sticker.personalized.update", "message.sticker.sticker_detail", "message.sticker.suggestion", "message.sticker.tenor.mapping",
      "react.gLastSn", "social.friend.verify",
    ].map((name) => [name, "2027-01-01"]),
  ),
};
/** What it said to those that it refused. */
const REFUSED: Record<string, string> = {
  "prodcatalog.catalog.list": "Refused on 2026-12-31 with 113, \"not allowed to use this\", for an account that is no business.",
  ...Object.fromEntries(["cm.getoldv2", "cm.mget"].map((name) => [name, "Refused on 2027-01-01 with 604 for a group of three."])),
  ...Object.fromEntries(["media.oneone.list", "media.oneone.preview", "message.sticker.recommended"].map((name) => [name, "HTTP status 404 on 2027-01-01."])),
  ...Object.fromEntries(["aifeatures.translate.v1.setting", "recentsearch.list"].map((name) => [name, "Answered with 212, \"not found\", on 2027-01-01."])),
  ...Object.fromEntries(["aifeatures.translate.v1.auto", "aifeatures.translate.v1.suggest", "message.fetchImportant"].map((name) => [name, "Refused on 2027-01-01 with 114 in every form that was tried."])),
  "aifeatures.translate.v1.setting.post": "Refused on 2027-01-01 with 111 in every form that was tried.",
};

rmSync("contract/client", { recursive: true, force: true });
let count = 0;
for (const [service, entries] of Object.entries(all)) {
  mkdirSync(`contract/client/${service}`, { recursive: true });
  for (const [method, path, what, params, more = {}] of entries) {
    // One address may be asked and changed.
    const twice = entries.some((other) => other[1] === path && other[0] !== method) && method === "POST";
    const name = nameOf(path) + (twice ? ".post" : "");
    const { notes = [], answer, ...flags } = more;
    const sample = {
      what,
      seen: TRIED[name] ?? null,
      request: { method, service, path, params, ...flags },
      ...(answer !== undefined && { response: answer }),
      notes: [`Read in the official client for computers on 2026-12-31.${TRIED[name] || REFUSED[name] ? "" : " Not tried."}`, ...(REFUSED[name] ? [REFUSED[name]] : []), ...notes],
    };
    writeFileSync(`contract/client/${service}/${name}.json`, `${JSON.stringify(sample, null, 2)}\n`);
    count++;
  }
}
console.log(`${count} samples`);
