/** The name of an endpoint, as its sample file has it: `/api/friend/sendreq` is `friend.sendreq`. */
export function nameOf(path: string): string {
  return path.replace(/^\/(api\/)?/, "").replaceAll("/", ".");
}
