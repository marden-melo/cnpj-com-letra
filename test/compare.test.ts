import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compare, fields, findId, flipped } from '../src/compare.ts'

const D = '11222333000181'
const L = '12ABC34501DE35'
const state = (control: unknown, reply: unknown) => compare(control, D, reply, L).state

test('recognizes the CNPJ with punctuation and as a number', () => {
  assert.equal(state({ a: { cnpj: D } }, { a: { cnpj: '12.ABC.345/01DE-35' } }), 'kept')
  assert.equal(state({ cnpj: Number(D) }, { cnpj: L }), 'kept')
})

test('lower case is not the CNPJ that was sent', () => {
  assert.equal(state({ cnpj: D }, { cnpj: '12abc34501de35' }), 'lowered')
  assert.equal(state({ cnpj: D }, { cnpj: '12.Abc.345/01de-35' }), 'lowered')
})

test('tells lost letters from other changes', () => {
  assert.equal(state({ cnpj: D }, { cnpj: '123450135' }), 'lost')
  assert.equal(state({ cnpj: D }, { cnpj: 12 }), 'lost')
  assert.equal(state({ cnpj: D }, { cnpj: null }), 'changed')
  assert.equal(state({ cnpj: D }, { cnpj: '12ABC34501DE' }), 'changed')
  assert.equal(state({ cnpj: D }, {}), 'missing')
})

test('knows the digits that are left when the first one is a zero', () => {
  const letters = 'A0B1C2D3E4F577'
  const lost = compare({ cnpj: D }, D, { cnpj: 1234577 }, letters)
  assert.equal(lost.state, 'lost')
  assert.equal(compare({ cnpj: D }, D, { cnpj: '' }, letters).state, 'changed')
})

test('says nothing when the numeric CNPJ is not shown either', () => {
  assert.equal(state({ id: 1 }, { id: 2, cnpj: '123450135' }), 'unseen')
  assert.equal(state({ cnpj: '11.***.***/0001-81' }, { cnpj: '12.***.***/01DE-35' }), 'unseen')
  assert.equal(state(undefined, undefined), 'unseen')
})

test('an echo in one place does not hide the loss in another', () => {
  const trace = compare({ sent: D, saved: D }, D, { sent: L, saved: '123450135' }, L)
  assert.deepEqual(trace, { state: 'lost', path: 'saved', got: '123450135' })
})

test('in a list, looks at every item and does not accuse the neighbours', () => {
  const list = [{ cnpj: '99888777000166' }, { cnpj: D }]
  assert.equal(state(list, [...list, { cnpj: L }]), 'kept')
  assert.equal(state(list, [...list, { cnpj: '123450135' }]), 'lost')
  assert.equal(state(list, list), 'missing')
})

test('a message that quotes the CNPJ is not the field', () => {
  assert.equal(state({ cnpj: D }, { message: `CNPJ ${L} inválido` }), 'missing')
})

test('sees a success field that turned false', () => {
  assert.equal(flipped({ success: true }, { success: false }), 'success')
  assert.equal(flipped({ success: true }, { success: true, active: false }), undefined)
  assert.equal(flipped({ isValid: true }, { isValid: false }), 'isValid')
  assert.equal(flipped({ ok: false }, { ok: false }), undefined)
  // The CNPJ made only of numbers is of a head office, and the one with letters never is.
  assert.equal(flipped({ matriz: true }, { matriz: false }), undefined)
  assert.equal(flipped({ status: 'ok' }, { status: 'erro' }), 'status')
  assert.equal(flipped({ status: 'ok' }, { status: 'pendente' }), undefined)
  assert.equal(flipped({ status: 'erro' }, { status: 'erro' }), undefined)
  assert.equal(flipped({ id: 1 }, { errors: [{ field: 'cnpj' }] }), 'errors[].field')
  assert.equal(flipped({ erro: null }, { erro: 'CNPJ inválido' }), 'erro')
  assert.equal(flipped({ error: 'x' }, { error: 'y' }), undefined)
})

test('finds the id of the new record', () => {
  assert.equal(findId({ id: 7 }), '7')
  assert.equal(findId({ data: { id: 'a1' } }), 'a1')
  assert.equal(findId({ owner: { plan: { id: 3 } } }), undefined)
  assert.equal(findId({ id: 7, cliente: { numero: 9 } }, 'cliente.numero'), '9')
  assert.equal(findId({ id: 7 }, 'outro'), undefined)
})

test('reads very deep JSON without breaking', () => {
  const deep = JSON.parse('['.repeat(5000) + '1' + ']'.repeat(5000)) as unknown
  assert.equal(fields(deep).length, 1)
})
