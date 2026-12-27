import { bare } from './cnpj.ts'

export type Trace =
  /** The CNPJ came back whole. */
  | { state: 'kept'; path: string; got: string }
  /** It came back without its letters, or cut at the first one. */
  | { state: 'lost'; path: string; got: string }
  /** It came back whole, but in lower case. Receita Federal only uses capital letters. */
  | { state: 'lowered'; path: string; got: string }
  /** Something else came back in its place. */
  | { state: 'changed'; path: string; got: string }
  /** The field that shows the CNPJ is not there. */
  | { state: 'missing'; path: string }
  /** The system does not show the CNPJ at all, so there is nothing to compare. */
  | { state: 'unseen' }

interface Field {
  path: string
  value: string | number | boolean | null
}

/** Every simple value, with list positions left out of the path. */
export function fields(json: unknown): Field[] {
  const found: Field[] = []
  const stack: { path: string; value: unknown }[] = [{ path: '', value: json }]
  while (stack.length) {
    const { path, value } = stack.pop()!
    if (Array.isArray(value)) {
      for (const item of value) stack.push({ path: `${path}[]`, value: item })
    } else if (typeof value === 'object' && value !== null) {
      for (const [key, item] of Object.entries(value)) {
        stack.push({ path: path ? `${path}.${key}` : key, value: item })
      }
    } else if (value !== undefined) {
      found.push({ path, value: value as Field['value'] })
    }
  }
  return found.reverse()
}

const same = (value: Field['value'], cnpj: string) => bare(String(value)) === cnpj

/** The numeric CNPJ shows which field to look at. The one with letters has to be there too. */
export function compare(control: unknown, digits: string, reply: unknown, letters: string): Trace {
  const places = fields(control)
    .filter(({ value }) => same(value, digits))
    .map(({ path }) => path)
  if (!places.length) return { state: 'unseen' }

  const there = fields(reply).filter(({ path }) => places.includes(path))
  // Every place counts: one field may echo the request while another shows what was kept.
  const inPlace = places.map((path) => there.filter((field) => field.path === path))
  const bad = inPlace.findIndex((list) => !list.some(({ value }) => same(value, letters)))
  if (bad === -1) {
    const field = there.find(({ value }) => same(value, letters))!
    return { state: 'kept', path: field.path, got: String(field.value) }
  }
  const path = places[bad]!
  const list = inPlace[bad]!
  const lowered = list.find(({ value }) => same(String(value).toUpperCase(), letters))
  if (lowered) return { state: 'lowered', path, got: String(lowered.value) }
  const left = letters.replace(/\D/g, '')
  // As a number, it also loses the zeros at the start.
  const cut = [left, left.replace(/^0+/, ''), /^\d+/.exec(letters)?.[0]]
  const lost = list.find(({ value }) => value !== '' && cut.includes(bare(String(value))))
  if (lost) return { state: 'lost', path, got: String(lost.value) }
  // In a list, the other values belong to other records and say nothing about this one.
  const [only] = list
  if (!only || path.includes('[]')) return { state: 'missing', path }
  return { state: 'changed', path, got: String(only.value) }
}

const BAD = /^(erro|error|falha|fail|failed|failure|inv[aá]lido|invalid|recusado|rejected)$/i
const isBad = ({ value }: Field) => typeof value === 'string' && BAD.test(value.trim())
const isError = ({ path, value }: Field) => /^(erros?|errors?)\b/i.test(path) && !!value

/**
 * Only names that speak of the request itself. A field such as "matriz" turns false with reason,
 * because the CNPJ with letters is never of the head office.
 */
const GOOD =
  /^(is_?)?(ok|success|successful|succeeded|sucesso|valid|valido|accepted|aceito|approved|aprovado|saved|salvo|created|criado|cadastrado|registered|result|resultado|status)$/i

/**
 * Some systems answer 200 and tell the truth in a field such as "success", "status" or "error".
 * It only counts when the same field was fine for the control.
 */
export function flipped(control: unknown, reply: unknown): string | undefined {
  const before = fields(control)
  const after = fields(reply)
  const turned = before.find(
    (field) =>
      /^\w+$/.test(field.path) &&
      after.some(
        (now) =>
          now.path === field.path &&
          ((GOOD.test(field.path) && field.value === true && now.value === false) ||
            (typeof field.value === 'string' && !isBad(field) && isBad(now))),
      ),
  )
  return (turned ?? (before.some(isError) ? undefined : after.find(isError)))?.path
}

/** The id of a new record, to read it again. */
export function findId(json: unknown, wanted?: string): string | undefined {
  const all = fields(json).filter(
    ({ value }) => (typeof value === 'string' && value) || typeof value === 'number',
  )
  const names = wanted ? [wanted] : ['id', '_id', 'uuid', 'codigo']
  for (const name of names) {
    const field =
      all.find(({ path }) => path === name) ??
      (wanted
        ? undefined
        : all.find(({ path }) => /^\w+\.\w+$/.test(path) && path.endsWith(`.${name}`)))
    if (field) return String(field.value)
  }
  return undefined
}
