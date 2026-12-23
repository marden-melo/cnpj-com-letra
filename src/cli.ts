#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { parseArgs, styleText } from 'node:util'
import { check, type Options, type Verdict } from './check.ts'
import { startDemo, SYSTEMS } from './demo.ts'
import { report, toJson } from './report.ts'
import { UsageError } from './request.ts'
import { VERSION } from './version.ts'

const HELP = `
  cnpj-com-letra: descubra se o seu sistema aceita o CNPJ com letras

  Uso
    npx cnpj-com-letra demo              mostra os erros mais comuns, sem usar o seu sistema
    npx cnpj-com-letra ENDEREÇO [opções] testa o seu sistema

  Exemplo
    npx cnpj-com-letra http://localhost:3000/clientes \\
      -d '{"nome": "Teste", "email": "{{unico}}@teste.com", "cnpj": "{{cnpj}}"}' \\
      --ler http://localhost:3000/clientes/{{id}}

  Marcas que você pode usar
    {{cnpj}}    onde vai o CNPJ
    {{unico}}   um texto diferente a cada pedido, para e-mail e outros campos sem repetição
    {{id}}      em --ler, o id do cadastro que acabou de ser criado

  Opções
    -d, --dados CORPO        corpo do pedido, ou @arquivo.json
    -H, --cabecalho "A: b"   cabeçalho, como o de acesso (pode repetir)
    -X, --metodo M           método (padrão: POST com corpo, GET sem corpo)
        --ler ENDEREÇO       lê o cadastro de volta para provar o que foi salvo
        --campo-id CAMPO     onde está o id na resposta, como cliente.id
        --digitos            testa também CNPJs com o dígito verificador errado
        --com-pontos         envia 12.ABC.345/01DE-35 em vez de 12ABC34501DE35
        --permitir HOST      deixa testar um endereço fora deste computador (pode repetir)
        --tempo N            segundos de espera por resposta (padrão: 10)
        --json               resultado para outros programas
    -h, --help               mostra esta ajuda
    -v, --version            mostra a versão

  O teste cria cadastros de mentira. Use em desenvolvimento ou em um ambiente de teste.
  Saída: 0 passou, 1 falhou, 2 não deu para saber ou o comando está errado.
`

const EXIT: Record<Verdict, number> = { pass: 0, fail: 1, unsure: 2 }
const bold = (text: string) => styleText('bold', text, { stream: process.stdout })

async function main(args: string[]): Promise<number> {
  const { values, positionals } = parse(args)
  if (values.help) return (console.log(HELP), 0)
  if (values.version) return (console.log(VERSION), 0)
  const [url, ...extra] = positionals
  if (!url) return (console.log(HELP), 2)
  if (extra.length) throw new UsageError(`Não entendi "${extra.join(' ')}". Faltaram aspas?`)
  if (url === 'demo') return demo()

  const data = values.dados === undefined ? undefined : body(values.dados)
  const seconds = Number(values.tempo ?? 10)
  if (!(seconds > 0 && seconds <= 300)) throw new UsageError('--tempo aceita de 1 a 300 segundos.')
  const method = (values.metodo ?? (data === undefined ? 'GET' : 'POST')).toUpperCase()
  if (!/^(GET|POST|PUT|PATCH)$/.test(method)) {
    throw new UsageError('--metodo aceita GET, POST, PUT ou PATCH.')
  }
  if (method === 'GET' && data !== undefined) throw new UsageError('GET não leva corpo (-d).')
  const options: Options = {
    request: {
      url,
      method,
      data,
      headers: (values.cabecalho ?? []).map(header),
      dotted: values['com-pontos'] ?? false,
      allowed: (values.permitir ?? []).map((host) => host.toLowerCase()),
      timeoutMs: seconds * 1000,
    },
    read: values.ler,
    idField: values['campo-id'],
    digits: values.digitos ?? false,
  }
  const result = await check(options)
  console.log(values.json ? JSON.stringify(toJson(result), null, 2) : report(options, result))
  return EXIT[result.verdict]
}

async function demo(): Promise<number> {
  const server = await startDemo()
  try {
    for (const [name, { title }] of Object.entries(SYSTEMS)) {
      const request = {
        url: `${server.url}/${name}`,
        method: 'POST',
        headers: [],
        data: '{"cnpj": "{{cnpj}}"}',
        dotted: false,
        allowed: [],
        timeoutMs: 10_000,
      }
      console.log(`\n  ${bold(title)}`)
      console.log(report({ request }, await check({ request, read: `${request.url}/{{id}}` })))
    }
  } finally {
    await server.close()
  }
  console.log(`  Agora teste o seu: ${bold('npx cnpj-com-letra --help')}\n`)
  return 0
}

function parse(args: string[]) {
  try {
    return parseArgs({
      args,
      allowPositionals: true,
      options: {
        dados: { type: 'string', short: 'd' },
        cabecalho: { type: 'string', short: 'H', multiple: true },
        metodo: { type: 'string', short: 'X' },
        ler: { type: 'string' },
        'campo-id': { type: 'string' },
        digitos: { type: 'boolean' },
        'com-pontos': { type: 'boolean' },
        permitir: { type: 'string', multiple: true },
        tempo: { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    })
  } catch (error) {
    const option = /'(-[^' ]*)/.exec((error as Error).message)?.[1] ?? ''
    throw new UsageError(`Não entendi a opção ${option}. Veja --help.`)
  }
}

function body(text: string): string {
  if (!text.startsWith('@')) return text
  try {
    return readFileSync(text.slice(1), 'utf8')
  } catch {
    throw new UsageError(`Não consegui ler o arquivo ${text.slice(1)}.`)
  }
}

function header(text: string): [string, string] {
  const at = text.indexOf(':')
  const pair: [string, string] = [text.slice(0, at).trim(), text.slice(at + 1).trim()]
  try {
    if (at < 1) throw new Error()
    new Headers([pair])
  } catch {
    // The text may be a secret, so it is not repeated here.
    throw new UsageError('Um cabeçalho está errado. O formato é -H "Nome: valor".')
  }
  return pair
}

// Whoever reads the output may stop early, as in `| head`. That is not a pass.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EPIPE') throw error
  process.exit(2)
})

try {
  process.exitCode = await main(process.argv.slice(2))
} catch (error) {
  if (!(error instanceof UsageError)) throw error
  console.error(`\n  ${error.message}\n`)
  process.exitCode = 2
}
