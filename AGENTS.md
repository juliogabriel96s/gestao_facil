# Gestão Fácil — instruções para agentes

Estas instruções valem para todo o repositório. O Gestão Fácil é um SaaS de gestão comercial para pequenos negócios, especialmente mercadinhos. Priorize a separação dos dados das empresas, a precisão dos saldos e a rastreabilidade das operações.

## Regras obrigatórias

- Antes de editar, confira a raiz com `git rev-parse --show-toplevel`, examine `git status --short` e leia o fluxo afetado de ponta a ponta. Preserve alterações locais e limite o trabalho ao pedido.
- Nunca altere uma regra de negócio sem justificar a necessidade e explicar o impacto. Preserve contratos HTTP, permissões, dados históricos e compatibilidade entre módulos. Cubra mudanças de comportamento com testes de regressão.
- Nunca confie em identificadores de empresa enviados pelo cliente sem validar a autorização. Verifique também a empresa de cada recurso relacionado.
- Use transações para operações que exigem consistência entre estoque, compras, vendas, pagamentos e caixa. Uma falha deve desfazer todas as gravações relacionadas.
- Nunca exponha credenciais, senhas, hashes de senha, tokens ou chaves em respostas, logs, exemplos, testes ou commits. Não imprima o conteúdo do `.env` nem URLs de conexão sensíveis.
- Nunca execute reset do banco sem autorização explícita para essa operação e esse banco. Não faça commit ou push sem autorização.
- Valide alterações de implementação com build e testes pertinentes. Ao concluir, informe arquivos modificados, verificações executadas e resultados, limitações e riscos. Identifique o que ficou sem validação e o motivo.

## Estrutura e convenções atuais

A aplicação implementada fica em `api/`. Execute os comandos npm, Prisma e de testes nessa pasta. `apps/web/` ainda não tem implementação. A API usa Node.js, Express 5, TypeScript estrito, PostgreSQL e Prisma 6. O código segue MVC com uma camada de serviços.

| Caminho relativo a api/ | Responsabilidade |
| --- | --- |
| `src/server.ts` e `src/app.ts` | Inicialização, conexão, porta padrão 3333, JSON, CORS e montagem dos roteadores em `/api`. |
| `src/routes/` e `src/middlewares/` | Métodos e caminhos HTTP, autenticação e contexto da empresa. |
| `src/controllers/` | Extrair parâmetros e contexto, chamar validadores e serviços, traduzir o resultado para HTTP. |
| `src/utils/validators.ts` | Tipos de entrada, validação manual, normalização, filtros e paginação. |
| `src/services/` | Regras de negócio, permissões, cálculos e erros de domínio. |
| `src/models/` e `src/config/database.ts` | Consultas, seleções de campos, transações, travas e instância do Prisma Client. |
| `prisma/schema.prisma`, `prisma/migrations/` e `prisma.config.ts` | Modelo de dados, histórico SQL e configuração do Prisma. |
| `tests/cash.test.ts` e `CAIXA.md` | Testes de caixa e vendas, auditoria histórica, rotas e exemplos para Insomnia. Confira o comportamento vigente no código. |

- Siga o padrão de arquivos `saleRoutes.ts`, `saleController.ts`, `saleService.ts` e `saleModel.ts`. Use camelCase para funções e campos, PascalCase para tipos e classes, nomes de domínio em inglês e mensagens ao usuário em português brasileiro.
- Reutilize os tipos, seletores, enums, validadores e serviços existentes. Ao criar uma rota, confira o prefixo em `app.ts` e a ordem dos middlewares. Não edite manualmente `src/generated/prisma/` ou `dist/`.
- Siga o contrato `ValidationResult` dos validadores. Verifique `valid` antes de usar `data`. Valide corpo, parâmetros, datas, valores e limites de paginação. Preserve campos de resposta e metadados existentes.
- Siga os erros de domínio com `statusCode` e o tratamento do controller correspondente. Use 400 para entrada inválida, 401 para autenticação ausente ou inválida, 403 para permissão insuficiente, 404 para recurso ausente no escopo e 409 para conflitos conforme o contrato da rota. Responda com mensagem genérica em falhas internas. Não devolva detalhes do Prisma ou da pilha.

## Autenticação e isolamento por empresa

- `/api/auth/register` e `/api/auth/login` são públicos. O serviço usa bcryptjs e JWT. Nas rotas protegidas, `authMiddleware` valida o Bearer, consulta o usuário ativo e preenche `req.user`. Obtenha o responsável da sessão autenticada.
- Nas rotas de negócio, aplique `authMiddleware` antes de `companyMiddleware`. O header `x-company-id` seleciona uma empresa. `authorizeCompanyAccess` verifica empresa e vínculo `Membership` ativos. Use `req.companyContext`, `context.company.id` e `assertCompanyRole` conforme a ação.
- Aplique o escopo às leituras, contagens, escritas, relações e SQL parametrizado. Para registros sem `companyId`, siga a relação autorizada, como pagamento → venda e sessão → caixa físico. Nunca aceite IDs de outra empresa, mesmo que o usuário participe das duas.
- `/api/companies` usa autenticação e autorização no serviço. A criação inclui o vínculo `OWNER` na mesma transação. `OWNER` e `ADMIN` editam a empresa. Só `OWNER` altera sua ativação. A reativação verifica o vínculo ativo mesmo com a empresa inativa.
- `OWNER`, `ADMIN` e `MANAGER` gerenciam cadastros, compras, movimentos manuais de estoque e caixas físicos. `CASHIER` também opera vendas e sessões de caixa. Cancelar venda concluída exige um dos três primeiros perfis. `EMPLOYEE` não opera caixa. Confira as verificações de cada serviço antes de alterar acesso de leitura ou escrita.

## Regras de negócio vigentes

- **Cadastros.** Preserve ativação e desativação de categorias, produtos, clientes e fornecedores. Respeite a unicidade por empresa de nome de categoria e caixa, SKU, código de barras e documento em cada cadastro de cliente ou fornecedor. Ao associar uma nova categoria, confira empresa e situação ativa. O histórico de compras do cliente consulta vendas. Compras de fornecedores são outro fluxo.
- **Estoque.** Entrada aumenta o saldo. Saída depende de estoque suficiente. Ajuste recebe o saldo contado e registra a diferença com sinal quando há mudança. Estoque baixo considera `stock <= minStock`. O cadastro e a edição de produto ainda aceitam `stock` diretamente. Preserve essa compatibilidade e use os fluxos de movimentação para novas operações que exijam histórico.
- **Compras.** Edite apenas `DRAFT`. Confirmar passa para `PENDING`. Receber uma compra pendente gera entradas de estoque e passa para `RECEIVED` uma única vez. Só rascunhos e pendentes podem ser cancelados. Preserve descontos e despesas adicionais no cálculo.
- **Vendas e pagamentos.** Edite e receba pagamentos em `DRAFT`. A soma aprovada não pode exceder o total e deve coincidir com ele na finalização. Finalizar exige uma única sessão aberta do operador na empresa, baixa estoque, registra os recebimentos e vincula a venda `COMPLETED` à sessão. Não associe pagamentos antigos retroativamente.
- **Caixa.** Uma sessão aberta por caixa físico. Operações manuais e fechamento usam a sessão do operador. Havendo ambiguidade, exija a identificação prevista na rota. Não movimente sessões fechadas nem permita sangria acima do disponível. Preserve responsáveis pela abertura, movimentos e fechamento.
- **Conciliação.** Saldo esperado = abertura + recebimentos em dinheiro + suprimentos − sangrias − devoluções efetivas em dinheiro. Diferença = contado − esperado. Pix, cartões e demais meios eletrônicos não aumentam o saldo físico. Totais de recebimentos por método são brutos.
- **Cancelamento.** Venda concluída devolve estoque uma única vez. Preserve pagamentos e movimentos originais. A devolução física integral exige `cashRefundConfirmed: true`, recebimento correspondente, saldo suficiente e sessão original aberta. Sem confirmação, não desconte dinheiro. Respeite os indicadores de reembolso pendente. Não reabra sessões nem simule estornos bancários.

## Consistência e concorrência

- Use `Prisma.Decimal` e o arredondamento já empregado nos serviços. Respeite as escalas do schema, em geral duas casas para dinheiro e três para quantidades. Não use ponto flutuante para acumular saldos.
- Dentro de `prisma.$transaction`, use o cliente `tx` em todas as gravações relacionadas. Revalide estado e saldo sob trava. Preserve `FOR UPDATE`, atualizações condicionais, ordem de bloqueio dos produtos e índices únicos. Retornar um erro como valor após gravar pode confirmar a transação. Veja `runSaleTransaction` em `saleModel.ts`.
- `Idempotency-Key` é opcional. Sangrias e suprimentos compartilham a chave por empresa. Pagamentos usam a chave por venda. Reenvios devem reutilizar a chave original. Sem ela, pedidos iguais podem gerar lançamentos distintos. Há também unicidade por pagamento e tipo de movimento. Não presuma idempotência geral nem repetição automática da resposta original.

## Banco e migrations

1. Confirme o ambiente, o banco e o schema de destino sem divulgar segredos. Confira `npx prisma migrate status`, o histórico aplicado e as pendências. O status sozinho não detecta toda divergência estrutural.
2. Prepare migrations incrementais e revise o SQL. Preserve migrations já aplicadas. Confira duplicidades, órfãos, restrições e dados legados. Verifique também objetos definidos em SQL, como o índice parcial `CashSession_one_open` e a restrição `CashMovement_positive`.
3. Antes de aplicar em banco persistente, obtenha autorização para o destino, faça backup completo fora do repositório e valide o arquivo. Pare e informe divergências inesperadas, inconsistências ou falha no backup. Não use reset ou `db push` para contornar problemas.
4. Com as pendências esperadas confirmadas, use `npx prisma migrate deploy`. Confira novamente o status, compare a estrutura com o schema usando `prisma migrate diff` e verifique a preservação dos dados e das restrições SQL.

## Validação e entrega

- Use `api/.env.example` como referência local. Não versione o `.env`. Em uma instalação limpa, use `npm ci` e gere o cliente antes do build. Para alterações Prisma, execute `npx prisma validate` e `npx prisma generate`.
- Execute `npm run build` e os testes pertinentes. Para caixa e compras, use `node --import tsx --test tests/cash.test.ts tests/purchase.test.ts`. Não há script `npm test`. As integrações exigem `CASH_INTEGRATION=1` e `PURCHASE_INTEGRATION=1`, respectivamente. Preserve a verificação do diretório temporário `gf-receive-*` da suíte de compras e confirme o destino antes de preparar as migrations conforme o README.
- Para os testes financeiros, siga `docs/FINANCIAL.md`. Preserve a verificação do cluster temporário `gf-receive-financial-*` e a exigência de bancos vazios exclusivos para ensaios de migrations. Confira também CHECKs, índice de expressão e gatilho de imutabilidade diretamente no PostgreSQL, pois o diff Prisma não cobre todos esses objetos.
- Execute a integração apenas em PostgreSQL isolado com dados fictícios, migrations preparadas e a URL de teste exigida pelo arquivo. Não remova essa proteção nem use o banco de desenvolvimento para testes destrutivos. Para teste manual autorizado, use `npm run dev` e os exemplos de `CAIXA.md`.
- Em mudanças financeiras, teste empresas e perfis distintos, pagamentos mistos, concorrência, reenvios, saldo insuficiente, cancelamento, fechamento e rollback conforme o fluxo afetado. Diferencie revisão estática, build, testes unitários, integração HTTP e testes manuais. Para alterações apenas documentais, confira o conteúdo, caminhos e escopo do diff.
- O Git fica na raiz comum, com branch principal `main`. Confira `git status --short`, `git diff`, arquivos novos e eventuais mudanças no índice. Preserve os dois `.gitignore`, o lockfile, schema, migrations, testes e documentação. Mantenha backups, dumps, logs, credenciais e artefatos gerados fora do Git. Não descarte trabalho alheio.

## Recomendações futuras

Avaliar testes automatizados adicionais para compras e estoque e ampliar a cobertura de concorrência. Qualquer proposta de restringir a edição direta de estoque ou tornar obrigatória a chave de idempotência precisa de análise de compatibilidade e justificativa antes da implementação. Essas propostas não são regras atuais da API.
