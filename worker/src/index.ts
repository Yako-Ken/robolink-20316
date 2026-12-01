import { RoboLinkHub } from "./hub";

export { RoboLinkHub };

interface Env {
  ROBOLINK_HUB: DurableObjectNamespace<RoboLinkHub>;
  ASSETS: Fetcher;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (
      url.pathname.startsWith("/api/") ||
      url.pathname.startsWith("/ws/") ||
      url.pathname.startsWith("/uploads/")
    ) {
      const id = env.ROBOLINK_HUB.idFromName("main-warehouse");
      const stub = env.ROBOLINK_HUB.get(id);
      return stub.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
