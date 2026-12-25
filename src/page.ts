import { compare, type Trace } from './compare.ts'

interface Piece {
  /** The tag around it, such as `<td>`, or nothing in plain text. */
  tag: string
  text: string
}

const DECODED: Record<string, string> = {
  '&#x2f;': '/',
  '&#47;': '/',
  '&nbsp;': ' ',
  '&#160;': ' ',
}

/** The texts and form values of a page in HTML, XML or plain text, each with its tag. */
function pieces(page: string): Piece[] {
  const clean = page
    .replace(/<!--[^]*?-->|<(script|style)\b[^]*?<\/\1\s*>/gi, '')
    .replace(/&#x2f;|&#47;|&nbsp;|&#160;/gi, (code) => DECODED[code.toLowerCase()]!)
  const found: Piece[] = []
  let tag = ''
  for (const [token] of clean.matchAll(/<[^<>]*>|[^<>\r\n]+/g)) {
    if (token.startsWith('<')) {
      tag = `${/^<\/?[\w:-]*/.exec(token)![0]}>`
      const value = /\svalue\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(token)
      if (value) found.push({ tag, text: (value[1] ?? value[2])!.trim() })
    } else if (token.trim()) {
      found.push({ tag, text: token.trim() })
    }
  }
  return found
}

/**
 * The same comparison as the one of JSON. Here the field is what surrounds the CNPJ: the tag and the
 * words before and after it. So `CNPJ X inválido` is not taken for `CNPJ X salvo`.
 */
export function comparePages(
  control: string,
  digits: string,
  reply: string,
  letters: string,
): Trace {
  const dotted = digits.replace(/^(..)(...)(...)(....)(..)$/, '$1\\.?$2\\.?$3/?$4-?$5')
  const number = new RegExp(`(?<!\\d)${dotted}(?!\\d)`)
  const there = pieces(reply)
  const before: Record<string, string[]> = {}
  const after: Record<string, string[]> = {}
  const tags: Record<string, string> = {}
  for (const { tag, text } of pieces(control)) {
    const match = number.exec(text)
    if (!match) continue
    const start = text.slice(0, match.index)
    const end = text.slice(match.index + match[0].length)
    const place = JSON.stringify([tag, start, end])
    tags[`${place}[]`] = tag
    before[place] = [digits]
    after[place] = there
      .filter((piece) => piece.tag === tag && piece.text.length >= start.length + end.length)
      .filter((piece) => piece.text.startsWith(start) && piece.text.endsWith(end))
      .map((piece) => piece.text.slice(start.length, piece.text.length - end.length))
  }
  const trace = compare(before, digits, after, letters)
  // The words around it come from the system and may be long, so only the tag is shown.
  return 'path' in trace ? { ...trace, path: tags[trace.path] || 'texto' } : trace
}
