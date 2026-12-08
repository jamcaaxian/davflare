/**
 * `/mcp` — MCP over Streamable HTTP with JSON responses (contract: shared/api/mcp.ts).
 * worker/app.ts has already resolved the principal, applied `gateMcp` (`mcp` + `apiKey` switches →
 * 404) and the CSRF rule for cookie sessions. Here: CORS (legacy `*`), methods, auth, the body.
 *
 * Tools call worker/services/* directly with the caller's principal (see ./context.ts for how a
 * token's `readOnly` and `root` apply); nothing goes through the HTTP routes.
 */
import {
  JSON_RPC_ERRORS,
  MCP_PROTOCOL_VERSIONS,
  type JsonRpcResponse,
} from "@shared/api/mcp"
import { requireScope, type Principal } from "../core/auth"
import { requestHost } from "../core/hosts"
import { apiErrorResponse, HttpError, json } from "../core/http"
import { createRouter } from "../hono"
import { runInBackground } from "../middleware"
import type { ToolContext } from "./context"
import {
  acceptsProtocolHeader,
  handleRpcPayload,
  parseErrorReply,
  rpcError,
} from "./rpc"
import { runTool } from "./tools"

/** A 25 MB upload is ~33.4 MB of base64 inside the JSON-RPC envelope. */
export const MAX_BODY_BYTES = 40 * 1024 * 1024

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Authorization, Content-Type, X-Api-Key, Accept, MCP-Protocol-Version, Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
}

function withCors(response: Response): Response {
  const result = new Response(response.body, response)
  for (const [name, value] of Object.entries(CORS))
    result.headers.set(name, value)
  return result
}

function rpcResponse(
  body: JsonRpcResponse | JsonRpcResponse[],
  status = 200
): Response {
  return withCors(json(body, status, { "Cache-Control": "no-store" }))
}

class BodyTooLarge extends Error {}

/** The body as text, refusing more than MAX_BODY_BYTES (declared or streamed). */
async function readBody(request: Request): Promise<string> {
  const declared = Number(request.headers.get("Content-Length") ?? "")
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES)
    throw new BodyTooLarge()
  if (!request.body) return ""
  let seen = 0
  const limited = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        seen += chunk.byteLength
        if (seen > MAX_BODY_BYTES) controller.error(new BodyTooLarge())
        else controller.enqueue(chunk)
      },
    })
  )
  try {
    return await new Response(limited).text()
  } catch (error) {
    if (seen > MAX_BODY_BYTES) throw new BodyTooLarge()
    throw error
  }
}

/** The parsed body; the raw text is dropped right away so a large upload is held once, not twice. */
async function readPayload(
  request: Request
): Promise<{ ok: true; value: unknown } | { ok: false }> {
  try {
    return { ok: true, value: JSON.parse(await readBody(request)) as unknown }
  } catch (error) {
    if (error instanceof BodyTooLarge) throw error
    return { ok: false }
  }
}

function authorize(request: Request, principal: Principal): Response | null {
  try {
    requireScope(principal, "mcp")
    return null
  } catch (error) {
    if (error instanceof HttpError)
      return withCors(apiErrorResponse(request, error))
    throw error
  }
}

export const mcpRoutes = createRouter()

mcpRoutes.all("*", async (c) => {
  const request = c.req.raw
  const path = new URL(request.url).pathname
  if (path !== "/mcp" && path !== "/mcp/")
    throw new HttpError(404, "not_found", "Not Found")

  const method = request.method.toUpperCase()
  if (method === "OPTIONS")
    return new Response(null, { status: 204, headers: CORS })
  if (method !== "POST") {
    return withCors(
      new Response("Method Not Allowed", {
        status: 405,
        headers: {
          Allow: "POST, OPTIONS",
          "Content-Type": "text/plain; charset=utf-8",
        },
      })
    )
  }

  const principal = c.get("principal")
  const denied = authorize(request, principal)
  if (denied) return denied
  if (principal.kind === "public")
    return withCors(
      apiErrorResponse(request, new HttpError(401, "unauthorized"))
    )

  let payload: { ok: true; value: unknown } | { ok: false }
  try {
    payload = await readPayload(request)
  } catch (error) {
    if (error instanceof BodyTooLarge) {
      return rpcResponse(
        rpcError(
          null,
          JSON_RPC_ERRORS.invalidRequest,
          "Request too large",
          `max ${MAX_BODY_BYTES} bytes`
        ),
        413
      )
    }
    throw error
  }
  if (!payload.ok) return rpcResponse(parseErrorReply())
  const protocolHeader = request.headers.get("MCP-Protocol-Version")
  if (!acceptsProtocolHeader(protocolHeader, payload.value)) {
    return rpcResponse(
      rpcError(
        null,
        JSON_RPC_ERRORS.invalidRequest,
        "Unsupported MCP-Protocol-Version",
        { requested: protocolHeader, supported: MCP_PROTOCOL_VERSIONS }
      ),
      400
    )
  }

  const ctx: ToolContext = {
    env: c.env,
    principal,
    flags: c.get("flags"),
    origin: new URL(request.url).origin,
    host: requestHost(request),
    background: (work) => runInBackground(c, work),
  }
  const reply = await handleRpcPayload(payload.value, {
    callTool: (name, args) => runTool(ctx, name, args),
    protocolHeader,
    readOnly: principal.kind === "token" && principal.readOnly,
  })
  if (reply === null) return new Response(null, { status: 202, headers: CORS })
  return rpcResponse(reply)
})
