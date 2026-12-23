import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { bare, isValid } from './cnpj.ts'

type Answer = [status: number, body: unknown]
interface System {
  title: string
  /** Turns what arrived into what is kept, or refuses it. */
  save: (cnpj: string) => { cnpj: unknown } | Answer
}

/** Small systems with the mistakes people really make, and one that is ready. */
export const SYSTEMS: Record<string, System> = {
  apaga: {
    title: 'Limpa tudo que não é número',
    save: (cnpj) => ({ cnpj: cnpj.replace(/\D/g, '') }),
  },
  recusa: {
    title: 'Só aceita 14 números',
    save: (cnpj) =>
      /^\d{14}$/.test(bare(cnpj)) ? { cnpj: bare(cnpj) } : [422, { message: 'CNPJ inválido' }],
  },
  quebra: {
    title: 'Guarda o CNPJ em coluna numérica',
    save: (cnpj) => {
      try {
        return { cnpj: String(BigInt(bare(cnpj))) }
      } catch {
        return [500, { message: 'invalid input syntax for type bigint' }]
      }
    },
  },
  pronto: {
    title: 'Já adaptado',
    save: (cnpj) => {
      const clean = bare(cnpj).toUpperCase()
      return isValid(clean) ? { cnpj: clean } : [422, { message: 'CNPJ inválido' }]
    },
  },
}

/** Listens only on this computer, on a free port, and keeps everything in memory. */
export async function startDemo() {
  const saved: unknown[] = []
  const server = createServer((request, response) => {
    void answer(request, saved).then(([status, body]) => {
      response.writeHead(status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(body))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://localhost:${port}`,
    close: () => {
      server.closeAllConnections()
      return new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

async function answer(request: IncomingMessage, saved: unknown[]): Promise<Answer> {
  const [, name = '', id] = (request.url ?? '').split('/')
  const system = Object.hasOwn(SYSTEMS, name) ? SYSTEMS[name] : undefined
  if (!system) return [404, { message: 'Não encontrado' }]
  if (request.method === 'GET') {
    const record = saved[Number(id) - 1]
    return record ? [200, record] : [404, { message: 'Não encontrado' }]
  }
  let text = ''
  for await (const chunk of request) text += String(chunk)
  try {
    const result = system.save(String((JSON.parse(text) as { cnpj?: unknown }).cnpj ?? ''))
    if (Array.isArray(result)) return result
    const newId = saved.length + 1
    saved.push({ id: newId, ...result })
    // Only the id comes back, as in many systems: the damage shows up later.
    return [201, { id: newId }]
  } catch {
    return [400, { message: 'Corpo inválido' }]
  }
}
