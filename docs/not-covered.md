# What is left out

Looked for on 2026-12-31 in the official client for computers (26.12.20). Everything else that it asks the service for can be called.

## Gone

The service answers with HTTP status 404, or has switched it off (seen by Semlz on 2026-12-28): `social/friend/onlines`, `social/friend/active-pcweb`, `social/friend/getclosedfriends`, `friend/closefr/update`, `group/analyse`, `message/get_backupmsginfo`, `suggestconvers/list`, `lan/*`, `board/personal/*`, `register/verifyExt`, `register/getActiveCodeBySms`, `register/signUpWithPwd`. Friends who are online can still be seen in `lastActive` of `friends.list`.

## Older versions of something that is there

`group/getlg` and its v2 and v3, `group/getgi`, `group/getmg`, `group/create`, `group/invite`, `group/seen`, `group/delivered`, `message/seen`, `message/delivered`, `pinconvers/update`, `board/pin`, `board/unpin`, `board/topic/create`, `board/topic/update`, `friend/recommends/remove`, `social/friend/getprofiles`, `social/friend/phonebook`, `social/profile/me`, `sticker/category/list`, `sticker/category/detail`, `login/loginByPassw`, `login/logOut`, `message/photo`, `group/sendpt`, `message/sharefile` and `sharefile_full`, `message/voicemp3`, `group/sendmp3`.

## Not understood well enough

| | |
|---|---|
| `convlabel/manage/*` | Only the addresses were found. `conversations.changeLabel` does the same in another way |
| `conv/blocksharing/*` | Keeping others from passing messages on. Only the addresses and error codes were found |
| `v1/emoji-status/*`, `subtab/seen`, `sync_action/media`, `action/query`, `banner/v1/info` | The same |
| `message/video/file/upload`, `message/video/thumb/upload` and those for groups | Films go up as files, which works |
| `e2ee/pc/group/{sms,photo,…}` | Encrypted groups are switched off in the official client |
| `e2ee/pc/t/*/delivered` and `seen` | Receipts of encrypted conversations |
| Cloud storage, and the family plan (`zcloud`, `zfamily`) | Paid services with a protocol of their own |

## On purpose

- Signing in with Facebook, and changing a password that is known.
- Surveys, ratings, statistics and advertisements.
- Everything that only the app for phones can do. It needs the session of a phone.
