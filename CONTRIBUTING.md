# Como contribuir

Achou um sistema em que o resultado saiu errado? Conte o que ele responde ao CNPJ só de números e ao CNPJ com letras. Tire tokens e dados de clientes antes de enviar.

Para mexer no código, você precisa do Node.js 22.18 ou mais novo e do pnpm:

```bash
pnpm install
pnpm run check
```

`pnpm run check` confere os tipos, o estilo e os testes. Para ver a ferramenta rodando, use `node src/cli.ts demo`.

- Uma mudança por vez, com um teste que falha sem ela.
- Na dúvida, o resultado deve ser "não dá para saber". Acusar sem prova é o pior erro desta ferramenta.
- Código e comentários em inglês simples. Mensagens para quem usa em português simples.
- Sem dependências novas, a não ser com um bom motivo.
