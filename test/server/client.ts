import type { TestContext } from "node:test";
import { Zalo, type ZaloEvents, type ZaloOptions } from "../../src/index.ts";
import { TEST_RELAY, TEST_SERVER } from "../../src/zalo.ts";
import { FakeServer } from "./server.ts";

export function at(server: FakeServer): ZaloOptions {
  const [host, port] = server.relay.split(":");
  return { [TEST_SERVER]: server.url, [TEST_RELAY]: { host, port: Number(port) }, profile: { userAgent: "TestAgent/1" } } as ZaloOptions;
}

/** The user 7, who knows An (8) and Bình (10) and is in the group 90, signed in and connected. */
export async function signedIn(context: TestContext) {
  const server = await FakeServer.start(context);
  await server.do("add_user", "7", "Tôi", [["8", "An"], ["10", "Bình"]]);
  await server.do("add_user", "8", "An", [["7", "Tôi"]]);
  await server.do("add_group", "7", "90", "Nhóm", [["8", "An"], ["10", "Bình"]]);
  const zalo = await signIn(context, server, "7");
  await zalo.connect();
  return { server, zalo };
}

export async function signIn(context: TestContext, server: FakeServer, uid: string): Promise<Zalo> {
  await server.do("scan_as", uid);
  const zalo = await Zalo.loginWithQR({ ...at(server), onCode: () => {} });
  context.after(() => zalo.disconnect());
  return zalo;
}

/** The next event of this kind, for which `fits` holds. */
export function next<Name extends keyof ZaloEvents>(zalo: Zalo, name: Name, fits: (...values: ZaloEvents[Name]) => boolean = () => true): Promise<ZaloEvents[Name][0]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${name}`)), 5000);
    const hear = (...values: any[]) => {
      if (!fits(...(values as ZaloEvents[Name]))) return;
      clearTimeout(timer);
      (zalo as any).off(name, hear);
      resolve(values[0]);
    };
    (zalo as any).on(name, hear);
  });
}
