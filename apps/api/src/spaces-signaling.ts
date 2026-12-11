import http, {
  type IncomingMessage,
  type ServerResponse,
  type Server,
} from "node:http";
import type { Duplex } from "node:stream";
import type { Socket } from "node:net";
import { TokenVerifier } from "livekit-server-sdk";
import { allowedAppOrigins } from "./app-origin.js";
import { spacesConfigured, validSpaceAdmission } from "./spaces.js";
import { spaceCanPublish } from "./spaces-policy.js";

const prefix = "/api/spaces-rtc";
async function authorize(req: IncomingMessage) {
  if (!spacesConfigured()) throw new Error("disabled");
  const url = new URL(req.url || "/", "http://localhost");
  if (
    req.method !== "GET" ||
    !/^\/api\/spaces-rtc\/rtc(?:\/v1)?(?:\/validate)?$/.test(url.pathname)
  )
    throw new Error("path");
  if (req.headers.origin && !allowedAppOrigins.has(req.headers.origin))
    throw new Error("origin");
  const token =
    url.searchParams.get("access_token") ||
    req.headers.authorization?.replace(/^Bearer /, "") ||
    "";
  if (token.length > 12000) throw new Error("token");
  const claims = await new TokenVerifier(
    process.env.LIVEKIT_API_KEY!,
    process.env.LIVEKIT_API_SECRET!,
  ).verify(token, 0);
  const metadata = JSON.parse(claims.metadata || "{}");
  if (
    !claims.sub ||
    !claims.video?.roomJoin ||
    !claims.video.room ||
    typeof metadata.admissionId !== "string"
  )
    throw new Error("claims");
  const p = await validSpaceAdmission(
    claims.video.room,
    claims.sub,
    metadata.admissionId,
  );
  if (
    !p ||
    claims.video.roomAdmin ||
    claims.video.roomCreate ||
    claims.video.roomList ||
    claims.video.roomRecord ||
    claims.video.canPublishData
  )
    throw new Error("permission");
  if (claims.video.canPublish && !spaceCanPublish(p.role))
    throw new Error("demoted");
  const target = new URL(process.env.LIVEKIT_INTERNAL_URL!);
  if (target.protocol !== "http:")
    throw new Error("internal transport must be private HTTP");
  target.pathname = url.pathname.slice(prefix.length);
  target.search = url.search;
  return target;
}
export async function spacesSignalHttp(
  req: IncomingMessage,
  res: ServerResponse,
) {
  // Validation carries the short-lived room token, never cross-site cookies.
  // Only the exact configured Colabb origins may read the validation response.
  if (req.headers.origin && allowedAppOrigins.has(req.headers.origin)) {
    res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
    res.setHeader("Vary", "Origin");
  }
  try {
    const target = await authorize(req);
    const upstream = http.request(
      target,
      {
        method: "GET",
        headers: {
          origin: req.headers.origin || "",
          accept: req.headers.accept || "*/*",
        },
        timeout: 10000,
      },
      (reply) => {
        res.writeHead(reply.statusCode || 502, {
          "Content-Type": reply.headers["content-type"] || "text/plain",
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex",
        });
        reply.pipe(res);
      },
    );
    upstream.on("timeout", () => upstream.destroy());
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end("Audio connection unavailable.");
    });
    res.on("close", () => upstream.destroy());
    upstream.end();
  } catch {
    res.writeHead(403, { "Cache-Control": "no-store" });
    res.end("Space access is unavailable.");
  }
}
export function attachSpacesSignaling(server: Server) {
  const sockets = new Set<Duplex>();
  server.on("upgrade", async (req, socket, head) => {
    if (!req.url?.startsWith(prefix + "/")) {
      socket.destroy();
      return;
    }
    socket.on("error", () => {});
    (socket as Socket).setTimeout(10000, () => socket.destroy());
    try {
      const target = await authorize(req);
      if (socket.destroyed) return;
      const upstream = http.request(target, {
        method: "GET",
        headers: {
          host: target.host,
          upgrade: "websocket",
          connection: "Upgrade",
          "sec-websocket-key": String(req.headers["sec-websocket-key"] || ""),
          "sec-websocket-version": "13",
          origin: req.headers.origin || "",
          ...(req.headers["sec-websocket-protocol"]
            ? {
                "sec-websocket-protocol": req.headers["sec-websocket-protocol"],
              }
            : {}),
        },
        timeout: 10000,
      });
      upstream.on("upgrade", (reply, remote, remoteHead) => {
        (socket as Socket).setTimeout(0);
        remote.setTimeout(0);
        sockets.add(socket);
        socket.write(
          `HTTP/1.1 ${reply.statusCode} ${reply.statusMessage}\r\n` +
            Object.entries(reply.headers)
              .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : v}`)
              .join("\r\n") +
            "\r\n\r\n",
        );
        if (remoteHead.length) socket.write(remoteHead);
        if (head.length) remote.write(head);
        remote.on("error", () => socket.destroy());
        socket.on("close", () => {
          sockets.delete(socket);
          remote.destroy();
        });
        remote.on("close", () => socket.destroy());
        socket.pipe(remote);
        remote.pipe(socket);
      });
      upstream.on("response", () => socket.destroy());
      upstream.on("timeout", () => upstream.destroy());
      upstream.on("error", () => socket.destroy());
      upstream.end();
    } catch {
      socket.end(
        "HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
      );
    }
  });
  return () => {
    for (const socket of sockets) socket.destroy();
    sockets.clear();
  };
}
