import { randomInt } from 'node:crypto'

const DIGITS = '0123456789'
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

const pick = (from: string) => from[randomInt(from.length)]!
const many = (from: string, size: number) => Array.from({ length: size }, () => pick(from)).join('')

/**
 * Receita Federal, "CNPJ Alfanumérico: perguntas e respostas", question 14: each character is worth
 * its ASCII code minus 48, then the usual modulo 11 with weights from 2 to 9, right to left.
 */
export function checkDigits(base: string): string {
  const digit = (text: string) => {
    let sum = 0
    for (let i = 0; i < text.length; i++) {
      sum += (text.charCodeAt(text.length - 1 - i) - 48) * ((i % 8) + 2)
    }
    const rest = sum % 11
    return rest < 2 ? '0' : String(11 - rest)
  }
  const first = digit(base)
  return first + digit(base + first)
}

export const isValid = (cnpj: string) =>
  /^[0-9A-Z]{12}\d{2}$/.test(cnpj) && checkDigits(cnpj.slice(0, 12)) === cnpj.slice(12)

export const hasLetter = (cnpj: string) => /[A-Z]/.test(cnpj)

/** Without dots, slash, dash and spaces. */
export const bare = (text: string) => text.replace(/[.\-/\s]/g, '')

export const pretty = (cnpj: string) =>
  cnpj.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5')

const complete = (base: string) => base + checkDigits(base)

/** The first digit is never zero, so a system that keeps CNPJ as a number still returns it whole. */
export const withDigits = () => complete(pick(DIGITS.slice(1)) + many(DIGITS, 7) + '0001')

/**
 * Receita Federal uses letters in any of the 12 places. The first one always has a letter, and the
 * branch has one too, because systems often expect only digits there. Some digits stay, so that a
 * CNPJ that lost its letters can be recognized.
 */
export function withLetters(): string {
  for (;;) {
    const base = pick(LETTERS) + many(DIGITS + LETTERS, 11)
    if (hasLetter(base.slice(8)) && base.replace(/\D/g, '').length >= 3) return complete(base)
  }
}

/** The same CNPJ with a wrong last digit. */
export const broken = (cnpj: string) => cnpj.slice(0, 13) + ((Number(cnpj[13]) + 1) % 10)
