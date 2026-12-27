import { randomBytes } from 'node:crypto'
import { bare, pretty } from './cnpj.ts'

export class UsageError extends Error {}

export interface Request {
  url: string
  method: string
  headers: [string, string][]
  data?: string | undefined
  /** Send 12.ABC.345/01DE-35 instead of 12ABC34501DE35. */
  dotted: boolean
  /** Hosts besides this computer that may receive requests. */
  allowed: string[]
  timeoutMs: number
}

export interface Reply {
  /** 0 when no answer came. */
  status: number
  /** Why no answer came. */
  problem?: string
  /** Nothing is listening at the address any more. */
  down?: boolean
  json?: unknown
  /** The answer when it is not a JSON object or list, such as a page or plain text. */
  page?: string
  /** What the system said, short and safe to print. */
  message: string
}

const MAX_BYTES = 1024 * 1024
const LOCAL = /^(localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1\])$/

const fill = (text: string, values: Record<string, string>, encode = (value: string) => value) =>
  text.replace(/\{\{(\w+)\}\}/g, (all, name: string) =>
    Object.hasOwn(values, name) ? encode(values[name]!) : all,
  )

/** The request writes data, so any other computer has to be named by the user. */
export function target(text: string, allowed: string[]): URL {
  if (!URL.canParse(text)) throw new UsageError(`"${text}" não é um endereço completo.`)
  const url = new URL(text)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UsageError('O endereço precisa começar com http:// ou https://.')
  }
  if (url.username || url.password) {
    throw new UsageError('Não coloque usuário e senha no endereço. Use -H "Authorization: ...".')
  }
  if (
    !LOCAL.test(url.hostname) &&
    !allowed.some((host) => host === url.hostname || host === url.host)
  ) {
    throw new UsageError(
      `${url.hostname} não é este computador, e o teste grava cadastros de mentira.\n` +
        `  Se for um ambiente de teste, repita com --permitir ${url.hostname}`,
    )
  }
  return url
}

const looksLikeJson = (data: string) => /^\s*[{[]/.test(data)

/** Finds mistakes in the command before anything is sent. */
export function verify(request: Request): void {
  const { url, data, headers } = request
  const sample = { cnpj: '12ABC34501DE35', unico: 'a1', id: '1' }
  target(fill(url, sample, encodeURIComponent), request.allowed)
  if (![url, data ?? '', ...headers.flat()].some((text) => text.includes('{{cnpj}}'))) {
    throw new UsageError('Marque onde vai o CNPJ com {{cnpj}}, no corpo (-d) ou no endereço.')
  }
  if (data === undefined || !looksLikeJson(data)) return
  try {
    JSON.parse(fill(data, sample))
  } catch {
    throw new UsageError(
      'O corpo não é um JSON válido. O CNPJ precisa estar entre aspas: {"cnpj": "{{cnpj}}"}',
    )
  }
}

export async function send(request: Request, cnpj: string, id = ''): Promise<Reply> {
  const values = {
    cnpj: request.dotted ? pretty(cnpj) : bare(cnpj),
    unico: randomBytes(5).toString('hex'),
    id,
  }
  const url = target(fill(request.url, values, encodeURIComponent), request.allowed)
  const headers = new Headers(request.headers.map(([name, value]) => [name, fill(value, values)]))
  let body: string | undefined
  if (request.data !== undefined) {
    const json = looksLikeJson(request.data)
    body = json ? fill(request.data, values) : fill(request.data, values, encodeURIComponent)
    if (!headers.has('content-type')) {
      headers.set('content-type', json ? 'application/json' : 'application/x-www-form-urlencoded')
    }
  }
  if (!headers.has('accept')) headers.set('accept', 'application/json')
  try {
    const response = await fetch(url, {
      method: request.method,
      headers,
      ...(body === undefined ? {} : { body }),
      // A redirect could take the headers to another computer.
      redirect: 'manual',
      signal: AbortSignal.timeout(request.timeoutMs),
    })
    const text = await read(response)
    const json = parse(text)
    // A text answer with only the CNPJ is a JSON number, until the CNPJ has letters.
    const page = typeof json === 'object' && json !== null ? {} : { page: text }
    return {
      status: response.status,
      json,
      ...page,
      message: safe(explain(json, text), request.headers),
    }
  } catch (error) {
    const { code } = (error as { cause?: { code?: string } }).cause ?? {}
    return { status: 0, problem: reason(error), down: code === 'ECONNREFUSED', message: '' }
  }
}

async function read(response: Response): Promise<string> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength
    if (size > MAX_BYTES) return ''
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

const SPEECH = /^(message|mensagem|msg|error|erro|detail|detalhe|description|descricao|title)$/i

function explain(json: unknown, text: string): string {
  if (json === undefined) return /^\s*</.test(text) ? '' : text
  const queue: unknown[] = [json]
  for (let i = 0; i < queue.length && i < 200; i++) {
    const item = queue[i]
    if (typeof item !== 'object' || item === null) continue
    for (const [key, value] of Object.entries(item)) {
      if (typeof value === 'string' && value && SPEECH.test(key)) return value
      queue.push(value)
    }
  }
  return ''
}

/** Text from the system: one short line, no terminal codes and none of the secrets we sent. */
export function safe(text: string, headers: [string, string][] = []): string {
  let clean = text
  for (const [name, value] of headers) {
    if (/^(accept|content-type)$/i.test(name)) continue
    for (const part of [value, ...value.split(/[\s=;,]+/)]) {
      if (part.length >= 6) clean = clean.replaceAll(part, '***')
    }
  }
  clean = clean
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return clean.length > 160 ? `${clean.slice(0, 159)}…` : clean
}

function reason(error: unknown): string {
  const { name, cause } = error as { name?: string; cause?: { code?: string } }
  if (name === 'TimeoutError') return 'demorou demais para responder'
  if (cause?.code === 'ECONNREFUSED') return 'nada está escutando nesse endereço'
  if (cause?.code === 'ENOTFOUND') return 'esse endereço não existe'
  return `a conexão falhou${cause?.code ? ` (${cause.code})` : ''}`
}
