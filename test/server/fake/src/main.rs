//! Runs one fake server and does what it is told on the standard input: a line `{"do": "push", "with": ["7", …]}` is
//! answered with a line of JSON. It ends with its input.

use std::io::{BufRead, Write};
use std::sync::atomic::{AtomicU32, Ordering};

use im_testserver::{PhoneSays, TestServer};
use serde_json::{Value, json};

fn main() {
    let server = TestServer::start();
    let address = server.relay_address().map(|address| address.to_string());
    say(&json!({"url": server.url(), "relay": address}));
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { return };
        let order: Value = serde_json::from_str(&line).expect("an order in JSON");
        say(&obey(&server, &order));
    }
}

/// What the relay has seen.
fn about(server: &TestServer) -> Value {
    let relay = server.relay();
    let count = |counter: &AtomicU32| counter.load(Ordering::SeqCst);
    let seen = relay.seen.lock().unwrap();
    let seen: Vec<_> = seen.iter().map(|picture| json!([picture.bytes.len(), picture.is_whole])).collect();
    json!({
        "registered": count(&relay.registered), "sounds": count(&relay.sounds), "reports": count(&relay.reports),
        "acknowledged": count(&relay.acknowledged), "left": count(&relay.left), "wholes": count(&relay.wholes),
        "pictureReports": count(&relay.picture_reports), "offered": count(&relay.offered),
        "wanted": *relay.wanted.lock().unwrap(), "seen": seen, "camera": relay.camera_is_on.load(Ordering::SeqCst),
    })
}

fn say(answer: &Value) {
    let mut out = std::io::stdout().lock();
    writeln!(out, "{answer}").and_then(|()| out.flush()).expect("somebody who listens");
}

fn obey(server: &TestServer, order: &Value) -> Value {
    let with = &order["with"];
    let text = |at: usize| with[at].as_str().unwrap_or_default();
    let yes = |at: usize| with[at].as_bool().unwrap_or(true);
    let number = |at: usize| with[at].as_i64().unwrap_or_default();
    let pairs = |at: usize| -> Vec<(&str, &str)> {
        let list = with[at].as_array().into_iter().flatten();
        list.map(|pair| (pair[0].as_str().unwrap(), pair[1].as_str().unwrap())).collect()
    };
    let short = |at: usize| u32::try_from(number(at)).unwrap();
    match order["do"].as_str().unwrap_or_default() {
        "add_user" => server.add_user(text(0), text(1), &pairs(2)),
        "scan_as" => server.scan_as(text(0)),
        "decline_codes" => server.decline_codes(yes(0)),
        "change_code" => server.change_code(),
        "set_password" => server.set_password(text(0), text(1), text(2)),
        "ask_for_letters" => server.ask_for_letters(text(0)),
        "push" => return json!(server.push(text(0), text(1), text(2))),
        "push_other" => return json!(server.push_other(text(0), text(1), text(2), with[3].clone())),
        "push_passing" => server.push_passing(text(0), text(1), text(2), 60_000),
        "add_group" => server.add_group(text(0), text(1), text(2), &pairs(3)),
        "set_owner" => server.set_owner(text(0), text(1), text(2), &[]),
        "knock" => server.knock(text(0), text(1), text(2), text(3)),
        "offer_group" => server.offer_group(text(0), text(1), text(2), text(3), yes(4)),
        "invite" => server.invite(text(0), text(1), text(2), text(3), yes(4)),
        "add_stranger" => server.add_stranger(text(0), text(1), text(2), text(3)),
        "ask_friend" => server.ask_friend(text(0), text(1), text(2)),
        "suggest" => server.suggest(text(0), text(1)),
        "set_labels" => server.set_labels(text(0), &with[1]),
        "push_in_group" => server.push_in_group(text(0), text(1), text(2), text(3)),
        "see_last" => server.see_last(text(0), text(1), number(2)),
        "add_own_picture" => server.add_own_picture(text(0), text(1), text(2)),
        "put_file" => return json!(server.put_file(text(0), text(1).as_bytes().to_vec())),
        "files" => return server.files().iter().map(|file| String::from_utf8_lossy(file).into_owned()).collect(),
        "react" => server.react(text(0), text(1), text(2), text(3)),
        "recall" => server.recall(text(0), text(1), text(2)),
        "see" => server.see(text(0), text(1), text(2)),
        "see_in_group" => {
            let people: Vec<_> = with[2].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
            server.see_in_group(text(0), text(1), &people, text(3));
        }
        "say" => server.say(text(0), with[1].as_str()),
        "write_slowly" => server.write_slowly(text(0), text(1), with[2].as_str()),
        "expire" => server.expire(text(0)),
        "drop_sockets" => server.drop_sockets(text(0)),
        "lose_replies" => server.lose_replies(text(0), yes(1)),
        "hold_files" => server.hold_files(text(0), yes(1)),
        "refuse_messages" => server.refuse_messages(text(0), with[1].as_i64()),
        "preload" => server.preload(text(0), yes(1)),
        "open_sockets" => return json!(server.open_sockets(text(0))),
        "connections_made" => return json!(server.connections_made(text(0))),
        "requests" => {
            let list = server.requests().into_iter();
            return list.map(|one| json!({"path": one.path, "user": one.cookie_user, "device": one.payload_user, "body": one.body})).collect();
        }
        "give_keys" => server.give_keys(text(0)),
        "set_phone" => {
            let says = match text(1) {
                "yes" => PhoneSays::Yes,
                "no" => PhoneSays::No,
                "busy" => PhoneSays::Busy,
                "asking" => PhoneSays::Asking,
                "damaged" => PhoneSays::Damaged,
                "android" => PhoneSays::Android,
                "android_no" => PhoneSays::AndroidNo,
                _ => PhoneSays::Asleep,
            };
            let list = with[2].as_array().into_iter().flatten();
            let written: Vec<_> = list
                .map(|one| (one[0].as_str().unwrap(), one[1].as_str().unwrap(), one[2].as_i64().unwrap(), one[3].as_str().unwrap()))
                .collect();
            server.set_phone(text(0), says, &written);
        }
        "restored" => return json!(server.restored(text(0))),
        "refuse_backups" => server.refuse_backups(text(0)),
        "call" => server.call(text(0), text(1), short(2)),
        "call_with_picture" => server.call_with_picture(text(0), text(1), short(2)),
        "call_group" => server.call_group(text(0), text(1), [text(2), text(3)], short(4)),
        "tell_of_call" => server.tell_of_call(text(0), text(1), &with[2]),
        "refuse_calls" => server.refuse_calls(text(0)),
        "relay" => return about(server),
        "tell_room" => server.relay().tell_room(short(0), &[short(0), short(1)]),
        "tell_left" => server.relay().tell_left(short(0), u8::try_from(number(1)).unwrap()),
        "relay_is" => {
            let relay = server.relay();
            let what = match text(0) {
                "silent" => &relay.is_silent,
                "refusing" => &relay.refuses,
                "losing" => &relay.loses,
                _ => &relay.wants_whole,
            };
            what.store(yes(1), Ordering::SeqCst);
        }
        // Pictures of these sizes, one after the other.
        "film" => {
            let sizes = with[0].as_array().into_iter().flatten().filter_map(Value::as_u64);
            let picture = |size| [&[0, 0, 0, 1][..], &vec![0x65; usize::try_from(size).unwrap()]].concat();
            *server.relay().camera.lock().unwrap() = sizes.map(picture).collect();
        }
        unknown => panic!("nobody knows how to {unknown}"),
    }
    Value::Null
}
