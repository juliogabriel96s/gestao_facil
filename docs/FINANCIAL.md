# Financeiro — Fundação, cadastros e títulos a pagar e a receber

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

Cada tabela financeira contém `companyId` obrigatório e referência a Company. As chaves compostas incorporam a empresa em todas as associações de domínio. Os campos de autoria guardam o ID do usuário e referenciam o par já único `Membership(userId, companyId)`. Um vínculo inativado preserva a autoria. A existência do vínculo não concede permissão. A API financeira confere usuário, empresa, vínculo ativos e perfil para cada ação, inclusive em consultas e reenvios.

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

Emissão, vencimento e primeiro vencimento usam DATE. A API de contas a pagar preserva o dia civil e calcula o atraso em America/Fortaleza, sem alterar o fuso global. Criação, alteração, cancelamento e operação efetiva usam TIMESTAMPTZ(3).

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
node --import tsx --test --test-concurrency=1 tests/financial.test.ts tests/financialMigrations.test.ts tests/cash.test.ts tests/purchase.test.ts tests/financialHttp.test.ts
```

[financial.test.ts](../api/tests/financial.test.ts) testa cadastros, títulos, parcelas, liquidação, estorno, escopo, idempotência concorrente e rejeições no banco. [financialMigrations.test.ts](../api/tests/financialMigrations.test.ts) aplica dez migrations do zero e, separadamente, oito migrations, dados fictícios, a nona, dados legados de caixa e financeiro e a décima. Verifica histórico, preservação, ausência de lançamentos retroativos, CHECKs, FKs restritivas, índice de normalização, gatilho e proteções de caixa.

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

## Etapa 3

**Contas a pagar manuais — implementada e homologada.** Os endpoints abaixo não criam pagamentos, baixas, estornos, parcelas ou movimentos de caixa. A geração opcional no recebimento pertence à [Etapa 9](#etapa-9).

### Contrato de contas a pagar

| Método | Caminho | Sucesso |
| --- | --- | --- |
| POST | `/api/financial/payables` | 201, mensagem e `payable` |
| GET | `/api/financial/payables` | 200, `payables` e `pagination` |
| GET | `/api/financial/payables/:id` | 200, `payable` |
| PUT | `/api/financial/payables/:id` | 200, mensagem e `payable` atualizado |
| PATCH | `/api/financial/payables/:id/cancel` | 200, mensagem e `payable` cancelado |

Todas as rotas exigem usuário autenticado, empresa e vínculo ativos. OWNER e ADMIN podem executar as cinco ações. MANAGER pode usar os dois GET. CASHIER e EMPLOYEE não têm acesso. O perfil de edição de categorias da Etapa 2 continua independente. O servidor determina a empresa pelo contexto autorizado e o responsável pelo usuário da sessão.

| Campo | POST | Regra |
| --- | --- | --- |
| `description` | obrigatório | Texto de 1 a 255 unidades UTF-16 |
| `originalAmount` | obrigatório | String decimal de 0.01 a 9999999999.99, até dez dígitos inteiros, ponto opcional com uma ou duas casas |
| `issueDate` | obrigatório | Data civil de emissão |
| `dueDate` | obrigatório | Data civil igual ou posterior à emissão, inclusive no passado |
| `categoryId` | obrigatório | Categoria PAYABLE ativa da mesma empresa |
| `supplierId` | opcional | Fornecedor ativo da mesma empresa ou null |
| `notes` | opcional | Texto de 1 a 2000 unidades UTF-16 ou null |

Textos perdem espaços das pontas. Datas reais seguem YYYY-MM-DD, anos 0001 a 9999. A API rejeita números JSON, sinais, vírgulas, expoentes e casas excedentes para dinheiro. Usa Prisma.Decimal e devolve duas casas. Os IDs seguem o formato UUID ou CUID aceito pelos cadastros. Campos desconhecidos, inclusive `companyId`, são recusados nas escritas e nos filtros.

A criação fixa PAYABLE, MANUAL, OPEN, valor liquidado zero, parcela 1 e autoria. Não há cliente, venda, compra ou grupo de parcelas. Não se exige conta financeira. A consulta inclui PAYABLE da empresa, inclusive cancelados e origens históricas de compra. Exibe a categoria e o fornecedor mesmo inativos, limitando os dados relacionados a ID, nome, situação e tipo da categoria. A autoria é identificada por ID.

PUT aceita um ou mais campos da tabela. A omissão preserva o valor. Use null para remover fornecedor ou observações. O serviço valida as datas combinadas e exige atividade apenas ao criar ou trocar um vínculo. PUT e cancelamento exigem título avulso MANUAL, OPEN, sem vínculo comercial, com liquidação zero e sem qualquer transação, mesmo revertida. O cancelamento aceita apenas `reason`, texto de 1 a 500 unidades UTF-16. Grava CANCELLED, motivo, data e responsável. Preserva os demais dados históricos, incluindo os valores e a criação. Não há exclusão nem reativação.

### Listagem e vencimento

- `status` aceita OPEN, PARTIALLY_SETTLED, SETTLED ou CANCELLED. `origin` aceita MANUAL ou PURCHASE.
- `categoryId` e `supplierId` filtram as relações dentro da empresa. Um ID externo válido não encontra títulos. `search` busca trecho literal da descrição, até 255 unidades UTF-16, sem distinguir caixa conforme a localidade do PostgreSQL.
- `issueDateFrom`, `issueDateTo`, `dueDateFrom` e `dueDateTo` são limites inclusivos. Intervalos invertidos são inválidos.
- `overdue` aceita true ou false. O serviço calcula uma vez o dia de referência em America/Fortaleza. Somente OPEN ou PARTIALLY_SETTLED com saldo positivo e vencimento anterior a esse dia estão em atraso. Vencer hoje não caracteriza atraso. Não há status OVERDUE.
- `remainingAmount` é original menos liquidado em aberto ou parcialmente liquidado. Para CANCELLED e SETTLED é zero. Os CHECKs do banco garantem saldo positivo nos dois estados pendentes.
- O banco combina os filtros antes de paginar e ordena por vencimento e ID crescentes. Página e contagem compartilham uma transação RepeatableRead. `page` começa em 1, `limit` padrão 20, máximo 100, deslocamento máximo 2147483647. Páginas em requisições diferentes podem refletir novas alterações.

```json
{"payables":[],"pagination":{"page":1,"limit":20,"total":0,"totalPages":0}}
```

### Concorrência, reenvios e erros

POST, PUT e PATCH exigem `Idempotency-Key` no formato da Etapa 2. As operações são `payable.create`, `payable.update` e `payable.cancel`. A reserva é única por empresa, operação e chave. A impressão SHA-256 usa operação, ID quando aplicável e campos em ordem fixa, com datas e valores normalizados. Na criação, omitir os opcionais equivale a null.

A reserva e a escrita compartilham uma transação. Uma falha reverte ambas. O serviço identifica reenvios antes de testar o estado do título, revalida o acesso e devolve a situação atual com o código da ação original. Outra chave no POST pode criar outra obrigação. Cancelar novamente com outra chave gera conflito.

Edição e cancelamento travam o título com FOR UPDATE antes de conferir estado e histórico. Para novos vínculos, o serviço usa FOR SHARE primeiro na categoria e depois no fornecedor. Isso impede a troca de tipo ou desativação entre conferência e gravação. Escritas concorrentes seguem a ordem das travas, sem versão de cliente. Uma edição pode confirmar antes do cancelamento. Se o cancelamento vencer, a edição falha. Futuras baixas deverão coordenar a trava do mesmo título.

| HTTP | Situação |
| --- | --- |
| 400 | Dados, campos, datas, parâmetros, ID ou chave inválidos, empresa não selecionada |
| 401 | Autenticação ausente ou inválida |
| 403 | Perfil insuficiente |
| 404 | Empresa ou vínculo inacessível, título ausente, de outra empresa ou RECEIVABLE, categoria ou fornecedor ausente ou externo na escrita |
| 409 | Categoria incompatível ou inativa, fornecedor inativo, estado ou histórico impeditivo, chave reutilizada com dados divergentes |
| 500 | Falha interna com mensagem genérica |

### Validação automatizada da Etapa 3

[payableCases.ts](../api/tests/payableCases.ts) é executado pela suíte HTTP após as proteções do cluster e o login. Use os comandos da seção [Validação e implantação](#validação-e-implantação). As cinco suítes passaram em PostgreSQL 18 isolado, com as nove migrations existentes, JWT real e HTTP em loopback. O diff Prisma ficou vazio. O build, a validação Prisma e a checagem estrita dos testes passaram.

| Suíte | Casos aprovados |
| --- | ---: |
| HTTP financeiro da Etapa 2 | 36 |
| HTTP financeiro da Etapa 3 | 28 |
| Fundação financeira | 16 |
| Compras e estoque | 10 |
| Caixa e vendas | 3 |
| Migrations | 2 |
| **Total individual** | **95** |

O executor registrou 98 resultados com três agrupadores, zero falhas, ignorados ou cancelados. A cobertura inclui mudança de dia, cinco perfis, isolamento, rollback, reenvios e disputas entre edição, cancelamento e desativação dos vínculos. Estados históricos sem endpoints foram preparados diretamente no banco temporário. As comparações comerciais se limitam às empresas fictícias. Não houve auditoria de produção ou teste de carga.

### Homologação manual da Etapa 3

O responsável pelo projeto aprovou **8 de 8 testes** pela análise dos corpos JSON retornados no Insomnia. Os códigos HTTP não foram registrados manualmente. A evidência desses códigos vem dos casos automatizados equivalentes da execução anterior. Os códigos no roteiro abaixo são os resultados esperados.

| Teste | Evidência observada | Resultado |
| --- | --- | --- |
| 1. Cadastro | “Energia da loja”, PAYABLE, MANUAL, OPEN, R$ 450,75 e vínculos esperados | Aprovado |
| 2. Listagem e consulta | A página e a consulta individual identificaram o mesmo título | Aprovado |
| 3. Edição parcial | Valor e saldo pendente passaram a R$ 460,25. O envio de null removeu as observações | Aprovado |
| 4. Vencimento | O indicador de atraso refletiu as datas editadas e o filtro de vencidos encontrou o título | Aprovado |
| 5. Reenvio | A mesma chave retornou o estado atualizado e o mesmo ID, sem duplicar o título na lista | Aprovado |
| 6. Cancelamento | CANCELLED, valor preservado em R$ 460,25, liquidado e saldo pendente em R$ 0,00. Data, responsável e motivo registrados | Aprovado |
| 7. Edição após cancelamento | A API recusou a edição e preservou campos e timestamps | Aprovado |
| 8. Caixa | A única sessão consultada manteve os mesmos dados antes e depois dos testes | Aprovado |

O título `27a64ca6-b40f-4e91-b036-d81d41366f99` foi cancelado pelo motivo “Despesa cadastrada incorretamente”. A tentativa posterior de edição retornou “O estado, a origem ou o histórico do título impede esta operação.”

A sessão `cmxz1hxpm00031lcwe80cigmt` do Caixa 01 permaneceu CLOSED, com abertura de R$ 100,00, fechamento de R$ 180,00, valor esperado de R$ 181,80 e diferença de −R$ 1,80. Identificadores, datas, observações e responsáveis permaneceram inalterados. A verificação manual se limitou a essa sessão, sem auditoria completa das movimentações ou dos registros comerciais. Não houve teste de carga nem validação em produção.

### Insomnia — roteiro reduzido da Etapa 3

Use ambiente de homologação autorizado, empresa de teste, perfil OWNER ou ADMIN e categoria PAYABLE ativa. Configure `base` como `http://localhost:3333/api`. Preencha as variáveis abaixo localmente. Use uma chave nova por intenção de escrita e guarde a original para o passo 5. Omita a chave nos GET. Antes do primeiro POST, registre a resposta de `GET {{base}}/cash/sessions` para comparação.

```http
Authorization: Bearer {{jwt}}
x-company-id: {{empresa}}
Content-Type: application/json
Idempotency-Key: {{chave}}
```

1. **Cadastrar.** Envie `POST {{base}}/financial/payables` com o corpo abaixo. Espere 201, guarde o ID em `titulo` e confira a empresa. Para testar um vínculo, acrescente `"supplierId": "{{fornecedor}}"` com fornecedor ativo.

```json
{
  "description": "Energia da loja",
  "notes": "Consumo de dezembro",
  "originalAmount": "450.75",
  "issueDate": "2026-12-20",
  "dueDate": "2027-01-10",
  "categoryId": "{{categoria}}"
}
```

Trecho esperado da resposta de criação, sem os identificadores e demais campos variáveis.

```json
{
  "message": "Operação realizada com sucesso.",
  "payable": {
    "type": "PAYABLE",
    "origin": "MANUAL",
    "status": "OPEN",
    "originalAmount": "450.75",
    "settledAmount": "0.00",
    "remainingAmount": "450.75",
    "issueDate": "2026-12-20",
    "dueDate": "2027-01-10"
  }
}
```

2. **Listar e consultar.** Faça `GET {{base}}/financial/payables?search=Energia&page=1&limit=20` e `GET {{base}}/financial/payables/{{titulo}}`. Espere 200, confira o ID, a categoria, as datas e a paginação. Anote o total.
3. **Editar.** Faça `PUT {{base}}/financial/payables/{{titulo}}` com nova chave e `{"originalAmount":"460.25","notes":null}`. Espere 200, mesmo ID, observações removidas e saldo de 460.25.
4. **Conferir atraso.** Com outra chave, use o mesmo PUT com `{"issueDate":"2020-01-01","dueDate":"2020-01-02"}`. Confira 200 e `overdue: true`. Verifique o título em `GET {{base}}/financial/payables?overdue=true&search=Energia`.
5. **Reenviar.** Repita exatamente o POST e a chave do passo 1. Espere 201, mesmo ID, valor de 460.25 e datas editadas. Repita a listagem do passo 2 e confira que o total não aumentou.
6. **Cancelar.** Envie `PATCH {{base}}/financial/payables/{{titulo}}/cancel` com nova chave e `{"reason":"Despesa cadastrada incorretamente"}`. Espere 200, CANCELLED, saldo 0.00, atraso falso, valor original 460.25, responsável, motivo e data de cancelamento.
7. **Bloquear edição.** Repita o PUT do passo 3 com chave inédita. Espere 409. O GET individual deve continuar retornando 200 e o registro cancelado.
8. **Conferir caixa.** Repita `GET {{base}}/cash/sessions` e compare sessões, situação e valores com a referência inicial, sem outras operações simultâneas. Não deve haver efeito dessas escritas no caixa.

## Etapa 4

**Contas a receber implementadas, testadas e homologadas.** O módulo passou a oferecer 22 endpoints financeiros, cinco deles para recebíveis manuais.

### Contrato de contas a receber

| Método | Caminho | Sucesso |
| --- | --- | --- |
| POST | `/api/financial/receivables` | 201, `message` e `receivable` |
| GET | `/api/financial/receivables` | 200, `receivables` e `pagination` |
| GET | `/api/financial/receivables/:id` | 200, `receivable` |
| PUT | `/api/financial/receivables/:id` | 200, `message` e `receivable` atualizado |
| PATCH | `/api/financial/receivables/:id/cancel` | 200, `message` e `receivable` cancelado |

Todas as ações exigem usuário autenticado e ativo, empresa ativa e vínculo ativo. OWNER e ADMIN podem executar as cinco operações. MANAGER pode executar apenas os GET. CASHIER e EMPLOYEE não têm acesso. As consultas e escritas usam a empresa do contexto e a direção RECEIVABLE definida pela rota.

O POST exige `description`, `originalAmount`, `issueDate`, `dueDate` e `categoryId`. Aceita `customerId` e `notes` opcionais. O servidor define a autoria e cria um FinancialEntry MANUAL, OPEN, de parcela 1, com liquidado zero e sem fornecedor, compra, venda, grupo ou cancelamento. Campos desconhecidos e protegidos são recusados. Não envie `companyId` nem `supplierId` no corpo ou nos filtros.

- **Texto.** Espaços das pontas são removidos. Descrição, observações e motivo têm limites de 255, 2000 e 500 unidades UTF-16, respectivamente. Texto informado deve ser não vazio.
- **Valor.** String decimal positiva, de 0.01 a 9999999999.99, com até dez dígitos inteiros e até duas casas separadas por ponto. Números JSON, vírgula, expoente, valores não finitos e precisão excedente são inválidos. Prisma.Decimal mantém a precisão e a resposta usa duas casas.
- **Datas.** Datas civis reais YYYY-MM-DD, inclusive anos bissextos, sem deslocamento de fuso. O vencimento pode ter passado e deve ser igual ou posterior à emissão. O serviço calcula uma referência por consulta em America/Fortaleza.
- **Vínculos.** A categoria deve ser RECEIVABLE ativa. Cliente opcional deve estar ativo. Ambos pertencem à empresa. A resposta inclui os campos do título, IDs de autoria, timestamps, categoria resumida e `customer` com id, name e active ou null. Vínculos históricos inativos podem permanecer quando não mudam.
- **Saldo.** Em OPEN e PARTIALLY_SETTLED, `remainingAmount` é original menos liquidado. Em SETTLED e CANCELLED é 0.00. Apenas saldo pendente positivo com vencimento anterior a hoje indica `overdue: true`. Os dois campos são calculados na consulta.
- **Alterações.** PUT exige pelo menos um dos campos do cadastro, valida as datas finais e permite null para remover cliente ou observações. PATCH aceita somente `reason`. Ambas as ações exigem título MANUAL, OPEN, liquidado zero, sem transações, compra, venda ou grupo de parcelas. O cancelamento registra autor, data e motivo, preservando valor e histórico. Não há exclusão nem reativação.

GET de coleção aceita `status` (OPEN, PARTIALLY_SETTLED, SETTLED ou CANCELLED), `origin` (MANUAL ou SALE), `categoryId`, `customerId`, `overdue` (true ou false), `search` (trecho literal da descrição até 255 unidades UTF-16), `issueDateFrom`, `issueDateTo`, `dueDateFrom`, `dueDateTo`, `page` e `limit`. Intervalos inclusivos não admitem inversão. A consulta aplica os filtros no banco antes da paginação e ordena por vencimento e ID crescentes. Página e contagem usam RepeatableRead. Exemplo sem resultados com os padrões de paginação (limite máximo 100).

```json
{"receivables":[],"pagination":{"page":1,"limit":20,"total":0,"totalPages":0}}
```

### Segurança e concorrência dos recebíveis

A chave é obrigatória em cada escrita e segue o formato da Etapa 2. FinancialRequest separa empresa, operação (`receivable.create`, `receivable.update` ou `receivable.cancel`) e chave. O fingerprint inclui operação, ID quando aplicável e corpo normalizado em ordem fixa. As operações de contas a pagar continuam independentes. Reenvios equivalentes revalidam o acesso e retornam o estado atual sem nova escrita ou alteração dos timestamps. Uma nova chave de criação pode gerar outro título.

A reserva e a escrita são atômicas. Após reservar, o serviço trava o título existente por empresa, direção e ID com FOR UPDATE, verifica estado e histórico e trava os novos vínculos com FOR SHARE na ordem categoria e cliente. A desativação concorrente aguarda ou é observada antes da escrita. O cadastro de clientes atualiza a própria linha, sem travar o título na ordem inversa. Falhas revertem a reserva. Não existe controle de versão do cliente. Edições concorrentes seguem a ordem das travas.

HTTP 400 cobre entrada, chave ou seleção de empresa inválida. 401 indica falha de autenticação e 403 perfil insuficiente. 404 cobre empresa inacessível, vínculo inativo, título ausente, externo ou PAYABLE e novos vínculos ausentes ou externos. 409 indica conflito de chave, estado, histórico, categoria incompatível ou vínculo inativo no cadastro do título. Falhas internas usam 500 genérico.

### Verificação automatizada da Etapa 4

A suíte [financialHttp.test.ts](../api/tests/financialHttp.test.ts) executa [receivableCases.ts](../api/tests/receivableCases.ts) após verificar o cluster. Os 95 casos anteriores e os 30 novos passaram em PostgreSQL 18 descartável com JWT e HTTP reais. O executor registrou 128 resultados, incluindo três agrupadores. Foram 125 casos individuais, zero falhas, ignorados ou cancelados. A distribuição foi caixa e vendas (3), compras e estoque (10), fundação (16), HTTP financeiro (36 de cadastros, 28 de contas a pagar e 30 de contas a receber) e migrations (2).

Build, Prisma e tipagem estrita passaram. As nove migrations existentes foram verificadas em instalação limpa e atualização incremental, com diff estrutural vazio. A cobertura inclui os cinco perfis, duas empresas, limites monetários e de calendário, reenvios, rollback, concorrência e preservação de registros relacionados. Estados sem endpoints públicos foram preparados em fixtures. As comparações comerciais se limitam aos dados fictícios. Não houve teste de carga ou execução em produção.

O filtro SALE permite consultar histórico. A etapa não gera recebíveis a partir de vendas, recebimentos, baixas, estornos, parcelamentos, juros, renegociação ou movimentações de contas e caixa.

### Homologação manual da Etapa 4

O responsável pelo projeto aprovou **8 de 8 testes no Insomnia** com base nas respostas JSON. As evidências manuais não registram os códigos HTTP. Os códigos esperados no roteiro têm cobertura automatizada equivalente na execução técnica anterior. Os testes automatizados usaram bancos descartáveis e preservaram o banco de desenvolvimento.

| Teste | Evidência observada | Resultado |
| --- | --- | --- |
| 1. Cadastro | “Recebimento de cliente” foi criado como RECEIVABLE, MANUAL e OPEN na categoria “Vendas a prazo”, com cliente, vínculos e campos protegidos corretos. Valor e saldo de R$ 350,75, liquidado de R$ 0,00. Emissão em 20/12/2026 e vencimento em 15/01/2027, sem atraso na consulta inicial. | Aprovado |
| 2. Listagem e consulta | O filtro por descrição e cliente retornou um título na página 1, limite 20, total 1 e uma página. A consulta individual confirmou IDs, valores, vínculos e timestamps. | Aprovado |
| 3. Edição parcial | Valor e saldo passaram a R$ 360,25 e as observações ficaram nulas. O título continuou OPEN com liquidado zero, mesma data de criação e demais campos preservados. | Aprovado |
| 4. Vencimento | Emissão em 01/01/2020 e vencimento em 02/01/2020 resultaram em `overdue: true`. O filtro de atraso combinado com cliente encontrou o título aberto com saldo de R$ 360,25. | Aprovado |
| 5. Reenvio | O POST original com a mesma chave devolveu o mesmo ID, valor atualizado, observações nulas, datas editadas e atraso verdadeiro. Criação e atualização permaneceram iguais. A lista filtrada manteve total 1. | Aprovado |
| 6. Cancelamento | O administrador autenticado cancelou pelo motivo “Receita cadastrada incorretamente”. O título passou a CANCELLED sem atraso, com valor original de R$ 360,25, liquidado e saldo de R$ 0,00. O sistema registrou data e responsável e preservou ID, autoria, categoria e cliente. | Aprovado |
| 7. Bloqueio de edição | A API recusou a alteração para R$ 500,00. A consulta posterior confirmou o estado cancelado, os mesmos valores e todos os campos preservados, inclusive criação, cancelamento e atualização. | Aprovado |
| 8. Caixa | Antes e depois, `GET /api/cash/sessions` retornou uma sessão CLOSED com abertura de R$ 100,00, fechamento de R$ 180,00, esperado de R$ 181,80 e diferença de −R$ 1,80. IDs, responsáveis, observações, timestamps e paginação permaneceram iguais. | Aprovado |

A tentativa de edição após o cancelamento retornou “O estado, a origem ou o histórico do título impede esta operação.” A verificação manual do caixa se limitou à sessão consultada. Não houve auditoria integral do banco ou das movimentações, teste de carga ou validação em produção.

### Insomnia — roteiro da Etapa 4

Use uma empresa de homologação autorizada e perfil OWNER ou ADMIN. Defina `{{base}}` como `http://localhost:3333/api`. Use uma categoria RECEIVABLE ativa e um cliente ativo da mesma empresa. Guarde as variáveis no Insomnia. Use as mesmas credenciais e empresa durante o roteiro.

**Cabeçalhos de leitura (L)**

```http
Authorization: Bearer {{jwt}}
x-company-id: {{empresa}}
```

**Cabeçalhos de escrita (E)** incluem os dois de leitura e os seguintes.

```http
Content-Type: application/json
Idempotency-Key: {{chave}}
```

Use valores inéditos para K1 a K5. Repita K1 apenas no teste 5. GET não usa corpo nem chave. Execute uma requisição por vez.

**Antes do teste 1**, faça `GET {{base}}/cash/sessions` com L. Espere 200 e guarde a resposta localmente para comparação no teste 8. Registre IDs, datas, responsáveis, observações, status, totais e valores. Evite operações paralelas durante a comparação.

1. **Cadastro.** `POST {{base}}/financial/receivables` com E e K1. Guarde o corpo original, a chave e o ID retornado em `{{titulo}}`.

```json
{
  "description": "Recebimento de cliente",
  "notes": "Receita cadastrada manualmente",
  "originalAmount": "350.75",
  "issueDate": "2026-12-20",
  "dueDate": "2027-01-15",
  "categoryId": "{{categoria}}",
  "customerId": "{{cliente}}"
}
```

Espere 201, a empresa e os vínculos corretos. Trecho esperado antes ou no dia do vencimento (após essa data o indicador muda).

```json
{
  "message": "Operação realizada com sucesso.",
  "receivable": {
    "type": "RECEIVABLE",
    "origin": "MANUAL",
    "status": "OPEN",
    "originalAmount": "350.75",
    "settledAmount": "0.00",
    "remainingAmount": "350.75",
    "overdue": false
  }
}
```

2. **Consultar.** `GET {{base}}/financial/receivables?search=Recebimento&customerId={{cliente}}&page=1&limit=20` e depois `GET {{base}}/financial/receivables/{{titulo}}`, ambos com L. Espere 200, mesmo título e dados. Percorra as páginas se necessário e anote pagination.total.
3. **Editar.** `PUT {{base}}/financial/receivables/{{titulo}}` com E, K2 e `{"originalAmount":"360.25","notes":null}`. Espere 200, mesmo ID e createdAt, notes nulo, original e saldo 360.25, cliente preservado.
4. **Verificar atraso.** `PUT {{base}}/financial/receivables/{{titulo}}` com E, K3 e `{"issueDate":"2020-01-01","dueDate":"2020-01-02"}`. Espere 200 e overdue verdadeiro. Faça `GET {{base}}/financial/receivables?overdue=true&customerId={{cliente}}` com L e confira 200 e o ID na lista. Guarde updatedAt.
5. **Reenviar.** `POST {{base}}/financial/receivables` com E, K1 e corpo exato do passo 1. Espere 201, mesmo ID, valor 360.25, datas editadas e updatedAt preservado. Repita o GET de coleção do passo 2 com L. Espere 200, total inalterado e apenas uma ocorrência do ID.
6. **Cancelar.** `PATCH {{base}}/financial/receivables/{{titulo}}/cancel` com E, K4 e `{"reason":"Receita cadastrada incorretamente"}`. Espere 200, CANCELLED, original 360.25, liquidado e saldo 0.00, overdue falso, motivo, data e responsável. Guarde a resposta.
7. **Conferir bloqueio.** `PUT {{base}}/financial/receivables/{{titulo}}` com E, K5 e `{"originalAmount":"500.00"}`. Espere 409. Depois faça `GET {{base}}/financial/receivables/{{titulo}}` com L. Espere 200 e os mesmos campos e timestamps do título cancelado.
8. **Comparar caixa.** `GET {{base}}/cash/sessions` com L. Espere 200 e compare a sessão e os valores com a referência inicial. Registre resultados e códigos HTTP sem divulgar cabeçalhos sensíveis.

## Etapa 5

**Etapa 5 oficialmente encerrada.** Ao final da etapa, o módulo possuía 26 endpoints financeiros.

| Método e caminho | Sucesso |
| --- | --- |
| POST /api/financial/payables/:id/settlements | 201 com pagamento e payable |
| GET /api/financial/payables/:id/transactions | 200 com histórico do título a pagar |
| POST /api/financial/receivables/:id/settlements | 201 com recebimento e receivable |
| GET /api/financial/receivables/:id/transactions | 200 com histórico do título a receber |

OWNER e ADMIN podem registrar e consultar. MANAGER só consulta. CASHIER e EMPLOYEE não têm acesso. A rota determina a direção. Empresa e vínculo devem estar ativos, inclusive no reenvio.

### Contrato

Envie somente os três primeiros campos obrigatórios e, se necessário, notes.

```json
{
  "amount": "40.00",
  "financialAccountId": "{{conta}}",
  "paymentMethod": "PIX",
  "notes": "Primeira baixa"
}
```

- amount é texto positivo com até dez dígitos inteiros e duas casas decimais, sem sinal, vírgula ou expoente. Prisma.Decimal preserva os centavos. A saída tem duas casas.
- A conta da empresa precisa estar ativa na baixa. BANK, DIGITAL_WALLET, EXTERNAL_CASH e OTHER admitem CASH, PIX, CREDIT_CARD, DEBIT_CARD, TRANSFER ou OTHER. EXTERNAL_CASH representa dinheiro fora da gaveta.
- notes aceita null ou texto não vazio de até 2000 unidades UTF-16 após remover espaços das extremidades. Omissão equivale a null.
- O servidor define transactionDate no momento do lançamento para impedir datas retroativas ou futuras fornecidas pelo cliente. A autoria vem do vínculo autenticado. Campos adicionais são rejeitados.

Exemplo abreviado de resposta 201. A API devolve o título completo com datas, vínculos e demais campos do GET individual.

```json
{
  "message": "Operação realizada com sucesso.",
  "transaction": {
    "id": "{{tx}}", "companyId": "{{empresa}}", "financialEntryId": "{{p}}",
    "type": "SETTLEMENT", "amount": "40.00", "paymentMethod": "PIX",
    "financialAccountId": "{{conta}}", "notes": "Primeira baixa", "userId": "{{autor}}",
    "transactionDate": "2026-12-26T15:00:00.100Z", "createdAt": "2026-12-26T15:00:00.000Z",
    "reversalOfId": null, "reversalOfType": null, "reason": null,
    "account": {"id":"{{conta}}","name":"Banco","type":"BANK","active":true},
    "user": {"id":"{{autor}}","name":"Gestor"}
  },
  "payable": {
    "id":"{{p}}","originalAmount":"100.00","settledAmount":"40.00",
    "remainingAmount":"60.00","status":"PARTIALLY_SETTLED","overdue":true
  }
}
```

O histórico aceita todos os estados e inclui SETTLEMENT e REVERSAL existentes, mesmo com conta desativada. Cada item usa a mesma representação da criação. Os dados públicos da conta e do autor refletem os cadastros consultados. Ordenação por transactionDate DESC e id DESC. Somente page e limit são aceitos, ambos positivos, com limite máximo de 100. Exemplo sem lançamentos com paginação padrão:

```json
{"transactions":[],"pagination":{"page":1,"limit":20,"total":0,"totalPages":0}}
```

| HTTP | Motivo |
| --- | --- |
| 400 | Corpo, parâmetros, chave ou contexto obrigatório inválido ou ausente |
| 401 | Autenticação ausente ou inválida |
| 403 | Perfil sem acesso |
| 404 | Empresa ou vínculo indisponível, título fora da direção ou escopo, conta ausente ou de outra empresa |
| 409 | Conta inativa, chave divergente, excesso, histórico inconsistente, título cancelado ou quitado |
| 500 | Falha interna com mensagem genérica |

### Consistência

A [ordem de travas](ARCHITECTURE.md#liquidações-financeiras) mantém reserva, transação imutável e atualização do título na mesma transação PostgreSQL. O valor liquidado precisa coincidir com a soma de SETTLEMENT menos REVERSAL. Divergência gera aviso com IDs da empresa e do título e conflito, sem reparo automático.

OPEN começa em zero. Uma baixa até o saldo disponível soma ao liquidado e preserva o original. Saldo positivo mantém PARTIALLY_SETTLED e permite atraso se o vencimento já passou em America/Fortaleza. Saldo zero leva a SETTLED sem atraso. CANCELLED e SETTLED recusam baixas. Histórico bloqueia edição e cancelamento direto. Categoria, cliente ou fornecedor já associados podem estar inativos.

A chave identifica uma operação por empresa. O fingerprint inclui operação, título, valor normalizado, conta, método e notas normalizadas. Reenvie a mesma chave e conteúdo após perda de resposta. O retorno 201 identifica a mesma transação e traz o estado atual do título, inclusive após quitação ou desativação da conta. Outra chave representa uma nova intenção. Falhas antes do commit liberam a chave.

Nenhum saldo bancário é atualizado. Não há alteração de caixa, vendas, compras ou estoque. Cartões não criam parcelas, taxas ou recebíveis. A [Etapa 6](#etapa-6) adiciona o estorno integral por transação. Não há conciliação, juros, descontos, transferências ou integração comercial automática.

### Verificação automatizada da Etapa 5

[settlementCases.ts](../api/tests/settlementCases.ts) roda dentro de financialHttp após as verificações de isolamento. Em PostgreSQL 18 descartável, a rodada integrada da implementação aprovou 125 casos anteriores e 46 novos (23 por direção), totalizando 171 individuais. O executor contou 174 resultados com três agrupadores. Zero falhas, ignorados ou cancelados.

| Grupo da execução anterior | Casos aprovados |
| --- | ---: |
| Caixa e vendas | 3 |
| Compras e estoque | 10 |
| Fundação financeira | 16 |
| Categorias e contas financeiras | 36 |
| Contas a pagar | 28 |
| Contas a receber | 30 |
| Migrations financeiras | 2 |
| Liquidações de contas a pagar | 23 |
| Liquidações de contas a receber | 23 |
| **Total individual** | **171** |

A suíte integrada não foi repetida no encerramento documental. Os comandos de integração e migrations abaixo registram o procedimento anterior no ambiente descartável.

Os casos cobrem perfis, empresas, histórico líquido divergente e com estorno prévio, centavos, pagamentos por diferentes meios, vínculos inativos, paginação, reenvios e dados comerciais fictícios. Em cada direção houve seis disputas simultâneas e falhas induzidas após a reserva, o lançamento e a atualização do título, incluindo gatilho diferido no commit. Não houve ensaio de carga.

Comandos em `api/` após configurar o ambiente protegido da seção [Validação e implantação](#validação-e-implantação). O status inicial indicou nove migrations pendentes no banco novo. Após deploy, o histórico ficou em dia e o diff vazio. Instalação limpa e atualização incremental passaram nos bancos exclusivos, incluindo as verificações de objetos SQL. Build, schema e tipagem estrita passaram.

```powershell
npm run build
npx prisma validate
npx tsc --ignoreConfig --noEmit --types node --strict --module NodeNext --target ES2022 --esModuleInterop --skipLibCheck (Get-ChildItem tests/*.ts).FullName
npx prisma migrate status
npx prisma migrate deploy
npx prisma migrate status
npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code
node --import tsx --test --test-reporter=spec tests/financial.test.ts tests/financialMigrations.test.ts tests/cash.test.ts tests/purchase.test.ts tests/financialHttp.test.ts
```

### Homologação manual da Etapa 5

O responsável pelo projeto aprovou **12 de 12 cenários** no Insomnia com base nos JSONs retornados pela API. Os códigos HTTP não foram informados durante a homologação. Os códigos do contrato e do roteiro abaixo são expectativas para reprodução.

| Cenário aprovado | Resultado observado |
| --- | --- |
| 1. Caixa inicial | Foi registrada uma sessão fechada para comparação ao final. |
| 2. Cadastro a pagar | OPEN com R$ 100,00 originais, R$ 0,00 liquidados e saldo de R$ 100,00. |
| 3. Pagamento parcial | PIX de R$ 40,00 na conta bancária operacional. PARTIALLY_SETTLED com R$ 40,00 liquidados e saldo de R$ 60,00. |
| 4. Histórico | Uma única transação de R$ 40,00 com dados e vínculos corretos. |
| 5. Reenvio | A mesma chave e os mesmos dados retornaram a transação original. ID, valores, timestamps, estado do título e quantidade de transações permaneceram iguais. |
| 6. Excesso | A tentativa de pagar R$ 61,00 com R$ 60,00 pendentes retornou “Valor superior ao saldo pendente.” Consultas posteriores confirmaram título e histórico intactos. |
| 7. Quitação a pagar | Segundo pagamento de R$ 60,00. SETTLED com original e liquidado de R$ 100,00 e saldo zero. O histórico confirmou apenas R$ 40,00 e R$ 60,00. |
| 8. Cadastro a receber | OPEN com R$ 100,00 originais, R$ 0,00 recebidos e saldo de R$ 100,00. Cliente e categoria vinculados corretamente. |
| 9. Recebimento parcial | PIX de R$ 25,00. PARTIALLY_SETTLED com R$ 25,00 liquidados e saldo de R$ 75,00. |
| 10. Quitação a receber | Segundo recebimento de R$ 75,00. SETTLED com original e liquidado de R$ 100,00 e saldo zero. |
| 11. Bloqueios e integridade | As cinco verificações do recebível quitado passaram, conforme detalhado abaixo. |
| 12. Caixa final | A única sessão consultada permaneceu igual à referência inicial. |

**Cenário 11 — recebível quitado**

- **A.** A tentativa de receber mais R$ 1,00 retornou “Título cancelado ou já liquidado.”
- **B e C.** A alteração do original de R$ 100,00 para R$ 150,00 e o cancelamento direto retornaram, cada um, “O estado, a origem ou o histórico do título impede esta operação.”
- **D.** A nova consulta confirmou SETTLED e preservação de valores, cliente, categoria, timestamps e demais campos. Os campos de cancelamento continuaram nulos.
- **E.** O histórico manteve exatamente dois recebimentos, de R$ 25,00 e R$ 75,00, com os mesmos identificadores, valores, observações, timestamps e vínculos.

**Cenários 1 e 12 — comparação da sessão**

| Campo | Inicial | Final |
| --- | ---: | ---: |
| openingAmount | 100,00 | 100,00 |
| expectedClosingAmount | 181,80 | 181,80 |
| closingAmount | 180,00 | 180,00 |
| difference | -1,80 | -1,80 |
| status | CLOSED | CLOSED |
| Total de sessões | 1 | 1 |

Identificadores, timestamps, observações, responsáveis, dados do caixa e paginação também permaneceram iguais.

A homologação quitou dois títulos em quatro transações, com R$ 100,00 pagos e R$ 100,00 recebidos. Os R$ 200,00 brutos representam exclusivamente registros de teste, sem movimentação bancária real. Não se identificaram duplicidades ou alterações indevidas nos títulos consultados. A comparação manual do caixa abrangeu uma sessão. A suíte automatizada complementa esses cenários. O escopo não incluiu auditoria independente de segurança, teste de carga ou validação em produção.

### Insomnia — roteiro de reprodução da Etapa 5

Este roteiro propõe uma variante com caixa aberto, recebimento parcial em dinheiro externo e bloqueios nas duas direções. Na homologação acima, a sessão estava fechada, o recebimento parcial foi por PIX e as cinco verificações do cenário 11 se referiam ao recebível.

Execute uma requisição por vez com OWNER ou ADMIN em empresa de homologação. Use títulos novos, uma sessão de caixa aberta sem outras operações durante o roteiro e categorias ativas da direção correta.

- Defina `{{base}}` como `http://localhost:3333/api`, `{{f}}` como `{{base}}/financial`, `{{caixa}}` como ID do caixa físico e `{{conta}}` como ID de uma conta financeira ativa. Defina `{{despesa}}` e `{{receita}}` como IDs das categorias PAYABLE e RECEIVABLE.
- **L** inclui `Authorization: Bearer {{token}}` e `x-company-id: {{empresa}}`. **E** inclui L, `Content-Type: application/json` e `Idempotency-Key` com o valor indicado na tabela. Para outra rodada, troque o prefixo e5- em todas as chaves. Preserve a repetição no passo 5.
- Guarde os IDs devolvidos sem as aspas. Compare os valores monetários como strings de duas casas. Em cada 201 de baixa confira empresa, título, conta, usuário, método, tipo SETTLEMENT, horário do servidor e ausência de dados de estorno. Confira o ID e valor original do título em todas as respostas.

| Cenário | Requisição | Headers | JSON | HTTP e conferência |
| --- | --- | --- | --- | --- |
| 1. Referência do caixa | `GET {{base}}/cash/current?cashRegisterId={{caixa}}` | L | — | 200. Salve session.id, status e totals completos, incluindo expectedCash. |
| 2. Criar despesa | `POST {{f}}/payables` | E `e5-p-nova` | `{"description":"Despesa E5","originalAmount":"100.00","issueDate":"2020-01-01","dueDate":"2020-02-01","categoryId":"{{despesa}}"}` | 201. Guarde payable.id em {{p}}. OPEN, liquidado 0.00, saldo 100.00. |
| 3. Pagar parte | `POST {{f}}/payables/{{p}}/settlements` | E `e5-p-40` | `{"amount":"40.00","financialAccountId":"{{conta}}","paymentMethod":"PIX"}` | 201. Guarde transaction.id em {{t1}}. PARTIALLY_SETTLED, liquidado 40.00, saldo 60.00, overdue verdadeiro. |
| 4. Conferir pagamento | `GET {{f}}/payables/{{p}}/transactions` | L | — | 200. pagination.total 1, único ID {{t1}}, PIX 40.00. |
| 5. Reenviar passo 3 | `POST {{f}}/payables/{{p}}/settlements` | E `e5-p-40` | `{"amount":"40.00","financialAccountId":"{{conta}}","paymentMethod":"PIX"}` | 201. Mesmo {{t1}}, datas e valores do passo 3. |
| 6. Exceder saldo | `POST {{f}}/payables/{{p}}/settlements` | E `e5-p-excesso` | `{"amount":"61.00","financialAccountId":"{{conta}}","paymentMethod":"PIX"}` | 409. Saldo insuficiente. Nenhuma baixa adicional. |
| 7. Quitar despesa | `POST {{f}}/payables/{{p}}/settlements` | E `e5-p-60` | `{"amount":"60.00","financialAccountId":"{{conta}}","paymentMethod":"TRANSFER"}` | 201. Guarde {{t2}} distinto de {{t1}}. SETTLED, liquidado 100.00, saldo 0.00, overdue falso. |
| 8. Criar receita | `POST {{f}}/receivables` | E `e5-r-nova` | `{"description":"Receita E5","originalAmount":"100.00","issueDate":"2020-01-01","dueDate":"2020-02-01","categoryId":"{{receita}}"}` | 201. Guarde receivable.id em {{r}}. OPEN, liquidado 0.00, saldo 100.00. |
| 9. Receber parte | `POST {{f}}/receivables/{{r}}/settlements` | E `e5-r-25` | `{"amount":"25.00","financialAccountId":"{{conta}}","paymentMethod":"CASH"}` | 201. Guarde {{t3}}. PARTIALLY_SETTLED, liquidado 25.00, saldo 75.00, overdue verdadeiro. Dinheiro externo. |
| 10. Quitar receita | `POST {{f}}/receivables/{{r}}/settlements` | E `e5-r-75` | `{"amount":"75.00","financialAccountId":"{{conta}}","paymentMethod":"PIX"}` | 201. Guarde {{t4}}. SETTLED, liquidado 100.00, saldo 0.00, overdue falso. |
| 11. Tentar nova baixa | `POST {{f}}/payables/{{p}}/settlements` | E `e5-p-extra` | `{"amount":"1.00","financialAccountId":"{{conta}}","paymentMethod":"PIX"}` | 409. Título quitado. |
| 11. Tentar edição | `PUT {{f}}/payables/{{p}}` | E `e5-p-editar` | `{"originalAmount":"150.00"}` | 409. Original preservado. |
| 11. Tentar cancelamento | `PATCH {{f}}/payables/{{p}}/cancel` | E `e5-p-cancelar` | `{"reason":"Teste de bloqueio"}` | 409. Quitação preservada. |
| 11. Conferir título | `GET {{f}}/payables/{{p}}` | L | — | 200. Mesmo ID, SETTLED, original e liquidado 100.00, saldo 0.00, cancelledAt nulo. |
| 11. Conferir histórico | `GET {{f}}/payables/{{p}}/transactions?page=1&limit=20` | L | — | 200. pagination.total 2. Compare IDs e valores de {{t2}} 60.00 e {{t1}} 40.00. |
| 11. Tentar nova baixa | `POST {{f}}/receivables/{{r}}/settlements` | E `e5-r-extra` | `{"amount":"1.00","financialAccountId":"{{conta}}","paymentMethod":"PIX"}` | 409. Título quitado. |
| 11. Tentar edição | `PUT {{f}}/receivables/{{r}}` | E `e5-r-editar` | `{"originalAmount":"150.00"}` | 409. Original preservado. |
| 11. Tentar cancelamento | `PATCH {{f}}/receivables/{{r}}/cancel` | E `e5-r-cancelar` | `{"reason":"Teste de bloqueio"}` | 409. Quitação preservada. |
| 11. Conferir título | `GET {{f}}/receivables/{{r}}` | L | — | 200. Mesmo ID, SETTLED, original e liquidado 100.00, saldo 0.00, cancelledAt nulo. |
| 11. Conferir histórico | `GET {{f}}/receivables/{{r}}/transactions?page=1&limit=20` | L | — | 200. pagination.total 2. Compare IDs e valores de {{t4}} 75.00 e {{t3}} 25.00. |
| 12. Comparar caixa | `GET {{base}}/cash/current?cashRegisterId={{caixa}}` | L | — | 200. Mesma sessão e status. Todos os campos de totals devem coincidir com o passo 1. |

## Etapa 6

**Etapa 6 oficialmente encerrada.** A API financeira chegou a 28 endpoints nessa etapa. O [roadmap](ROADMAP.md#próximas-tarefas--financeiro) registra o progresso atual. Consulte a [Etapa 7](#etapa-7) para os parcelamentos manuais.

| Método e URL | Resultado |
| --- | --- |
| POST /api/financial/payables/:id/transactions/:transactionId/reverse | 201 com transaction e payable |
| POST /api/financial/receivables/:id/transactions/:transactionId/reverse | 201 com transaction e receivable |

Use o ID do título em `:id` e o ID da liquidação original em `:transactionId`. A rota fixa a direção. A empresa e o responsável vêm do contexto autorizado. OWNER e ADMIN podem estornar e consultar. MANAGER só consulta. CASHIER e EMPLOYEE não têm acesso. Empresa e vínculo precisam estar ativos, inclusive no replay.

### Contrato do estorno

Envie `Authorization: Bearer {{token}}`, `x-company-id: {{empresa}}`, `Content-Type: application/json` e `Idempotency-Key: {{chave}}`. A chave aceita de 1 a 128 caracteres ASCII entre letras, números e `._:-`. O único campo permitido é reason. O texto precisa ter de 1 a 500 unidades UTF-16 após remover espaços das extremidades. Não envie parâmetros de consulta.

```json
{"reason":"Pagamento registrado incorretamente"}
```

Exemplo resumido de resposta 201. O título usa a mesma representação completa do GET individual e a transação inclui os dados públicos da conta e do responsável.

```json
{
  "message": "Operação realizada com sucesso.",
  "transaction": {
    "id": "{{estorno}}", "companyId": "{{empresa}}", "financialEntryId": "{{p}}",
    "type": "REVERSAL", "amount": "60.00", "paymentMethod": "PIX",
    "financialAccountId": "{{conta}}", "userId": "{{autor}}",
    "transactionDate": "2026-12-26T15:00:00.100Z", "createdAt": "2026-12-26T15:00:00.000Z",
    "reversalOfId": "{{p60}}", "reversalOfType": "SETTLEMENT",
    "reason": "Pagamento registrado incorretamente", "notes": null,
    "account": {"id":"{{conta}}","name":"Banco","type":"BANK","active":false},
    "user": {"id":"{{autor}}","name":"Gestor"}
  },
  "payable": {
    "id": "{{p}}", "originalAmount": "100.00", "settledAmount": "40.00",
    "remainingAmount": "60.00", "status": "PARTIALLY_SETTLED", "overdue": true
  }
}
```

| HTTP | Situação |
| --- | --- |
| 201 | Novo estorno ou replay válido |
| 400 | Corpo, campos, parâmetros, contexto obrigatório ou chave ausentes ou inválidos |
| 401 | Autenticação ausente ou inválida |
| 403 | Perfil sem autorização |
| 404 | Empresa ou vínculo indisponível, título ou transação inexistente ou fora do escopo da rota |
| 409 | Título cancelado, baixa já estornada, tentativa de estornar REVERSAL, saldo ou histórico inconsistente, chave reutilizada com dados diferentes |
| 500 | Erro interno com mensagem genérica |

### Efeito financeiro e histórico

Cada estorno corrige uma única liquidação integralmente. A nova transação imutável herda empresa, título, conta, método e valor positivo da baixa. O servidor registra o instante e o autor do estorno. A baixa original permanece intacta. Conta, categoria, cliente ou fornecedor inativados depois da baixa não impedem a correção. Novas liquidações continuam exigindo conta ativa.

O serviço confere o líquido do histórico (SETTLEMENT menos REVERSAL) contra settledAmount sob trava. Divergências bloqueiam a operação sem reparo automático. O cálculo usa Prisma.Decimal e a resposta mantém duas casas. De PARTIALLY_SETTLED ou SETTLED, o estorno reduz o liquidado pelo valor integral da baixa. O saldo pendente é o original menos o novo liquidado. Zero liquidado resulta em OPEN, valor intermediário em PARTIALLY_SETTLED e quitação em SETTLED. Emissão, vencimento e original permanecem iguais. O atraso volta a depender do saldo positivo e do vencimento anterior ao dia atual em America/Fortaleza.

Um título reaberto admite uma nova liquidação independente. O histórico ainda impede edição e cancelamento direto. Os mesmos GETs de detalhes e histórico da Etapa 5 exibem as duas espécies de transação, sem ocultar a baixa estornada. A página e a contagem compartilham um snapshot, com ordenação por transactionDate DESC e id DESC. Somar todos os valores positivos confundiria movimento bruto com líquido.

A [estratégia de concorrência](ARCHITECTURE.md#estornos-financeiros) mantém a reserva, o estorno e a atualização do título na mesma transação. Reenvie a mesma chave, título, liquidação e motivo normalizado após perda de resposta. O replay devolve o estorno original e o título atual, mesmo após outra baixa ou desativação da conta. Outra chave não autoriza um segundo estorno da mesma liquidação.

A operação registra uma correção financeira interna. Não devolve dinheiro pelo banco, não movimenta o caixa operacional e não altera compras, vendas, pagamentos comerciais ou estoque. Estorno parcial, estorno de estorno, exclusão, saldo próprio da conta, parcelamento e integrações futuras permanecem fora do escopo.

### Verificação automatizada da Etapa 6

Na implementação, a execução final das cinco suítes em PostgreSQL 18 descartável aprovou **221 casos individuais**. Foram 171 regressões e 50 casos novos em [reversalCases.ts](../api/tests/reversalCases.ts), 25 por direção. O executor contou 224 resultados com três agrupadores, zero falhas, ignorados ou cancelados. Na primeira rodada, uma comparação de registros da outra empresa falhou por ordem indefinida. A correção ordenou as consultas do teste por ID e a suíte inteira foi repetida em cluster novo. A suíte completa não foi reexecutada no encerramento documental.

Cada direção exercitou sete disputas HTTP simultâneas. Foram testados dois estornos da mesma baixa com chaves iguais e diferentes, estornos de baixas distintas, estorno com liquidação, edição, cancelamento e desativação da conta. Gatilhos temporários restritos às fixtures induziram falhas após reserva, lançamento, atualização e na confirmação diferida. As verificações compararam título e histórico, conferiram a ausência da reserva e reutilizaram a chave. No total, foram 14 cenários de concorrência e 8 de rollback.

Build, validação Prisma e tipagem estrita passaram. As nove migrations existentes passaram por instalação limpa e atualização incremental, com conferência direta dos objetos SQL e diff estrutural vazio no banco temporário principal. Para reprodução, siga a [preparação isolada](#validação-e-implantação) e os [comandos da Etapa 5](#verificação-automatizada-da-etapa-5). A suíte HTTP inclui automaticamente os novos casos. A validação não abrange carga ou produção.

### Homologação manual da Etapa 6

O responsável pelo projeto aprovou **15 de 15 cenários** com base nas respostas do Insomnia. Os códigos HTTP numéricos não foram informados em todas as respostas. Os códigos no contrato e no roteiro de reprodução são os esperados pela API.

| Cenário aprovado | Resultado observado |
| --- | --- |
| 1. Caixa inicial | Uma sessão fechada serviu de referência para a comparação final. |
| 2. Despesa inicial | A consulta do título e do histórico confirmou os pagamentos de R$ 40,00 e R$ 60,00. |
| 3. Estorno de R$ 60,00 | O pagamento foi estornado e a despesa voltou a ter saldo pendente. |
| 4. Histórico | As duas liquidações originais permaneceram no histórico junto ao estorno. |
| 5. Reenvio | A mesma chave e os mesmos dados retornaram o estorno original sem repetir seu efeito. |
| 6. Duplicidade | Outra chave não permitiu estornar a mesma baixa novamente. |
| 7. Estorno de R$ 40,00 | A despesa voltou a OPEN com R$ 100,00 pendentes. |
| 8. Título reaberto | O histórico impediu edição e cancelamento direto. |
| 9. Receita inicial | A consulta do título e do histórico confirmou recebimentos de R$ 25,00 e R$ 75,00. |
| 10. Estorno de R$ 75,00 | Restaram R$ 25,00 recebidos e R$ 75,00 pendentes. |
| 11. Estorno de R$ 25,00 | A receita voltou a OPEN com R$ 100,00 pendentes. |
| 12. Estorno de estorno | A tentativa de estornar uma REVERSAL foi recusada. |
| 13. Nova liquidação | Um novo pagamento de R$ 40,00 foi registrado na despesa reaberta. |
| 14. Conferência final | Os históricos dos dois títulos coincidiram com os saldos apresentados. |
| 15. Caixa final | A sessão consultada manteve os dados do cenário 1. |

**Saldos finais dos títulos de homologação**

| Indicador | Conta a pagar | Conta a receber |
| --- | ---: | ---: |
| Valor original | R$ 100,00 | R$ 100,00 |
| Liquidações brutas | R$ 140,00 | R$ 100,00 |
| Total estornado | R$ 100,00 | R$ 100,00 |
| Liquidado líquido | R$ 40,00 | R$ 0,00 |
| Saldo pendente | R$ 60,00 | R$ 100,00 |
| Status | PARTIALLY_SETTLED | OPEN |
| Liquidações | 3 | 2 |
| Estornos | 2 | 2 |
| Transações | 5 | 4 |
| Diferença entre histórico líquido e título | R$ 0,00 | R$ 0,00 |

Nos dois títulos, as nove transações preservaram cinco liquidações e quatro estornos. Não foram identificadas duplicidades, alterações indevidas nos registros originais ou divergências entre histórico e saldo.

**Caixa físico nos cenários 1 e 15**

A única sessão consultada permaneceu CLOSED, com abertura de R$ 100,00, fechamento esperado de R$ 181,80 e fechamento informado de R$ 180,00. A diferença de −R$ 1,80 já existia antes da Etapa 6 e permaneceu igual. Identificadores, timestamps, responsáveis e observações também foram preservados. Essa comparação manual ficou restrita à sessão consultada e não abrangeu uma auditoria independente das tabelas comerciais.

### Insomnia — roteiro da Etapa 6

O roteiro exige títulos nas condições iniciais descritas. Para uma nova rodada, use outros títulos de teste equivalentes e preserve os registros homologados acima.

Execute uma requisição por vez em homologação com OWNER ou ADMIN. Use os dois títulos de teste preservados da Etapa 5. Se os saldos, vínculos ou históricos iniciais divergirem, pare antes da escrita correspondente. As operações aprovadas persistem e o roteiro altera esses títulos. Para repetir uma operação enviada, mantenha a chave e o corpo originais.

- `{{base}}` representa `http://localhost:3333/api`. Defina `{{p}}` e `{{r}}` como IDs dos títulos a pagar e a receber, e `{{conta}}` como ID de uma conta financeira ativa da mesma empresa.
- **L** usa `Authorization: Bearer {{token}}` e `x-company-id: {{empresa}}`. **E** usa L mais `Content-Type: application/json` e `Idempotency-Key` com o placeholder da linha. Defina uma chave inédita por placeholder distinto. Só os passos 3 e 5 repetem a chave.
- Nas consultas iniciais, guarde os IDs das transações SETTLEMENT pelos valores, sem depender da posição. Em cada estorno 201, confira novo ID, REVERSAL, valor positivo integral, conta e método originais, empresa, título, reversalOfId, reversalOfType SETTLEMENT, motivo, autor autenticado e data do servidor. Compare os títulos com a referência inicial, incluindo original de 100.00, datas civis e vínculos. Com saldo positivo, overdue depende da data em Fortaleza.
- Cada linha traz o critério de aprovação e o HTTP **esperado**. Os pares de valores indicam liquidado e pendente em reais. Confira os históricos em ordem decrescente de data e ID. Registre os resultados sem copiar credenciais.

| Cenário e objetivo | Método e URL | Headers | Corpo JSON | HTTP e conferência |
| --- | --- | --- | --- | --- |
| 1. Registrar caixa | `GET {{base}}/cash/sessions` | L | — | 200. Salve sessão, status, abertura, esperado, fechamento, diferença, responsáveis, datas e paginação. |
| 2. Conferir despesa | `GET {{base}}/financial/payables/{{p}}` | L | — | 200. payable SETTLED, 100.00 / 0.00. |
| 2. Identificar pagamentos | `GET {{base}}/financial/payables/{{p}}/transactions` | L | — | 200. Dois SETTLEMENT sem estornos. Guarde {{p40}} e {{p60}} para 40.00 e 60.00. |
| 3. Estornar 60.00 | `POST {{base}}/financial/payables/{{p}}/transactions/{{p60}}/reverse` | E `{{k3}}` | `{"reason":"Correção de lançamento de teste"}` | 201. Guarde o estorno e a resposta. PARTIALLY_SETTLED, 40.00 / 60.00. |
| 4. Verificar preservação | `GET {{base}}/financial/payables/{{p}}/transactions` | L | — | 200. Três itens. As duas baixas originais permanecem iguais e há um REVERSAL vinculado a {{p60}}. |
| 5. Reenviar passo 3 | `POST {{base}}/financial/payables/{{p}}/transactions/{{p60}}/reverse` | E `{{k3}}` | `{"reason":"Correção de lançamento de teste"}` | 201. Mesmo ID, timestamps, saldo e título do passo 3. |
| 6. Tentar duplicar | `POST {{base}}/financial/payables/{{p}}/transactions/{{p60}}/reverse` | E `{{k6}}` | `{"reason":"Correção de lançamento de teste"}` | 409. Liquidação já estornada. |
| 6. Verificar efeitos | `GET {{base}}/financial/payables/{{p}}/transactions` | L | — | 200. Mesmos três itens do passo 4. |
| 7. Estornar 40.00 | `POST {{base}}/financial/payables/{{p}}/transactions/{{p40}}/reverse` | E `{{k7}}` | `{"reason":"Correção de lançamento de teste"}` | 201. OPEN, 0.00 / 100.00. |
| 8. Tentar edição | `PUT {{base}}/financial/payables/{{p}}` | E `{{k8a}}` | `{"originalAmount":"150.00"}` | 409. Histórico impede edição. |
| 8. Tentar cancelamento | `PATCH {{base}}/financial/payables/{{p}}/cancel` | E `{{k8b}}` | `{"reason":"Teste de bloqueio"}` | 409. Histórico impede cancelamento. |
| 8. Conferir integridade | `GET {{base}}/financial/payables/{{p}}` | L | — | 200. Igual ao payable do passo 7, sem cancelamento. |
| 9. Conferir receita | `GET {{base}}/financial/receivables/{{r}}` | L | — | 200. receivable SETTLED, 100.00 / 0.00. |
| 9. Identificar recebimentos | `GET {{base}}/financial/receivables/{{r}}/transactions` | L | — | 200. Dois SETTLEMENT sem estornos. Guarde {{r25}} e {{r75}} para 25.00 e 75.00. |
| 10. Estornar 75.00 | `POST {{base}}/financial/receivables/{{r}}/transactions/{{r75}}/reverse` | E `{{k10}}` | `{"reason":"Correção de lançamento de teste"}` | 201. PARTIALLY_SETTLED, 25.00 / 75.00. |
| 11. Estornar 25.00 | `POST {{base}}/financial/receivables/{{r}}/transactions/{{r25}}/reverse` | E `{{k11}}` | `{"reason":"Correção de lançamento de teste"}` | 201. OPEN, 0.00 / 100.00. Guarde transaction.id em {{estorno25}}. |
| 12. Tentar estornar REVERSAL | `POST {{base}}/financial/receivables/{{r}}/transactions/{{estorno25}}/reverse` | E `{{k12}}` | `{"reason":"Correção de lançamento de teste"}` | 409. Estorno de estorno recusado. |
| 13. Pagar novamente | `POST {{base}}/financial/payables/{{p}}/settlements` | E `{{k13}}` | `{"amount":"40.00","financialAccountId":"{{conta}}","paymentMethod":"PIX"}` | 201. Novo SETTLEMENT distinto de {{p40}}, PARTIALLY_SETTLED, 40.00 / 60.00. |
| 14. Saldo da despesa | `GET {{base}}/financial/payables/{{p}}` | L | — | 200. Mesmo título e valores do passo 13. |
| 14. Histórico da despesa | `GET {{base}}/financial/payables/{{p}}/transactions` | L | — | 200. Cinco itens. Três baixas somam 140.00 e dois estornos somam 100.00. Líquido 40.00. |
| 14. Saldo da receita | `GET {{base}}/financial/receivables/{{r}}` | L | — | 200. OPEN, 0.00 / 100.00, sem alterações desde o passo 11. |
| 14. Histórico da receita | `GET {{base}}/financial/receivables/{{r}}/transactions` | L | — | 200. Quatro itens. Duas baixas e dois estornos de 25.00 e 75.00. Líquido zero. |
| 15. Comparar caixa | `GET {{base}}/cash/sessions` | L | — | 200. Confira os mesmos campos e a paginação do passo 1. Sem operação concorrente no caixa, devem coincidir. |

## Etapa 7

### Parcelamentos manuais

Use `D` igual a `/api/financial/payables` para pagar ou `/api/financial/receivables` para receber. As quatro operações por direção somam oito rotas novas, totalizando 36 endpoints financeiros. As rotas de grupos precedem as de títulos por ID.

| Método e caminho | Sucesso | Corpo da resposta |
| --- | --- | --- |
| POST D/installments | 201 | message e installmentGroup |
| GET D/installments | 200 | installmentGroups e pagination |
| GET D/installments/:id | 200 | installmentGroup |
| PATCH D/installments/:id/cancel | 200 | message e installmentGroup |

Use os headers de autenticação e empresa da Etapa 6. OWNER e ADMIN podem ler e escrever. MANAGER só lê. CASHIER e EMPLOYEE não têm acesso. A empresa e o responsável vêm da sessão e do vínculo ativo. Nas escritas, envie JSON com Content-Type application/json e Idempotency-Key obrigatória nas mesmas condições da Etapa 6. Cada chave vale na empresa para uma operação entre `payable.installment.create`, `payable.installment.cancel`, `receivable.installment.create` e `receivable.installment.cancel`.

**Corpos para criação**. Substitua as variáveis por IDs ativos da mesma empresa e da direção correta. A contraparte pode ser omitida ou nula. O campo da outra direção é proibido.

```json
{
  "description": "Compra parcelada de equipamentos",
  "notes": "Homologação manual",
  "totalAmount": "1000.00",
  "installmentCount": 3,
  "issueDate": "2026-12-27",
  "firstDueDate": "2027-01-31",
  "categoryId": "{{categoriaP}}",
  "supplierId": "{{fornecedor}}"
}
```

```json
{
  "description": "Recebimento parcelado de cliente",
  "notes": null,
  "totalAmount": "500.00",
  "installmentCount": 3,
  "issueDate": "2026-12-27",
  "firstDueDate": "2027-01-31",
  "categoryId": "{{categoriaR}}",
  "customerId": "{{cliente}}"
}
```

Descrição obrigatória até 255 unidades UTF-16, observações opcionais até 2000, textos aparados. A categoria é obrigatória. Rejeitam-se campos extras, inclusive companyId. A quantidade deve ser um inteiro JSON de 2 a 120. O total deve ser texto decimal positivo com até dez dígitos inteiros e até duas casas decimais, no máximo 9999999999.99. O quociente inteiro em centavos precisa ser positivo. A última parcela absorve todo o resto. A soma é conferida antes da confirmação.

As datas civis YYYY-MM-DD vão de 0001-01-01 a 9999-12-31, inclusive a última parcela. O primeiro vencimento não pode anteceder a emissão. Cada mês usa o dia original limitado ao último dia daquele mês, sem ajustar feriados ou fins de semana. Uma parcela com saldo pendente vence em atraso a partir do dia seguinte ao vencimento em America/Fortaleza.

**Resposta**. O grupo contém id, companyId, type, origin, description, notes, totalAmount, installmentCount, issueDate, firstDueDate, createdById, createdAt, updatedAt, category e supplier ou customer. Os dados comuns das parcelas fornecem observações e relações, inclusive após desativação. O detalhe e as escritas incluem installments em ordem de installmentNumber, com a representação do título individual, installmentGroupId e installmentNumber. A mensagem de sucesso das escritas é “Operação realizada com sucesso.”.

| Campo calculado | Regra |
| --- | --- |
| settledAmount | Soma dos líquidos dos títulos após estornos |
| remainingAmount | Soma dos saldos pendentes, excluindo canceladas |
| overdueAmount | Parte pendente vencida |
| cancelledAmount | Valor original cancelado |
| openCount, partiallySettledCount, settledCount, cancelledCount, overdueCount | Contagens por situação e por atraso. Atraso pode coincidir com abertura ou liquidação parcial. |
| status | CANCELLED se todas canceladas, OPEN se líquido zero sem cancelamento, SETTLED se todas liquidadas, PARTIALLY_SETTLED se há líquido e pendência |

Dinheiro sai em texto com duas casas. O total original equivale à soma de liquidado, pendente e cancelado. O grupo não acrescenta valor às listagens de títulos. Dados incompatíveis de estrutura, cronograma, totais ou cancelamento misto detectados na leitura geram 409 sem reparo automático.

**Filtros de lista**. Combine status, categoryId, supplierId ou customerId conforme a direção, overdue (true ou false), search por trecho literal da descrição sem distinguir caixa, issueDateFrom, issueDateTo, firstDueDateFrom e firstDueDateTo com extremos inclusivos. Aplique page a partir de 1 e limit de 1 a 100, padrão 20. A resposta omite installments e inclui pagination com page, limit, total e totalPages. A ordem é firstDueDate e id ascendentes. Detalhes e escritas não aceitam parâmetros de consulta.

**Operações**. Use o ID da parcela para as liquidações da Etapa 5 e os estornos da Etapa 6, inclusive fora da sequência. A parcela não aceita edição nem cancelamento individual. Para corrigir um grupo manual sem histórico, cancele-o integralmente e crie outro. O PATCH recebe apenas `{"reason":"Parcelamento cadastrado incorretamente"}` com motivo de 1 a 500 unidades UTF-16 após aparar. Exige todas as parcelas OPEN, líquido zero e nenhuma transação, mesmo estornada. Cada parcela preserva valor e vínculos e registra CANCELLED, cancelledById, cancelledAt e cancelReason. Nenhum lançamento fictício é criado.

O replay com a mesma chave e dados normalizados devolve o estado atual do mesmo grupo com o código de sucesso original. Uma nova chave para cancelar grupo já cancelado gera conflito. Os erros usam error e podem incluir details de validação. HTTP 400 indica entrada ou chave inválida, 401 autenticação ausente ou inválida, 403 acesso negado, 404 recurso fora do escopo ou ausente, 409 conflito de estado, cadastro inativo, integridade ou chave reutilizada com dados diferentes e 500 erro interno genérico.

Não há juros, encargos, edição de grupo, reativação, reparcelamento, cancelamento parcial, baixa ou estorno coletivo, saldo de conta, caixa consolidado ou integração comercial automática.

### Verificação automatizada da Etapa 7

**Etapa 7 oficialmente encerrada.** Naquele encerramento, o progresso era de 8 de 13 etapas concluídas (61,5% por quantidade). A implementação posterior está documentada na [Etapa 8](#etapa-8). Os resultados abaixo são da implementação. No encerramento documental passaram novamente o build, a validação Prisma e a tipagem estrita dos testes. A suíte integrada completa não foi reexecutada.

A lista processa em lote as parcelas da página, sem consultas N+1 por grupo. O máximo de 100 grupos de 120 parcelas pode envolver 12.000 títulos. A validação de desempenho em escala de produção está pendente na [Etapa 12](ROADMAP.md#próximas-tarefas--financeiro).

A execução das cinco suítes conforme a [preparação isolada](#validação-e-implantação) e os [comandos da Etapa 5](#verificação-automatizada-da-etapa-5) em PostgreSQL 18 descartável aprovou 288 resultados do Node.js, incluindo três agrupadores. Foram 285 testes individuais, 221 anteriores e 64 novos em [installmentCases.ts](../api/tests/installmentCases.ts), 32 por direção. Zero falhas, ignorados ou cancelados.

Por direção houve oito disputas HTTP ou de cadastro com escrita concorrente e sete induções de falha por gatilhos temporários. As falhas cobriram reserva, grupo, segunda e última parcelas, confirmação diferida, atualização de parcela no cancelamento e confirmação após as atualizações. Houve conferência de rollback e reutilização da chave. Os testes não simulam carga de produção nem esgotam todas as ordens de execução.

Passaram build, Prisma validate, tipagem estrita dos testes, instalação limpa e atualização incremental das nove migrations, status final e diff estrutural. A conferência direta incluiu 13 CHECKs financeiros, índice de expressão de categoria, gatilho de imutabilidade, CashSession_one_open e CashMovement_positive.

### Homologação manual da Etapa 7

**23 de 23 cenários aprovados no Insomnia.** O responsável pelo projeto apresentou os corpos das respostas. Alguns cenários envolveram várias requisições. Os códigos HTTP não foram informados nas evidências manuais. O roteiro abaixo indica os códigos esperados pelo contrato, com cobertura complementar dos testes HTTP automatizados.

| Cenários aprovados | Evidência observada |
| --- | --- |
| 1 e 23 | A consulta inicial e a final retornaram a mesma sessão de caixa e a mesma paginação. |
| 2 a 5 | Criação, detalhe, repetição idempotente e listagem da despesa confirmaram o grupo e as parcelas sem duplicação. |
| 6 a 10 | Baixa parcial de R$ 100,00, conferência do resumo, complemento de R$ 233,33 e estorno desse complemento devolveram a primeira parcela à situação parcial. O resumo voltou a indicar R$ 900,00 em aberto. |
| 11 | O histórico financeiro e a liquidação parcial impediram o cancelamento da despesa. |
| 12 a 15 | Criação e detalhe da receita confirmaram a distribuição. A liquidação das três parcelas levou o grupo a SETTLED. |
| 16 | O estorno de R$ 166,68 reabriu a terceira parcela e o grupo voltou a PARTIALLY_SETTLED. |
| 17 a 20 | Um grupo separado foi criado e cancelado integralmente. A repetição preservou identificadores, valores, vencimentos, responsáveis, motivos e timestamps. A tentativa de liquidar uma parcela cancelada foi bloqueada. |
| 21 | O acesso entre empresas foi bloqueado. |
| 22 | Os grupos e as parcelas foram conferidos com os históricos selecionados abaixo. |

**Posição final em reais**

| Grupo | Original | Parcelas | Líquido | Pendente | Cancelado | Situação |
| --- | ---: | --- | ---: | ---: | ---: | --- |
| A pagar | 1.000,00 | 333,33 + 333,33 + 333,34 | 100,00 | 900,00 | 0,00 | PARTIALLY_SETTLED, uma parcial e duas abertas |
| A receber | 500,00 | 166,66 + 166,66 + 166,68 | 333,32 | 166,68 | 0,00 | PARTIALLY_SETTLED, duas liquidadas e uma aberta |
| Cancelado | 200,00 | 100,00 + 100,00 | 0,00 | 0,00 | 200,00 | CANCELLED, duas canceladas |

A despesa venceu em 31/01, 28/02 e 31/03 de 2027. O histórico consultado da primeira parcela preservou as duas liquidações e o estorno. Na receita, os três históricos foram conferidos individualmente, com R$ 500,00 brutos e R$ 166,68 estornados. Os dois históricos do grupo cancelado estavam vazios.

**Caixa físico.** A única sessão retornada permaneceu CLOSED, com abertura de R$ 100,00, fechamento de R$ 180,00 e valor esperado de R$ 181,80. A diferença anterior de −R$ 1,80 permaneceu igual. Identificadores, responsáveis, observações e timestamps também coincidiram. A comparação se limita à sessão consultada.

### Insomnia — roteiro da Etapa 7

Para reproduzir, execute uma requisição por vez. Use uma empresa de homologação A e outra B com acesso autorizado, perfil OWNER ou ADMIN, categorias ativas por direção, contraparte correspondente e conta financeira ativa. Use a mesma sessão de usuário e evite operações paralelas no caixa. Guarde os IDs retornados em variáveis locais.

- **L** envia Authorization Bearer da sessão e x-company-id de A. **B** troca apenas a empresa para B. GET não envia corpo.
- **E** inclui L, Content-Type application/json e Idempotency-Key inédita por operação. **E2** e **E18** repetem integralmente os headers e o corpo dos passos indicados. Em caso de timeout, reenvie a mesma chave.
- **P** representa /api/financial/payables e **R** representa /api/financial/receivables. Substitua os nomes entre chaves pelos IDs salvos. Use os dois JSONs de criação acima como corpos **CP** e **CR**.
- **Baixa(v)** envia `{"amount":"v","financialAccountId":"{{conta}}","paymentMethod":"PIX"}`, substituindo v pelo texto indicado. **Motivo** envia `{"reason":"Correção de homologação"}`. Verifique o código e todos os campos indicados em cada linha.

| Passo e objetivo | Método e caminho | Headers | Corpo | HTTP e critério de aprovação |
| --- | --- | --- | --- | --- |
| 1. Referência de caixa | GET /api/cash/sessions | L | — | 200. Guarde sessions e pagination, IDs, valores, status, responsáveis, datas e observações. |
| 2. Criar despesa | POST P/installments | E | CP | 201. Salve installmentGroup.id como G e IDs das três parcelas como P1 a P3. OPEN, total 1000.00, líquido 0.00. |
| 3. Conferir cronograma | GET P/installments/{G} | L | — | 200. Parcelas 1 a 3 de 333.33, 333.33 e 333.34 em 31/01, 28/02 e 31/03 de 2027. Mesmo grupo e categoria. |
| 4. Repetir criação | POST P/installments | E2 | CP | 201. Mesmo G e mesmos três IDs, sem duplicidade. |
| 5. Listar despesas | GET P/installments?status=OPEN&page=1&limit=20 | L | — | 200. Confira installmentGroups e pagination. Percorra as páginas até localizar G uma única vez. |
| 6. Baixa parcial | POST P/{P1}/settlements | E | Baixa(100.00) | 201. payable PARTIALLY_SETTLED com 233.33 restantes. Guarde transaction.id. |
| 7. Resumo parcial | GET P/installments/{G} | L | — | 200. settledAmount 100.00, remainingAmount 900.00, partiallySettledCount 1. |
| 8. Completar P1 | POST P/{P1}/settlements | E | Baixa(233.33) | 201. payable SETTLED, saldo zero. Salve transaction.id como T. |
| 9. Estornar complemento | POST P/{P1}/transactions/{T}/reverse | E | Motivo | 201. transaction REVERSAL com reversalOfId T e valor 233.33. |
| 10. Conferir reabertura | GET P/installments/{G} | L | — | 200. P1 parcial, P2 e P3 abertas, líquido 100.00 e pendente 900.00. |
| 11. Proteger histórico | PATCH P/installments/{G}/cancel | E | Motivo | 409. error de conflito, sem cancelamento. |
| 12. Criar receita | POST R/installments | E | CR | 201. Salve grupo H e parcelas R1, R2 e R3. OPEN, total 500.00. |
| 13. Conferir receita | GET R/installments/{H} | L | — | 200. 166.66, 166.66 e 166.68 nas mesmas datas do passo 3, cliente correto. |
| 14. Liquidar receita | POST R/{Ri}/settlements | E por chamada | Baixa(166.66), Baixa(166.66), Baixa(166.68) | Três respostas 201 para R1, R2 e R3 respectivamente. Cada receivable SETTLED. Salve a última transaction.id como U. |
| 15. Conferir quitação | GET R/installments/{H} | L | — | 200. SETTLED, settledCount 3, líquido 500.00 e pendente 0.00. |
| 16a. Estornar R3 | POST R/{R3}/transactions/{U}/reverse | E | Motivo | 201. REVERSAL de 166.68, R3 OPEN. |
| 16b. Conferir H | GET R/installments/{H} | L | — | 200. PARTIALLY_SETTLED, líquido 333.32, pendente 166.68. |
| 17. Grupo sem histórico | POST P/installments | E | CP com description igual a Teste de cancelamento, totalAmount `"200.00"` e installmentCount 2 | 201. Novo grupo C, diferente de G, duas parcelas abertas. Salve a primeira como C1. |
| 18. Cancelar C | PATCH P/installments/{C}/cancel | E | Motivo | 200. CANCELLED, cancelledAmount 200.00, cancelledCount 2, líquido, atraso e pendente zero. Confira motivo, responsável e data em cada parcela. |
| 19. Repetir cancelamento | PATCH P/installments/{C}/cancel | E18 | Motivo | 200. Mesmo C, mesmas datas e valores de cancelamento. |
| 20. Bloquear baixa | POST P/{C1}/settlements | E | Baixa(1.00) | 409. error de conflito. |
| 21. Isolar empresas | GET P/installments/{G} e GET P/{P1} | B | — | 404 em cada consulta, sem exposição do recurso de A. |
| 22a. Reconciliar grupos | GET P/installments/{G}, GET R/installments/{H} e GET P/installments/{C} | L | — | 200 por grupo. Confira saldos dos passos 10, 16b e 18 e os oito IDs de parcelas. |
| 22b. Reconciliar históricos | GET P/{id}/transactions ou GET R/{id}/transactions para P1, R1 a R3 e as duas parcelas de C | L | — | 200 por parcela. P1 com duas baixas e um estorno, R1 e R2 com uma baixa cada, R3 com baixa e estorno, históricos de C vazios. |
| 23. Comparar caixa | GET /api/cash/sessions | L | — | 200. Compare os mesmos campos e páginas do passo 1. Investigue qualquer diferença antes de aprovar. |

## Etapa 8

**Etapa 8 oficialmente encerrada.** Naquele encerramento, as etapas 0 a 8 somavam 9 de 13 concluídas (69,2% por quantidade). As seis consultas elevam o total para 42 endpoints financeiros.

### Contratos de leitura

Use GET sem corpo, com Authorization Bearer da sessão e x-company-id da empresa ativa. OWNER, ADMIN e MANAGER precisam de vínculo ativo. Não é preciso enviar Idempotency-Key. Nenhuma consulta grava FinancialRequest. Os campos da tabela são parâmetros de query opcionais. Todas as rotas aceitam também **categoryId** e **origin** (MANUAL, PURCHASE ou SALE). Uma categoria restringe a direção aos títulos vinculados a ela.

| Caminho sob /api/financial | Outros filtros | Campos adicionais na resposta |
| --- | --- | --- |
| /summary | startDate, endDate | currentPosition por PAYABLE e RECEIVABLE, realized |
| /cash-flow/realized | startDate, endDate, groupBy, financialAccountId, paymentMethod | groupBy, totals e series de movimentos |
| /cash-flow/projected | startDate, endDate, groupBy | groupBy, totals, series e priorOverdue de pendências |
| /upcoming-due | days, type, page, limit | totals de pendências, rows de títulos, pagination |
| /reports/categories | startDate, endDate, type, page, limit | totals por PAYABLE e RECEIVABLE, rows de categorias, pagination |
| /reports/accounts | startDate, endDate, financialAccountId, accountType, paymentMethod, page, limit | totals de movimentos, rows de contas, pagination |

- IDs seguem o formato CUID ou UUID dos cadastros. Conta e categoria podem estar inativas. type admite PAYABLE ou RECEIVABLE. accountType admite BANK, DIGITAL_WALLET, EXTERNAL_CASH ou OTHER. paymentMethod admite CASH, PIX, CREDIT_CARD, DEBIT_CARD, TRANSFER ou OTHER.
- startDate e endDate formam um par YYYY-MM-DD com até 366 dias inclusivos. O padrão vai do primeiro dia do mês até hoje. A projeção vai de hoje a hoje + 30 dias. days varia de 0 a 90, com padrão 30 e ambas as pontas incluídas. groupBy admite DAY (padrão) ou MONTH.
- Todas as respostas 200 trazem period com startDate e endDate efetivos, referenceDate civil, generatedAt em ISO UTC e timeZone igual a America/Fortaleza. Uma única leitura do relógio fornece a referência. Emissão e vencimento são DATE. Cada transactionDate entra de meia-noite local inicial inclusive até a meia-noite local posterior ao fim exclusive.
- Valores monetários são strings decimais com duas casas. Contadores são inteiros. Sem dados, indicadores valem zero, rows fica vazio e as séries continuam preenchidas. pagination contém page (1), limit (20, máximo 100), total e totalPages (zero sem registros). Totais incluem todas as páginas. Páginas posteriores ao fim mantêm totais.
- Erros trazem error em português e podem incluir details na validação. HTTP 400 para header de empresa ausente, período ou filtro inválido, desconhecido, incompatível ou repetido. 401 para autenticação ausente ou inválida, 403 para perfil bloqueado, 404 para empresa ou cadastro inacessível ou inexistente, 409 para inconsistência detectada e 500 genérico para falha interna. companyId é proibido como parâmetro ou no corpo.

### Interpretação dos campos

**Posição atual.** Cada direção de currentPosition contém entryCount e originalAmount dos não cancelados, settledAmount líquido atual, pendingAmount, overdueAmount, dueTodayAmount, futureAmount, openCount, partiallySettledCount, settledCount, overdueCount, dueTodayCount, cancelledCount e cancelledAmount original. Somente categoryId e origin filtram este bloco. Apenas OPEN e PARTIALLY_SETTLED com diferença positiva entre originalAmount e settledAmount geram pendência. Vencido exige dueDate anterior a hoje. Cada parcela vale um título. O grupo nunca entra na soma.

**Movimentos.** O período do resumo afeta apenas realized. O mesmo contrato vale para totals, cada período do fluxo realizado e cada conta. settlementCount e reversalCount somam transactionCount. Para RECEIVABLE, SETTLEMENT gera grossReceipts e REVERSAL gera receiptReversals. Para PAYABLE, geram grossPayments e paymentReversals, respectivamente.

```text
netReceipts = grossReceipts - receiptReversals
netPayments = grossPayments - paymentReversals
inflows = grossReceipts + paymentReversals
outflows = grossPayments + receiptReversals
netResult = inflows - outflows = netReceipts - netPayments
```

Cada estorno integral entra na sua própria data. O original permanece no dia da liquidação mesmo se o título foi reaberto ou cancelado. Líquidos podem ser negativos. Esses indicadores medem movimentação financeira registrada. Não há cálculo de lucro, saldo bancário, caixa físico ou integração automática com vendas e compras.

**Pendências.** receivable e payable somam saldos atuais por vencimento, netResult é receivable menos payable e entryCount conta títulos. priorOverdue considera vencimentos anteriores tanto ao início quanto a hoje, fora dos totais e da série. Consultar o passado mostra o que continua pendente hoje. Não há reconstrução histórica nem atribuição de conta ou meio de pagamento futuro.

**Séries.** Cada item de series acrescenta period (YYYY-MM-DD ou YYYY-MM) e cumulativeNetResult aos indicadores correspondentes. O acumulado começa em zero antes do primeiro item. Dias e meses sem eventos conservam o acumulado. Meses parciais respeitam as datas solicitadas.

**Títulos próximos.** Cada item de rows traz id, type, origin, description, category, customer, supplier, dueDate, originalAmount, settledAmount, pendingAmount, status, installmentGroupId, installmentNumber e daysUntilDue. Os cadastros relacionados trazem id e name. Contatos e grupo podem ser nulos. Ordenação crescente por dueDate e id.

**Catálogos.** Cada item de rows traz id, name, type e active atuais. Contas com movimentos vêm por nome e ID. Categorias com emissão ou movimento vêm por tipo, nome e ID. A categoria atual classifica todo o histórico vinculado. Não há versões anteriores do nome ou da classificação. Cada categoria e cada direção em totals incluem dois blocos.

- issued seleciona por issueDate. issuedCount inclui cancelados. cancelledCount e cancelledAmount os destacam. originalAmount exclui cancelados. settledAmount e pendingAmount refletem a situação atual dos selecionados.
- realized seleciona por transactionDate. grossAmount menos reversedAmount resulta em netAmount na direção da categoria. settlementCount e reversalCount contam os eventos.

### Homologação da Etapa 8 no Insomnia

**22 de 22 cenários aprovados (100%), zero reprovações.** O responsável pelo projeto validou os cenários 1 a 17 pelos JSONs do Insomnia, sem confirmação explícita de todos os códigos HTTP. A evidência de perfis do item 20.3 veio da suíte automatizada.

| Nº | Cenário | Resultado | Evidência |
|---|---|---|---|
| 01 | Estado inicial do caixa físico | APROVADO | Sessão fechada usada como referência |
| 02 | Consulta de contas a pagar | APROVADO | Títulos e saldos a pagar |
| 03 | Consulta de contas a receber | APROVADO | Títulos e saldos a receber |
| 04 | Histórico de pagamentos | APROVADO | Liquidações e estornos |
| 05 | Histórico de recebimentos | APROVADO | Liquidações e estornos |
| 06 | Resumo financeiro padrão | APROVADO | Posição atual e realizado |
| 07 | Resumo financeiro por período | APROVADO | Totais conciliados com os históricos |
| 08 | Fluxo realizado diário | APROVADO | Acumulado de R$ 193,32 |
| 09 | Fluxo realizado mensal | APROVADO | Mesmo resultado de dezembro |
| 10 | Fluxo projetado padrão | APROVADO | Pendências por vencimento |
| 11 | Fluxo projetado mensal | APROVADO | Seis títulos de janeiro a março |
| 12 | Vencimentos do dia | APROVADO | Consulta com days=0 |
| 13 | Próximos vencimentos e paginação | APROVADO | Primeira página e totais gerais. Segunda página sem consulta manual |
| 14 | Relatório por categorias | APROVADO | PAYABLE e RECEIVABLE separados, emissão e realização nos respectivos períodos |
| 15 | Relatório por contas financeiras | APROVADO | Agrupamento por conta e exclusão de movimentos fora do período |
| 16 | Filtros por conta e método de pagamento | APROVADO | PIX, CASH sem registros e conta sem movimentos |
| 17 | Filtros por categoria e origem | APROVADO | Categoria, MANUAL e PURCHASE vazio, antes da implementação da Etapa 9 |
| 18 | Rejeição de filtros incompatíveis | APROVADO | HTTP 400 |
| 19 | Rejeição de período inválido | APROVADO | HTTP 400 |
| 20 | Autenticação e permissões | APROVADO | 20.1 HTTP 401, 20.2 HTTP 400 e 20.3 automatizado |
| 21 | Isolamento multiempresa | APROVADO | 21.1 HTTP 200 e 21.2 HTTP 404 |
| 22 | Regressão do caixa físico | APROVADO | HTTP 200, mesma sessão do cenário 1 |

#### Posição atual homologada

| Indicador | A pagar | A receber |
|---|---:|---:|
| Títulos não cancelados | 4 | 4 |
| Valor original | R$ 1.100,00 | R$ 600,00 |
| Liquidado líquido | R$ 140,00 | R$ 333,32 |
| Pendente | R$ 960,00 | R$ 266,68 |
| Vencido | R$ 0,00 | R$ 0,00 |
| Abertos | 2 | 2 |
| Parcialmente liquidados | 2 | 0 |
| Totalmente liquidados | 0 | 2 |
| Cancelados | 3 | 1 |
| Original cancelado | R$ 660,25 | R$ 360,25 |

A base manual não continha títulos efetivamente vencidos. A suíte automatizada cobriu esse caso.

#### Realizado de 01/12/2026 a 28/12/2026

As 10 liquidações e os 6 estornos somaram 16 transações. A conferência em reais reproduziu os históricos individuais.

| Indicador | Cálculo | Total |
|---|---|---:|
| Recebimentos líquidos | 600,00 brutos − 266,68 estornados | R$ 333,32 |
| Pagamentos líquidos | 473,33 brutos − 333,33 estornados | R$ 140,00 |
| Entradas | 600,00 + 333,33 | R$ 933,33 |
| Saídas | 473,33 + 266,68 | R$ 740,01 |
| Resultado líquido | 933,33 − 740,01 = 333,32 − 140,00 | R$ 193,32 |

| Dia de dezembro | Entradas | Saídas | Resultado |
|---|---:|---:|---:|
| 25 | R$ 0,00 | R$ 0,00 | R$ 0,00 |
| 26 | R$ 200,00 | R$ 240,00 | −R$ 40,00 |
| 27 | R$ 733,33 | R$ 500,01 | R$ 233,32 |
| 28 | R$ 0,00 | R$ 0,00 | R$ 0,00 |

O acumulado diário de R$ 193,32 coincide com o resultado mensal.

#### Projeção de 01/01/2027 a 31/03/2027

| Mês | A receber | A pagar | Resultado |
|---|---:|---:|---:|
| Janeiro | R$ 100,00 | R$ 293,33 | −R$ 193,33 |
| Fevereiro | R$ 0,00 | R$ 333,33 | −R$ 333,33 |
| Março | R$ 166,68 | R$ 333,34 | −R$ 166,66 |
| Total de seis títulos | R$ 266,68 | R$ 960,00 | −R$ 693,32 |

Em `GET /api/financial/upcoming-due?days=90&page=1&limit=2`, a primeira página trouxe dois dos quatro títulos em duas páginas. Os totais dos quatro foram R$ 100,00 a receber, R$ 626,66 a pagar e −R$ 526,66 líquidos. O intervalo de 90 dias difere do trimestre completo. Realizado e projeção medem fluxos distintos, sem representar saldo bancário ou numerário do caixa.

#### Acesso e isolamento

- 20.1. Sem Authorization, HTTP 401 com `{"error":"Token de autenticação ausente ou em formato inválido."}`.
- 20.2. Sem x-company-id em sessão autenticada, HTTP 400 com `{"error":"O cabeçalho x-company-id é obrigatório para identificar a empresa."}`.
- 20.3. A automação verificou acesso de OWNER, ADMIN e MANAGER e bloqueio de CASHIER e EMPLOYEE nas seis consultas. Não houve repetição manual dessa matriz.
- 21.1. O Mercadinho São José Atualizado (A) tinha títulos e movimentos. O resumo da Empresa B - Homologação Financeira (B), sem registros, retornou HTTP 200 com os 40 indicadores zerados e nenhum dado de A.
- 21.2. Uma categoria de A no contexto de B retornou HTTP 404 com `{"error":"Cadastro não encontrado ou sem acesso."}`. A conclusão de isolamento se limita aos cenários verificados.

#### Caixa físico antes e depois

A comparação dos cenários 1 e 22 em `GET /api/cash/sessions` mostrou a mesma sessão. A consulta final retornou HTTP 200.

| Campo | Antes | Depois |
|---|---:|---:|
| Caixa | Caixa 01 | Caixa 01 |
| Estado | CLOSED | CLOSED |
| Abertura | R$ 100,00 | R$ 100,00 |
| Fechamento esperado | R$ 181,80 | R$ 181,80 |
| Fechamento informado | R$ 180,00 | R$ 180,00 |
| Diferença | −R$ 1,80 | −R$ 1,80 |
| Sessões | 1 | 1 |

Identificadores, responsáveis, datas, horários, observações, cadastro do caixa e paginação também coincidiram. A diferença preexistente de −R$ 1,80 permaneceu sem correção retroativa. A comparação abrangeu a resposta consultada, sem auditoria integral do banco.

### Consistência, desempenho e limites

As consultas usam SQL parametrizado e RepeatableRead somente leitura. O resumo compara o liquidado de cada título selecionado ao líquido de seu histórico integral dentro do mesmo snapshot. Essa conferência independe do período e responde 409 em caso de divergência, sem reparo automático. Os demais relatórios trabalham com as fontes indicadas em seus contratos e não executam uma auditoria integral. Os totais por categoria e conta usam GROUPING SETS. As janelas de ordenação paginam cadastros depois de consolidar. Veja a [arquitetura](ARCHITECTURE.md#relatórios-financeiros-da-etapa-8).

No PostgreSQL 18 descartável, EXPLAIN ANALYZE com BUFFERS mostrou HashAggregate nas movimentações, GroupAggregate na projeção e WindowAgg nos catálogos. Houve varreduras sequenciais de tabelas financeiras pequenas. A conferência do histórico usou os índices FinancialEntry_companyId_id_key e FinancialTransaction_original_key. A página de vencimentos usou índices compostos de cliente e fornecedor. Os planos representam uma amostra funcional pequena, com dados de teste, sem garantia de latência em produção.

O [planejamento](ROADMAP.md#próximas-tarefas--financeiro) prevê a [Etapa 9](#etapa-9) para compras. A integração de vendas a prazo está na [Etapa 10](#etapa-10). Caixa físico (11) continua pendente.

Na Etapa 12, medir o custo da conferência de grandes históricos do resumo, volumes elevados de títulos, transações e parcelamentos, agregações por empresa, ordenação dos catálogos, páginas profundas e períodos de 366 dias. Avaliar memória, planos e latência sob concorrência com cardinalidade realista antes de propor índices. O snapshot vale por requisição. Uma liquidação entre duas páginas pode mudar a composição da segunda.

### Validação automatizada da Etapa 8

O encerramento documental repetiu o build, a validação Prisma e a tipagem estrita dos testes. A suíte completa não foi repetida. Os resultados a seguir são da implementação. Nos cinco arquivos de teste da [rodada integrada](#verificação-automatizada-da-etapa-5), as quatro flags estavam habilitadas. A regressão levou 227,734 s. Foram 285 casos anteriores e 23 novos em [financialReportCases.ts](../api/tests/financialReportCases.ts), num total de 308 individuais aprovados. O Node registrou 311 resultados com três agrupadores. Nenhuma falha, cancelamento ou teste ignorado.

Passaram o build, a verificação estrita dos testes e a validação Prisma. O diff de estrutura do banco temporário principal ficou vazio. Os três bancos descartáveis apresentaram nove migrations, 13 CHECKs financeiros, índice de categoria normalizada, gatilho de imutabilidade ativo, CashSession_one_open e CashMovement_positive. Os testes exercitaram autenticação, isolamento, filtros, valores negativos, centavos, reversões entre períodos, concorrência e preservação dos dados. A amostra concorrente verifica a coerência das respostas observadas sem forçar a ordem de execução interna.

### Respostas HTTP da Etapa 8

Amostras completas do cenário fictício na regressão integrada, com quatro liquidações e dois estornos integrais. Os recebimentos foram de 500,00 e 100,00, com estorno de 100,00. Os pagamentos foram de 350,00 e 50,00, com estorno de 50,00. Estes valores não representam dados de desenvolvimento.

`GET /api/financial/summary?startDate=2026-12-28&endDate=2026-12-29` — HTTP 200

```json
{
  "period": {
    "startDate": "2026-12-28",
    "endDate": "2026-12-29"
  },
  "referenceDate": "2026-12-28",
  "generatedAt": "2026-12-28T17:18:29.382Z",
  "timeZone": "America/Fortaleza",
  "currentPosition": {
    "PAYABLE": {
      "entryCount": 1,
      "originalAmount": "800.00",
      "settledAmount": "350.00",
      "pendingAmount": "450.00",
      "overdueAmount": "0.00",
      "dueTodayAmount": "0.00",
      "futureAmount": "450.00",
      "openCount": 0,
      "partiallySettledCount": 1,
      "settledCount": 0,
      "overdueCount": 0,
      "dueTodayCount": 0,
      "cancelledCount": 0,
      "cancelledAmount": "0.00"
    },
    "RECEIVABLE": {
      "entryCount": 1,
      "originalAmount": "1000.00",
      "settledAmount": "500.00",
      "pendingAmount": "500.00",
      "overdueAmount": "0.00",
      "dueTodayAmount": "500.00",
      "futureAmount": "0.00",
      "openCount": 0,
      "partiallySettledCount": 1,
      "settledCount": 0,
      "overdueCount": 0,
      "dueTodayCount": 1,
      "cancelledCount": 0,
      "cancelledAmount": "0.00"
    }
  },
  "realized": {
    "grossReceipts": "600.00",
    "receiptReversals": "100.00",
    "netReceipts": "500.00",
    "grossPayments": "400.00",
    "paymentReversals": "50.00",
    "netPayments": "350.00",
    "inflows": "650.00",
    "outflows": "500.00",
    "netResult": "150.00",
    "settlementCount": 4,
    "reversalCount": 2,
    "transactionCount": 6
  }
}
```

`GET /api/financial/cash-flow/realized?startDate=2026-12-28&endDate=2026-12-29` — HTTP 200

```json
{
  "period": {
    "startDate": "2026-12-28",
    "endDate": "2026-12-29"
  },
  "referenceDate": "2026-12-28",
  "generatedAt": "2026-12-28T17:18:29.173Z",
  "timeZone": "America/Fortaleza",
  "groupBy": "DAY",
  "totals": {
    "grossReceipts": "600.00",
    "receiptReversals": "100.00",
    "netReceipts": "500.00",
    "grossPayments": "400.00",
    "paymentReversals": "50.00",
    "netPayments": "350.00",
    "inflows": "650.00",
    "outflows": "500.00",
    "netResult": "150.00",
    "settlementCount": 4,
    "reversalCount": 2,
    "transactionCount": 6
  },
  "series": [
    {
      "period": "2026-12-28",
      "grossReceipts": "600.00",
      "receiptReversals": "100.00",
      "netReceipts": "500.00",
      "grossPayments": "400.00",
      "paymentReversals": "50.00",
      "netPayments": "350.00",
      "inflows": "650.00",
      "outflows": "500.00",
      "netResult": "150.00",
      "settlementCount": 4,
      "reversalCount": 2,
      "transactionCount": 6,
      "cumulativeNetResult": "150.00"
    },
    {
      "period": "2026-12-29",
      "grossReceipts": "0.00",
      "receiptReversals": "0.00",
      "netReceipts": "0.00",
      "grossPayments": "0.00",
      "paymentReversals": "0.00",
      "netPayments": "0.00",
      "inflows": "0.00",
      "outflows": "0.00",
      "netResult": "0.00",
      "settlementCount": 0,
      "reversalCount": 0,
      "transactionCount": 0,
      "cumulativeNetResult": "150.00"
    }
  ]
}
```

`GET /api/financial/cash-flow/projected?startDate=2026-12-28&endDate=2026-12-29` — HTTP 200

```json
{
  "period": {
    "startDate": "2026-12-28",
    "endDate": "2026-12-29"
  },
  "referenceDate": "2026-12-28",
  "generatedAt": "2026-12-28T17:18:29.566Z",
  "timeZone": "America/Fortaleza",
  "groupBy": "DAY",
  "totals": {
    "receivable": "500.00",
    "payable": "450.00",
    "netResult": "50.00",
    "entryCount": 2
  },
  "series": [
    {
      "period": "2026-12-28",
      "receivable": "500.00",
      "payable": "0.00",
      "netResult": "500.00",
      "entryCount": 1,
      "cumulativeNetResult": "500.00"
    },
    {
      "period": "2026-12-29",
      "receivable": "0.00",
      "payable": "450.00",
      "netResult": "-450.00",
      "entryCount": 1,
      "cumulativeNetResult": "50.00"
    }
  ],
  "priorOverdue": {
    "receivable": "0.00",
    "payable": "0.00",
    "netResult": "0.00",
    "entryCount": 0
  }
}
```

## Etapa 9

**Etapa 9 oficialmente encerrada.** O módulo financeiro chegou a 10 de 13 etapas concluídas (76,92% por quantidade, sem estimar esforço). O operador decide no recebimento se deve gerar a obrigação. A criação de rascunho e a confirmação não criam títulos. A integração utiliza duas rotas existentes e mantém os 42 endpoints financeiros. Não há migração, geração retroativa, pagamento automático, devolução ou movimentação do caixa físico.

### Contrato de recebimento

`PATCH /api/purchases/:id/receive` exige sessão Bearer e x-company-id, sem query. Use Content-Type application/json quando enviar corpo. OWNER, ADMIN e MANAGER continuam autorizados no fluxo tradicional. A geração requer também escrita financeira, restrita a OWNER e ADMIN. CASHIER e EMPLOYEE não recebem compras.

- Tradicional, sem chave obrigatória. Omita o corpo, envie `{}` ou `{"financial":{"generatePayable":false}}`. O fornecedor inativo continua sujeito ao comportamento comercial anterior. Um segundo recebimento retorna 409.
- Integrado, com Idempotency-Key de 1 a 128 caracteres em `[a-zA-Z0-9._:-]`. Exige fornecedor ativo da própria compra e categoria ativa PAYABLE da empresa. O corpo abaixo gera três parcelas. Para gerar um único título use installmentCount igual a 1.

```json
{
  "financial": {
    "generatePayable": true,
    "categoryId": "<id da categoria PAYABLE>",
    "issueDate": "2026-12-28",
    "firstDueDate": "2027-01-31",
    "installmentCount": 3,
    "notes": "Compra de mercadorias"
  }
}
```

Com geração habilitada, apenas notes é opcional. Aceita null ou texto de 1 a 2.000 caracteres após remoção dos espaços nas extremidades. As datas civis YYYY-MM-DD devem existir, o primeiro vencimento deve ser igual ou posterior à emissão e o último deve caber no ano 9999. A quantidade é um inteiro de 1 a 120. Com geração desabilitada, o objeto financial aceita apenas generatePayable. Campos adicionais são rejeitados, inclusive valores, status, origem, responsáveis e IDs de empresa, fornecedor, compra, títulos ou grupo.

A resposta HTTP 200 mantém o contrato comercial. Exemplo abreviado para compra com um item, omitindo os demais campos do objeto purchase.

```json
{
  "message": "Compra recebida e estoque atualizado com sucesso.",
  "purchase": {"id": "<id da compra>", "status": "RECEIVED", "total": "1000"},
  "stockMovementsCount": 1
}
```

| HTTP | Condição |
|---|---|
| 200 | Recebimento ou reenvio integrado equivalente |
| 400 | Dados, chave obrigatória ou período inválidos, empresa não informada, DRAFT, CANCELLED, compra sem itens, produto inativo, valor insuficiente ou inválido |
| 401 | Sessão ausente ou inválida |
| 403 | Perfil sem permissão |
| 404 | Empresa, compra, produto, fornecedor ou categoria inexistente ou sem acesso |
| 409 | Compra recebida com nova chave, chave divergente, entradas ou títulos preexistentes, categoria inativa ou incompatível, fornecedor inativo ou histórico da reserva inconsistente |
| 500 | Falha interna com mensagem genérica e rollback das escritas transacionais |

Exemplo de conflito por chave divergente, HTTP 409.

```json
{"error":"Chave já utilizada com dados diferentes."}
```

### Valores, vínculos e reenvio

O total persistido pelo backend inclui itens calculados em Decimal, descontos por item e geral e despesas adicionais. Cada título requer ao menos um centavo. O agendamento da Etapa 7 distribui os centavos inteiros e deixa o resíduo na última parcela. Para R$ 1.000,00 no exemplo acima, vencem R$ 333,33 em 31/01/2027, R$ 333,33 em 28/02/2027 e R$ 333,34 em 31/03/2027. O dia original volta a ser usado após um mês curto.

Cada título nasce PAYABLE, PURCHASE, OPEN, liquidado zero, com descrição “Compra ” seguida do ID, categoria, fornecedor da compra e usuário autenticado. A parcela única é a de número 1 e fica sem grupo. Duas ou mais compartilham um grupo PURCHASE e numeração a partir de 1. O grupo não acrescenta um título. A [transação de recebimento](ARCHITECTURE.md#recebimento-integrado-da-etapa-9) inclui todos os efeitos de estoque e financeiros.

A reserva FinancialRequest usa empresa, operação `purchase.receive.financial` e chave. O fingerprint cobre empresa, operação, compra e configuração habilitada normalizada, inclusive datas, categoria, quantidade e observações. O reenvio autorizado com dados equivalentes consulta novamente a compra e informa a quantidade original de itens movimentados. Cadastros relacionados podem refletir alterações posteriores. Não há cópia congelada da resposta. Falhas revertem a reserva. Use a mesma chave nas tentativas da mesma operação. A chave não protege o recebimento tradicional.

### Consulta e operações posteriores

`GET /api/financial/payables?purchaseId=<id>&origin=PURCHASE&page=1&limit=20` aceita o ID da compra em formato CUID ou UUID. origin é opcional e deve ser PURCHASE se informado com purchaseId. OWNER, ADMIN e MANAGER consultam a lista sem chave. A paginação mantém o limite de 100 por página. A consulta filtra por empresa e compra, retornando 200 e lista vazia para ID bem formado sem títulos visíveis. O filtro não se aplica às rotas de grupos ou recebíveis.

Exemplo parcial de título na lista payables para parcela única.

```json
{
  "purchaseId": "<id da compra>",
  "origin": "PURCHASE",
  "type": "PAYABLE",
  "installmentGroupId": null,
  "installmentNumber": 1,
  "originalAmount": "1000.00",
  "settledAmount": "0.00",
  "remainingAmount": "1000.00",
  "dueDate": "2027-01-31",
  "status": "OPEN"
}
```

Títulos comerciais e grupos de compra não admitem edição ou cancelamento manual. Os endpoints usuais de liquidação, histórico e estorno preservam compra, estoque e vínculos. A geração aumenta as obrigações pendentes, sem FinancialTransaction. Os seis relatórios da [Etapa 8](#etapa-8) aceitam origin=PURCHASE. A emissão usa issueDate, a projeção e próximos vencimentos usam dueDate e saldo pendente, e a realização usa a data da transação em America/Fortaleza. Pagamento é saída e seu estorno integral é entrada na conta original. A posição do resumo independe do intervalo. O filtro por origem inclui todas as compras visíveis, portanto compare deltas com uma referência inicial.

### Homologação funcional da Etapa 9

**33 de 33 cenários aprovados (100%), sem falha funcional identificada.** O responsável pelo projeto executou a homologação no Insomnia. A automação complementou a verificação dos perfis, da concorrência, do rollback e de condições internas. Os dados abaixo são registros de desenvolvimento fornecidos na homologação. Não representam operações comerciais reais nem uma nova consulta ao banco.

| Cenário | Descrição | Resultado |
|---|---|---|
| 01 | Estado inicial do caixa físico | Aprovado |
| 02 | Estado inicial do estoque | Aprovado |
| 03 | Compras existentes | Aprovado |
| 04 | Posição financeira inicial | Aprovado |
| 05 | Criação de compra tradicional | Aprovado |
| 06 | Confirmação da compra tradicional | Aprovado |
| 07 | Recebimento sem integração financeira | Aprovado |
| 08 | Estoque atualizado sem geração de títulos | Aprovado |
| 09 | Criação de compra com título único | Aprovado |
| 10 | Confirmação da compra com título único | Aprovado |
| 11 | Recebimento integrado com título único | Aprovado |
| 12 | Consulta do título financeiro gerado | Aprovado |
| 13 | Atualização do estoque | Aprovado |
| 14 | Repetição idempotente do recebimento | Aprovado |
| 15 | Bloqueio de recebimento duplicado | Aprovado |
| 16 | Criação de compra parcelada | Aprovado |
| 17 | Confirmação da compra parcelada | Aprovado |
| 18 | Recebimento integrado com três parcelas | Aprovado |
| 19 | Consulta das parcelas e do grupo | Aprovado |
| 20 | Rejeição de categoria financeira incompatível | Aprovado |
| 21 | Preservação dos dados após rejeição | Aprovado |
| 22 | Liquidação parcial | Aprovado |
| 23 | Liquidação complementar | Aprovado |
| 24 | Estorno da liquidação complementar | Aprovado |
| 25 | Bloqueio de edição manual | Aprovado |
| 26 | Bloqueio de cancelamento manual | Aprovado |
| 27 | Resumo financeiro | Aprovado |
| 28 | Fluxo projetado e próximos vencimentos | Aprovado |
| 29 | Fluxo financeiro realizado | Aprovado |
| 30 | Relatórios por categorias e contas | Aprovado |
| 31 | Autenticação e permissões | Aprovado |
| 32 | Isolamento multiempresa | Aprovado |
| 33 | Integridade final da sessão do caixa físico | Aprovado |

#### Compras e estoque

Cada compra totalizou R$ 1.000,00. T, U e G terminaram em RECEIVED, com duas unidades de arroz e `stockMovementsCount` igual a 1 por recebimento.

- **T** seguiu o fluxo tradicional sem títulos.
- **U** gerou um PAYABLE de origem PURCHASE com vencimento em 15/01/2027. A repetição com a mesma chave teve sucesso sem duplicação. Uma nova chave retornou 409. Após liquidações de R$ 400,00 e R$ 600,00 e estorno integral da segunda, o título ficou PARTIALLY_SETTLED, com R$ 400,00 líquidos e R$ 600,00 pendentes.
- **G** gerou um grupo PURCHASE e três títulos PAYABLE em OPEN. A edição e o cancelamento manuais da primeira parcela retornaram 409. Próximos vencimentos confirmou depois os principais campos dessa parcela.
- **N** permaneceu PENDING, sem títulos ou alteração indevida de estoque observada. A categoria RECEIVABLE produziu HTTP 409 com a mensagem “Selecione uma categoria ativa de contas a pagar.”

| Parcela de G | Valor | Vencimento |
|---|---:|---|
| 1 | R$ 333,33 | 31/01/2027 |
| 2 | R$ 333,33 | 28/02/2027 |
| 3 | R$ 333,34 | 31/03/2027 |
| Total | R$ 1.000,00 | |

O arroz passou de 27 para 33 unidades, acréscimo compatível com os três recebimentos. O óleo de soja permaneceu com 7. Os preços cadastrados de custo e venda permaneceram iguais. A conferência manual não auditou individualmente todos os movimentos de estoque.

#### Posição consolidada da empresa A

| Indicador | A pagar | A receber |
|---|---:|---:|
| Títulos não cancelados | 8 | 4 |
| Original não cancelado | R$ 3.100,00 | R$ 600,00 |
| Liquidado | R$ 540,00 | R$ 333,32 |
| Pendente | R$ 2.560,00 | R$ 266,68 |
| OPEN | 5 | 2 |
| PARTIALLY_SETTLED | 3 | 0 |
| SETTLED | 0 | 2 |
| Cancelados | 3 | 1 |
| Valor cancelado | R$ 660,25 | R$ 360,25 |

#### Realizado e relatórios

As compras geraram quatro títulos e um grupo. Dos R$ 2.000,00 originais, restaram R$ 1.600,00 pendentes. A coluna PURCHASE corresponde ao fluxo de 28/12/2026. A coluna consolidada reproduz o resumo da empresa A observado na homologação.

| Indicador | PURCHASE | Consolidado da empresa A |
|---|---:|---:|
| Recebimentos brutos | R$ 0,00 | R$ 600,00 |
| Estornos de recebimentos | R$ 0,00 | R$ 266,68 |
| Recebimentos líquidos | R$ 0,00 | R$ 333,32 |
| Pagamentos brutos | R$ 1.000,00 | R$ 1.473,33 |
| Estornos de pagamentos | R$ 600,00 | R$ 933,33 |
| Pagamentos líquidos | R$ 400,00 | R$ 540,00 |
| Entradas | R$ 600,00 | R$ 1.533,33 |
| Saídas | R$ 1.000,00 | R$ 1.740,01 |
| Resultado líquido | −R$ 400,00 | −R$ 206,68 |
| Liquidações | 2 | 12 |
| Estornos | 1 | 7 |
| Transações | 3 | 19 |

- **Projeção PURCHASE de 01/01 a 31/03/2027.** Janeiro concentrou R$ 933,33, fevereiro R$ 333,33 e março R$ 333,34 a pagar. Os quatro títulos somaram R$ 1.600,00, com resultado projetado de −R$ 1.600,00 e sem vencidos anteriores.
- **Próximos vencimentos.** Em 28/12/2026, a janela de 90 dias até 28/03/2027 trouxe três títulos em ordem crescente, totalizando R$ 1.266,66. O vencimento da terceira parcela de G ficou fora da janela, em 31/03/2027.
- **Categorias.** A única categoria, Energia elétrica mensal, foi usada exclusivamente para homologação técnica. Quatro títulos emitidos somaram R$ 2.000,00 originais, R$ 400,00 liquidados e R$ 1.600,00 pendentes. Todos os indicadores RECEIVABLE ficaram zerados.
- **Contas.** A única conta retornada, Conta bancária operacional, estava ativa e era do tipo BANK. Os pagamentos brutos de R$ 1.000,00 e estornos de R$ 600,00 resultaram em −R$ 400,00.

#### Segurança, caixa e limites das evidências

Sem autenticação houve HTTP 401 e sem x-company-id houve HTTP 400. No contexto da empresa B, a listagem de títulos da empresa A retornou 200 com lista vazia. A consulta direta do teste 32.2 retornou 404 e “Título não encontrado ou sem acesso.” A redação diferiu da previsão e manteve a proteção esperada.

A matriz de permissões, verificada com apoio da automação, permite a OWNER e ADMIN o recebimento integrado, o tradicional e a leitura financeira. MANAGER pode receber sem integração e consultar títulos. CASHIER e EMPLOYEE ficam bloqueados nas três operações. Não se atribui à execução manual a cobertura de todos os perfis.

| GET /api/cash/sessions | Cenário 01 | Cenário 33 |
|---|---:|---:|
| Sessões | 1 | 1 |
| Status | CLOSED | CLOSED |
| openingAmount | 100 | 100 |
| closingAmount | 180 | 180 |
| expectedClosingAmount | 181.8 | 181.8 |
| difference | -1.8 | -1.8 |

As respostas também coincidiram em IDs, datas, observações, responsáveis e cadastro do caixa. A comparação se limitou às respostas do endpoint de sessões. Não houve auditoria manual de todas as tabelas do caixa.

Os testes **21.2, 30.2 e 33** foram aprovados pelos JSONs retornados, sem informação explícita dos respectivos códigos HTTP. A aprovação funcional não certifica integralmente a segurança ou a prontidão para produção. A implementação seguinte está na [Etapa 10](#etapa-10). A integração com caixa físico permanece na Etapa 11. Desempenho, concorrência em escala e revisão de planos e índices permanecem na Etapa 12.

### Insomnia — homologação da Etapa 9

O roteiro abaixo preserva as condições e os códigos esperados para reprodução. Os resultados efetivamente observados estão na [homologação funcional](#homologação-funcional-da-etapa-9).

Roteiro para o responsável pelo projeto. Execute uma requisição por vez em empresa de homologação, com dados exclusivos e sem operações paralelas. Recebimentos bem-sucedidos deixam estoque, movimentos e compras definitivos. Não há exclusão nem desfazimento de recebimento neste roteiro.

**Convenções para todas as linhas**

- Prefixe cada caminho com `http://localhost:3333/api/`. F significa `financial`, P significa `purchases`. Substitua os símbolos pelos IDs reais. Use Authorization com Bearer da sessão OWNER ou ADMIN e x-company-id da empresa A. Com corpo, inclua Content-Type application/json.
- Em “Corpo / chave”, o traço indica ausência. Cada K é um valor novo de Idempotency-Key, salvo reenvio explícito. Não envie corpo nos GET. Omitir chave em PATCH de confirmação e recebimento tradicional.
- Selecione produto ativo X de saldo S, fornecedor ativo Z, categoria ativa PAYABLE C, categoria RECEIVABLE R e conta ativa B da empresa A. Reserve também empresa D acessível, com categoria PAYABLE própria, e sessões de outros perfis se disponíveis. Consulte `GET products`, `GET suppliers`, `GET F/categories` e `GET F/accounts` se precisar dos IDs. Exija 200 e confira empresa e situação.
- Escolha datas civis I (hoje em Fortaleza), V (hoje ou até 30 dias à frente) e J (dia 31 de janeiro futuro, posterior a I). Use E como 31 de março do ano de J. Faça as baixas e estorno no mesmo dia I ou ajuste as consultas por período. Guarde os resultados antes de avançar.
- Cada linha depende das anteriores. Todos os GET e erros devem preservar o estado. Criação e confirmação não alteram estoque nem financeiro. Nenhum passo pode alterar caixa físico, vendas ou compras alheias. Após a última entrada, o saldo deve permanecer S + 6. Se algum perfil ou empresa estiver indisponível, registre a pendência sem alterar permissões no banco.

**Corpos reutilizáveis**. Substitua as letras dentro das strings. Cada nova compra usa o mesmo modelo A1 e recebe ID próprio.

```json
{
  "supplierId": "Z",
  "discount": 2,
  "additionalExpenses": 3,
  "items": [{"productId": "X", "quantity": 2, "unitCost": 500, "discount": 1}]
}
```

| Código | Corpo JSON |
|---|---|
| U1 | `{"financial":{"generatePayable":true,"categoryId":"C","issueDate":"I","firstDueDate":"V","installmentCount":1,"notes":"Homologação única"}}` |
| G3 | `{"financial":{"generatePayable":true,"categoryId":"C","issueDate":"I","firstDueDate":"J","installmentCount":3,"notes":"Homologação parcelada"}}` |
| INV | U1 com R no lugar de C |
| BA | `{"amount":"400.00","financialAccountId":"B","paymentMethod":"PIX"}` |
| BB | `{"amount":"600.00","financialAccountId":"B","paymentMethod":"PIX"}` |
| MOT | `{"reason":"Homologação da compra"}` |

| Nº | Método e caminho | Corpo / chave | HTTP e conferência |
|---|---|---|---|
| 1 | GET cash/sessions?page=1&limit=20 | — / — | 200. Guarde sessões, estados, responsáveis, valores e paginação. |
| 2 | GET products/X | — / — | 200. Anote S. Consulte também GET stock/products/X/movements e guarde a contagem inicial. |
| 3 | GET P?page=1&limit=20 | — / — | 200. Registre compras antigas para comparação. |
| 4 | GET F/summary?origin=PURCHASE&startDate=I&endDate=I | — / — | 200. Guarde posição e realizado. Registre também a referência dos GET dos passos 28 a 30. |
| 5 | POST P | A1 / — | 201. Guarde ID T, DRAFT, subtotal 999 e total 1000. |
| 6 | PATCH P/T/confirm | — / — | 200. PENDING, X ainda em S. |
| 7 | PATCH P/T/receive | — / — | 200. RECEIVED e stockMovementsCount igual a 1. |
| 8 | GET F/payables?purchaseId=T | — / — | 200. Lista vazia. Repita o passo 2 e confira S + 2 e uma entrada. |
| 9 | POST P | A1 / — | 201. Guarde ID U de outro DRAFT. |
| 10 | PATCH P/U/confirm | — / — | 200. PENDING. GET F/payables?purchaseId=U ainda vazio. |
| 11 | PATCH P/U/receive | U1 / K1 | 200. RECEIVED, uma entrada e total 1000. |
| 12 | GET F/payables?purchaseId=U | — / — | 200. Guarde ID L do único título OPEN, PURCHASE, fornecedor Z, categoria C, vencimento V, sem grupo, pendente 1000.00. |
| 13 | GET products/X | — / — | 200. Saldo S + 4. Confira duas entradas adicionais desde 2. |
| 14 | PATCH P/U/receive | U1 / K1 | 200. Reenvio. Repita 12 e 13 e confira IDs, saldo e contagem iguais. |
| 15 | PATCH P/U/receive | U1 / K2 | 409. Repita com G3 e K1 para verificar conflito de dados. Nenhuma nova entrada ou parcela. |
| 16 | POST P | A1 / — | 201. Guarde ID G de outro DRAFT. |
| 17 | PATCH P/G/confirm | — / — | 200. PENDING e saldo S + 4. |
| 18 | PATCH P/G/receive | G3 / K3 | 200. RECEIVED, uma entrada adicional e saldo S + 6. |
| 19 | GET F/payables?purchaseId=G | — / — | 200. Três títulos OPEN de 333.33, 333.33 e 333.34. Confira 31/01, último dia de fevereiro e 31/03. Consulte GET F/payables/installments/ID_DO_GRUPO e confira o mesmo grupo e total 1000.00. |
| 20a | POST P | A1 / — | 201. Guarde ID N exclusivo para o teste negativo. |
| 20b | PATCH P/N/confirm | — / — | 200. PENDING. Guarde estoque e histórico do produto. |
| 20c | PATCH P/N/receive | INV / K4 | 409. Categoria de direção inválida. |
| 21 | GET P/N | — / — | 200. PENDING sem recebimento. GET F/payables?purchaseId=N vazio. Repita 2, confira S + 6 e apenas três entradas desde a referência. Repita 4, pendente +2000 e realizado inalterado. |
| 22 | POST F/payables/L/settlements | BA / K5 | 201. PARTIALLY_SETTLED, liquidado 400.00, pendente 600.00. |
| 23 | POST F/payables/L/settlements | BB / K6 | 201. SETTLED, pendente 0.00. Guarde transaction.id como Q. |
| 24 | POST F/payables/L/transactions/Q/reverse | MOT / K7 | 201. PARTIALLY_SETTLED, pendente 600.00. GET F/payables/L/transactions deve apresentar duas liquidações e um estorno. Compra U permanece RECEIVED. |
| 25 | PUT F/payables/L | `{"originalAmount":"10.00"}` / K8 | 409. Valor original e vínculo preservados. |
| 26 | PATCH F/payables/L/cancel | MOT / K9 | 409. Repita em PATCH F/payables/installments/ID_DO_GRUPO/cancel com MOT e K10. Espere 409 e confira as três parcelas intactas. |
| 27 | GET F/summary?origin=PURCHASE&startDate=I&endDate=I | — / — | 200. Variações em PAYABLE de +2000 originais, +400 líquidos e +1600 pendentes. |
| 28a | GET F/cash-flow/projected?origin=PURCHASE&startDate=J&endDate=E&groupBy=MONTH | — / — | 200. Some 1000 a pagar na série pelas parcelas e mais 600 apenas se V cair no intervalo. |
| 28b | GET F/upcoming-due?origin=PURCHASE&days=90 | — / — | 200. Confira L com saldo 600 e apenas parcelas no intervalo, percorrendo páginas. |
| 29 | GET F/cash-flow/realized?origin=PURCHASE&startDate=I&endDate=I | — / — | 200. Saídas +1000, entradas +600, resultado −400 em relação a 4. |
| 30a | GET F/reports/categories?origin=PURCHASE&categoryId=C&startDate=I&endDate=I | — / — | 200. Quatro títulos adicionais, original +2000 e pagamento líquido +400. |
| 30b | GET F/reports/accounts?origin=PURCHASE&financialAccountId=B&startDate=I&endDate=I | — / — | 200. Compare entradas e saídas com 29. Nenhuma movimentação pela emissão. |
| 31 | PATCH P/N/receive | U1 / K11 | Sem Authorization, 401. Sem x-company-id com autenticação, 400. Com MANAGER, CASHIER e EMPLOYEE vinculados, 403. GET F/payables?purchaseId=U com MANAGER, 200, com CASHIER ou EMPLOYEE, 403. |
| 32 | PATCH P/N/receive | U1 / K12 | Com contexto D, 404. Em A use categoria de D e espere 404. GET F/payables?purchaseId=U em D retorna 200 vazio. Volte a A e repita 21 apenas para N e estoque, ambos inalterados. |
| 33 | GET cash/sessions?page=1&limit=20 | — / — | 200. Compare com 1. Confira também compras antigas e saldo final S + 6. |

O roteiro deixa N pendente para comprovar a falha e preserva os históricos das três compras recebidas. Não realizar limpeza retroativa.

### Validação automatizada da Etapa 9

No encerramento documental passaram novamente o build, a validação Prisma e a tipagem estrita dos testes. Os resultados da suíte integrada são da execução anterior, durante a implementação. Não houve nova execução da suíte no encerramento. Os [33 casos novos](../api/tests/purchaseFinancialCases.ts) rodam sob a proteção da suíte de compras. A execução completa das cinco suítes em PostgreSQL 18 descartável, com quatro flags de integração e arquivos executados em série (`--test-concurrency=1`), aprovou 308 testes anteriores e 33 novos em 196,389 s. Foram 341 individuais e três agrupadores, 344 resultados do Node, zero falhas, ignorados ou cancelados.

As requisições HTTP concorrentes dentro dos casos cobriram chaves iguais, chaves diferentes, disputa com o recebimento tradicional e desativação de categoria. Sete falhas induzidas por gatilhos temporários verificaram rollback no estoque, movimento, título, grupo, segunda parcela, atualização do status e confirmação da reserva. Cada caso conferiu ausência de efeitos parciais e reuso da chave. Também passaram limites monetários, datas, 120 parcelas, permissões, isolamento, pagamentos, estornos e os seis relatórios.

Build, tipagem estrita dos testes e validação Prisma passaram. O diff de schema no banco principal de testes ficou vazio. Nos três bancos temporários foram conferidos histórico de nove migrations, chaves compostas, unicidades de compra/parcela e reserva, 13 CHECKs financeiros, índice de categoria, gatilho de imutabilidade e proteções de caixa. Os testes funcionais não medem desempenho em escala de produção. A homologação funcional foi aprovada nos 33 cenários, com complementação automatizada.

## Etapa 10

**Etapa 10 homologada e concluída em 29/12/2026.**

[Roteiro manual no Insomnia](VENDAS_PRAZO.md). Permanecem 42 endpoints financeiros. Foram ampliadas duas rotas comerciais e uma consulta financeira, sem alteração do schema, migration, novo enum ou dependência.

### Finalizar e consultar

Use autenticação Bearer e x-company-id de vínculo ativo. Envie JSON em `PATCH /api/sales/:id/finalize`. Sem corpo, com `{}` ou com `{"financial":{"generateReceivable":false}}`, a soma aprovada deve continuar igual ao total. Nesse modo não há reserva financeira. Exemplo integrado com Idempotency-Key obrigatória, usando o identificador real da categoria da empresa no lugar de C.

```json
{
  "financial": {
    "generateReceivable": true,
    "categoryId": "C",
    "issueDate": "2026-12-29",
    "firstDueDate": "2027-01-31",
    "installmentCount": 3,
    "notes": "Venda parcelada"
  }
}
```

Somente notes é opcional no plano ativo (nulo ou texto não vazio de até 2000 caracteres após retirar espaços externos). A flag desativada deve vir sozinha. Campos extras, inclusive cliente, empresa, venda, origem, status e valores, são inválidos. As datas civis reais usam YYYY-MM-DD nos anos 0001 a 9999, com primeiro vencimento a partir da emissão e último dentro do limite. O número de parcelas é inteiro de 1 a 120.

O servidor calcula os itens pelo preço cadastrado e quantidade com arredondamento monetário HALF_UP e deduz os descontos por item e geral. Sob trava, usa o total persistido menos os Payment APPROVED em Prisma.Decimal. Não há troco aplicado além do total. O saldo deve ser positivo, até 9.999.999.999,99, com pelo menos um centavo por parcela. Exige-se cliente ativo da própria venda e categoria ativa RECEIVABLE, ambos da empresa autorizada. Não há retroatividade.

Cada FinancialEntry é RECEIVABLE, SALE, OPEN, com descrição `Venda <id>`, autor da sessão autenticada, venda, cliente, categoria, datas e observações. Inicia com settledAmount zero, sem compra, fornecedor ou transação. Com uma parcela, recebe o saldo inteiro, número 1 e grupo nulo. Com várias, há um FinancialInstallmentGroup SALE e somente as parcelas constituem dívida. A divisão em centavos atribui o resto à última. R$ 1.000,00 em três gera 333,33 + 333,33 + 333,34. O exemplo vence em 31/01, 28/02 e 31/03, com o dia original limitado pelo fim de cada mês.

O HTTP 200 mantém message, sale com itens, pagamentos, status COMPLETED e cashSessionId, stockMovementsCount e cashMovementsCount. Uma venda de um produto sem entrada registra um movimento de estoque e zero de caixa. Exige a mesma sessão única aberta do operador. Cada pagamento aprovado real gera SALE_PAYMENT. Somente CASH altera o dinheiro esperado.

`GET /api/financial/receivables?saleId=<id>&origin=SALE&page=1&limit=20` retorna 200 com receivables e pagination (page, limit, total, totalPages). Vale a ordenação anterior. Pode combinar status, customerId, categoryId e intervalos de emissão ou vencimento. Identificador válido sem títulos visíveis retorna lista vazia. Origem incompatível, ID malformado ou uso do filtro em contas a pagar ou na listagem de grupos retorna 400. Use installmentGroupId no detalhe de parcelamento.

### Cancelamento e idempotência

Em `PATCH /api/sales/:id/cancel`, envie por exemplo `{"reason":"Venda lançada em duplicidade","cashRefundConfirmed":false}`. Somente esses dois campos são aceitos. A validação agora rejeita também arrays e propriedades desconhecidas antes ignoradas. Na operação integrada são obrigatórios motivo não vazio (até 2000 caracteres) e Idempotency-Key. A confirmação é booleana e opcional. O cancelamento tradicional mantém motivo e chave opcionais.

A venda concluída repõe estoque uma vez. Todos os títulos precisam estar OPEN, sem saldo liquidado nem qualquer transação, inclusive estornada. O cancelamento preserva originais e grava cancelledAt, cancelledById e cancelReason. O grupo deriva CANCELLED do conjunto de parcelas. Histórico em uma parcela bloqueia tudo com 409. Não há edição ou cancelamento manual de títulos ou grupos SALE.

A confirmação verdadeira exige pagamento CASH, recebimento correspondente, saldo suficiente e sessão original aberta. Falha retorna 409 e desfaz tudo. Sem confirmação, dinheiro recebido continua pendente de devolução. Eletrônicos exigem tratamento separado. Os pagamentos e movimentos originais permanecem. O 200 inclui message, sale, stockRestored, stockMovementsCount, paymentRefundRequired, approvedPaymentsTotal, refundNotice, cashRefundsRegistered, cashSessionWasClosed e electronicRefundRequired.

| Perfil | Finalizar tradicional | Cancelar tradicional concluída | Finalizar ou cancelar integrada | Ler títulos e relatórios |
| --- | --- | --- | --- | --- |
| OWNER, ADMIN | Sim | Sim | Sim | Sim |
| MANAGER | Sim | Sim | Não | Sim |
| CASHIER | Sim | Não | Não | Não |
| EMPLOYEE | Não | Não | Não | Não |

Idempotency-Key aceita 1 a 128 caracteres ASCII entre letras, dígitos, ponto, sublinhado, dois-pontos e hífen. A unicidade é por empresa, operação (sale.finalize.financial ou sale.cancel.financial) e chave. O fingerprint inclui empresa, operação, venda e configuração normalizada. O cancelamento normaliza confirmação ausente para falso. Repetições autorizadas retornam 200 com a venda e os efeitos persistidos, sem recalcular a dívida ou reaplicar movimentos. A resposta reflete o estado atual, inclusive após cancelamento ou fechamento posterior. A mesma chave com outros dados ou outra venda visível dá 409. Outra chave para venda já concluída dá 409. Rollback libera a reserva. A autenticação e o vínculo atuais são verificados em cada requisição.

### Consistência e relatórios

1. runSaleTransaction trava Sale por empresa e ID. Edição e pagamento também serializam nessa linha. Na finalização integrada reserva a chave, confere estado, saídas, itens, pagamentos e saldo. Bloqueia categoria e depois cliente com FOR SHARE na ordem de validateLinks.
2. Trava produtos por ID ordenado, baixa condicionalmente e registra EXIT. Confere a sessão, registra entradas comerciais, emite grupo e títulos e conclui a venda. A reserva confirma no mesmo commit. Qualquer rejeição após gravação lança erro para rollback, preservando os pagamentos anteriores.
3. O cancelamento detecta títulos sob a trava da venda, exige permissão e reserva a chave. Trava FinancialEntry por ID, confere a composição e atualiza condicionalmente todas as parcelas com nova leitura do histórico após a espera. A liquidação trava o mesmo título. Contagem divergente aborta. Seguem produtos em ordem, ENTRY, sessão original, eventual SALE_REFUND e status comercial. A restrição única por empresa, venda e número protege também o título avulso.

Erros trazem error e, em validações, eventualmente details. Entrada, chave, falta de cliente, plano inválido, falta de sessão ou estoque insuficiente dão 400. Autenticação inválida dá 401, perfil insuficiente 403, recurso fora do escopo 404, cliente inativo, categoria incompatível, ambiguidade de sessão e conflitos financeiros 409. Falhas internas dão 500 genérico.

Liquidações e estornos individuais usam a conta financeira e o histórico imutável já existentes. Os seis relatórios aceitam origin=SALE. Emissão usa issueDate, projeção e vencimentos usam o saldo por dueDate, posição separa cancelados e realizado usa a data das transações em America/Fortaleza. O realizado mede recebimentos de títulos menos seus estornos. A entrada comercial fica no caixa, fora do realizado financeiro. Nenhum desses relatórios isoladamente representa todo o faturamento. Não há reabertura de caixa, estorno bancário, análise de crédito nem integração adicional de liquidações com caixa físico.

### Verificações automatizadas da Etapa 10

Em api, após preparar o cluster isolado e os dois bancos vazios conforme a seção de migrations, habilite FINANCIAL_INTEGRATION, FINANCIAL_MIGRATIONS, PURCHASE_INTEGRATION e CASH_INTEGRATION com valor 1 no processo. Execute uma só vez por preparação dos bancos de migrations.

```sh
node --import tsx --test --test-concurrency=1 tests/cash.test.ts tests/purchase.test.ts tests/financial.test.ts tests/financialHttp.test.ts tests/financialMigrations.test.ts
```

Passaram 341 casos anteriores e [31 novos](../api/tests/saleFinancialCases.ts) em 124,800 s. Foram 372 individuais, três agrupadores e 375 registros aprovados, sem falhas, ignorados, pendentes ou cancelados. Build, validação Prisma, tipagem estrita e comparação do schema passaram. Os três bancos temporários tinham nove migrations, 13 CHECKs financeiros, os índices de unicidade da venda/parcela, reserva e categoria, a proteção de sessão aberta, CashMovement_positive e FinancialTransaction_immutable.

Houve concorrência entre finalizações com chaves iguais e distintas, modalidade tradicional, pagamento, edição, cancelamento, desativação de cliente e categoria, disputa de estoque e liquidação contra cancelamento. Doze falhas induzidas no PostgreSQL cobriram baixa, movimento, caixa, grupo, primeiro título, segunda parcela, conclusão da venda, commit da reserva, cancelamento de título, reposição, reembolso físico e atualização do cancelamento. A suíte comparou o estado persistido e repetiu cada operação com a chave original. Nenhum gatilho de ensaio faz parte das migrations.

A execução anterior não mede carga de produção. No encerramento documental, passaram o build TypeScript, a validação Prisma e a tipagem estrita dos testes. Os 372 testes individuais correspondem à implementação anterior, sem nova execução da suíte integrada no encerramento.

### Homologação manual reduzida da Etapa 10

Em 29/12/2026, o responsável pelo projeto aprovou **16 de 16 cenários**. O recorte evitou repetir verificações automatizadas. O [roteiro de 66 passos](VENDAS_PRAZO.md) permanece como referência e não foi executado integralmente. As evidências abaixo foram fornecidas pelo responsável.

| Cenários aprovados | Verificações manuais |
| --- | --- |
| 1 a 4 | Estoque inicial, vendas anteriores, posição financeira inicial e histórico de caixa |
| 5 e 6 | Abertura e consulta do caixa aberto |
| 7 a 10 | Venda tradicional, venda totalmente fiada, parcelamento com entrada e reenvio idempotente |
| 11 a 13 | Liquidação parcial, estorno e cancelamento integrado da venda parcelada |
| 14 a 16 | Estoque final, posição financeira final e conferência e fechamento do caixa |

#### Vendas e estoque

- **Tradicional** — `cmy8zw1w100031lq04o2bniwk`, COMPLETED. Os R$ 25,90 foram pagos integralmente em dinheiro. Houve um movimento de estoque e um de caixa.
- **Totalmente fiada** — `cmy900xvv000d1lq006k65o1w`, COMPLETED. A venda de R$ 51,80 gerou um movimento de estoque, sem pagamento imediato ou movimento de caixa na finalização. O título SALE `cmy9030ta000k1lq0stvxp62t` recebeu R$ 20,00 via Pix bancário. Após o estorno integral dessa liquidação, voltou a OPEN com R$ 51,80 originais, R$ 0,00 liquidados e R$ 51,80 pendentes.
- **Parcelada com entrada** — `cmy90688j000m1lq0tkdmrup6`. Dos R$ 103,60, a entrada em dinheiro foi de R$ 20,00 e o grupo `b81870b8-63b8-4061-9539-cb27abaf72ed` financiou R$ 83,60. O reenvio da finalização com a mesma chave reproduziu a resposta original nesse cenário. O cancelamento integrado devolveu quatro unidades ao estoque e registrou a devolução dos R$ 20,00 no caixa. As parcelas conservaram valores originais, vínculos e dados de auditoria.

| Parcela | Vencimento | Original | Situação final | Pendente |
| --- | --- | ---: | --- | ---: |
| 1 | 31/01/2027 | R$ 27,86 | CANCELLED | R$ 0,00 |
| 2 | 28/02/2027 | R$ 27,86 | CANCELLED | R$ 0,00 |
| 3 | 31/03/2027 | R$ 27,88 | CANCELLED | R$ 0,00 |

O arroz passou de 33 para 30 unidades. O óleo permaneceu com 7 unidades e os preços foram preservados. Os saldos e a consulta das parcelas são compatíveis com ausência de duplicidade. Não houve auditoria independente de todos os movimentos persistidos.

#### Posição financeira consolidada

| Direção | Original não cancelado | Liquidado | Pendente |
| --- | ---: | ---: | ---: |
| A pagar | R$ 3.100,00 | R$ 540,00 | R$ 2.560,00 |
| A receber | R$ 651,80 | R$ 333,32 | R$ 318,48 |

Havia cinco títulos a receber não cancelados e quatro cancelados. Os cancelados somaram R$ 443,85.

| Fluxo realizado | Bruto | Estornos | Líquido |
| --- | ---: | ---: | ---: |
| Recebimentos | R$ 620,00 | R$ 286,68 | R$ 333,32 |
| Pagamentos | R$ 1.473,33 | R$ 933,33 | R$ 540,00 |

As 21 transações incluíram 13 liquidações e 8 estornos. Entradas de R$ 1.553,33 e saídas de R$ 1.760,01 resultaram em −R$ 206,68. A liquidação via Pix e seu estorno aumentaram os totais brutos sem alterar o resultado líquido.

#### Caixa e limites das evidências

A sessão `cmy8zr5c700011lq0hg8zby4v` terminou CLOSED. A abertura de R$ 100,00 mais R$ 45,90 de entradas menos R$ 20,00 de saídas resultou em R$ 125,90 esperados e informados, com diferença de R$ 0,00. Suprimentos e sangrias foram zero. A observação de fechamento foi registrada.

A observação de abertura retornou nula. Foi enviado openingNotes, mas o contrato de POST /api/cash/open recebe notes. O serviço encaminha notes e o modelo grava openingNotes. O código foi preservado. A sessão histórica foi consultada antes da rodada, sem nova leitura após o fechamento da nova sessão.

Nem todas as evidências incluíram códigos HTTP. Os códigos do roteiro são expectativas. Concorrência, rollback, isolamento multiempresa e permissões tiveram cobertura detalhada na automação anterior. A validação geral e os testes de desempenho continuam previstos para a Etapa 12.

## Etapa 11

Etapa 11 concluída em 01/01/2027 com 12/12 cenários manuais aprovados e auditoria local conciliada. O módulo financeiro tem 12 de 13 etapas implementadas e validadas (92,31%). Permanecem 42 endpoints financeiros. Veja as [evidências](FINANCEIRO_CAIXA.md#encerramento). A Etapa 12 não foi iniciada. Consulte o [contrato, procedimento de implantação e roteiro de 12 cenários](FINANCEIRO_CAIXA.md).

A integração é opcional por liquidação. A conta PHYSICAL_CASH exige CASH e cashSessionId da sessão aberta do próprio operador na empresa. O estorno financeiro integral da liquidação individual herda o vínculo físico e exige a sessão original aberta. A conta EXTERNAL_CASH continua fora da gaveta. A entrada comercial de uma venda continua separada das liquidações posteriores de seus títulos.

Nas seções anteriores, as descrições de liquidações sem efeitos físicos continuam válidas para as contas externas. Esta etapa amplia os dois POST de liquidação, os dois POST de estorno e os dois GET de histórico. A criação e a filtragem de contas aceitam PHYSICAL_CASH. Os relatórios continuam agregando apenas eventos financeiros. A nova migration incremental é necessária antes do uso da versão atual da API.

### Validação automatizada da Etapa 11

A execução sequencial das cinco suítes em PostgreSQL 18 descartável aprovou os 372 testes individuais anteriores e [24 novos](../api/tests/financialCashCases.ts). Foram 396 individuais e três agrupadores, totalizando 399 registros aprovados em 195,299 s, sem falhas, cancelamentos ou ignorados. As requisições concorrentes dentro dos testes disputaram título, chave, saldo, estorno, sangria, venda, devolução e fechamento. Oito falhas controladas abrangeram inserção do evento, atualização do título, movimento físico e confirmação da reserva, tanto na baixa quanto no estorno. Cada ensaio comparou o estado persistido e reutilizou a chave.

Passaram build, validação Prisma, geração do cliente e tipagem estrita. Os três bancos temporários apresentaram dez migrations aplicadas e diff estrutural vazio. A instalação limpa e a atualização conservaram as proteções anteriores. Na atualização, a sessão fechada, o movimento anterior e a liquidação externa de mesmo valor permaneceram sem associação retroativa. Foram conferidos os novos índices, FK, CHECK e gatilhos no PostgreSQL. A homologação manual permanece pendente.

A [Etapa 11.2](FINANCEIRO_CAIXA.md#etapa-112) repetiu os 396 casos em PostgreSQL descartável e validou separadamente o novo teste do servidor compilado. A correção do gerador não exigiu migration.

### Etapa 11.1 — Aplicação local em 29/12/2026

A aplicação autorizada ocorreu apenas no banco local de desenvolvimento gestao_facil, schema public, PostgreSQL 18.6, Prisma 6.19.3. As nove migrations anteriores estavam íntegras e o schema coincidia com o da Etapa 10. Antes do deploy, a porta da API estava livre e não havia outros clientes no banco.

O backup completo em formato custom foi armazenado fora do Git, com acesso restrito. A restauração em cluster isolado validou dados e objetos, sem reproduzir proprietários ou privilégios. O servidor descartável foi encerrado e seu diretório removido. O arquivo de backup foi preservado.

O comando `npx prisma migrate deploy` aplicou exclusivamente `20261230110000_financial_cash`. O histórico passou de nove para dez migrations sem falhas ou pendências. O diff Prisma ficou vazio. A auditoria comparou assinaturas SHA-256 do conteúdo ordenado por ID das 22 tabelas de negócio e dos nove registros anteriores de migration, desconsiderando apenas a nova coluna nula. Os dados e os objetos anteriores foram preservados. O novo gatilho diferido também gera uma entrada em pg_constraint, considerada entre os novos objetos.

Continuaram existentes sete movimentos de caixa, duas sessões fechadas, cinco contas financeiras, 20 títulos, 21 transações e 55 reservas. Nenhuma conta PHYSICAL_CASH ou associação física retroativa foi criada. Foram verificados os cinco novos valores de enum, a coluna opcional, a FK composta, os dois índices únicos, o CHECK e os dois gatilhos. O gatilho de imutabilidade anterior permaneceu ativo.

A validação Prisma, geração do cliente, build e tipagem estrita passaram. A aplicação respondeu 200 em GET / em porta temporária, com consultas Prisma em transação somente leitura. Não houve execução da suíte integrada no banco local. Naquela data, a homologação ainda estava pendente.
