// Written by scripts/generate.ts from the samples in contract/. Change those, not this.

/** What every endpoint takes and gives. Fields of answers are only those that were seen, and any may be missing. */
export interface Endpoints {
  /**
   * Translates a text. `POST /api/aifeatures/translate/v1/manual`
   *
   * Languages: `vi`, `en`, `zh-hans`, `zh-hant`, `ko`. Without `srcLang` it fails with 111. A wrong one is no problem, but it has to be another one than `desLang`.
   *
   * `type` is 1 in a group. The own notes were used for the trial.
   *
   * Codes that the official client knows: -69 too many requests, 111 something is missing, 114 invalid, 118 too long, 834 language not supported.
   *
   * Seen working on 2026-12-28.
   */
  "aifeatures.translate.v1.manual": {
    params: {
      desLang: string;
      msg: {
        text: string;
      };
      reqId: string;
      srcLang?: string;
      threadId: string;
      type: number;
    };
    answer: {
      metadata?: {
        immutableItems?: unknown[];
      };
      reqId?: string;
      text?: string;
    };
  };

  /**
   * Turns a voice message into text. `POST /api/aifeatures/voice2text`
   *
   * `url` is the address of the voice message, as in the message.
   *
   * The text comes later, in frame 601 or queue 603: `act_type` is `voice2text`, `act` is `convert_finish`, `data` is JSON as text: `{err, has_more, req_id, text, url}`. See socket/0603-1.json.
   *
   * Seen working on 2026-12-27.
   */
  "aifeatures.voice2text": {
    params: {
      url: string;
    };
    answer: {
      req_id?: string;
    };
  };

  /**
   * The names that we gave to friends. `GET /api/alias/list`
   *
   * Pages count from 1. A page with fewer entries than `count` is the last one.
   *
   * Seen working on 2026-12-27.
   */
  "alias.list": {
    params: {
      count: number;
      imei?: string;
      page: number;
    };
    answer: {
      items?: unknown[];
      updateTime?: string;
    };
  };

  /**
   * Takes that name away. `GET /api/alias/remove`
   *
   * The request is what Semlz sends to the fake server; there is no real answer yet.
   *
   * @experimental Never seen working with the real service.
   */
  "alias.remove": {
    params: {
      friendId: string;
    };
    answer: string;
  };

  /**
   * Gives a friend a name that only we see. `GET /api/alias/update`
   *
   * The request is what Semlz sends to the fake server; there is no real answer yet.
   *
   * @experimental Never seen working with the real service.
   */
  "alias.update": {
    params: {
      friendId: string;
      alias: string;
      imei?: string;
    };
    answer: string;
  };

  /**
   * Settings of the account, for all of its devices. `GET /api/setting/me`
   *
   * Asked where one signs in (`wpa.chat.zalo.me`), with the session key like other services.
   *
   * With `display_seen_status` 0 the account neither sends nor gets "seen".
   *
   * Seen working on 2026-12-27.
   */
  "setting.me": {
    params: Record<string, unknown>;
    answer: {
      accept_stranger_call?: number;
      add_friend_via_contact?: number;
      add_friend_via_group?: number;
      add_friend_via_phone?: number;
      add_friend_via_qr?: number;
      archived_chat_status?: number;
      display_on_recommend_friend?: number;
      display_seen_status?: number;
      quick_message_status?: number;
      receive_message?: number;
      setting_2FA_status?: number;
      setting_show_stranger_msg_directly?: number;
      show_online_status?: boolean;
      view_birthday?: number;
    };
  };

  /**
   * Changes settings of the account. `GET /api/setting/update`
   *
   * A GET although it changes something. Only send the field to change, named as in `/api/setting/me`; except for the priority inbox, which uses `archivedChatStatus` (one source).
   *
   * Seen working on 2026-12-27.
   */
  "setting.update": {
    params: {
      display_seen_status: number;
    };
    answer: string;
  };

  /**
   * Takes a piece of a backup that the phone is to restore. `POST /api/backuppc2mb/upload`
   *
   * A form of two parts: `param` has the sealed parameters, and `file_data` the piece, of 3 MiB at most.
   *
   * What the file looks like is in docs/plans/2026-12-28-m8-the-last-four.md.
   *
   * Seen working on 2026-12-28.
   */
  "backuppc2mb.upload": {
    params: {
      bkid: string;
      batch_data: string;
    };
    answer: Record<string, unknown>;
  };

  /**
   * Deletes messages on our side. `POST /api/message/delete`
   *
   * Seen working on 2026-12-27.
   */
  "message.delete": {
    params: {
      cliMsgId: number | string;
      imei?: string;
      msgs: {
        cliMsgId: number | string;
        destId: string;
        globalMsgId: number | string;
        ownerId: string;
      }[];
      onlyMe: number;
      toid: string;
    };
    answer: {
      status?: number;
    };
  };

  /**
   * Up to where messages were received and seen. `POST /api/message/getStatusMsg`
   *
   * `param` is JSON as text, and so is `data`.
   *
   * Seen working on 2026-12-28.
   */
  "message.getStatusMsg": {
    params: {
      param: string;
    };
    answer: {
      data?: string;
      status?: number;
    };
  };

  /**
   * Sends words with a link and what is behind it. `POST /api/message/link`
   *
   * It is `toId` here, not `toid`.
   *
   * `msg` is everything that was written, with the link in it.
   *
   * Seen working on 2026-12-28.
   */
  "message.link": {
    params: {
      msg: string;
      href: string;
      src: string;
      title: string;
      desc: string;
      language?: string;
      thumb: string;
      type: number;
      media: string;
      clientId?: number | string;
      imei?: string;
      ttl?: number;
      toId: string;
      mentionInfo?: string;
    };
    answer: {
      msgId?: string;
    };
  };

  /**
   * Recalls several messages at once. `POST /api/message/multi_undo`
   *
   * As for groups.
   *
   * Seen working on 2026-12-28.
   */
  "message.multi_undo": {
    params: {
      msgs: {
        cliMsgId: number | string;
        cliMsgIdUndo: number | string;
        globalMsgId: number | string;
      }[];
      toid: string;
    };
    answer: {
      data?: Record<string, string>;
      status?: number;
    };
  };

  /**
   * Replies to a message. `POST /api/message/quote`
   *
   * `qmsgType` is the number for the kind of the original, `qmsgAttach` its attachment.
   *
   * Seen working on 2026-12-27.
   */
  "message.quote": {
    params: {
      clientId?: number | string;
      imei?: string;
      message: string;
      qmsg: string;
      qmsgCliId: number | string;
      qmsgId: number | string;
      qmsgOwner: number | string;
      qmsgTs: number | string;
      qmsgType: number;
      toid: string;
      ttl?: number;
      textProperties?: string;
      qmsgAttach?: string;
    };
    answer: {
      msgId?: string;
    };
  };

  /**
   * Tells that we have seen a message. `POST /api/message/seenv2`
   *
   * The request is what Semlz sends to the fake server; there is no real answer yet.
   *
   * Short conversation ids (`7`) belong to the fake server.
   *
   * Called for real on 2026-12-27 and accepted (HTTP 200); the answer was not recorded.
   *
   * @experimental Never seen working with the real service.
   */
  "message.seenv2": {
    params: {
      imei?: string;
      msgInfos: string;
    };
    answer: unknown;
  };

  /**
   * Sends text to one person. `POST /api/message/sms`
   *
   * `textProperties` is only there for styled text, JSON as text. It comes back as `content: {action: "rtf", title: the text, params: the same}`.
   *
   * Seen working on 2026-12-27.
   */
  "message.sms": {
    params: {
      clientId?: number | string;
      imei?: string;
      message: string;
      toid: string;
      ttl?: number;
      textProperties?: string;
    };
    answer: {
      msgId?: string;
    };
  };

  /**
   * Sends a sticker to one person. `POST /api/message/sticker`
   *
   * Seen working on 2026-12-27.
   */
  "message.sticker": {
    params: {
      cateId: number;
      clientId?: number | string;
      imei?: string;
      stickerId: number;
      toid: string;
      ttl?: number;
      type: number;
      zsource?: number;
    };
    answer: {
      msgId?: string;
    };
  };

  /**
   * Tells that we are typing. `POST /api/message/typing`
   *
   * The request is what Semlz sends to the fake server; there is no real answer yet.
   *
   * Short conversation ids (`7`) belong to the fake server.
   *
   * @experimental Never seen working with the real service.
   */
  "message.typing": {
    params: {
      destType: number;
      imei?: string;
      toid: string;
    };
    answer: unknown;
  };

  /**
   * Recalls a message of ours for everyone. `POST /api/message/undo`
   *
   * Seen working on 2026-12-27.
   */
  "message.undo": {
    params: {
      cliMsgIdUndo: string;
      clientId?: number | string;
      msgId: string;
      toid: string;
    };
    answer: {
      status?: number;
    };
  };

  /**
   * Up to where we have read, as the service knows it. `GET /api/preloadconvers/get-last-seen`
   *
   * `data` is JSON as text with an envelope of its own.
   *
   * Seen working on 2026-12-28.
   */
  "preloadconvers.get-last-seen": {
    params: {
      param: string;
    };
    answer: {
      data?: string;
      status?: number;
    };
  };

  /**
   * Sends a file of an encrypted conversation. `POST /api/e2ee/pc/message/file`
   *
   * Read in the official client for computers. Not tried by us yet.
   *
   * `prmE2EE` is JSON with `fileSize`, `fileExt` and the MD5 of what is inside as `checksum`.
   *
   * @experimental Never seen working with the real service.
   */
  "e2ee.pc.message.file": {
    params: {
      clientId?: number | string;
      destType: number;
      listParams: string;
      threadId: string;
    };
    answer: {
      minGlobalMsgId?: string;
    };
  };

  /**
   * Sends a film of an encrypted conversation. `POST /api/e2ee/pc/message/forward`
   *
   * Read in the official client for computers. Not tried by us yet.
   *
   * Everything else is inside `msgInfo`, as with ordinary ones.
   *
   * @experimental Never seen working with the real service.
   */
  "e2ee.pc.message.forward": {
    params: {
      clientId?: number | string;
      destType: number;
      msgType: number;
      listParams: string;
      threadId: string;
    };
    answer: {
      minGlobalMsgId?: string;
    };
  };

  /**
   * Sends a moving picture of an encrypted conversation. `POST /api/e2ee/pc/message/gif`
   *
   * Read in the official client for computers. Not tried by us yet.
   *
   * `prmE2EE` is JSON with the size.
   *
   * @experimental Never seen working with the real service.
   */
  "e2ee.pc.message.gif": {
    params: {
      clientId?: number | string;
      destType: number;
      listParams: string;
      threadId: string;
    };
    answer: {
      minGlobalMsgId?: string;
    };
  };

  /**
   * Sends a link of an encrypted conversation. `POST /api/e2ee/pc/message/link`
   *
   * Read in the official client for computers. Not tried by us yet.
   *
   * `prmE2EE` is what stands in `params` of an ordinary one.
   *
   * @experimental Never seen working with the real service.
   */
  "e2ee.pc.message.link": {
    params: {
      clientId?: number | string;
      destType: number;
      listParams: string;
      threadId: string;
    };
    answer: {
      minGlobalMsgId?: string;
    };
  };

  /**
   * Takes back several messages of an encrypted conversation. `POST /api/e2ee/pc/message/multi_undo`
   *
   * Read in the official client for computers. Not tried by us yet. The answer is assumed to be that of `/api/message/multi_undo`.
   *
   * @experimental Never seen working with the real service.
   */
  "e2ee.pc.message.multi_undo": {
    params: {
      destType: number;
      msgs: {
        cliMsgId: number | string;
        cliMsgIdUndo: number | string;
        globalMsgId: number | string;
      }[];
      toid: string;
    };
    answer: {
      data?: Record<string, string>;
    };
  };

  /**
   * Sends a picture of an encrypted conversation. `POST /api/e2ee/pc/message/photo`
   *
   * Read in the official client for computers. Not tried by us yet.
   *
   * The picture was uploaded with `isE2EE` 1, and its key stands sealed behind the address. `prmE2EE` is JSON with the size and the best address.
   *
   * @experimental Never seen working with the real service.
   */
  "e2ee.pc.message.photo": {
    params: {
      clientId?: number | string;
      destType: number;
      listParams: string;
      threadId: string;
    };
    answer: {
      minGlobalMsgId?: string;
    };
  };

  /**
   * Sends an answer in an encrypted conversation, sealed once for each device. `POST /api/e2ee/pc/message/quote`
   *
   * The names are those of the official client for computers. Not tried by us yet.
   *
   * Every word is sealed by itself: the text, how it looks, what is answered, the name and the global id of who wrote that, and its picture as JSON unless it is a text.
   *
   * It arrives with `quote` as usual, but sealed `msg`, `fromD`, `gOwnerId` and `attach`.
   *
   * @experimental Never seen working with the real service.
   */
  "e2ee.pc.message.quote": {
    params: {
      clientId?: number | string;
      destType: number;
      listParams: string;
      threadId: string;
    };
    answer: {
      minGlobalMsgId?: string;
    };
  };

  /**
   * Sends a text of an encrypted conversation, sealed once for each device. `POST /api/e2ee/pc/message/sms`
   *
   * The names are those of the official client for computers. Not tried by us yet.
   *
   * `platform` is 0 for a phone, 1 for a browser and 2 for a computer. Our own other devices are in the list as well.
   *
   * `iid` is the registration of that device and `sender_iid` ours.
   *
   * @experimental Never seen working with the real service.
   */
  "e2ee.pc.message.sms": {
    params: {
      clientId?: number | string;
      destType: number;
      listParams: string;
      threadId: string;
    };
    answer: {
      minGlobalMsgId?: string;
    };
  };

  /**
   * Sends a sticker of an encrypted conversation. `POST /api/e2ee/pc/message/sticker`
   *
   * Read in the official client for computers. Not tried by us yet.
   *
   * Each number is sealed as four bytes, the lowest first.
   *
   * @experimental Never seen working with the real service.
   */
  "e2ee.pc.message.sticker": {
    params: {
      clientId?: number | string;
      destType: number;
      listParams: string;
      threadId: string;
    };
    answer: {
      minGlobalMsgId?: string;
    };
  };

  /**
   * Takes back a message of an encrypted conversation. `POST /api/e2ee/pc/message/undo`
   *
   * Read in the official client for computers. Not tried by us yet.
   *
   * @experimental Never seen working with the real service.
   */
  "e2ee.pc.message.undo": {
    params: {
      cliMsgIdUndo: string;
      clientId?: number | string;
      destType: number;
      msgId: string;
      toid: string;
    };
    answer: Record<string, unknown>;
  };

  /**
   * Marks conversations as unread by hand. `POST /api/conv/addUnreadMark`
   *
   * `param` is JSON as text, once more inside the sealed parameters. Both lists have to be there.
   *
   * Seen working on 2026-12-27.
   */
  "conv.addUnreadMark": {
    params: {
      param: string;
    };
    answer: {
      data?: string;
      status?: number;
    };
  };

  /**
   * Conversations whose messages delete themselves. `GET /api/conv/autodelete/getConvers`
   *
   * There was no such conversation yet. Others describe an entry as `{destId, isGroup, ttl, createdAt}`.
   *
   * Seen working on 2026-12-27.
   */
  "conv.autodelete.getConvers": {
    params: Record<string, unknown>;
    answer: {
      convers?: unknown[];
    };
  };

  /**
   * Sets how long new messages of a conversation stay. `POST /api/conv/autodelete/updateConvers`
   *
   * `ttl` in ms: 0, or 1, 7 or 14 days.
   *
   * Refused with 160 for one's own notes, and with 275 in a group in which we are only a member. Never accepted yet, so the answer is unknown.
   *
   * @experimental Never seen working with the real service.
   */
  "conv.autodelete.updateConvers": {
    params: {
      clientLang?: string;
      isGroup: number;
      threadId: string;
      ttl?: number;
    };
    answer: unknown;
  };

  /**
   * Conversations marked as unread by hand. `GET /api/conv/getUnreadMark`
   *
   * `data` is JSON as text. The ids in it are numbers.
   *
   * Seen working on 2026-12-27.
   */
  "conv.getUnreadMark": {
    params: Record<string, unknown>;
    answer: {
      data?: string;
      status?: number;
    };
  };

  /**
   * Takes marks away. `POST /api/conv/removeUnreadMark`
   *
   * `ts` has to be later than that of the mark. Otherwise the answer is the same and nothing changes.
   *
   * Seen working on 2026-12-27.
   */
  "conv.removeUnreadMark": {
    params: {
      param: string;
    };
    answer: {
      data?: string;
      status?: number;
    };
  };

  /**
   * Hides conversations, or shows them again. `POST /api/hiddenconvers/add-remove`
   *
   * Both lists are JSON in a text. `is_group` is 0 or 1.
   *
   * Seen working on 2026-12-27.
   */
  "hiddenconvers.add-remove": {
    params: {
      add_threads: string;
      del_threads: string;
      imei?: string;
    };
    answer: string;
  };

  /**
   * Hidden conversations and their PIN. `GET /api/hiddenconvers/get-all`
   *
   * `pin` is null as long as none was ever chosen, and empty after `reset`. Otherwise it is the MD5 of the four digits in hexadecimal digits.
   *
   * Seen working on 2026-12-27.
   */
  "hiddenconvers.get-all": {
    params: {
      imei?: string;
    };
    answer: {
      pin?: string;
      threads?: {
        is_group?: number;
        thread_id?: string;
      }[];
    };
  };

  /**
   * Forgets the PIN of hidden conversations. `GET /api/hiddenconvers/reset`
   *
   * Tried without any hidden ones. What becomes of them otherwise is not known.
   *
   * Seen working on 2026-12-28.
   */
  "hiddenconvers.reset": {
    params: Record<string, unknown>;
    answer: string;
  };

  /**
   * Chooses the PIN for hidden conversations. `GET /api/hiddenconvers/update-pin`
   *
   * `new_pin` is the MD5 of four digits in hexadecimal digits. The server does not ask for the old one.
   *
   * Seen working on 2026-12-27.
   */
  "hiddenconvers.update-pin": {
    params: {
      imei?: string;
      new_pin: string;
    };
    answer: string;
  };

  /**
   * Pinned conversations. `GET /api/pinconvers/list`
   *
   * Prefix of the id: `u` for one person, `g` for a group.
   *
   * Seen working on 2026-12-27.
   */
  "pinconvers.list": {
    params: {
      imei?: string;
    };
    answer: {
      conversations?: string[];
      otherTabConvs?: unknown[];
      version?: number | string;
    };
  };

  /**
   * Pins or unpins a conversation. `POST /api/pinconvers/updatev2`
   *
   * `actionType`: 1 pins, 2 unpins. Groups have the prefix `g` (never called for one).
   *
   * Seen working on 2026-12-27.
   */
  "pinconvers.updatev2": {
    params: {
      actionType: number;
      conversations: string[];
    };
    answer: string;
  };

  /**
   * The latest message of every conversation. `GET /api/preloadconvers/get-last-msgs`
   *
   * Seen working on 2026-12-27.
   */
  "preloadconvers.get-last-msgs": {
    params: {
      imei?: string;
      threadIdLocalMsgId: string;
    };
    answer: {
      clearUnreads?: {
        actionId?: string;
        idTo?: string;
        isGroup?: number;
        lastMsgId?: string;
        type?: number;
      }[];
      clearUnreadsReact?: {
        actionId?: string;
        idTo?: string;
        isGroup?: number;
        lastMsgId?: string;
        type?: number;
      }[];
      groupMsgs?: {
        actionId?: string;
        at?: number;
        cliMsgId?: string;
        cmd?: number;
        content?: string;
        idTo?: string;
        mentions?: {
          len?: number;
          pos?: number;
          type?: number;
          uid?: string;
        }[];
        msgId?: string;
        msgType?: string;
        notify?: string;
        paramsExt?: {
          containType?: number;
          countUnread?: number;
        };
        propertyExt?: {
          color?: number;
          ext?: string;
          size?: number;
          subType?: number;
          type?: number;
        };
        st?: number;
        status?: number;
        topOut?: string;
        topOutImprTimeOut?: string;
        topOutTimeOut?: string;
        ts?: string;
        ttl?: number;
        uidFrom?: string;
        uin?: string;
        userId?: string;
      }[];
      lastActionId?: string;
      lastActionIdOther?: string;
      more?: number;
      msgs?: ({
        actionId?: string;
        at?: number;
        cliMsgId?: string;
        cmd?: number;
        content?: {
          actionType?: number;
          clientDelMsgId?: number | string;
          destId?: number | string;
          globalDelMsgId?: number | string;
          type?: number;
          uidFrom?: number | string;
          uidTo?: number | string;
        }[];
        idTo?: string;
        msgId?: string;
        msgType?: string;
        notify?: string;
        st?: number;
        status?: number;
        ts?: string;
        ttl?: number;
        uidFrom?: string;
        uin?: string;
        userId?: string;
      } | {
        actionId?: string;
        at?: number;
        cliMsgId?: string;
        cmd?: number;
        content?: {
          action?: string;
          childnumber?: number;
          description?: string;
          href?: string;
          params?: string;
          thumb?: string;
          title?: string;
          type?: string;
        };
        idTo?: string;
        msgId?: string;
        msgType?: string;
        notify?: string;
        paramsExt?: {
          containType?: number;
          countUnread?: number;
        };
        st?: number;
        status?: number;
        topOut?: string;
        topOutImprTimeOut?: string;
        topOutTimeOut?: string;
        ts?: string;
        ttl?: number;
        uidFrom?: string;
        uin?: string;
        userId?: string;
      })[];
      pageMsgs?: unknown[];
    };
  };

  /**
   * Sends an uploaded file to a group. `POST /api/group/asyncfile/msg`
   *
   * Seen working on 2026-12-27.
   */
  "group.asyncfile.msg": {
    params: {
      checksum: string;
      checksumSha: string;
      clientId?: number | string;
      extention: string;
      fType: number;
      fdata: string;
      fileCount: number;
      fileExt: string;
      fileId: string;
      fileName: string;
      fileSize: string;
      fileUrl: string;
      grid: string;
      imei?: string;
      totalSize: number;
      ttl?: number;
      zsource?: number;
    };
    answer: {
      msgId?: string;
    };
  };

  /**
   * Uploads a file for a group. `POST /api/group/asyncfile/upload`
   *
   * `type=11` for groups.
   *
   * Seen working on 2026-12-27.
   */
  "group.asyncfile.upload": {
    params: {
      chunkId: number;
      clientId: number | string;
      fileName: string;
      grid: string;
      imei?: string;
      isE2EE: number;
      jxl: number;
      totalChunk: number;
      totalSize: number;
    };
    answer: {
      chunkId?: number;
      clientFileId?: number | string;
      fileId?: string;
      finished?: number;
    };
  };

  /**
   * Sends a recording to a group, or passes one on. `POST /api/group/forward`
   *
   * Seen working on 2026-12-27.
   */
  "group.forward": {
    params: {
      clientId?: string;
      grid: string;
      imei?: string;
      msgInfo: string;
      msgType: number;
      ttl?: number;
      visibility: number;
      zsource?: number;
    };
    answer: {
      msgId?: string;
    };
  };

  /**
   * Sends a moving picture by its address to a group. `POST /api/group/gif`
   *
   * The names are those of the official client for computers, which also sends `src`, where it was chosen.
   *
   * `type` 1 is one that is uploaded in the same request.
   *
   * Seen working on 2026-12-28.
   */
  "group.gif": {
    params: {
      clientId?: string;
      height: number;
      href: string;
      imei?: string;
      msg: string;
      thumb: string;
      ttl?: number;
      type: number;
      width: number;
      grid: string;
      visibility: number;
      src?: string;
    };
    answer: {
      msgId?: string;
      href?: string;
    };
  };

  /**
   * Passes a message on to several groups at once. `POST /api/group/mforward`
   *
   * `msgType` 1 is text. `msgInfo` is JSON as text.
   *
   * Not used: see `message.mforward`.
   *
   * Seen working on 2026-12-28.
   */
  "group.mforward": {
    params: {
      grids: {
        clientId: string;
        grid: string;
        ttl?: number;
      }[];
      msgInfo: string;
      msgType: string;
      totalIds: number;
      ttl?: number;
    };
    answer: {
      failed?: unknown[];
      success?: {
        clientId?: string;
        msgId?: string;
      }[];
    };
  };

  /**
   * Sends an uploaded picture to a group. `POST /api/group/photo_original/send`
   *
   * Seen working on 2026-12-27.
   */
  "group.photo_original.send": {
    params: {
      clientId?: string;
      desc: string;
      grid: string;
      hdSize: string;
      hdUrl: string;
      height: number;
      imei?: string;
      jcp: string;
      oriUrl: string;
      photoId: number | string;
      rawUrl: string;
      thumbUrl: string;
      ttl?: number;
      width: number;
      zsource?: number;
      groupLayoutId?: string;
      isGroupLayout?: number;
      idInGroup?: number;
      totalItemInGroup?: number;
      extMsgProp?: string;
    };
    answer: {
      msgId?: string;
    };
  };

  /**
   * Uploads a picture for a group. `POST /api/group/photo_original/upload`
   *
   * `type=11` for groups.
   *
   * Seen working on 2026-12-27.
   */
  "group.photo_original.upload": {
    params: {
      chunkId: number;
      clientId: number | string;
      fileName: string;
      grid: string;
      imei?: string;
      isE2EE: number;
      jxl: number;
      totalChunk: number;
      totalSize: number;
    };
    answer: {
      chunkId?: number;
      clientFileId?: number | string;
      finished?: boolean;
      hdUrl?: string;
      normalUrl?: string;
      photoId?: number | string;
      thumbUrl?: string;
    };
  };

  /**
   * Gives a group another picture. `POST /api/group/upavatar`
   *
   * The picture is a JPEG in the form field `fileContent`, unlike pieces of files.
   *
   * Seen working on 2026-12-28.
   */
  "group.upavatar": {
    params: {
      grid: string;
      avatarSize: number;
      clientId: string;
      imei?: string;
      originWidth: number;
      originHeight: number;
    };
    answer: string;
  };

  /**
   * Uploads a recording for a group. `POST /api/group/voice/upload`
   *
   * `type=11` for groups.
   *
   * Seen working on 2026-12-27.
   */
  "group.voice.upload": {
    params: {
      chunkId: number;
      clientId: string;
      duration: number;
      fileName: string;
      fileSize: number;
      fileType: string;
      grid: string;
      imei?: string;
      isE2EE: number;
      totalChunk: number;
      totalSize: number;
    };
    answer: {
      chunkId?: number;
      clientFileId?: number | string;
      fileId?: string;
      finished?: number;
    };
  };

  /**
   * Sends an uploaded file. `POST /api/message/asyncfile/msg`
   *
   * To pass on a file that is at the server, the time in ms will do as `fileId`, but `checksum` has to be there; without it the answer is 114.
   *
   * Seen working on 2026-12-27.
   */
  "message.asyncfile.msg": {
    params: {
      checksum: string;
      checksumSha: string;
      clientId?: number | string;
      extention: string;
      fType: number;
      fdata: string;
      fileCount: number;
      fileExt: string;
      fileId: string;
      fileName: string;
      fileSize: string;
      fileUrl: string;
      imei?: string;
      toid: string;
      totalSize: number;
      ttl?: number;
      zsource?: number;
    };
    answer: {
      msgId?: string;
    };
  };

  /**
   * Uploads a file, piece by piece. `POST /api/message/asyncfile/upload`
   *
   * `fileId` is -1 until the last piece. The file's address comes later, in frame 601 with `file_done`.
   *
   * Seen working on 2026-12-27.
   */
  "message.asyncfile.upload": {
    params: {
      chunkId: number;
      clientId: number | string;
      fileName: string;
      imei?: string;
      isE2EE: number;
      jxl: number;
      toid: string;
      totalChunk: number;
      totalSize: number;
    };
    answer: {
      chunkId?: number;
      clientFileId?: number | string;
      fileId?: string;
      finished?: number;
    };
  };

  /**
   * Gives up asking a phone with Android. `GET /api/message/cancel_pull_mobile_msg`
   *
   * @experimental Never seen working with the real service.
   */
  "message.cancel_pull_mobile_msg": {
    params: {
      pc_name?: string;
      public_key: string;
      imei?: string;
    };
    answer: string;
  };

  /**
   * Says that the archive of the phone is not needed any more. `GET /api/message/delete_snapshot_mobile_msg`
   *
   * @experimental Never seen working with the real service.
   */
  "message.delete_snapshot_mobile_msg": {
    params: {
      public_key: string;
      imei?: string;
    };
    answer: string;
  };

  /**
   * Sends a recording, a video or a contact card by its address. `POST /api/message/forward`
   *
   * `msgType` 3 is a recording; `msgInfo` is JSON as text: `{voiceUrl, m4aUrl, fileSize, duration}`, the duration in ms.
   *
   * `msgType` 6 is a contact card: `{contactUid, qrCodeUrl}`, recorded on 2026-12-27; the address comes from /api/friend/mget-qr.
   *
   * `msgType` 5 is a video: `{videoUrl, thumbUrl, duration, width, height, fileSize, title, properties}` as text, the duration in ms. Tried on 2026-12-27: the film goes up as a file, its first picture as a picture, and their addresses go here.
   *
   * `msgType` 2 was accepted for a picture with `{oriUrl, normalUrl, hdUrl, thumbUrl, width, height, title}`, 7 for a file was refused with 112.
   *
   * It is `toId` here, not `toid`.
   *
   * Seen working on 2026-12-27.
   */
  "message.forward": {
    params: {
      clientId?: string;
      imei?: string;
      msgInfo: string;
      msgType: number;
      toId: string;
      ttl?: number;
      zsource?: number;
    };
    answer: {
      msgId?: string;
    };
  };

  /**
   * Sends a moving picture by its address. `POST /api/message/gif`
   *
   * The official client also sends `src`, where it was chosen. It is accepted without.
   *
   * `type` 1 is one that is uploaded in the same request.
   *
   * Seen working on 2026-12-28.
   */
  "message.gif": {
    params: {
      clientId?: string;
      height: number;
      href: string;
      imei?: string;
      msg: string;
      thumb: string;
      ttl?: number;
      type: number;
      width: number;
      toid: string;
      src?: string;
    };
    answer: {
      href?: string;
      msgId?: string;
    };
  };

  /**
   * Sends text to several people at once. `POST /api/message/mforward`
   *
   * Not used: messages go out one by one, so that each has its own state. For groups it is `/api/group/mforward` with `grids: [{clientId, grid, ttl}]` (a reference project).
   *
   * `msgInfo` is JSON as text. With `reference` it can name the message it was taken from.
   *
   * Seen working on 2026-12-27.
   */
  "message.mforward": {
    params: {
      decorLog?: string;
      imei?: string;
      msgInfo: string;
      msgType: string;
      toIds: {
        clientId: string;
        toUid: string;
        ttl?: number;
      }[];
      totalIds: number;
      ttl?: number;
    };
    answer: {
      fail?: unknown[];
      success?: {
        clientId?: string;
        msgId?: string;
      }[];
    };
  };

  /**
   * Tells what is behind a link. `GET /api/message/parselink`
   *
   * The service visits the page itself, so the computer that asks never connects to it.
   *
   * `thumb` is only used if it is on a host of the service.
   *
   * Seen working on 2026-12-28.
   */
  "message.parselink": {
    params: {
      link: string;
      version: number;
      imei?: string;
    };
    answer: {
      data?: {
        title?: string;
        desc?: string;
        src?: string;
        href?: string;
        thumb?: string;
        media?: {
          type?: number;
          count?: number;
          artist?: string;
          mediaTitle?: string;
          streamUrl?: string;
          stream_icon?: string;
        };
        stream_icon?: string;
      };
      error_maps?: Record<string, unknown>;
    };
  };

  /**
   * Sends an uploaded picture. `POST /api/message/photo_original/send`
   *
   * Pictures sent together share a `groupLayoutId`.
   *
   * To pass on a picture that is at the server, any number will do as `photoId`.
   *
   * Seen working on 2026-12-27.
   */
  "message.photo_original.send": {
    params: {
      clientId?: string;
      desc: string;
      extMsgProp?: string;
      groupLayoutId?: string;
      hdSize: string;
      hdUrl: string;
      height: number;
      idInGroup?: number;
      imei?: string;
      isGroupLayout?: number;
      jcp: string;
      normalUrl: string;
      photoId: number | string;
      rawUrl: string;
      thumbUrl: string;
      toid: string;
      totalItemInGroup?: number;
      ttl?: number;
      width: number;
      zsource?: number;
    };
    answer: {
      msgId?: string;
    };
  };

  /**
   * Uploads a picture, piece by piece. `POST /api/message/photo_original/upload`
   *
   * `type=2` is in the address, and the piece is the part `chunkContent` of the multipart body.
   *
   * Seen working on 2026-12-27.
   */
  "message.photo_original.upload": {
    params: {
      chunkId: number;
      clientId: number | string;
      fileName: string;
      imei?: string;
      isE2EE: number;
      jxl: number;
      toid: string;
      totalChunk: number;
      totalSize: number;
    };
    answer: {
      chunkId?: number;
      clientFileId?: number | string;
      finished?: number;
      hdUrl?: string;
      normalUrl?: string;
      photoId?: string;
      thumbUrl?: string;
    };
  };

  /**
   * Asks a phone with Android for everything it has. `GET /api/message/pull_mobile_msg`
   *
   * How it goes on is in docs/protocol/transfer.md.
   *
   * @experimental Never seen working with the real service.
   */
  "message.pull_mobile_msg": {
    params: {
      pc_name?: string;
      public_key: string;
      imei?: string;
      from_seq_id: number;
      is_retry: number;
      min_seq_id: number;
      temp_key: string;
    };
    answer: Record<string, unknown>;
  };

  /**
   * Whether a page is known to be dangerous. `POST /api/message/scanurl`
   *
   * Only `isSafe` true was seen. The service learns the address.
   *
   * It also says so of the pages that Google has for trying out such warnings (malware, phishing, unwanted programs), so Semlz does not rely on it. What is no address gets code 114.
   *
   * Seen working on 2026-12-28.
   */
  "message.scanurl": {
    params: {
      url: string;
    };
    answer: {
      isSafe?: boolean;
    };
  };

  /**
   * Uploads a recording. `POST /api/message/voice/upload`
   *
   * `type=2` is in the address, and the bytes are the part `chunkContent` of the multipart body: AAC, 16 kHz, one channel, bare (ADTS).
   *
   * The addresses come later, in frame 601 or queue 603: `act_type` is `voice_aac_success` with `fileId`, and `data` is `{"5": address as AMR, "6": address as AAC}`. See socket/0601-0.json.
   *
   * Seen working on 2026-12-27.
   */
  "message.voice.upload": {
    params: {
      chunkId: number;
      clientId: string;
      duration: number;
      fileName: string;
      fileSize: number;
      fileType: string;
      imei?: string;
      isE2EE: number;
      toid: string;
      totalChunk: number;
      totalSize: number;
    };
    answer: {
      chunkId?: number;
      clientFileId?: number | string;
      fileId?: string;
      finished?: number;
    };
  };

  /**
   * Changes our own picture. `POST /api/profile/upavatar`
   *
   * The picture is the form field `fileContent`, and `params` stand in the address, as with the picture of a group.
   *
   * Seen working on 2026-12-28.
   */
  "profile.upavatar": {
    params: {
      avatarSize: number;
      clientId: string;
      language?: string;
      metaData: string;
    };
    answer: string;
  };

  /**
   * Accepts a request. `POST /api/friend/accept`
   *
   * The request is what Semlz sends to the fake server; there is no real answer yet.
   *
   * @experimental Never seen working with the real service.
   */
  "friend.accept": {
    params: {
      fid: string;
      language?: string;
    };
    answer: string;
  };

  /**
   * Blocks the messages of someone. `POST /api/friend/block`
   *
   * The request is what Semlz sends to the fake server; there is no real answer yet.
   *
   * @experimental Never seen working with the real service.
   */
  "friend.block": {
    params: {
      fid: string;
      imei?: string;
    };
    answer: string;
  };

  /**
   * Whom we have blocked, with their profiles. `GET /api/friend/blocklistv2`
   *
   * `page` begins at 1.
   *
   * Seen working on 2026-12-28.
   */
  "friend.blocklistv2": {
    params: {
      avatar: number;
      count: number;
      page: number;
    };
    answer: {
      hasMore?: number;
      profiles?: {
        avatar?: string;
        bgavatar?: string;
        cover?: string;
        displayName?: string;
        dob?: number;
        gender?: number;
        isActive?: number;
        isActivePC?: number;
        isActiveWeb?: number;
        isFr?: number;
        isValid?: number;
        key?: number;
        lastActionTime?: number | string;
        lastUpdateTime?: number;
        phoneNumber?: string;
        sdob?: string;
        status?: string;
        type?: number;
        userId?: string;
        userKey?: string;
        username?: string;
        zaloName?: string;
      }[];
      version?: number | string;
    };
  };

  /**
   * What somebody is to us. `POST /api/friend/context/multiget`
   *
   * What `role` and `purpose` can be is not known.
   *
   * Seen working on 2026-12-28.
   */
  "friend.context.multiget": {
    params: {
      fids: string[];
      imei?: string;
    };
    answer: Record<string, {
      purpose?: string;
      role?: string[];
    }>;
  };

  /**
   * Hides what we post from somebody, or no longer. `POST /api/friend/feed/block`
   *
   * `isBlockFeed` is 1 or 0.
   *
   * Seen working on 2026-12-28.
   */
  "friend.feed.block": {
    params: {
      fid: string;
      imei?: string;
      isBlockFeed: number;
    };
    answer: string;
  };

  /**
   * Groups that someone is in as well. `POST /api/friend/group/related`
   *
   * Seen working on 2026-12-27.
   */
  "friend.group.related": {
    params: {
      friend_ids: string;
      imei?: string;
    };
    answer: {
      groupRelateds?: Record<string, string[]>;
    };
  };

  /**
   * When we looked at the requests of friends last. `GET /api/friend/last-read-contact-tab`
   *
   * Seen working on 2026-12-28.
   */
  "friend.last-read-contact-tab": {
    params: Record<string, unknown>;
    answer: {
      ts?: number | string;
    };
  };

  /**
   * Addresses of the codes that lead to people, for contact cards. `POST /api/friend/mget-qr`
   *
   * A POST although it changes nothing. The answer names each person by their id.
   *
   * Seen working on 2026-12-27.
   */
  "friend.mget-qr": {
    params: {
      fids: string[];
    };
    answer: Record<string, string>;
  };

  /**
   * Finds someone by their phone number. `GET /api/friend/profile/get`
   *
   * The request and the code 219 were seen on 2026-12-27; the answer with a person is invented after other clients.
   *
   * `phone` has digits only and starts with the country: 84 instead of the leading 0.
   *
   * The server counts these questions. Only ask for whole numbers that someone has confirmed.
   *
   * Error 216: Nobody has this number, or they do not want to be found by it
   *
   * Error 219: The same, for a number that never had an account
   *
   * @experimental Never seen working with the real service.
   */
  "friend.profile.get": {
    params: {
      avatar_size?: number;
      imei?: string;
      language?: string;
      phone: string;
      reqSrc?: number;
    };
    answer: {
      uid?: string;
      zalo_name?: string;
      display_name?: string;
      avatar?: string;
      status?: string;
      sdob?: string;
    };
  };

  /**
   * Finds several people by their phone numbers at once. `GET /api/friend/profile/multiget`
   *
   * The numbers with the country and without a plus. The answer has them as keys; those that nobody can be found by are missing.
   *
   * As with a single number, asking often is limited.
   *
   * Seen working on 2026-12-28.
   */
  "friend.profile.multiget": {
    params: {
      avatar_size?: number;
      language?: string;
      phones: string[];
    };
    answer: Record<string, {
      avatar?: string;
      bizPkg?: {
        pkgId?: number;
      };
      cover?: string;
      display_name?: string;
      dob?: number;
      gender?: number;
      globalId?: string;
      isEnterpriseAccount?: number;
      sdob?: string;
      status?: string;
      uid?: string;
      zalo_name?: string;
    }>;
  };

  /**
   * Says that we have looked at them. `POST /api/friend/read-contact-tab`
   *
   * `ts` in seconds was accepted.
   *
   * Seen working on 2026-12-28.
   */
  "friend.read-contact-tab": {
    params: {
      ts: number;
    };
    answer: string;
  };

  /**
   * Requests by others, and suggested friends. `GET /api/friend/recommendsv2/list`
   *
   * The list was empty when recorded.
   *
   * `recommType` 2 is a request to us, with the words in `recommInfo.message`. The others are suggestions.
   *
   * Seen working on 2026-12-27.
   */
  "friend.recommendsv2.list": {
    params: {
      imei?: string;
    };
    answer: {
      collapseMsgListConfig?: {
        collapseId?: number;
        collapseXItem?: number;
        collapseYItem?: number;
      };
      expiredDuration?: number;
      recommItems?: unknown[];
    };
  };

  /**
   * Someone who was suggested is not to be suggested again. `POST /api/friend/recommendsv2/remove`
   *
   * `src` and `type` are `recommSrc` and `recommType` of the entry in `friend.recommendsv2.list`, or -1.
   *
   * Taken from the official client. The account for trials has no suggestions, so nothing could be removed yet.
   *
   * @experimental Never seen working with the real service.
   */
  "friend.recommendsv2.remove": {
    params: {
      uid: string;
      src?: number;
      type?: number;
    };
    answer: Record<string, unknown>;
  };

  /**
   * Declines a request. `POST /api/friend/reject`
   *
   * The request is what Semlz sends to the fake server; there is no real answer yet.
   *
   * @experimental Never seen working with the real service.
   */
  "friend.reject": {
    params: {
      fid: string;
    };
    answer: string;
  };

  /**
   * Ends a friendship. `POST /api/friend/remove`
   *
   * The request is what Semlz sends to the fake server; there is no real answer yet.
   *
   * @experimental Never seen working with the real service.
   */
  "friend.remove": {
    params: {
      fid: string;
      imei?: string;
    };
    answer: string;
  };

  /**
   * How we stand with someone. `GET /api/friend/reqstatus`
   *
   * `is_requested`: we have asked them; `is_requesting`: they have asked us.
   *
   * Not used: the lists of requests tell the same.
   *
   * Seen working on 2026-12-27.
   */
  "friend.reqstatus": {
    params: {
      fid: string;
      imei?: string;
    };
    answer: {
      addFriendPrivacy?: number;
      isSeenFriendReq?: boolean;
      is_friend?: number;
      is_requested?: number;
      is_requesting?: number;
    };
  };

  /**
   * Requests to become friends that we sent. `GET /api/friend/requested/list`
   *
   * The key of each entry is the user's id.
   *
   * Those that others sent to us are in `recommendsv2/list`.
   *
   * Seen working on 2026-12-27.
   */
  "friend.requested.list": {
    params: {
      imei?: string;
    };
    answer: Record<string, {
      avatar?: string;
      bizPkg?: {
        label?: {
          EN?: string;
          VI?: string;
          bg_color?: string;
          title_color?: string;
        };
        pkgId?: number;
      };
      displayName?: string;
      fReqInfo?: {
        message?: string;
        src?: number;
        time?: number;
      };
      globalId?: string;
      isEnterpriseAccount?: number;
      userId?: string;
      zaloName?: string;
    }>;
  };

  /**
   * Asks someone to become a friend. `POST /api/friend/sendreq`
   *
   * The request is what Semlz sends to the fake server; there is no real answer yet.
   *
   * @experimental Never seen working with the real service.
   */
  "friend.sendreq": {
    params: {
      toid: string;
      msg: string;
      reqsrc?: number;
      imei?: string;
      language?: string;
      srcParams?: string;
    };
    answer: string;
  };

  /**
   * Takes them again. `POST /api/friend/unblock`
   *
   * The request is what Semlz sends to the fake server; there is no real answer yet.
   *
   * @experimental Never seen working with the real service.
   */
  "friend.unblock": {
    params: {
      fid: string;
      imei?: string;
    };
    answer: string;
  };

  /**
   * Takes back a request that we sent. `POST /api/friend/undo`
   *
   * The request is what Semlz sends to the fake server; there is no real answer yet.
   *
   * @experimental Never seen working with the real service.
   */
  "friend.undo": {
    params: {
      fid: string;
    };
    answer: string;
  };

  /**
   * Pins a message for two people, or in one's own notes. `GET /api/friendboard/create`
   *
   * `type` 2 is a message. `params` is JSON as text; `msg_type` is one of the numbers for kinds in quotes. `title` is shown instead of the message.
   *
   * `version` is the one of the list. One source tells of the error 183 if it is an old one; 0 was accepted for a list that had never been used.
   *
   * Seen working on 2026-12-27.
   */
  "friendboard.create": {
    params: {
      conversationId: string;
      imei?: string;
      lang?: string;
      topic: {
        color: number;
        duration: number;
        emoji: string;
        params: string;
        pinAct: number;
        repeat: number;
        src: number;
        startTime: number;
        type: number;
      };
      version: number;
    };
    answer: {
      data?: {
        color?: number;
        createTime?: number | string;
        creatorId?: string;
        duration?: number;
        editTime?: number | string;
        editorId?: string;
        emoji?: string;
        id?: string;
        params?: string;
        repeat?: number;
        startTime?: number;
        type?: number;
      };
      version?: number | string;
    };
  };

  /**
   * Pinned messages of two people, or of one's own notes. `GET /api/friendboard/list`
   *
   * `data` is empty if there are none.
   *
   * Seen working on 2026-12-27.
   */
  "friendboard.list": {
    params: {
      conversationId: string;
      imei?: string;
      version: number;
    };
    answer: {
      data?: {
        color?: number;
        createTime?: number | string;
        creatorId?: string;
        duration?: number;
        editTime?: number | string;
        editorId?: string;
        emoji?: string;
        id?: string;
        params?: string;
        repeat?: number;
        startTime?: number;
        type?: number;
      }[];
      version?: number | string;
    };
  };

  /**
   * Releases pinned messages of two people. `GET /api/friendboard/multi_unpin`
   *
   * Seen working on 2026-12-27.
   */
  "friendboard.multi_unpin": {
    params: {
      conversationId: string;
      imei?: string;
      lang?: string;
      topics: {
        topicId: string;
        topicType: number;
      }[];
      version: number | string;
    };
    answer: {
      data?: unknown;
      version?: number | string;
    };
  };

  /**
   * Makes people deputies. `GET /api/group/admins/add`
   *
   * Seen working on 2026-12-28.
   */
  "group.admins.add": {
    params: {
      grid: string;
      members: string[];
      imei?: string;
    };
    answer: string;
  };

  /**
   * Makes deputies ordinary members again. `GET /api/group/admins/remove`
   *
   * Seen working on 2026-12-28.
   */
  "group.admins.remove": {
    params: {
      grid: string;
      members: string[];
      imei?: string;
    };
    answer: string;
  };

  /**
   * Keeps members from joining a group again. `GET /api/group/blockedmems/add`
   *
   * Codes: 161 no such group, 166 not allowed.
   *
   * Whoever is a member leaves the group by that. Being let in again does not bring them back.
   *
   * Seen working on 2026-12-28.
   */
  "group.blockedmems.add": {
    params: {
      grid: string;
      members: string[];
    };
    answer: string;
  };

  /**
   * Those who may not join a group again. `GET /api/group/blockedmems/list`
   *
   * Whoever does not manage the group gets 114 (2026-12-28).
   *
   * `page` counts from 1.
   *
   * Seen working on 2026-12-28.
   */
  "group.blockedmems.list": {
    params: {
      grid: string;
      page: number;
      count: number;
      imei?: string;
    };
    answer: {
      blocked_members?: {
        id?: string;
        dName?: string;
        avatar?: string;
      }[];
      has_more?: number;
    };
  };

  /**
   * Lets people join a group again. `GET /api/group/blockedmems/remove`
   *
   * Seen working on 2026-12-28.
   */
  "group.blockedmems.remove": {
    params: {
      grid: string;
      members: string[];
    };
    answer: string;
  };

  /**
   * Makes someone else the owner. `GET /api/group/change-owner`
   *
   * The request is what Semlz sends to the fake server; there is no real answer yet.
   *
   * @experimental Never seen working with the real service.
   */
  "group.change-owner": {
    params: {
      grid: string;
      newAdminId: string;
      imei?: string;
      language?: string;
    };
    answer: {
      time?: number | string;
    };
  };

  /**
   * Creates a group. `POST /api/group/create/v2`
   *
   * `errorMembers` holds those who could not be added, and the answer is a success even then.
   *
   * Seen working on 2026-12-28.
   */
  "group.create.v2": {
    params: {
      clientId?: number | string;
      gname: string;
      gdesc?: unknown;
      members: string[];
      membersTypes?: number[];
      nameChanged?: number;
      createLink?: number;
      clientLang?: string;
      imei?: string;
      zsource?: number;
    };
    answer: {
      groupId?: string;
      groupType?: number;
      sucessMembers?: string[];
      errorMembers?: unknown[];
      error_data?: Record<string, unknown>;
    };
  };

  /**
   * Deletes messages of a group on our side. `POST /api/group/deletemsg`
   *
   * The request is what Semlz sends to the fake server; there is no real answer yet.
   *
   * Short conversation ids (`7`) belong to the fake server.
   *
   * @experimental Never seen working with the real service.
   */
  "group.deletemsg": {
    params: {
      cliMsgId: number | string;
      grid: string;
      msgs: {
        cliMsgId: number | string;
        destId: string;
        globalMsgId: number | string;
        ownerId: string;
      }[];
      onlyMe: number;
    };
    answer: unknown;
  };

  /**
   * Ends a group for everyone. `POST /api/group/disperse`
   *
   * Seen working on 2026-12-28.
   */
  "group.disperse": {
    params: {
      grid: string;
      imei?: string;
    };
    answer: string;
  };

  /**
   * Up to where messages of a group were received and seen. `POST /api/group/getStatusMsg`
   *
   * `param` is JSON as text, and so is `data`. Without `ids` it is refused.
   *
   * Error 112: `ids` are missing
   *
   * Seen working on 2026-12-28.
   */
  "group.getStatusMsg": {
    params: {
      param: string;
    };
    answer: {
      data?: string;
      status?: number;
    };
  };

  /**
   * Ids and versions of the groups we are in. `GET /api/group/getlg/v4`
   *
   * Seen working on 2026-12-27.
   */
  "group.getlg.v4": {
    params: Record<string, never>;
    answer: {
      gridVerMap?: Record<string, string>;
      version?: string;
    };
  };

  /**
   * Details of groups. `POST /api/group/getmg-v2`
   *
   * Seen working on 2026-12-27.
   */
  "group.getmg-v2": {
    params: {
      gridVerMap: string;
      imei?: string;
    };
    answer: {
      gridInfoMap?: Record<string, {
        adminIds?: unknown[];
        admins?: unknown[];
        avt?: string;
        createdTime?: number | string;
        creatorId?: string;
        currentMems?: unknown[];
        desc?: string;
        e2ee?: number;
        extraInfo?: {
          enable_media_store?: number;
        };
        fullAvt?: string;
        globalId?: string;
        groupId?: string;
        hasMoreMember?: number;
        maxMember?: number;
        memVerList?: string[];
        memberIds?: unknown[];
        name?: string;
        pendingApprove?: {
          time?: number | string;
          uids?: unknown;
        };
        setting?: {
          addMemberOnly?: number;
          banDuration?: number;
          bannFeature?: number;
          blockName?: number;
          dirtyMedia?: number;
          enableMsgHistory?: number;
          joinAppr?: number;
          lockCreatePoll?: number;
          lockCreatePost?: number;
          lockSendMsg?: number;
          lockViewMember?: number;
          setTopicOnly?: number;
          signAdminMsg?: number;
        };
        status?: number;
        subType?: number;
        totalMember?: number;
        type?: number;
        updateMems?: unknown[];
        version?: string;
        visibility?: number;
      }>;
      removedsGroup?: unknown[];
      unchangedsGroup?: unknown[];
    };
  };

  /**
   * Older messages of a group. `GET /api/group/history`
   *
   * The request is what Semlz sends to the fake server; there is no real answer yet.
   *
   * Short conversation ids (`7`) belong to the fake server.
   *
   * On 2026-12-27 the service answered with HTTP status 404.
   *
   * @experimental Never seen working with the real service.
   */
  "group.history": {
    params: {
      count: number;
      grid: string;
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Says yes to an invitation into a group. `GET /api/group/inv-box/join`
   *
   * The names are those of the official client for computers. Not tried by us yet.
   *
   * 240 means that someone there has to agree, as with a link.
   *
   * @experimental Never seen working with the real service.
   */
  "group.inv-box.join": {
    params: {
      grid: string;
      lang?: string;
    };
    answer: string;
  };

  /**
   * Groups that others want us in. `GET /api/group/inv-box/list`
   *
   * Only an empty list has been seen. What an invitation looks like is from the official client for computers.
   *
   * `type` 1 waits for somebody there to agree.
   *
   * `lastGroupId` is that of the last one on the page before.
   *
   * Seen working on 2026-12-28.
   */
  "group.inv-box.list": {
    params: {
      mpage: number;
      page: number;
      invPerPage: number;
      mcount: number;
      lastGroupId?: unknown;
      avatar_size: number;
      member_avatar_size: number;
    };
    answer: {
      hasMore?: boolean;
      total?: number;
      invitations?: {
        type?: number;
        expiredTs?: number | string;
        groupInfo?: {
          groupId?: string;
          name?: string;
          avt?: string;
          creatorId?: string;
          totalMember?: number;
          currentMems?: {
            id?: string;
            dName?: string;
            zaloName?: string;
            avatar?: string;
          }[];
        };
        inviterInfo?: {
          id?: string;
          dName?: string;
          zaloName?: string;
          avatar?: string;
        };
      }[];
    };
  };

  /**
   * Says no to invitations into groups. `GET /api/group/inv-box/mdel-inv`
   *
   * The names are those of the official client for computers. Not tried by us yet.
   *
   * With `block` 1 the group cannot invite us again.
   *
   * @experimental Never seen working with the real service.
   */
  "group.inv-box.mdel-inv": {
    params: {
      invitations: string;
      block: number;
    };
    answer: string;
  };

  /**
   * Adds people to a group. `POST /api/group/invite/v2`
   *
   * `errorMembers` holds those who could not be added, and the answer is a success even then.
   *
   * Seen working on 2026-12-28.
   */
  "group.invite.v2": {
    params: {
      grid: string;
      members: string[];
      imei?: string;
      memberTypes?: number[];
      clientLang?: string;
    };
    answer: {
      errorMembers?: unknown[];
      error_data?: Record<string, unknown>;
    };
  };

  /**
   * Removes people from a group. `POST /api/group/kickout`
   *
   * Seen working on 2026-12-28.
   */
  "group.kickout": {
    params: {
      grid: string;
      members: string[];
      imei?: string;
    };
    answer: {
      errorMembers?: unknown[];
    };
  };

  /**
   * Leaves a group. `POST /api/group/leave`
   *
   * The request is what Semlz sends to the fake server; there is no real answer yet.
   *
   * With `silent` 1 only the owner and the deputies are told.
   *
   * Only one group at a time.
   *
   * @experimental Never seen working with the real service.
   */
  "group.leave": {
    params: {
      grids: string[];
      imei?: string;
      silent?: number;
      language?: string;
    };
    answer: {
      memberError?: unknown[];
    };
  };

  /**
   * The link for joining a group, if there is one. `GET /api/group/link/detail`
   *
   * With `enabled` 1 there are also `link` and `expiration_date`.
   *
   * Seen working on 2026-12-28.
   */
  "group.link.detail": {
    params: {
      grid: string;
      imei?: string;
    };
    answer: {
      enabled?: number;
    };
  };

  /**
   * Switches the link for joining off. `GET /api/group/link/disable`
   *
   * Seen working on 2026-12-28.
   */
  "group.link.disable": {
    params: {
      grid: string;
    };
    answer: string;
  };

  /**
   * What a group is like that a link leads to. `GET /api/group/link/ginfo`
   *
   * Members come in pages, from `mpage` 1 on.
   *
   * Error 227: There is no such link, or not any more
   *
   * Seen working on 2026-12-28.
   */
  "group.link.ginfo": {
    params: {
      link: string;
      avatar_size: number;
      member_avatar_size: number;
      mpage: number;
    };
    answer: {
      groupId?: string;
      name?: string;
      desc?: string;
      type?: number;
      creatorId?: string;
      avt?: string;
      fullAvt?: string;
      adminIds?: unknown[];
      admins?: unknown[];
      currentMems?: {
        id?: string;
        dName?: string;
        zaloName?: string;
        avatar?: string;
        avatar_25?: string;
        accountStatus?: number;
        type?: number;
      }[];
      hasMoreMember?: number;
      subType?: number;
      totalMember?: number;
      setting?: {
        joinAppr?: number;
        addMemberOnly?: number;
        banDuration?: number;
        bannFeature?: number;
        blockName?: number;
        dirtyMedia?: number;
        enableMsgHistory?: number;
        lockCreatePoll?: number;
        lockCreatePost?: number;
        lockSendMsg?: number;
        lockViewMember?: number;
        setTopicOnly?: number;
        signAdminMsg?: number;
      };
      globalId?: string;
    };
  };

  /**
   * Joins a group with a link. `GET /api/group/link/join`
   *
   * The request is what Semlz sends to the fake server; there is no real answer yet.
   *
   * Error 178: We are in it already
   *
   * Error 227: There is no such link, or not any more
   *
   * Error 240: Someone in the group has to agree first
   *
   * @experimental Never seen working with the real service.
   */
  "group.link.join": {
    params: {
      link: string;
      clientLang?: string;
    };
    answer: string;
  };

  /**
   * Makes a link for joining a group. `GET /api/group/link/new`
   *
   * Seen working on 2026-12-28.
   */
  "group.link.new": {
    params: {
      grid: string;
      imei?: string;
    };
    answer: {
      link?: string;
      expiration_date?: number | string;
      enabled?: number;
    };
  };

  /**
   * Sends text that mentions someone to a group. `POST /api/group/mention`
   *
   * Short conversation ids (`7`) belong to the fake server.
   *
   * Seen working on 2026-12-28.
   */
  "group.mention": {
    params: {
      clientId?: number;
      grid: string;
      imei?: string;
      language?: string;
      mentionInfo: string;
      message: string;
      ttl?: number;
      visibility: number;
      textProperties?: string;
    };
    answer: {
      msgId?: string;
    };
  };

  /**
   * Recalls several messages of a group at once. `POST /api/group/multi_undomsg`
   *
   * `cliMsgId` is a new number for each, `cliMsgIdUndo` the one that it was sent with. `data` has the numbers of the notices.
   *
   * Seen working on 2026-12-28.
   */
  "group.multi_undomsg": {
    params: {
      grid: string;
      msgs: {
        cliMsgId: number | string;
        cliMsgIdUndo: number | string;
        globalMsgId: number | string;
      }[];
    };
    answer: {
      data?: Record<string, string>;
      status?: number;
    };
  };

  /**
   * Those who wait to be let into a group. `GET /api/group/pending-mems/list`
   *
   * The request is what Semlz sends to the fake server; there is no real answer yet.
   *
   * Only the owner and the deputies may ask.
   *
   * @experimental Never seen working with the real service.
   */
  "group.pending-mems.list": {
    params: {
      grid: string;
      imei?: string;
    };
    answer: {
      time?: number | string;
      users?: {
        uid?: string;
        dpn?: string;
        avatar?: string;
        user_submit?: unknown;
      }[];
    };
  };

  /**
   * Lets someone into a group, or not. `GET /api/group/pending-mems/review`
   *
   * The request is what Semlz sends to the fake server; there is no real answer yet.
   *
   * Each person has a code of their own: 0 done, 166 not allowed, 170 not waiting any more, 178 in the group already.
   *
   * @experimental Never seen working with the real service.
   */
  "group.pending-mems.review": {
    params: {
      grid: string;
      members: string[];
      isApprove: number;
    };
    answer: Record<string, number>;
  };

  /**
   * Whether a group can become a community. `GET /api/group/quota/community`
   *
   * `error_message_localize` says why not.
   *
   * Seen working on 2026-12-28.
   */
  "group.quota.community": {
    params: {
      grId: string;
      language?: string;
    };
    answer: {
      canUpgr?: boolean;
      curComm?: number;
      error_message_localize?: string;
      quotaComm?: number;
    };
  };

  /**
   * Replies to a message in a group. `POST /api/group/quote`
   *
   * Seen working on 2026-12-27.
   */
  "group.quote": {
    params: {
      clientId?: number | string;
      grid: string;
      imei?: string;
      language?: string;
      message: string;
      qmsg: string;
      qmsgCliId: number | string;
      qmsgId: number | string;
      qmsgOwner: number | string;
      qmsgTs: number | string;
      qmsgType: number;
      visibility: number;
      textProperties?: string;
      qmsgAttach?: string;
      mentionInfo?: string;
      ttl?: number;
    };
    answer: {
      msgId?: string;
    };
  };

  /**
   * Tells a group that we have seen a message. `POST /api/group/seenv2`
   *
   * Seen working on 2026-12-27.
   */
  "group.seenv2": {
    params: {
      imei?: string;
      msgInfos: string;
    };
    answer: {
      status?: number;
    };
  };

  /**
   * Sends words with a link and what is behind it to a group. `POST /api/group/sendlink`
   *
   * `mentionInfo` is JSON as text, as in /api/group/mention.
   *
   * Seen working on 2026-12-28.
   */
  "group.sendlink": {
    params: {
      msg: string;
      href: string;
      src: string;
      title: string;
      desc: string;
      language?: string;
      thumb: string;
      type: number;
      media: string;
      clientId?: number | string;
      imei?: string;
      ttl?: number;
      grid: string;
      mentionInfo?: string;
    };
    answer: {
      msgId?: string;
    };
  };

  /**
   * Sends text to a group. `POST /api/group/sendmsg`
   *
   * Seen working on 2026-12-27.
   */
  "group.sendmsg": {
    params: {
      clientId?: number | string;
      grid: string;
      imei?: string;
      message: string;
      textProperties?: string;
      visibility: number;
      ttl?: number;
    };
    answer: {
      msgId?: string;
    };
  };

  /**
   * Changes what members of a group may do. `GET /api/group/setting/update`
   *
   * All of them are sent every time. What is there now is in `setting` of `getmg-v2`.
   *
   * Seen working on 2026-12-28.
   */
  "group.setting.update": {
    params: {
      blockName: number;
      signAdminMsg: number;
      setTopicOnly: number;
      enableMsgHistory: number;
      joinAppr: number;
      lockCreatePost: number;
      lockCreatePoll: number;
      lockSendMsg: number;
      lockViewMember: number;
      bannFeature: number;
      dirtyMedia: number;
      banDuration: number;
      blocked_members: unknown[];
      grid: string;
      imei?: string;
    };
    answer: string;
  };

  /**
   * Sends a sticker to a group. `POST /api/group/sticker`
   *
   * Seen working on 2026-12-27.
   */
  "group.sticker": {
    params: {
      cateId: number;
      clientId?: number | string;
      grid: string;
      imei?: string;
      stickerId: number;
      ttl?: number;
      type: number;
      zsource?: number;
    };
    answer: {
      msgId?: string;
    };
  };

  /**
   * Tells a group that we are typing. `POST /api/group/typing`
   *
   * Seen working on 2026-12-27.
   */
  "group.typing": {
    params: {
      grid: string;
      imei?: string;
    };
    answer: string;
  };

  /**
   * Recalls a message of ours in a group. `POST /api/group/undomsg`
   *
   * Seen working on 2026-12-27.
   */
  "group.undomsg": {
    params: {
      cliMsgIdUndo: string;
      clientId?: number | string;
      grid: string;
      imei?: string;
      msgId: string;
      visibility: number;
    };
    answer: {
      status?: number;
    };
  };

  /**
   * Gives a group another name. `POST /api/group/updateinfo`
   *
   * Seen working on 2026-12-28.
   */
  "group.updateinfo": {
    params: {
      gname: string;
      grid: string;
      imei?: string;
    };
    answer: {
      status?: number;
    };
  };

  /**
   * What a group is to us. `POST /api/group/userctx/multiget`
   *
   * As `context/multiget` for people.
   *
   * Seen working on 2026-12-28.
   */
  "group.userctx.multiget": {
    params: {
      grids: string[];
      imei?: string;
    };
    answer: Record<string, {
      purpose?: string;
      role?: string[];
    }>;
  };

  /**
   * Asks a group a question. `POST /api/poll/create`
   *
   * The group gets it as a message of the type `group.poll`.
   *
   * `expired_time` is in ms, or 0.
   *
   * Seen working on 2026-12-27.
   */
  "poll.create": {
    params: {
      allow_add_new_option: boolean;
      allow_multi_choices: boolean;
      expired_time: number;
      group_id: string;
      imei?: string;
      is_anonymous: boolean;
      is_hide_vote_preview: boolean;
      options: string[];
      pinAct: boolean;
      poll_type: number;
      question: string;
      src: number;
    };
    answer: {
      allow_add_new_option?: boolean;
      allow_multi_choices?: boolean;
      closed?: boolean;
      created_time?: number | string;
      creator?: string;
      expired_time?: number;
      is_anonymous?: boolean;
      is_hide_vote_preview?: boolean;
      joined?: boolean;
      num_vote?: number;
      options?: {
        content?: string;
        option_id?: number;
        voted?: boolean;
        voters?: unknown[];
        votes?: number;
      }[];
      poll_id?: number;
      poll_type?: number;
      question?: string;
      updated_time?: number | string;
    };
  };

  /**
   * A poll with its answers and who chose them. `POST /api/poll/detail`
   *
   * Seen working on 2026-12-27.
   */
  "poll.detail": {
    params: {
      imei?: string;
      poll_id: number;
    };
    answer: {
      allow_add_new_option?: boolean;
      allow_multi_choices?: boolean;
      closed?: boolean;
      created_time?: number | string;
      creator?: string;
      expired_time?: number;
      is_anonymous?: boolean;
      is_hide_vote_preview?: boolean;
      joined?: boolean;
      num_vote?: number;
      options?: {
        content?: string;
        option_id?: number;
        voted?: boolean;
        voters?: string[];
        votes?: number;
      }[];
      poll_id?: number;
      poll_type?: number;
      question?: string;
      updated_time?: number | string;
    };
  };

  /**
   * Closes a poll for good. `POST /api/poll/end`
   *
   * Seen working on 2026-12-27.
   */
  "poll.end": {
    params: {
      imei?: string;
      poll_id: number;
    };
    answer: string;
  };

  /**
   * Adds answers to a poll. `GET /api/poll/option/add`
   *
   * `new_options` is JSON as text: `[{"voted": false, "content": "…"}]`.
   *
   * Seen working on 2026-12-27.
   */
  "poll.option.add": {
    params: {
      new_options: string;
      poll_id: number;
      voted_option_ids: number[];
    };
    answer: {
      options?: {
        content?: string;
        option_id?: number;
        voted?: boolean;
        voters?: string[];
        votes?: number;
      }[];
    };
  };

  /**
   * Shows a poll in its group again. `POST /api/poll/share`
   *
   * Seen working on 2026-12-28.
   */
  "poll.share": {
    params: {
      imei?: string;
      poll_id: number;
    };
    answer: string;
  };

  /**
   * Chooses answers of a poll. `GET /api/poll/vote`
   *
   * `option_ids` are all that are chosen from now on; an empty list takes the vote back. Unknown ids are ignored without an error.
   *
   * Seen working on 2026-12-27.
   */
  "poll.vote": {
    params: {
      imei?: string;
      option_ids: number[];
      poll_id: number;
    };
    answer: {
      options?: {
        content?: string;
        option_id?: number;
        voted?: boolean;
        voters?: string[];
        votes?: number;
      }[];
    };
  };

  /**
   * Polls and notes of a group. `GET /api/board/list`
   *
   * `boardType` is 1 for notes and reminders, 2 for pinned messages, 3 for polls. Reminders have a `startTime` above 0.
   *
   * Seen working on 2026-12-27.
   */
  "board.list": {
    params: {
      board_type: number;
      count: number;
      group_id: string;
      imei?: string;
      last_id: number;
      last_type: number;
      page: number;
    };
    answer: {
      count?: number;
      items?: {
        boardType?: number;
        data?: {
          allow_add_new_option?: boolean;
          allow_multi_choices?: boolean;
          closed?: boolean;
          color?: number;
          createTime?: number | string;
          created_time?: number | string;
          creator?: string;
          creatorId?: string;
          duration?: number;
          editTime?: number | string;
          editorId?: string;
          emoji?: string;
          expired_time?: number;
          id?: string;
          is_anonymous?: boolean;
          is_hide_vote_preview?: boolean;
          joined?: boolean;
          num_vote?: number;
          options?: {
            content?: string;
            option_id?: number;
            voted?: boolean;
            voters?: string[];
            votes?: number;
          }[];
          params?: string;
          poll_id?: number;
          poll_type?: number;
          question?: string;
          repeat?: number;
          startTime?: number;
          type?: number;
          updated_time?: number | string;
        };
      }[];
    };
  };

  /**
   * Reminders of a group. `GET /api/board/listReminder`
   *
   * Called for real on 2026-12-27.
   *
   * Error 114: the group's id is empty
   *
   * Error -1: there are none (according to a reference project)
   *
   * @experimental Never seen working with the real service.
   */
  "board.listReminder": {
    params: {
      imei?: string;
      objectData: string;
    };
    answer: unknown;
  };

  /**
   * Releases pinned messages of a group. `GET /api/board/multi_unpin`
   *
   * What was pinned stays on the board as an entry of `type` 2, until `/api/board/topic/remove` removes it.
   *
   * Seen working on 2026-12-27.
   */
  "board.multi_unpin": {
    params: {
      boardVersion: number | string;
      grid: string;
      imei?: string;
      topics: {
        topicId: string;
        topicType: number;
      }[];
    };
    answer: string;
  };

  /**
   * Makes a reminder for two people. `POST /api/board/oneone/create`
   *
   * `objectData` is JSON as text; `startTime` is in ms. `repeat`: 0 once, 2 weekly (live); 1 daily, 3 monthly (one source). The server makes up `repeatRule` itself.
   *
   * Afterwards both sides get a `chat.ecard` message and frame 601 with `create_reminder11`.
   *
   * Seen working on 2026-12-27.
   */
  "board.oneone.create": {
    params: {
      objectData: string;
      imei?: string;
    };
    answer: {
      color?: number;
      createTime?: number | string;
      creatorUid?: string;
      editTime?: number | string;
      emoji?: string;
      endTime?: number;
      onlyMe?: number;
      params?: {
        setTitle?: boolean;
        title?: string;
      };
      reminderId?: string;
      repeat?: number;
      repeatRule?: unknown[];
      startTime?: number | string;
      toUid?: string;
      type?: number;
    };
  };

  /**
   * Reminders of a conversation of two. `GET /api/board/oneone/list`
   *
   * The answer is a bare list.
   *
   * Error -1: there are none
   *
   * Seen working on 2026-12-27.
   */
  "board.oneone.list": {
    params: {
      imei?: string;
      objectData: string;
    };
    answer: {
      color?: number;
      createTime?: number | string;
      creatorUid?: string;
      editTime?: number | string;
      emoji?: string;
      endTime?: number;
      onlyMe?: number;
      params?: {
        setTitle?: boolean;
        title?: string;
      };
      reminderId?: string;
      repeat?: number;
      repeatRule?: unknown[];
      startTime?: number | string;
      toUid?: string;
      type?: number;
    }[];
  };

  /**
   * Removes a reminder of two people. `POST /api/board/oneone/remove`
   *
   * Answers with a number whose meaning is unknown.
   *
   * Seen working on 2026-12-27.
   */
  "board.oneone.remove": {
    params: {
      reminderId: string;
      uid: string;
    };
    answer: number;
  };

  /**
   * Changes a reminder between two people. `POST /api/board/oneone/update`
   *
   * As with `create`, and `reminderId` says which one.
   *
   * @experimental Never seen working with the real service.
   */
  "board.oneone.update": {
    params: {
      objectData: string;
    };
    answer: unknown;
  };

  /**
   * Pinned messages of a group. `GET /api/board/pin/list`
   *
   * Notes can be pinned as well. They have the `type` 0.
   *
   * `pinLimit` is how many there can be. What the server says beyond that was not tried.
   *
   * Error 265: nothing was ever pinned there
   *
   * Seen working on 2026-12-27.
   */
  "board.pin.list": {
    params: {
      boardVersion: number;
      groupId: string;
      imei?: string;
    };
    answer: {
      boardVersion?: number | string;
      groupId?: string;
      items?: {
        color?: number;
        createTime?: number | string;
        creatorId?: string;
        duration?: number;
        editTime?: number | string;
        editorId?: string;
        emoji?: string;
        id?: string;
        params?: string;
        repeat?: number;
        startTime?: number;
        type?: number;
      }[];
      pinLimit?: number;
    };
  };

  /**
   * Puts what is pinned in a group into another order. `POST /api/board/pin/update`
   *
   * All of them have to be named, with the `boardVersion` of `pin/list`. `topicType` is 0 for a note, 2 for a message and 3 for a poll.
   *
   * Seen working on 2026-12-28.
   */
  "board.pin.update": {
    params: {
      boardVersion: number | string;
      groupId: string;
      topics: {
        topicId: string;
        topicType: number;
      }[];
    };
    answer: string;
  };

  /**
   * Pins a note or a poll of a group. `GET /api/board/pinv2`
   *
   * `type` as in `pin/update`. The answer is how it stands on the board.
   *
   * Seen working on 2026-12-28.
   */
  "board.pinv2": {
    params: {
      grid: string;
      topicId: string;
      type: number;
    };
    answer: {
      color?: number;
      createTime?: number | string;
      creatorId?: string;
      duration?: number;
      editTime?: number | string;
      editorId?: string;
      emoji?: string;
      id?: string;
      params?: string;
      repeat?: number;
      startTime?: number;
      type?: number;
    };
  };

  /**
   * Writes a note for a group, or a reminder, or pins a message. `POST /api/board/topic/createv2`
   *
   * A note has the `startTime` -1. The `title` is inside `params`, which is JSON as text.
   *
   * With `type` 2 and `pinAct` 1 it pins a message. `params` is then as in `friendboard.create`.
   *
   * Seen working on 2026-12-27.
   */
  "board.topic.createv2": {
    params: {
      color: number;
      duration: number;
      emoji: string;
      grid: string;
      imei?: string;
      params: string;
      pinAct: number;
      repeat: number;
      src: number;
      startTime: number;
      type: number;
    };
    answer: {
      color?: number;
      createTime?: number | string;
      creatorId?: string;
      duration?: number;
      editTime?: number | string;
      editorId?: string;
      emoji?: string;
      id?: string;
      params?: string;
      repeat?: number;
      startTime?: number;
      type?: number;
    };
  };

  /**
   * One reminder of a group. `GET /api/board/topic/getReminder`
   *
   * Seen working on 2026-12-28.
   */
  "board.topic.getReminder": {
    params: {
      eventId: string;
      imei?: string;
    };
    answer: {
      color?: number;
      createTime?: number | string;
      creatorId?: string;
      duration?: number;
      editTime?: number | string;
      editorId?: string;
      emoji?: string;
      eventType?: number;
      groupId?: string;
      id?: string;
      onlyMe?: number;
      params?: {
        setTitle?: boolean;
        title?: string;
      };
      repeat?: number;
      repeatData?: unknown[];
      repeatInfo?: unknown;
      repeatRule?: unknown[];
      responseMem?: {
        acceptMember?: number;
        myResp?: number;
        rejectMember?: number;
      };
      startTime?: number | string;
      type?: number;
    };
  };

  /**
   * Who comes to what a group is reminded of, and who does not. `GET /api/board/topic/listResponseEvent`
   *
   * Two lists of ids.
   *
   * Seen working on 2026-12-28.
   */
  "board.topic.listResponseEvent": {
    params: {
      eventId: string;
    };
    answer: {
      acceptMember?: string[];
      rejectMember?: string[];
    };
  };

  /**
   * Removes a note or a reminder of a group. `POST /api/board/topic/remove`
   *
   * Seen working on 2026-12-27.
   */
  "board.topic.remove": {
    params: {
      grid: string;
      imei?: string;
      topicId: string;
    };
    answer: string;
  };

  /**
   * Says whether we come to what a group is reminded of. `POST /api/board/topic/updateEventResponse`
   *
   * `type` 1 is yes and 2 is no.
   *
   * A reminder of a group then has `responseMem`: `{acceptMember, rejectMember, myResp}`, two counts and our own answer, 0 for none.
   *
   * Seen working on 2026-12-28.
   */
  "board.topic.updateEventResponse": {
    params: {
      grid: string;
      type: number;
      eventId: string;
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Changes a note of a group. `POST /api/board/topic/updatev2`
   *
   * `pinAct` is 1 to pin it and 2 not to.
   *
   * Seen working on 2026-12-27.
   */
  "board.topic.updatev2": {
    params: {
      color: number;
      duration: number;
      emoji: string;
      grid: string;
      imei?: string;
      params: string;
      pinAct: number;
      repeat: number;
      startTime: number;
      topicId: string;
      type: number;
    };
    answer: {
      color?: number;
      createTime?: number | string;
      creatorId?: string;
      duration?: number;
      editTime?: number | string;
      editorId?: string;
      emoji?: string;
      id?: string;
      params?: string;
      repeat?: number;
      startTime?: number;
      type?: number;
    };
  };

  /**
   * Releases one thing that is pinned. `GET /api/board/unpinv2`
   *
   * Seen working on 2026-12-28.
   */
  "board.unpinv2": {
    params: {
      boardVersion: number | string;
      grid: string;
      imei?: string;
      topic: {
        topicId: string;
        topicType: number;
      };
    };
    answer: string;
  };

  /**
   * The latest messages of a group, kept by the server. `GET /api/cm/getrecentv2`
   *
   * Reference projects page backwards with `lastMsgId` as `globalMsgId`, `src` 3, and `/api/cm/getoldv2` once `isOld` is 1.
   *
   * Not used, since it was refused.
   *
   * Error 604: Not offered: seen on 2026-12-27 for a group of two and for one's own notes
   *
   * Error -69: There is nothing more
   *
   * @experimental Never seen working with the real service.
   */
  "cm.getrecentv2": {
    params: {
      groupId: string;
      globalMsgId: string;
      count: number;
      msgIds: unknown[];
      imei?: string;
      src: number;
    };
    answer: string;
  };

  /**
   * Archived conversations. `GET /api/archivedchat/list`
   *
   * `type`: 0 is one person; no group was seen yet.
   *
   * Seen working on 2026-12-27.
   */
  "archivedchat.list": {
    params: {
      imei?: string;
      version: number;
    };
    answer: {
      items?: {
        id?: string;
        type?: number;
      }[];
      version?: number | string;
    };
  };

  /**
   * Puts conversations into the box "Other" or takes them out. `POST /api/archivedchat/update`
   *
   * `actionType`: 0 puts them there, 1 takes them back. `version` is the time now in ms.
   *
   * The server keeps the list even while the account has only one box (`archived_chat_status` in `/api/setting/me`).
   *
   * Seen working on 2026-12-28.
   */
  "archivedchat.update": {
    params: {
      actionType: number;
      ids: {
        id: string;
        type: number;
      }[];
      imei?: string;
      version: number | string;
    };
    answer: {
      needResync?: boolean;
      version?: number | string;
    };
  };

  /**
   * Labels and their conversations. `GET /api/convlabel/get`
   *
   * `labelData` is JSON as text. The `conversations` of a label have the prefix `u` for one person, `g` for a group (not seen yet).
   *
   * `color` has the form `#rrggbb`.
   *
   * Seen working on 2026-12-27.
   */
  "convlabel.get": {
    params: {
      imei?: string;
    };
    answer: {
      labelData?: string;
      lastUpdateTime?: number | string;
      version?: number;
    };
  };

  /**
   * Saves all labels. `POST /api/convlabel/update`
   *
   * Send the whole list with the `version` that was just read; each time it grows by 1. Read again right before sending, so that changes from the phone are not lost, and keep fields that are not understood.
   *
   * Seen working on 2026-12-27.
   */
  "convlabel.update": {
    params: {
      labelData: string;
      version: number;
      imei?: string;
    };
    answer: {
      labelData?: string;
      lastUpdateTime?: number | string;
      version?: number;
    };
  };

  /**
   * Turns ids that the phone uses back into the usual ones. `GET /api/gid/decrypt`
   *
   * The answer has another `data` inside.
   *
   * Up to 50 at a time.
   *
   * Seen working on 2026-12-27.
   */
  "gid.decrypt": {
    params: {
      globalUids: string;
    };
    answer: {
      data?: Record<string, string>;
    };
  };

  /**
   * Turns the usual ids into those that the phone uses. `GET /api/gid/encrypt`
   *
   * Groups have a `g` before their id, as in the official client.
   *
   * The list has to be a text, or the answer is code 114. Only people were tried.
   *
   * Seen working on 2026-12-28.
   */
  "gid.encrypt": {
    params: {
      noiseUids: string;
    };
    answer: {
      data?: Record<string, string>;
    };
  };

  /**
   * Our own pictures, the present one first. `GET /api/social/avatar-list`
   *
   * `page` begins at 1. `bkUrl` is a JPEG, the others are JPEG XL.
   *
   * Seen working on 2026-12-28.
   */
  "social.avatar-list": {
    params: {
      albumId: string;
      count: number;
      imei?: string;
      page: number;
    };
    answer: {
      albumId?: string;
      hasMore?: number;
      nextPhotoId?: string;
      photos?: {
        bkUrl?: string;
        photoId?: string;
        thumbnail?: string;
        url?: string;
      }[];
    };
  };

  /**
   * Deletes some of our pictures for good. `GET /api/social/del-avatars`
   *
   * `delPhotoIds` are those that are gone, `errMap` those that are not.
   *
   * Seen working on 2026-12-28.
   */
  "social.del-avatars": {
    params: {
      delPhotos: string;
      imei?: string;
    };
    answer: {
      delPhotoIds?: string[];
      errMap?: Record<string, unknown>;
    };
  };

  /**
   * What business account somebody has. `POST /api/social/friend/get-bizacc`
   *
   * `pkgId` 0 is none.
   *
   * Seen working on 2026-12-28.
   */
  "social.friend.get-bizacc": {
    params: {
      fid: string;
    };
    answer: {
      pkgId?: number;
    };
  };

  /**
   * The list of friends. `GET /api/social/friend/getfriends`
   *
   * `isBlocked` is 1 for friends whose messages we refuse. Nothing is known that lists strangers we have blocked. The 1 was not seen live.
   *
   * Seen working on 2026-12-27.
   */
  "social.friend.getfriends": {
    params: {
      actiontime: number;
      avatar_size: number;
      count: number;
      imei?: string;
      incInvalid: number;
      page: number;
    };
    answer: ({
      accountStatus?: number;
      avatar?: string;
      bgavatar?: string;
      bizPkg?: {
        label?: {
          EN?: string;
          VI?: string;
          bg_color?: string;
          title_color?: string;
        };
        pkgId?: number;
      };
      cover?: string;
      createdTs?: number;
      displayName?: string;
      dob?: number;
      gender?: number;
      globalId?: string;
      isActive?: number;
      isActivePC?: number;
      isActiveWeb?: number;
      isBlocked?: number;
      isEnterpriseAccount?: number;
      isFr?: number;
      isValid?: number;
      key?: number;
      lastActionTime?: number | string;
      lastUpdateTime?: number;
      oaInfo?: unknown;
      oa_status?: unknown;
      phoneNumber?: string;
      sdob?: string;
      status?: string;
      type?: number;
      userId?: string;
      userKey?: string;
      user_mode?: number;
      username?: string;
      zaloName?: string;
    } | {
      accountStatus?: number;
      avatar?: string;
      bgavatar?: string;
      bizPkg?: {
        label?: unknown;
        pkgId?: number;
      };
      cover?: string;
      createdTs?: number;
      displayName?: string;
      dob?: number;
      gender?: number;
      globalId?: string;
      isActive?: number;
      isActivePC?: number;
      isActiveWeb?: number;
      isBlocked?: number;
      isEnterpriseAccount?: number;
      isFr?: number;
      isValid?: number;
      key?: number;
      lastActionTime?: number | string;
      lastUpdateTime?: number;
      oaInfo?: unknown;
      oa_status?: unknown;
      phoneNumber?: string;
      sdob?: string;
      status?: string;
      type?: number;
      userId?: string;
      userKey?: string;
      user_mode?: number;
      username?: string;
      zaloName?: string;
    })[];
  };

  /**
   * Names, pictures and kinds of several people at once. `POST /api/social/friend/getminiprofiles`
   *
   * `type` is 1 or more for official accounts, which have an `oaInfo` as well.
   *
   * Seen working on 2026-12-28.
   */
  "social.friend.getminiprofiles": {
    params: {
      avatar_size: number;
      friend_ids: string[];
      incInvalid: number;
      srcReq: number;
    };
    answer: Record<string, {
      avatar?: string;
      bizPkg?: {
        label?: unknown;
        pkgId?: number;
      };
      globalId?: string;
      oaInfo?: unknown;
      type?: number;
      userId?: string;
      zaloName?: string;
    } | {
      avatar?: string;
      bizPkg?: {
        label?: unknown;
        pkgId?: number;
      };
      globalId?: string;
      oaInfo?: {
        group_msg?: number;
      };
      type?: number;
      userId?: string;
      zaloName?: string;
    }>;
  };

  /**
   * Profiles of some people. `POST /api/social/friend/getprofiles/v2`
   *
   * Each entry of `friend_pversion_map` is `<id>_<version>`; version 0 gets everything.
   *
   * Seen working on 2026-12-27.
   */
  "social.friend.getprofiles.v2": {
    params: {
      avatar_size: number;
      friend_pversion_map: string[];
      imei?: string;
      language?: string;
      phonebook_version: number;
      show_online_status: number;
    };
    answer: {
      changed_profiles?: Record<string, {
        accountStatus?: number;
        avatar?: string;
        bgavatar?: string;
        bizPkg?: {
          label?: unknown;
          pkgId?: number;
        };
        cover?: string;
        createdTs?: number;
        displayName?: string;
        dob?: number;
        gender?: number;
        globalId?: string;
        isActive?: number;
        isActivePC?: number;
        isActiveWeb?: number;
        isBlocked?: number;
        isEnterpriseAccount?: number;
        isFr?: number;
        isValid?: number;
        key?: number;
        lastActionTime?: number | string;
        lastUpdateTime?: number;
        oaInfo?: unknown;
        oa_status?: unknown;
        phoneNumber?: string;
        sdob?: string;
        status?: string;
        type?: number;
        userId?: string;
        userKey?: string;
        user_mode?: number;
        username?: string;
        zaloName?: string;
      }>;
      phonebook_version?: number;
      unchanged_profiles?: Record<string, unknown>;
    };
  };

  /**
   * Friends out of the phone's contacts. `GET /api/social/friend/phonebook/v2`
   *
   * Empty for an account without contacts.
   *
   * Seen working on 2026-12-28.
   */
  "social.friend.phonebook.v2": {
    params: {
      phonebook_version: number;
    };
    answer: {
      phonebook?: Record<string, unknown>;
      version?: number;
    };
  };

  /**
   * Names and pictures of members of a group. `POST /api/social/group/members`
   *
   * Each entry of `friend_pversion_map` is `<id>_<version>`.
   *
   * Seen working on 2026-12-27.
   */
  "social.group.members": {
    params: {
      friend_pversion_map: string[];
    };
    answer: {
      profiles?: Record<string, {
        accountStatus?: number;
        avatar?: string;
        displayName?: string;
        globalId?: string;
        id?: string;
        lastUpdateTime?: number;
        type?: number;
        zaloName?: string;
      }>;
      unchangeds_profile?: unknown[];
    };
  };

  /**
   * No longer wants messages of an official account. `POST /api/social/oa/block`
   *
   * The answer is a success, but `oa_status.blocked` in the profile was still 0 more than a minute later, for two accounts. Semlz remembers by itself whom it has blocked, and silences the conversation as well. The official client also hears of it over the socket: `act_type` `oa`, `act` `block` or `unblock`, `data.uids`.
   *
   * Seen working on 2026-12-28.
   */
  "social.oa.block": {
    params: {
      oaid: string;
    };
    answer: string;
  };

  /**
   * Wants them again. `POST /api/social/oa/unblock`
   *
   * Seen working on 2026-12-28.
   */
  "social.oa.unblock": {
    params: {
      oaid: string;
    };
    answer: string;
  };

  /**
   * The pictures of several people at once. `POST /api/social/profile/avatar-url`
   *
   * Seen working on 2026-12-28.
   */
  "social.profile.avatar-url": {
    params: {
      avatar_size: number;
      friend_ids: string[];
      srcReq: number;
    };
    answer: Record<string, {
      avatar?: string;
    }>;
  };

  /**
   * The large picture of a person. `GET /api/social/profile/avatar`
   *
   * Everywhere else pictures of people come in the size that was asked for with `avatar_size`, 240 at most.
   *
   * @experimental Never seen working with the real service.
   */
  "social.profile.avatar": {
    params: {
      fid: string;
      imei?: string;
    };
    answer: {
      full_avatar?: string;
      bk_full_avatar?: string;
    };
  };

  /**
   * Says that we are gone. `GET /api/social/profile/deactive`
   *
   * Seen working on 2026-12-28.
   */
  "social.profile.deactive": {
    params: {
      imei?: string;
    };
    answer: {
      status?: boolean;
    };
  };

  /**
   * What we share with somebody: groups and pictures. `GET /api/social/profile/extra`
   *
   * `groupIds` are the groups that both are in.
   *
   * Seen working on 2026-12-28.
   */
  "social.profile.extra": {
    params: {
      imei?: string;
      profile_id: string;
    };
    answer: {
      bkPhotos?: unknown[];
      groupIds?: string[];
      photoMetas?: unknown[];
      photos?: unknown[];
      totalPhotos?: number;
    };
  };

  /**
   * Silenced conversations. `GET /api/social/profile/getmute`
   *
   * `duration` is in seconds, -1 for ever; `startTime` is in seconds. Groups are in `groupChatEntries` (no entry seen yet).
   *
   * Seen working on 2026-12-27.
   */
  "social.profile.getmute": {
    params: {
      imei?: string;
    };
    answer: {
      chatEntries?: {
        advanced?: unknown;
        currentTime?: number;
        duration?: number;
        id?: string;
        muteMode?: number;
        startTime?: number;
        systemTime?: number;
      }[];
      groupChatEntries?: unknown[];
    };
  };

  /**
   * A mark of the service for somebody. `GET /api/social/profile/getrank`
   *
   * What `userRank` means is not known.
   *
   * Seen working on 2026-12-28.
   */
  "social.profile.getrank": {
    params: {
      imei?: string;
      profile_id: string;
    };
    answer: {
      userRank?: string;
    };
  };

  /**
   * When somebody was here last. `GET /api/social/profile/lastOnline`
   *
   * `lastOnline` is 0 if they do not tell. `settings.show_online_status` is not ours: it was true while ours was off.
   *
   * Seen working on 2026-12-28.
   */
  "social.profile.lastOnline": {
    params: {
      conv_type: number;
      imei?: string;
      uid: string;
    };
    answer: {
      lastOnline?: number;
      settings?: {
        show_online_status?: boolean;
      };
    };
  };

  /**
   * Our own profile. `GET /api/social/profile/me-v2`
   *
   * `sdob` is written like 01/02/1990, `dob` in seconds. `gender`: 0 male, 1 female. A business has another `bizPkg.pkgId` than 0.
   *
   * Seen working on 2026-12-27.
   */
  "social.profile.me-v2": {
    params: {
      imei?: string;
    };
    answer: {
      profile?: {
        accountStatus?: number;
        avatar?: string;
        bgavatar?: string;
        bizPkg?: {
          label?: unknown;
          pkgId?: number;
        };
        cover?: string;
        createdTs?: number;
        displayName?: string;
        dob?: number;
        gender?: number;
        globalId?: string;
        isActive?: number;
        isActivePC?: number;
        isActiveWeb?: number;
        isBlocked?: number;
        isEnterpriseAccount?: number;
        isFr?: number;
        isValid?: number;
        key?: number;
        lastActionTime?: number;
        lastUpdateTime?: number;
        oaInfo?: unknown;
        oa_status?: unknown;
        phoneNumber?: string;
        sdob?: string;
        status?: string;
        type?: number;
        userId?: string;
        userKey?: string;
        user_mode?: number;
        username?: string;
        zaloName?: string;
      };
    };
  };

  /**
   * Says that we are here. `GET /api/social/profile/ping`
   *
   * Friends see us as online after it, if `show_online_status` is on.
   *
   * Semlz only sends it if somebody wants to be seen.
   *
   * Seen working on 2026-12-28.
   */
  "social.profile.ping": {
    params: {
      imei?: string;
      status: number;
    };
    answer: {
      status?: boolean;
    };
  };

  /**
   * Silences a conversation, or no longer. `POST /api/social/profile/setmute`
   *
   * `action`: 1 silences, 3 ends it. `muteType`: 1 one person, 2 group (never called for one). `duration` is in seconds, -1 for ever; `startTime` is in seconds.
   *
   * Seen working on 2026-12-27.
   */
  "social.profile.setmute": {
    params: {
      toid: string;
      duration: number;
      action: number;
      startTime: number;
      muteType: number;
      imei?: string;
    };
    answer: string;
  };

  /**
   * Changes the few words about us. `POST /api/social/profile/status`
   *
   * Empty words take them away.
   *
   * **Not always kept**: on 2026-12-28 the answer was a success, and `me-v2` still had the old words after it. No screen of the official client for computers calls this.
   *
   * Seen working on 2026-12-27.
   */
  "social.profile.status": {
    params: {
      status: string;
    };
    answer: string;
  };

  /**
   * Changes our name, birthday and gender. `POST /api/social/profile/update`
   *
   * All three go together. `dob` is written like 1990-02-01.
   *
   * Tried with what was there before, so how often the service lets a name change is unknown.
   *
   * Of a business, others report that it forgets its category unless `biz` repeats it, so we do not send this for one.
   *
   * Seen working on 2026-12-27.
   */
  "social.profile.update": {
    params: {
      biz: string;
      language?: string;
      profile: string;
    };
    answer: string;
  };

  /**
   * Whether our account was verified. `GET /api/social/profile/verification/status`
   *
   * -5 for one that never was. Other values were not seen.
   *
   * Seen working on 2026-12-28.
   */
  "social.profile.verification.status": {
    params: Record<string, unknown>;
    answer: {
      status?: number;
    };
  };

  /**
   * Takes one of our earlier pictures again. `GET /api/social/reuse-avatar`
   *
   * It is the first one in `avatar-list` afterwards.
   *
   * Seen working on 2026-12-28.
   */
  "social.reuse-avatar": {
    params: {
      imei?: string;
      isPostSocial: number;
      photoId: string;
    };
    answer: unknown;
  };

  /**
   * Prepares a text. `GET /api/quickmessage/create`
   *
   * Refused with 821 if there is no room for another one. That was so with a single one there.
   *
   * Seen working on 2026-12-27.
   */
  "quickmessage.create": {
    params: {
      imei?: string;
      keyword: string;
      message: {
        params: string;
        title: string;
      };
      type: number;
    };
    answer: {
      item?: {
        createdTime?: number | string;
        id?: number;
        keyword?: string;
        lastModified?: number | string;
        media?: unknown;
        message?: {
          params?: string;
          title?: string;
        };
        type?: number;
      };
      version?: number;
    };
  };

  /**
   * Removes prepared texts. `GET /api/quickmessage/delete`
   *
   * Seen working on 2026-12-27.
   */
  "quickmessage.delete": {
    params: {
      itemIds: number[];
    };
    answer: {
      itemIds?: number[];
      version?: number;
    };
  };

  /**
   * Texts that the user has prepared. `GET /api/quickmessage/list`
   *
   * `type`: 0 words, 1 with a picture in `media`, which has never been seen.
   *
   * Seen working on 2026-12-27.
   */
  "quickmessage.list": {
    params: {
      imei?: string;
      lang?: number;
      version: number;
    };
    answer: {
      cursor?: number;
      items?: {
        createdTime?: number | string;
        id?: number;
        keyword?: string;
        lastModified?: number | string;
        media?: unknown;
        message?: {
          params?: unknown;
          title?: string;
        };
        type?: number;
      }[];
      version?: number;
    };
  };

  /**
   * Changes a prepared text. `GET /api/quickmessage/update`
   *
   * Refused with 114 without an id.
   *
   * Seen working on 2026-12-27.
   */
  "quickmessage.update": {
    params: {
      itemId: number;
      keyword: string;
      message: {
        params: string;
        title: string;
      };
      type: number;
    };
    answer: {
      item?: {
        createdTime?: number | string;
        id?: number;
        keyword?: string;
        lastModified?: number | string;
        media?: unknown;
        message?: {
          params?: string;
          title?: string;
        };
        type?: number;
      };
      version?: number;
    };
  };

  /**
   * Reacts in a group, or takes it back. `POST /api/group/reaction`
   *
   * Seen working on 2026-12-27.
   */
  "group.reaction": {
    params: {
      grid: string;
      imei?: string;
      react_list: {
        clientId: number | string;
        message: string;
      }[];
    };
    answer: {
      msgIds?: (number | string)[];
    };
  };

  /**
   * Reacts, or takes it back. `POST /api/message/reaction`
   *
   * `rType` -1 with an empty `rIcon` takes it back.
   *
   * Seen working on 2026-12-27.
   */
  "message.reaction": {
    params: {
      react_list: {
        clientId: number | string;
        message: string;
      }[];
      toid: string;
    };
    answer: {
      msgIds?: string;
    };
  };

  /**
   * Finds moving pictures by words. `GET /api/message/giphy/search`
   *
   * 20 came at once, although `limit` was 10. `offset` counts from 0.
   *
   * `preview` stands still. All of them are on hosts of the service.
   *
   * Seen working on 2026-12-28.
   */
  "message.giphy.search": {
    params: {
      keyword: string;
      limit: number;
      offset: number;
    };
    answer: {
      data_list?: {
        hd?: {
          height?: number;
          url?: string;
          width?: number;
        };
        id?: string;
        normal?: {
          height?: number;
          url?: string;
          width?: number;
        };
        original?: {
          height?: number;
          url?: string;
          width?: number;
        };
        preview?: {
          height?: number;
          url?: string;
          width?: number;
        };
      }[];
      has_more?: number;
    };
  };

  /**
   * The moving pictures that are popular. `GET /api/message/giphy/trending`
   *
   * 20 came at once, although `limit` was 10. `offset` counts from 0.
   *
   * `preview` stands still. All of them are on hosts of the service.
   *
   * Seen working on 2026-12-28.
   */
  "message.giphy.trending": {
    params: {
      imei?: string;
      limit: number;
      offset: number;
    };
    answer: {
      data_list?: {
        hd?: {
          height?: number;
          url?: string;
          width?: number;
        };
        id?: string;
        normal?: {
          height?: number;
          url?: string;
          width?: number;
        };
        original?: {
          height?: number;
          url?: string;
          width?: number;
        };
        preview?: {
          height?: number;
          url?: string;
          width?: number;
        };
      }[];
      has_more?: number;
    };
  };

  /**
   * Sticker packs. `GET /api/message/sticker/category/list/v2`
   *
   * Seen working on 2026-12-27.
   */
  "message.sticker.category.list.v2": {
    params: Record<string, never>;
    answer: {
      cs?: string;
      data?: unknown[];
      dataUrl?: string;
      exCateIds?: number[];
    };
  };

  /**
   * Details of stickers. `GET /api/message/sticker/category/sticker_detail`
   *
   * Seen working on 2026-12-27.
   */
  "message.sticker.category.sticker_detail": {
    params: {
      cid: string;
    };
    answer: {
      cateId?: number;
      checksum?: unknown;
      duration?: number;
      effectId?: number;
      ext?: number;
      extInfo?: unknown;
      fkey?: number;
      fss?: unknown;
      fssInfo?: unknown;
      id?: number;
      source?: number;
      status?: number;
      stickerSpriteUrl?: string;
      stickerUrl?: string;
      stickerWebpUrl?: unknown;
      text?: string;
      totalFrames?: number;
      type?: number;
      uri?: string;
      version?: number;
    }[];
  };

  /**
   * Sticker packs of the account. `GET /api/message/sticker/personalized/list`
   *
   * Seen working on 2026-12-27.
   */
  "message.sticker.personalized.list": {
    params: Record<string, never>;
    answer: {
      expired_time?: number;
      removeSticker?: {
        cate_id?: number;
        sticker_id?: number;
      }[];
      sticker_cates?: number[];
      version?: number;
    };
  };

  /**
   * Finds stickers by words. `GET /api/message/sticker/search`
   *
   * Seen working on 2026-12-27.
   */
  "message.sticker.search": {
    params: {
      imei?: string;
      keyword: string;
    };
    answer: {
      cate_id?: number;
      sticker_id?: number;
      type?: number;
    }[];
  };

  /**
   * The words that there are fitting stickers for. `GET /api/message/sticker/suggest/keywords`
   *
   * 3216 words on 2026-12-28, also signs such as `:v`. `word_search` is how many words a text may have, `expired_time` how many seconds this holds.
   *
   * Seen working on 2026-12-28.
   */
  "message.sticker.suggest.keywords": {
    params: {
      imei?: string;
    };
    answer: {
      expired_time?: number;
      keywords?: string[];
      word_search?: number;
    };
  };

  /**
   * A few stickers that fit one of these words. `GET /api/message/sticker/suggest/stickers`
   *
   * Semlz sends `gif` 0, because it only shows stickers here.
   *
   * Seen working on 2026-12-28.
   */
  "message.sticker.suggest.stickers": {
    params: {
      gif: number;
      guggy: number;
      imei?: string;
      keyword: string;
    };
    answer: {
      expired_time?: number;
      sugg_gif?: unknown;
      sugg_guggy?: unknown;
      sugg_sticker?: {
        cate_id?: number;
        sticker_id?: number;
        type?: number;
      }[];
    };
  };

  /**
   * Picks up, or declines. `GET /api/voicecall/answer`
   *
   * The form comes from the notes of other projects, and the service took it.
   *
   * `status`: 0 picks up, 3 declines.
   *
   * Seen working on 2026-12-28.
   */
  "voicecall.answer": {
    params: {
      callerId: string;
      callId: number;
      status: number;
      session_id: string;
      codec: string;
      rtpAddress: string;
      rtcpAddress: string;
      extendData: string;
      subCommand: number;
      imei?: string;
    };
    answer: string;
  };

  /**
   * Tells whoever picked up that we know. `GET /api/voicecall/answerack`
   *
   * The form comes from the notes of other projects, and the service took it.
   *
   * Seen working on 2026-12-28.
   */
  "voicecall.answerack": {
    params: {
      calleeId: string;
      callId: number;
      status: number;
      imei?: string;
    };
    answer: string;
  };

  /**
   * Gives up before anybody has picked up. `GET /api/voicecall/cancel`
   *
   * Never sent by us yet. The form comes from the notes of other projects.
   *
   * `callerId` is the person who is called, whatever its name says.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.cancel": {
    params: {
      callerId: string;
      callId: number;
      callType: number;
      status: number;
      imei?: string;
    };
    answer: string;
  };

  /**
   * Tells the other side whether they can see and hear us. `GET /api/voicecall/conf`
   *
   * `isOnMic` 1 means that the microphone is off, and `isOnCam` 1 that the camera is on (one source).
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.conf": {
    params: {
      calleeId: string;
      callId: number;
      data: string;
      imei?: string;
      isOnCam: number;
      isOnMic: number;
    };
    answer: Record<string, unknown>;
  };

  /**
   * Hangs up. `GET /api/voicecall/endcall`
   *
   * The form comes from the notes of other projects, and the service took it.
   *
   * Seen working on 2026-12-28.
   */
  "voicecall.endcall": {
    params: {
      uidTo: string;
      callId: number;
      status: number;
      imei?: string;
    };
    answer: string;
  };

  /**
   * Asks further people into the call of a group that goes on. `GET /api/voicecall/group/adduser`
   *
   * Read in the official client for computers. Not tried with the service yet.
   *
   * That the short ids of those who were asked stand in `params.noise` is read from how that client takes the answer apart.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.group.adduser": {
    params: {
      callId: number;
      callType: number;
      hostCall: number;
      session: string;
      partners: string;
      data: string;
    };
    answer: {
      params?: {
        noise?: Record<string, string>;
      };
    };
  };

  /**
   * Goes into the call of a group, or declines. `GET /api/voicecall/group/answer`
   *
   * Read in the official client for computers. Not tried with the service yet.
   *
   * `status`: 0 goes in, 3 declines. `groupId` is the short one of the invitation.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.group.answer": {
    params: {
      callId: number;
      hostCall: number;
      data: string;
    };
    answer: Record<string, unknown>;
  };

  /**
   * Tells the others in the call of a group that our microphone or camera is on or off. `GET /api/voicecall/group/broadcast`
   *
   * Read in the official client for computers. Not tried with the service yet.
   *
   * The same fields as `ping`.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.group.broadcast": {
    params: {
      callId: number;
      hostCall: number;
      userId: number;
      callstate: number;
      audiostate: number;
      videostate: number;
    };
    answer: Record<string, unknown>;
  };

  /**
   * Gives up the call of a group before anybody has come. `GET /api/voicecall/group/cancel`
   *
   * Read in the official client for computers. Not tried with the service yet.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.group.cancel": {
    params: {
      callId: number;
      hostCall: number;
      data: string;
    };
    answer: Record<string, unknown>;
  };

  /**
   * Leaves the call of a group. `GET /api/voicecall/group/endcall`
   *
   * Read in the official client for computers. Not tried with the service yet.
   *
   * That `duration` counts seconds is taken from calls between two.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.group.endcall": {
    params: {
      callId: number;
      hostCall: number;
      data: string;
    };
    answer: Record<string, unknown>;
  };

  /**
   * Tells how the call of a group went, from whoever has begun it. `GET /api/voicecall/group/finish`
   *
   * Read in the official client for computers. Not tried with the service yet.
   *
   * `status` has the numbers of `logendcall`. That `duration` is in seconds and `joinTime` in ms is a guess.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.group.finish": {
    params: {
      callId: number;
      callType: number;
      data: string;
      duration: number;
      hostCall: number;
      partners: string;
      status: number;
      joinTime: number | string;
    };
    answer: Record<string, unknown>;
  };

  /**
   * Tells the service that we are still in the call of a group. `GET /api/voicecall/group/ping`
   *
   * Read in the official client for computers. Not tried with the service yet.
   *
   * Every `interval` of the invitation. `userId` is our short id, `callstate` 7 for somebody who takes part, and `audiostate` and `videostate` 0 for on. A field `params` is left out by that client as well.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.group.ping": {
    params: {
      callId: number;
      hostCall: number;
      userId: number;
      callstate: number;
      audiostate: number;
      videostate: number;
    };
    answer: Record<string, unknown>;
  };

  /**
   * Lets the call of a group ring at those who were chosen. `GET /api/voicecall/group/request`
   *
   * Read in the official client for computers. Not tried with the service yet.
   *
   * `noiseId` is `noise` of the answer to `requestcall`.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.group.request": {
    params: {
      callId: number;
      callType: number;
      session: string;
      groupId: string;
      partners: string;
      data: string;
    };
    answer: Record<string, unknown>;
  };

  /**
   * Asks for a call in a group, before anything rings. `GET /api/voicecall/group/requestcall`
   *
   * Read in the official client for computers. Not tried with the service yet.
   *
   * `typeRequest` is 0 without pictures and 1 with them. `partners` is a list written as a text.
   *
   * That client reads `callSetting`, `maxUsers`, `groupId`, `callId`, `status`, `msg`, `ts`, `noise`, `failedId` and `toId` from the answer. Where our own short id stands is not certain.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.group.requestcall": {
    params: {
      groupId: string;
      callId: number;
      typeRequest: number;
      data: string;
      partners: string;
    };
    answer: {
      status?: number;
      callId?: number;
      groupId?: number;
      hostCall?: number;
      maxUsers?: number;
      callSetting?: {
        session?: string;
        servers?: {
          rtpaddr?: string;
          rtcpaddr?: string;
        }[];
      };
      noise?: Record<string, string>;
    };
  };

  /**
   * Tells a group that its call rings here. `GET /api/voicecall/group/ringring`
   *
   * Read in the official client for computers. Not tried with the service yet.
   *
   * `hostCall` is that of the invitation. `callType` is 0 without pictures and 1 with them.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.group.ringring": {
    params: {
      callId: number;
      hostCall: number;
      data: string;
    };
    answer: Record<string, unknown>;
  };

  /**
   * Puts a call on hold. `GET /api/voicecall/holdreq`
   *
   * Read in the official client for computers, which has no button for it and knows no event that would tell the other side. There are `holdresp` and `unholdresp` with the same field, for whoever was asked.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.holdreq": {
    params: {
      toId: string;
    };
    answer: Record<string, unknown>;
  };

  /**
   * Tells the service how a call went. `GET /api/voicecall/logendcall`
   *
   * Whoever sends it gets a message about the call in the conversation. The status is explained in docs/protocol/calls.md.
   *
   * `logdata` is a report about the connection as JSON. Ours is empty.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.logendcall": {
    params: {
      call_id: number;
      partner_id: string;
      status: number;
      logdata: string;
      duration: number;
      role: boolean;
      imei?: string;
    };
    answer: string;
  };

  /**
   * Lets the call ring. `GET /api/voicecall/request`
   *
   * The form comes from the notes of other projects, and the service took it.
   *
   * `extendData` is JSON in a text: what we can do, the relays, and how well each was reached. The official client also tells its own addresses in `p2p`; we send an empty list.
   *
   * Seen working on 2026-12-28.
   */
  "voicecall.request": {
    params: {
      calleeId: string;
      callId: number;
      session: string;
      codec: string;
      rtpAddress: string;
      rtcpAddress: string;
      extendData: string;
      subCommand: number;
      imei?: string;
    };
    answer: {
      status?: number;
    };
  };

  /**
   * Turns a call without pictures into one with them, or agrees when the other side does. `GET /api/voicecall/requestaudio2video`
   *
   * The other side is told by a control `voip` / `requestaudio2video`. Without this as the answer a phone says that our version is too old (one source).
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.requestaudio2video": {
    params: {
      callId: number;
      calleeId: string;
      imei?: string;
      status: number;
      toId: string;
      uidTo: string;
    };
    answer: Record<string, unknown>;
  };

  /**
   * Asks for a call, without letting it ring. `GET /api/voicecall/requestcall`
   *
   * The form comes from the notes of other projects, and the service took it.
   *
   * `typeRequest`: 1 voice, 3 with pictures. `id` replaces the number that we chose, and `fromId` and `toId` are the short ids for the relay.
   *
   * Another `status` than 0 is a refusal, with words in `msg`.
   *
   * Seen working on 2026-12-28.
   */
  "voicecall.requestcall": {
    params: {
      calleeId: string;
      callId: number;
      codec: string;
      typeRequest: number;
      imei?: string;
    };
    answer: {
      status?: number;
      id?: number;
      fromId?: number;
      toId?: number;
      sessId?: string;
      servers?: {
        rtpaddr?: string;
        rtcpaddr?: string;
        tpType?: number;
      }[];
    };
  };

  /**
   * Tells the other side that a screen begins to be shown, or ends. `GET /api/voicecall/requestsharescreen`
   *
   * `status` 1 is for the beginning and 0 for the end, as we assume. The names are those of the official client for computers; the picture goes the way of the camera's.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.requestsharescreen": {
    params: {
      callId: number;
      status: number;
      uidTo: string;
    };
    answer: Record<string, unknown>;
  };

  /**
   * Tells the caller that it rings. `GET /api/voicecall/ringring`
   *
   * The form comes from the notes of other projects, and the service took it.
   *
   * `callerId` is the long id, `uidN` of the invitation. The short one is refused with 114.
   *
   * Seen working on 2026-12-28.
   */
  "voicecall.ringring": {
    params: {
      callerId: string;
      callId: number;
      status: number;
      imei?: string;
    };
    answer: string;
  };

  /**
   * Goes on with a call that was on hold. `GET /api/voicecall/unholdreq`
   *
   * Read in the official client for computers, which has no button for it and knows no event that would tell the other side. There are `holdresp` and `unholdresp` with the same field, for whoever was asked.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.unholdreq": {
    params: {
      toId: string;
    };
    answer: Record<string, unknown>;
  };

  /**
   * Turns the numbers of phones with Android into ids. `POST /api/znoise`
   *
   * The answers are in the order of the questions. A list that was empty is missing.
   *
   * Error 114: both lists are empty
   *
   * Seen working on 2026-12-27.
   */
  "znoise": {
    params: {
      fids: number[];
      gids: number[];
    };
    answer: {
      fids?: string[];
      gids?: string[];
    };
  };

  /**
   * The devices on which the account is signed in. `GET /api/devices/linked`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Seen working on 2026-12-31.
   */
  "devices.linked": {
    params: {
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Translates several messages at once. `POST /api/aifeatures/translate/v1/auto`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Refused on 2027-01-01 with 114 in every form that was tried.
   *
   * At most 50. The result comes over the socket as `translate_incoming_resp`.
   *
   * @experimental Never seen working with the real service.
   */
  "aifeatures.translate.v1.auto": {
    params: {
      reqId: string;
      threadId: string;
      type: number;
      srcLang: string;
      desLang: string;
      msgs: {
        text: string;
        metadata: {
          cmi: string;
          gmi: string;
        };
      }[];
    };
    answer: unknown;
  };

  /**
   * Which conversations are translated by themselves. `GET /api/aifeatures/translate/v1/setting`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Answered with 212, "not found", on 2027-01-01.
   *
   * @experimental Never seen working with the real service.
   */
  "aifeatures.translate.v1.setting": {
    params: Record<string, unknown>;
    answer: unknown;
  };

  /**
   * Changes whether a conversation is translated by itself. `POST /api/aifeatures/translate/v1/setting`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Refused on 2027-01-01 with 111 in every form that was tried.
   *
   * `type` is 1 for a group.
   *
   * @experimental Never seen working with the real service.
   */
  "aifeatures.translate.v1.setting.post": {
    params: {
      threadId: string;
      type: number;
      suggest?: number;
      auto?: number;
      srcLang?: string;
      desLang?: string;
    };
    answer: unknown;
  };

  /**
   * Asks whether a text is worth translating. `POST /api/aifeatures/translate/v1/suggest`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Refused on 2027-01-01 with 114 in every form that was tried.
   *
   * The result comes over the socket as `suggest_translate_resp`.
   *
   * @experimental Never seen working with the real service.
   */
  "aifeatures.translate.v1.suggest": {
    params: {
      reqId: string;
      threadId: string;
      type: number;
      srcLang: string;
      desLang: string;
      msg: {
        text: string;
      };
    };
    answer: unknown;
  };

  /**
   * The names that we gave to friends, in pages. `GET /api/alias/list/v2`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Seen working on 2027-01-01.
   */
  "alias.list.v2": {
    params: {
      page: number;
      count: number;
      src?: number;
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Ends this session. `POST /api/v2/login/logOut`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * The unit of `time` was not seen; other requests of the kind use seconds.
   *
   * **This cannot be undone.**
   *
   * @experimental Never seen working with the real service.
   */
  "v2.login.logOut": {
    params: {
      time: number;
      imei?: string;
      computer_name?: string;
      language?: string;
    };
    answer: unknown;
  };

  /**
   * Adds an automatic answer. `POST /api/autoreply/create`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * `recurrence` is a list of rules. What the official client writes as its default was not seen, only that there is one.
   *
   * @experimental Never seen working with the real service.
   */
  "autoreply.create": {
    params: {
      cliLang?: string;
      enable: boolean;
      content: string;
      startTime: number | string;
      endTime: number | string;
      recurrence: string[];
      scope: number;
      uids: string[];
    };
    answer: unknown;
  };

  /**
   * Removes an automatic answer. `POST /api/autoreply/delete`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * **This cannot be undone.**
   *
   * @experimental Never seen working with the real service.
   */
  "autoreply.delete": {
    params: {
      cliLang?: string;
      id: number;
    };
    answer: unknown;
  };

  /**
   * The automatic answers of a business. `GET /api/autoreply/list`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * The answer has `item`, a list, and `version`.
   *
   * Seen working on 2026-12-31.
   */
  "autoreply.list": {
    params: {
      version: number;
      cliLang?: string;
    };
    answer: unknown;
  };

  /**
   * Changes an automatic answer. `POST /api/autoreply/update`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * `recurrence` is a list of rules. What the official client writes as its default was not seen, only that there is one.
   *
   * @experimental Never seen working with the real service.
   */
  "autoreply.update": {
    params: {
      cliLang?: string;
      enable: boolean;
      content: string;
      startTime: number | string;
      endTime: number | string;
      recurrence: string[];
      scope: number;
      uids: string[];
      id: number;
    };
    answer: unknown;
  };

  /**
   * Adds a catalogue. `POST /api/prodcatalog/catalog/create`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * The answer has `item` and `version_ls_catalog`.
   *
   * @experimental Never seen working with the real service.
   */
  "prodcatalog.catalog.create": {
    params: {
      catalog_name: string;
      catalog_photo?: string;
    };
    answer: unknown;
  };

  /**
   * Removes a catalogue. `POST /api/prodcatalog/catalog/delete`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * **This cannot be undone.**
   *
   * @experimental Never seen working with the real service.
   */
  "prodcatalog.catalog.delete": {
    params: {
      catalog_id: string;
    };
    answer: unknown;
  };

  /**
   * The catalogues of a business. `POST /api/prodcatalog/catalog/list`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Refused on 2026-12-31 with 113, "not allowed to use this", for an account that is no business.
   *
   * Pages count from 0. The answer has `items`, `has_more` and `version`.
   *
   * @experimental Never seen working with the real service.
   */
  "prodcatalog.catalog.list": {
    params: {
      version_list_catalog: number;
      limit: number;
      last_product_id: number;
      page: number;
    };
    answer: unknown;
  };

  /**
   * Switches the catalogues of a business on or off. `POST /api/prodcatalog/catalog/register`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "prodcatalog.catalog.register": {
    params: {
      enable: number;
    };
    answer: unknown;
  };

  /**
   * Changes a catalogue. `POST /api/prodcatalog/catalog/update`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "prodcatalog.catalog.update": {
    params: {
      catalog_id: string;
      catalog_name: string;
    };
    answer: unknown;
  };

  /**
   * Adds a product. `POST /api/prodcatalog/product/create`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * `price` is text, and may be empty. Photos are addresses from `product.upload.photo`.
   *
   * @experimental Never seen working with the real service.
   */
  "prodcatalog.product.create": {
    params: {
      product_name: string;
      price: string;
      description: string;
      product_photos: string[];
      catalog_id: string;
      currency_unit: string;
      create_time: number | string;
    };
    answer: unknown;
  };

  /**
   * Removes a product. `POST /api/prodcatalog/product/delete`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * **This cannot be undone.**
   *
   * @experimental Never seen working with the real service.
   */
  "prodcatalog.product.delete": {
    params: {
      product_id: string;
      catalog_id: string;
    };
    answer: unknown;
  };

  /**
   * The products of a catalogue. `POST /api/prodcatalog/product/list`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * Pages count from 0. The answer has `items`, `has_more` and `version`. The next page wants the `product_id` of the first item of the one before.
   *
   * @experimental Never seen working with the real service.
   */
  "prodcatalog.product.list": {
    params: {
      catalog_id: string;
      limit: number;
      version_catalog: number;
      last_product_id: string;
      page: number;
    };
    answer: unknown;
  };

  /**
   * Removes several products. `POST /api/prodcatalog/product/mdelete`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * **This cannot be undone.**
   *
   * @experimental Never seen working with the real service.
   */
  "prodcatalog.product.mdelete": {
    params: {
      product_ids: string[];
      catalog_id: string;
    };
    answer: unknown;
  };

  /**
   * Changes a product. `POST /api/prodcatalog/product/update`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "prodcatalog.product.update": {
    params: {
      product_name: string;
      price: string;
      description: string;
      product_photos: string[];
      catalog_id: string;
      currency_unit: string;
      product_id: string;
      create_time: number | string;
    };
    answer: unknown;
  };

  /**
   * One product. `POST /api/prodcatalog/product/view`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "prodcatalog.product.view": {
    params: {
      product_id: string;
    };
    answer: unknown;
  };

  /**
   * Sends the card of an official account. `POST /api/message/contact`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "message.contact": {
    params: {
      toId: string;
      qrCodeUrl: string;
      oaShortLink: string;
      clientId?: number | string;
      contactId: string;
    };
    answer: unknown;
  };

  /**
   * Deletes a whole conversation at the service, for us. `POST /api/message/deleteconver`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * What `conver` looks like was not seen; other clients name the last message there.
   *
   * **This cannot be undone.**
   *
   * @experimental Never seen working with the real service.
   */
  "message.deleteconver": {
    params: {
      toid: string;
      cliMsgId: number | string;
      conver: {
        ownerId: string;
        cliMsgId: string;
        globalMsgId: string;
      };
      onlyMe: number;
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Tells that messages have arrived. `POST /api/message/deliveredv2`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * At most 50 at once.
   *
   * @experimental Never seen working with the real service.
   */
  "message.deliveredv2": {
    params: {
      msgInfos: string;
    };
    answer: unknown;
  };

  /**
   * Messages that were marked as important. `GET /api/message/fetchImportant`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Refused on 2027-01-01 with 114 in every form that was tried.
   *
   * One of `newestId` and `lastId` has to be there. A trial without them on 2026-12-28 was refused with 114.
   *
   * @experimental Never seen working with the real service.
   */
  "message.fetchImportant": {
    params: {
      limit: number;
      uid: string;
      newestId?: string;
      lastId?: string;
    };
    answer: unknown;
  };

  /**
   * Deletes messages of an encrypted conversation. `POST /api/e2ee/pc/message/delete`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * **This cannot be undone.**
   *
   * @experimental Never seen working with the real service.
   */
  "e2ee.pc.message.delete": {
    params: {
      toid: string;
      cliMsgId: number | string;
      msgs: {
        cliMsgId: number | string;
        destId: string;
        globalMsgId: number | string;
        ownerId: string;
      }[];
      onlyMe: number;
      imei?: string;
      destType: number;
    };
    answer: unknown;
  };

  /**
   * Deletes a whole encrypted conversation, for us. `POST /api/e2ee/pc/message/deleteconver`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * What `conver` looks like was not seen; other clients name the last message there.
   *
   * **This cannot be undone.**
   *
   * @experimental Never seen working with the real service.
   */
  "e2ee.pc.message.deleteconver": {
    params: {
      toid: string;
      cliMsgId: number | string;
      conver: {
        ownerId: string;
        cliMsgId: string;
        globalMsgId: string;
      };
      onlyMe: number;
      imei?: string;
      destType: number;
    };
    answer: unknown;
  };

  /**
   * Groups in which something was missed. `GET /api/conv/cm/grOfl`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * What `queueInfo` looks like was not seen.
   *
   * @experimental Never seen working with the real service.
   */
  "conv.cm.grOfl": {
    params: {
      queueInfo: Record<string, unknown>;
      lastActId: string;
      lastMsgId: string;
    };
    answer: unknown;
  };

  /**
   * Sends a picture that is at an address to a group. `POST /api/group/photo_url`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "group.photo_url": {
    params: {
      clientId?: string;
      title: string;
      oriUrl: string;
      thumbUrl: string;
      hdUrl: string;
      width: number;
      height: number;
      properties: string;
      visibility: number;
      grid: string;
    };
    answer: unknown;
  };

  /**
   * Asks for a database from another computer. `GET /api/message/get_crossdb`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "message.get_crossdb": {
    params: {
      pc_name?: string;
      sync_session: string;
    };
    answer: unknown;
  };

  /**
   * Sends a picture that is at an address. `POST /api/message/photo_url`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "message.photo_url": {
    params: {
      clientId?: string;
      title: string;
      oriUrl: string;
      thumbUrl: string;
      hdUrl: string;
      width: number;
      height: number;
      properties: string;
      toId: string;
    };
    answer: unknown;
  };

  /**
   * Asks for a new address of a file whose old one has run out. `POST /api/message/renewlink`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * `msgInfo` is JSON as text with the old addresses (`hdUrl`, `thumbUrl`, `oriUrl`, `normalUrl`), `isE2EE` and `isOriginal`.
   *
   * The new addresses come over the socket: `act_type` `photo`, `act` `renew_link`, and `data` with a list of `{hd, normal, img, thumb, org, destId, destType, expiredTime, errorCode}`.
   *
   * `msgType` 2 is a picture. Files (7) were refused with 204, and everything else with 114.
   *
   * Seen working on 2027-01-01.
   */
  "message.renewlink": {
    params: {
      toId: string;
      msgType: number;
      msgInfo: string;
      clientId?: string;
      imei?: string;
      isGroup: number;
    };
    answer: {
      async?: boolean;
    };
  };

  /**
   * Uploads the photo of a product. `POST /api/product/upload/photo`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * Only the address and `chunkContent` were seen; the fields are those of other uploads.
   *
   * @experimental Never seen working with the real service.
   */
  "product.upload.photo": {
    params: {
      totalChunk: number;
      fileName: string;
      clientId: number | string;
      totalSize: number;
      imei?: string;
      chunkId: number;
      toid: string;
    };
    answer: unknown;
  };

  /**
   * Marks requests to become friends as seen. `POST /api/friend/recommendsv2/read-requests`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * Refused with 114 for an empty list.
   *
   * @experimental Never seen working with the real service.
   */
  "friend.recommendsv2.read-requests": {
    params: {
      uids_seen: string[];
    };
    answer: unknown;
  };

  /**
   * Finds a person by the user name. `GET /api/friend/search/by-user-name`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * Answered with 216, nobody, in every trial on 2026-12-28.
   *
   * @experimental Never seen working with the real service.
   */
  "friend.search.by-user-name": {
    params: {
      user_name: string;
      avatar_size: number;
    };
    answer: unknown;
  };

  /**
   * Changes the order of what two people have pinned. `GET /api/friendboard/reorder`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * Only the address was seen. The fields and the method are those of `friendboard.multi_unpin`.
   *
   * @experimental Never seen working with the real service.
   */
  "friendboard.reorder": {
    params: {
      conversationId: string;
      topics: {
        topicId: string;
        topicType: number;
      }[];
      version: number | string;
      imei?: string;
      lang?: string;
    };
    answer: unknown;
  };

  /**
   * Sends the card of an official account to a group. `POST /api/group/contact`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "group.contact": {
    params: {
      grid: string;
      visibility: number;
      qrCodeUrl: string;
      oaShortLink: string;
      clientId?: number | string;
      contactId: string;
    };
    answer: unknown;
  };

  /**
   * Deletes the whole conversation of a group at the service, for us. `POST /api/group/deleteconver`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * What `conver` looks like was not seen; other clients name the last message there.
   *
   * **This cannot be undone.**
   *
   * @experimental Never seen working with the real service.
   */
  "group.deleteconver": {
    params: {
      grid: string;
      cliMsgId: number | string;
      conver: {
        ownerId: string;
        cliMsgId: string;
        globalMsgId: string;
      };
      onlyMe: number;
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Tells that messages of a group have arrived. `POST /api/group/deliveredv2`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "group.deliveredv2": {
    params: {
      msgInfos: string;
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * The encrypted groups. `GET /api/group/getlg/e2ee`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "group.getlg.e2ee": {
    params: Record<string, never>;
    answer: unknown;
  };

  /**
   * An invitation to a group. `GET /api/group/inv-box/inv-info`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "group.inv-box.inv-info": {
    params: {
      grId: string;
      mcount: number;
      mpage: number;
    };
    answer: unknown;
  };

  /**
   * Invites one person to several groups. `GET /api/group/invite/multi`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "group.invite.multi": {
    params: {
      grids: string[];
      member: string;
      memberType: number;
      srcInteraction?: number;
      clientLang?: string;
    };
    answer: unknown;
  };

  /**
   * Removes one person from several groups. `GET /api/group/kickout/multi`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * **This cannot be undone.**
   *
   * @experimental Never seen working with the real service.
   */
  "group.kickout.multi": {
    params: {
      grids: string[];
      member: string;
      srcInteraction?: number;
    };
    answer: unknown;
  };

  /**
   * Whether a person can still join a community. `GET /api/group/quota/members-comm`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "group.quota.members-comm": {
    params: {
      language?: string;
      grId: string;
      uid: string;
    };
    answer: unknown;
  };

  /**
   * Makes a community out of a group, for good. `GET /api/group/upgrade/community`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * **This cannot be undone.**
   *
   * @experimental Never seen working with the real service.
   */
  "group.upgrade.community": {
    params: {
      grId: string;
      language?: string;
    };
    answer: unknown;
  };

  /**
   * Older messages of a group from the cloud. `GET /api/cm/getoldv2`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Refused on 2027-01-01 with 604 for a group of three.
   *
   * `cm.getrecentv2` was refused with 604 for the groups that were tried.
   *
   * @experimental Never seen working with the real service.
   */
  "cm.getoldv2": {
    params: {
      groupId: string;
      globalMsgId: string;
      count: number;
      msgIds: unknown[];
      imei?: string;
      src: number;
    };
    answer: unknown;
  };

  /**
   * The latest messages of several groups. `GET /api/cm/mget`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Refused on 2027-01-01 with 604 for a group of three.
   *
   * @experimental Never seen working with the real service.
   */
  "cm.mget": {
    params: {
      groupIds: string[];
    };
    answer: unknown;
  };

  /**
   * Messages of a group around one of them. `GET /api/cm/rgetv2`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "cm.rgetv2": {
    params: {
      groupId: string;
      globalMsgId: string;
      count: number;
      msgJump: number;
      msgIds: unknown[];
      src: number;
    };
    answer: unknown;
  };

  /**
   * Deletes the whole conversation of an encrypted group, for us. `POST /api/e2ee/pc/group/deleteConv`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * What `conver` looks like was not seen; other clients name the last message there.
   *
   * **This cannot be undone.**
   *
   * @experimental Never seen working with the real service.
   */
  "e2ee.pc.group.deleteConv": {
    params: {
      grid: string;
      cliMsgId: number | string;
      conver: {
        ownerId: string;
        cliMsgId: string;
        globalMsgId: string;
      };
      onlyMe: number;
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Deletes messages of an encrypted group. `POST /api/e2ee/pc/group/deleteMsg`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * **This cannot be undone.**
   *
   * @experimental Never seen working with the real service.
   */
  "e2ee.pc.group.deleteMsg": {
    params: {
      grid: string;
      cliMsgId: number | string;
      msgs: {
        cliMsgId: number | string;
        destId: string;
        globalMsgId: number | string;
        ownerId: string;
      }[];
      onlyMe: number;
    };
    answer: unknown;
  };

  /**
   * Takes back several messages of an encrypted group. `POST /api/e2ee/pc/group/multiUndoMsg`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "e2ee.pc.group.multiUndoMsg": {
    params: {
      grid: string;
      msgs: {
        cliMsgId: number | string;
        cliMsgIdUndo: number | string;
        globalMsgId: number | string;
      }[];
    };
    answer: unknown;
  };

  /**
   * Takes back a message of an encrypted group. `POST /api/e2ee/pc/group/undoMsg`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "e2ee.pc.group.undoMsg": {
    params: {
      msgId: string;
      grid: string;
      clientId?: number | string;
      visibility: number;
      cliMsgIdUndo: string;
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Pictures, files and links that were sent to a group. `GET /api/mediastore/list`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * `media_type` is `file`, `link` or `media`. Numbers and other words are refused with 114.
   *
   * The next page wants the `last_id` of the answer. Links have a `title` and no `file_name`.
   *
   * A picture that had just been sent was not in `media`; why is not known.
   *
   * Seen working on 2027-01-01.
   */
  "mediastore.list": {
    params: {
      media_type: string;
      group_id: string;
      imei?: string;
      limit?: number;
      last_id?: string;
      lastFetchId?: number;
    };
    answer: {
      items?: {
        id?: number | string;
        type?: string;
        previewThumb?: unknown;
        checksum?: string;
        tWidth?: number;
        tHeight?: number;
        fType?: number;
        fdata?: string;
        src_url?: string;
        thumb_url?: string;
        created_time?: number | string;
        owner_id?: string;
        group_id?: string;
        owner_name?: string;
        global_msg_id?: number | string;
        client_msg_id?: number | string;
        file_size?: number;
        file_name?: string;
      }[];
      isLimitPermission?: boolean;
      last_id?: number | string;
      has_more?: number;
    };
  };

  /**
   * The latest pictures of a group. `POST /api/mediastore/preview`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Despite the name, files and links come as well. The answer is a list with the entries of `mediastore.list`.
   *
   * Seen working on 2027-01-01.
   */
  "mediastore.preview": {
    params: {
      limit: number;
      group_id: string;
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Removes something from there. `POST /api/mediastore/remove`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * **This cannot be undone.**
   *
   * @experimental Never seen working with the real service.
   */
  "mediastore.remove": {
    params: {
      media_type: string;
      media_id: string;
      group_id: string;
    };
    answer: unknown;
  };

  /**
   * Pictures, files and links among one's own notes. `GET /api/media/oneone/list`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * HTTP status 404 on 2027-01-01.
   *
   * @experimental Never seen working with the real service.
   */
  "media.oneone.list": {
    params: {
      media_type: number;
      limit?: number;
      last_id?: string;
    };
    answer: unknown;
  };

  /**
   * The latest pictures among one's own notes. `POST /api/media/oneone/preview`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * HTTP status 404 on 2027-01-01.
   *
   * @experimental Never seen working with the real service.
   */
  "media.oneone.preview": {
    params: {
      limit: number;
    };
    answer: unknown;
  };

  /**
   * Removes something from there. `POST /api/media/oneone/remove`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * **This cannot be undone.**
   *
   * @experimental Never seen working with the real service.
   */
  "media.oneone.remove": {
    params: {
      media_type: number;
      media_id: string;
    };
    answer: unknown;
  };

  /**
   * Business profiles. `POST /api/enterprise/profiles`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Seen working on 2027-01-01.
   */
  "enterprise.profiles": {
    params: {
      uids: string[];
    };
    answer: unknown;
  };

  /**
   * Asks for a message about verifying the profile. `POST /api/social/ekyc/push-oa`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "social.ekyc.push-oa": {
    params: {
      uid: string;
      groupName: string;
      type: number;
    };
    answer: unknown;
  };

  /**
   * Which people have changed. `POST /api/social/friend/verify`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Seen working on 2027-01-01.
   */
  "social.friend.verify": {
    params: {
      phonebook_version: number;
      friend_pversion_map: string[];
      avatar_size: number;
      language?: string;
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Turns the ids of official accounts. `GET /api/social/oa/convertid`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "social.oa.convertid": {
    params: {
      oa_ids: string[];
    };
    answer: unknown;
  };

  /**
   * Ends the reminder about looking up phone numbers. `POST /api/social/profile/biz-off-remind`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "social.profile.biz-off-remind": {
    params: {
      uid: string;
    };
    answer: unknown;
  };

  /**
   * Begins the trial of a business account. `POST /api/social/profile/biz-register-trial-v2`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * **This cannot be undone.**
   *
   * @experimental Never seen working with the real service.
   */
  "social.profile.biz-register-trial-v2": {
    params: {
      uid: string;
      language?: string;
    };
    answer: unknown;
  };

  /**
   * Tells that the window is in the background. `POST /api/social/profile/changefgtobg`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "social.profile.changefgtobg": {
    params: Record<string, never>;
    answer: unknown;
  };

  /**
   * Changes the mode of the account. `GET /api/social/profile/mode`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * What the modes are was not seen.
   *
   * @experimental Never seen working with the real service.
   */
  "social.profile.mode": {
    params: {
      mode: number;
    };
    answer: unknown;
  };

  /**
   * Reports a person. `POST /api/social/profile/reportabuse`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * The names of the fields are those of other clients. In this one only `imei` was seen.
   *
   * **This cannot be undone.**
   *
   * @experimental Never seen working with the real service.
   */
  "social.profile.reportabuse": {
    params: {
      idTo: string;
      objId: string;
      reason: number;
      content?: string;
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Changes the language of the account. `GET /api/social/profile/updatelang`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * `VI` or `EN`.
   *
   * @experimental Never seen working with the real service.
   */
  "social.profile.updatelang": {
    params: {
      language?: string;
    };
    answer: unknown;
  };

  /**
   * Tells that reactions have arrived in a group. `POST /api/group/react_delivered`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "group.react_delivered": {
    params: {
      grid: string;
      msg_ids: string[];
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Tells that we have seen reactions in a group. `POST /api/group/react_seen`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Seen working on 2027-01-01.
   */
  "group.react_seen": {
    params: {
      seenInfos: {
        groupId: string;
        msgIds: string[];
      }[];
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Tells that reactions have arrived. `POST /api/message/react_delivered`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "message.react_delivered": {
    params: {
      msg_ids: string[];
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Tells that we have seen reactions. `POST /api/message/react_seen`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "message.react_seen": {
    params: {
      seenInfos: {
        uid: string;
        msgIds: string[];
      }[];
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Up to where we have seen reactions. `GET /api/react/gLastSn`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Seen working on 2027-01-01.
   */
  "react.gLastSn": {
    params: {
      group: string[];
      oneone: string[];
    };
    answer: unknown;
  };

  /**
   * What was searched for lately, on all devices. `GET /api/recentsearch/list`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Answered with 212, "not found", on 2027-01-01.
   *
   * @experimental Never seen working with the real service.
   */
  "recentsearch.list": {
    params: {
      version: number;
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Changes what was searched for lately. `POST /api/recentsearch/update`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "recentsearch.update": {
    params: {
      list_recent: string[];
      version: number;
      list_keyword: string[];
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Effects by their ids. `GET /api/message/effects`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Seen working on 2027-01-01.
   */
  "message.effects": {
    params: {
      effect_ids: number[];
    };
    answer: unknown;
  };

  /**
   * Kinds of moving pictures. `GET /api/message/giphy/cates`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * `keywords` are for `message.giphy.search`, and come with many blanks around them.
   *
   * Seen working on 2027-01-01.
   */
  "message.giphy.cates": {
    params: {
      offset: number;
      limit: number;
    };
    answer: {
      data_list?: {
        id?: number;
        name?: string;
        enName?: string;
        icon?: string;
        type?: number;
        keywords?: string[];
      }[];
      has_more?: number;
    };
  };

  /**
   * Moving pictures of a kind. `GET /api/message/giphy/gifs`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Only answers for kinds with `type` 2, and with 212 for the others. Entries are those of `message.giphy.search`.
   *
   * Seen working on 2027-01-01.
   */
  "message.giphy.gifs": {
    params: {
      cate_id: number;
      offset: number;
      limit: number;
    };
    answer: unknown;
  };

  /**
   * Moving pictures of a word of the list. `GET /api/message/giphy/gifsbydict`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "message.giphy.gifsbydict": {
    params: {
      dic_id: number;
      offset: number;
      limit: number;
    };
    answer: unknown;
  };

  /**
   * Changes which packs the account has. `GET /api/message/sticker/personalized/update`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Seen working on 2027-01-01.
   */
  "message.sticker.personalized.update": {
    params: {
      version: number | string;
      sticker_cates: number[];
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Stickers that the service suggests. `GET /api/message/sticker/recommended`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * HTTP status 404 on 2027-01-01.
   *
   * @experimental Never seen working with the real service.
   */
  "message.sticker.recommended": {
    params: Record<string, never>;
    answer: unknown;
  };

  /**
   * Stickers by their ids. `GET /api/message/sticker/sticker_detail`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * One at a time: a list is refused with 114. Empty for an id that is unknown.
   *
   * Seen working on 2027-01-01.
   */
  "message.sticker.sticker_detail": {
    params: {
      sid: number;
    };
    answer: {
      id?: number;
      cateId?: number;
      type?: number;
      text?: string;
      uri?: string;
      totalFrames?: number;
      duration?: number;
      stickerUrl?: string;
    };
  };

  /**
   * Stickers to greet with. `GET /api/message/sticker/suggestion`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Seen working on 2027-01-01.
   */
  "message.sticker.suggestion": {
    params: {
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Which stickers belong to which moving pictures. `GET /api/message/sticker/tenor/mapping`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Seen working on 2027-01-01.
   */
  "message.sticker.tenor.mapping": {
    params: {
      imei?: string;
    };
    answer: unknown;
  };

  /**
   * Goes into a call of a group that is going on. `GET /api/voicecall/group/join`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.group.join": {
    params: {
      userId: number;
      callId: number;
      hostCall: number;
      status: number;
      srcJoinCall: number;
      audiostate: number;
      videostate: number;
      data: string;
    };
    answer: unknown;
  };

  /**
   * Tells the others of a call something. `GET /api/voicecall/group/notify`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.group.notify": {
    params: {
      callId: number;
      hostCall: number;
      callType: number;
      status: number;
      data: string;
    };
    answer: unknown;
  };

  /**
   * Tells that we show our screen. `GET /api/voicecall/group/sharescreen`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.group.sharescreen": {
    params: {
      userId: number;
      callId: number;
      hostCall: number;
      status: number;
      audiostate: number;
      videostate: number;
      data: string;
    };
    answer: unknown;
  };

  /**
   * How a call of a group stands. `GET /api/voicecall/group/state`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.group.state": {
    params: {
      callId: number;
      hostCall: number;
      callType: number;
    };
    answer: unknown;
  };

  /**
   * Answers that a call is on hold. `GET /api/voicecall/holdresp`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.holdresp": {
    params: {
      toId: string;
    };
    answer: unknown;
  };

  /**
   * Answers that a call goes on. `GET /api/voicecall/unholdresp`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "voicecall.unholdresp": {
    params: {
      toId: string;
    };
    answer: unknown;
  };

  /**
   * Sends a bank account as a card. `POST /api/transfer/card`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * `binBank` is the number of the bank from `transfer.conf`. `destType` is taken to be 1 for a group and 0 for a person, as elsewhere.
   *
   * @experimental Never seen working with the real service.
   */
  "transfer.card": {
    params: {
      binBank: number;
      numAccBank: string;
      nameAccBank: string;
      cliMsgId: number | string;
      tsMsg: number | string;
      destUid: string;
      destType: number;
    };
    answer: unknown;
  };

  /**
   * The banks that are known. `GET /api/transfer/conf`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Seen working on 2026-12-31.
   */
  "transfer.conf": {
    params: Record<string, never>;
    answer: unknown;
  };

  /**
   * Saves a bank account. `POST /api/transfer/create`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "transfer.create": {
    params: {
      bin: number;
      bank_number: string;
      holder_name: string;
      language?: string;
    };
    answer: unknown;
  };

  /**
   * Removes a saved bank account. `POST /api/transfer/delete`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * **This cannot be undone.**
   *
   * @experimental Never seen working with the real service.
   */
  "transfer.delete": {
    params: {
      account_id: number;
      is_default: boolean;
      language?: string;
    };
    answer: unknown;
  };

  /**
   * The bank accounts that we have saved. `GET /api/transfer/list`
   *
   * Read in the official client for computers on 2026-12-31.
   *
   * Pages count from 0.
   *
   * Seen working on 2026-12-31.
   */
  "transfer.list": {
    params: {
      page: number;
      limit: number;
    };
    answer: unknown;
  };

  /**
   * Changes a saved bank account. `POST /api/transfer/update`
   *
   * Read in the official client for computers on 2026-12-31. Not tried.
   *
   * @experimental Never seen working with the real service.
   */
  "transfer.update": {
    params: {
      account_id: number;
      bin: number;
      bank_number: string;
      holder_name: string;
      language?: string;
    };
    answer: unknown;
  };
}
