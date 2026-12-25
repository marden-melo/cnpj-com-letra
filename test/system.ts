import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { TestContext } from 'node:test'
import type { Options } from '../src/check.ts'
import type { Request } from '../src/request.ts'

export interface Call {
  method: string
  path: string
  headers: IncomingHttpHeaders
  text: string
  /** The body, when it is JSON. */
  body: Record<string, string>
}
/** With `die`, the system ends without an answer. With `last`, it ends after a 201. */
export type Answer = [
  status: number | 'die' | 'last',
  body?: unknown,
  headers?: Record<string, string>,
]

/** A fake system on this computer. It closes when the test ends. */
export async function system(t: TestContext, reply: (call: Call, count: number) => Answer) {
  const calls: Call[] = []
  const server = createServer((request, response) => {
    let text = ''
    request.on('data', (chunk: Buffer) => (text += chunk.toString()))
    request.on('end', () => {
      let body = {}
      try {
        body = JSON.parse(text) as Record<string, string>
      } catch {
        // Not JSON.
      }
      const call = {
        method: request.method!,
        path: decodeURIComponent(request.url!),
        headers: request.headers,
        text,
        body,
      }
      calls.push(call)
      const [what, answer, headers = {}] = reply(call, calls.length)
      if (what === 'die' || what === 'last') server.close()
      if (what === 'die') return void server.closeAllConnections()
      const status = what === 'last' ? 201 : what
      if (what === 'last') response.setHeader('connection', 'close')
      if (status === 0) return void request.socket.destroy()
      response.writeHead(status, { 'content-type': 'application/json', ...headers })
      response.end(typeof answer === 'string' ? answer : JSON.stringify(answer ?? {}))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, calls }
}

export function options(url: string, more: Partial<Options> = {}, request: Partial<Request> = {}) {
  return {
    request: {
      url,
      method: 'POST',
      headers: [],
      data: '{"cnpj": "{{cnpj}}"}',
      dotted: false,
      allowed: [],
      timeoutMs: 5000,
      ...request,
    },
    ...more,
  } satisfies Options
}
