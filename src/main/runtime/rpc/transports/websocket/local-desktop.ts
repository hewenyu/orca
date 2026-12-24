import { timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, RequestListener } from 'node:http'
import type { WebSocket } from 'ws'
import type { WebSocketMessageHandler } from './node-websocket-lifecycle'
import { answerWithoutWebClient, createStaticWebClientHandler } from './static-web-client-handler'
export type LocalDesktopConnection = {
  message: WebSocketMessageHandler
  close: () => void
}

export type LocalDesktop = {
  token: string
  connect: (ws: WebSocket) => LocalDesktopConnection
}

export function desktopStatus(request: IncomingMessage, desktop: LocalDesktop | undefined): number {
  if (!desktop?.token) {
    return 404
  }
  if (
    request.socket.remoteAddress !== '127.0.0.1' ||
    request.socket.localAddress !== '127.0.0.1' ||
    request.headers.origin !== undefined
  ) {
    return 403
  }
  const expected = Buffer.from(`Bearer ${desktop.token}`)
  const actual = Buffer.from(request.headers.authorization ?? '')
  return actual.length === expected.length && timingSafeEqual(actual, expected) ? 200 : 401
}

export function desktopHttp(
  staticRoot: string | undefined,
  desktop: LocalDesktop | undefined
): RequestListener {
  const serve = staticRoot ? createStaticWebClientHandler(staticRoot) : answerWithoutWebClient
  return (request, response) => {
    if (request.url !== '/local-health') {
      return serve(request, response)
    }
    const status = desktopStatus(request, desktop)
    response.writeHead(status, {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json'
    })
    response.end(status === 200 ? JSON.stringify({ pid: process.pid }) : undefined)
  }
}
