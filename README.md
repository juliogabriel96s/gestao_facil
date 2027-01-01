# Gestão Fácil

O **Gestão Fácil** é um sistema de gestão comercial voltado a pequenos negócios, especialmente mercadinhos. O projeto busca reunir em uma API os cadastros e operações essenciais do negócio, mantendo os dados separados por empresa e registrando os efeitos de vendas, compras, estoque e caixa.

## Objetivos e público-alvo

- Apoiar pequenos comércios na gestão de produtos, estoque, clientes, fornecedores, compras, vendas e caixa.
- Permitir que usuários operem em empresas às quais têm vínculo autorizado, sem misturar dados entre empresas.
- Manter histórico e consistência nos movimentos que alteram estoque e caixa.

O público-alvo definido para o projeto são pequenos negócios, em especial mercadinhos. A interface web ainda não está implementada; o componente atualmente disponível é a API.

## Tecnologias

- **Node.js** e **TypeScript** com modo estrito.
- **Express 5** para a API HTTP.
- **PostgreSQL** como banco de dados relacional.
- **Prisma 6** para acesso ao banco, schema e migrations.
- **JWT** (`jsonwebtoken`) e **bcryptjs** para autenticação.
- **dotenv** para carregar variáveis de ambiente e **cors** para configuração de CORS.
- **tsx** para executar o servidor TypeScript em desenvolvimento.

As dependências e versões declaradas estão em [`api/package.json`](api/package.json); o lockfile correspondente é [`api/package-lock.json`](api/package-lock.json).

## Arquitetura

A aplicação implementada está em `api/` e segue uma organização MVC com camada de serviços:

1. **Rotas** definem os caminhos HTTP e associam middlewares e controllers.
2. **Middlewares** verificam o token e, nas rotas de negócio, carregam o contexto da empresa autorizada.
3. **Controllers** validam entradas e traduzem resultados e erros para respostas HTTP.
4. **Services** concentram regras de negócio, permissões e cálculos.
5. **Models** implementam consultas e operações no Prisma, incluindo transações nos fluxos que precisam manter consistência.

O [`api/src/app.ts`](api/src/app.ts) monta as rotas sob `/api`, habilita JSON e CORS. O [`api/src/server.ts`](api/src/server.ts) conecta ao banco e inicia o servidor na porta definida por `PORT` ou, por padrão, `3333`.

## Estrutura atual

```text
.
├── AGENTS.md
├── README.md
├── api/
│   ├── CAIXA.md
│   ├── package.json
│   ├── package-lock.json
│   ├── prisma.config.ts
│   ├── prisma/
│   │   ├── schema.prisma
│   │   └── migrations/
│   ├── src/
│   │   ├── app.ts
│   │   ├── server.ts
│   │   ├── config/
│   │   ├── controllers/
│   │   ├── generated/prisma/
│   │   ├── middlewares/
│   │   ├── models/
│   │   ├── routes/
│   │   ├── services/
│   │   └── utils/
│   └── tests/
│       ├── cash.test.ts
│       ├── financial.test.ts
│       ├── financialHttp.test.ts
│       ├── payableCases.ts
│       ├── receivableCases.ts
│       ├── financialMigrations.test.ts
│       └── purchase.test.ts
└── apps/
    └── web/  (sem implementação)
```

`api/dist/` é o diretório de saída configurado para o build TypeScript. O cliente Prisma gerado fica em `api/src/generated/prisma/`; não deve ser editado manualmente.

## Módulos implementados

- **Autenticação:** cadastro e login de usuários, com senha armazenada em hash e emissão de JWT.
- **Empresas e vínculos:** criação, consulta, edição, ativação e desativação de empresas; vínculo de usuários com papéis.
- **Categorias e produtos:** cadastro, consulta, edição e ativação/desativação; produtos mantêm preço, custo e dados de estoque.
- **Estoque:** entradas, saídas, ajustes, histórico de movimentações e consulta de produtos com estoque baixo.
- **Clientes:** cadastro, consulta, edição, ativação/desativação e histórico de vendas associado ao cliente.
- **Fornecedores:** cadastro, consulta, edição, ativação/desativação e consulta de compras do fornecedor.
- **Compras:** criação e edição de compras, confirmação, recebimento, cancelamento e consulta de itens.
- **Vendas e pagamentos:** criação e edição de vendas, inclusão e consulta de pagamentos, finalização e cancelamento.
- **Caixa:** cadastro de caixas físicos, abertura e consulta de sessão, suprimentos, sangrias, fechamento, histórico e movimentos.

### Regras importantes dos fluxos

- As rotas de negócio filtram e autorizam operações dentro da empresa selecionada. Os papéis e as ações permitidas dependem do serviço responsável por cada módulo.
- O cadastro e a edição de produto aceitam saldo de estoque diretamente. Para operações com histórico, também existem as rotas próprias de movimentação.
- Compras passam de `DRAFT` para `PENDING` na confirmação. O recebimento valida e bloqueia os produtos antes de registrar as entradas e marcar `RECEIVED`. Compras já recebidas ou pendentes com entradas anteriores retornam 409. Neste último caso, confira o histórico antes de qualquer correção. Rascunhos e pendentes podem ser cancelados (`CANCELLED`).
- Vendas são criadas como rascunho. A finalização valida pagamentos e sessão de caixa aberta, baixa o estoque e registra os recebimentos. O cancelamento de venda concluída não apaga o histórico da operação.
- O caixa distingue dinheiro de pagamentos eletrônicos no cálculo do saldo físico. Consulte [`api/CAIXA.md`](api/CAIXA.md) para regras detalhadas e exemplos Insomnia.

## Pré-requisitos

- Node.js e npm instalados.
- PostgreSQL acessível pelo ambiente da API.
- Uma role e um banco PostgreSQL para o ambiente que será usado.

O repositório não declara uma versão mínima de Node.js. Use uma versão compatível com as dependências listadas em `api/package.json`.

## Instalação e configuração local

Na raiz do repositório:

```sh
cd api
npm ci
cp .env.example .env
```

Edite `api/.env` com valores apropriados ao ambiente. **Os valores abaixo são fictícios e servem somente como formato de exemplo; não use essas credenciais em ambientes reais.**

```dotenv
PORT=3333
DATABASE_URL="postgresql://gf_local:senha_ficticia@localhost:5432/gestao_facil?schema=public"
JWT_SECRET=segredo_local_ficticio-substitua-por-um-valor-aleatorio
JWT_EXPIRES_IN=1d
```

`DATABASE_URL` é consumida pelo Prisma. `JWT_SECRET` deve ser substituído por um segredo aleatório e exclusivo do ambiente; nunca compartilhe ou versione o arquivo `.env`.

### PostgreSQL e Prisma

Crie previamente a role e o banco no PostgreSQL. Exemplo com identificadores e senha fictícios, executado por uma conta autorizada do PostgreSQL:

```sql
CREATE ROLE gf_local LOGIN PASSWORD 'senha_ficticia';
CREATE DATABASE gestao_facil OWNER gf_local;
```

Com o banco criado e `DATABASE_URL` configurada, na pasta `api/`:

```sh
npx prisma validate
npx prisma generate
npx prisma migrate status
```

O schema está em `api/prisma/schema.prisma`, o histórico incremental em `api/prisma/migrations/`, e a configuração do Prisma em `api/prisma.config.ts`.

A [fundação financeira](docs/FINANCIAL.md) inclui seis modelos e a nona migration, aplicada e validada no banco local de desenvolvimento na Etapa 1.1. A geração padrão do Prisma Client e o build passaram. A [Etapa 2](docs/FINANCIAL.md#etapa-2) foi concluída com 12 endpoints de categorias e contas financeiras. A homologação combinou 67 casos automatizados aprovados e verificações manuais no Insomnia. As contas são cadastros sem saldo próprio ou movimentação de caixa.

### Aplicação segura de migrations

Antes de aplicar migrations em qualquer banco:

1. Confirme o ambiente e o destino configurados em `DATABASE_URL`, sem publicar a URL ou seus dados de acesso.
2. Execute `npx prisma migrate status` e confira o histórico aplicado e as pendências.
3. Revise o SQL incremental pendente e verifique compatibilidade com os dados existentes, incluindo duplicidades, registros órfãos e restrições definidas em SQL.
4. Em banco persistente, obtenha autorização para o destino, faça e valide um backup completo fora do repositório.
5. Aplique somente as migrations esperadas com `npx prisma migrate deploy`.
6. Confira novamente o status e compare a estrutura efetiva com o schema.

Pare diante de divergências inesperadas ou falha no backup. Não use `prisma migrate reset` nem `prisma db push` para contornar problemas. Em uma instalação local nova, aplique também o procedimento acima antes de iniciar a API.

## Desenvolvimento, build e testes

Em `api/`, com o ambiente configurado e o banco preparado, execute a sequência abaixo. Use `npm ci` na instalação limpa. Após alterar o gerador ou o schema, repita a partir da geração.

```sh
npm ci
npm run prisma:generate
npm run build
node --test tests/compiled.test.cjs
npm start
```

O teste importa o JavaScript compilado diretamente no Node e verifica `GET /` em porta local temporária. Ele não consulta o banco. O comando `npm start` executa `dist/server.js` e conecta ao PostgreSQL antes de escutar na porta configurada (3333 por padrão). Mantenha o cliente gerado e o motor nativo em `src/generated/prisma/` disponíveis ao executar a partir de `api/`.

Para desenvolvimento, após a geração, use `npm run dev` (tsx watch). A [Etapa 11.2](docs/FINANCEIRO_CAIXA.md#etapa-112) validou os dois modos.

Execute as suítes de caixa e compras em `api/` com Node.js. Não há script `npm test`.

```sh
node --import tsx --test tests/cash.test.ts tests/purchase.test.ts
```

### Integração segura com PostgreSQL

Sem as opções de integração, o executor pula os cenários que acessam o banco. Os testes de compras fazem gravações e simulam dados inconsistentes. Use exclusivamente uma instância temporária isolada, com dados fictícios. Nunca use o banco de desenvolvimento ou produção.

1. Prepare um cluster descartável restrito à máquina local. O nome final do diretório de dados precisa começar com `gf-receive-` seguido de letras, números ou hífens. Confirme que a porta 56743 está livre antes de iniciar o servidor.
2. Configure `DATABASE_URL` apenas no processo de teste. [purchase.test.ts](api/tests/purchase.test.ts) exige protocolo `postgresql`, endereço `127.0.0.1:56743`, banco `postgres`, consulta exata `?schema=public`, sem senha ou fragmento na URL. Confira no servidor o diretório de dados, o banco e o schema **antes** de aplicar as migrations existentes no destino temporário. A proteção da suíte só atua ao iniciar os testes.
3. Defina `PURCHASE_INTEGRATION=1` para compras. Para executar também a integração de caixa e vendas, use `CASH_INTEGRATION=1` e respeite o destino exato verificado em [cash.test.ts](api/tests/cash.test.ts). Preserve todas as verificações dos testes.
4. Execute o comando das duas suítes acima. Confira se nenhum cenário esperado foi pulado. Encerre a instância temporária e descarte somente os dados de teste após verificar o destino.

Para incluir a fundação financeira e verificar os caminhos de instalação limpa e incremental, siga o [procedimento de testes financeiros](docs/FINANCIAL.md#validação-e-implantação). Ele exige dois bancos vazios adicionais no cluster descartável.

## Autenticação e multi-tenancy

- `POST /api/auth/register` e `POST /api/auth/login` são públicos.
- O login retorna um JWT. Nas rotas protegidas, envie-o como `Authorization: Bearer <TOKEN>`.
- As rotas de negócio também exigem `x-company-id`. O middleware verifica se o usuário autenticado tem vínculo ativo com a empresa; o identificador enviado pelo cliente não concede acesso por si só.
- As rotas de negócio aplicam autenticação antes do contexto da empresa. As rotas de empresas exigem autenticação e verificam autorização no serviço.
- Criar uma empresa cria também o vínculo `OWNER` do usuário responsável, na mesma transação.
- Leituras e alterações de recursos devem respeitar a empresa e as relações autorizadas. A API não deve ser tratada como se IDs de outra empresa fossem acessíveis apenas por serem conhecidos.

## API HTTP

A API usa o prefixo `/api`. A rota `GET /` é pública e retorna uma mensagem de boas-vindas.

| Módulo | Rotas registradas |
| --- | --- |
| Autenticação | `POST /api/auth/register`, `POST /api/auth/login` |
| Empresas | `POST /api/companies`, `GET /api/companies`, `GET /api/companies/:id`, `PUT /api/companies/:id`, `PATCH /api/companies/:id/deactivate`, `PATCH /api/companies/:id/activate` |
| Categorias | `POST /api/categories`, `GET /api/categories`, `GET /api/categories/:id`, `PUT /api/categories/:id`, `PATCH /api/categories/:id/deactivate`, `PATCH /api/categories/:id/activate` |
| Produtos | `POST /api/products`, `GET /api/products`, `GET /api/products/:id`, `PUT /api/products/:id`, `PATCH /api/products/:id/deactivate`, `PATCH /api/products/:id/activate` |
| Estoque | `POST /api/stock/movements/entry`, `POST /api/stock/movements/exit`, `POST /api/stock/movements/adjustment`, `GET /api/stock/movements`, `GET /api/stock/movements/:id`, `GET /api/stock/products/:productId/movements`, `GET /api/stock/low-stock` |
| Clientes | `POST /api/customers`, `GET /api/customers`, `GET /api/customers/:id`, `PUT /api/customers/:id`, `PATCH /api/customers/:id/deactivate`, `PATCH /api/customers/:id/activate`, `GET /api/customers/:id/purchases`, `GET /api/customers/:id/sales` |
| Fornecedores | `POST /api/suppliers`, `GET /api/suppliers`, `GET /api/suppliers/:id`, `PUT /api/suppliers/:id`, `PATCH /api/suppliers/:id/deactivate`, `PATCH /api/suppliers/:id/activate`, `GET /api/suppliers/:id/purchases` |
| Compras | `POST /api/purchases`, `GET /api/purchases`, `GET /api/purchases/:id`, `PUT /api/purchases/:id`, `PATCH /api/purchases/:id/confirm`, `PATCH /api/purchases/:id/receive`, `PATCH /api/purchases/:id/cancel`, `GET /api/purchases/:id/items` |
| Vendas | `POST /api/sales`, `GET /api/sales`, `GET /api/sales/:id`, `PUT /api/sales/:id`, `PATCH /api/sales/:id/finalize`, `PATCH /api/sales/:id/cancel`, `POST /api/sales/:id/payments`, `GET /api/sales/:id/payments` |
| Caixa | `POST /api/cash/registers`, `GET /api/cash/registers`, `POST /api/cash/open`, `GET /api/cash/current`, `POST /api/cash/withdrawals`, `POST /api/cash/supplies`, `POST /api/cash/close`, `GET /api/cash/sessions`, `GET /api/cash/sessions/:id`, `GET /api/cash/movements` |
| [Financeiro](docs/FINANCIAL.md#etapa-2) | `/api/financial/categories` e `/api/financial/accounts`, com consulta, criação, edição e ativação ou desativação. `Idempotency-Key` obrigatória nas escritas. |
| [Contas a pagar](docs/FINANCIAL.md#etapa-3) | `/api/financial/payables` para criar, listar, consultar, editar e cancelar títulos manuais. Etapa 3 implementada e homologada com 95 casos automatizados e oito testes manuais aprovados. |
| [Contas a receber](docs/FINANCIAL.md#etapa-4) | `/api/financial/receivables` para criar, listar, consultar, editar e cancelar títulos manuais. Etapa 4 implementada, testada e homologada. Foram aprovados 125 casos automatizados e oito testes manuais. |
| [Liquidações financeiras](docs/FINANCIAL.md#etapa-5) | Pagamentos e recebimentos parciais ou integrais com `POST /api/financial/{payables,receivables}/:id/settlements` e histórico em `GET /api/financial/{payables,receivables}/:id/transactions`. Etapa 5 encerrada com 171 casos automatizados aprovados na implementação e [12 cenários homologados no Insomnia](docs/FINANCIAL.md#homologação-manual-da-etapa-5). Sem movimentação do caixa operacional. |
| [Estornos financeiros](docs/FINANCIAL.md#etapa-6) | Estorno integral de uma liquidação por vez em contas a pagar e a receber, preservando a baixa original e recalculando o saldo. Etapa 6 encerrada com 221 casos automatizados aprovados na implementação e [15 cenários homologados no Insomnia](docs/FINANCIAL.md#homologação-manual-da-etapa-6). |
| [Parcelamentos financeiros](docs/FINANCIAL.md#etapa-7) | Etapa 7 encerrada com 285 testes individuais e [23 cenários manuais aprovados](docs/FINANCIAL.md#homologação-manual-da-etapa-7). Grupos de 2 a 120 títulos mensais, liquidação e estorno por parcela e cancelamento integral elegível. A etapa chegou a 36 endpoints. |
| [Resumo e fluxo de caixa](docs/FINANCIAL.md#etapa-8) | Etapa 8 encerrada com 308 testes individuais e [22 cenários aprovados](docs/FINANCIAL.md#homologação-da-etapa-8-no-insomnia) no Insomnia e na automação. Seis GET para resumo, realizado, projetado, próximos vencimentos, categorias e contas. Total de 42 endpoints financeiros. |
| [Compras e contas a pagar](docs/FINANCIAL.md#etapa-9) | Etapa 9 encerrada com [33 cenários homologados](docs/FINANCIAL.md#homologação-funcional-da-etapa-9) e 341 testes individuais aprovados na implementação. PATCH /api/purchases/:id/receive aceita geração opcional de 1 a 120 títulos. GET /api/financial/payables aceita purchaseId. Permanecem 42 endpoints financeiros. |
| [Vendas a prazo](docs/FINANCIAL.md#etapa-10) | Etapa 10 concluída em 29/12/2026 com [16 de 16 cenários manuais reduzidos aprovados](docs/FINANCIAL.md#homologação-manual-reduzida-da-etapa-10) e 372 testes individuais aprovados na implementação. OWNER e ADMIN podem financiar o saldo na finalização e cancelar a venda sem histórico de liquidações. Consulte por `GET /api/financial/receivables?saleId=...`. [Roteiro do Insomnia](docs/VENDAS_PRAZO.md). |
| [Financeiro e caixa físico](docs/FINANCEIRO_CAIXA.md) | Etapa 11 com integração opcional para liquidações e estornos em dinheiro. A migration obrigatória já foi aplicada ao banco local de desenvolvimento. Etapa 11 concluída em 01/01/2027 com 12/12 cenários manuais aprovados e auditoria local conciliada. O módulo financeiro tem 12 de 13 etapas implementadas e validadas (92,31%). Etapa 12 pendente. Mantém os 42 endpoints financeiros. |

Os exemplos a seguir usam `localhost:3333` e dados fictícios. Não reutilize a senha ou o segredo de demonstração fora de um ambiente local.

### 1. Cadastrar usuário e autenticar

```sh
curl -X POST http://localhost:3333/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Usuário de Teste","email":"teste@example.test","password":"Senha-Ficticia-123"}'
```

```sh
curl -X POST http://localhost:3333/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"teste@example.test","password":"Senha-Ficticia-123"}'
```

Use o campo `token` retornado no login nos exemplos protegidos.

### 2. Criar empresa

```sh
curl -X POST http://localhost:3333/api/companies \
  -H "Authorization: Bearer <TOKEN_JWT>" \
  -H "Content-Type: application/json" \
  -d '{"name":"Mercado de Exemplo"}'
```

A resposta contém `company`; use o `company.id` retornado como `x-company-id` nas rotas de negócio.

### 3. Consultar produtos da empresa

```sh
curl http://localhost:3333/api/products \
  -H "Authorization: Bearer <TOKEN_JWT>" \
  -H "x-company-id: <ID_DA_EMPRESA>"
```

### 4. Registrar entrada de estoque

```sh
curl -X POST http://localhost:3333/api/stock/movements/entry \
  -H "Authorization: Bearer <TOKEN_JWT>" \
  -H "x-company-id: <ID_DA_EMPRESA>" \
  -H "Content-Type: application/json" \
  -d '{"productId":"<ID_DO_PRODUTO>","quantity":5,"reason":"Reposição"}'
```

Para exemplos completos de caixa, incluindo criação de caixa, abertura, suprimento, sangria, fechamento e consultas, consulte [`api/CAIXA.md`](api/CAIXA.md).

## Situação do desenvolvimento

### Implementado

Os módulos acima estão montados em `api/src/app.ts`. A [Etapa 0](docs/ROADMAP.md#próximas-tarefas--financeiro) estabilizou o recebimento de compras nos cenários testados. A execução integrada registrou 14 testes aprovados, incluindo o agrupador de compras, sem falhas ou testes pulados. O responsável pelo projeto confirmou os 12 passos manuais no Insomnia.

### Ainda não implementado ou recomendado para evolução

- A pasta `apps/web/` existe, mas não contém uma aplicação web implementada.
- Falta medir a duração das travas em compras grandes e ampliar os ensaios de carga concorrente. Consulte a [estratégia transacional](docs/ARCHITECTURE.md#11-compras-e-estoque).

## Documentação relacionada

- [`AGENTS.md`](AGENTS.md): estrutura, convenções, regras de negócio, isolamento por empresa, consistência financeira e procedimentos seguros do projeto.
- [`api/CAIXA.md`](api/CAIXA.md): auditoria e regras detalhadas do caixa e das vendas relacionadas, rotas e exemplos Insomnia.
