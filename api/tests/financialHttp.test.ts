import { financialCashCases } from "./financialCashCases";
import { saleFinancialCases } from "./saleFinancialCases";
import { testReports } from "./financialReportCases";
import { testReversals } from "./reversalCases";
import { testInstallments } from "./installmentCases";
import { testSettlements } from "./settlementCases";
import { once } from "node:events";
import app from "../src/app";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import db from "../src/config/database";

import { registerUser, loginUser } from "../src/services/authService";
import { testPayables } from "./payableCases";
import { testReceivables } from "./receivableCases";

test("HTTP financeiro em PostgreSQL descartável", {
  skip: process.env.FINANCIAL_INTEGRATION !== "1",
}, async t => {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.ok(url.protocol === "postgresql:" && url.host === "127.0.0.1:56743"
    && ["/postgres", "/gf_empty"].includes(url.pathname) && url.search === "?schema=public"
    && !url.password && !url.hash, "Use somente o cluster financeiro de teste");
  t.after(async () => { await db.$disconnect(); });
  const [server] = await db.$queryRaw<{ directory: string; database: string }[]>`
    SELECT current_setting('data_directory') AS directory, current_database() AS database
    WHERE current_schema() = 'public' AND inet_server_port() = 56743
      AND inet_server_addr() = '127.0.0.1'::inet
  `;
  assert.ok(server && server.database === url.pathname.slice(1)
    && /[/\\]gf-receive-financial-[a-z0-9-]+$/i.test(server.directory),
    "Diretório ou identidade do servidor temporário incorretos");

  const [history] = await db.$queryRaw<{ applied: number }[]>`
    SELECT count(*)::int AS applied FROM _prisma_migrations
    WHERE migration_name IN ('20261223000000_financial_foundation', '20261230110000_financial_cash')
      AND finished_at IS NOT NULL AND rolled_back_at IS NULL
  `;
  assert.equal(history.applied, 2);


  process.env.JWT_SECRET = randomUUID();
  const login = { email: randomUUID() + "@example.test", password: randomUUID() };
  const { id: userId } = await registerUser({ ...login, name: "Gestor" });
  const session = await loginUser(login);
  const company = () => db.company.create({ data: {
    name: "Loja", memberships: { create: { userId, role: "OWNER" } },
  } });
  const { id: companyId } = await company();
  const other = (await company()).id;
  const where = { userId_companyId: { userId, companyId } };
  const http = app.listen(0, "127.0.0.1");
  await once(http, "listening");
  t.after(() => { http.close(); });
  const address = http.address();
  assert.ok(address && typeof address === "object");
  const base = "http://127.0.0.1:" + address.port + "/api/financial/";
  async function call(path: string, method = "GET", body?: unknown, key: string = randomUUID(),
    tenant = companyId, auth = session.token) {
    const response = await fetch(base + path, {
      method, body: JSON.stringify(body), headers: {
        "Content-Type": "application/json",
        ...(auth && { Authorization: "Bearer " + auth }),
        ...(tenant && { "x-company-id": tenant }),
        ...(key && { "Idempotency-Key": key }),
      },
    });
    const data = await response.json();
    return { status: response.status, data };
  }
  async function expect(status: number, ...args: Parameters<typeof call>) {
    const result = await call(...args);
    assert.equal(result.status, status, args[1] + " " + args[0] + " HTTP " + result.status);
    return result.data;
  }

  await t.test("JWT, empresa ausente, desconhecida e vínculo inativo", async () => {
    for (const auth of ["", randomUUID()]) {
      await expect(401, "accounts", "GET", undefined, undefined, companyId, auth);
    }
    await expect(400, "accounts", "GET", undefined, undefined, "");
    await expect(404, "accounts", "GET", undefined, undefined, randomUUID());
    await db.membership.update({ where, data: { active: false } });
    await expect(404, "accounts");
    await db.membership.update({ where, data: { active: true } });
  });

  const a = (await company()).id;
  const b = (await company()).id;
  const scope = { companyId: { in: [a, b] } };
  async function verifyRole(id: string, tenant: string, role: string) {
    const membership = await db.membership.findUniqueOrThrow({
      where: { userId_companyId: { userId: id, companyId: tenant } },
      select: { active: true, role: true },
    });
    assert.deepEqual(membership, { active: true, role });
  }
  for (const tenant of [a, b]) await verifyRole(userId, tenant, "OWNER");

  async function snapshot() {
    const options = { where: scope, orderBy: { id: "asc" as const } };
    return Promise.all([
      db.financialCategory.findMany(options), db.financialAccount.findMany(options),
      db.financialRequest.findMany(options),
    ]);
  }

  const catalogs = [
    ["categories", "category", [
      ["Energia elétrica", "RECEIVABLE"], ["Energia elétrica mensal", "PAYABLE"],
      ["Vendas a prazo", "RECEIVABLE"],
    ]],
    ["accounts", "account", [
      ["Banco A", "BANK"], ["Banco B", "BANK"], ["Caixa externo", "EXTERNAL_CASH"],
      ["Carteira digital", "DIGITAL_WALLET"], ["Outros", "OTHER"],
    ]],
  ] as const;
  const targets = new Map<string, string>();
  for (const [path, field, fixtures] of catalogs) {
    const category = field === "category";
    const idsA: string[] = [];
    const shared = { name: fixtures[0][0], type: fixtures[0][1] };
    async function list(tenant: string, query: string, ids: string[], total = ids.length, page = 1) {
      const result = await expect(200, path + query, "GET", undefined, undefined, tenant);
      assert.deepEqual(result[path].map((row: { id: string; companyId: string }) => {
        assert.equal(row.companyId, tenant);
        return row.id;
      }), ids);
      const limit = query.includes("limit=2") ? 2 : result.pagination.limit;
      assert.deepEqual(result.pagination, { total, page, limit, totalPages: Math.ceil(total / limit) });
    }
    // Inserção inversa para distinguir a ordenação por nome da ordem de criação.
    for (const [name, type] of [...fixtures].reverse()) {
      const result = await expect(201, path, "POST", { name, type, description: "Loja A" }, undefined, a);
      idsA.unshift(result[field].id);
    }
    const idB = (await expect(201, path, "POST", { ...shared, description: "Loja B" }, undefined, b))[field].id;
    const item = path + "/" + idsA[0];
    targets.set(path, item);

    await t.test((category ? "8" : "18") + " filtros e páginas de " + path, async () => {
      await list(a, "?active=true", idsA);
      for (let i = 0; i < idsA.length; i += 2) {
        const page = i / 2 + 1;
        await list(a, "?page=" + page + "&limit=2", idsA.slice(i, i + 2), idsA.length, page);
      }
      if (category) {
        await list(a, "?type=PAYABLE&active=true", [idsA[1]]);
        await list(a, "?type=RECEIVABLE&active=true", [idsA[0], idsA[2]]);
        await list(a, "?search=energia", idsA.slice(0, 2));
      } else {
        await list(a, "?type=BANK&active=true", idsA.slice(0, 2));
        await list(a, "?search=carteira", [idsA[3]]);
      }
      await expect(200, item + "/deactivate", "PATCH", undefined, undefined, a);
      await list(a, "?active=false", [idsA[0]]);
      await list(a, "?active=true", idsA.slice(1));
      await list(a, "?active=false&type=" + shared.type + "&search=" + (category ? "energia" : "banco"), [idsA[0]]);
      await expect(200, item + "/activate", "PATCH", undefined, undefined, a);
    });

    await t.test("26 " + path + " nos dois sentidos, incluindo reservas e timestamps", async () => {
      await list(a, "", idsA);
      await list(b, "", [idB]);
      const before = await snapshot();
      for (const [tenant, foreign] of [[a, idB], [b, idsA[0]]]) {
        for (const [method, suffix, body] of [
          ["GET", ""], ["PUT", "", { description: "Outra loja" }],
          ["PATCH", "/activate"], ["PATCH", "/deactivate"],
        ] as const) {
          const error = await expect(404, path + "/" + foreign + suffix, method, body, randomUUID(), tenant);
          assert.deepEqual(error, { error: "Cadastro não encontrado ou sem acesso." });
        }
      }
      assert.deepEqual(await snapshot(), before);
    });
  }

  for (const role of ["MANAGER", "CASHIER", "EMPLOYEE"] as const) {
    const credentials = { email: randomUUID() + "@example.test", password: randomUUID() };
    const actor = await registerUser({ ...credentials, name: role });
    await db.membership.create({ data: { companyId: a, userId: actor.id, role } });
    const authenticated = await loginUser(credentials);
    assert.equal(authenticated.user.id, actor.id);
    await verifyRole(actor.id, a, role);
    for (const [path, field, fixtures] of catalogs) {
      await t.test((role === "MANAGER" ? "27 " : "28 ") + role + " " + path, async () => {
        const write = role === "MANAGER" && field === "category";
        const read = role === "MANAGER";
        const before = await snapshot();
        const request = (status: number, url: string, method = "GET", body?: unknown) =>
          expect(status, url, method, body, randomUUID(), a, authenticated.token);
        const created = await request(write ? 201 : 403, path, "POST", { name: role, type: fixtures[0][1] });
        const item = write ? path + "/" + created[field].id : targets.get(path)!;
        await request(read ? 200 : 403, path);
        await request(read ? 200 : 403, item);
        const edit = await request(write ? 200 : 403, item, "PUT", { description: role });
        if (write) assert.equal(edit[field].description, role);
        for (const action of ["deactivate", "activate"]) {
          const result = await request(write ? 200 : 403, item + "/" + action, "PATCH");
          if (write) assert.equal(result[field].active, action === "activate");
        }
        if (!write) assert.deepEqual(await snapshot(), before);
      });
    }
  }

  await t.test("cadastros não geram operações comerciais nas duas empresas", async () => {
    const where = scope;
    for (const count of await Promise.all([
      db.cashRegister.count({ where }), db.cashSession.count({ where: { cashRegister: scope } }),
      db.cashMovement.count({ where }), db.product.count({ where }), db.stockMovement.count({ where }),
      db.purchase.count({ where }), db.sale.count({ where }), db.payment.count({ where: { sale: scope } }),
      db.financialEntry.count({ where }), db.financialTransaction.count({ where }),
    ])) assert.equal(count, 0);
  });

  const key = randomUUID();
  const ids = { account: "", category: "" };
  for (const [path, field, types] of [
    ["categories", "category", ["PAYABLE", "RECEIVABLE"]],
    ["accounts", "account", ["BANK", "DIGITAL_WALLET", "EXTERNAL_CASH", "OTHER"]],
  ] as const) {
    const body = { name: "  Energia   mensal ", type: types[0] };
    let item = "";
    await t.test(path + " criação simultânea, replay normalizado e chave divergente", async () => {
      const [a, b] = await Promise.all([body, { type: body.type, name: "Energia mensal" }]
        .map(input => expect(201, path, "POST", input, key)));
      assert.equal(a[field].id, b[field].id);
      assert.equal(a[field].name, "Energia mensal");
      assert.equal(a[field].active, true);
      ids[field] = a[field].id;
      item = path + "/" + ids[field];
      await expect(409, path, "POST", { ...body, name: "Outro" }, key);
      assert.equal((await expect(200, path)).pagination.total, 1);
    });
    await t.test(path + " tipos, nomes iguais e concorrência com chaves distintas", async () => {
      for (const type of types.slice(1)) await expect(201, path, "POST", { ...body, type });
      await expect(field === "category" ? 409 : 201, path, "POST", { ...body, name: "ENERGIA  mensal" });
      const results = await Promise.all(["Teste", " teste "].map(name => call(path, "POST", { ...body, name })));
      assert.deepEqual(results.map(r => r.status).sort(), [201, field === "category" ? 409 : 201]);
    });
    await t.test(path + " filtros, paginação e consulta", async () => {
      const page = await expect(200, path + "?page=2&limit=1&search=ENERGIA&active=true");
      assert.equal(page[path].length, 1);
      assert.ok(page.pagination.totalPages >= types.length);
      assert.equal((await expect(200, path + "?type=" + types[1])).pagination.total, 1);
      assert.equal((await expect(200, item))[field].companyId, companyId);
      assert.deepEqual((await expect(200, path + "?active=false"))[path], []);
    });
    await t.test(path + " edição, situação, replay atual e ID no fingerprint", async () => {
      const edit = { name: "Alterado", description: " Teste " };
      assert.equal((await expect(200, item, "PUT", edit, key))[field].description, "Teste");
      await expect(409, path + "/" + randomUUID(), "PUT", edit, key);
      await expect(200, item + "/deactivate", "PATCH", undefined, key);
      assert.equal((await expect(200, path + "?active=false")).pagination.total, 1);
      await expect(200, item + "/activate", "PATCH", undefined, key);
      assert.equal((await expect(200, item + "/deactivate", "PATCH", undefined, key))[field].active, true);
      assert.equal((await expect(201, path, "POST", body, key))[field].name, "Alterado");
    });
    await t.test(path + " entradas inválidas e manipulação da empresa", async () => {
      await expect(400, path, "POST", []);
      await expect(400, path, "GET", undefined, undefined, "");
      await expect(401, path, "GET", undefined, undefined, companyId, "");
      await expect(400, path, "POST", { type: body.type });
      await expect(400, path, "POST", { name: body.name });
      for (const input of [{ name: "" }, { name: "   " }, { name: 3 },
        { name: "x".repeat(121) }, { type: "INVALID" }, { description: false },
        { description: "x".repeat(501) }, { companyId: other }, { active: false }]) {
        await expect(400, path, "POST", { ...body, ...input });
      }
      await expect(400, item, "PUT", { name: "Editar" }, "");
      await expect(400, item + "/activate", "PATCH", undefined, "");
      for (const bad of ["", "a b", "x".repeat(129)]) await expect(400, path, "POST", body, bad);
      for (const query of ["companyId=" + other, "page=0", "limit=101", "active=1", "type=X", "search="]) {
        await expect(400, path + "?" + query);
      }
      await expect(400, path + "/!");
      await expect(400, item, "PUT", {});
    });
    await t.test(path + " troca de tipo livre e edições concorrentes", async () => {
      assert.equal((await expect(200, item, "PUT", { type: types[1] }))[field].type, types[1]);
      const requestId = randomUUID();
      const responses = await Promise.all(["A", "B"].map(description =>
        call(item, "PUT", { description }, requestId)));
      assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
      await Promise.all([
        expect(200, item, "PUT", { type: types[0] }),
        expect(200, item + "/deactivate", "PATCH"),
      ]);
      const current = (await expect(200, item))[field];
      assert.equal(current.type, types[0]);
      assert.equal(current.active, false);
      await expect(200, item + "/activate", "PATCH");
    });
    const operations = [
      [path, "GET"], [item, "GET"], [path, "POST", body], [item, "PUT", { description: null }],
      [item + "/activate", "PATCH"], [item + "/deactivate", "PATCH"],
    ] as const;
    await t.test(path + " isolamento de todas as ações entre empresas do mesmo usuário", async () => {
      assert.equal((await expect(200, path, "GET", undefined, undefined, other)).pagination.total, 0);
      assert.equal((await expect(201, path, "POST", body, key, other))[field].companyId, other);
      for (const [url, method, input] of operations) {
        if (url !== path) await expect(404, url, method, input, undefined, other);
      }
    });
    for (const role of ["ADMIN", "MANAGER", "EMPLOYEE", "CASHIER"] as const) {
      await t.test(path + " permissões de " + role, async () => {
        await db.membership.update({ where, data: { role } });
        for (const [url, method, input] of operations) {
          const allowed = role === "ADMIN" || (role === "MANAGER" && (field === "category" || method === "GET"));
          await expect(allowed ? (method === "POST" ? 201 : 200) : 403, url, method, input,
            method === "POST" ? key : randomUUID());
        }
        await db.membership.update({ where, data: { role: "OWNER" } });
      });
    }
  }

  await t.test("índice de categoria inativa e reutilização após rollback", async () => {
    const requestId = randomUUID();
    await expect(200, "categories/" + ids.category + "/deactivate", "PATCH");
    await expect(409, "categories", "POST", { name: " ALTERADO ", type: "PAYABLE" }, requestId);
    assert.equal(await db.financialRequest.count({ where: { companyId, requestId } }), 0);
    await expect(201, "categories", "POST", { name: "Livre", type: "PAYABLE" }, requestId);
    await expect(200, "categories/" + ids.category + "/activate", "PATCH");
  });

  await t.test("histórico preservado, rollback e ausência de efeitos em caixa", async () => {
    const entry = await db.financialEntry.create({ data: {
      companyId, categoryId: ids.category, type: "PAYABLE", description: "Teste",
      originalAmount: "10", issueDate: new Date(), dueDate: new Date(), createdById: userId,
    } });
    const transaction = await db.financialTransaction.create({ data: {
      companyId, userId, financialEntryId: entry.id, financialAccountId: ids.account,
      type: "SETTLEMENT", amount: "1", paymentMethod: "PIX", transactionDate: new Date(),
    } });
    for (const [path, type] of [["accounts/" + ids.account, "OTHER"], ["categories/" + ids.category, "RECEIVABLE"]]) {
      const requestId = randomUUID();
      await expect(409, path, "PUT", { type }, requestId);
      assert.equal(await db.financialRequest.count({ where: { companyId, requestId } }), 0);
      await expect(200, path + "/deactivate", "PATCH");
    }
    assert.equal(await db.financialEntry.count({ where: { companyId, categoryId: ids.category, id: entry.id } }), 1);
    assert.equal(await db.financialTransaction.count({
      where: { companyId, financialAccountId: ids.account, id: transaction.id },
    }), 1);
    assert.equal(await db.cashRegister.count({ where: { companyId } }), 0);
    for (const request of await db.financialRequest.findMany({ where: { companyId: { in: [companyId, other] } } })) {
      const where = { companyId: request.companyId, id: request.resourceId };
      assert.equal(request.operation.startsWith("category.")
        ? await db.financialCategory.count({ where }) : await db.financialAccount.count({ where }), 1);
    }
  });
  await testPayables(t, call, userId);
  await testReceivables(t, call, userId);
  await testSettlements(t, call, userId);
  await testReversals(t, call, userId);
  await testInstallments(t, call, userId);
  await testReports(t, call, userId);
  const api = base.replace(/financial\/$/, "");
  await saleFinancialCases(t, api, session.token, userId);
  await financialCashCases(t, api, session.token, userId);
});
