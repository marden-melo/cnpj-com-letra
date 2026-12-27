import assert from 'node:assert/strict'
import { test } from 'node:test'
import { check } from '../src/check.ts'
import { hasLetter, pretty } from '../src/cnpj.ts'
import { comparePages } from '../src/page.ts'
import { options, system } from './system.ts'

const D = '11222333000181'
const L = 'K2ABC34501DE68'
const see = (page: (cnpj: string) => string, back: string) =>
  comparePages(page(D), D, page(back), L).state

test('finds the CNPJ in HTML, XML, forms and plain text', () => {
  for (const page of [
    (cnpj: string) => `<table><tr><td>Loja</td><td>${pretty(cnpj)}</td></tr></table>`,
    (cnpj: string) => `<cliente><cnpj>${cnpj}</cnpj></cliente>`,
    (cnpj: string) => `<form><input type="text" value='${cnpj}' name="cnpj"></form>`,
    (cnpj: string) => `<p>CNPJ: ${pretty(cnpj).replace('/', '&#x2F;')} (ativo)</p>`,
    (cnpj: string) => `nome: Loja\ncnpj: ${cnpj}\n`,
  ]) {
    assert.equal(see(page, L), 'kept', page(L))
    assert.equal(see(page, L.toLowerCase()), 'lowered', page(L))
    assert.equal(see(page, L.replace(/\D/g, '')), 'lost', page(L))
    assert.equal(see(page, ''), 'missing', page(L))
  }
})

test('a page that quotes the CNPJ to refuse it does not show it as saved', () => {
  const saved = `<p>CNPJ ${D} salvo</p>`
  assert.equal(comparePages(saved, D, `<p>CNPJ ${L} inválido</p>`, L).state, 'missing')
  assert.equal(comparePages('<p>Salvo</p>', D, `<p>${L}</p>`, L).state, 'unseen')
})

test('an echo in one place of the page does not hide the loss in another', () => {
  const page = (first: string, second: string) => `<h1>${first}</h1><td>${second}</td>`
  const trace = comparePages(page(D, D), D, page(L, '2345'), L)
  assert.deepEqual(trace, { state: 'missing', path: '<td>' })
})

test('code inside a page is not text', () => {
  const page = (cnpj: string) => `<script>const id = 1, cnpj = "${cnpj}"</script><p>Salvo</p>`
  assert.equal(comparePages(page(D), D, page(L), L).state, 'unseen')
})

test('reads a system made of pages', async (t) => {
  for (const [keep, code] of [
    [(cnpj: string) => cnpj, 'saved'],
    [(cnpj: string) => cnpj.replace(/\D/g, ''), 'lost_letters'],
  ] as const) {
    const html = { 'content-type': 'text/html' }
    const { url } = await system(t, ({ method, path }) =>
      method === 'GET'
        ? [200, `<ul><li>Outra: 1</li><li>CNPJ ${keep(path.slice(1))}</li></ul>`, html]
        : [201, '<p>Salvo</p>', html],
    )
    const result = await check(options(url, { read: `${url}/{{cnpj}}` }))
    assert.equal(result.code, code)
  }
})

test('reads an answer that is only the CNPJ', async (t) => {
  for (const [answer, code] of [
    [(cnpj: string) => cnpj, 'echoed'],
    [(cnpj: string) => JSON.stringify(cnpj), 'echoed'],
    [(cnpj: string) => cnpj.replace(/\D/g, ''), 'lost_letters'],
  ] as const) {
    const { url } = await system(t, ({ body }) => [
      200,
      answer(body['cnpj']!),
      { 'content-type': 'text/plain' },
    ])
    assert.equal((await check(options(url))).code, code)
  }
})

test('a page that changes at each request is not blamed on the letters', async (t) => {
  const { url } = await system(t, ({ body }, count) => [
    201,
    `<p>Pedido ${count}: ${body['cnpj']}</p>`,
  ])
  assert.equal((await check(options(url))).verdict, 'unsure')
  const broken = await system(t, ({ body }) => [
    201,
    hasLetter(body['cnpj']!) ? '<p>Erro</p>' : `<p>${body['cnpj']}</p>`,
  ])
  assert.equal((await check(options(broken.url))).code, 'missing')
})
