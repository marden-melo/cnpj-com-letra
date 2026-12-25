import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { check } from '../src/check.ts'
import { bare, hasLetter, isValid } from '../src/cnpj.ts'
import { SYSTEMS, startDemo } from '../src/demo.ts'
import { report } from '../src/report.ts'
import { target, UsageError } from '../src/request.ts'
import { options, system, type Answer, type Call } from './system.ts'

/** Saves in memory what `keep` returns and shows it at /ID. */
function store(t: TestContext, keep: (cnpj: string) => unknown, show = true) {
  const saved: unknown[] = []
  return system(t, ({ method, path, body }) => {
    if (method === 'GET') return [200, show ? { cnpj: saved[Number(path.slice(1))] } : { a: 1 }]
    saved.push(keep(body['cnpj']!))
    return [201, { id: saved.length - 1 }]
  })
}

test('each demo system fails for its own reason, and the ready one passes', async (t) => {
  const demo = await startDemo()
  t.after(demo.close)
  const expected = { apaga: 'lost_letters', recusa: 'refused', quebra: 'crashed', pronto: 'saved' }
  assert.deepEqual(Object.keys(SYSTEMS), Object.keys(expected))
  for (const [name, code] of Object.entries(expected)) {
    const url = `${demo.url}/${name}`
    const result = await check(options(url, { read: `${url}/{{id}}` }))
    assert.equal(result.code, code)
    assert.equal(result.verdict, name === 'pronto' ? 'pass' : 'fail')
  }
})

test('sends a valid CNPJ of each kind, and nothing more when all is well', async (t) => {
  const { url, calls } = await system(t, ({ body }) => [201, body])
  const result = await check(options(url))
  assert.equal(result.code, 'echoed')
  assert.equal(calls.length, 2)
  const [first, second] = calls.map(({ body }) => body['cnpj']!)
  assert.ok(isValid(first!) && !hasLetter(first!))
  assert.ok(isValid(second!) && hasLetter(second!))
})

test('finds a system that only expects digits at the start', async (t) => {
  const { url } = await system(t, ({ body }) => [
    /^\d{2}[0-9A-Z]{10}\d{2}$/.test(body['cnpj']!) ? 201 : 422,
    body,
  ])
  assert.equal((await check(options(url))).code, 'refused')
})

test('lost letters are proof enough, so no third record is created', async (t) => {
  const { url, calls } = await system(t, ({ body }) => [
    201,
    { cnpj: body['cnpj']!.replace(/\D/g, '') },
  ])
  assert.equal((await check(options(url))).code, 'lost_letters')
  assert.equal(calls.length, 2)
})

test('the damage in storage wins over a good echo', async (t) => {
  const saved: string[] = []
  const { url } = await system(t, ({ method, path, body }) => {
    if (method === 'GET') return [200, { cnpj: saved[Number(path.slice(1))] }]
    saved.push(body['cnpj']!.replace(/\D/g, ''))
    return [201, { id: saved.length - 1, cnpj: body['cnpj'] }]
  })
  assert.equal((await check(options(url))).code, 'echoed')
  const result = await check(options(url, { read: `${url}/{{id}}` }))
  assert.equal(result.code, 'lost_letters')
  assert.equal(result.answer?.state, 'kept')
  assert.equal(result.stored?.state, 'lost')
})

test('letters kept in lower case do not pass', async (t) => {
  const { url, calls } = await store(t, (cnpj) => cnpj.toLowerCase())
  const result = await check(options(url, { read: `${url}/{{id}}` }))
  assert.deepEqual([result.verdict, result.code], ['fail', 'lower_case'])
  assert.equal(calls.length, 4)
})

test('a value cut or turned into null is a change', async (t) => {
  for (const keep of [(c: string) => c.slice(0, 12), (c: string) => (hasLetter(c) ? null : c)]) {
    const { url } = await store(t, (cnpj) => (hasLetter(cnpj) ? keep(cnpj) : cnpj))
    assert.equal((await check(options(url, { read: `${url}/{{id}}` }))).code, 'changed')
  }
})

test('a refusal inside a 200 is still a refusal', async (t) => {
  const { url } = await system(t, ({ body }) => [200, { success: !hasLetter(body['cnpj']!) }])
  assert.equal((await check(options(url))).code, 'refused')
})

test('a 200 that says no in other words is not called accepted', async (t) => {
  const reply = (no: object) =>
    system(t, ({ body }) => [200, hasLetter(body['cnpj']!) ? no : { status: 'ok' }])
  const clear = await reply({ status: 'erro', mensagem: 'CNPJ inválido' })
  assert.equal((await check(options(clear.url))).code, 'refused')

  const vague = options((await reply({ mensagem: 'CNPJ inválido' })).url)
  const result = await check(vague)
  assert.equal(result.code, 'accepted_unseen')
  const text = report(vague, result)
  assert.match(text, /"CNPJ inválido"/)
  assert.match(text, /aceito \(200\) +respondeu \(200\)/)
  assert.doesNotMatch(text, /letras foi aceito/)
})

test('a dropped connection only with letters is a crash', async (t) => {
  const { url } = await system(t, ({ body }) => [hasLetter(body['cnpj']!) ? 0 : 201])
  assert.equal((await check(options(url))).code, 'crashed')
})

test('a system that the letters took down is a crash, and not an unstable one', async (t) => {
  const dying = await system(t, ({ body }) => [hasLetter(body['cnpj']!) ? 'die' : 201])
  const result = await check(options(dying.url))
  assert.deepEqual([result.verdict, result.code], ['fail', 'crashed'])
  // Turned off after the first answer, before the letters arrived: they are not to blame.
  const off = await system(t, () => ['last', {}])
  assert.equal((await check(options(off.url))).code, 'unstable')
})

test('a record that cannot be read back is reported', async (t) => {
  const { url } = await system(t, ({ method, path, body }) =>
    method === 'POST'
      ? [201, { id: body['cnpj'] }]
      : [hasLetter(path) ? 404 : 200, { cnpj: path.slice(1) }],
  )
  assert.equal((await check(options(url, { read: `${url}/{{cnpj}}` }))).code, 'not_found')
})

test('does not blame the letters for a repeated e-mail or a request limit', async (t) => {
  for (const status of [400, 409, 429, 500]) {
    const { url, calls } = await system(t, (_, count) => [count === 1 ? 201 : status])
    const result = await check(options(url))
    assert.equal(result.verdict, 'unsure', String(status))
    assert.equal(result.code, 'unstable')
    assert.equal(calls.length, 3)
  }
})

test('a record with letters that comes back without its id is reported', async (t) => {
  const { url } = await system(t, ({ method, path, body }) =>
    method === 'GET'
      ? [200, { cnpj: path.slice(1) }]
      : [201, hasLetter(body['cnpj']!) ? {} : { id: body['cnpj'] }],
  )
  assert.equal((await check(options(url, { read: `${url}/{{id}}` }))).code, 'not_found')
})

test('a host may be allowed with or without its port', () => {
  const allowed = ['teste.example', 'outro.example:8080']
  assert.ok(target('https://teste.example:8443/a', allowed))
  assert.ok(target('http://outro.example:8080/a', allowed))
  assert.throws(() => target('http://outro.example/a', allowed), UsageError)
  assert.throws(() => target('http://a.teste.example/', allowed), UsageError)
})

test('{{unico}} changes at each request and is the same inside one', async (t) => {
  const { url, calls } = await system(t, ({ body }) => [201, body])
  const data = '{"cnpj": "{{cnpj}}", "a": "{{unico}}", "b": "{{unico}}"}'
  await check(options(url, {}, { data, headers: [['Idempotency-Key', '{{unico}}']] }))
  const [one, two] = calls as [Call, Call]
  assert.equal(one.body['a'], one.body['b'])
  assert.equal(one.headers['idempotency-key'], one.body['a'])
  assert.notEqual(one.body['a'], two.body['a'])
})

test('says it cannot tell instead of guessing', async (t) => {
  const cases: [string, (call: Call, count: number) => Answer, string?][] = [
    ['control_refused', () => [401]],
    ['redirected', () => [302, '', { location: 'http://example.com' }]],
    ['accepted_unseen', () => [201, { id: 1 }]],
    ['accepted_unseen', () => [200, '<p>Salvo</p>']],
    ['no_id', () => [201, { ok: true }], '/{{id}}'],
    ['read_failed', ({ method }) => (method === 'GET' ? [403] : [201, { id: 1 }]), '/{{id}}'],
    ['read_unseen', () => [200, { id: 1 }], '/{{id}}'],
  ]
  for (const [code, reply, read] of cases) {
    const { url } = await system(t, reply)
    const result = await check(options(url, read ? { read: url + read } : {}))
    assert.equal(result.code, code)
    assert.equal(result.verdict, 'unsure')
  }
})

test('a system that is off, slow or too talkative does not hang the test', async (t) => {
  const off = await check(options('http://127.0.0.1:1'))
  assert.equal(off.code, 'unreachable')
  const { url } = await system(t, ({ body }) => [201, { ...body, big: 'x'.repeat(2_000_000) }])
  assert.equal((await check(options(url))).code, 'accepted_unseen')
  const slow = await system(t, () => {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300)
    return [201]
  })
  const late = await check(options(slow.url, {}, { timeoutMs: 50 }))
  assert.equal(late.code, 'unreachable')
})

test('checks wrong digits only when asked', async (t) => {
  const run = async (accept: (cnpj: string) => boolean) => {
    const { url, calls } = await system(t, ({ body }) => [accept(body['cnpj']!) ? 201 : 422, body])
    return { ...(await check(options(url, { digits: true }))), count: calls.length }
  }
  const strict = await run(isValid)
  assert.deepEqual([strict.code, strict.count], ['echoed', 4])
  assert.deepEqual(strict.wrongDigits, { numbers: false, letters: false })
  assert.equal((await run((cnpj) => hasLetter(cnpj) || isValid(cnpj))).code, 'digits_unchecked')
  // A system that never checked digits did not get worse with the new format.
  assert.equal((await run(() => true)).code, 'echoed')
})

test('a system that breaks with a wrong digit did not refuse it', async (t) => {
  for (const status of [0, 429, 500]) {
    const { url } = await system(t, ({ body }) => [isValid(body['cnpj']!) ? 201 : status, body])
    const result = await check(options(url, { digits: true }))
    assert.deepEqual([result.verdict, result.code], ['unsure', 'digits_unknown'])
    assert.deepEqual(result.wrongDigits, { numbers: null, letters: null })
    assert.match(report(options(url), result), /Dígito errado +sem resposta certa/)
  }
  // The letters are what matters, and there it refused.
  const { url } = await system(t, ({ body }) => {
    const cnpj = body['cnpj']!
    return [isValid(cnpj) ? 201 : hasLetter(cnpj) ? 422 : 500, body]
  })
  assert.equal((await check(options(url, { digits: true }))).code, 'echoed')
})

test('works with forms, addresses and punctuation', async (t) => {
  const { url, calls } = await system(t, ({ text, path }) => {
    const cnpj = new URLSearchParams(text).get('cnpj') ?? path.replace('/busca/', '')
    return [200, { cnpj: bare(cnpj) }]
  })
  const form = await check(options(url, {}, { data: 'a=1&cnpj={{cnpj}}', dotted: true }))
  assert.equal(form.code, 'echoed')
  assert.equal(calls[1]!.headers['content-type'], 'application/x-www-form-urlencoded')
  assert.match(calls[1]!.text, /%2F/)
  const search = options(`${url}/busca/{{cnpj}}`, {}, { method: 'GET', data: undefined })
  assert.equal((await check(search)).code, 'echoed')
})

test('sends nothing when the command is wrong', async (t) => {
  const { url, calls } = await system(t, () => [201])
  const wrong = [
    options(url, {}, { data: '{"cnpj": {{cnpj}}}' }),
    options(url, {}, { data: '{"cnpj": "1"}' }),
    options('https://loja.example/clientes'),
    options('http://127.0.0.1.evil.example/'),
    options('ftp://localhost/{{cnpj}}'),
    options('localhost:3000'),
    options(url.replace('//', '//a:b@')),
    options(url, { read: 'https://loja.example/{{id}}' }),
  ]
  for (const one of wrong) await assert.rejects(check(one), UsageError, one.request.url)
  assert.equal(calls.length, 0)
})

test('a redirect is not followed, so the headers stay here', async (t) => {
  const other = await system(t, () => [200, {}])
  const { url } = await system(t, () => [307, '', { location: other.url }])
  await check(options(url, {}, { headers: [['Authorization', 'Bearer abcdef123']] }))
  assert.equal(other.calls.length, 0)
})
