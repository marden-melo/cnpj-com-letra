import { styleText } from 'node:util'
import { pretty } from './cnpj.ts'
import type { Trace } from './compare.ts'
import type { Code, Result, Verdict, Walk } from './check.ts'
import { safe, type Reply, type Request } from './request.ts'

type Style = 'green' | 'yellow' | 'red' | 'dim' | 'bold' | 'cyan'
const paint = (style: Style, text: string) => styleText(style, text, { stream: process.stdout })

const STAMP: Record<Verdict, string> = {
  pass: paint('green', 'PASSOU'),
  fail: paint('red', 'FALHOU'),
  unsure: paint('yellow', 'NÃO DÁ PARA SABER'),
}

/** What happened, and what to look for. The cause is inside the system, so these are only leads. */
const TEXT: Record<Code, [happened: string, next?: string]> = {
  saved: ['O CNPJ com letras foi aceito, salvo e lido de volta inteiro.'],
  echoed: [
    'O CNPJ com letras foi aceito e voltou inteiro na resposta.',
    'Isso ainda não prova o que foi salvo.\nUse --ler para conferir o cadastro depois.',
  ],
  refused: [
    'O sistema recusou o CNPJ com letras e aceitou o que só tem números.',
    'Procure uma validação que só aceita números, como \\d{14},\n' +
      'ou um cálculo de dígito com parseInt.\n' +
      'Formato novo: ^[0-9A-Z]{12}[0-9]{2}$\n' +
      'No cálculo, cada caractere vale o código ASCII menos 48.',
  ],
  crashed: [
    'O sistema quebrou com o CNPJ com letras e funcionou com o que só tem números.',
    'Procure uma coluna numérica no banco (BIGINT, NUMERIC)\nou uma conversão para número.\n' +
      'O CNPJ precisa ser texto: CHAR(14) ou VARCHAR(14).',
  ],
  not_found: [
    'O cadastro com letras foi aceito, mas não foi encontrado depois.',
    'Procure a rota de leitura: ela pode limpar ou validar o CNPJ de outro jeito.',
  ],
  lost_letters: [
    'As letras sumiram no caminho, sem nenhum erro.',
    "Procure uma limpeza que apaga tudo que não é número,\ncomo replace(/\\D/g, '').\n" +
      "Troque por replace(/[^0-9A-Za-z]/g, '').toUpperCase().",
  ],
  lower_case: [
    'O CNPJ com letras foi aceito, mas voltou com letras minúsculas.',
    'O formato oficial só tem maiúsculas. Quem comparar o texto ou\ncalcular o dígito pode não reconhecer esse CNPJ.\n' +
      'Procure um toLowerCase() e troque por toUpperCase().',
  ],
  changed: [
    'O CNPJ com letras foi aceito, mas voltou diferente.',
    'Procure uma conversão para número, um limite de tamanho\nou uma máscara nesse campo.',
  ],
  missing: [
    'O pedido com letras não deu erro, mas o CNPJ não aparece onde o outro aparece.',
    'Procure um filtro ou uma conversão que descarta o valor com letras.',
  ],
  digits_unchecked: [
    'Com letras, o sistema aceita até um CNPJ com o dígito verificador errado.',
    'A conferência do dígito parece desligada para o formato novo.\n' +
      'Cada caractere vale o código ASCII menos 48, com o módulo 11 de sempre.',
  ],
  digits_unknown: [
    'O CNPJ com letras passou, mas com o dígito errado o sistema não respondeu direito.',
    'Assim não dá para saber se ele confere o dígito. O certo é recusar,\ncomo com qualquer campo errado, e não quebrar.',
  ],
  unreachable: [
    'O sistema não respondeu.',
    'Confira se ele está ligado e se o endereço está certo.',
  ],
  control_refused: [
    'Nem o CNPJ só de números foi aceito, então o teste não chegou nas letras.',
    'Confira o corpo, os cabeçalhos e o acesso. O pedido precisa\nfuncionar antes com um CNPJ comum.',
  ],
  redirected: [
    'O sistema respondeu com um redirecionamento, então o teste não chegou nas letras.',
    'Pode ser a tela de entrada. Confira o acesso, ou teste a API\nque recebe os dados.',
  ],
  unstable: [
    'O pedido com letras falhou, mas um segundo pedido só com números também falhou.',
    'Outro campo pode estar repetido. Use {{unico}} nele, como em\n"email": "{{unico}}@teste.com".',
  ],
  accepted_unseen: [
    'O pedido com letras não deu erro, mas a resposta não mostra o CNPJ.',
    'Use --ler para conferir o cadastro depois de salvo.',
  ],
  no_id: [
    'O cadastro foi aceito, mas não achei o id dele na resposta.',
    'Diga onde ele está com --campo-id, como em --campo-id cliente.id.',
  ],
  read_failed: [
    'Não consegui ler de volta nem o cadastro só com números.',
    'Confira o endereço de --ler e se os cabeçalhos dão acesso a ele.',
  ],
  read_unseen: [
    'O cadastro foi lido de volta, mas a leitura não mostra o CNPJ.',
    'Aponte --ler para um endereço que mostre o campo do CNPJ.',
  ],
}

const WIDTH = 24

const cell = (text: string, style?: Style) => {
  const short = text.length > WIDTH - 2 ? `${text.slice(0, WIDTH - 3)}…` : text
  const space = ' '.repeat(WIDTH - short.length)
  return (style ? paint(style, short) : short) + space
}

const row = (name: string, left: string, right: string) => `  ${name.padEnd(17)}${left}${right}`

function status(reply: Reply | undefined, good: boolean): string {
  if (!reply) return cell('não chegou aqui', 'dim')
  if (!reply.status) return cell(reply.problem!, 'red')
  const word = good ? 'aceito' : reply.status >= 500 ? 'quebrou' : 'recusado'
  return cell(`${word} (${reply.status})`, good ? 'green' : 'red')
}

const ok = (reply?: Reply) => !!reply && reply.status >= 200 && reply.status < 300

function came(trace: Trace): string {
  if (trace.state === 'missing') return cell('não aparece', 'red')
  if (trace.state === 'unseen') return cell('não mostra', 'dim')
  return cell(safe(trace.got) || 'vazio', trace.state === 'kept' ? 'green' : 'red')
}

const shown = (cnpj: string, dotted: boolean) => (dotted ? pretty(cnpj) : cnpj)

/** The letters stand out, because they are what the test is about. */
const sentCell = (text: string) => cell(text).replace(/[A-Z]+/g, (part) => paint('cyan', part))

/** What the system said only about the CNPJ with letters. It may be a refusal, so it is shown. */
const news = ({ numbers, letters }: Result) =>
  letters && letters.sent.message !== numbers.sent.message ? letters.sent.message : ''

/** The two CNPJs side by side, one line for each step. */
export function table({ request }: { request: Request }, result: Result): string {
  const { numbers, letters, answer, stored, code } = result
  const lines = [row('', cell('Só números', 'bold'), cell('Com letras', 'bold'))]
  const pair = (name: string, pick: (walk: Walk) => string) =>
    lines.push(row(name, pick(numbers), letters ? pick(letters) : cell('não enviado', 'dim')))

  pair('Enviado', ({ cnpj }) => sentCell(shown(cnpj, request.dotted)))
  pair('Resposta', (walk) => {
    if (walk === letters && (code === 'accepted_unseen' || code === 'missing') && news(result)) {
      return cell(`respondeu (${walk.sent.status})`, 'yellow')
    }
    return status(walk.sent, ok(walk.sent) && !(walk === letters && code === 'refused'))
  })
  const original = (trace: Trace) =>
    trace.state === 'unseen' ? cell('não mostra', 'dim') : cell('voltou inteiro', 'green')
  // With the later reading at hand, an answer that shows nothing only takes space.
  if (answer && !(stored && answer.state === 'unseen'))
    lines.push(row('O que voltou', original(answer), came(answer)))
  if (stored) lines.push(row('Depois de salvo', original(stored), came(stored)))
  else if (numbers.read) pair('Depois de salvo', ({ read }) => status(read, ok(read)))
  const { wrongDigits } = result
  if (wrongDigits) {
    const word = (yes: boolean | null, bad: boolean) =>
      yes === null
        ? cell('sem resposta certa', 'yellow')
        : cell(yes ? 'aceito' : 'recusado', yes ? (bad ? 'red' : 'yellow') : 'green')
    const bad = code === 'digits_unchecked'
    lines.push(
      row('Dígito errado', word(wrongDigits.numbers, false), word(wrongDigits.letters, bad)),
    )
  }
  return lines.map((line) => line.trimEnd()).join('\n')
}

/** The step where the trouble showed up. */
function where({ code, answer, stored, letters }: Result): string | undefined {
  if (code === 'refused') return 'na entrada'
  if (code === 'crashed') return ok(letters?.sent) ? 'ao ler o cadastro salvo' : 'na entrada'
  if (code === 'not_found') return 'ao ler o cadastro salvo'
  const bad = (trace?: Trace) => trace && trace.state !== 'kept' && trace.state !== 'unseen'
  if (bad(answer)) return `na resposta, campo ${safe((answer as { path: string }).path)}`
  if (bad(stored)) return `depois de salvo, campo ${safe((stored as { path: string }).path)}`
  return undefined
}

export function describe(result: Result) {
  const [happened, next] = TEXT[result.code]
  const { numbers, letters } = result
  const speaker = [letters?.sent, letters?.read, numbers.sent, numbers.read].find(
    (reply) => reply && (!ok(reply) || (result.code === 'refused' && reply === letters?.sent)),
  )
  const unseen = result.code === 'accepted_unseen' || result.code === 'missing'
  const said = speaker?.message || speaker?.problem || (unseen && news(result)) || undefined
  return { happened, next, where: where(result), said }
}

export function report(options: { request: Request }, result: Result): string {
  const { happened, next, where: place, said } = describe(result)
  const { url, method } = options.request
  const detail = (name: string, text?: string) =>
    text
      ? [`  ${paint('dim', name.padEnd(17))}${text.replaceAll('\n', `\n${' '.repeat(19)}`)}`]
      : []
  return [
    '',
    `  ${paint('cyan', method)} ${url.split(/[?#]/)[0]}`,
    '',
    table(options, result),
    '',
    `  ${STAMP[result.verdict]}  ${happened}`,
    ...detail('Onde', place),
    ...detail('O sistema disse', said && `"${said}"`),
    ...detail(result.verdict === 'fail' ? 'Como corrigir' : 'Próximo passo', next),
    '',
  ].join('\n')
}

/** Stable names in English for scripts. It never has headers or the body of the request. */
export function toJson(result: Result) {
  const { verdict, code, numbers, letters, answer, stored, wrongDigits } = result
  const { happened, next, where: place, said } = describe(result)
  const walk = (one?: Walk) =>
    one && { cnpj: one.cnpj, status: one.sent.status, readStatus: one.read?.status }
  const texts = { summary: happened, where: place, said, hint: next }
  return {
    verdict,
    code,
    ...texts,
    numbers: walk(numbers),
    letters: walk(letters),
    answer,
    stored,
    wrongDigits,
  }
}
