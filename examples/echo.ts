/** Says back whatever is written to the account. `node examples/echo.ts`, and scan code.png with the Zalo app. */

import { readFile, writeFile } from "node:fs/promises";
import { type SavedSession, Zalo } from "../src/index.ts";

const FILE = "session.json";

async function signIn(): Promise<Zalo> {
  try {
    return await Zalo.resume(JSON.parse(await readFile(FILE, "utf8")) as SavedSession);
  } catch (error) {
    console.log(`no session to go on with: ${error}`);
  }
  return Zalo.loginWithQR({
    onCode: ({ png, again }) => {
      void writeFile("code.png", png).then(() => console.log(again ? "scan the new code.png" : "scan code.png"));
    },
    onScanned: ({ name }) => console.log(`${name}, please confirm on the phone`),
  });
}

const zalo = await signIn();
const save = (session: SavedSession) => writeFile(FILE, JSON.stringify(session), { mode: 0o600 });
await save(zalo.exportSession());
zalo.on("session", save);

zalo.on("message", async ({ outgoing, thread, content }) => {
  if (outgoing || thread.type !== "user" || content.kind !== "text") return;
  await zalo.messages.typing(thread);
  await zalo.messages.send(thread, content.text).catch((error) => console.error(`not sent: ${error}`));
});
zalo.on("disconnected", (why, retryMs) => console.log(`${why}, again in ${Math.round(retryMs / 1000)} s`));
await zalo.connect();
console.log(`signed in as ${zalo.name}`);
