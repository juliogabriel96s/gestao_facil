# Financeiro — Etapa 1

A [estrutura Prisma](../api/prisma/schema.prisma) e a [migration 20261223000000_financial_foundation](../api/prisma/migrations/20261223000000_financial_foundation/migration.sql) preparam contas a pagar e receber. A Etapa 1 está concluída no desenvolvimento local. A aplicação em outros ambientes exige avaliação e autorização próprias.

Esta entrega não expõe endpoints, não muda perfis e não altera o ciclo de compras, vendas ou caixa. Uma compra recebida e uma venda concluída continuam seguindo seus contratos atuais. Nenhuma delas gera títulos. O modelo `Payment` continua representando pagamentos de venda. `FinancialAccount` identifica uma conta e não armazena saldo bancário ou numerário da gaveta.

## Relações e isolamento

```mermaid
erDiagram
    Company ||--o{ FinancialCategory : classifica
    Company ||--o{ FinancialAccount : possui
    Company ||--o{ FinancialEntry : registra
    Company ||--o{ FinancialInstallmentGroup : agrupa
    Company ||--o{ FinancialTransaction : registra
    Company ||--o{ FinancialRequest : delimita
    Membership ||--o{ FinancialEntry : cria
    Membership o|--o{ FinancialEntry : cancela
    Membership ||--o{ FinancialInstallmentGroup : cria
    Membership ||--o{ FinancialTransaction : executa
    Membership o|--o{ FinancialRequest : solicita
    FinancialCategory ||--o{ FinancialEntry : classifica
    Supplier o|--o{ FinancialEntry : credor
    Customer o|--o{ FinancialEntry : devedor
    Purchase o|--o{ FinancialEntry : origina
    Sale o|--o{ FinancialEntry : origina
    FinancialInstallmentGroup o|--o{ FinancialEntry : contem
    FinancialEntry ||--o{ FinancialTransaction : possui
    FinancialAccount ||--o{ FinancialTransaction : identifica
    FinancialTransaction o|--o| FinancialTransaction : estorna
```

Cada tabela financeira contém `companyId` obrigatório e referência a Company. As chaves compostas incorporam a empresa em todas as associações de domínio. Os campos de autoria guardam o ID do usuário e referenciam o par já único `Membership(userId, companyId)`. Um vínculo inativado preserva a autoria. A existência do vínculo não concede permissão. A API futura deverá conferir usuário, empresa, vínculo ativos e perfil para cada ação, inclusive em consultas e reenvios.

As 20 chaves estrangeiras financeiras usam `RESTRICT` em exclusões e atualizações das chaves referenciadas. Por exemplo, uma venda vinculada a um título não poderá trocar de cliente sem resolver a associação. Não há exclusão em cascata de histórico financeiro. Para preservar autoria, prefira inativar o vínculo em vez de excluí-lo.

## Dicionário de dados

Todos os modelos têm `id` String com CUID gerado pelo Prisma, `companyId` String e `createdAt` com valor padrão do banco. Categorias, contas, grupos e títulos também têm `updatedAt` mantido por Prisma. IDs são strings, textos são TEXT salvo limites explícitos e `?` indica nulabilidade.

| Modelo | Campos específicos e significado |
| --- | --- |
| FinancialCategory | `name`, `description?`, `type` (FinancialEntryType) e `active` booleano inicialmente verdadeiro. Classificação independente das categorias de produtos. |
| FinancialAccount | `name`, `description?`, `type` (FinancialAccountType) e `active` booleano inicialmente verdadeiro. Identifica a origem ou o destino da liquidação. |
| FinancialInstallmentGroup | `type`, `origin` (padrão MANUAL), `description`, `totalAmount`, `installmentCount` inteiro positivo, `issueDate`, `firstDueDate` e `createdById`. Uma obrigação pode ter vários títulos. |
| FinancialEntry | `type`, `origin` (MANUAL), `status` (OPEN), `description`, `notes?`, `originalAmount`, `settledAmount` (zero), `issueDate`, `dueDate`, `categoryId`, `customerId?`, `supplierId?`, `purchaseId?`, `saleId?`, `installmentGroupId?`, `installmentNumber` inteiro positivo (1), `createdById`, `cancelledById?`, `cancelledAt?`, `cancelReason?`. Cada título tem vencimento e saldo próprios. |
| FinancialTransaction | `financialEntryId`, `type` (FinancialTransactionType), `amount`, `paymentMethod`, `financialAccountId`, `transactionDate` efetiva, `notes?`, `userId`, `reversalOfId?`, `reversalOfType?` e `reason?` de estorno. Conta obrigatória nesta etapa sem integração com a gaveta. |
| FinancialRequest | `operation` (até 80 caracteres), `requestId` e `requestFingerprint` (até 128 cada), `resourceId` e `userId?`. A operação identifica o tipo de resultado. A referência é lógica, sem FK polimórfica. |

| Enum | Valores |
| --- | --- |
| FinancialEntryType | PAYABLE (obrigação), RECEIVABLE (direito) |
| FinancialEntryOrigin | MANUAL, PURCHASE, SALE |
| FinancialEntryStatus | OPEN, PARTIALLY_SETTLED, SETTLED, CANCELLED |
| FinancialAccountType | BANK, DIGITAL_WALLET, EXTERNAL_CASH (fora da gaveta), OTHER |
| FinancialTransactionType | SETTLEMENT (baixa), REVERSAL (estorno integral) |
| PaymentMethod, reutilizado | CASH, PIX, CREDIT_CARD, DEBIT_CARD, TRANSFER, OTHER |

### Valores e datas

`originalAmount`, `settledAmount`, `totalAmount` e `amount` usam Prisma.Decimal e NUMERIC(12,2), como os valores de compra e venda. O banco rejeita valores originais, totais ou transações não positivos e NaN. Os serviços deverão validar a escala antes da gravação, pois o PostgreSQL pode arredondar frações excedentes. Nunca acumular saldos com ponto flutuante.

O saldo é derivado de original menos liquidado. Em cancelamentos, o valor exigível é zero. A linha preserva o valor original. O banco confere a coerência da linha, mas não soma transações para atualizar o título.

| Status | Condição de saldo |
| --- | --- |
| OPEN | Liquidado igual a zero |
| PARTIALLY_SETTLED | Liquidado maior que zero e menor que o original |
| SETTLED | Liquidado igual ao original |
| CANCELLED | Liquidado igual a zero, com data, autor e motivo não vazio. Os demais estados proíbem esses três campos. |

Emissão, vencimento e primeiro vencimento usam DATE. A API futura deverá preservar o dia civil ao converter datas Prisma e evitar deslocamentos de dia por fuso. Criação, alteração, cancelamento e operação efetiva usam TIMESTAMPTZ(3). A referência comercial inicial proposta é America/Fortaleza. Não houve alteração global de fuso. O atraso será calculado comparando o vencimento com o dia local da empresa, para títulos exigíveis com saldo positivo. Não há status OVERDUE nem cálculo implementado.

## Integridade e índices

A migration contém 13 CHECKs, além das chaves e dos índices. Os detalhes SQL que o Prisma não representa devem ser conferidos no catálogo ao revisar futuras migrations.

- **Categorias.** O índice único por empresa, direção e expressão normalizada reduz sequências de espaços a um espaço, remove espaços das pontas e converte para minúsculas. A tradução explícita de letras acentuadas portuguesas cobre a localidade C. Acentos continuam significativos. Não há normalização Unicode geral. O nome original é preservado. Categorias inativas continuam reservando o nome. Nomes de contas e categorias não podem ficar em branco.
- **Títulos.** A categoria deve coincidir em empresa e direção. PAYABLE não aceita cliente e RECEIVABLE não aceita fornecedor. MANUAL proíbe compra e venda. PURCHASE exige PAYABLE, compra e fornecedor correspondentes. SALE exige RECEIVABLE, venda e cliente correspondentes. Essas exigências evitam que um campo nulo dispense a FK composta.
- **Parcelas.** A FK do grupo inclui empresa, direção e origem. O número é único dentro do grupo. Um título avulso ocupa a posição 1 obrigatoriamente. Os índices únicos por empresa, compra ou venda e número impedem duplicar a mesma posição mesmo entre grupos ou sem grupo. O campo de origem comercial ausente fica nulo e não bloqueia títulos manuais independentes. A coerência de posições diferentes de uma origem ainda depende do serviço.
- **Estornos.** Uma baixa não tem referência nem motivo de estorno. Um estorno exige motivo, ID diferente do próprio e discriminador `reversalOfType = SETTLEMENT`. A FK usa empresa, título, ID, tipo, valor, meio e conta para rejeitar estorno parcial, de outro título ou de outro estorno. A unicidade do ID original permite muitos valores nulos e apenas um estorno por baixa. A navegação Prisma `reversals` é uma lista de no máximo um registro. O índice único simples evita criar outra chave larga apenas para modelar o inverso como singular.
- **Histórico.** O gatilho simples `FinancialTransaction_immutable` rejeita UPDATE e DELETE de movimentos, inclusive por SQL direto. Não calcula saldos. Correções devem adicionar eventos. A conta operacional do banco não deve poder truncar tabelas ou alterar a estrutura.
- **Cadastros existentes.** Customer e Supplier recebem índices únicos em empresa e ID para validar a contraparte. Purchase inclui também supplierId e Sale inclui customerId para conferir o documento e a contraparte em conjunto. O ID global existente garante que esses quatro índices não proíbam combinações anteriormente válidas. Company e Membership ganham somente relações inversas no Prisma. Nenhuma coluna comercial foi alterada.
- **Consultas.** Em títulos, os compostos iniciados por empresa cobrem direção, situação e vencimento, situação e vencimento sem direção, vencimento isolado, categoria, cliente, fornecedor e origem. Não há índice separado para empresa e direção, já atendidas pelo prefixo. Os índices únicos das parcelas cobrem buscas por documento ou grupo. Transações têm índices por empresa e data efetiva, com variantes por título ou conta. As demais unicidades compostas são alvos de FKs. O custo de escrita e armazenamento deve ser medido com volume real.

## Idempotência e limites dos serviços futuros

A unicidade de `(companyId, operation, requestId)` permite repetir a chave em outra empresa ou operação. O banco exige os campos textuais não vazios. Não existe middleware financeiro.

1. Depois de autorizar a ação, normalizar os dados relevantes, inclusive decimais, datas e identificadores, e derivar um fingerprint estável. Não guardar credenciais ou o corpo bruto.
2. Reservar a chave e um ID pré-gerado para o resultado na mesma transação do efeito. Se houver falha, reverter ambos. Na disputa concorrente o índice admite um vencedor. Após conflito, consultar a reserva confirmada fora da transação abortada.
3. Conferir novamente autorização e empresa do recurso. Para fingerprint igual, recuperar o resultado pela operação e pelo ID. Para conteúdo diferente, recusar com conflito. A referência não conserva uma fotografia da resposta original.

Os serviços ainda devem conferir atividade, permissões, elegibilidade e estado da origem, associação de todas as parcelas ao mesmo documento, sequência, datas, contagem e soma exata. Devem travar o título, conferir saldo, somar baixas menos estornos, persistir projeção e evento atomicamente, impedir baixa após cancelamento e auditar mudanças. Os CHECKs não garantem transições entre estados nem o saldo agregado. O banco não confirma liquidação bancária, não gera parcelas, não registra dinheiro no caixa e não automatiza vendas a prazo.

## Validação e implantação

Execute em `api/`. Use somente um PostgreSQL descartável em loopback, porta 56743, com diretório final `gf-receive-financial-` seguido de letras, números ou hífens. Confira no servidor endereço, porta, banco, schema public e diretório real antes de cada preparação. Não use a configuração persistente. A URL de teste precisa cumprir o [guia de integração](../README.md#integração-segura-com-postgresql) e a proteção exata da suíte de caixa.

- No banco temporário `postgres`, confira o status e aplique as migrations existentes com `npx prisma migrate deploy`. Prepare também dois bancos descartáveis vazios no mesmo cluster, `gf_finance_clean` e `gf_finance_upgrade`. A suíte recusa tabelas existentes nesses dois destinos. Para repetir o ensaio, use um cluster novo.
- Ative no processo de teste `FINANCIAL_INTEGRATION=1`, `FINANCIAL_MIGRATIONS=1`, `PURCHASE_INTEGRATION=1` e `CASH_INTEGRATION=1`. Sem as flags, os respectivos testes de integração são pulados.

```sh
npx prisma validate
npx prisma generate
npm run build
node --import tsx --test tests/financial.test.ts tests/financialMigrations.test.ts tests/cash.test.ts tests/purchase.test.ts
```

[financial.test.ts](../api/tests/financial.test.ts) testa cadastros, títulos, parcelas, liquidação, estorno, escopo, idempotência concorrente e rejeições no banco. [financialMigrations.test.ts](../api/tests/financialMigrations.test.ts) aplica nove migrations do zero e, separadamente, oito migrations, dados fictícios e a nona. Verifica histórico, preservação, ausência de lançamentos retroativos, CHECKs, FKs restritivas, índice de normalização, gatilho e proteções de caixa.

Na validação da Etapa 1 em PostgreSQL 18, o executor registrou 33 aprovações, incluindo dois agrupadores, sem falhas nem testes pulados. O status ficou atualizado e o diff estrutural ficou vazio nos dois caminhos. A conferência incremental adicional comparou sete tabelas com dados fictícios antes e depois. Esses resultados não validam serviços ou endpoints financeiros.

## Etapa 1.1 — Desenvolvimento local

O backup integral anterior à aplicação foi armazenado fora do repositório com acesso restrito. A restauração em um PostgreSQL isolado reproduziu o conteúdo das 16 tabelas comerciais e os totais verificados. Apenas a migration financeira estava pendente. O deploy local aplicou somente essa versão.

- O histórico ficou com nove migrations concluídas e nenhuma pendência. A comparação Prisma com o PostgreSQL não indicou diferenças. O catálogo confirmou seis tabelas, cinco enums, 13 CHECKs, 20 chaves estrangeiras restritivas, 25 índices adicionais além das chaves primárias (15 únicos) e o gatilho de imutabilidade ativo. O índice parcial e a restrição de valor positivo do caixa foram preservados.
- O conteúdo das 16 tabelas comerciais coincidiu antes e depois, incluindo estoques, compras, vendas, pagamentos, sessões e movimentos. As seis tabelas financeiras ficaram vazias. Nenhum teste de escrita foi executado no desenvolvimento.
- A validação Prisma, a geração padrão do cliente no diretório do projeto e o build passaram antes e depois do deploy. A pendência de bloqueio da biblioteca no Windows foi resolvida sem encerrar processos do projeto.
- As quatro suítes foram repetidas em outro cluster descartável. O executor registrou 33 aprovações, incluindo dois agrupadores, zero falhas e zero testes pulados.

Para outros ambientes persistentes, verificar histórico e divergências, reservar janela para os índices, validar backup e obter autorização específica. Conferir a estrutura SQL e os dados após o deploy.

**Próxima etapa proposta.** Categorias e contas financeiras, após aprovação. Autorização, validação e contrato HTTP ainda precisam ser definidos.
