# Homologação da Etapa 10 no Insomnia

**Etapa 10 concluída em 29/12/2026.** O responsável aprovou [16 de 16 cenários da homologação reduzida](FINANCIAL.md#homologação-manual-reduzida-da-etapa-10). O roteiro completo de 66 passos abaixo permanece disponível para futuras verificações. Ele não foi executado integralmente. Seus valores, meios de pagamento, códigos HTTP e estados esperados não representam as evidências da rodada reduzida.

## Roteiro completo de referência

Execução manual pelo responsável, uma requisição por vez. Registre HTTP e JSON sanitizado de cada passo. Pare na primeira divergência. Não repita criações de rascunho para recuperar IDs. O roteiro deixa vendas e histórico de homologação, sem limpeza. [Contrato e regras](FINANCIAL.md#etapa-10).

## Convenções

- Use como prefixo de cada URL `http://localhost:3333/api`. Use autenticação Bearer do Insomnia com sessão válida de OWNER ou ADMIN da empresa A e header `x-company-id` de A, salvo indicação em contrário. Use `Content-Type: application/json` com corpo. GET não tem corpo nem chave. Cada linha depende das anteriores e usa os IDs já guardados. Substitua os símbolos entre chaves nos caminhos.
- Toda escrita na tabela com código K usa `Idempotency-Key` composto por prefixo exclusivo da rodada, hífen e o código indicado. Reutilize esse valor exato apenas em reenvios. Nas linhas sem K, omita o header. Leituras não alteram estado. Rejeições devem trazer error, eventualmente details, e preservar o estado anterior. A coluna de resposta lista os campos a conferir, não o JSON inteiro.
- Faça a rodada no mesmo dia civil D de Fortaleza, sem outras operações simultâneas. Escolha F igual a D para incluir os três vencimentos mensais em 90 dias. Use datas YYYY-MM-DD. Em mudança de dia, ajuste os intervalos de comparação e registre a diferença.
- A Etapa 9 registrou arroz com estoque 33, óleo com 7 e uma sessão fechada. Não reabra a sessão nem reutilize preços de compra como preço de venda. Confirme estoque S e preço de venda P hoje. Escolha arroz ativo com S ≥ 4 e P ≥ R$ 0,04 ou outro produto ativo nessas condições. O teste consome no máximo quatro unidades. Trabalhe em centavos. E é metade de P arredondada para baixo, R = P − E. Os valores de pagamento comercial são números JSON, os financeiros são textos com duas casas e ponto. Se sale.total de uma unidade sem desconto diferir de P, pare antes de pagar.
- Para cada relatório de 44 a 49, capture também a referência antes da primeira venda. Compare somente variações desta rodada. Use paginação até localizar todos os IDs, inclusive em cadastros. Na Etapa 9 a empresa A tinha R$ 266,68 pendentes a receber no consolidado. O filtro SALE pode partir de outro valor.

## Preparação

| Passo e objetivo | Requisição | HTTP, resposta, estado e dados a guardar |
| --- | --- | --- |
| 01 Estoque | GET /products | 200 products e pagination. Guarde produto Q, S e P. |
| 02 Vendas atuais | GET /sales | 200 sales e pagination. Anote total inicial. |
| 03 Cliente | GET /customers | 200 customers. Guarde ID L ativo em A. |
| 04 Categorias | GET /financial/categories | 200 categories. Guarde C ativa RECEIVABLE e W ativa PAYABLE. |
| 05 Conta | GET /financial/accounts | 200 accounts. Guarde A1 ativa do tipo BANK, por exemplo a conta operacional da etapa anterior. |
| 06 Financeiro | GET /financial/receivables?origin=SALE | 200 receivables e pagination. Anote total e execute as seis leituras de referência de 44 a 49. |
| 07 Sessões | GET /cash/sessions | 200 sessions. Preserve IDs e valores fechados. |
| 08 Operador | GET /cash/current | 200 session se já aberta, pule 09 e 10. Se 404 sem sessão, siga. Se houver ambiguidade, pare até existir uma só sessão do operador. |
| 09 Caixa livre | GET /cash/registers | 200 cashRegisters. Escolha ID X ativo sem sessão aberta. |
| 10 Abrir se necessário | POST /cash/open com `{"cashRegisterId":"X","openingAmount":0}` | 201 session. Só use abertura zero se o fundo contado for zero. Caso contrário informe o valor contado. |
| 11 Referência física | GET /cash/current | 200 session OPEN. Guarde ID H e session.totals, inclusive expectedCash B, totalSales, cashIn, cashOut e vendas por método. |

## Corpos reutilizáveis

Substitua os símbolos pelos valores guardados antes de enviar. Cada criação V gera um rascunho distinto. V0 omite customerId. Para J3 use o corpo J com installmentCount igual a 3. Para JW use W em vez de C. Os códigos não são propriedades JSON.

**V**
```json
{"customerId":"L","items":[{"productId":"Q","quantity":1}]}
```

**J**
```json
{"financial":{"generateReceivable":true,"categoryId":"C","issueDate":"D","firstDueDate":"F","installmentCount":1,"notes":"Homologação 10"}}
```

**M**
```json
{"reason":"Conferência da etapa 10"}
```

**Baixa(Z)** usa Z em formato monetário textual.
```json
{"financialAccountId":"A1","amount":"Z","paymentMethod":"PIX"}
```

## Vendas e verificações

Cada POST /sales bem-sucedido retorna message e sale com id, status DRAFT, itens e total P. Cada finalização bem-sucedida retorna message, sale COMPLETED com cashSessionId H, stockMovementsCount 1 e cashMovementsCount indicado. Uma venda inteiramente a prazo tem payments vazio.

| Passo | Requisição e corpo | K | HTTP e critério |
| --- | --- | --- | --- |
| 12 Tradicional | POST /sales V0 | | 201 guarde T sem cliente. |
| 13 Pagamento | POST /sales/{T}/payments com `{"method":"PIX","amount":P}` | t-pix | 201 payment APPROVED e sale. Guarde payment.id. Sem movimento ainda. |
| 14 Concluir | PATCH /sales/{T}/finalize com `{}` | | 200 um movimento de caixa Pix. Estoque S−1. |
| 15 Ausência de dívida | GET /financial/receivables?saleId={T} | | 200 receivables vazio, pagination.total 0. |
| 16 Prazo único | POST /sales V | | 201 guarde U. |
| 17 Financiar | PATCH /sales/{U}/finalize J | u | 200 zero movimentos de caixa, estoque S−2. |
| 18 Consultar | GET /financial/receivables?saleId={U}&origin=SALE | | 200 guarde ID I. Um RECEIVABLE OPEN de P, settledAmount zero, cliente L, categoria C, saleId U, grupo nulo, parcela 1. |
| 19 Reenvio | PATCH /sales/{U}/finalize J | u | 200 mesma venda. Repita 18 e confira mesmo ID I. |
| 20 Duplicidade | PATCH /sales/{U}/finalize J | u-nova | 409 já concluída. |
| 21 Divergência | PATCH /sales/{U}/finalize J3 | u | 409 chave em conflito. |
| 22 Parcelada | POST /sales V | | 201 guarde G. |
| 23 Financiar | PATCH /sales/{G}/finalize J3 | g | 200 zero movimentos de caixa, estoque S−3. |
| 24 Parcelas | GET /financial/receivables?saleId={G}&status=OPEN | | 200 três receivables, soma P. Guarde primeira parcela I1 e installmentGroupId GG. |
| 25 Grupo | GET /financial/receivables/installments/{GG} | | 200 installmentGroup OPEN, totalAmount P, installments 1 a 3, resíduo na última e vencimentos mensais ancorados em F. |
| 26 Entrada | POST /sales V | | 201 guarde A2. |
| 27 Dinheiro | POST /sales/{A2}/payments com `{"method":"CASH","amount":E}` | entrada | 201 payment APPROVED de E. Guarde ID. |
| 28 Saldo | PATCH /sales/{A2}/finalize J | saldo | 200 um movimento de caixa. |
| 29 Título líquido | GET /financial/receivables?saleId={A2} | | 200 um título OPEN de R sem liquidação. Guarde ID IA. |
| 30 Estoque | GET /products/{Q} | | 200 product.stock S−4. |
| 31 Caixa | GET /cash/current | | 200 session.totals.expectedCash B+E e acréscimo bruto de P+E em totalSales. |
| 32 Negativo | POST /sales V0 | | 201 guarde N, DRAFT sem cliente. |
| 33 Cliente ausente | PATCH /sales/{N}/finalize J | n | 400 cliente obrigatório. |
| 34 Vincular cliente | PUT /sales/{N} com `{"customerId":"L"}` | | 200 sale DRAFT, cliente L, total P. |
| 35 Categoria incompatível | PATCH /sales/{N}/finalize JW | n | 409 categoria inadequada. A chave da rejeição anterior estava livre. |
| 36 Ausência de efeitos | GET /financial/receivables?saleId={N} | | 200 lista vazia. Repita 30 e 31 sem variações. GET /sales/{N} deve dar 200 sale DRAFT sem sessão. |
| 37 Edição manual | PUT /financial/receivables/{I1} com `{"originalAmount":"1.00"}` | editar | 409 título comercial protegido. |
| 38 Cancelamento manual | PATCH /financial/receivables/{I1}/cancel M | manual | 409. |
| 39 Grupo manual | PATCH /financial/receivables/installments/{GG}/cancel M | grupo | 409. Repita 25, todas OPEN. |
| 40 Baixa parcial | POST /financial/receivables/{I}/settlements Baixa(E) | parcial | 201 transaction e receivable PARTIALLY_SETTLED, restante R. Guarde ID da transação. |
| 41 Completar | POST /financial/receivables/{I}/settlements Baixa(R) | integral | 201 receivable SETTLED, restante zero. Guarde transaction.id J2. |
| 42 Estornar | POST /financial/receivables/{I}/transactions/{J2}/reverse M | estorno | 201 transaction REVERSAL e receivable PARTIALLY_SETTLED, liquidado E, restante R. |
| 43 Histórico | GET /financial/receivables/{I}/transactions | | 200 transactions com duas liquidações e um estorno, pagination.total 3. |

## Relatórios e cancelamentos

Em 44–49, compare com as referências do passo 06. Use os mesmos filtros e datas. Os valores são acréscimos sobre as referências.

| Passo | Requisição e corpo | K | HTTP e critério |
| --- | --- | --- | --- |
| 44 Resumo | GET /financial/summary?origin=SALE | | 200 currentPosition.RECEIVABLE com 5 títulos, original 2P+R, liquidado E e pendente P+2R. |
| 45 Projetado | GET /financial/cash-flow/projected?origin=SALE&startDate={D}&endDate={Dmais90} | | 200 series e totals.receivable P+2R. Dmais90 é a data civil 90 dias após D. |
| 46 Realizado | GET /financial/cash-flow/realized?origin=SALE | | 200 totals.grossReceipts P, receiptReversals R e netResult E. |
| 47 Próximos | GET /financial/upcoming-due?origin=SALE&days=90 | | 200 rows, pagination e totals.entryCount +5, receivable P+2R. |
| 48 Categorias | GET /financial/reports/categories?origin=SALE | | 200 rows da categoria C com issued.originalAmount 2P+R e realized.netAmount E. |
| 49 Contas | GET /financial/reports/accounts?origin=SALE | | 200 rows da conta A1 e totals.netResult E. Nenhuma entrada comercial é somada. |
| 50 Bloqueio pelo histórico | PATCH /sales/{U}/cancel M | bloqueio | 409. GET /sales/{U} retorna 200 sale COMPLETED. Repita 30, ainda S−4. |
| 51 Cancelar grupo sem histórico | PATCH /sales/{G}/cancel M | cancelar-g | 200 sale CANCELLED, stockRestored true, stockMovementsCount 1, cashRefundsRegistered 0. |
| 52 Reenvio | PATCH /sales/{G}/cancel M | cancelar-g | 200 sem nova reposição. GET /products/{Q} retorna 200 product.stock S−3. |
| 53 Conferir grupo | GET /financial/receivables/installments/{GG} | | 200 installmentGroup CANCELLED, cancelledCount 3, cancelledAmount P, remainingAmount 0. Verifique originais, motivo, data e autor nas parcelas. |
| 54 Devolver entrada | PATCH /sales/{A2}/cancel com `{"reason":"Devolução da entrada","cashRefundConfirmed":true}` | cancelar-a | Somente após devolver E de fato e com H aberta. 200 sale CANCELLED, cashRefundsRegistered 1, paymentRefundRequired false. |
| 55 Conferir título | GET /financial/receivables/{IA} | | 200 receivable CANCELLED, original R, restante zero, motivo e autoria preservados. |

Se não puder devolver E, não confirme a devolução. Registre o passo 54 como pendente e interrompa a sequência de totais finais.

## Segurança e conferência final

| Passo | Requisição e contexto | K | HTTP e critério |
| --- | --- | --- | --- |
| 56 Autenticação | PATCH /sales/{N}/finalize J sem Bearer | auth | 401. |
| 57 Empresa | PATCH /sales/{N}/finalize J sem x-company-id | empresa | 400. |
| 58 Escrita por perfil | PATCH /sales/{N}/finalize J como MANAGER, CASHIER e EMPLOYEE de A, um por vez | perfil-1, perfil-2, perfil-3 | 403 nos três. N continua DRAFT. Não use OWNER neste teste negativo. |
| 59 Leitura por perfil | GET /financial/receivables?saleId={U} | | OWNER, ADMIN e MANAGER de A recebem 200 com I. CASHIER e EMPLOYEE recebem 403. Registre perfis indisponíveis sem alterar vínculos. |
| 60 Isolamento | GET /financial/receivables?saleId={U} com x-company-id de outra empresa de vínculo ativo e leitura financeira | | 200 lista vazia. |
| 61 Detalhe externo | GET /financial/receivables/{I} nessa outra empresa | | 404. |
| 62 Escrita externa | PATCH /sales/{U}/cancel M como OWNER ou ADMIN da outra empresa | externa | 404. Volte à sessão e empresa originais. |
| 63 Estoque | GET /products/{Q} | | 200 product.stock S−2. |
| 64 Comercial | GET /sales | | 200 sales e pagination, cinco vendas adicionais. T e U COMPLETED somam 2P. G e A2 CANCELLED. N DRAFT. Se necessário consulte GET /sales/{id} de cada uma, 200 sale. |
| 65 Financeiro | GET /financial/summary?origin=SALE | | 200 um título não cancelado adicional, original P, liquidado E, pendente R. Quatro títulos cancelados somam P+R. Repita 45–49. Projeção e próximos agora só acrescentam R, categoria com original ativo P, realizado e contas seguem líquidos em E. |
| 66 Caixa | GET /cash/sessions/{H} | | 200 session.totals.expectedCash B, cashIn +E, cashOut +E, totalSales bruto +P+E. Em salesByPaymentMethod confira Pix +P e dinheiro +E. A sessão histórica fechada do passo 07 deve permanecer igual. |

Guarde as evidências sanitizadas para aprovação. Nenhum fechamento automático está previsto. Se H foi aberta para a rodada, siga o procedimento normal de contagem e fechamento do [caixa](../api/CAIXA.md) quando o operador encerrar a sessão.
