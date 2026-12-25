import { broken, withDigits, withLetters } from './cnpj.ts'
import { compare, findId, flipped, type Trace } from './compare.ts'
import { comparePages } from './page.ts'
import { send, target, verify, type Reply, type Request } from './request.ts'

export type Verdict = 'pass' | 'fail' | 'unsure'

export type Code =
  | 'saved'
  | 'echoed'
  | 'refused'
  | 'crashed'
  | 'not_found'
  | 'lost_letters'
  | 'lower_case'
  | 'changed'
  | 'missing'
  | 'digits_unchecked'
  | 'digits_unknown'
  | 'unreachable'
  | 'control_refused'
  | 'redirected'
  | 'unstable'
  | 'accepted_unseen'
  | 'no_id'
  | 'read_failed'
  | 'read_unseen'

/** What happened to one CNPJ along the way. */
export interface Walk {
  cnpj: string
  sent: Reply
  read?: Reply
}

export interface Result {
  verdict: Verdict
  code: Code
  numbers: Walk
  letters?: Walk
  /** Where the letters got to, in the answer and in the later reading. */
  answer?: Trace
  stored?: Trace
  /** Whether a CNPJ with a wrong check digit was accepted. Null when the system broke instead. */
  wrongDigits?: { numbers: boolean | null; letters: boolean | null }
}

export interface Options {
  request: Request
  /** Address that shows the record after it was saved. */
  read?: string | undefined
  idField?: string | undefined
  /** Also send CNPJs with a wrong check digit. */
  digits?: boolean
}

const accepted = (reply: Reply) => reply.status >= 200 && reply.status < 300

export async function check(options: Options): Promise<Result> {
  const { request } = options
  verify(request)
  const sample = (options.read ?? '').replace(/\{\{\w+\}\}/g, '1')
  if (options.read !== undefined) target(sample, request.allowed)

  const numbers = await walk(options, withDigits())
  const end = (verdict: Verdict, code: Code, rest: Partial<Result> = {}): Result => ({
    verdict,
    code,
    numbers,
    ...rest,
  })
  if (!numbers.sent.status) return end('unsure', 'unreachable')
  if (!accepted(numbers.sent)) {
    const { status } = numbers.sent
    return end('unsure', status >= 300 && status < 400 ? 'redirected' : 'control_refused')
  }
  if (options.read && !numbers.read) return end('unsure', 'no_id')
  if (numbers.read && !accepted(numbers.read)) return end('unsure', 'read_failed')

  const letters = await walk(options, withLetters())
  const found = judge(numbers, letters)
  const proven = found.code === 'lost_letters' || found.code === 'lower_case'
  if (found.verdict === 'fail' && !proven) {
    // A repeated e-mail or a request limit looks just like a refusal. If a new CNPJ made only of
    // numbers fails too, the letters are not to blame.
    const third = await walk(options, withDigits())
    // It was up for the letters, broke, and now nothing is listening: they took it down.
    if (third.sent.down && broke(letters)) return end('fail', 'crashed', found)
    if (judge(numbers, third).verdict === 'fail') return end('unsure', 'unstable', { letters })
  }
  if (found.verdict === 'fail' || !options.digits) return end(found.verdict, found.code, found)

  const wrongDigits = {
    numbers: works(numbers, await send(request, broken(withDigits()))),
    letters: works(numbers, await send(request, broken(withLetters()))),
  }
  const { verdict, code, ...seen } = found
  if (wrongDigits.letters && wrongDigits.numbers === false) {
    return end('fail', 'digits_unchecked', { ...seen, wrongDigits })
  }
  const unknown =
    wrongDigits.letters === null || (wrongDigits.letters && wrongDigits.numbers === null)
  if (unknown && verdict === 'pass')
    return end('unsure', 'digits_unknown', { ...seen, wrongDigits })
  return end(verdict, code, { ...seen, wrongDigits })
}

const broke = ({ sent, read }: Walk) =>
  [sent, read].some((reply) => reply && !reply.down && (!reply.status || reply.status >= 500))

/** An error of the system, no answer or a request limit is not a refusal, so it is null. */
function works(control: Walk, reply: Reply): boolean | null {
  const { status } = reply
  if (!status || status >= 500 || status === 408 || status === 429) return null
  return accepted(reply) && !flipped(control.sent.json, reply.json)
}

async function walk({ request, read, idField }: Options, cnpj: string): Promise<Walk> {
  const sent = await send(request, cnpj)
  if (!read || !accepted(sent)) return { cnpj, sent }
  const id = findId(sent.json, idField)
  if (id === undefined && read.includes('{{id}}')) return { cnpj, sent }
  const headers = request.headers.filter(([name]) => !/^content-type$/i.test(name))
  const again = { ...request, url: read, method: 'GET', data: undefined, headers }
  return { cnpj, sent, read: await send(again, cnpj, id) }
}

type Judged = Pick<Result, 'verdict' | 'code' | 'letters' | 'answer' | 'stored'>

/** Compares a CNPJ with the one made only of numbers, step by step. */
function judge(numbers: Walk, letters: Walk): Judged {
  const { sent, read } = letters
  if (!accepted(sent) || flipped(numbers.sent.json, sent.json)) {
    const crashed = sent.status === 0 || sent.status >= 500
    return { verdict: 'fail', code: crashed ? 'crashed' : 'refused', letters }
  }
  const answer = trace(numbers.sent, numbers.cnpj, sent, letters.cnpj)
  const base = { letters, answer }
  if (!numbers.read) {
    if (answer.state === 'unseen') return { ...base, verdict: 'unsure', code: 'accepted_unseen' }
    return { ...base, ...verdictOf(answer, 'echoed') }
  }
  if (!read || !accepted(read)) {
    // Without an id in the answer there is nothing to read, although the other CNPJ had one.
    const crashed = read && (read.status === 0 || read.status >= 500)
    const code = crashed ? 'crashed' : 'not_found'
    return { ...base, verdict: 'fail', code }
  }
  const stored = trace(numbers.read, numbers.cnpj, read, letters.cnpj)
  const both = { ...base, stored }
  if (answer.state !== 'unseen' && answer.state !== 'kept') {
    return { ...both, ...verdictOf(answer, 'echoed') }
  }
  if (stored.state === 'unseen') return { ...both, verdict: 'unsure', code: 'read_unseen' }
  return { ...both, ...verdictOf(stored, 'saved') }
}

const trace = (control: Reply, digits: string, reply: Reply, letters: string): Trace =>
  control.page && reply.page
    ? comparePages(control.page, digits, reply.page, letters)
    : compare(control.json, digits, reply.json, letters)

function verdictOf(seen: Trace, good: Code): { verdict: Verdict; code: Code } {
  if (seen.state === 'kept') return { verdict: 'pass', code: good }
  if (seen.state === 'lost') return { verdict: 'fail', code: 'lost_letters' }
  if (seen.state === 'lowered') return { verdict: 'fail', code: 'lower_case' }
  return { verdict: 'fail', code: seen.state === 'missing' ? 'missing' : 'changed' }
}
