import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { hasLetter } from '../src/cnpj.ts'
import { system } from './system.ts'

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url))

async function run(...args: string[]) {
  const child = spawn(process.execPath, [CLI, ...args], { env: { ...process.env, NO_COLOR: '1' } })
  let out = ''
  let err = ''
  child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()))
  child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString()))
  const [code] = (await once(child, 'close')) as [number]
  return { out, err, code }
}
const BODY = '{"cnpj": "{{cnpj}}"}'

test('the demo shows three failures and one success', async () => {
  const { out, code } = await run('demo')
  assert.equal(code, 0)
  assert.equal(out.match(/FALHOU/g)?.length, 3)
  assert.equal(out.match(/PASSOU/g)?.length, 1)
  assert.match(out, /Só números +Com letras/)
})

test('stops quietly when nobody reads the output any more', async () => {
  const child = spawn(process.execPath, [CLI, 'demo'])
  let err = ''
  child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString()))
  child.stdout.once('data', () => child.stdout.destroy())
  await once(child, 'close')
  assert.equal(err, '')
})

test('exit codes: 0 passed, 1 failed, 2 cannot tell or wrong command', async (t) => {
  const good = await system(t, ({ body }) => [201, body])
  const bad = await system(t, ({ body }) => [hasLetter(body['cnpj']!) ? 422 : 201, body])
  const mute = await system(t, () => [201])
  assert.equal((await run(good.url, '-d', BODY)).code, 0)
  const failed = await run(bad.url, '-d', BODY)
  assert.equal(failed.code, 1)
  assert.match(failed.out, /recusado \(422\)[\s\S]*FALHOU[\s\S]*na entrada/)
  assert.equal((await run(mute.url, '-d', BODY)).code, 2)
  for (const args of [
    [],
    ['--nada'],
    [good.url],
    [good.url, 'x'],
    [good.url, '-d', '@/nao/existe'],
  ]) {
    const { code, out, err } = await run(...args)
    assert.equal(code, 2)
    assert.doesNotMatch(out + err, /at .*\.ts/)
  }
})

test('never prints the secrets it received', async (t) => {
  const { url } = await system(t, ({ headers }) => [
    401,
    { message: `token ${headers.authorization} \u001b[31mruim\u202e` },
  ])
  const args = [`${url}/a?key=segredo123`, '-d', BODY, '-H', 'Authorization: Bearer supersegredo']
  for (const extra of [[], ['--json']]) {
    const { out } = await run(...args, ...extra)
    assert.match(out, /\*\*\*/)
    assert.doesNotMatch(out, /supersegredo|segredo123/)
    assert.ok(!out.includes('\u001b') && !out.includes('\u202e'))
  }
  const wrong = await run(url, '-d', BODY, '-H', 'supersegredo')
  assert.equal(wrong.code, 2)
  assert.doesNotMatch(wrong.err, /supersegredo/)
})

test('--json is only JSON, with names that do not change', async (t) => {
  const { url } = await system(t, ({ body }) => [201, { cnpj: body['cnpj']!.replace(/\D/g, '') }])
  const { out, code } = await run(url, '-d', BODY, '--json')
  const result = JSON.parse(out) as Record<string, unknown>
  assert.equal(code, 1)
  assert.equal(result['verdict'], 'fail')
  assert.equal(result['code'], 'lost_letters')
  assert.match(String(result['where']), /campo cnpj/)
})

test('reads the body from a file', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'cnpj-com-letra-'))
  t.after(() => rmSync(folder, { recursive: true }))
  const file = join(folder, 'corpo.json')
  writeFileSync(file, BODY)
  const { url } = await system(t, ({ body }) => [201, body])
  assert.equal((await run(url, '-d', `@${file}`)).code, 0)
})
