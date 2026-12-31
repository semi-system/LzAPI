/** Takes the samples and the description of the protocol over from a checkout of Semlz: `sync-contract.ts [PATH]`. */

import { cpSync, existsSync, rmSync } from "node:fs";

const semlz = process.argv[2] ?? "../Zaloz";
if (!existsSync(`${semlz}/contract/http`)) throw new Error(`${semlz} has no contract`);
for (const [from, to] of [["contract/http", "contract/http"], ["contract/socket", "contract/socket"], ["contract/pages", "contract/pages"], ["docs/protocol", "docs/protocol"]] as const) {
  rmSync(to, { recursive: true, force: true });
  cpSync(`${semlz}/${from}`, to, { recursive: true });
}
