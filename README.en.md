# cnpj-com-letra

**Find out if your system accepts the new Brazilian company number (CNPJ) with letters, by testing the running system.**

[Em português](README.md)

Since July 2026, Receita Federal, the Brazilian tax authority, issues CNPJs such as `12.ABC.345/01DE-35`. Many systems still delete the letters, refuse the record or crash when saving it. This command sends the same request twice, once with a CNPJ made only of numbers and once with letters, and shows where the second one got lost. Its messages are in Portuguese.

```bash
npx cnpj-com-letra demo
```

Take a request that already works and put `{{cnpj}}` in place of the CNPJ:

```bash
npx cnpj-com-letra http://localhost:3000/customers \
  -d '{"name": "Test", "email": "{{unico}}@test.com", "cnpj": "{{cnpj}}"}' \
  --ler 'http://localhost:3000/customers/{{id}}'
```

- `{{unico}}` is a different text at each request, for fields that cannot repeat.
- `--ler` reads the record again, to prove what was saved. `{{id}}` is the id of the new record.
- The answers may be JSON, HTML, XML or plain text. The id is only found in JSON, so use `{{cnpj}}` in `--ler` with the others.
- `--digitos` also sends CNPJs with a wrong check digit.
- `--json` prints the result with field names in English.
- Exit codes: `0` passed, `1` failed, `2` could not tell or wrong command.

**The test creates fake records**, so it only talks to your own computer. To use a test environment, allow it with `--permitir staging.example.com`. Do not use it in production.

If the CNPJ made only of numbers fails too, the answer is "cannot tell", not a failure. It tests one address at a time and does not read your code. The [Portuguese README](README.md) has every option and limit.

Needs Node.js 22.18 or newer. No other dependencies. [MIT](LICENSE) license, with no link to Receita Federal.
