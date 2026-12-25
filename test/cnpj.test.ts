import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bare, broken, checkDigits, hasLetter, isValid, pretty } from '../src/cnpj.ts'
import { withDigits, withLetters } from '../src/cnpj.ts'

test('follows the example of Receita Federal', () => {
  assert.equal(checkDigits('12ABC34501DE'), '35')
  assert.ok(isValid('12ABC34501DE35'))
})

test('still accepts numeric CNPJs, and the first real one with letters', () => {
  assert.ok(isValid('11222333000181'))
  assert.ok(isValid('00000000E08G12'))
})

test('refuses wrong digits, lower case and wrong sizes', () => {
  for (const wrong of ['12ABC34501DE36', '12abc34501de35', '12ABC34501DE3', '12ABC34501DE3A', '']) {
    assert.equal(isValid(wrong), false, wrong)
  }
})

test('creates valid CNPJs of both kinds', () => {
  for (let i = 0; i < 500; i++) {
    const digits = withDigits()
    const letters = withLetters()
    assert.match(digits, /^[1-9]\d{13}$/)
    assert.ok(isValid(digits) && isValid(letters), `${digits} ${letters}`)
    assert.ok(hasLetter(letters[0]!) && hasLetter(letters.slice(8, 12)), letters)
    assert.equal(isValid(broken(digits)) || isValid(broken(letters)), false)
    assert.equal(broken(letters).length, 14)
  }
})

test('puts letters in each of the 12 places, and digits in all but the first', () => {
  const many = Array.from({ length: 2000 }, withLetters)
  for (let place = 0; place < 12; place++) {
    assert.ok(
      many.some((cnpj) => hasLetter(cnpj[place]!)),
      `no letter in place ${place}`,
    )
    if (place) assert.ok(many.some((cnpj) => !hasLetter(cnpj[place]!)))
  }
})

test('puts the punctuation in and takes it out', () => {
  assert.equal(pretty('12ABC34501DE35'), '12.ABC.345/01DE-35')
  assert.equal(bare('12.ABC.345/01DE-35'), '12ABC34501DE35')
})
