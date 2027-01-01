# Arquitetura do Gestão Fácil

Este documento descreve a implementação versionada da API. O [README](../README.md) orienta a instalação, [CAIXA.md](../api/CAIXA.md) reúne a auditoria histórica e os exemplos HTTP e [AGENTS.md](../AGENTS.md) define as práticas de manutenção. O código e o SQL indicam o comportamento previsto para uma instalação com as migrations aplicadas. O estado de um banco específico exige verificação própria.

## 1. Visão geral

O Gestão Fácil atende pequenos comércios, especialmente mercadinhos. A aplicação é um monólito modular. Uma API atende várias empresas, com módulos organizados por domínio dentro de cada camada. Eles compartilham o processo Node.js, o cliente Prisma e o banco PostgreSQL. Isso permite concluir uma venda e registrar seus efeitos no estoque e no caixa na mesma transação.

```mermaid
flowchart LR
    C[Cliente HTTP] --> A
    subgraph API [API Express]
        A[Rotas e middlewares] --> B[Controllers]
        B --> V[Validadores]
        B --> S[Serviços]
        A -->|Identidade e vínculo| S
        S --> M[Models]
        M --> P[Prisma Client]
    end
    P -->|Consultas e SQL parametrizado| D[(PostgreSQL)]
```

## 2. Stack tecnológica

| Tecnologia | Responsabilidade |
| --- | --- |
| Node.js, TypeScript estrito e CommonJS | NodeNext respeita o pacote commonjs. O gerador prisma-client usa moduleFormat = "cjs" para o mesmo formato de execução. Veja a [Etapa 11.2](FINANCEIRO_CAIXA.md#etapa-112). |
| Express 5, cors e dotenv | Roteamento HTTP, processamento de JSON, CORS e configuração por ambiente |
| bcryptjs e jsonwebtoken | Proteção e comparação de senhas, assinatura e verificação de JWT |
| Prisma 6 e Prisma.Decimal | Cliente tipado, transações, acesso a SQL, migrations e aritmética decimal |
| PostgreSQL | Persistência relacional, chaves, restrições, índices e bloqueios de linhas |
| tsx, tsc e node:test | Desenvolvimento, compilação e execução dos testes |

O [manifesto](../api/package.json) também declara Zod. O contrato usado pelos controllers é o dos validadores manuais.

## 3. Estrutura de diretórios

| Caminho a partir da raiz | Conteúdo |
| --- | --- |
| `api/src/server.ts`, `api/src/app.ts` | Inicialização e composição da aplicação |
| `api/src/routes/`, `api/src/middlewares/` | Interface HTTP e contexto da requisição |
| `api/src/controllers/`, `api/src/utils/validators.ts` | Adaptação HTTP, entradas e filtros |
| `api/src/services/`, `api/src/models/` | Regras de domínio e persistência |
| `api/src/config/database.ts`, `api/src/generated/prisma/` | Instância do cliente e código gerado |
| `api/prisma.config.ts`, `api/prisma/` | Configuração, schema e histórico SQL |
| `api/tests/`, `api/CAIXA.md` | Testes e referência operacional |
| `docs/` | Documentação arquitetural |

A interface web prevista para `apps/web/` ainda não está implementada. O build produz `api/dist/`. O cliente gerado e a saída de compilação não são fontes de edição manual.

## 4. MVC e responsabilidades

A API adapta MVC a respostas JSON. O controller monta a representação HTTP, sem camada de templates. Rotas escolhem a ação e a sequência de middlewares. Validadores convertem entradas externas em dados tipados. Serviços aplicam permissões, consultam recursos relacionados, calculam valores e interpretam resultados de domínio.

Os models concentram seleções de campos e consultas. Também executam regras que dependem do estado sob bloqueio. Para entender a finalização, por exemplo, é necessário ler tanto [saleService.ts](../api/src/services/saleService.ts) quanto [saleModel.ts](../api/src/models/saleModel.ts). A decisão de aceitar a baixa depende do saldo no instante da escrita.

## 5. Caminho de uma requisição autenticada

Na inicialização, [server.ts](../api/src/server.ts) conecta o Prisma antes de abrir a porta configurada, por padrão 3333. [app.ts](../api/src/app.ts) aplica CORS e JSON. Sob `/api/sales` e `/api/cash`, valida a sintaxe de `Idempotency-Key`, quando enviada, antes da autenticação. A rota pública `GET /` retorna uma mensagem de boas-vindas.

```mermaid
sequenceDiagram
    participant C as Cliente
    participant A as Express e saleRoutes
    participant U as authMiddleware
    participant E as companyMiddleware
    participant H as saleController
    participant S as saleService
    participant M as Models e PostgreSQL
    C->>A: PATCH /api/sales/:id/finalize
    A->>U: Ler Bearer
    U->>M: Consultar usuário via authService após verificar JWT
    M-->>U: Usuário ativo
    U->>E: req.user
    E->>M: Verificar vínculo e empresa via companyService
    M-->>E: Empresa e perfil autorizados
    E->>H: req.companyContext
    H->>S: finalizeSale com contexto, operador e ID validado
    S->>M: Após conferir perfil, executar transação
    alt Sucesso
        M-->>S: Venda concluída e efeitos confirmados
        S-->>H: Resultado
        H-->>C: 200 JSON
    else Falha de domínio na transação
        M-->>S: Resultado após rollback
        S-->>H: Erro de domínio
        H-->>C: Status e mensagem
    end
```

O diagrama acompanha o caminho autorizado. Falhas de autenticação ou contexto encerram a requisição no próprio middleware. Um ID inválido encerra a ação no controller antes da transação.

## 6. Isolamento entre empresas

As empresas compartilham tabelas. O usuário é global e o vínculo `Membership` define seu perfil em cada empresa. O header `x-company-id` seleciona o contexto desejado. [companyMiddleware.ts](../api/src/middlewares/companyMiddleware.ts) exige o usuário autenticado e chama `authorizeCompanyAccess` para verificar empresa e vínculo ativos.

O escopo de negócio vem de `context.company.id`. Ele se aplica a consultas, contagens, alterações e referências, inclusive quando o operador participa de duas empresas. Por exemplo, a venda precisa pertencer à empresa selecionada antes de consultar seus pagamentos. Uma sessão é localizada pela empresa de seu caixa físico. Uma categoria associada a um produto precisa pertencer à empresa e estar ativa na associação.

Várias chaves estrangeiras referenciam apenas o ID do destino. Elas garantem a existência do registro, mas sozinhas não garantem que duas entidades tenham o mesmo proprietário. A verificação na aplicação é parte essencial do isolamento.

## 7. Identidade e autorização

`POST /api/auth/register` e `POST /api/auth/login` são públicos. O [serviço de autenticação](../api/src/services/authService.ts) usa bcryptjs no cadastro e na conferência da senha. O JWT identifica o usuário pelo campo `sub` e tem expiração configurável, por padrão um dia. A cada requisição protegida, o middleware verifica o Bearer e carrega o usuário ativo em `req.user`. O perfil efetivo vem do vínculo consultado na empresa.

As rotas de empresas usam autenticação e autorização no [serviço](../api/src/services/companyService.ts). Criar uma empresa cria também o vínculo OWNER na mesma transação. A reativação exige vínculo ativo mesmo com a empresa inativa.

| Ação | Perfis autorizados |
| --- | --- |
| Alterar ativação da empresa | OWNER |
| Editar dados da empresa | OWNER, ADMIN |
| Gerenciar cadastros, compras, movimentos manuais de estoque e caixas físicos | OWNER, ADMIN, MANAGER |
| Cancelar venda concluída | OWNER, ADMIN, MANAGER |
| Operar vendas, cancelar rascunhos e operar sessões próprias | OWNER, ADMIN, MANAGER, CASHIER |

Os serviços usam `assertCompanyRole` por ação. As permissões de escrita da tabela não definem todas as leituras. EMPLOYEE não tem acesso ao módulo de caixa.

## 8. Modelo relacional

O [schema Prisma](../api/prisma/schema.prisma) define as cardinalidades. O recorte abaixo omite algumas ligações de autoria e empresa para facilitar a leitura. O círculo indica participação opcional e a extremidade ramificada indica muitos registros.

A [fundação financeira](FINANCIAL.md) tem diagrama próprio. As chaves compostas protegem as relações entre empresa, títulos, documentos comerciais, parcelas, contas, autoria por vínculo e transações. A [Etapa 2](FINANCIAL.md#etapa-2) usa FinancialCategory, FinancialAccount e FinancialRequest. Os dois cadastros compartilham financialRoutes, financialController, financialValidators, financialService e financialModel. O serviço aplica assertCompanyRole antes da validação HTTP e nas operações. O model reserva a chave, bloqueia o cadastro para edição e consulta as referências na mesma transação. A migration não gera títulos retroativos.

Nos 12 endpoints da Etapa 2, `authMiddleware` precede `companyMiddleware`. O vínculo ativo determina o perfil. A empresa autorizada delimita consultas, contagens, travas e reservas. As listagens usam `RepeatableRead` para manter página e total consistentes. Em reenvios, o serviço revalida o acesso e consulta o estado atual do cadastro.

`FinancialAccount` é independente de `CashRegister` e `CashSession`. Cadastrar, editar ou desativar uma conta não movimenta dinheiro nem calcula saldo. A [homologação da Etapa 2](FINANCIAL.md#homologação-combinada) cobriu esses limites.

A [Etapa 3](FINANCIAL.md#etapa-3) usa o mesmo roteador, controller e contexto empresarial. `payableValidators` valida entradas e normaliza valores e datas. `payableService` controla acesso, idempotência, cálculo do saldo exigível e dia comercial em America/Fortaleza. `payableModel` filtra FinancialEntry por empresa e PAYABLE e aplica o atraso antes da paginação. As chaves compostas preservam a empresa das relações.

A transação reserva FinancialRequest, trava o título existente para edição ou cancelamento e verifica estado e histórico sob trava. Para vínculos novos, trava em modo compartilhado a categoria e depois o fornecedor até o commit. A criação manual não escreve em FinancialTransaction, estoque, compras, vendas ou caixa. A [homologação da Etapa 3](FINANCIAL.md#homologação-manual-da-etapa-3) confirmou a preservação da sessão de caixa consultada.

A [Etapa 4](FINANCIAL.md#etapa-4) compartilha os componentes de títulos da Etapa 3, mantendo os arquivos `payableValidators`, `payableService` e `payableModel`. O roteador fixa PAYABLE ou RECEIVABLE. O tipo determina o vínculo aceito (fornecedor ou cliente), a origem comercial consultável (PURCHASE ou SALE), a chave da resposta e o nome da operação idempotente. Empresa e tipo restringem leituras, contagens, travas e atualizações. Naquela etapa, as 22 rotas financeiras incluíam cinco de contas a receber, implementadas e homologadas. Mantivemos os nomes dos arquivos compartilhados para evitar uma refatoração sem mudança funcional durante o encerramento.

O título a receber manual admite cliente ausente. Se informado ou alterado, o cliente deve estar ativo e pertencer à empresa. A ordem de bloqueio é título existente, categoria nova e cliente novo. A atualização de cliente atua sobre a própria linha. O histórico preserva vínculos inativos. Não há recebimento nem escrita em venda, caixa ou conta financeira.

```mermaid
erDiagram
    User ||--o{ Membership : possui
    Company ||--o{ Membership : autoriza
    Company ||--o{ Category : organiza
    Company ||--o{ Product : cadastra
    Category o|--o{ Product : classifica
    Company ||--o{ Supplier : cadastra
    Supplier ||--o{ Purchase : fornece
    Company ||--o{ Purchase : recebe
    Purchase ||--o{ PurchaseItem : contem
    Product ||--o{ PurchaseItem : compoe
    Product ||--o{ StockMovement : movimenta
    Purchase o|--o{ StockMovement : origina
    Sale o|--o{ StockMovement : origina
    Company ||--o{ Customer : cadastra
    Customer o|--o{ Sale : realiza
    Company ||--o{ Sale : registra
    Sale ||--o{ SaleItem : contem
    Product ||--o{ SaleItem : compoe
    Sale ||--o{ Payment : recebe
    Company ||--o{ CashRegister : possui
    CashRegister ||--o{ CashSession : hospeda
    CashSession o|--o{ Sale : vincula
    CashSession ||--o{ CashMovement : registra
    Payment o|--o{ CashMovement : referencia
    Sale o|--o{ CashMovement : referencia
```

Há um vínculo por par usuário e empresa. Nomes de categoria e caixa, SKU, código de barras e documentos de clientes e fornecedores têm unicidade por empresa em suas respectivas tabelas. O documento da própria empresa tem unicidade global. Itens guardam quantidade, custo ou preço unitário, desconto e total, preservando os valores da operação diante de alterações no cadastro.

`StockMovement` e `CashMovement` também têm empresa própria. O usuário pode aparecer em papéis distintos, como criador e recebedor de uma compra, responsável pela abertura, autor de um movimento e responsável pelo fechamento.

## 9. Módulos existentes

| Prefixo sob `/api` | Responsabilidade |
| --- | --- |
| `auth` e `companies` | Identidade, empresas, vínculos e autorização |
| `categories` e `products` | Organização do catálogo, preços, saldo e estoque mínimo |
| `customers` e `suppliers` | Cadastros e situação ativa de clientes e fornecedores |
| `stock` | Entradas, saídas, ajustes e histórico de movimentos |
| `purchases` | Compras de fornecedores, itens, confirmação, recebimento e cancelamento |
| `sales` | Vendas, itens, pagamentos, finalização e cancelamento |
| `cash` | Caixas físicos, sessões, movimentos, consultas e conciliação |

## 10. Comunicação entre módulos

As chamadas são locais e síncronas do ponto de vista da requisição. O serviço de compras consulta os models de fornecedores e produtos. O de vendas consulta clientes e produtos. Em [customerRoutes.ts](../api/src/routes/customerRoutes.ts), os históricos `/:id/purchases` e `/:id/sales` seguem controllers distintos e consultam vendas ao cliente. As compras de fornecedores seguem outro fluxo.

Compras e vendas escrevem em produtos e movimentos diretamente em seus models. Alterar apenas o serviço de estoque manual não altera esses caminhos. O model de vendas passa o mesmo cliente transacional às funções de [cashModel.ts](../api/src/models/cashModel.ts), incluindo o registro de recebimentos e devoluções.

## 11. Compras e estoque

O serviço valida fornecedor e produtos no escopo. O subtotal soma os itens após desconto individual. O total subtrai o desconto geral e adiciona despesas adicionais. Só o rascunho admite edição.

```mermaid
flowchart TD
    D[DRAFT] -->|Confirmar| P[PENDING]
    D -->|Cancelar| C[CANCELLED]
    P -->|Cancelar| C
    P -->|Receber| L[Travar compra e conferir estado e itens]
    L -->|Entrada anterior| H[Recusar com HTTP 409]
    L -->|Sem entrada anterior| I[Travar produtos por ID e validar empresa e atividade]
    I -->|Todos válidos| E[Incrementar estoque e gravar ENTRY por item]
    E -->|Falha| X[Rollback integral]
    E -->|Todos os itens processados| R[Atualizar PENDING para RECEIVED com data e responsável]
    R -->|Falha| X
    I -->|Produto inválido| F[Recusar sem gravar]
```

A confirmação não movimenta saldo. Antes da Etapa 0, o [recebimento](../api/src/models/purchaseModel.ts) intercalava validações e escritas. Ao encontrar um produto inválido depois de gravar uma entrada, o retorno normal de um erro de domínio permitia ao Prisma confirmar as escritas. A reprodução em PostgreSQL deixou uma entrada e elevou o primeiro saldo de 5 para 6,25 com a compra ainda em `PENDING`.

O fluxo atual usa o mesmo `tx` do início ao fim.

1. Bloqueia a compra por empresa e ID com `FOR UPDATE`. Revalida `PENDING` e rejeita com 409 tanto uma compra já recebida quanto uma pendente com entrada anterior. A segunda situação exige conferência do histórico. A proteção não altera saldos antigos.
2. Ordena os IDs distintos dos produtos como em vendas e bloqueia cada linha com `FOR UPDATE`. Confere empresa e atividade de todos os produtos antes da primeira escrita. Os retornos de erro de domínio ocorrem nessa fase.
3. Para cada item original, inclusive linhas repetidas do mesmo produto, incrementa o saldo e exige exatamente uma linha afetada. Registra uma entrada com compra, quantidade e recebedor. A atualização final exige ID, empresa e estado pendente.
4. Se uma escrita falhar ou o incremento não afetar exatamente uma linha, a exceção sai da transação e desfaz todos os efeitos. Uma tentativa concorrente aguarda a trava da compra e reavalia o estado antes de prosseguir.

No [estoque manual](../api/src/models/stockMovementModel.ts), a entrada incrementa o saldo e a saída usa decremento condicionado à disponibilidade. O ajuste trava o produto, compara o saldo contado com o registrado e grava a diferença com sinal quando há mudança. Estoque baixo inclui igualdade com o mínimo.

## 12. Vendas, pagamentos e baixa

O rascunho admite edição e pagamentos. O subtotal incorpora os descontos dos itens e o total deduz o desconto geral. Um pagamento aprovado não pode fazer a soma aprovada ultrapassar o total. Registrar o pagamento ainda não lança recebimento na sessão.

```mermaid
flowchart TD
    D[DRAFT com itens] --> P[Registrar pagamentos no rascunho]
    D -->|Finalizar| L
    P -->|Finalizar| L[Travar venda e conferir estado, itens e saídas anteriores]
    L --> T{Quitação integral tradicional ou saldo positivo com plano válido?}
    T -->|Não| X[Rollback da finalização]
    T -->|Sim| B[Agrupar produtos, travar e baixar estoque com EXIT]
    B -->|Falha de estoque| X
    B -->|Sucesso| S{Uma sessão aberta do operador na empresa?}
    S -->|Não| X
    S -->|Sim| M[Registrar SALE_PAYMENT por pagamento aprovado]
    M -->|Conflito| X
    M -->|Sucesso| I[Emitir títulos se houver plano]
    I -->|Erro| X
    I -->|Sucesso| V[COMPLETED vinculada à sessão]
    V -->|Cancelar com permissão| H[Cancelar títulos vinculados se abertos e sem histórico]
    H -->|Bloqueio| Y
    H -->|Sucesso ou tradicional| R[Repor estoque com ENTRY]
    R --> Q{Devolução em dinheiro confirmada?}
    Q -->|Não| C[CANCELLED]
    Q -->|Sim| F{Sessão original aberta, recebimentos conferidos e saldo suficiente?}
    F -->|Sim| G[Registrar SALE_REFUND integral em dinheiro]
    G --> C
    F -->|Não| Y[Rollback do cancelamento]
```

Na [Etapa 10](FINANCIAL.md#etapa-10), saleFinancialService prepara as operações financeiras executadas por saleModel no mesmo cliente transacional. A venda sob trava define o cliente, o total, os pagamentos e a existência de obrigações. O serviço reutiliza validateLinks, schedule e insert. A reserva FinancialRequest identifica a operação e a venda. O replay consulta os efeitos persistidos. As parcelas são as únicas obrigações do grupo.

A [homologação reduzida de 29/12/2026](FINANCIAL.md#homologação-manual-reduzida-da-etapa-10) encerrou a Etapa 10 com 16 cenários aprovados. A integração ampliou PATCH /api/sales/:id/finalize, PATCH /api/sales/:id/cancel e GET /api/financial/receivables. Foram mantidos os 42 endpoints financeiros, o schema e as migrations existentes. A liquidação via Pix e seu estorno foram registrados na conta financeira. A entrada comercial em dinheiro e sua devolução foram registradas no caixa físico.

A sessão é do usuário que finaliza. A baixa ocorre antes da busca da sessão dentro da transação, por isso uma falha tardia precisa desfazê-la. Os pagamentos previamente registrados no rascunho permanecem. Não há associação retroativa de pagamentos históricos a sessões.

Cancelar rascunho não repõe estoque. Para uma venda concluída, a transação revalida o estado usado na autorização, repõe o estoque uma vez e preserva os pagamentos e movimentos originais. Com `cashRefundConfirmed: true`, a devolução exige correspondência de venda, pagamento, método e valor. Se inviável, a operação falha com 409. Sem confirmação, o saldo físico permanece intacto. Os indicadores `paymentRefundRequired` e `electronicRefundRequired` orientam a conciliação de pendências.

## 13. Ciclo do caixa

1. **Abertura.** O operador seleciona o caixa físico da empresa e informa o fundo inicial. A transação bloqueia o caixa e verifica se já há sessão aberta.
2. **Operação.** Suprimento (`SUPPLY`) adiciona dinheiro e sangria (`WITHDRAWAL`) retira até o disponível. A sessão deve estar aberta e pertencer ao operador. Com várias sessões, a operação manual precisa identificar o caixa e a consulta de movimentos precisa desambiguar a sessão. A finalização de venda exige uma única sessão aberta.
3. **Fechamento.** Sob trava, o model recalcula o esperado pelos movimentos, compara com o contado e grava valores, diferença, horário e responsável. A atualização condicionada impede fechar novamente a mesma sessão.

**Esperado** = abertura + vendas CASH + suprimentos − sangrias − devoluções comerciais CASH + recebimentos financeiros físicos − pagamentos financeiros físicos − estornos físicos de recebimentos + estornos físicos de pagamentos.

Na [Etapa 11](FINANCEIRO_CAIXA.md), payableService usa a reserva financeira e trava o título antes de validar a conta e travar a sessão. cashModel calcula a disponibilidade sob a mesma trava das demais operações de caixa. CashMovement referencia FinancialTransaction por empresa e ID, com unicidade e verificação diferida da existência do movimento no commit. A sessão vem do movimento. O histórico financeiro identifica o evento original pelo reversalOfId no estorno. O fechamento grava o saldo conciliado com os quatro novos tipos.

A [auditoria de encerramento](FINANCEIRO_CAIXA.md#encerramento) confirmou cinco movimentos para seis eventos em 01/01/2027. O Pix externo ficou fora da sessão. A Etapa 11 foi concluída. Como a leitura de movimentos para calcular a disponibilidade ocorre sob trava, a Etapa 12 deverá medir como o tamanho do histórico afeta a espera de operações concorrentes na mesma sessão.

**Diferença** = valor contado − esperado. Uma diferença negativa indica falta de dinheiro físico.

Pix, cartões, transferências e outros meios não aumentam o numerário. `totalSales` e `salesByPaymentMethod` são brutos. Por exemplo, com abertura de R$ 50, venda de R$ 30 em dinheiro e R$ 70 em Pix, o esperado é R$ 80. Uma sangria de R$ 20 reduz o esperado para R$ 60 e mantém os recebimentos brutos em R$ 100.

## 14. Transações, concorrência e idempotência

Operações interdependentes usam `prisma.$transaction`. As escritas internas precisam usar `tx`. Uma exceção interrompe a transação. Retornar normalmente um objeto de erro pode confirmar escritas anteriores. Em vendas, `runSaleTransaction` converte resultados diferentes de `SUCCESS` em exceção e recupera o resultado após o rollback.

- **Vendas.** O bloqueio da venda serializa alterações de estado e inclusão de pagamentos. Finalização e reposição agrupam quantidades e travam produtos por ID ordenado, reduzindo conflitos de ordem.
- **Compras.** Confirmação e cancelamento condicionam a atualização ao estado. Edição e recebimento usam `FOR UPDATE` na compra.
- **Caixa.** A sessão é travada para movimentação e fechamento. O índice parcial `CashSession_one_open` garante uma sessão aberta por caixa físico. Essa garantia não limita o número de caixas abertos por usuário.

| Operação | Unicidade persistida |
| --- | --- |
| Suprimento e sangria | `CashMovement(companyId, requestId)`, compartilhada pelos dois tipos |
| Pagamento | `Payment(saleId, requestId)` |
| Movimento associado a pagamento | `CashMovement(paymentId, type)`, permitindo separar recebimento e devolução |

A chave opcional aceita de 1 a 128 caracteres alfanuméricos ASCII, ponto, hífen, dois-pontos ou sublinhado. Reenvios devem manter a chave. A repetição pode resultar em 409 ou falhar antes por estado ou saldo. Não há garantia de reprodução da resposta original. Sem chave, lançamentos iguais podem ser distintos. A checagem de formato no prefixo inteiro não torna todas as rotas idempotentes.

### Liquidações financeiras

A [Etapa 5](FINANCIAL.md#etapa-5) foi encerrada com [12 cenários homologados](FINANCIAL.md#homologação-manual-da-etapa-5) e 171 casos individuais aprovados na execução automatizada anterior. Usa os mesmos arquivos de títulos para quatro novas rotas, totalizando 26. A autorização exige OWNER ou ADMIN para gravar e também admite MANAGER para ler. A empresa vem de companyContext. A direção vem do roteador. As FKs compostas restringem a conta, o título e a autoria à empresa da transação.

1. Dentro de uma transação Prisma, reserve FinancialRequest com a chave única por empresa e operação (`payable.settlement.create` ou `receivable.settlement.create`). O UUID reservado em resourceId será o da transação financeira. O commit torna a reserva e o efeito visíveis juntos.
2. Se a reserva já existir, encerre a tentativa sem gravar. Revalide vínculo e perfil, compare o fingerprint e leia a transação original e o título atual no escopo autorizado.
3. Para uma reserva nova, trave o título por empresa, direção e ID com FOR UPDATE. Edição e cancelamento disputam a mesma linha. Confira situação, saldo e soma líquida do histórico, incluindo estornos integrais preexistentes protegidos pelas restrições SQL.
4. Trave a conta da empresa com FOR SHARE. A desativação e a troca de tipo usam FOR UPDATE na conta. A baixa dispensa travas de categoria e contraparte, pois preserva as associações anteriores.
5. Valide atividade e limite, insira um SETTLEMENT e atualize apenas liquidado e situação do título, além do timestamp automático. Uma exceção desfaz todas as escritas. O gatilho de imutabilidade preserva o histórico.

A listagem confere título e direção, lê a página e conta no mesmo snapshot REPEATABLE READ. A garantia vale para uma requisição. Novos lançamentos entre páginas podem deslocar os resultados. O fluxo não escreve em Payment, CashMovement ou estoque.

### Estornos financeiros

A [Etapa 6](FINANCIAL.md#etapa-6) foi [homologada e encerrada](FINANCIAL.md#homologação-manual-da-etapa-6). O fluxo acrescenta dois POSTs e mantém os GETs de detalhes e histórico. O controller seleciona o validador pela rota. O serviço compartilhado de títulos autoriza OWNER e ADMIN e usa a mesma transação Prisma das liquidações. MANAGER mantém leitura do histórico. CASHIER e EMPLOYEE não podem consultar o histórico nem estornar.

1. Reserve FinancialRequest por empresa, operação (`payable.reversal.create` ou `receivable.reversal.create`) e chave. O fingerprint inclui operação, título, liquidação e motivo normalizado. O resourceId é o UUID da nova REVERSAL. A ordem dos campos de liquidação da Etapa 5 foi preservada.
2. Em repetição, revalide autorização e fingerprint. Consulte o estorno original no escopo da empresa, direção, título e liquidação. Retorne o título atual sem reprocessar a baixa.
3. Para nova escrita, trave o título com FOR UPDATE por empresa, direção e ID. Essa trava serializa estornos, liquidações, edição e cancelamento. Confira estado e líquido do histórico. Localize a transação da empresa e do título, exija SETTLEMENT sem reversão anterior e valor positivo coberto pelo saldo liquidado.
4. Insira REVERSAL com o valor original. A FK composta confere os vínculos históricos. O índice único de reversalOfId impede duplicidade mesmo fora do fluxo normal. O gatilho de imutabilidade protege as duas linhas. Não é preciso bloquear a conta para exigir atividade, pois desativação e correção histórica são compatíveis.
5. Subtraia o valor com Decimal e atualize liquidado e situação dentro da mesma transação. Qualquer falha antes da confirmação desfaz também o lançamento e a reserva. O cliente pode então reutilizar a chave. A correção não grava dados comerciais ou de caixa.

### Parcelamentos manuais

A [homologação da Etapa 7](FINANCIAL.md#homologação-manual-da-etapa-7) foi aprovada. Uma página de 100 grupos de 120 parcelas pode envolver 12.000 títulos no processamento interno. O carregamento em lote evita consultas por grupo (N+1). O desempenho em volumes representativos de produção ainda precisa ser medido na Etapa 12.

O [controller](../api/src/controllers/installmentController.ts) compartilha as rotas por direção. O [validador](../api/src/utils/installmentValidators.ts) reutiliza os contratos dos títulos e gera o cronograma mensal em UTC com divisão inteira em centavos. O [serviço](../api/src/services/installmentService.ts) agrega os saldos líquidos das parcelas e valida o cronograma. Veja os [contratos da Etapa 7](FINANCIAL.md#etapa-7).

FinancialInstallmentGroup guarda a referência original. Cada FinancialEntry representa uma obrigação. A FK composta garante empresa, direção e origem comuns, e a posição é única por empresa e grupo. O [model](../api/src/models/installmentModel.ts) aplica os filtros relacionais antes de paginar. Para o estado parcial, exige algum valor liquidado e alguma pendência, inclusive em parcelas distintas. Contagem, página e relações usam Repeatable Read. Apenas as parcelas da página são carregadas em lote, com limite de 100 grupos de até 120 parcelas válidas. O detalhe também usa uma visão consistente.

Cada escrita reserva FinancialRequest na transação, com resourceId do grupo e impressão SHA-256 do conteúdo normalizado, incluindo o ID no cancelamento. O replay revalida o acesso e lê o grupo atual. Na criação, a categoria e a contraparte informada recebem FOR SHARE nessa ordem antes da inserção do grupo e do lote de títulos. No cancelamento, FOR UPDATE bloqueia o grupo e depois suas parcelas em ordem de ID. Liquidação e estorno travam apenas o título alvo antes de operar e não pedem a trava do grupo. A atualização exige ausência de transações em cada parcela. Se a contagem afetada divergir, a exceção desfaz todas as alterações e a reserva. Nenhum saldo é persistido no agrupador.

## 15. Validação e erros

[validators.ts](../api/src/utils/validators.ts) concentra tipos, normalização, validação de corpos, datas, filtros e paginação. O controller verifica `valid` em `ValidationResult` antes de acessar `data` e também verifica parâmetros da rota. O serviço pode rejeitar uma entrada sintaticamente válida por estado, vínculo ou saldo.

Os controllers traduzem erros de domínio com `statusCode`. A convenção é 400 para entrada inválida, inclusive ausência do header de empresa, 401 para autenticação inválida ou ausente, 403 para acesso insuficiente, 404 para ausência no escopo e 409 para conflitos conforme a ação. Violações de unicidade conhecidas recebem tratamento específico. Os caminhos de erro interno tratados retornam mensagem genérica com 500. O tratamento está distribuído pelos controllers e middlewares.

## 16. Segurança e integridade financeira

O responsável vem da identidade autenticada. As seleções de usuário público separam os dados de autenticação da resposta. CORS está habilitado com a configuração padrão. A autorização de acesso aos dados depende dos middlewares e serviços.

Os cálculos usam `Prisma.Decimal` com arredondamento `ROUND_HALF_UP` nos pontos de cálculo monetário. O schema usa em geral `Decimal(12,2)` para dinheiro e `Decimal(12,3)` para quantidades. Esperado e diferença de fechamento usam `Decimal(20,2)`. Valores Decimal são serializados como strings. A restrição SQL `CashMovement_positive` exige valor positivo e o tipo define o efeito no saldo.

Para auditar uma venda, siga os itens até os produtos e movimentos de estoque, e os pagamentos até os movimentos da sessão. Confira devoluções separadamente dos recebimentos. Sessões antigas sem movimentos podem ter histórico insuficiente para reconstruir o saldo.

## 17. Estratégia atual de testes

Em `api/`, `npm run build` compila a API. O [README](../README.md#integração-segura-com-postgresql) descreve a execução combinada de [cash.test.ts](../api/tests/cash.test.ts) e [purchase.test.ts](../api/tests/purchase.test.ts) e as proteções do PostgreSQL temporário. Não há script `npm test`.

- Os testes locais cobrem centavos, meios eletrônicos, valores inválidos e fechamento zerado.
- A integração de caixa e vendas exige `CASH_INTEGRATION=1`. A de compras exige `PURCHASE_INTEGRATION=1` e verifica o diretório do cluster. Ambas usam PostgreSQL isolado e dados fictícios.
- A suíte de compras cobre falha após a primeira entrada por estouro numérico no incremento seguinte, nova tentativa, produto inativo, isolamento, cálculos, estoque manual e concorrência entre recebimentos, edição, confirmação e cancelamento.
- Os exemplos de Insomnia em CAIXA.md apoiam a verificação manual. A execução padrão da suíte não comprova o comportamento de locks e rollback em PostgreSQL.
- As [suítes financeiras](FINANCIAL.md#validação-e-implantação) exercitam as restrições do banco e os dois caminhos de aplicação das migrations. Exigem configuração explícita e PostgreSQL descartável.

## 18. Gerenciamento de migrations

O [histórico SQL](../api/prisma/migrations/) parte da estrutura inicial e evolui por estoque, campos de clientes e fornecedores, compras, enums de vendas, vendas e caixa. A [migration de caixa](../api/prisma/migrations/20261222160000_cash_module/migration.sql) inclui o índice parcial e a restrição de valor positivo que exigem conferência específica.

A nona migration, `20261223000000_financial_foundation`, acrescenta a estrutura financeira e quatro índices únicos de apoio em Customer, Supplier, Purchase e Sale. Após os ensaios em ambiente temporário, a aplicação no desenvolvimento local preservou o conteúdo das 16 tabelas comerciais e deixou as seis financeiras vazias. A [validação da Etapa 1.1](FINANCIAL.md#etapa-11--desenvolvimento-local) inclui a conferência dos objetos SQL fora do diff Prisma.

Procedimento de manutenção previsto em AGENTS.md, com comandos executados em `api/`:

1. Identificar ambiente, banco e schema sem divulgar dados de conexão. Conferir `npx prisma migrate status`, histórico aplicado, pendências e estrutura real.
2. Preparar SQL incremental preservando migrations aplicadas. Revisar órfãos, duplicidades e registros legados. Para mudanças Prisma, executar `npx prisma validate` e `npx prisma generate`.
3. Em banco persistente, obter autorização para o destino e validar backup completo fora do repositório. Interromper diante de divergências inesperadas ou falha no backup.
4. Aplicar pendências esperadas com `npx prisma migrate deploy`. Repetir o status, comparar a estrutura com `prisma migrate diff` e conferir dados, restrições e índices SQL. Evitar reset ou `db push` como correção de divergências.

## 19. Limitações atuais e propostas futuras

Os riscos abaixo foram identificados por leitura estática. As propostas são melhorias futuras e não alteram o comportamento descrito.

| Situação atual e impacto | Proposta futura |
| --- | --- |
| **Entradas históricas.** A proteção contra duplicidade bloqueia compras pendentes com entradas anteriores. | Se houver conflito, comparar por compra e produto as quantidades e a multiplicidade das linhas antes de autorizar qualquer correção. |
| **Concorrência no recebimento.** Os bloqueios ordenados reduzem o risco de deadlocks, mas permanecem até o fim da transação. | Medir espera, duração e vazão com compras grandes e vendas concorrentes. |
| **Histórico de estoque incompleto.** Cadastro e edição de produto aceitam `stock` diretamente. O saldo pode mudar fora do fluxo de movimentos. | Avaliar compatibilidade dos clientes antes de restringir a edição ou registrar ajustes auditáveis. |
| **Reenvios e devoluções.** A chave é opcional e não existe fluxo de devolução parcial ou posterior ao cancelamento. Estornos eletrônicos exigem conciliação externa. | Avaliar adoção de chaves pelos clientes e projetar tratamento auditável de pendências antes de mudar contratos. |
| **Custo de conciliação.** Operações de caixa carregam movimentos da sessão para recalcular totais sob trava. Sessões longas podem aumentar a espera. | Medir volume e tempo de bloqueio. Comparar agregação no banco com os resultados decimais atuais. |
| **Integrações opcionais.** O executor pula os cenários de PostgreSQL sem configuração explícita. | Conferir a contagem de cenários pulados e incluir as suítes em ambiente isolado de integração contínua. |

### Relatórios financeiros da Etapa 8

As seis rotas GET de [relatórios](FINANCIAL.md#etapa-8) usam o mesmo roteador autenticado. O [controller](../api/src/controllers/financialReportController.ts) verifica o perfil de leitura dos títulos e captura o instante. O [validador](../api/src/utils/financialReportValidators.ts) aplica listas de filtros por rota, datas civis e paginação. O [serviço](../api/src/services/financialReportService.ts) classifica eventos, calcula os indicadores em centavos inteiros e completa séries de até 366 dias.

O [model](../api/src/models/financialReportModel.ts) executa SQL parametrizado em transação somente leitura RepeatableRead. A validação dos IDs, os agregados e a página usam a mesma visão. O escopo vem do contexto autorizado e as junções incluem empresa. Os limites civis viram instantes no PostgreSQL antes de filtrar transactionDate. As somas NUMERIC passam para o serviço em centavos como texto, sem impor aos totais o limite de um título.

Emissão e realização contribuem separadamente por UNION ALL. GROUPING SETS produz totais e detalhes de catálogo. DENSE_RANK pagina IDs sem dividir as linhas do mesmo cadastro. A página de vencimentos usa consulta própria ordenada no mesmo snapshot dos totais. Nenhum relatório grava reservas ou movimentações. Não há consultas por item, alteração de schema ou cache. A consistência entre requisições independentes depende das gravações ocorridas entre elas.

O acesso exige JWT, x-company-id validado e vínculo ativo de OWNER, ADMIN ou MANAGER com empresa ativa. CASHIER e EMPLOYEE ficam bloqueados. Em America/Fortaleza, o realizado considera cada liquidação e estorno pela data da própria transação. O projetado considera o saldo pendente atual de cada título por vencimento, sem duplicar grupos de parcelas. O resumo confere o liquidado contra o histórico integral. As consultas não alteram sessões do caixa físico nem apuram saldo bancário. A [homologação da Etapa 8](FINANCIAL.md#homologação-da-etapa-8-no-insomnia) registra os limites da comparação do caixa.

### Recebimento integrado da Etapa 9

A [homologação funcional](FINANCIAL.md#homologação-funcional-da-etapa-9) acompanhou os efeitos nos títulos, nos relatórios e no estoque. A comparação de sessões de caixa cobriu os dados devolvidos pela API. Os quatro cenários de concorrência e sete de rollback foram automatizados na implementação. A Etapa 9 foi encerrada sem alterações estruturais. A integração com caixa físico permanece na Etapa 11.

O [controller de compras](../api/src/controllers/purchaseController.ts) distingue corpo ausente de mídia incorreta e chama o [validador](../api/src/utils/purchaseReceiptValidators.ts). O [serviço](../api/src/services/purchaseService.ts) combina as permissões comerciais e financeiras. A empresa vem do contexto autorizado. O [contrato e roteiro](FINANCIAL.md#etapa-9) mantêm a resposta comercial e permitem listar os títulos por purchaseId no endpoint protegido de contas a pagar.

A transação tradicional e a integrada compartilham receiveLocked no [model de compras](../api/src/models/purchaseModel.ts). A integrada começa pela reserva única em FinancialRequest com reserveEntry, que fornece o mesmo tx para todas as operações. A compra é bloqueada FOR UPDATE por empresa e ID. Seguem conferência de PENDING, ausência de entradas anteriores, itens e travas dos produtos ativos por ID em ordem determinística. Antes de movimentar estoque, a integração prepara o cronograma com o total persistido, trava categoria e fornecedor FOR SHARE nessa ordem via validateLinks e rejeita qualquer título preexistente, inclusive cancelado.

Depois das entradas e movimentos, a função preparada grava um título ou cria grupo e parcelas em lote no mesmo tx. A atualização condicional para RECEIVED encerra as escritas. O serviço converte rejeições do model em exceções dentro da transação integrada para desfazer inclusive a reserva. Reenvios equivalentes revalidam acesso e consultam a compra sem novas gravações. Chaves distintas disputam a trava da compra. A FK composta de empresa, compra e fornecedor e a unicidade de empresa, compra e número de parcela reforçam a integridade.

Não existe nova tabela. O vínculo comercial fica nos títulos. O grupo compartilha empresa, direção e origem com as parcelas. Liquidação e estorno continuam pelos serviços financeiros existentes, sem alteração do estoque ou do caixa físico.
