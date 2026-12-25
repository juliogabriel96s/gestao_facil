# Financeiro — Fundação e cadastros

A [estrutura Prisma](../api/prisma/schema.prisma) e a [migration 20261223000000_financial_foundation](../api/prisma/migrations/20261223000000_financial_foundation/migration.sql) preparam contas a pagar e receber. A Etapa 1 está concluída no desenvolvimento local. A aplicação em outros ambientes exige avaliação e autorização próprias.

A Etapa 1 não expôs endpoints, não mudou perfis e não alterou o ciclo de compras, vendas ou caixa. Uma compra recebida e uma venda concluída continuam seguindo seus contratos atuais. Nenhuma delas gera títulos. O modelo `Payment` continua representando pagamentos de venda. `FinancialAccount` identifica uma conta e não armazena saldo bancário ou numerário da gaveta.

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
node --import tsx --test tests/financial.test.ts tests/financialMigrations.test.ts tests/cash.test.ts tests/purchase.test.ts tests/financialHttp.test.ts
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

## Etapa 2

Etapa concluída. A homologação combinada aprovou os 12 endpoints de categorias e contas financeiras. Os demais modelos são consultados apenas para proteger referências. Não há exclusão física, lançamento, integração bancária, saldo, transferência ou vínculo com a gaveta.

### Contrato HTTP

| Categorias | Contas | Resultado |
| --- | --- | --- |
| POST /api/financial/categories | POST /api/financial/accounts | 201 com cadastro ativo |
| GET /api/financial/categories | GET /api/financial/accounts | 200 com lista e paginação |
| GET /api/financial/categories/:id | GET /api/financial/accounts/:id | 200 com cadastro |
| PUT /api/financial/categories/:id | PUT /api/financial/accounts/:id | 200 com cadastro atualizado |
| PATCH /api/financial/categories/:id/activate | PATCH /api/financial/accounts/:id/activate | 200 com cadastro ativo |
| PATCH /api/financial/categories/:id/deactivate | PATCH /api/financial/accounts/:id/deactivate | 200 com cadastro inativo |

Toda requisição exige autenticação Bearer em `Authorization` e `x-company-id` de empresa ativa com vínculo ativo. Use `Content-Type: application/json` nos corpos. POST, PUT e PATCH exigem `Idempotency-Key` de 1 a 128 caracteres ASCII, letras, números ou `._:-`. Não envie a empresa no corpo ou nos filtros.

| Perfil | Categorias | Contas |
| --- | --- | --- |
| OWNER, ADMIN | Todas as ações | Todas as ações |
| MANAGER | Todas as ações | Somente GET |
| CASHIER, EMPLOYEE | Sem acesso | Sem acesso |

POST exige name e type. PUT altera somente campos enviados e exige ao menos um. PATCH aceita corpo ausente ou objeto vazio. Campos desconhecidos são recusados. Nome obrigatório de até 120 unidades UTF-16, descrição opcional até 500. Espaços consecutivos viram um e as extremidades são aparadas. Descrição vazia ou null limpa o campo. Tipos seguem a grafia exata do dicionário. Os IDs novos usam UUID v4, gerados antes da reserva. A API também aceita CUID de 25 caracteres gerado pelo schema.

A categoria reserva o nome por empresa e direção mesmo inativa, segundo o índice de expressão descrito acima. Contas admitem homônimas, inclusive do mesmo tipo. Identifique-as pelo ID. Um título impede mudar a direção da categoria e qualquer transação impede mudar o tipo da conta. Desativar preserva vínculos. Fluxos futuros deverão recusar cadastros inativos em novos lançamentos.

GET de coleção aceita page (padrão 1), limit (20, máximo 100), search (trecho literal do nome até 120, sem distinguir caixa conforme a localidade PostgreSQL), type e active (true ou false). Sem active inclui ambas as situações. Ordenação crescente por nome e ID. Contagem e página usam a mesma fotografia do banco. Deslocamento máximo de 2147483647. Exemplo sem correspondências para contas, com categories no lugar de accounts no outro recurso.

```json
{"accounts":[],"pagination":{"page":1,"limit":20,"total":0,"totalPages":0}}
```

Erros retornam error e, na validação, podem incluir details com mensagens. 400 indica dados, filtros, ID, chave ou seleção de empresa ausente ou inválida. 401 indica falha de autenticação. 403 indica perfil insuficiente. 404 cobre empresa inacessível, vínculo inativo ou cadastro ausente no escopo. 409 indica nome de categoria reservado, tipo bloqueado pelo histórico ou chave divergente. Falhas internas retornam 500 genérico.

### Concorrência e reenvios

O serviço usa o contexto autenticado e assertCompanyRole. A operação combina category ou account com create, update, activate ou deactivate. SHA-256 identifica a representação JSON em ordem fixa da operação, ID de destino e campos normalizados. A empresa delimita a reserva. Usuários autorizados da mesma empresa compartilham o escopo. Na criação, descrição omitida equivale a null. Na edição, omitir preserva o valor.

O model usa createMany com skipDuplicates em FinancialRequest. O índice arbitra a disputa sem abortar a transação por chave repetida. A reserva com autoria e a escrita confirmam ou revertem juntas. Em reenvio, os middlewares validam a sessão e o serviço reconfere empresa, vínculo e perfil antes da recuperação. A resposta mantém o status da ação e mostra o estado atual do cadastro, inclusive se alterado desde então. Chave igual com conteúdo diferente na mesma operação retorna 409.

PUT e PATCH travam a linha por empresa e ID com FOR UPDATE antes de consultar referências ou gravar. Escritas com chaves diferentes no mesmo campo seguem a ordem das travas. Não há controle de versão do cliente. A operação de criação de conta com uma chave nova pode criar outra conta igual.

### Guia de homologação no Insomnia

1. Em ambiente descartável autorizado com as nove migrations e dados fictícios, execute `npm run dev` em api/. Use a base local `http://localhost:3333/api` se a porta padrão estiver livre. Faça login via POST /auth/login com o usuário de teste. Configure Bearer no Insomnia localmente. Selecione em GET /companies uma empresa com perfil OWNER e preencha x-company-id. Não exporte segredos. Gere uma chave inédita por intenção de escrita e guarde-a localmente para reenvios.
2. Execute POST /financial/categories com o primeiro corpo e POST /financial/accounts com o segundo. Confira HTTP 201, empresa, tipo, active e IDs distintos. Guarde os IDs retornados.

```json
{"name":"Energia elétrica","description":"Conta mensal","type":"PAYABLE"}
```

```json
{"name":"Conta principal","type":"BANK"}
```

Exemplo de resposta da conta com identificadores fictícios. A categoria usa category. GET individual omite message.

```json
{
  "message": "Operação realizada com sucesso.",
  "account": {
    "id": "827d8ac1-9fc6-408e-9615-c8a10159d5f3",
    "companyId": "empresa-ficticia",
    "name": "Conta principal",
    "description": null,
    "type": "BANK",
    "active": true,
    "createdAt": "2026-12-23T12:00:00.000Z",
    "updatedAt": "2026-12-23T12:00:00.000Z"
  }
}
```

3. Repita os POST com as mesmas chaves e corpos. Confira os mesmos IDs. Mude o nome mantendo a chave e espere 409. Com novas chaves, tente a categoria em maiúsculas e espaços duplicados (409), depois RECEIVABLE (201). Repita a conta (201 com outro ID). Crie também DIGITAL_WALLET, EXTERNAL_CASH e OTHER.
4. Consulte GET /financial/categories?page=1&limit=1&search=energia&type=PAYABLE&active=true e GET /financial/accounts?type=BANK&active=true. Confira totais, página seguinte e busca sem resultados. Teste limit=101 e active=1 (400).
5. Para cada coleção, acrescente /:id com o ID real. Faça GET e PUT com `{"name":"Nome atualizado","description":null}`. Confira 200 e repita o POST original com a chave original. O mesmo ID deve refletir a edição. Tente mudar o tipo sem referências usando um nome livre (200). Em fixtures com título ou transação, espere 409 e confirme o tipo anterior. A suíte automatizada prepara essas referências diretamente em banco isolado.
6. Faça PATCH /:id/deactivate sem corpo. Confira active=false no GET individual e no filtro de inativos. Sem filtro o registro permanece visível. Faça PATCH /:id/activate e confirme active=true. Repita a desativação com a chave antiga e confira que continua ativo.
7. Remova a chave nas escritas e tente nome vazio, descrição numérica, tipo desconhecido ou companyId no corpo (400). Remova Bearer (401), depois apenas a empresa (400). Use empresa sem vínculo (404). Troque para outra empresa autorizada e tente consultar, editar e mudar a situação dos IDs anteriores com chaves novas (404). Verifique a listagem e crie um homônimo nessa empresa.
8. Repita a matriz de ações com ADMIN, MANAGER, CASHIER e EMPLOYEE, inclusive reenvios. Confira 403 para cada ação vedada. Verifique que o caixa físico permaneceu inalterado. Registre somente resultados e pendências sem headers sensíveis.

### Verificação automatizada da Etapa 2

A suíte [financialHttp.test.ts](../api/tests/financialHttp.test.ts) usa `FINANCIAL_INTEGRATION` e a proteção do cluster descrita acima. A rodada complementar acrescentou 11 casos aos 56 individuais anteriores. A execução final usou PostgreSQL real e isolado, nove migrations existentes, autenticação JWT e requisições HTTP reais. O banco de desenvolvimento permaneceu intacto durante a automação.

| Suíte | Casos individuais aprovados |
| --- | ---: |
| Caixa e vendas | 3 |
| Compras e estoque | 10 |
| Fundação financeira | 16 |
| HTTP financeiro | 36 |
| Migrations financeiras | 2 |
| **Total** | **67** |

O executor registrou 70 resultados, incluindo três agrupadores (HTTP financeiro, fundação e compras). Os 67 casos individuais passaram (100%), sem falhas, cancelamentos ou testes ignorados. Reexecuções não entram na contagem. O build, a validação Prisma e a checagem estrita dos testes passaram.

O Windows restringiu a inicialização do PostgreSQL temporário no ambiente protegido. A execução autorizada manteve o isolamento em loopback. Após um erro `EPERM` na limpeza das cópias temporárias das migrations, a suíte passou a aguardar a remoção assíncrona com tentativas limitadas e as mesmas verificações de caminho. As cinco suítes passaram na nova execução, sem mudanças em regras de negócio nessa rodada.

### Homologação combinada

O roteiro de 30 testes numerados combinou verificações no Insomnia e automação. Os testes 8 e 18 tiveram filtros, ordenação, totais e paginação conferidos automaticamente. A automação completou o isolamento nos dois sentidos (26), os 12 acessos do MANAGER (27) e as 24 recusas com HTTP 403 para CASHIER e EMPLOYEE (28). Os códigos HTTP ausentes dos registros manuais foram confirmados em cenários automatizados equivalentes.

- **29 — Idempotência, aprovado no Insomnia.** O reenvio do POST original em `/api/financial/categories` com a mesma chave devolveu o mesmo ID e a mesma empresa. A categoria “Energia elétrica” voltou com o nome atual “Energia elétrica mensal”, descrição atualizada, tipo PAYABLE, situação ativa e timestamps preservados. A listagem confirmou exatamente três categorias na empresa, sem duplicação.
- **30 — Integridade do caixa, aprovado no Insomnia.** A consulta `GET /api/cash/sessions` encontrou uma sessão CLOSED com abertura de R$ 100,00, fechamento esperado de R$ 181,80, contado de R$ 180,00 e diferença de −R$ 1,80. Identificadores, datas, observações e responsáveis pela abertura e pelo fechamento permaneceram preservados. A conferência manual se limitou à sessão consultada. As demais tabelas históricas do desenvolvimento ficaram fora dessa verificação.

### Resultados individuais

A numeração abaixo é interna às suítes. No HTTP financeiro, o caso 1 cobre JWT, empresa e vínculo. Os casos 2 a 5 cobrem filtros e isolamento de categorias e contas, 6 a 11 verificam os três perfis com usuários distintos e 12 verifica a ausência de operações comerciais nas duas empresas. Os casos 35 e 36 cobrem nome reservado após desativação, rollback, histórico, reservas e caixa. OWNER executou os fluxos principais.

| HTTP financeiro | Categorias | Contas |
| --- | --- | --- |
| Criações concorrentes, normalização e conflito da chave | 13 | 24 |
| Tipos, homônimos e concorrência com chaves distintas | 14 | 25 |
| Consulta, filtros e paginação | 15 | 26 |
| Edição, situação, reenvio e ID no fingerprint | 16 | 27 |
| Entradas inválidas e tentativa de trocar empresa | 17 | 28 |
| Tipo sem vínculo e edições concorrentes | 18 | 29 |
| Isolamento das ações entre empresas | 19 | 30 |
| ADMIN | 20 | 31 |
| MANAGER | 21 | 32 |
| EMPLOYEE | 22 | 33 |
| CASHIER | 23 | 34 |

| Caso aprovado | Fundação | Compras e estoque |
| --- | --- | --- |
| 1 | Categoria por empresa e direção, conta ativa | Produto inativo e nova tentativa |
| 2 | Títulos manuais, datas e centavos | Recebimento, valores, autoria e repetição |
| 3 | Grupo e parcelas distintas | Recebimento simultâneo único |
| 4 | Liquidação sem caixa automático | Entrada parcial legada |
| 5 | Positividade de valores e parcelas | Produtos em ordem inversa |
| 6 | Coerência de saldo e situação | Edição e confirmação durante recebimento |
| 7 | Autoria, data, motivo e saldo no cancelamento | Empresas, perfis e produto externo |
| 8 | Normalização e nomes vazios | Falha no segundo incremento e rollback |
| 9 | Isolamento de relações e autoria | Cancelamento concorrente com recebimento |
| 10 | Origem e contraparte | Entrada, saída e ajuste |
| 11 | Parcela, grupo, tipo e origem | — |
| 12 | Unicidade comercial | — |
| 13 | Conta, título e estorno de outra empresa | — |
| 14 | Correspondência integral de estorno | — |
| 15 | Imutabilidade e bloqueio de exclusão | — |
| 16 | Idempotência concorrente | — |

Caixa e vendas passaram em centavos e meios eletrônicos, valores inválidos e fechamento zerado, e integração HTTP em PostgreSQL. Os ensaios de migrations passaram em gf_finance_clean e gf_finance_upgrade, incluindo os objetos SQL da fundação e as proteções de caixa.

Para checar os testes no PowerShell em api/ com o TypeScript do projeto, execute `npx tsc --ignoreConfig --noEmit --types node --strict --module NodeNext --target ES2022 --esModuleInterop --skipLibCheck (Get-ChildItem tests/*.ts).FullName`.
