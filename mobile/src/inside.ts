import { useLocalMusic } from "./stores/localMusic";
import { useSession } from "./stores/session";

/**
 * Who's in the app: a login (who, not where: the address can move while the same person listens on), or just the
 * music on this phone; null for nobody yet. A new login is somebody else's library.
 */
export function insideNow(): string | null {
  const { withoutServer, addingServer } = useLocalMusic.getState();
  return useSession.getState().session?.token ?? (withoutServer && !addingServer ? "this phone" : null);
}
