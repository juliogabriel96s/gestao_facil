# Roadmap do Gestão Fácil

O objetivo da primeira versão comercial é permitir que um pequeno comércio cadastre mercadorias, receba compras, venda no balcão, feche o caixa e acompanhe o que deve pagar e receber. A sequência abaixo é uma proposta de produto, sem previsão de datas.

## Diagnóstico e leitura do plano

Revisão inicial em `1c62719`, atualizada no encerramento da Etapa 0. O [README](../README.md), o [AGENTS.md](../AGENTS.md), a [auditoria de caixa](../api/CAIXA.md) e a [arquitetura](ARCHITECTURE.md) dão contexto. Para avaliar as entregas, foram considerados os [roteadores](../api/src/routes/), [middlewares](../api/src/middlewares/), [controllers](../api/src/controllers/), [serviços](../api/src/services/), [models](../api/src/models/), [validadores](../api/src/utils/validators.ts), [schema](../api/prisma/schema.prisma), [migrations](../api/prisma/migrations/) e [testes](../api/tests/).

- **Base utilizável na API.** O monólito Express e TypeScript usa Prisma e PostgreSQL. Dez módulos possuem implementação. O vínculo entre usuário e empresa determina o perfil. A aplicação precisa conferir a empresa de cada relação, pois uma chave estrangeira por ID não basta.
- **Recebimento de compras.** A Etapa 0 corrigiu a confirmação parcial reproduzida em PostgreSQL. O [fluxo transacional](ARCHITECTURE.md#11-compras-e-estoque) bloqueia os produtos em ordem, valida antes de gravar e protege contra repetição.
- **Limites atuais.** O produto aceita edição direta de saldo. As chaves são obrigatórias nas escritas financeiras e opcionais nas operações comerciais que as aceitam. Pendências de reembolso podem exigir conciliação externa. Caixa físico, pagamentos de venda e contas financeiras têm finalidades diferentes. O schema inclui títulos a pagar e receber. A API financeira cobre os dois cadastros e os títulos manuais a pagar e a receber.
- **Prontidão.** Há testes de compras, estoque, caixa e vendas. A integração HTTP é opcional. Não há aplicação web implementada nem evidência suficiente no repositório para certificar operação em produção.

### Convenções

Cada fase indica o resultado esperado, a prioridade, os pré-requisitos, o risco dominante e a condição de saída. Cada item descreve a funcionalidade e sua finalidade, seguidas de situação, prioridade, dependência, aceite e risco. O aceite é uma meta verificável. A caixa marcada indica conclusão no escopo descrito.

- **Concluído** indica entrega delimitada e verificável. **Parcialmente implementado** indica base presente com escopo ou validação ainda incompletos. **Em desenvolvimento** exige trabalho ativo confirmado. **Pendente** indica trabalho necessário sem entrega identificada. **Planejado para versões futuras** indica escopo adiado.
- **P0** protege dados ou bloqueia operação segura. **P1** compõe a primeira versão comercial proposta. **P2** amplia o produto depois do núcleo. **P3** depende de demanda e viabilidade.
- As fases agrupam entregas. Começar os controles da fase 9 junto às fases 1 e 2, antecipar a gestão mínima de acessos da fase 4 e integrar as telas a cada fluxo estabilizado. Nenhum módulo financeiro deve avançar sem isolamento, autorização, precisão decimal, rastreabilidade e testes de falha.

## Fase 1. Fundação do sistema

**Parcialmente implementado · P0** — Sustentar várias empresas na mesma API.
- **Dependências** — Repositório e PostgreSQL.
- **Conclusão** — Duas empresas operam com vínculos distintos e nenhuma leitura ou escrita cruzada.
- **Risco principal** — Vazamento entre empresas.

- [ ] **Autenticação com bcryptjs e JWT para identificar o operador** — Parcialmente implementado · P0
  - Dependência — Usuário ativo. Aceite — Testar login, expiração, credencial inválida e bloqueio após desativação. Risco — Sessão indevida.
- [ ] **Empresas para separar os negócios do usuário** — Parcialmente implementado · P0
  - Dependência — Autenticação. Aceite — Testar criação atômica com OWNER, edição e reativação autorizada. Risco — Empresa sem responsável.
- [ ] **Multi-tenancy por Membership e x-company-id para limitar dados** — Parcialmente implementado · P0
  - Dependência — Empresas. Aceite — Negar IDs cruzados em relações, listas, totais e escritas inclusive com vínculo duplo. Risco — Exposição indireta.
- [ ] **Banco de dados para preservar saldos e histórico** — Parcialmente implementado · P0
  - Dependência — Prisma e SQL. Aceite — Recriar banco isolado por migrations e conferir restrições e dados legados. Risco — Divergência estrutural.
- [x] **Arquitetura MVC com serviços para separar regras e HTTP** — Concluído · P1
  - Dependência — Express e Prisma. Aceite — Camadas e composição identificáveis em app.ts e no fluxo de vendas. Risco — Regras dispersas nos models.
- [x] **Versionamento para rastrear alterações** — Concluído · P1
  - Dependência — Git. Aceite — Raiz comum com histórico de fontes, lockfile e migrations versionados. Risco — Alterações sem revisão.
- [x] **Documentação técnica para orientar manutenção** — Concluído · P1
  - Dependência — Código versionado. Aceite — README, AGENTS, CAIXA e ARCHITECTURE disponíveis com referências aos fluxos. Risco — Instruções desatualizadas.

## Fase 2. Gestão comercial

**Parcialmente implementado · P0** — Concluir o ciclo de compra, venda e fechamento com saldos explicáveis.
- **Dependências** — Fase 1 e testes isolados.
- **Conclusão** — Reconciliar movimentos e saldos após sucesso, erro, concorrência e reenvio.
- **Risco principal** — Gravação parcial.

- [ ] **Categorias para organizar produtos** — Parcialmente implementado · P1
  - Dependência — Empresa. Aceite — Testar nomes por empresa e rejeitar associação a categoria inativa. Risco — Referência cruzada.
- [ ] **Produtos para precificar e identificar mercadorias** — Parcialmente implementado · P1
  - Dependência — Categorias opcionais. Aceite — Verificar SKU, código de barras, preços e impacto da edição direta de stock. Risco — Saldo sem histórico.
- [ ] **Estoque para controlar entradas, saídas e ajustes** — Parcialmente implementado · P0
  - Dependência — Produtos. Aceite — Duas saídas concorrentes não geram saldo negativo e ajuste registra diferença correta. Risco — Perda de atualização.
- [ ] **Clientes para consultar histórico de vendas** — Parcialmente implementado · P1
  - Dependência — Empresa e vendas. Aceite — Validar documento, ativação e histórico restrito ao cliente da empresa. Risco — Histórico misturado.
- [ ] **Fornecedores para rastrear abastecimento** — Parcialmente implementado · P1
  - Dependência — Empresa e compras. Aceite — Conferir documento, ativação e lista de compras por fornecedor. Risco — Compra atribuída incorretamente.
- [x] **Recebimento único de compras nos cenários da Etapa 0** — Concluído · P0
  - Dependência — Fornecedor e produtos. Aceite verificado — Falha no segundo item desfez as escritas, a nova tentativa gerou uma entrada por item e o reenvio foi recusado. Risco residual — Contenção em compras grandes.
- [ ] **Vendas para baixar estoque na conclusão** — Parcialmente implementado · P0
  - Dependência — Produtos, pagamentos e sessão. Aceite — Testar rascunho, baixa única, falta de sessão e reposição única no cancelamento. Risco — Baixa duplicada.
- [ ] **Pagamentos para compor o total da venda** — Parcialmente implementado · P0
  - Dependência — Venda em rascunho. Aceite — Verificar centavos, meios mistos, excesso, falta e reenvio com a mesma chave. Risco — Cobrança duplicada.
- [ ] **Controle de caixa para conciliar numerário** — Parcialmente implementado · P0
  - Dependência — Operador e caixa físico. Aceite — Validar abertura única, suprimento, sangria, devolução confirmada, fechamento e diferença sem somar Pix ao dinheiro. Risco — Fechamento divergente.

## Fase 3. Gestão financeira

**Parcialmente implementado · P1** — Mostrar obrigações, direitos e liquidez do comércio.
- **Dependências** — Fases 1 e 2 estabilizadas e perfis definidos.
- **Conclusão** — Reproduzir saldos de títulos pelo histórico e separar realizado de previsto.
- **Risco principal** — Duplicar venda ou recebimento.

- [x] **Contas a pagar para acompanhar dívidas com fornecedores** — Títulos manuais implementados e homologados na Etapa 3 · P1
  - Dependência — Fornecedor e empresa. Aceite — Criar obrigação e consultar valor aberto por fornecedor. Risco — Duplicidade de origem.
- [x] **Contas a receber para acompanhar créditos de clientes** — Títulos manuais implementados e homologados na Etapa 4 · P1
  - Dependência — Cliente e empresa. Aceite — Exibir crédito manual e saldo por cliente sem alterar vendas quitadas. Risco — Receita em dobro.
- [ ] **Despesas para registrar gastos operacionais** — Pendente · P1
  - Dependência — Títulos a pagar. Aceite — Registrar aluguel sem gerar entrada de estoque. Risco — Confundir despesa com baixa.
- [ ] **Receitas para registrar entradas independentes** — Pendente · P1
  - Dependência — Títulos a receber. Aceite — Distinguir receita avulsa de venda já recebida. Risco — Dupla contabilização.
- [x] **Categorias e contas financeiras** — Concluída a Etapa 2 · P1
  - Dependência — Empresa. Aceite — Filtrar por categoria e preservar histórico após inativação. Risco — Reclassificação indevida.
- [x] **Parcelamentos para dividir obrigações** — Parcelamentos manuais homologados · P2
  - Dependência — Títulos e vencimentos. Aceite — Soma das parcelas igual ao original inclusive centavo residual. Risco — Arredondamento.
- [ ] **Vencimentos para priorizar cobranças e pagamentos** — Pendente · P1
  - Dependência — Títulos e calendário local. Aceite — Separar vencido, hoje e futuro sem incluir quitados. Risco — Mudança de data por fuso.
- [x] **Pagamentos e recebimentos parciais para reduzir saldo gradualmente** — Concluído na Etapa 5 · P1
  - Dependência — Títulos e transações. Aceite — Baixas concorrentes não excedem o saldo e reenvio não duplica. Risco — Liquidação excessiva.
- [ ] **Fluxo de caixa para prever disponibilidade** — Pendente · P1
  - Dependência — Vencimentos e baixas. Aceite — Comparar previsto e realizado por período sem somar duas vezes a mesma origem. Risco — Projeção incorreta.
- [ ] **Conciliação financeira para identificar diferenças** — Pendente · P1
  - Dependência — Histórico de baixas. Aceite — Conferir manualmente valores por meio e registrar divergências e responsável. Risco — Diferença ocultada.
- [ ] **Indicadores de lucratividade para avaliar resultado** — Planejado para versões futuras · P2
  - Dependência — Custos históricos e despesas. Aceite — Conferir resultado com período de referência e método de custo definido. Risco — Lucro distorcido.

## Fase 4. Gestão administrativa

**Parcialmente implementado · P1** — Delegar tarefas com responsabilidade individual.
- **Dependências** — Identidade e vínculos.
- **Conclusão** — Proprietário concede e revoga acesso com histórico verificável.
- **Risco principal** — Escalada de privilégios.

- [ ] **Gestão de funcionários para identificar a equipe** — Planejado para versões futuras · P2
  - Dependência — Vínculos. Aceite — Desligamento preserva autoria e não afeta outra empresa. Risco — Exclusão de histórico.
- [ ] **Usuários e permissões para administrar vínculos existentes** — Parcialmente implementado · P0
  - Dependência — OWNER e Membership. Aceite — Adicionar operador, mudar perfil e revogar acesso sem perder o último proprietário. Risco — Bloqueio da empresa.
- [ ] **Controle por função para restringir ações** — Parcialmente implementado · P0
  - Dependência — Perfis existentes. Aceite — Cobrir perfis em vendas, caixa, cancelamento e futuro Financeiro. Risco — Permissão excessiva.
- [ ] **Configurações por empresa para adaptar preferências** — Planejado para versões futuras · P2
  - Dependência — Empresa. Aceite — Alterar preferência em uma empresa sem afetar outra. Risco — Configuração compartilhada.
- [ ] **Auditoria de operações para atribuir responsabilidade** — Parcialmente implementado · P0
  - Dependência — Operador autenticado. Aceite — Rastrear recebimento, cancelamento, baixa, ajuste e mudança de permissão por empresa, autor e horário. Risco — Ação sem autoria.
- [ ] **Histórico de alterações para investigar mudanças cadastrais** — Planejado para versões futuras · P2
  - Dependência — Auditoria. Aceite — Reconstruir alteração de preço com antes e depois sem dados sensíveis. Risco — Retenção excessiva.

## Fase 5. Relatórios e inteligência gerencial

**Parcialmente implementado · P1** — Responder o que vendeu, o que falta e quanto há a receber.
- **Dependências** — Movimentos e critérios de período.
- **Conclusão** — Totais conferem com operações de referência da empresa selecionada.
- **Risco principal** — Agregação incorreta.

- [ ] **Relatórios de vendas para conferir faturamento** — Parcialmente implementado · P1
  - Dependência — Vendas e pagamentos. Aceite — Consolidar período com cancelamentos separados e sem multiplicar vendas por pagamento. Risco — Total inflado.
- [ ] **Relatórios de compras para acompanhar abastecimento** — Parcialmente implementado · P1
  - Dependência — Compras. Aceite — Separar pendentes e recebidas com descontos e despesas. Risco — Contar rascunhos.
- [ ] **Relatórios de estoque para explicar saldo** — Parcialmente implementado · P1
  - Dependência — Movimentos e produtos. Aceite — Comparar saldo e histórico indicando divergências por edição direta. Risco — Histórico incompleto.
- [ ] **Relatórios financeiros para cobrar e pagar em dia** — Pendente · P1
  - Dependência — Fase 3. Aceite — Totais por vencimento e situação coincidem com títulos. Risco — Somar saldo quitado.
- [ ] **Produtos mais vendidos para orientar reposição** — Planejado para versões futuras · P2
  - Dependência — Itens vendidos. Aceite — Ordenar quantidades por período excluindo canceladas. Risco — Unidades incompatíveis.
- [ ] **Produtos com estoque baixo para alertar reposição** — Parcialmente implementado · P1
  - Dependência — Consulta low-stock. Aceite — Incluir igualdade com mínimo e testar isolamento e paginação. Risco — Omissão de itens.
- [ ] **Margem de lucro para orientar preços** — Planejado para versões futuras · P2
  - Dependência — Custo histórico. Aceite — Conferir descontos e custo da época em venda conhecida. Risco — Uso de custo atual.
- [ ] **Curva ABC para priorizar mercadorias** — Planejado para versões futuras · P2
  - Dependência — Vendas consolidadas. Aceite — Documentar métrica, faixas e participação acumulada reproduzível. Risco — Classificação enganosa.
- [ ] **Dashboard gerencial para resumir o dia** — Pendente · P1
  - Dependência — Consultas consolidadas. Aceite — Cada indicador abre detalhe com mesmo período e total. Risco — Filtros divergentes.
- [ ] **Exportação de relatórios para análise externa** — Planejado para versões futuras · P2
  - Dependência — Relatórios e autorização. Aceite — Arquivo respeita filtros, empresa e campos permitidos. Risco — Exposição de dados.

## Fase 6. Frontend administrativo

**Pendente · P1** — Permitir gestão sem ferramentas de API.
- **Dependências** — Contratos estáveis e perfis.
- **Conclusão** — Lojista conclui cadastro, recebimento e consulta financeira em telas responsivas.
- **Risco principal** — Contexto da empresa desatualizado.

- [ ] **Escolha da stack frontend para reduzir manutenção** — Pendente · P1
  - Dependência — Contratos HTTP. Aceite — Registrar decisão após protótipo de login e listagem com custo de manutenção avaliado. Risco — Complexidade prematura.
- [ ] **Design system mínimo para padronizar formulários** — Pendente · P1
  - Dependência — Stack escolhida. Aceite — Reutilizar campos de moeda, quantidade, data e confirmação com foco visível. Risco — Entrada ambígua.
- [ ] **Layout responsivo para celular e computador** — Pendente · P1
  - Dependência — Componentes. Aceite — Fluxos essenciais utilizáveis em tela estreita e por teclado. Risco — Ações ocultas.
- [ ] **Autenticação web para iniciar e encerrar sessão** — Pendente · P0
  - Dependência — API de autenticação. Aceite — Tratar expiração e limpar dados locais ao sair. Risco — Sessão exposta.
- [ ] **Seleção de empresa para trabalhar no contexto certo** — Pendente · P0
  - Dependência — Empresas autorizadas. Aceite — Troca limpa dados anteriores e descarta respostas atrasadas. Risco — Cache cruzado.
- [ ] **Dashboard inicial para acessar prioridades** — Pendente · P1
  - Dependência — Indicadores da fase 5. Aceite — Mostrar empresa, período, pendências e estados vazios. Risco — Decisão com dados antigos.
- [ ] **Interfaces dos módulos para operar o negócio** — Pendente · P1
  - Dependência — APIs comerciais, administrativas e financeiras. Aceite — Completar cadastros, compras, estoque, clientes, fornecedores, vendas, pagamentos, caixa, títulos e acessos por perfil. Risco — Ações incompletas.
- [ ] **Integração HTTP para aplicar contratos comuns** — Pendente · P0
  - Dependência — Autenticação e contexto. Aceite — Enviar empresa correta e preservar chave em reenvios suportados. Risco — Duplicação após timeout.
- [ ] **Tratamento de erros para orientar recuperação** — Pendente · P1
  - Dependência — Contratos HTTP. Aceite — Exibir validação, acesso negado, conflito e indisponibilidade sem detalhes internos. Risco — Repetição insegura.
- [ ] **Experiência do usuário para reduzir erros no balcão** — Pendente · P1
  - Dependência — Fluxos navegáveis. Aceite — Usuário piloto opera valores em reais, datas locais e quantidades fracionadas sem assistência técnica. Risco — Confusão decimal.

## Fase 7. PDV (Ponto de Venda)

**Pendente · P1** — Atender filas com venda e fechamento confiáveis.
- **Dependências** — API comercial e componentes web.
- **Conclusão** — Operador abre sessão, vende, corrige erro e fecha com totais conferidos.
- **Risco principal** — Venda duplicada após interrupção.

- [ ] **Interface do operador para reduzir etapas** — Pendente · P1
  - Dependência — Sessão e perfil. Aceite — Exibir empresa, caixa e operador e orientar quando houver sessões ambíguas. Risco — Caixa incorreto.
- [ ] **Busca rápida para localizar produtos** — Pendente · P1
  - Dependência — Catálogo. Aceite — Localizar item ativo por nome ou SKU em catálogo representativo. Risco — Lentidão.
- [ ] **Leitura de código de barras para agilizar inclusão** — Pendente · P1
  - Dependência — Busca por código. Aceite — Validar leitor de teclado, zeros iniciais e código desconhecido. Risco — Produto errado.
- [ ] **Carrinho para montar venda em rascunho** — Pendente · P1
  - Dependência — Itens e quantidades. Aceite — Alterar e remover itens fracionados com total igual ao da API. Risco — Totais divergentes.
- [ ] **Descontos para ajustar preço da venda** — Pendente · P1
  - Dependência — Carrinho e regras da API. Aceite — Exibir desconto por item e geral e rejeitar excesso. Risco — Total negativo.
- [ ] **Pagamentos mistos para dividir o valor** — Pendente · P1
  - Dependência — API de pagamentos. Aceite — Venda em Pix e dinheiro fecha pelo total e afeta numerário só pela parte em espécie. Risco — Dupla baixa.
- [ ] **Troco para orientar entrega em dinheiro** — Pendente · P1
  - Dependência — Parcela em espécie. Aceite — Em R$ 18 pagos com R$ 20 exibir R$ 2 e registrar R$ 18 na API. Risco — Registrar valor entregue como receita.
- [ ] **Cancelamento para corrigir vendas** — Pendente · P0
  - Dependência — Perfil e sessão original. Aceite — Exibir efeitos em estoque e reembolso, exigir confirmação física e sinalizar pendências. Risco — Estorno fictício.
- [ ] **Comprovantes para consulta do cliente** — Pendente · P1
  - Dependência — Venda concluída. Aceite — Reemitir comprovante identificado como não fiscal sem repetir a operação. Risco — Confusão fiscal.
- [ ] **Integração com estoque e caixa para finalizar uma vez** — Pendente · P0
  - Dependência — Finalização transacional. Aceite — Após perda de resposta consultar estado antes de repetir e conferir movimentos únicos. Risco — Reenvio indevido.
- [ ] **Atalhos de teclado para agilizar atendimento** — Planejado para versões futuras · P2
  - Dependência — Fluxos estáveis. Aceite — Operar busca e pagamento sem mouse com confirmação de ação crítica. Risco — Acionamento acidental.

## Fase 8. Estrutura comercial do SaaS

**Pendente · P2** — Administrar clientes pagantes da plataforma.
- **Dependências** — MVP validado e política comercial.
- **Conclusão** — Ciclo de assinatura testado sem interferência nas contas das lojas.
- **Risco principal** — Mistura de cobrança SaaS e venda do lojista.

- [ ] **Planos de assinatura para definir oferta** — Planejado para versões futuras · P2
  - Dependência — Validação comercial. Aceite — Documentar recursos e preço por plano. Risco — Oferta complexa.
- [ ] **Período de teste para experimentar o produto** — Planejado para versões futuras · P2
  - Dependência — Planos. Aceite — Simular início e fim sem apagar histórico. Risco — Perda de acesso inesperada.
- [ ] **Gestão de assinaturas para controlar ciclo contratual** — Planejado para versões futuras · P2
  - Dependência — Planos e empresas. Aceite — Testar ativação, alteração e cancelamento. Risco — Estado inconsistente.
- [ ] **Limites por plano para controlar uso** — Planejado para versões futuras · P2
  - Dependência — Assinatura e métricas. Aceite — Testar fronteiras e redução de plano preservando dados. Risco — Bloqueio do caixa.
- [ ] **Cobranças recorrentes para automatizar faturamento SaaS** — Planejado para versões futuras · P2
  - Dependência — Provedor e assinatura. Aceite — Reprocessar notificação sem cobrar duas vezes. Risco — Cobrança duplicada.
- [ ] **Onboarding de empresas para iniciar operação assistida** — Pendente · P1
  - Dependência — Cadastro e perfis. Aceite — Criar proprietário, cadastrar produtos e ensaiar primeiro fechamento. Risco — Configuração incorreta.
- [ ] **Painel da plataforma para suporte restrito** — Planejado para versões futuras · P2
  - Dependência — Autorização administrativa separada. Aceite — Auditar ações e impedir acesso comercial indiscriminado. Risco — Acesso global indevido.
- [ ] **Gestão de assinantes para acompanhar situação comercial** — Planejado para versões futuras · P2
  - Dependência — Assinaturas. Aceite — Listar situação e histórico contratual sem expor vendas internas. Risco — Vazamento entre clientes.

## Fase 9. Segurança, qualidade e produção

**Parcialmente implementado · P0** — Operar e recuperar o serviço com segurança desde a primeira entrega.
- **Dependências** — Aplicação versionada e ambientes isolados.
- **Conclusão** — Evidências de testes, restauração, monitoramento e reversão antes de liberar clientes.
- **Risco principal** — Indisponibilidade ou perda de dados.

- [ ] **Testes unitários para fixar regras** — Parcialmente implementado · P0
  - Dependência — Serviços e validadores. Aceite — Cobrir dinheiro, arredondamento, estados e perfis além dos testes de caixa. Risco — Regressão silenciosa.
- [ ] **Testes de integração para verificar PostgreSQL real** — Parcialmente implementado · P0
  - Dependência — Banco isolado e migrations. Aceite — Manter a cobertura de compras, estoque, caixa e vendas e ampliar para títulos com rollback. Risco — Integração pulada.
- [ ] **Testes end-to-end para validar jornada completa** — Pendente · P1
  - Dependência — Web e PDV. Aceite — Automatizar login, compra, venda, cancelamento e fechamento. Risco — Falha entre camadas.
- [ ] **Testes multi-tenant para impedir acesso cruzado** — Parcialmente implementado · P0
  - Dependência — Duas empresas fictícias. Aceite — Cobrir vínculo duplo, usuário sem vínculo, relações, contagens e exportações quando disponíveis. Risco — Exposição de dados.
- [ ] **Testes de concorrência para proteger saldo** — Parcialmente implementado · P0
  - Dependência — PostgreSQL isolado. Aceite — Disputar último item, recebimento, baixa e fechamento e verificar estado final. Risco — Condições de corrida.
- [ ] **Testes de desempenho para dimensionar operação** — Pendente · P1
  - Dependência — Carga representativa. Aceite — Definir metas antes do ensaio e medir busca, venda e fechamento longo. Risco — Filas sob bloqueio.
- [ ] **Segurança da API para proteger dados** — Parcialmente implementado · P0
  - Dependência — Autenticação e autorização. Aceite — Revisar origens CORS, transporte seguro, segredos, erros e permissões por rota. Risco — Exposição de informações.
- [ ] **Rate limiting para conter abuso** — Pendente · P0
  - Dependência — Identificação de cliente e ambiente. Aceite — Limitar excesso em autenticação sem bloquear operação normal da loja. Risco — Bloqueio coletivo.
- [ ] **Logs estruturados para investigar incidentes** — Pendente · P0
  - Dependência — Política de dados. Aceite — Correlacionar falhas por requisição sem credenciais ou conteúdo pessoal desnecessário. Risco — Dados sensíveis em logs.
- [ ] **Monitoramento para detectar indisponibilidade** — Pendente · P0
  - Dependência — Métricas e responsáveis. Aceite — Simular falha e confirmar alerta e resposta. Risco — Incidente despercebido.
- [ ] **Backups automatizados para preservar histórico** — Pendente · P0
  - Dependência — Banco de produção planejado. Aceite — Verificar cópia protegida, retenção e alerta de falha. Risco — Cópia inutilizável.
- [ ] **Recuperação de dados para retomar operação** — Pendente · P0
  - Dependência — Backups. Aceite — Restaurar em ambiente isolado e conferir saldos e tempos contra metas acordadas. Risco — Perda de movimentos.
- [ ] **CI/CD para reproduzir entregas** — Pendente · P1
  - Dependência — Build e suíte isolada. Aceite — Pipeline bloqueia falhas e distingue integração executada de pulada. Risco — Falso sucesso.
- [ ] **Deploy para publicar com controle** — Pendente · P0
  - Dependência — Artefato e migrations revisadas. Aceite — Ensaiar publicação e recuperação compatível com o schema. Risco — Versões incompatíveis.
- [ ] **Homologação para ensaiar entregas** — Pendente · P0
  - Dependência — Infraestrutura isolada. Aceite — Validar versão com dados fictícios e configuração separada. Risco — Uso acidental de produção.
- [ ] **Produção para operar clientes** — Pendente · P0
  - Dependência — Homologação e recuperação. Aceite — Validar acesso restrito, alertas, suporte e verificação pós-publicação. Risco — Interrupção no balcão.
- [ ] **Adequação à LGPD para proteger dados pessoais** — Pendente · P0
  - Dependência — Inventário e revisão especializada. Aceite — Documentar finalidades, retenção, atendimento de titulares e resposta a incidentes com responsáveis. Risco — Tratamento inadequado.

## Fase 10. Expansão futura

**Planejado para versões futuras · P3** — Ampliar alcance conforme demanda comprovada.
- **Dependências** — Núcleo estável e validação do segmento.
- **Conclusão** — Liberar cada integração após piloto isolado com reconciliação e suporte.
- **Risco principal** — Complexidade operacional.

- [ ] **Filiais para operar múltiplas lojas** — Planejado para versões futuras · P3
  - Dependência — Modelo de empresa e estoque. Aceite — Conciliar transferência entre unidades autorizadas. Risco — Mistura de saldos.
- [ ] **NFC-e e NF-e para emissão fiscal brasileira** — Planejado para versões futuras · P3
  - Dependência — Análise fiscal por operação e UF. Aceite — Validar emissão, rejeição, cancelamento e contingência em homologação. Risco — Regras fiscais incompatíveis.
- [ ] **Meios de pagamento integrados para confirmar liquidação** — Planejado para versões futuras · P3
  - Dependência — Provedor e conciliação. Aceite — Tratar retorno duplicado, falha e estorno verificável. Risco — Confirmação indevida.
- [ ] **Importação de produtos para acelerar implantação** — Planejado para versões futuras · P2
  - Dependência — Catálogo e validação. Aceite — Pré-visualizar erros e impedir duplicação de SKU por empresa. Risco — Cadastro corrompido.
- [ ] **Aplicativo mobile para acesso remoto** — Planejado para versões futuras · P3
  - Dependência — Uso web validado. Aceite — Completar consulta autorizada e troca segura de empresa. Risco — Dados locais antigos.
- [ ] **Fidelidade para incentivar retorno** — Planejado para versões futuras · P3
  - Dependência — Clientes e privacidade. Aceite — Reverter pontos após cancelamento sem duplicar saldo. Risco — Crédito indevido.
- [ ] **Promoções para automatizar ofertas** — Planejado para versões futuras · P3
  - Dependência — Preços e descontos. Aceite — Validar vigência e combinação de descontos. Risco — Preço incorreto.
- [ ] **Integrações externas para compartilhar dados autorizados** — Planejado para versões futuras · P3
  - Dependência — Contratos e escopos. Aceite — Revogar acesso e repetir sincronização sem duplicatas. Risco — Exposição a terceiros.
- [ ] **Inteligência artificial para sugerir reposição** — Planejado para versões futuras · P3
  - Dependência — Histórico confiável e demanda. Aceite — Comparar com regra simples e exigir decisão humana sem escrita automática. Risco — Sugestão incorreta ou vazamento.

## MVP comercial proposto

A primeira oferta atende uma loja por empresa, com operação online e implantação assistida. O recorte prioriza o proprietário e o operador de caixa. A cobrança da assinatura pode ser administrada manualmente no início. A viabilidade fiscal precisa ser verificada para o segmento e a localidade antes do uso comercial. Se a emissão integrada for indispensável para o público escolhido, antecipar essa entrega ou restringir o piloto à simulação.

### Essencial para a primeira versão

- [ ] Acesso individual, escolha de empresa, gestão mínima de vínculos, autorização e auditoria de operações sensíveis.
- [ ] Catálogo por SKU e código de barras, quantidades fracionadas, clientes, fornecedores, recebimento de compras, estoque e alertas de reposição.
- [ ] Web responsiva e PDV com descontos, troco, pagamentos mistos, comprovante não fiscal e cancelamento com instruções para pendências.
- [ ] Abertura, suprimento, sangria, recebimentos por método e fechamento com diferença rastreável.
- [ ] Títulos manuais, categorias simples, vencimentos, baixas parciais, conferência manual e visão diária de entradas, saídas e saldos.
- [ ] Relatórios básicos de vendas, compras, estoque e financeiro com filtros por empresa e período, além de treinamento e suporte.

Podem ficar para depois do MVP a venda a prazo integrada, parcelamento automático, margem avançada, curva ABC, exportações, automação de assinaturas, filiais, aplicativo nativo e IA. A expansão fiscal depende da análise de viabilidade acima. A operação offline fica fora do recorte inicial e a dependência de internet precisa ser comunicada.

### Mínimos de segurança e qualidade

- [ ] Impedir acesso cruzado em leituras, relações e escritas. Testar revogação de vínculo, perfis e ausência de permissão no servidor.
- [ ] Proteger transporte, segredos e backups. Limitar tentativas abusivas, restringir acessos operacionais, revisar dados pessoais e evitar informações sensíveis nos registros.
- [ ] Exigir build, testes unitários e integração isolada executada para a versão candidata. Cobrir repetição, disputa de saldo, centavos, cancelamento e rollback após escrita.
- [ ] Conciliar estoque, caixa e títulos com um conjunto de operações de referência. Demonstrar recuperação após interrupção sem duplicar efeitos.

### Entrada em piloto com clientes reais

- [ ] Concluir os mínimos anteriores aplicáveis ao piloto. Ensaiar em homologação com dados fictícios antes de qualquer dado real.
- [ ] Validar com lojista e operador a jornada de entrada de mercadoria até o fechamento. Definir responsável pelo suporte, canal de incidentes e critérios de interrupção.
- [ ] Delimitar uso, tratamento de dados e responsabilidades fiscais. Para uso com dados reais, exigir previamente os controles de produção, inclusive restauração testada.
- [ ] Interromper o piloto se houver vazamento entre empresas, divergência financeira inexplicada ou perda de histórico.

### Lançamento em produção

- [ ] Registrar aceite do piloto e evidência dos fluxos essenciais. Resolver bloqueadores de segurança, integridade e operação e repetir os testes afetados.
- [ ] Validar desempenho na carga acordada, monitoramento, suporte, backup automático e restauração dentro das metas de perda e tempo de recuperação definidas pelo negócio.
- [ ] Revisar migrations, autorizações e plano de recuperação. Ensaiar deploy em homologação e conferir a versão publicada com operações controladas.
- [ ] Confirmar oferta, condições de atendimento, privacidade e adequação fiscal do recorte comercial. Registrar decisão de liberação e responsável.

## Próximas tarefas — Financeiro

**Etapa 0 — Estabilização do módulo de compras. Concluída nos cenários testados.**

- Na execução integrada em PostgreSQL temporário, o executor registrou 14 aprovações, incluindo o agrupador dos dez cenários de compras e estoque. Nenhuma falha ou cenário pulado. O responsável pelo projeto confirmou os 12 passos manuais no Insomnia.
- No encerramento, a auditoria somente de leitura no desenvolvimento encontrou duas compras recebidas, quatro itens e quatro entradas compatíveis. Não identificou divergências, duplicações ou relações entre empresas distintas no recorte verificado. Não havia compras pendentes nessa fotografia.
- Permanecem pendentes testes de carga com compras grandes. Eventuais entradas parciais antigas exigem conferência e autorização para correção.

**Etapa 1 — Fundação do banco de dados do módulo Financeiro. Concluída.** A Etapa 1.1 aplicou a nona migration no desenvolvimento local após validar o backup por restauração isolada. A geração padrão do Prisma Client, o build, a comparação das 16 tabelas comerciais e a [conferência estrutural](FINANCIAL.md#etapa-11--desenvolvimento-local) passaram. As quatro suítes em PostgreSQL descartável registraram 33 aprovações, incluindo dois agrupadores, sem falhas nem testes pulados.

**[Etapa 2 — Categorias e contas financeiras](FINANCIAL.md#etapa-2). Concluída.** Os 12 endpoints passaram pela homologação combinada. As cinco suítes registraram 67 casos individuais aprovados.

**Progresso do módulo financeiro** — Etapas 0 a 11 implementadas e validadas, 12 de 13 no total e uma restante. Os 92,31% refletem a quantidade de etapas concluídas e não estimam o esforço restante. A aplicação local da Etapa 1.1 faz parte da Etapa 1.

**[Etapa 3 — Contas a pagar](FINANCIAL.md#etapa-3).** Implementada e homologada. As cinco suítes passaram com 95 casos individuais, incluindo 28 novos. Os oito testes manuais foram aprovados. A integração opcional está descrita na [Etapa 9](FINANCIAL.md#etapa-9).

**[Etapa 4 — Contas a receber](FINANCIAL.md#etapa-4).** Implementada, testada e homologada. Passaram os 95 casos automatizados anteriores, os 30 novos e os oito testes manuais no Insomnia.

**[Etapa 5 — Liquidações financeiras](FINANCIAL.md#etapa-5).** Oficialmente encerrada. As quatro novas rotas elevam o total a 26. A execução anterior em PostgreSQL descartável aprovou 171 casos individuais. O responsável pelo projeto aprovou os [12 cenários no Insomnia](FINANCIAL.md#homologação-manual-da-etapa-5).

**[Etapa 6 — Estornos financeiros](FINANCIAL.md#etapa-6).** Oficialmente encerrada com 28 endpoints financeiros. A execução integrada da implementação aprovou 221 casos individuais, incluindo 50 novos. O responsável aprovou os [15 cenários no Insomnia](FINANCIAL.md#homologação-manual-da-etapa-6).

**Compatibilidade.** A estrutura de rotas, controllers, validadores, serviços e models comporta o módulo no monólito atual. Reutilizar contexto de empresa, perfis, clientes, fornecedores, Decimal e transações. O serviço de títulos manuais cobre contas a pagar e a receber. O mesmo serviço registra baixas externas ao caixa. O modelo atual de Payment pertence à venda e CashMovement representa operações de uma sessão. Usá-los como títulos confundiria dívida com dinheiro recebido.

### Ordem sugerida e critérios de aceitação

1. [x] **Etapa 0 — Estabilização do módulo de compras.** Estabilizar o recebimento e verificar rollback, concorrência, isolamento e repetição.
2. [x] **Etapa 1 — Fundação do módulo financeiro.** Modelar títulos, grupos, contas, categorias, transações e idempotência. Verificar isolamento, restrições, preservação de registros e ausência de geração retroativa nos bancos descartáveis.
   - [x] **Etapa 1.1.** Aplicar no desenvolvimento local, validar o catálogo e confirmar a preservação dos dados sem geração retroativa de títulos.
3. [x] **Etapa 2 — Categorias e contas financeiras.** Implementar e homologar categorias e contas financeiras, incluindo contrato e autorização.
4. [x] **Etapa 3 — Contas a pagar.** Cadastrar, listar, consultar, editar e cancelar títulos manuais a pagar. Calcular saldo e atraso e filtrar por fornecedor e vencimento.
5. [x] **Etapa 4 — Contas a receber.** Homologados cadastro, consulta, edição, atraso, reenvio, cancelamento e preservação do caixa. Totais por situação continuam previstos para entrega futura. O saldo aberto deve ser o valor original menos baixas efetivas. Vencimento e quitação são dimensões distintas.
6. [x] **Etapa 5 — Liquidações financeiras.** Pagamentos e recebimentos parciais e integrais, reenvio, bloqueios e independência do caixa homologados.
7. [x] **Etapa 6 — Estornos financeiros.** Homologados estornos integrais, preservação do histórico, recálculo de saldos, reenvios, bloqueios e preservação da sessão de caixa consultada.
8. [x] **[Etapa 7 — Parcelamentos financeiros](FINANCIAL.md#etapa-7).** Encerrada com oito rotas novas, 36 endpoints financeiros, 285 testes individuais e [23 cenários manuais aprovados](FINANCIAL.md#homologação-manual-da-etapa-7).
9. [x] **[Etapa 8 — Resumo financeiro e fluxo de caixa](FINANCIAL.md#etapa-8).** Encerrada com seis consultas novas, 42 endpoints financeiros, 308 testes individuais e [22 cenários homologados](FINANCIAL.md#homologação-da-etapa-8-no-insomnia).
10. [x] **[Etapa 9 — Integração financeira com compras](FINANCIAL.md#etapa-9).** Encerrada com recebimento opcional, títulos de origem PURCHASE e consulta por compra. Foram aprovados 341 testes individuais na implementação e [33 cenários de homologação](FINANCIAL.md#homologação-funcional-da-etapa-9).
11. [x] **[Etapa 10 — Integração financeira com vendas a prazo](FINANCIAL.md#etapa-10).** Encerrada em 29/12/2026 com [16 de 16 cenários manuais reduzidos aprovados](FINANCIAL.md#homologação-manual-reduzida-da-etapa-10) e 372 testes individuais aprovados na implementação. A quitação integral continua obrigatória na modalidade tradicional. Na integrada, pagamentos aprovados mais títulos gerados devem cobrir o total exato. [Roteiro de homologação](VENDAS_PRAZO.md).
12. [x] **[Etapa 11 — Integração com o caixa físico](FINANCEIRO_CAIXA.md).** Concluída em 01/01/2027 com 12/12 cenários manuais e auditoria local aprovada. Liquidações físicas usam conta PHYSICAL_CASH e sessão explícita. Estornos exigem a sessão original aberta. Migration aplicada ao banco local em 29/12/2026 com backup restaurado e validado em ambiente isolado. A [Etapa 11.2](FINANCEIRO_CAIXA.md#etapa-112) corrigiu e validou a inicialização compilada.
13. [ ] **Etapa 12 — Validação final e documentação.** Pendente.
   - [ ] Medir espera por travas, latência e memória ao liquidar, estornar e fechar sessões longas sob concorrência. Conferir planos das consultas de movimentos.
   - [ ] Testar desempenho e escalabilidade com grandes volumes de parcelamentos e grupos de 120 parcelas. Variar paginação até 100 grupos e filtros combinados. Medir consumo de memória, tempo de resposta e concorrência e examinar as consultas e os planos de execução no PostgreSQL.

### Homologação das próximas etapas

1. Planejar o escopo técnico e os critérios de aceitação.
2. Implementar os fluxos autorizados.
3. Automatizar os cenários de sucesso, falha, isolamento e concorrência.
4. Executar integrações com PostgreSQL isolado.
5. Revisar resultados, regressões e lacunas de cobertura.
6. Homologar manualmente os principais fluxos de negócio e as lacunas, evitando repetir casos já cobertos de forma suficiente.
7. Atualizar a documentação com resultados e limitações.
8. Fazer commit e push mediante autorização.

### Testes de aceitação do Financeiro

| Cenário proposto | Resultado exigido |
| --- | --- |
| Usuário vinculado a duas empresas usa fornecedor, cliente ou título da outra | Rejeição sem alteração, sem vazamento em totais ou listas |
| Operador sem permissão tenta compensar baixa | Acesso negado e histórico preservado |
| Título de R$ 100,00 recebe R$ 33,33 e R$ 66,67 | Saldo intermediário de R$ 66,67 e final zero |
| Duas baixas simultâneas de R$ 70,00 sobre R$ 100,00 | Uma efetivada e saldo de R$ 30,00 |
| Reenvio após perda de resposta, seguido de alteração de valor na mesma chave | Um efeito financeiro e conflito para conteúdo divergente |
| Falha após escrita ou tentativa de liquidar título cancelado | Nenhuma baixa nova persistida |
| Título parcialmente liquidado passa do vencimento local | Apenas o saldo restante aparece em atraso |
| Baixa externa e venda mista no mesmo dia | Caixa físico contém apenas efeitos próprios da sessão e relatórios distinguem origens |

Executar os mesmos casos aplicáveis nas duas direções. Em `api/`, verificar `npm run build` e executar as cinco suítes conforme o [guia de integração segura](FINANCIAL.md#validação-e-implantação). Acrescentar testes de serviços e HTTP dos próximos fluxos antes de declarar os critérios atendidos. Em alterações Prisma, seguir o procedimento de [migrations](ARCHITECTURE.md#18-gerenciamento-de-migrations).

## Manutenção do roadmap

- [ ] Ao iniciar uma entrega, registrar escopo, dependências e responsável quando conhecido. Usar **Em desenvolvimento** apenas com trabalho ativo confirmado.
- [ ] A cada implementação, teste ou alteração de regra, atualizar o item e a fase na mesma revisão. Associar mudança, evidência, ambiente, resultado e limitações sem dados sensíveis.
- [ ] Distinguir revisão estática, build, testes unitários, integração HTTP, testes de ponta a ponta e validação manual. Registrar explicitamente testes pulados ou bloqueados.
- [ ] Marcar **Concluído** somente com o aceite demonstrado. Se houver regressão, reabrir a caixa e reavaliar dependências e liberação do MVP.
- [ ] Revisar prioridades após o piloto ou mudança de público. Documentar impacto em dados históricos, contratos, permissões, relatórios e outros módulos. Manter as referências técnicas sincronizadas.
