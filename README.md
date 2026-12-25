# cnpj-com-letra

**Descubra se o seu sistema aceita o CNPJ com letras, testando o sistema funcionando.**

[In English](README.en.md)

![A ferramenta mostra lado a lado um CNPJ só de números, que voltou inteiro, e um com letras, que voltou sem elas](assets/demo.svg)

Desde julho de 2026 a Receita Federal emite CNPJs como `12.ABC.345/01DE-35`. Muitos sistemas ainda apagam as letras, recusam o cadastro ou quebram ao salvar. Este comando envia ao seu sistema o mesmo pedido duas vezes, uma com CNPJ só de números e outra com letras, e mostra em que ponto o segundo se perdeu.

Veja os erros mais comuns sem usar o seu sistema:

```bash
npx cnpj-com-letra demo
```

## Testar o seu sistema

Pegue um pedido que já funciona e troque o CNPJ por `{{cnpj}}`:

```bash
npx cnpj-com-letra http://localhost:3000/clientes \
  -H 'Authorization: Bearer SEU_TOKEN' \
  -d '{"nome": "Teste", "email": "{{unico}}@teste.com", "cnpj": "{{cnpj}}"}' \
  --ler 'http://localhost:3000/clientes/{{id}}'
```

| Marca       | O que vira                                                                  |
| ----------- | --------------------------------------------------------------------------- |
| `{{cnpj}}`  | Um CNPJ de mentira, com dígito verificador certo                            |
| `{{unico}}` | Um texto diferente a cada pedido, para e-mail e outros campos sem repetição |
| `{{id}}`    | Em `--ler`, o id do cadastro que acabou de ser criado                       |

Use `--ler` sempre que puder. Muitos sistemas devolvem o CNPJ certo na resposta e guardam outro no banco. Com `--ler`, a ferramenta busca o cadastro de novo e confere.

Serve para qualquer linguagem, porque só conversa com o sistema por HTTP. Funciona com JSON, com formulário (`-d 'cnpj={{cnpj}}'`) e com o CNPJ no endereço (`'http://localhost:3000/busca/{{cnpj}}'`). A resposta pode ser JSON, HTML, XML ou texto. Em HTML e texto não há como achar o id do cadastro, então use `{{cnpj}}` em `--ler`.

> **O teste cria cadastros de mentira.** Por isso só funciona no seu computador. Para usar em um ambiente de teste, libere o endereço com `--permitir homologacao.suaempresa.com.br`. Não use em produção.

## O que ele encontra

| O que acontece                                        | Causa comum                                  |
| ----------------------------------------------------- | -------------------------------------------- |
| As letras somem, sem nenhum erro                      | `replace(/\D/g, '')`                         |
| As letras voltam minúsculas                           | `toLowerCase()`                              |
| O cadastro é recusado                                 | `\d{14}`, ou dígito calculado com `parseInt` |
| O sistema quebra                                      | Coluna `BIGINT` ou conversão para número     |
| O CNPJ volta cortado, vazio ou não aparece            | Campo curto, máscara ou filtro               |
| O cadastro é salvo, mas não é encontrado depois       | A busca limpa o CNPJ de outro jeito          |
| Um CNPJ errado passa só no formato novo (`--digitos`) | A conferência do dígito foi desligada        |

A causa fica dentro do seu sistema, então a ferramenta diz o que viu e o que procurar. Ela não lê o seu código.

## Quando ela não tem certeza

O CNPJ só de números serve de comparação. Se ele também falhar, o resultado é **NÃO DÁ PARA SABER**, e não uma acusação. O mesmo vale quando o sistema quebra com o dígito errado em `--digitos`, em vez de recusar. Se só o de letras falhar, a ferramenta tenta mais um CNPJ de números, para não confundir o problema com um e-mail repetido ou um limite de pedidos.

## Opções

| Opção               | Para quê                                                     |
| ------------------- | ------------------------------------------------------------ |
| `-d`, `--dados`     | Corpo do pedido, ou `@arquivo.json`                          |
| `-H`, `--cabecalho` | Cabeçalho, como o de acesso. Pode repetir                    |
| `-X`, `--metodo`    | `GET`, `POST`, `PUT` ou `PATCH`                              |
| `--ler ENDEREÇO`    | Lê o cadastro de volta para provar o que foi salvo           |
| `--campo-id CAMPO`  | Onde está o id na resposta, como `cliente.id`                |
| `--digitos`         | Testa também CNPJs com o dígito verificador errado           |
| `--com-pontos`      | Envia `12.ABC.345/01DE-35` em vez de `12ABC34501DE35`        |
| `--permitir HOST`   | Deixa testar um endereço fora deste computador. Pode repetir |
| `--tempo N`         | Segundos de espera por resposta (padrão: 10)                 |
| `--json`            | Resultado para outros programas                              |

Para usar na integração contínua, olhe a saída: `0` passou, `1` falhou, `2` não deu para saber ou o comando está errado.

## Limites

- Testa um endereço por vez. Passar aqui não prova que o sistema inteiro está pronto: relatórios, notas fiscais, arquivos de banco e telas precisam de teste próprio.
- Os CNPJs são sorteados, e um deles pode pertencer a uma empresa de verdade. Se o seu sistema consulta a Receita ao cadastrar, os dois tendem a ser recusados, e o resultado será "não dá para saber".
- Não apaga os cadastros que cria. São até três por teste, ou quatro com `--digitos`.
- Se o sistema mostra o CNPJ escondido, como `12.***.***/01DE-35`, não há o que comparar.

Para procurar o problema direto no código, veja o [cnpj-lint](https://github.com/Lucas-Castanheira-Gama/cnpj-lint), de outro autor. Os dois se completam: um lê o código, o outro testa o sistema ligado.

A regra do dígito segue as [perguntas e respostas da Receita Federal](https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/perguntas-e-respostas/cnpj/cnpj-alfanumerico.pdf). Este projeto não tem ligação com a Receita.

Precisa do Node.js 22.18 ou mais novo. Não instala nenhuma outra dependência. Licença [MIT](LICENSE).
