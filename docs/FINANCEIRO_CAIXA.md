# Etapa 11 — Financeiro e caixa físico

Etapa 11 concluída em 01/01/2027 com 12/12 cenários manuais aprovados e auditoria local conciliada. O módulo financeiro tem 12 de 13 etapas implementadas e validadas (92,31%). Esta versão requer a [migration incremental](../api/prisma/migrations/20261230110000_financial_cash/migration.sql). A migration foi aplicada no desenvolvimento local em 29/12/2026. Qualquer outro destino persistente exige autorização própria.

## Quando o dinheiro entra ou sai

Uma conta financeira classifica os lançamentos para os relatórios. A sessão identifica a gaveta, a empresa e o operador. O tipo PHYSICAL_CASH pode ser usado em sessões distintas da mesma empresa, sempre indicadas explicitamente. Não existe criação automática de conta nem associação permanente entre conta e caixa. BANK, DIGITAL_WALLET, EXTERNAL_CASH e OTHER continuam externos, inclusive com método CASH.

| Evento | Movimento físico | Efeito em expectedCash | Campo em totals.financial |
| --- | --- | --- | --- |
| Liquidar RECEIVABLE | FINANCIAL_RECEIPT | Soma | receipts |
| Liquidar PAYABLE | FINANCIAL_PAYMENT | Subtrai | payments |
| Estornar recebimento | FINANCIAL_RECEIPT_REVERSAL | Subtrai | receiptReversals |
| Estornar pagamento | FINANCIAL_PAYMENT_REVERSAL | Soma | paymentReversals |

Os quatro campos representam valores brutos positivos ou zero. Ao saldo comercial anterior (abertura + vendas em dinheiro + suprimentos − sangrias − devoluções comerciais em dinheiro), some receipts e paymentReversals e subtraia payments e receiptReversals. A diferença é o contado menos o esperado. Não some novamente esses campos ao expectedCash retornado. cashIn, cashOut, totalSales e salesByPaymentMethod conservam o significado comercial. Não se criam Payment, Sale nem StockMovement.

## Contratos

Use o prefixo `/api`. JWT válido e vínculo ativo com a empresa de x-company-id são necessários. OWNER e ADMIN podem criar contas e operar títulos. MANAGER pode consultar o financeiro. CASHIER e EMPLOYEE não ganham acesso financeiro. A operação física exige também sessão aberta do próprio usuário em caixa ativo da empresa. As permissões prévias de consulta ao histórico operacional do caixa permanecem. O movimento não expõe dados do título ou da contraparte.

- POST /financial/accounts aceita type PHYSICAL_CASH. GET /financial/accounts?type=PHYSICAL_CASH e GET /financial/reports/accounts?accountType=PHYSICAL_CASH permitem filtrar. A alteração do tipo continua bloqueada para contas com histórico.
- Para cada recurso `payables` ou `receivables`, POST /financial/{recurso}/{id}/settlements admite baixa parcial ou integral em título elegível, inclusive parcelas e origens MANUAL, PURCHASE ou SALE conforme a direção. A conta deve estar ativa. O valor é texto decimal positivo, até dez dígitos inteiros e duas casas. notes é opcional, até 2000 caracteres. Exemplo com IDs simbólicos:

```json
{"amount":"50.00","financialAccountId":"F","paymentMethod":"CASH","cashSessionId":"H","notes":"Recebimento físico"}
```

A combinação física exige conta PHYSICAL_CASH, cashSessionId e CASH juntos. Para conta externa, omita cashSessionId. Campos desconhecidos ou de auditoria são rejeitados. O servidor define autoria, empresa, instante, direção e saldos.

- POST /financial/{recurso}/{id}/transactions/{transactionId}/reverse recebe apenas `{"reason":"Correção de lançamento"}` com motivo de 1 a 500 caracteres. O estorno é integral por liquidação, inclusive se a baixa foi parcial. Preserva a conta original mesmo se desativada. Não permite estornar um estorno nem repetir o estorno com outra chave. Uma baixa física exige a mesma sessão e operador. Se a sessão fechou, a API bloqueia o estorno inteiro, sem reabrir, transferir ou alterar histórico. Confira as pendências antes de fechar.
- GET /financial/{recurso}/{id}/transactions devolve transactions e pagination. Cada evento informa id, transactionDate, amount, user, type, reversalOfId e cashMovement. Para localizar o estorno, procure o REVERSAL cujo reversalOfId seja o id da liquidação, inclusive nas demais páginas. O vínculo cashMovement é nulo em eventos externos. As escritas retornam 201 com message, transaction e receivable ou payable. Exemplo parcial de resposta com identificadores simbólicos:

```json
{
  "message":"Operação realizada com sucesso.",
  "transaction":{
    "id":"T","type":"SETTLEMENT","amount":"50.00","paymentMethod":"CASH",
    "reversalOfId":null,
    "cashMovement":{"id":"M","cashSessionId":"H","type":"FINANCIAL_RECEIPT"}
  },
  "receivable":{"status":"PARTIALLY_SETTLED","settledAmount":"50.00","remainingAmount":"50.00"}
}
```

GET /cash/current, GET /cash/sessions/{id} e POST /cash/close incluem session.totals.financial. GET /cash/sessions mantém a listagem paginada, com expectedClosingAmount e difference persistidos nos fechamentos. Para decompor o saldo use o detalhe. GET /cash/movements?cashSessionId=H&type=FINANCIAL_RECEIPT filtra por sessão e tipo. Cada movimento inclui financialTransactionId, nulo nos demais movimentos. O fechamento mantém o valor esperado persistido das sessões anteriores.

Os seis relatórios consultam títulos e eventos financeiros. O movimento físico não gera receita ou despesa adicional. O realizado registra a liquidação e o estorno em suas datas. A projeção e os próximos vencimentos usam o restante do título. O resumo e os agrupamentos por categoria e conta conservam as fórmulas existentes. Resultado líquido financeiro não equivale ao saldo da gaveta ou do banco.

## Consistência

Idempotency-Key é obrigatória nas escritas financeiras. Use 1 a 128 letras ASCII, dígitos, ponto, hífen, sublinhado ou dois-pontos. A reserva é única por empresa, operação e chave. O fingerprint inclui a sessão na baixa física. A omissão mantém a representação das baixas externas anteriores. O estorno identifica a sessão por meio da transação original imutável. O replay revalida a permissão, compara o conteúdo e, em operações físicas, exige o operador original. Retorna o evento persistido e o estado atual do título mesmo depois de fechar o caixa. Não há novo efeito. Uma falha libera a chave.

1. A transação reserva a chave antes de validar estados mutáveis. Trava o título por empresa e direção e confere a projeção contra o histórico líquido.
2. Na baixa, bloqueia a conta com FOR SHARE. No estorno, lê a transação original sob a trava do título e verifica sua elegibilidade e vínculo.
3. Trava a CashSession por ID e empresa com FOR UPDATE. Vendas, cancelamentos, sangrias, suprimentos e fechamento serializam na mesma linha. Para saídas, lê os movimentos após adquirir a trava e calcula a disponibilidade com Prisma.Decimal. Não pode faltar dinheiro.
4. Insere o evento, atualiza o título e cria o movimento na mesma transação. A reserva confirma no commit. Falhas desfazem todas as escritas.

A FK composta por empresa e ID aponta para FinancialTransaction, com exclusão restrita e uma única movimentação por evento. Um CHECK separa os quatro tipos físicos dos comerciais. O gatilho CashMovement_financial_guard valida empresa da sessão via caixa, operador, sessão aberta, tipo, método, valor e vínculo original, e impede alteração ou exclusão dos movimentos financeiros. FinancialTransaction_require_movement exige o movimento no commit da operação física. O gatilho anterior de imutabilidade financeira permanece. Não há associação retroativa.

Erros de entrada e combinações incompatíveis retornam 400, autenticação inválida 401, perfil ou operador sem permissão 403, recurso fora do escopo 404 e conflitos financeiros 409. Entre os conflitos estão saldo insuficiente, sessão fechada, conta inativa, chave divergente e histórico inconsistente. Falhas internas retornam 500 genérico. As regras de sangria comercial continuam seguindo o contrato próprio.

## Aplicação futura em banco persistente

1. Obtenha autorização explícita para o destino. Em api, confirme ambiente, host, porta, banco, schema e histórico sem divulgar segredos. Execute `npx prisma migrate status`. Espere as nove migrations anteriores aplicadas e somente 20261230110000_financial_cash pendente. Compare a estrutura anterior com o schema da Etapa 10. Pare se houver divergências inesperadas.
2. Revise o SQL, duplicidades, órfãos e divergências de empresa entre movimentos, sessões e caixas. Confira os índices, CHECKs e gatilhos anteriores. Registre contagens, totais e fechamentos. Planeje janela sem gravações para as travas e a criação dos índices. Faça backup completo fora do Git com pg_dump e valide o arquivo e sua restauração em ambiente isolado. Pare se a validação falhar.
3. Execute `npx prisma migrate deploy` somente no destino autorizado. Confira novamente status e as dez migrations. Execute `npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code`. Compare as contagens e saldos anteriores, confirme vínculos históricos nulos e confira diretamente os objetos SQL em pg_constraint, pg_indexes e pg_trigger. O diff não verifica todos esses objetos.
4. Valide e gere o cliente Prisma, execute o build e só então disponibilize a API compatível. Em caso de falha, interrompa a implantação e preserve o diagnóstico. Não use reset, db push ou correção automática de dados.

## Encerramento

Os 12 cenários manuais foram aprovados. Quando faltou o código HTTP, a aprovação considerou o conteúdo da resposta. O roteiro original abaixo contém expectativas e difere da execução nos passos 7, 10, 11 e 12.

| Cenários | Resultado observado |
| --- | --- |
| 1 a 3 | Conferência de posições e sessões anteriores, abertura com R$ 100,00 e criação da conta PHYSICAL_CASH e dos dois títulos. |
| 4 a 6 | Recebimento de R$ 50,00 e pagamento de R$ 30,00. O reenvio manteve dois movimentos e R$ 120,00 disponíveis. |
| 7 | Pagamento de R$ 150,00 rejeitado por saldo insuficiente (HTTP 409). |
| 8 e 9 | Estornos integrais de R$ 50,00 e R$ 30,00. A gaveta voltou a R$ 100,00. |
| 10 e 11 | Pix externo de R$ 20,00 sem movimento físico. Recebimento físico de R$ 10,00, conferência e fechamento. |
| 12 | Estorno de ea6515cd-bd58-4035-932b-f2feffd7dfcc bloqueado com HTTP 409 e totais preservados. “Sessão de caixa encerrada. A operação física foi bloqueada.” |

### Auditoria local aprovada

A consulta ao PostgreSQL de desenvolvimento gestao_facil, schema public, usou REPEATABLE READ e READ ONLY. Na empresa cmxw8nqdj00001lco0bje0ipl, a sessão cmydcggz700011l4klnhksfmg terminou CLOSED, sem vendas (R$ 0,00). Em reais, abertura de 100,00 + recebimentos de 60,00 − pagamentos de 30,00 − estornos de recebimentos de 50,00 + estornos de pagamentos de 30,00 = 110,00 esperados e contados, com diferença de 0,00.

| Posição em reais | Original | Liquidado | Pendente | Estado |
| --- | ---: | ---: | ---: | --- |
| Receber c838e934-9a2e-4c70-a191-3dcd90b25830 | 100,00 | 30,00 | 70,00 | PARTIALLY_SETTLED |
| Pagar df4c5254-9049-40c5-8c9e-cf59291acf73 | 200,00 | 0,00 | 200,00 | OPEN |
| Empresa a receber, excluídos cancelados | 751,80 | 363,32 | 388,48 | — |
| Empresa a pagar, excluídos cancelados | 3.300,00 | 540,00 | 2.760,00 | — |

No dia civil de Fortaleza, quatro liquidações e dois estornos somaram seis eventos. Em reais, recebimentos brutos de 80,00 menos 50,00 estornados deram 30,00 líquidos. Pagamentos brutos de 30,00 menos 30,00 estornados deram zero. Entradas de 110,00 menos saídas de 80,00 produziram resultado líquido de 30,00.

Comparado à [aplicação local](FINANCIAL.md#etapa-11), o banco passou de cinco para seis contas, 20 para 22 títulos, 21 para 27 transações e 55 para 64 reservas únicas. Os cinco eventos físicos têm cinco movimentos distintos. O Pix não tem movimento. Não houve duplicação de estorno, lançamento de R$ 150,00 ou estorno dos R$ 10,00 na rodada. A conferência de saldos contra o histórico, estados, categorias, empresas, contas, operadores físicos e sessões não encontrou divergências.

As duas sessões anteriores conservam sete movimentos comerciais. Em 22/12, o esperado era R$ 181,80 e o contado R$ 180,00, com diferença histórica de −R$ 1,80. Em 29/12, ambos eram R$ 125,90. Os dois produtos somavam 37,000 unidades. Os últimos registros ou atualizações de produtos, 18 movimentos de estoque, seis compras, oito itens de compra, seis vendas e cinco pagamentos datam de até 29/12/2026. Foram contados sete itens de venda sem carimbo temporal. Esses indícios sustentam a preservação comercial. Sem uma cópia imediatamente anterior à rodada, não foi possível comparar cada linha ou descartar exclusões.

### Alcance técnico

Build TypeScript, tipagem estrita dos testes e Prisma validate passaram. Dez migrations aplicadas, sem pendências ou drift detectado pelo Prisma. A consulta aos catálogos confirmou CHECKs validados, índice de expressão de categorias, índice parcial de sessão aberta e três gatilhos habilitados. Os [396 testes individuais](FINANCIAL.md#validação-automatizada-da-etapa-11) são evidência histórica. Não houve nova execução da suíte nem repetição HTTP.

No encerramento funcional, importar dist/app.js falhou no Node 24.18.0. A ressalva foi resolvida na Etapa 11.2. A Etapa 12 permanece pendente, incluindo medições de latência e espera por travas com sessões longas e operações concorrentes.

## Etapa 11.2

Em 01/01/2027, antes da correção, carregar `dist/app.js` no Node 24.18.0 reproduziu `SyntaxError: Cannot use 'import.meta' outside a module` na linha 53 de `dist/generated/prisma/client.js`. O pacote declara CommonJS e o TypeScript usa NodeNext. A resolução chegou ao cliente por `dist/config/database.js`. O gerador prisma-client 6.19.3 sem formato explícito produziu `import.meta.url` para calcular o diretório do módulo. O arquivo gerado tinha `@ts-nocheck` e o build preservou essa expressão ESM junto de chamadas CommonJS a `require`.

A correção fixa `moduleFormat = "cjs"` no gerador. Após gerar e compilar novamente, o cliente usa `__dirname` diretamente. Os imports da aplicação, scripts npm, dependências, modelo de dados e migrations permaneceram iguais aos da Etapa 11. Consulte a [sequência de instalação e execução](../README.md#desenvolvimento-build-e-testes).

| Execução local | Porta | GET / | GET /api/companies sem autenticação | Consultas autenticadas |
| --- | ---: | ---: | ---: | --- |
| npm start | 60178 | 200 | 401 | 4 × 200 |
| npm run dev | 60192 | 200 | 401 | 4 × 200 |
| npm start após npm ci em cópia limpa | 60203 | 200 | 401 | 4 × 200 |

Cada execução registrou usuário fictício (201), autenticou (200), criou empresa (201) e consultou `/api/companies`, `/api/financial/summary`, `/api/cash/sessions` e `/api/products` no banco descartável gf_smoke. As três portas foram liberadas. O [teste de regressão](../api/tests/compiled.test.cjs) também passou nas duas instalações. A cópia limpa começou sem .env, dependências, cliente gerado ou dist.

Geração, build, tipagem estrita dos testes TypeScript e Prisma validate passaram nas duas instalações. No desenvolvimento, as dez migrations continuaram aplicadas e o diff permaneceu vazio. A reconferência somente leitura encontrou os mesmos saldos, três sessões, 12 movimentos físicos e comerciais, 27 transações financeiras e as mesmas contagens de estoque, compras, vendas e pagamentos da auditoria anterior.

A regressão executou as cinco suítes em série com PostgreSQL 18 descartável, as quatro opções de integração habilitadas e bancos vazios separados para instalação e atualização. A primeira execução terminou com código zero, sem captura dos totais. A repetição em outro cluster novo, com relatório TAP, aprovou 396 testes individuais e três agrupadores em 114,670 s (399 registros, zero falhas, cancelamentos, ignorados ou pendentes). O smoke compilado passou separadamente em 1,184 s no projeto e 2,088 s na instalação limpa. Contando esse novo caso uma vez, a cobertura executada foi de 397 testes individuais. Os dois clusters foram encerrados.

## Homologação reduzida no Insomnia

Para repetir o roteiro em ambiente autorizado, use dados novos. Confirme que o destino já recebeu a migration. Use uma empresa de homologação com OWNER ou ADMIN, um único caixa livre X, fundo real de R$ 100,00 e nenhum outro movimento simultâneo. Prefixe todas as URLs com `http://localhost:3333/api`. Configure autenticação Bearer no Insomnia, header x-company-id da empresa e Content-Type application/json para corpos JSON. Em cada POST financeiro envie Idempotency-Key distinta com um prefixo exclusivo da rodada e o sufixo indicado. No reenvio preserve a chave inteira. Troque os símbolos pelos IDs reais. D representa a data civil atual de Fortaleza em YYYY-MM-DD. As respostas são expectativas, não evidências de execução manual.

### 1. Referências

GET /financial/summary, GET /financial/cash-flow/realized, GET /cash/registers e GET /cash/sessions devem retornar 200. Registre posições, totais realizados e sessões fechadas. GET /cash/current deve indicar ausência de sessão (404). Se já houver sessão, não abra outra para esta rodada.

### 2. Abrir

POST /cash/open com `{"cashRegisterId":"X","openingAmount":100,"notes":"Homologação financeira"}`. Espere 201 e guarde session.id como H. GET /cash/current deve trazer 200 e expectedCash de 100 em session.totals.

### 3. Preparar cadastros e títulos

Consulte GET /financial/categories e GET /financial/accounts. Selecione categorias ativas CR de RECEIVABLE e CP de PAYABLE e uma conta ativa B do tipo BANK. Se faltarem, crie via POST /financial/categories com `{"name":"Receitas da rodada","type":"RECEIVABLE"}` e `{"name":"Despesas da rodada","type":"PAYABLE"}` e POST /financial/accounts com `{"name":"Banco da rodada","type":"BANK"}`. Use sufixos cr, cp e banco. Espere 201 e guarde category.id ou account.id.

| POST | Sufixo | Corpo | Resposta 201 |
| --- | --- | --- | --- |
| /financial/accounts | conta | `{"name":"Caixa da rodada","type":"PHYSICAL_CASH"}` | account.id F |
| /financial/receivables | receber | `{"description":"Recebimento teste","categoryId":"CR","originalAmount":"100.00","issueDate":"D","dueDate":"D"}` | receivable.id R |
| /financial/payables | pagar | `{"description":"Pagamento teste","categoryId":"CP","originalAmount":"200.00","issueDate":"D","dueDate":"D"}` | payable.id P |

### 4. Receber R$ 50,00

POST /financial/receivables/{R}/settlements com sufixo entrada e `{"amount":"50.00","financialAccountId":"F","paymentMethod":"CASH","cashSessionId":"H"}`. Espere 201, guarde transaction.id T e cashMovement.id do evento. Saldo do título de 50,00 e caixa de 150,00.

### 5. Pagar R$ 30,00

POST /financial/payables/{P}/settlements com sufixo saida e `{"amount":"30.00","financialAccountId":"F","paymentMethod":"CASH","cashSessionId":"H"}`. Espere 201, guarde transaction.id U. Saldo do título de 170,00 e caixa de 120,00.

### 6. Reenviar

Repita o passo 5 com mesma chave e corpo. Espere 201 e o mesmo U. GET /cash/movements?cashSessionId={H} deve retornar 200 com dois movimentos. GET /cash/current deve manter 120,00.

### 7. Impedir saldo negativo

Repita o POST do passo 5 com sufixo excesso e `{"amount":"130.00","financialAccountId":"F","paymentMethod":"CASH","cashSessionId":"H"}`. Há dívida suficiente, mas somente 120,00 na gaveta. Espere 409. GET /financial/payables/{P} deve manter remainingAmount em 170.00.

### 8. Estornar recebimento

POST /financial/receivables/{R}/transactions/{T}/reverse com sufixo devolver e `{"reason":"Devolução da rodada"}`. Espere 201, REVERSAL de 50,00 referenciando T, título OPEN e caixa de 70,00.

### 9. Estornar pagamento

POST /financial/payables/{P}/transactions/{U}/reverse com sufixo repor e `{"reason":"Reposição da rodada"}`. Espere 201, REVERSAL de 30,00 referenciando U, título OPEN e caixa de 100,00.

### 10. Liquidar externamente

POST /financial/receivables/{R}/settlements com sufixo externo e `{"amount":"10.00","financialAccountId":"B","paymentMethod":"PIX"}`. Espere 201 e transaction.cashMovement nulo. GET /cash/current deve permanecer em 100,00.

### 11. Conferir e fechar

GET /financial/receivables/{R}/transactions e GET /financial/payables/{P}/transactions devem retornar 200 com três e dois eventos, respectivamente. Em GET /financial/summary espere acréscimos de 90,00 a receber e 200,00 a pagar nos pendentes. Em GET /financial/cash-flow/realized espere variação líquida de +10,00 e cinco transações a mais. GET /cash/sessions/{H} deve mostrar quatro movimentos, totalSales zero e totais financeiros de 50, 30, 50 e 30 na ordem da tabela inicial.

Conte o dinheiro. Se houver R$ 100,00, POST /cash/close com `{"closingAmount":100,"notes":"Conferência final"}`. Informe sempre o valor real. Espere 200, CLOSED, esperado 100 e diferença zero se a contagem conferir.

### 12. Bloquear sessão fechada

Repita o POST do passo 4 com sufixo fechado e o mesmo corpo. Espere 409. Reenvie com a chave original do passo 4 e espere 201 com T. GET /cash/sessions/{H} deve manter os quatro movimentos, esperado e diferença do fechamento. Não reabra a sessão.
