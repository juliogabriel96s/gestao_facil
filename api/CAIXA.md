# Gestão Fácil | Auditoria de caixa · 22/12/2026

## Diagnóstico inicial

Classificação por leitura do código antes das correções. A coluna final resume o comportamento verificado após a atualização. A ausência da migration e o cliente gerado desatualizado afetavam o módulo inteiro. Não havia repositório Git detectável para confirmar autoria ou comparar alterações locais.

| Funcionalidade | Antes | Depois |
|---|---|---|
| Cadastro e identificação | PARCIALMENTE IMPLEMENTADA | Nome único por empresa e vínculo obrigatório |
| Abertura | IMPLEMENTADA | Trava e índice parcial impedem duas sessões no mesmo caixa |
| Saldo inicial | IMPLEMENTADA | Decimal, admite zero |
| Consulta aberta | IMPLEMENTADA COM ERROS | Ambiguidade retorna 409 |
| Sangria | PARCIALMENTE IMPLEMENTADA | Saldo protegido e chave de reenvio |
| Suprimento | PARCIALMENTE IMPLEMENTADA | Chave de reenvio |
| Histórico de movimentos | PARCIALMENTE IMPLEMENTADA | Tabela e índices criados |
| Fechamento | IMPLEMENTADA | Conflito retorna 409 |
| Saldo esperado | IMPLEMENTADA COM ERROS | Desconta apenas devolução física confirmada |
| Saldo contado | IMPLEMENTADA | Gravado em closingAmount |
| Diferença | PARCIALMENTE IMPLEMENTADA | Contado menos esperado, persistida |
| Histórico de sessões | IMPLEMENTADA | Filtro por empresa e status |
| Detalhe da sessão | PARCIALMENTE IMPLEMENTADA | Inclui vendas canceladas e movimentos |
| Filtros e paginação | PARCIALMENTE IMPLEMENTADA | Ordenação estável e limite de 100 |
| Responsáveis | PARCIALMENTE IMPLEMENTADA | Abertura, movimento e fechamento identificados |
| Permissões | PARCIALMENTE IMPLEMENTADA | Leitura restrita e status de cancelamento revalidado sob trava |
| Isolamento por empresa | PARCIALMENTE IMPLEMENTADA | Filtros existentes e vínculo do caixa à empresa |
| Vendas | IMPLEMENTADA COM ERROS | Falhas após baixa provocam rollback |
| Pagamentos | PARCIALMENTE IMPLEMENTADA | Chave por venda e movimento único por pagamento e tipo |
| Cancelamentos e estornos | IMPLEMENTADA COM ERROS | Confirmação, conferência do recebimento e saldo |
| Validações e erros | IMPLEMENTADA COM ERROS | Valores fracionários inválidos e conflitos tratados |
| Registro das rotas | IMPLEMENTADA | Dez rotas mantidas em /api/cash |
| Migration incremental de caixa | NÃO IMPLEMENTADA | Aplicada somente no PostgreSQL temporário |

## Regras e implantação

- OWNER, ADMIN e MANAGER cadastram caixas e cancelam vendas tradicionais concluídas. Para vendas com recebíveis, o cancelamento exige OWNER ou ADMIN. CASHIER também pode consultar dados da empresa e operar sua própria sessão. EMPLOYEE fica sem acesso ao módulo. O registro físico é identificado pelo ID. Se houver várias sessões do operador, informe o caixa nas operações manuais e a sessão no histórico de movimentos. Para finalizar uma venda, mantenha uma única sessão aberta do operador na empresa.
- O saldo físico soma abertura, vendas CASH, suprimentos, recebimentos financeiros físicos e estornos físicos de pagamentos. Subtrai sangrias, devoluções CASH confirmadas, pagamentos financeiros físicos e estornos físicos de recebimentos. Veja os [tipos de movimento e totais](../docs/FINANCEIRO_CAIXA.md). totalSales e salesByPaymentMethod são recebimentos brutos. Os valores Decimal são serializados como strings.
- A finalização usa a sessão do usuário que finaliza. O pagamento em rascunho só entra no caixa na finalização. No fluxo tradicional o total aprovado precisa coincidir com a venda. Na [venda a prazo](../docs/FINANCIAL.md#etapa-10), apenas a entrada aprovada gera SALE_PAYMENT. Mesmo sem entrada, exige-se uma sessão aberta. O saldo financiado e as liquidações ficam fora de totals.totalSales. Somente as liquidações e os estornos vinculados ao caixa alteram totals.expectedCash por meio de totals.financial. A devolução confirmada abrange apenas a entrada em dinheiro e exige sessão original aberta. O histórico de liquidações do título impede cancelar a venda mesmo após estorno. Não há associação retroativa.
- Nas liquidações e nos estornos financeiros, Idempotency-Key é obrigatória. Nos pagamentos comerciais, sangrias e suprimentos é opcional para compatibilidade. Use uma chave inédita por operação e repita a mesma chave ao reenviar. São aceitos de 1 a 128 caracteres alfanuméricos, ponto, hífen, dois-pontos e sublinhado. Sangrias e suprimentos compartilham o escopo da empresa. Pagamentos usam o escopo da venda. Repetições não geram novo lançamento com a mesma chave. Podem retornar 409 ou falhar antes por saldo ou status. Sem chave, dois pedidos iguais podem representar duas operações.
- PATCH /api/sales/:id/cancel aceita {"reason":"Devolução integral","cashRefundConfirmed":true} somente para devolução integral do dinheiro recebida pelo cliente, com sessão original aberta, recebimento correspondente e saldo suficiente. Falha retorna 409 e desfaz o cancelamento. Sem confirmação, cancele com {"reason":"Cancelamento"} e confira paymentRefundRequired e electronicRefundRequired. O dinheiro permanece no saldo. Não há endpoint para reembolso posterior ou parcial. Pendências exigem conciliação externa. Não repita o cancelamento para tentar registrar devolução. Pix e cartão não geram estorno bancário automático. Sessões fechadas permanecem intactas.
- A migration é transacional e não apaga nem preenche dados históricos. Antes de aplicá-la ao banco configurado, verificar caixas órfãos, nomes repetidos por empresa, múltiplas sessões abertas por caixa e divergências de schema. Essas condições podem impedir a aplicação. Conferir manualmente sessões antigas sem movimentos, pois totais reconstruídos podem estar incompletos. A aplicação nesse banco continua pendente de autorização.

## Testes e arquivos

Não havia suíte ou script de testes. Prisma validate, generate e npm run build passaram. As oito migrations foram aplicadas em PostgreSQL 18 temporário. Prisma migrate diff não detectou divergências. A instância foi encerrada. Nenhum dado real foi usado. O diretório temporário foi mantido.

Duas execuções finais com três testes aprovados em cada. Dois unitários cobrem centavos, meios eletrônicos e validações. O terceiro usa HTTP real com Express, JWT e Prisma, dados fictícios criados diretamente pelo Prisma, todas as rotas de caixa, pagamentos, finalização e cancelamento. Inclui concorrência em abertura, pagamento, suprimento, sangria, finalização e fechamento, isolamento, permissões, saldo insuficiente e rollback. Não houve teste de carga, execução pelo Insomnia ou validação em produção. Cenários como todos os perfis, datas e múltiplas sessões foram avaliados por leitura.

Execute `node --import tsx --test tests/cash.test.ts` para os unitários. A integração exige CASH_INTEGRATION=1 e a URL local de teste fixada no arquivo, com migrations aplicadas na instância isolada.

Criados neste trabalho

- prisma/migrations/20261222160000_cash_module/migration.sql
- tests/cash.test.ts
- CAIXA.md

Alterados diretamente

- prisma/schema.prisma
- src/app.ts
- src/controllers/cashController.ts e src/controllers/saleController.ts
- src/models/cashModel.ts e src/models/saleModel.ts
- src/services/cashService.ts e src/services/saleService.ts
- src/utils/validators.ts

Prisma regenerou src/generated/prisma e o build atualizou dist. Não foram instaladas dependências.

## Insomnia

Use um ambiente de teste com a porta padrão 3333 ou substitua pela porta local. Defina token, company, register e session nas variáveis do ambiente. Use um administrador da empresa, um nome livre e siga a sequência sem vendas intermediárias. Em cada bloco, cole a URL e selecione o método indicado. Configure os headers mostrados. GET não leva corpo. Para POST escolha JSON. Altere as chaves em uma nova rodada.

### POST /api/cash/registers

```http
POST http://localhost:3333/api/cash/registers
Authorization: Bearer {{ _.token }}
x-company-id: {{ _.company }}
Content-Type: application/json

{
  "name": "Balcão 01"
}
```

201 · Copie cashRegister.id para register.

### GET /api/cash/registers

```http
GET http://localhost:3333/api/cash/registers
Authorization: Bearer {{ _.token }}
x-company-id: {{ _.company }}
Content-Type: application/json
```

200 · cashRegisters contém Balcão 01.

### POST /api/cash/open

```http
POST http://localhost:3333/api/cash/open
Authorization: Bearer {{ _.token }}
x-company-id: {{ _.company }}
Content-Type: application/json

{
  "cashRegisterId": "{{ _.register }}",
  "openingAmount": 100,
  "notes": "Início do turno"
}
```

201 · Copie session.id para session.

Na [homologação concluída da Etapa 11](../docs/FINANCEIRO_CAIXA.md#encerramento), o caixa fechou com R$ 110,00 esperados e contados, sem vendas. O Pix externo de R$ 20,00 ficou fora da gaveta. A tentativa de estornar os R$ 10,00 após o fechamento retornou HTTP 409 e preservou os totais.

A abertura aceita `openingAmount`, usado na homologação, ou `openingBalance`. Envie apenas um deles. Se os dois estiverem presentes, `openingBalance` tem prioridade. A resposta traz o valor em `session.openingAmount`.

Envie a observação de abertura em `notes`. A resposta a apresenta em `session.openingNotes`. Na [homologação reduzida da Etapa 10](../docs/FINANCIAL.md#homologação-manual-reduzida-da-etapa-10), o envio de `openingNotes` na abertura resultou em observação nula. O fechamento registrou a observação corretamente. A sessão fechou com R$ 125,90 esperados e contados após abertura de R$ 100,00, entradas de R$ 45,90 e devolução de R$ 20,00.

### GET /api/cash/current

```http
GET http://localhost:3333/api/cash/current?cashRegisterId={{ _.register }}
Authorization: Bearer {{ _.token }}
x-company-id: {{ _.company }}
Content-Type: application/json
```

200 · session.status OPEN e totals.expectedCash 100.

### POST /api/cash/supplies

```http
POST http://localhost:3333/api/cash/supplies
Authorization: Bearer {{ _.token }}
x-company-id: {{ _.company }}
Content-Type: application/json
Idempotency-Key: troco-01

{
  "cashRegisterId": "{{ _.register }}",
  "amount": 20,
  "description": "Troco"
}
```

201 · movement.type SUPPLY e expectedCash 120.

### POST /api/cash/withdrawals

```http
POST http://localhost:3333/api/cash/withdrawals
Authorization: Bearer {{ _.token }}
x-company-id: {{ _.company }}
Content-Type: application/json
Idempotency-Key: cofre-01

{
  "cashRegisterId": "{{ _.register }}",
  "amount": 15,
  "description": "Depósito no cofre"
}
```

201 · movement.type WITHDRAWAL e expectedCash 105.

### GET /api/cash/movements

```http
GET http://localhost:3333/api/cash/movements?cashSessionId={{ _.session }}&type=SUPPLY&page=1&limit=10
Authorization: Bearer {{ _.token }}
x-company-id: {{ _.company }}
Content-Type: application/json
```

200 · movements com o suprimento e pagination.total 1.

### POST /api/cash/close

```http
POST http://localhost:3333/api/cash/close
Authorization: Bearer {{ _.token }}
x-company-id: {{ _.company }}
Content-Type: application/json

{
  "cashRegisterId": "{{ _.register }}",
  "closingBalance": 104,
  "notes": "Fim do turno"
}
```

200 · session.status CLOSED, expectedClosingAmount 105, closingAmount 104 e difference -1.

### GET /api/cash/sessions

```http
GET http://localhost:3333/api/cash/sessions?status=CLOSED&page=1&limit=10
Authorization: Bearer {{ _.token }}
x-company-id: {{ _.company }}
Content-Type: application/json
```

200 · sessions e pagination. A sessão recém-fechada aparece no histórico.

### GET /api/cash/sessions/:id

```http
GET http://localhost:3333/api/cash/sessions/{{ _.session }}
Authorization: Bearer {{ _.token }}
x-company-id: {{ _.company }}
Content-Type: application/json
```

200 · session com responsáveis, totals, movements e sales. Neste exemplo há dois movimentos e nenhuma venda.

## Inventário de rotas da API por leitura do código

```
GET /
POST /api/auth/register
POST /api/auth/login
POST /api/companies
GET /api/companies
GET /api/companies/:id
PUT /api/companies/:id
PATCH /api/companies/:id/deactivate
PATCH /api/companies/:id/activate
POST /api/categories
GET /api/categories
GET /api/categories/:id
PUT /api/categories/:id
PATCH /api/categories/:id/deactivate
PATCH /api/categories/:id/activate
POST /api/products
GET /api/products
GET /api/products/:id
PUT /api/products/:id
PATCH /api/products/:id/deactivate
PATCH /api/products/:id/activate
POST /api/stock/movements/entry
POST /api/stock/movements/exit
POST /api/stock/movements/adjustment
GET /api/stock/movements
GET /api/stock/movements/:id
GET /api/stock/products/:productId/movements
GET /api/stock/low-stock
POST /api/customers
GET /api/customers
GET /api/customers/:id
PUT /api/customers/:id
PATCH /api/customers/:id/deactivate
PATCH /api/customers/:id/activate
GET /api/customers/:id/purchases
GET /api/customers/:id/sales
POST /api/suppliers
GET /api/suppliers
GET /api/suppliers/:id
PUT /api/suppliers/:id
PATCH /api/suppliers/:id/deactivate
PATCH /api/suppliers/:id/activate
GET /api/suppliers/:id/purchases
POST /api/purchases
GET /api/purchases
GET /api/purchases/:id
PUT /api/purchases/:id
PATCH /api/purchases/:id/confirm
PATCH /api/purchases/:id/receive
PATCH /api/purchases/:id/cancel
GET /api/purchases/:id/items
POST /api/sales
GET /api/sales
GET /api/sales/:id
PUT /api/sales/:id
PATCH /api/sales/:id/finalize
PATCH /api/sales/:id/cancel
POST /api/sales/:id/payments
GET /api/sales/:id/payments
POST /api/cash/registers
GET /api/cash/registers
POST /api/cash/open
GET /api/cash/current
POST /api/cash/withdrawals
POST /api/cash/supplies
POST /api/cash/close
GET /api/cash/sessions
GET /api/cash/sessions/:id
GET /api/cash/movements
```
